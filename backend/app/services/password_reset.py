"""Password recovery tokens (T-216 / T-217).

Short-lived (30 min), single-use, stored only as SHA-256 digests.
Requesting a new token invalidates any outstanding ones for that user.
"""

import logging
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import generate_token, hash_token
from app.models import PasswordResetToken, User
from app.models.base import utcnow

logger = logging.getLogger("bizflow.password_reset")

RESET_TOKEN_TTL_MINUTES = 30


def issue_reset_token(db: Session, user: User, *, ip: str | None = None) -> str:
    """Invalidate outstanding tokens, create a new one, return the raw token."""
    now = utcnow()
    outstanding = db.execute(
        select(PasswordResetToken).where(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.used_at.is_(None),
        )
    ).scalars().all()
    for token in outstanding:
        token.used_at = now  # superseded

    raw_token = generate_token(32)
    db.add(
        PasswordResetToken(
            user_id=user.id,
            token_hash=hash_token(raw_token),
            expires_at=now + timedelta(minutes=RESET_TOKEN_TTL_MINUTES),
            ip=ip[:45] if ip else None,
        )
    )
    db.flush()
    return raw_token


def consume_reset_token(db: Session, raw_token: str) -> User | None:
    """Validate and mark used.  Returns the user on success, else None."""
    if not raw_token:
        return None
    now = utcnow()
    row = db.execute(
        select(PasswordResetToken).where(
            PasswordResetToken.token_hash == hash_token(raw_token),
            PasswordResetToken.used_at.is_(None),
            PasswordResetToken.expires_at > now,
        )
    ).scalars().first()
    if row is None:
        return None
    row.used_at = now
    db.flush()
    user = db.get(User, row.user_id)
    return user if user is not None and user.is_active else None
