# assess_api.py
# MALAZ assessment-only HTTP service (internal; bind to 127.0.0.1).
#
#   POST /v1/assess   bearer-authenticated; {text, people_count, days_waiting}
#                     → need, count, flags, priority (AI team's formula),
#                       provider "gemini", fallback_used false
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


def create_app(settings: Optional[Settings] = None, analyzer=None) -> FastAPI:
    settings = settings or Settings.from_env()
    analyzer = analyzer or GeminiAnalyzer(settings)
    # Bounded worker pool: a slow upstream can never pile up threads; when
    # every worker is busy the service answers 503 at once.
    pool = ThreadPoolExecutor(max_workers=settings.max_concurrency, thread_name_prefix="assess")
    slots = asyncio.Semaphore(settings.max_concurrency)
    app = FastAPI(title="MALAZ assessment service", docs_url=None, redoc_url=None, openapi_url=None)

    @app.get("/health")
    async def health(request: Request):
        body = {"status": "ok"}
        if _authorized(request, settings.token):
            body["gemini"] = "ready" if settings.gemini_ready else "disabled"
        return JSONResponse(body, headers={"cache-control": "no-store"})

    @app.post("/v1/assess")
    async def assess_route(request: Request):
        if not _authorized(request, settings.token):
            return _error(401, "UNAUTHORIZED")
        if not request.headers.get("content-type", "").lower().startswith("application/json"):
            return _error(415, "UNSUPPORTED_MEDIA_TYPE")
        declared = request.headers.get("content-length")
        if declared and (not declared.isdigit() or int(declared) > MAX_BODY_BYTES):
            return _error(413, "BODY_TOO_LARGE")
        raw = b""
        async for chunk in request.stream():
            raw += chunk
            if len(raw) > MAX_BODY_BYTES:
                return _error(413, "BODY_TOO_LARGE")
        try:
            payload = json.loads(raw)
        except (ValueError, UnicodeDecodeError):
            return _error(400, "INVALID_JSON")
        try:
            body = AssessRequest.model_validate(payload)
        except ValidationError:
            # No details: they could echo the citizen's text.
            return _error(400, "INVALID_REQUEST")
        if not body.text.strip():
            return _error(400, "INVALID_REQUEST")

        if slots.locked():
            log.warning("assessment refused: %s", "SERVICE_BUSY")
            return _error(503, "SERVICE_BUSY")
        async with slots:
            loop = asyncio.get_running_loop()
            try:
                analysis = await asyncio.wait_for(
                    loop.run_in_executor(pool, analyzer.analyze, body.text),
                    timeout=settings.deadline_ms / 1000,
                )
            except asyncio.TimeoutError:
                log.warning("assessment failed: %s", "GEMINI_TIMEOUT")
                return _error(504, "GEMINI_TIMEOUT")
            except AssessError as error:
                log.warning("assessment failed: %s", error.code)
                return _error(error.status, error.code)
            except Exception:  # never leak provider exceptions
                log.warning("assessment failed: %s", "INTERNAL_ERROR")
                return _error(500, "INTERNAL_ERROR")
        return JSONResponse(assess(body, analysis, settings.gemini_model), headers={"cache-control": "no-store"})

    @app.exception_handler(StarletteHTTPException)
    async def http_error(_request, exc):
        codes = {404: "NOT_FOUND", 405: "METHOD_NOT_ALLOWED"}
        return _error(exc.status_code, codes.get(exc.status_code, "HTTP_ERROR"))

    app.state.pool = pool
    return app


def build_app() -> FastAPI:
    """uvicorn factory: settings come from the environment (fails fast)."""
    # classifier.py loads ai/.env (python-dotenv) when first imported; load
    # it here too so a local .env works the same way. Real keys belong in
    # the server environment or a secret file, never in Git.
    from dotenv import load_dotenv

    load_dotenv()
    return create_app()
