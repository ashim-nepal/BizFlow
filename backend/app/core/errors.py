"""Standard error envelope + FastAPI exception handlers (T-201).

Every error response looks like:

    { "error": { "code": "...", "message": "...", "details": [...], "request_id": "..." } }

Codes are stable, UPPER_SNAKE identifiers the frontend maps to friendly
messages.  Internal exception details never leave the process.
"""

import logging
import re
import uuid
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from slowapi.errors import RateLimitExceeded
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger("bizflow.errors")

# HTTP status -> default code for plain Starlette HTTPExceptions
_STATUS_CODES: dict[int, str] = {
    400: "BAD_REQUEST",
    401: "UNAUTHORIZED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    405: "METHOD_NOT_ALLOWED",
    409: "CONFLICT",
    410: "GONE",
    422: "VALIDATION_ERROR",
    429: "RATE_LIMITED",
    500: "INTERNAL_ERROR",
    503: "SERVICE_UNAVAILABLE",
}

_SAFE_STATUS_MESSAGES: dict[int, str] = {
    400: "The request could not be processed.",
    401: "Authentication is required.",
    403: "You do not have permission to perform this action.",
    404: "The requested resource was not found.",
    405: "This method is not allowed.",
    409: "The request conflicts with the current state.",
    410: "This resource is no longer available.",
    422: "Some of the provided values are invalid.",
    429: "Too many requests. Please slow down and try again shortly.",
    500: "Something went wrong on our end. Please try again.",
    503: "The service is temporarily unavailable.",
}

# Friendly messages for routes that opt into a custom 429 code via slowapi's
# error_message (must be an UPPER_SNAKE token to be recognized as a code).
_RATE_LIMIT_MESSAGES: dict[str, str] = {
    "DEMO_RATE_LIMITED": "Too many demo requests from your connection. Please try again in an hour.",
}


class AppError(Exception):
    """Application error carrying a stable code, message and HTTP status."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        *,
        details: list[dict[str, Any]] | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details
        self.headers = headers or {}


class UnauthorizedError(AppError):
    def __init__(self, code: str = "UNAUTHORIZED", message: str = "Authentication is required.") -> None:
        super().__init__(401, code, message)


class ForbiddenError(AppError):
    def __init__(self, code: str = "FORBIDDEN", message: str = "You do not have permission to perform this action.") -> None:
        super().__init__(403, code, message)


class NotFoundError(AppError):
    def __init__(self, code: str = "NOT_FOUND", message: str = "The requested resource was not found.") -> None:
        super().__init__(404, code, message)


class ConflictError(AppError):
    def __init__(self, code: str = "CONFLICT", message: str = "The request conflicts with the current state.") -> None:
        super().__init__(409, code, message)


class ValidationAppError(AppError):
    def __init__(self, message: str = "Some of the provided values are invalid.", *, details: list[dict[str, Any]] | None = None) -> None:
        super().__init__(422, "VALIDATION_ERROR", message, details=details)


def _request_id(request: Request) -> str:
    return getattr(request.state, "request_id", None) or str(uuid.uuid4())


def _retry_after_seconds(exc: RateLimitExceeded) -> int | None:
    """Seconds until the current rate-limit window resets (fixed window)."""
    explicit = getattr(exc, "retry_after", None)
    if explicit:
        return int(explicit)
    limit = getattr(exc, "limit", None)
    item = getattr(limit, "limit", None)
    getter = getattr(item, "get_expiry", None)
    if callable(getter):
        try:
            seconds = int(getter())
            return seconds if seconds > 0 else None
        except Exception:
            return None
    return None


def error_payload(
    code: str,
    message: str,
    request_id: str,
    *,
    details: list[dict[str, Any]] | None = None,
    extra: dict[str, Any] | None = None,
) -> dict[str, Any]:
    error: dict[str, Any] = {"code": code, "message": message, "request_id": request_id}
    if details:
        error["details"] = details
    if extra:
        error.update(extra)
    return {"error": error}


def _json(status_code: int, payload: dict[str, Any], headers: dict[str, str] | None = None) -> JSONResponse:
    return JSONResponse(status_code=status_code, content=payload, headers=headers)


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app_error(request: Request, exc: AppError) -> JSONResponse:
        return _json(
            exc.status_code,
            error_payload(exc.code, exc.message, _request_id(request), details=exc.details),
            headers=exc.headers,
        )

    @app.exception_handler(StarletteHTTPException)
    async def _http_exception(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = _STATUS_CODES.get(exc.status_code, "ERROR")
        detail = exc.detail
        if isinstance(detail, dict) and "code" in detail and "message" in detail:
            code = str(detail["code"])
            message = str(detail["message"])
        elif isinstance(detail, str) and detail and exc.status_code < 500:
            message = detail
        else:
            message = _SAFE_STATUS_MESSAGES.get(exc.status_code, "The request could not be processed.")
        return _json(
            exc.status_code,
            error_payload(code, message, _request_id(request)),
            headers=getattr(exc, "headers", None),
        )

    @app.exception_handler(RequestValidationError)
    async def _validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
        details = [
            {
                "field": ".".join(str(p) for p in err.get("loc", ()) if p != "body"),
                "message": err.get("msg", "Invalid value."),
            }
            for err in exc.errors()
        ]
        return _json(
            422,
            error_payload(
                "VALIDATION_ERROR",
                "Some of the provided values are invalid.",
                _request_id(request),
                details=details,
            ),
        )

    @app.exception_handler(RateLimitExceeded)
    async def _rate_limited(request: Request, exc: RateLimitExceeded) -> JSONResponse:
        retry_after = _retry_after_seconds(exc)
        headers = {"Retry-After": str(retry_after)} if retry_after else None

        # Routes may opt into a stable code via slowapi's error_message
        # (e.g. DEMO_RATE_LIMITED): an UPPER_SNAKE token is treated as the
        # code, anything else falls back to the generic RATE_LIMITED.
        code = "RATE_LIMITED"
        message = "Too many requests. Please slow down and try again shortly."
        detail = getattr(exc, "detail", None)
        if isinstance(detail, str) and re.fullmatch(r"[A-Z][A-Z0-9_]{2,}", detail):
            code = detail
            message = _RATE_LIMIT_MESSAGES.get(code, message)

        return _json(
            429,
            error_payload(
                code,
                message,
                _request_id(request),
                extra={"retry_after": retry_after} if retry_after else None,
            ),
            headers=headers,
        )

    @app.exception_handler(Exception)
    async def _unhandled(request: Request, exc: Exception) -> JSONResponse:
        rid = _request_id(request)
        logger.exception("Unhandled error request_id=%s path=%s", rid, request.url.path)
        return _json(
            500,
            error_payload(
                "INTERNAL_ERROR",
                "Something went wrong on our end. Please try again.",
                rid,
            ),
        )
