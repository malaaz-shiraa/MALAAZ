# gemini_setup.py
# Configuration checks and Gemini model verification for the MALAZ AI
# service (MALAZ addition). Run through scripts/preview/ai-service.sh:
#
#   python gemini_setup.py check [--require-models]   offline checks only
#   python gemini_setup.py verify [--reselect]        lists models with your
#       key, probes up to 3 stable Flash-Lite/Flash candidates with the real
#       assessment and conversation schemas (synthetic text), and saves the
#       verified model ids into ai/.env (the API key line is never touched)
#
# Never prints the API key or raw provider errors. Does not change models
# at service runtime: the service only uses what is saved in ai/.env (or
# provided by the deployment environment).

from __future__ import annotations

import argparse
import importlib
import json
import re
import sys
import time
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, List, Optional

import local_env

REPORT_PATH = Path(__file__).with_name("model-selection.local.json")
MAX_PROBES = 3
EXCLUDED = re.compile(
    r"preview|exp|experimental|latest|image|audio|tts|live|native|embedding|vision|thinking|"
    r"robotics|computer|customtools|learnlm|aqa|imagen|veo",
    re.IGNORECASE,
)
RUNTIME_MODULES = ("fastapi", "uvicorn", "pydantic", "google.genai", "dotenv")


@dataclass
class Probe:
    model: str
    assessment_ok: bool = False
    conversation_ok: bool = False
    assessment_ms: Optional[int] = None
    conversation_ms: Optional[int] = None
    error: Optional[str] = None
    upstream: Optional[dict] = None  # sanitized (status codes, short message)


@dataclass
class Selection:
    candidates: List[str] = field(default_factory=list)
    probes: List[Probe] = field(default_factory=list)
    chosen: Optional[str] = None
    reason: str = ""


# ------------------------------------------------------------- candidates
def _version(name: str):
    numbers = re.findall(r"(\d+(?:\.\d+)?)", name.split("gemini-", 1)[-1])
    return tuple(float(n) for n in numbers[:1]) or (0.0,)


def rank_candidates(models) -> List[str]:
    """Stable text models that support generateContent, cheapest/fastest
    first: Flash-Lite before Flash, newest version first."""
    names = []
    for model in models:
        name = (getattr(model, "name", "") or "").removeprefix("models/")
        actions = getattr(model, "supported_actions", None) or []
        if not name.startswith("gemini-") or "flash" not in name:
            continue
        if "generateContent" not in actions or EXCLUDED.search(name):
            continue
        names.append(name)
    unique = sorted(set(names), key=lambda n: (0 if "flash-lite" in n else 1, tuple(-v for v in _version(n)), len(n), n))
    return unique


# ------------------------------------------------------------------ probes
SYNTHETIC_ASSESS = "احنا 5 ومعانا طفل صغير ومحتاجين مياه للشرب"
SYNTHETIC_TURN = {
    "message": "عندي طفلين ومحتاجين أكل ومياه",
    "context": {
        "pending_field": None,
        "draft": {"has_description": False, "need_types": [], "people_count": None,
                  "people_count_status": "not_mentioned"},
        "asked": [],
    },
}


def _error_code(error: Exception) -> str:
    """Model-listing failures reduced to a code (no provider text)."""
    from google.genai import errors

    if isinstance(error, errors.ClientError):
        return {400: "REJECTED", 401: "KEY_REJECTED", 403: "KEY_REJECTED", 404: "NOT_FOUND",
                429: "QUOTA"}.get(error.code, f"CLIENT_{error.code}")
    if isinstance(error, errors.ServerError):
        return "UNAVAILABLE"
    return "TIMEOUT" if "timeout" in type(error).__name__.lower() else "UNREACHABLE"


def probe(client, model: str) -> Probe:
    """Exactly the runtime path: the service's analyzers, request builders,
    client configuration and strict validation, with the runtime deadlines
    (a model slower than MALAZ's budget would only produce fallbacks)."""
    from assess_core import AssessError, GeminiAnalyzer, GeminiGateway, Settings
    from conversation_core import ConversationAnalyzer, TurnInput

    settings = Settings.from_env({
        "MALAZ_AI_SERVICE_TOKEN": "verify-" + "x" * 32, "GEMINI_ENABLED": "1",
        "GEMINI_MODEL": model, "GEMINI_CONVERSATION_MODEL": model, "GEMINI_API_KEY": "verify-only",
    })
    gateway = GeminiGateway(settings, client_factory=lambda: client)
    calls = (
        ("assessment", lambda: GeminiAnalyzer(settings, gateway=gateway).analyze(SYNTHETIC_ASSESS),
         settings.deadline_ms),
        ("conversation", lambda: ConversationAnalyzer(settings, gateway).understand(
            TurnInput.model_validate(SYNTHETIC_TURN)), settings.conversation_deadline_ms),
    )
    result = Probe(model)
    for kind, call, budget_ms in calls:
        started = time.monotonic()
        try:
            call()
        except AssessError as error:
            result.error = {
                "GEMINI_QUOTA": "QUOTA", "MODEL_OUTPUT_INVALID": f"{kind.upper()}_OUTPUT_INVALID",
            }.get(error.code, error.code)
            detail = error.detail or {}
            if detail.get("http_status") in (401, 403):
                result.error = "KEY_REJECTED"
            elif detail.get("http_status") == 404:
                result.error = "MODEL_NOT_FOUND"
            if detail:
                result.upstream = {k: detail.get(k) for k in ("http_status", "google_status", "message")}
            return result
        elapsed = int((time.monotonic() - started) * 1000)
        setattr(result, f"{kind}_ms", elapsed)
        if elapsed > budget_ms:
            result.error = f"{kind.upper()}_TOO_SLOW ({elapsed} ms > {budget_ms} ms)"
            return result
        setattr(result, f"{kind}_ok", True)
    return result


# ----------------------------------------------------------------- verify
def default_client_factory(api_key: str):
    # The same client configuration as the running service.
    from assess_core import build_gemini_client

    return build_gemini_client(api_key)


def verify(env_path: Path = local_env.ENV_PATH, *, reselect: bool = False,
           client_factory: Callable = default_client_factory, out=print,
           report_path: Path = REPORT_PATH) -> int:
    values = local_env.read(env_path)
    problem = local_env.key_problem(values.get("GEMINI_API_KEY"))
    if problem:
        out(f"FAIL  {problem}")
        return 2
    client = client_factory(values["GEMINI_API_KEY"])
    selection = Selection()
    try:
        available = list(client.models.list())
    except Exception as error:  # noqa: BLE001
        code = _error_code(error)
        out(f"FAIL  could not list models with this key ({code})")
        return 3
    out(f"ok    key accepted: {len(available)} models visible to it")
    configured = values.get("GEMINI_MODEL") or None
    if configured and not reselect:
        selection.candidates = [configured]
        out(f"ok    keeping the configured model {configured} (use --reselect to choose again)")
    else:
        selection.candidates = rank_candidates(available)
        out(f"ok    stable Flash-Lite/Flash candidates: {', '.join(selection.candidates[:MAX_PROBES]) or 'none'}")
    for model in selection.candidates[:MAX_PROBES]:
        result = probe(client, model)
        selection.probes.append(result)
        if result.assessment_ok and result.conversation_ok:
            selection.chosen = model
            out(f"ok    {model}: structured JSON verified (assessment {result.assessment_ms} ms, "
                f"conversation {result.conversation_ms} ms)")
            break
        upstream = result.upstream or {}
        extra = (f" — upstream {upstream.get('http_status')} {upstream.get('google_status')}: "
                 f"{upstream.get('message')}") if upstream else ""
        out(f"--    {model}: not usable ({result.error}){extra}")
        if result.error == "QUOTA":
            break  # do not spend more calls
    if not selection.chosen:
        selection.reason = "no candidate passed both structured-output probes"
        _write_report(selection, report_path)
        out("FAIL  no verified model; nothing was changed in ai/.env")
        return 4
    selection.reason = (
        "first stable model (Flash-Lite preferred for latency and cost, newest version first; "
        "preview/experimental excluded) that returned valid structured JSON for both the "
        "assessment and the conversation schema; used for both tasks"
    )
    conversation = values.get("GEMINI_CONVERSATION_MODEL") or None
    if reselect or not conversation:
        conversation = selection.chosen
    local_env.update({"GEMINI_MODEL": selection.chosen, "GEMINI_CONVERSATION_MODEL": conversation}, env_path)
    _write_report(selection, report_path)
    out(f"ok    saved GEMINI_MODEL={selection.chosen} and GEMINI_CONVERSATION_MODEL={conversation} in ai/.env")
    out(f"ok    selection report: {report_path.name} (local, not committed)")
    return 0


def _write_report(selection: Selection, path: Path) -> None:
    body = {
        "checked_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        **asdict(selection),
    }
    path.write_text(json.dumps(body, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


# ------------------------------------------------------------------ check
def check(env_path: Path = local_env.ENV_PATH, *, require_models: bool = False, out=print) -> int:
    failures = 0
    for module in RUNTIME_MODULES:
        try:
            importlib.import_module(module)
        except ImportError:
            out(f"FAIL  Python dependency missing: {module} (pip install -r requirements-assess.txt)")
            failures += 1
    if not failures:
        out(f"ok    Python {sys.version.split()[0]} with the service dependencies")
    if not env_path.exists():
        out("FAIL  ai/.env is missing (copy ai/.env.example)")
        return 1
    state = local_env.secure_permissions(env_path)
    if state == "ok":
        out("ok    ai/.env is private (mode 600)")
    else:
        out("WARN  this drive cannot store file permissions (e.g. NTFS): ai/.env stays readable "
            "by other local accounts; keep the key on a single-user machine or use an "
            "environment variable instead")
    try:
        values = local_env.read(env_path)
    except local_env.EnvFileError as error:
        out(f"FAIL  ai/.env: {error}")
        return 1
    problem = local_env.key_problem(values.get("GEMINI_API_KEY"))
    if problem:
        out(f"FAIL  {problem}")
        failures += 1
    else:
        out("ok    GEMINI_API_KEY is set (not shown)")
    for key in ("GEMINI_MODEL", "GEMINI_CONVERSATION_MODEL"):
        value = values.get(key)
        if value and not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.:+-]{0,79}", value):
            out(f"FAIL  {key} is not a valid model id")
            failures += 1
        elif value:
            out(f"ok    {key}={value}")
        elif require_models:
            out(f"FAIL  {key} is empty: run scripts/preview/ai-service.sh verify")
            failures += 1
        else:
            out(f"--    {key} not set yet (set by verify)")
    return 1 if failures else 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog="gemini_setup.py")
    sub = parser.add_subparsers(dest="command", required=True)
    check_parser = sub.add_parser("check")
    check_parser.add_argument("--require-models", action="store_true")
    verify_parser = sub.add_parser("verify")
    verify_parser.add_argument("--reselect", action="store_true")
    args = parser.parse_args(argv)
    if args.command == "check":
        return check(require_models=args.require_models)
    code = check()
    if code:
        return code
    return verify(reselect=args.reselect)


if __name__ == "__main__":
    sys.exit(main())
