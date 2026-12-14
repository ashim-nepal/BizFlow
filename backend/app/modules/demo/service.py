"""Demo account lifecycle service (T-231, T-234, T-237).

Hard rules (``docs/DEMO_ACCOUNTS.md`` §1):
  * Configurable TTL (30–120 min, default 40), server-enforced.
  * Configurable concurrency cap under a Postgres advisory lock.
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

from sqlalchemy import delete, func, select, text, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import AppError
from app.core.security import generate_token, hash_password
from app.models import Membership, Organization, PlatformSetting, User, UserSession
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

# Runtime overrides live in platform_settings under this key (T-238).
_SETTINGS_KEY = "demo"


# --------------------------------------------------------------------------
# Runtime demo settings (superadmin-editable TTL & capacity)
# --------------------------------------------------------------------------


def _demo_overrides(db: Session) -> dict:
    row = db.get(PlatformSetting, _SETTINGS_KEY)
    return dict(row.value) if row is not None and row.value else {}


def get_effective_settings(db: Session) -> dict:
    """Env defaults merged with superadmin overrides (DB wins)."""
    overrides = _demo_overrides(db)
    return {
        "enabled": settings.demo_mode_enabled,
        "ttl_minutes": int(overrides.get("ttl_minutes", settings.demo_account_ttl_minutes)),
        "max_active": int(overrides.get("max_active", settings.demo_max_active)),
        # Per-IP limiting is applied by the route decorator at import time,
        # so this value is effectively boot-time (shown read-only in the UI).
        "max_per_ip_per_hour": int(
            overrides.get("max_per_ip_per_hour", settings.demo_max_per_ip_per_hour)
        ),
    }


def update_demo_settings(
    db: Session,
    *,
    actor_id,
    ttl_minutes: int | None = None,
    max_active: int | None = None,
    apply_to_active: bool = False,
) -> dict:
    """Persist overrides; optionally re-time every live demo to the new TTL."""
    overrides = _demo_overrides(db)
    if ttl_minutes is not None:
        overrides["ttl_minutes"] = int(ttl_minutes)
    if max_active is not None:
        overrides["max_active"] = int(max_active)

    row = db.get(PlatformSetting, _SETTINGS_KEY)
    if row is None:
        db.add(PlatformSetting(key=_SETTINGS_KEY, value=overrides, updated_by=actor_id))
    else:
        row.value = overrides
        row.updated_by = actor_id

    db.flush()
    effective = get_effective_settings(db)

    if apply_to_active:
        # Give every live demo a fresh window of the newly configured length.
        db.execute(
            update(User)
            .where(
                User.is_demo.is_(True),
                User.expires_at.is_not(None),
                User.expires_at > utcnow(),
            )
            .values(expires_at=utcnow() + timedelta(minutes=effective["ttl_minutes"]))
        )

    invalidate_config_cache()
    db.flush()
    return effective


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

    effective = get_effective_settings(db)
    if count_active(db) >= effective["max_active"]:
        raise _slots_full_error(db)

    ttl_seconds = effective["ttl_minutes"] * 60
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


def purge_all_demos(db: Session) -> int:
    """Force-delete every demo account, expired or still live (superadmin).

    Same set-based purge shape as :func:`purge_expired` but without the
    expiry predicate, so a superadmin can reclaim all 50 slots instantly.
    """
    demo_ids = select(User.id).where(User.is_demo.is_(True))

    db.execute(delete(UserSession).where(UserSession.user_id.in_(demo_ids)))
    db.execute(delete(Membership).where(Membership.user_id.in_(demo_ids)))
    purged = int(
        db.execute(delete(User).where(User.is_demo.is_(True))).rowcount
    )
    db.execute(
        delete(Organization).where(
            Organization.is_demo.is_(True),
            ~select(Membership)
            .where(Membership.organization_id == Organization.id)
            .exists(),
        )
    )
    if purged:
        write_audit(
            db,
            action="DEMO_ACCOUNTS_PURGED",
            target_type="demo",
            metadata={"purged": purged, "scope": "all"},
        )
        invalidate_config_cache()
        logger.info("Force-purged %d demo account(s)", purged)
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

    effective = get_effective_settings(db)
    active = count_active(db)
    max_active = effective["max_active"]
    slots_free = active < max_active

    retry_after: int | None = None
    if not slots_free:
        upcoming = next_expiry(db)
        retry_after = _seconds_until(upcoming) if upcoming else 60

    _config_cache = {
        "enabled": True,
        "ttl_minutes": effective["ttl_minutes"],
        "max_active": max_active,
        "slots_free": slots_free,
        "retry_after_seconds": retry_after,
    }
    _config_cache_at = now
    return _config_cache
