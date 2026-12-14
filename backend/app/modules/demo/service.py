"""Demo account lifecycle service (T-231, T-234, T-237).

Hard rules (``docs/DEMO_ACCOUNTS.md`` §1):
  * 40-minute lifetime, server-enforced.
  * ``DEMO_MAX_ACTIVE`` concurrency cap under a Postgres advisory lock.
  * ~4 identity rows + 2 audit events per demo — zero showcase rows.

All purges are set-based (no row-by-row loops) inside the caller's
transaction; :func:`purge_expired` is shared by the lazy auth check, the
background sweeper, and the ``purge-demo`` CLI.
"""

import logging
import secrets
import time
from datetime import datetime, timedelta
from typing import NamedTuple

from sqlalchemy import delete, func, select, text
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import AppError
from app.core.security import generate_token, hash_password
from app.models import Membership, Organization, User, UserSession
from app.models.base import utcnow
from app.services.audit import write_audit
from app.services.sessions import create_session

logger = logging.getLogger("bizflow.demo")

# Single advisory-lock key guarding the slot cap (arbitrary, stable).
# Taken as pg_advisory_xact_lock — released automatically at commit/rollback,
# so two concurrent creates can never both pass the count and oversubscribe.
_SLOT_LOCK_KEY = 764_230_001

# In-process cache for GET /auth/demo-config (T-237): at most one count
# query per 30 s per worker; invalidated whenever a demo is created/purged.
_CONFIG_CACHE_TTL_SECONDS = 30.0
_config_cache: dict | None = None
_config_cache_at = 0.0


class DemoCreation(NamedTuple):
    user: User
    organization: Organization
    session: UserSession
    raw_token: str
    expires_at: datetime
    ttl_seconds: int
    cookie_max_age: int


# --------------------------------------------------------------------------
# Slot accounting (rides idx_users_demo_expiry — ≤ DEMO_MAX_ACTIVE rows)
# --------------------------------------------------------------------------


def _live_demo_predicate():
    return (
        User.is_demo.is_(True),
        User.expires_at.is_not(None),
        User.expires_at > utcnow(),
    )


def count_active(db: Session) -> int:
    """Live demos = ``is_demo AND expires_at > now()`` (expired-but-unswept
    demos do not occupy a slot — the slot frees exactly at the TTL mark)."""
    stmt = select(func.count()).select_from(User).where(*_live_demo_predicate())
    return int(db.execute(stmt).scalar_one())


def next_expiry(db: Session) -> datetime | None:
    """``min(expires_at)`` among live demos — drives Retry-After values."""
    stmt = select(func.min(User.expires_at)).where(*_live_demo_predicate())
    return db.execute(stmt).scalar_one_or_none()


def _seconds_until(moment: datetime) -> int:
    return max(1, int((moment - utcnow()).total_seconds()))


def _slots_full_error(db: Session) -> AppError:
    upcoming = next_expiry(db)
    retry_after = _seconds_until(upcoming) if upcoming else 60
    return AppError(
        503,
        "DEMO_SLOTS_FULL",
        "All demo spots are taken right now. Please try again in a few minutes.",
        headers={"Retry-After": str(retry_after)},
    )


# --------------------------------------------------------------------------
# Creation (T-231) — 1 advisory lock + 1 count + ~4 INSERTs + 1 audit row
# --------------------------------------------------------------------------


def create_demo_session(
    db: Session,
    *,
    demo_type: str,
    ip: str | None = None,
    user_agent: str | None = None,
) -> DemoCreation:
    """Create a demo user + demo org + owner membership + session.

    The whole check-and-create runs inside one transaction holding
    ``pg_advisory_xact_lock`` so the slot cap can never be oversubscribed.
    Caller commits (or rolls back) the transaction.
    """
    db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": _SLOT_LOCK_KEY})

    if count_active(db) >= settings.demo_max_active:
        raise _slots_full_error(db)

    ttl_seconds = settings.demo_account_ttl_minutes * 60
    expires_at = utcnow() + timedelta(seconds=ttl_seconds)
    suffix = secrets.token_hex(4)

    # Session-only identity: random unusable password, reserved .invalid
    # domain (never routable, never validated as EmailStr on output).
    user = User(
        email=f"demo-{demo_type}-{suffix}@demo.bizflow.invalid",
        full_name="Demo Admin" if demo_type == "demo_admin" else "Demo User",
        password_hash=hash_password(generate_token(32)),
        platform_role="user",  # CHECK constraint also enforces this
        is_active=True,
        is_demo=True,
        demo_type=demo_type,
        expires_at=expires_at,
    )
    db.add(user)
    db.flush()

    organization = Organization(
        name=f"Demo Workspace \u2013 {suffix}",
        slug=f"demo-workspace-{suffix}",
        created_by=user.id,
        is_demo=True,
    )
    db.add(organization)
    db.flush()

    db.add(
        Membership(
            organization_id=organization.id,
            user_id=user.id,
            role="owner",
            status="active",
        )
    )

    # A demo session can never outlive the demo itself.
    cookie_max_age = min(settings.session_ttl_seconds, ttl_seconds)
    session_row, raw_token = create_session(
        db,
        user,
        ip=ip,
        user_agent=user_agent,
        max_age=cookie_max_age,
    )

    write_audit(
        db,
        action="DEMO_ACCOUNT_CREATED",
        actor_user_id=user.id,
        organization_id=organization.id,
        target_type="user",
        target_id=user.id,
        metadata={"type": demo_type, "ip": ip},
    )
    invalidate_config_cache()

    logger.info(
        "Demo created type=%s user_id=%s org_id=%s", demo_type, user.id, organization.id
    )
    return DemoCreation(
        user=user,
        organization=organization,
        session=session_row,
        raw_token=raw_token,
        expires_at=expires_at,
        ttl_seconds=ttl_seconds,
        cookie_max_age=cookie_max_age,
    )


# --------------------------------------------------------------------------
# Purge (T-234) — set-based, one transaction, shared by all three layers
# --------------------------------------------------------------------------


def purge_expired(db: Session) -> int:
    """Delete every expired demo: sessions → memberships → users → orphan
    demo orgs, then one aggregate audit row.  Returns the purge count.

    Sequential set-based statements inside the caller's transaction (each
    sees the previous statements' effects).  No row-by-row loops; the
    expired set is derived from the partial index every time.
    """
    now = utcnow()
    expired_ids = select(User.id).where(
        User.is_demo.is_(True),
        User.expires_at.is_not(None),
        User.expires_at <= now,
    )

    db.execute(delete(UserSession).where(UserSession.user_id.in_(expired_ids)))
    db.execute(delete(Membership).where(Membership.user_id.in_(expired_ids)))
    purged = int(
        db.execute(
            delete(User).where(
                User.is_demo.is_(True),
                User.expires_at.is_not(None),
                User.expires_at <= now,
            )
        ).rowcount
    )

    if purged:
        # Demo orgs never have permanent members (no invites for demos), so
        # an org without memberships after the sweep is an orphaned sandbox.
        db.execute(
            delete(Organization).where(
                Organization.is_demo.is_(True),
                ~select(Membership)
                .where(Membership.organization_id == Organization.id)
                .exists(),
            )
        )
        write_audit(
            db,
            action="DEMO_ACCOUNT_PURGED",
            target_type="demo",
            metadata={"purged": purged},
        )
        invalidate_config_cache()
        logger.info("Purged %d expired demo account(s)", purged)

    db.flush()
    return purged


# --------------------------------------------------------------------------
# Public capability probe (T-237) — 1 cached count per 30 s
# --------------------------------------------------------------------------


def invalidate_config_cache() -> None:
    global _config_cache, _config_cache_at
    _config_cache = None
    _config_cache_at = 0.0


def get_demo_config(db: Session) -> dict:
    """Effective demo settings + slot availability (cached 30 s in-process).

    ``retry_after_seconds`` is only populated when no slot is free, so the
    login page can render "free in ~X min" and re-probe every 30–60 s.
    """
    global _config_cache, _config_cache_at

    now = time.monotonic()
    if _config_cache is not None and now - _config_cache_at < _CONFIG_CACHE_TTL_SECONDS:
        return _config_cache

    active = count_active(db)
    max_active = settings.demo_max_active
    slots_free = active < max_active

    retry_after: int | None = None
    if not slots_free:
        upcoming = next_expiry(db)
        retry_after = _seconds_until(upcoming) if upcoming else 60

    _config_cache = {
        "enabled": True,
        "ttl_minutes": settings.demo_account_ttl_minutes,
        "max_active": max_active,
        "slots_free": slots_free,
        "retry_after_seconds": retry_after,
    }
    _config_cache_at = now
    return _config_cache
