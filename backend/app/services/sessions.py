"""Server-side session lifecycle (T-204).

Raw token → SHA-256 hash in the DB → HttpOnly cookie to the browser.
The raw token exists only in the cookie; the database never sees it.
"""

import logging
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.responses import Response

from app.core.config import settings
from app.core.security import generate_token, hash_token
from app.models import User, UserSession
from app.models.base import utcnow

logger = logging.getLogger("bizflow.sessions")

# Skip last_used_at writes more often than this (write amplification guard).
_TOUCH_INTERVAL = timedelta(seconds=60)


def create_session(
    db: Session,
    user: User,
    *,
    ip: str | None = None,
    user_agent: str | None = None,
    max_age: int | None = None,
) -> tuple[UserSession, str]:
    """Create a session row and return ``(row, raw_token)``."""
    raw_token = generate_token(32)
    ttl = max_age if max_age is not None else settings.session_ttl_seconds
    session = UserSession(
        user_id=user.id,
        token_hash=hash_token(raw_token),
        expires_at=utcnow() + timedelta(seconds=ttl),
        ip=_trim(ip, 45),
        user_agent=_trim(user_agent, 512),
    )
    db.add(session)
    db.flush()
    return session, raw_token


def find_session_by_token(db: Session, raw_token: str) -> UserSession | None:
    """Look up a live (not revoked, not expired) session by raw token."""
    if not raw_token:
        return None
    now = utcnow()
    stmt = select(UserSession).where(
        UserSession.token_hash == hash_token(raw_token),
        UserSession.revoked_at.is_(None),
        UserSession.expires_at > now,
    )
    return db.execute(stmt).scalars().first()


def touch_session(db: Session, session: UserSession) -> None:
    now = utcnow()
    if session.last_used_at is None or now - session.last_used_at > _TOUCH_INTERVAL:
        session.last_used_at = now
        db.flush()


def revoke_session(db: Session, session: UserSession) -> None:
    if session.revoked_at is None:
        session.revoked_at = utcnow()
        db.flush()


def revoke_all_user_sessions(
    db: Session,
    user_id: uuid.UUID,
    *,
    except_session_id: uuid.UUID | None = None,
) -> int:
    now = utcnow()
    sessions = db.execute(
        select(UserSession).where(
            UserSession.user_id == user_id,
            UserSession.revoked_at.is_(None),
            UserSession.expires_at > now,
        )
    ).scalars().all()
    revoked = 0
    for session in sessions:
        if except_session_id is not None and session.id == except_session_id:
            continue
        session.revoked_at = now
        revoked += 1
    if revoked:
        db.flush()
    return revoked


def list_active_sessions(db: Session, user_id: uuid.UUID) -> list[UserSession]:
    now = utcnow()
    stmt = (
        select(UserSession)
        .where(
            UserSession.user_id == user_id,
            UserSession.revoked_at.is_(None),
            UserSession.expires_at > now,
        )
        .order_by(UserSession.created_at.desc())
    )
    return list(db.execute(stmt).scalars().all())


def seconds_until_expiry(session: UserSession) -> int:
    delta = session.expires_at - datetime.now(timezone.utc)
    return max(0, int(delta.total_seconds()))


# --------------------------------------------------------------------------
# Cookie plumbing
# --------------------------------------------------------------------------


def set_session_cookie(response: Response, raw_token: str, *, max_age: int | None = None) -> None:
    response.set_cookie(
        key=settings.session_cookie_name,
        value=raw_token,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite=settings.session_cookie_samesite,
        max_age=max_age if max_age is not None else settings.session_ttl_seconds,
        path="/",
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(
        key=settings.session_cookie_name,
        path="/",
        secure=settings.session_cookie_secure,
        samesite=settings.session_cookie_samesite,
        httponly=True,
    )


def _trim(value: str | None, limit: int) -> str | None:
    if value is None:
        return None
    return value[:limit]
