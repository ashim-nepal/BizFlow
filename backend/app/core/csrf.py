"""CSRF protection for cookie-authenticated state-changing requests (T-210).

Strategy — double-submit token + origin check:

1. The client obtains a token via ``GET /api/v1/auth/csrf``.  The server
   sets a readable (non-HttpOnly) ``bizflow_csrf`` cookie and returns the
   same value in the body.
2. Every state-changing request (POST/PUT/PATCH/DELETE) under ``/api/v1``
   must echo the token in the ``X-CSRF-Token`` header.  The header is
   compared to the cookie in constant time.
3. When a browser sends an ``Origin`` header it must match an allowed
   frontend origin (CORS allowlist + FRONTEND_URL).

Without the cookie (client never bootstrapped) or with a mismatch, the
request is rejected with ``403 CSRF_TOKEN_INVALID``.  Non-browser clients
still need the token pair, so the contract is uniform.
"""

import logging

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse

from app.core.config import settings
from app.core.errors import error_payload
from app.core.security import generate_token, tokens_equal

logger = logging.getLogger("bizflow.csrf")

CSRF_COOKIE_NAME = "bizflow_csrf"
CSRF_HEADER_NAME = "X-CSRF-Token"
_MUTATING_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})
_API_PREFIX = "/api/v1"


def _allowed_origins() -> set[str]:
    origins = set(settings.cors_origins_list)
    origins.add(settings.frontend_url.rstrip("/"))
    return {o.rstrip("/") for o in origins}


def issue_csrf_token() -> str:
    return generate_token(24)


def csrf_cookie_params() -> dict:
    """Cookie attributes shared by issuing and clearing the CSRF cookie."""
    return {
        "key": CSRF_COOKIE_NAME,
        "httponly": False,  # JS must read it to echo in the header
        "secure": settings.session_cookie_secure,
        "samesite": settings.session_cookie_samesite,
        "path": "/",
        "max_age": settings.session_ttl_seconds,
    }


class CSRFMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        if request.method not in _MUTATING_METHODS or not request.url.path.startswith(_API_PREFIX):
            return await call_next(request)

        failure = _validate(request)
        if failure:
            code, message = failure
            rid = getattr(request.state, "request_id", None) or "unknown"
            logger.warning(
                "CSRF rejected method=%s path=%s reason=%s origin=%s",
                request.method,
                request.url.path,
                code,
                request.headers.get("origin", "-"),
            )
            return JSONResponse(
                status_code=403,
                content=error_payload(code, message, rid),
            )
        return await call_next(request)


def _validate(request: Request) -> tuple[str, str] | None:
    origin = request.headers.get("origin")
    if origin is not None:
        normalized = origin.rstrip("/")
        if normalized not in _allowed_origins():
            return ("CSRF_ORIGIN_REJECTED", "Request origin is not allowed.")

    cookie_token = request.cookies.get(CSRF_COOKIE_NAME, "")
    header_token = request.headers.get(CSRF_HEADER_NAME, "")
    if not cookie_token or not header_token:
        return (
            "CSRF_TOKEN_MISSING",
            "Missing CSRF token. GET /api/v1/auth/csrf first and send the token in the X-CSRF-Token header.",
        )
    if not tokens_equal(cookie_token, header_token):
        return ("CSRF_TOKEN_INVALID", "CSRF token mismatch.")
    return None
