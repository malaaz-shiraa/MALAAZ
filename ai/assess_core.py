# assess_core.py
# MALAZ assessment-only service: configuration, the Gemini analyzer and the
# assessment itself. Added by MALAZ around the AI team's work:
#   - classifier.SYSTEM_PROMPT and schemas.RequestAnalysis  (the prompt and
#     the structured output the AI team designed)
#   - priority.compute_priority                              (their formula)
# What differs from the delivered request path (classifier.safe_classify):
#   - one Gemini call per assessment, no retries, no sleeps, bounded deadline;
#   - the model output is validated strictly (no coercion, counts 1..500);
#   - on any failure the service returns a controlled error instead of the
#     keyword fallback, so MALAZ uses its own (better tested) local rules and
#     the provenance stays truthful;
#   - external calls are OFF unless GEMINI_ENABLED=1 and a model and key are
#     configured.

from __future__ import annotations

import os
import re
from dataclasses import dataclass
from typing import Callable, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from priority import compute_priority
from reviewed_summary import parse_reviewed_summary, primary_need

MODEL_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:+-]{0,79}$")
TOKEN = re.compile(r"^[\x21-\x7e]{32,512}$")
MAX_TEXT_CHARS = 5000
# MALAZ waits 19500 ms in total (AI_REMOTE_TIMEOUT_MS); the service must
# answer, or fail, well before that.
# Configurable application deadlines (defaults: 18000 ms assessment, 18000 ms
# conversation, inside MALAZ's default 19500 ms upstream timeout). They are
# bounded by MAX_DEADLINE_MS / MAX_CONVERSATION_DEADLINE_MS (20 s) so requests
# are never unlimited, and Google's SDK timeout exceeds them so the service's
# own deadline fires first and answers 504 in time.
DEFAULT_DEADLINE_MS = 18_000
DEFAULT_CONVERSATION_DEADLINE_MS = 18_000
MAX_DEADLINE_MS = 20_000
MAX_CONVERSATION_DEADLINE_MS = 20_000


class ConfigError(ValueError):
    pass


class AssessError(Exception):
    """A controlled failure: an error code and an HTTP status. `detail` holds
    sanitized upstream facts for operators (never the key or the text)."""

    def __init__(self, code: str, status: int, detail: Optional[dict] = None):
        super().__init__(code)
        self.code = code
        self.status = status
        self.detail = detail or {}


# Google rejects a server deadline under 10 s ("Manually set deadline 3s is
# too short. Minimum allowed deadline is 10s", HTTP 400). google-genai sends
# HttpOptions.timeout as that server deadline (X-Server-Timeout, rounded up
# to whole seconds) and as the httpx timeout, so it must be >= 10 s AND exceed
# the service's application deadline (clamped to MAX_GOOGLE_TIMEOUT_MS).
GOOGLE_MIN_DEADLINE_MS = 10_000
DEFAULT_GOOGLE_TIMEOUT_MS = 20_000
MAX_GOOGLE_TIMEOUT_MS = 25_000


def build_gemini_client(api_key: str, *, timeout_ms: Optional[int] = None):
    """The one Gemini client configuration (runtime and verify): bounded SDK
    timeout (>= Google's 10 s minimum and > application deadline), a single
    attempt, no SDK retries."""
    from google import genai
    from google.genai import types

    requested = DEFAULT_GOOGLE_TIMEOUT_MS if timeout_ms is None else int(timeout_ms)
    bounded_timeout = min(MAX_GOOGLE_TIMEOUT_MS, max(GOOGLE_MIN_DEADLINE_MS, requested))
    return genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(
            timeout=bounded_timeout,
            retry_options=types.HttpRetryOptions(attempts=1),
        ),
    )


def generation_extras() -> dict:
    """Shared generation settings beyond the delivered ones (temperature 0,
    JSON, response schema). Minimal thinking: these are classification
    tasks; measured on gemini-3.5-flash-lite with synthetic text, default
    thinking took up to 3981 ms for a conversation turn (MALAZ's budget is
    2000 ms) while MINIMAL took 760-1641 ms with identical outputs."""
    from google.genai import types

    return {"thinking_config": types.ThinkingConfig(thinking_level=types.ThinkingLevel.MINIMAL)}


_URL = re.compile(r"https?://\S+")
_KEYLIKE = re.compile(r"AIza[0-9A-Za-z_-]{20,}|key=[^&\s]+")


def sanitize_upstream(error: Exception, *, model: Optional[str], stage: str, secrets=()) -> dict:
    """Facts about a provider failure that are safe to log: status codes,
    exception class and a short message with keys and URLs removed."""
    # Enough to name the limit that was hit (quota metric, model).
    message = str(getattr(error, "message", None) or "")[:500]
    for secret in secrets:
        if secret:
            message = message.replace(secret, "[REDACTED]")
    message = _KEYLIKE.sub("[REDACTED]", _URL.sub("[URL]", message))
    return {
        "stage": stage,
        "model": model,
        "exception": type(error).__name__,
        "http_status": getattr(error, "code", None),
        "google_status": getattr(error, "status", None),
        "message": message,
    }


@dataclass(frozen=True)
class Settings:
    token: str
    gemini_enabled: bool
    gemini_model: Optional[str]
    gemini_api_key: Optional[str]
    deadline_ms: int
    max_concurrency: int
    conversation_deadline_ms: int = DEFAULT_CONVERSATION_DEADLINE_MS
    conversation_model: Optional[str] = None

    @property
    def gemini_ready(self) -> bool:
        return bool(self.gemini_enabled and self.gemini_model and self.gemini_api_key)

    @staticmethod
    def from_env(env: Optional[dict] = None) -> "Settings":
        env = os.environ if env is None else env
        token = env.get("MALAZ_AI_SERVICE_TOKEN", "")
        if not TOKEN.match(token):
            raise ConfigError("MALAZ_AI_SERVICE_TOKEN must be 32-512 printable characters")
        enabled = env.get("GEMINI_ENABLED", "0") == "1"
        model = env.get("GEMINI_MODEL") or None
        if model is not None and not MODEL_ID.match(model):
            raise ConfigError("GEMINI_MODEL is not a valid model identifier")
        key = env.get("GEMINI_API_KEY") or None
        if enabled and not (model and key):
            raise ConfigError("GEMINI_ENABLED=1 requires GEMINI_MODEL and GEMINI_API_KEY")
        try:
            deadline = int(env.get("ASSESS_DEADLINE_MS", str(DEFAULT_DEADLINE_MS)))
            concurrency = int(env.get("ASSESS_MAX_CONCURRENCY", "4"))
        except ValueError as error:
            raise ConfigError("ASSESS_DEADLINE_MS and ASSESS_MAX_CONCURRENCY must be integers") from error
        if not 200 <= deadline <= MAX_DEADLINE_MS:
            raise ConfigError(f"ASSESS_DEADLINE_MS must be 200-{MAX_DEADLINE_MS}")
        if not 1 <= concurrency <= 32:
            raise ConfigError("ASSESS_MAX_CONCURRENCY must be 1-32")
        try:
            conversation_deadline = int(env.get("CONVERSATION_DEADLINE_MS", str(DEFAULT_CONVERSATION_DEADLINE_MS)))
        except ValueError as error:
            raise ConfigError("CONVERSATION_DEADLINE_MS must be an integer") from error
        # MALAZ waits CONVERSATION_AI_REMOTE_TIMEOUT_MS (> CONVERSATION_DEADLINE_MS) per turn.
        if not 200 <= conversation_deadline <= MAX_CONVERSATION_DEADLINE_MS:
            raise ConfigError(f"CONVERSATION_DEADLINE_MS must be 200-{MAX_CONVERSATION_DEADLINE_MS}")
        conversation_model = env.get("GEMINI_CONVERSATION_MODEL") or model
        if conversation_model is not None and not MODEL_ID.match(conversation_model):
            raise ConfigError("GEMINI_CONVERSATION_MODEL is not a valid model identifier")
        return Settings(token, enabled, model, key, deadline, concurrency,
                        conversation_deadline, conversation_model)


# ---------------------------------------------------------------- contracts
NeedType = Literal["water", "food", "medical", "shelter", "other"]


class AssessRequest(BaseModel):
    """MALAZ → service. MALAZ sends exactly {text, people_count: null, days_waiting: 0}."""

    model_config = ConfigDict(strict=True, extra="forbid")
    text: str = Field(min_length=1, max_length=MAX_TEXT_CHARS)
    people_count: Optional[int] = Field(default=None, ge=1, le=500)
    days_waiting: int = Field(default=0, ge=0, le=365)


class StrictAnalysis(BaseModel):
    """The model's answer, validated strictly (same fields as schemas.RequestAnalysis)."""

    model_config = ConfigDict(strict=True, extra="forbid")
    need_type: NeedType
    is_request: bool
    people_count: Optional[int] = Field(default=None, ge=1, le=500)
    is_vulnerable: bool
    is_urgent: bool


# ------------------------------------------------------------------ gateway
class GeminiGateway:
    """One Gemini call: structured JSON output, temperature 0, no retries.

    Shared by the assessment and the conversation. `client_factory` builds a
    google-genai client; tests inject a fake. Failures become AssessError
    codes; provider exceptions and texts never leave this method.
    """

    def __init__(self, settings: Settings, client_factory: Optional[Callable] = None):
        self.settings = settings
        self._client_factory = client_factory or self._real_client
        self._client = None

    def _real_client(self):
        sdk_timeout_ms = max(
            GOOGLE_MIN_DEADLINE_MS,
            max(self.settings.deadline_ms, self.settings.conversation_deadline_ms) + 2_000,
        )
        return build_gemini_client(self.settings.gemini_api_key, timeout_ms=sdk_timeout_ms)

    def _get_client(self):
        if self._client is None:
            self._client = self._client_factory()
        return self._client

    def generate(self, *, model: Optional[str], system_prompt: str, contents: str, schema,
                 stage: str = "generate") -> str:
        if not self.settings.gemini_ready or not model:
            raise AssessError("GEMINI_DISABLED", 503)
        from google.genai import errors

        try:
            response = self._get_client().models.generate_content(
                model=model,
                contents=contents,
                config={
                    "system_instruction": system_prompt,
                    "temperature": 0,
                    "response_mime_type": "application/json",
                    "response_schema": schema,
                    **generation_extras(),
                },
            )
        except Exception as error:  # reduced to a code + sanitized detail
            detail = sanitize_upstream(error, model=model, stage=stage,
                                       secrets=(self.settings.gemini_api_key,))
            if isinstance(error, errors.ClientError):
                if error.code == 429:
                    raise AssessError("GEMINI_QUOTA", 429, detail) from None
                raise AssessError("GEMINI_REJECTED", 502, detail) from None
            if isinstance(error, errors.ServerError):
                if getattr(error, "code", None) == 504:
                    raise AssessError("GEMINI_TIMEOUT", 504, detail) from None
                raise AssessError("GEMINI_UNAVAILABLE", 503, detail) from None
            if "timeout" in type(error).__name__.lower():
                raise AssessError("GEMINI_TIMEOUT", 504, detail) from None
            raise AssessError("GEMINI_UNAVAILABLE", 503, detail) from None
        return response.text or ""


# ------------------------------------------------------------------ analyzer
class GeminiAnalyzer:
    """Assessment: the AI team's prompt and RequestAnalysis output schema."""

    def __init__(self, settings: Settings, client_factory: Optional[Callable] = None,
                 gateway: Optional[GeminiGateway] = None):
        self.settings = settings
        self.gateway = gateway or GeminiGateway(settings, client_factory)

    def analyze(self, text: str) -> StrictAnalysis:
        from classifier import SYSTEM_PROMPT
        from schemas import RequestAnalysis

        raw = self.gateway.generate(
            model=self.settings.gemini_model,
            system_prompt=SYSTEM_PROMPT,
            contents=text,
            schema=RequestAnalysis,
            stage="assessment",
        )
        try:
            return StrictAnalysis.model_validate_json(raw)
        except (ValidationError, ValueError, TypeError):
            raise AssessError("MODEL_OUTPUT_INVALID", 502) from None


def assess(request: AssessRequest, analysis: StrictAnalysis, model: str) -> dict:
    """The response MALAZ's remote adapter expects (contract fields only)."""
    need = analysis.need_type
    people = request.people_count or analysis.people_count  # same rule as main.py
    is_request = analysis.is_request
    # The summary the citizen reviewed in the assistant supersedes retracted
    # or corrected statements in the free text (same rule as MALAZ).
    summary = parse_reviewed_summary(request.text)
    if summary is not None:
        need = primary_need(summary.need_types) or need
        people = summary.people_count
        is_request = True
    score, reason = compute_priority(
        need,
        people,
        analysis.is_vulnerable,
        analysis.is_urgent,
        days_waiting=request.days_waiting,
        is_request=is_request,
    )
    return {
        "need_type": need,
        "people_count": people,
        "is_vulnerable": analysis.is_vulnerable,
        "is_urgent": analysis.is_urgent,
        "is_request": is_request,
        "priority_score": score,
        "priority_reason": reason,
        "provider": "gemini",
        "provider_version": model,
        "fallback_used": False,
    }
