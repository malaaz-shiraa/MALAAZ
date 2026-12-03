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

MODEL_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:+-]{0,79}$")
TOKEN = re.compile(r"^[\x21-\x7e]{32,512}$")
MAX_TEXT_CHARS = 5000
# MALAZ waits 3000 ms in total (AI_REMOTE_TIMEOUT_MS); the service must
# answer, or fail, well before that.
MAX_DEADLINE_MS = 2800


class ConfigError(ValueError):
    pass


class AssessError(Exception):
    """A controlled failure: an error code and an HTTP status, nothing else."""

    def __init__(self, code: str, status: int):
        super().__init__(code)
        self.code = code
        self.status = status


@dataclass(frozen=True)
class Settings:
    token: str
    gemini_enabled: bool
    gemini_model: Optional[str]
    gemini_api_key: Optional[str]
    deadline_ms: int
    max_concurrency: int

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
            deadline = int(env.get("ASSESS_DEADLINE_MS", "2500"))
            concurrency = int(env.get("ASSESS_MAX_CONCURRENCY", "4"))
        except ValueError as error:
            raise ConfigError("ASSESS_DEADLINE_MS and ASSESS_MAX_CONCURRENCY must be integers") from error
        if not 200 <= deadline <= MAX_DEADLINE_MS:
            raise ConfigError(f"ASSESS_DEADLINE_MS must be 200-{MAX_DEADLINE_MS}")
        if not 1 <= concurrency <= 32:
            raise ConfigError("ASSESS_MAX_CONCURRENCY must be 1-32")
        return Settings(token, enabled, model, key, deadline, concurrency)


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


# ------------------------------------------------------------------ analyzer
class GeminiAnalyzer:
    """One Gemini call with the AI team's prompt and output schema.

    `client_factory` builds a google-genai client; tests inject a fake.
    """

    def __init__(self, settings: Settings, client_factory: Optional[Callable] = None):
        self.settings = settings
        self._client_factory = client_factory or self._real_client
        self._client = None

    def _real_client(self):
        from google import genai
        from google.genai import types

        return genai.Client(
            api_key=self.settings.gemini_api_key,
            http_options=types.HttpOptions(
                timeout=self.settings.deadline_ms,
                retry_options=types.HttpRetryOptions(attempts=1),
            ),
        )

    def _get_client(self):
        if self._client is None:
            self._client = self._client_factory()
        return self._client

    def analyze(self, text: str) -> StrictAnalysis:
        if not self.settings.gemini_ready:
            raise AssessError("GEMINI_DISABLED", 503)
        from classifier import SYSTEM_PROMPT
        from google.genai import errors
        from schemas import RequestAnalysis

        try:
            response = self._get_client().models.generate_content(
                model=self.settings.gemini_model,
                contents=text,
                config={
                    "system_instruction": SYSTEM_PROMPT,
                    "temperature": 0,
                    "response_mime_type": "application/json",
                    "response_schema": RequestAnalysis,
                },
            )
        except errors.ClientError as error:
            if error.code == 429:
                raise AssessError("GEMINI_QUOTA", 429) from None
            raise AssessError("GEMINI_REJECTED", 502) from None
        except errors.ServerError:
            raise AssessError("GEMINI_UNAVAILABLE", 503) from None
        except Exception as error:  # transport errors, timeouts
            name = type(error).__name__.lower()
            if "timeout" in name:
                raise AssessError("GEMINI_TIMEOUT", 504) from None
            raise AssessError("GEMINI_UNAVAILABLE", 503) from None
        try:
            return StrictAnalysis.model_validate_json(response.text or "")
        except (ValidationError, ValueError, TypeError):
            raise AssessError("MODEL_OUTPUT_INVALID", 502) from None


def assess(request: AssessRequest, analysis: StrictAnalysis, model: str) -> dict:
    """The response MALAZ's remote adapter expects (contract fields only)."""
    people = request.people_count or analysis.people_count  # same rule as main.py
    score, reason = compute_priority(
        analysis.need_type,
        people,
        analysis.is_vulnerable,
        analysis.is_urgent,
        days_waiting=request.days_waiting,
        is_request=analysis.is_request,
    )
    return {
        "need_type": analysis.need_type,
        "people_count": people,
        "is_vulnerable": analysis.is_vulnerable,
        "is_urgent": analysis.is_urgent,
        "is_request": analysis.is_request,
        "priority_score": score,
        "priority_reason": reason,
        "provider": "gemini",
        "provider_version": model,
        "fallback_used": False,
    }
