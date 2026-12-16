"""Request logging: per-request ID, structured access logs, no secrets."""

import logging
import time
import uuid

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

REQUEST_ID_HEADER = "X-Request-ID"

# Query params whose values must never be logged.
_REDACT_QUERY_KEYS = {
    "token",
    "password",
    "secret",
    "csrf",
    "token_hash",
    "password_hash",
    "session",
    "api_key",
    "apikey",
    "authorization",
    "auth",
}


def configure_logging(debug: bool = False) -> None:
    level = logging.DEBUG if debug else logging.INFO
    logging.basicConfig(
        level=level,
        format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
    )
    # Keep noisy third-party loggers down unless debugging.
    if not debug:
        logging.getLogger("uvicorn.access").setLevel(logging.WARNING)


class RequestLoggingMiddleware(BaseHTTPMiddleware):
    """Assigns a request ID and logs method/path/status/duration.

    Never logs request bodies, cookies, authorization headers, or query
    parameter values for sensitive keys.
    """

    async def dispatch(self, request: Request, call_next) -> Response:
        request_id = request.headers.get(REQUEST_ID_HEADER) or str(uuid.uuid4())
        request.state.request_id = request_id
        started = time.perf_counter()

        response = await call_next(request)

        duration_ms = (time.perf_counter() - started) * 1000
        status = response.status_code
        logger = logging.getLogger("bizflow.request")
        log = logger.warning if status >= 500 else logger.info
        log(
            "%s %s -> %d (%.1f ms) request_id=%s",
            request.method,
            _safe_path(request),
            status,
            duration_ms,
            request_id,
        )
        response.headers[REQUEST_ID_HEADER] = request_id
        return response


def _safe_path(request: Request) -> str:
    path = request.url.path
    query = request.url.query
    if not query:
        return path
    safe_parts = []
    for part in query.split("&"):
        key = part.split("=", 1)[0]
        safe_parts.append(f"{key}=REDACTED" if key in _REDACT_QUERY_KEYS else part)
    return f"{path}?{'&'.join(safe_parts)}"
