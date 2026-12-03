# assess_api.py
# MALAZ assessment-only HTTP service (internal; bind to 127.0.0.1).
#
#   POST /v1/assess   bearer-authenticated; {text, people_count, days_waiting}
#                     → need, count, flags, priority (AI team's formula),
#                       provider "gemini", fallback_used false
#   POST /v1/conversation/turn  bearer-authenticated; one citizen message +
#                     structured context → understanding (MALAZ's
#                     conversation provider contract); stores nothing
#   GET  /health      liveness; details only for an authenticated caller
#
# Nothing else: no request creation, storage, tracking, centers or lists
# (the original main.py is not deployed). No database access.
#
# Start (see scripts/preview/ai-service.sh):
#   .venv/bin/python -m uvicorn assess_api:build_app --factory \
#       --host 127.0.0.1 --port 8000

from __future__ import annotations

import asyncio
import hmac
import json
import logging
from concurrent.futures import ThreadPoolExecutor
from typing import Optional

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException

from assess_core import AssessError, AssessRequest, GeminiAnalyzer, Settings, assess
from conversation_core import ConversationAnalyzer, TurnInput, valid_input

MAX_BODY_BYTES = 32 * 1024
log = logging.getLogger("malaz.assess")


def _error(status: int, code: str) -> JSONResponse:
    return JSONResponse({"error": {"code": code}}, status_code=status, headers={"cache-control": "no-store"})


def _authorized(request: Request, token: str) -> bool:
    header = request.headers.get("authorization", "")
    scheme, _, supplied = header.partition(" ")
    if scheme.lower() != "bearer" or not supplied:
        return False
    return hmac.compare_digest(supplied.encode("utf-8"), token.encode("utf-8"))


class _Rejected(Exception):
    def __init__(self, response):
        self.response = response


async def _read_json(request: Request, token: str):
    """Auth, media type, size limit and JSON parsing shared by both routes."""
    if not _authorized(request, token):
        raise _Rejected(_error(401, "UNAUTHORIZED"))
    if not request.headers.get("content-type", "").lower().startswith("application/json"):
        raise _Rejected(_error(415, "UNSUPPORTED_MEDIA_TYPE"))
    declared = request.headers.get("content-length")
    if declared and (not declared.isdigit() or int(declared) > MAX_BODY_BYTES):
        raise _Rejected(_error(413, "BODY_TOO_LARGE"))
    raw = b""
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > MAX_BODY_BYTES:
            raise _Rejected(_error(413, "BODY_TOO_LARGE"))
    try:
        return json.loads(raw)
    except (ValueError, UnicodeDecodeError):
        raise _Rejected(_error(400, "INVALID_JSON")) from None


def create_app(settings: Optional[Settings] = None, analyzer=None, conversation=None) -> FastAPI:
    settings = settings or Settings.from_env()
    analyzer = analyzer or GeminiAnalyzer(settings)
    conversation = conversation or ConversationAnalyzer(settings, analyzer.gateway)
    # Bounded worker pool shared by both routes: a slow upstream can never
    # pile up threads; when every worker is busy the service answers 503.
    pool = ThreadPoolExecutor(max_workers=settings.max_concurrency, thread_name_prefix="assess")
    slots = asyncio.Semaphore(settings.max_concurrency)
    app = FastAPI(title="MALAZ assessment service", docs_url=None, redoc_url=None, openapi_url=None)

    async def run_bounded(kind: str, work, argument, deadline_ms: int):
        """Runs one model call under MALAZ's deadline; returns (result, error).

        The deadline is enforced here (Google itself requires >= 10 s). A
        call that misses it is answered with 504 at once, but its worker
        slot stays taken until the thread really finishes, so the pool can
        never be oversubscribed: further requests get 503 SERVICE_BUSY.
        """
        if slots.locked():
            log.warning("%s refused: %s", kind, "SERVICE_BUSY")
            return None, _error(503, "SERVICE_BUSY")
        await slots.acquire()
        loop = asyncio.get_running_loop()
        future = loop.run_in_executor(pool, work, argument)
        release_later = False
        detail = {}
        try:
            result = await asyncio.wait_for(asyncio.shield(future), timeout=deadline_ms / 1000)
            return result, None
        except asyncio.TimeoutError:
            code, status = "GEMINI_TIMEOUT", 504
            release_later = True
            future.add_done_callback(lambda _done: slots.release())
        except AssessError as error:
            code, status, detail = error.code, error.status, error.detail
        except Exception:  # never leak provider exceptions
            code, status = "INTERNAL_ERROR", 500
        finally:
            if not release_later:
                slots.release()
        if detail:
            # Sanitized upstream facts for operators: no key, text or URL.
            log.warning("%s failed: %s %s", kind, code,
                        json.dumps(detail, ensure_ascii=False, sort_keys=True))
        else:
            log.warning("%s failed: %s", kind, code)
        response = _error(status, code)
        if detail.get("http_status") or detail.get("google_status"):
            response = JSONResponse(
                {"error": {"code": code, "upstream": {
                    "http_status": detail.get("http_status"),
                    "google_status": detail.get("google_status"),
                }}},
                status_code=status, headers={"cache-control": "no-store"},
            )
        return None, response

    @app.get("/health")
    async def health(request: Request):
        body = {"status": "ok"}
        if _authorized(request, settings.token):
            body["gemini"] = "ready" if settings.gemini_ready else "disabled"
        return JSONResponse(body, headers={"cache-control": "no-store"})

    @app.post("/v1/assess")
    async def assess_route(request: Request):
        try:
            payload = await _read_json(request, settings.token)
        except _Rejected as rejected:
            return rejected.response
        try:
            body = AssessRequest.model_validate(payload)
        except ValidationError:
            # No details: they could echo the citizen's text.
            return _error(400, "INVALID_REQUEST")
        if not body.text.strip():
            return _error(400, "INVALID_REQUEST")
        analysis, failure = await run_bounded("assessment", analyzer.analyze, body.text, settings.deadline_ms)
        if failure:
            return failure
        return JSONResponse(assess(body, analysis, settings.gemini_model), headers={"cache-control": "no-store"})

    @app.post("/v1/conversation/turn")
    async def conversation_route(request: Request):
        try:
            payload = await _read_json(request, settings.token)
        except _Rejected as rejected:
            return rejected.response
        try:
            turn = TurnInput.model_validate(payload)
        except ValidationError:
            return _error(400, "INVALID_REQUEST")
        if not valid_input(turn):
            return _error(400, "INVALID_REQUEST")
        # Stateless: nothing from the turn is stored or logged.
        answer, failure = await run_bounded(
            "conversation", conversation.understand, turn, settings.conversation_deadline_ms
        )
        if failure:
            return failure
        return JSONResponse(answer, headers={"cache-control": "no-store"})

    @app.exception_handler(StarletteHTTPException)
    async def http_error(_request, exc):
        codes = {404: "NOT_FOUND", 405: "METHOD_NOT_ALLOWED"}
        return _error(exc.status_code, codes.get(exc.status_code, "HTTP_ERROR"))

    app.state.pool = pool
    return app


def build_app() -> FastAPI:
    """uvicorn factory: settings come from the environment (fails fast).

    Precedence: the real process environment (deployment, container, the
    preview scripts) first, then the allowed keys of ai/.env (local_env.py;
    never executed as shell). GEMINI_ENABLED and the service token are never
    read from the file. The file is optional: without it (or without a key)
    the service starts with Gemini disabled.
    """
    import local_env

    local_env.load_into_environ()
    return create_app()
