"""Superadmin console API (T-220 – T-227).

Every route behind this router requires ``platform_role == "superadmin"`.
Admin-created accounts receive a one-time copy-ready temporary password;
only its Argon2id hash is stored.
"""

import logging
import uuid

from fastapi import APIRouter, Depends, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import require_superadmin
from app.core.config import settings
from app.core.database import get_db
from app.core.errors import ConflictError, ForbiddenError, NotFoundError
from app.core.security import generate_temp_password, hash_password
from app.models import Membership, Organization, User, UserSession
from app.models.base import utcnow
from app.schemas.admin import (
    AdminCreateIn,
    AdminDemoConfigOut,
    AdminOut,
    AdminStatsOut,
    AdminUpdateIn,
    ProvisionUserIn,
    ProvisionUserOut,
    TempPasswordOut,
)
from app.services.audit import write_audit
from app.services.sessions import revoke_all_user_sessions

logger = logging.getLogger("bizflow.admin")

router = APIRouter(
    prefix="/admin",
    tags=["admin"],
    dependencies=[Depends(require_superadmin)],
)

_ADMIN_ROLES = ("superadmin", "admin")


def _admin_out(db: Session, user: User, last_login_map: dict[uuid.UUID, object] | None = None) -> AdminOut:
    return AdminOut(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        platform_role=user.platform_role,
        is_active=user.is_active,
        created_at=user.created_at,
        deactivated_at=user.deactivated_at,
        last_login_at=(last_login_map or {}).get(user.id),
    )


# --------------------------------------------------------------------------
# Admins (T-221 – T-224)
# --------------------------------------------------------------------------


@router.get("/admins", response_model=list[AdminOut], summary="List platform admins")
def list_admins(
    db: Session = Depends(get_db),
) -> list[AdminOut]:
    admins = (
        db.execute(
            select(User)
            .where(User.platform_role.in_(_ADMIN_ROLES))
            .order_by(User.created_at.desc())
        )
        .scalars()
        .all()
    )
    last_logins: dict[uuid.UUID, object] = {}
    ids = [u.id for u in admins]
    if ids:
        rows = db.execute(
            select(UserSession.user_id, func.max(UserSession.created_at))
            .where(UserSession.user_id.in_(ids))
            .group_by(UserSession.user_id)
        ).all()
        last_logins = {user_id: last for user_id, last in rows}
    return [_admin_out(db, u, last_logins) for u in admins]


@router.post(
    "/admins",
    response_model=TempPasswordOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a platform admin",
)
def create_admin(
    payload: AdminCreateIn,
    db: Session = Depends(get_db),
    actor: User = Depends(require_superadmin),
) -> TempPasswordOut:
    email = payload.email.lower().strip()
    existing = db.execute(select(User).where(User.email == email)).scalars().first()
    if existing is not None:
        raise ConflictError("EMAIL_TAKEN", "An account with this email already exists.")

    temp_password = generate_temp_password()
    admin = User(
        email=email,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(temp_password),
        platform_role="admin",
        is_active=True,
        created_by=actor.id,
    )
    db.add(admin)
    db.flush()
    write_audit(
        db,
        action="ADMIN_CREATED",
        actor_user_id=actor.id,
        target_type="user",
        target_id=admin.id,
        metadata={"email": admin.email},
    )
    db.commit()
    logger.info("Platform admin created admin_id=%s by %s", admin.id, actor.email)
    return TempPasswordOut(user=_admin_out(db, admin), temp_password=temp_password)


@router.patch(
    "/admins/{admin_id}",
    response_model=AdminOut,
    summary="Activate or deactivate an admin",
)
def update_admin(
    admin_id: uuid.UUID,
    payload: AdminUpdateIn,
    db: Session = Depends(get_db),
    actor: User = Depends(require_superadmin),
) -> AdminOut:
    target = db.get(User, admin_id)
    if target is None or target.platform_role not in _ADMIN_ROLES:
        raise NotFoundError("ADMIN_NOT_FOUND", "That administrator account was not found.")

    if target.id == actor.id and not payload.is_active:
        raise ForbiddenError(
            "SELF_DEACTIVATION",
            "You cannot deactivate your own superadmin account.",
        )

    if target.is_active != payload.is_active:
        target.is_active = payload.is_active
        target.deactivated_at = None if payload.is_active else utcnow()
        sessions_revoked = 0
        if not payload.is_active:
            sessions_revoked = revoke_all_user_sessions(db, target.id)
        write_audit(
            db,
            action="ADMIN_UPDATED",
            actor_user_id=actor.id,
            target_type="user",
            target_id=target.id,
            metadata={"is_active": payload.is_active, "sessions_revoked": sessions_revoked},
        )
        db.commit()
    return _admin_out(db, target)


@router.post(
    "/admins/{admin_id}/reset-password",
    response_model=TempPasswordOut,
    summary="Reset an admin's password (revokes their sessions)",
)
def reset_admin_password(
    admin_id: uuid.UUID,
    db: Session = Depends(get_db),
    actor: User = Depends(require_superadmin),
) -> TempPasswordOut:
    target = db.get(User, admin_id)
    if target is None or target.platform_role not in _ADMIN_ROLES:
        raise NotFoundError("ADMIN_NOT_FOUND", "That administrator account was not found.")

    temp_password = generate_temp_password()
    target.password_hash = hash_password(temp_password)
    sessions_revoked = revoke_all_user_sessions(db, target.id)
    write_audit(
        db,
        action="ADMIN_PASSWORD_RESET",
        actor_user_id=actor.id,
        target_type="user",
        target_id=target.id,
        metadata={"sessions_revoked": sessions_revoked},
    )
    db.commit()
    logger.info("Admin password reset target_id=%s by %s", target.id, actor.email)
    return TempPasswordOut(user=_admin_out(db, target), temp_password=temp_password)


# --------------------------------------------------------------------------
# Platform stats & demo settings (T-225, T-226)
# --------------------------------------------------------------------------


@router.get("/stats", response_model=AdminStatsOut, summary="Platform counters")
def platform_stats(db: Session = Depends(get_db)) -> AdminStatsOut:
    now = utcnow()

    users_total = int(db.execute(select(func.count()).select_from(User)).scalar_one())
    users_active = int(
        db.execute(select(func.count()).select_from(User).where(User.is_active.is_(True))).scalar_one()
    )
    orgs_total = int(db.execute(select(func.count()).select_from(Organization)).scalar_one())
    admins_total = int(
        db.execute(
            select(func.count()).select_from(User).where(User.platform_role.in_(_ADMIN_ROLES))
        ).scalar_one()
    )
    sessions_active = int(
        db.execute(
            select(func.count())
            .select_from(UserSession)
            .where(UserSession.revoked_at.is_(None), UserSession.expires_at > now)
        ).scalar_one()
    )
    demos_active = int(
        db.execute(
            select(func.count())
            .select_from(User)
            .where(User.is_demo.is_(True), User.expires_at > now)
        ).scalar_one()
    )
    demos_expired_unswept = int(
        db.execute(
            select(func.count())
            .select_from(User)
            .where(User.is_demo.is_(True), User.expires_at <= now)
        ).scalar_one()
    )
    return AdminStatsOut(
        users_total=users_total,
        users_active=users_active,
        organizations_total=orgs_total,
        admins_total=admins_total,
        sessions_active=sessions_active,
        demos_active=demos_active,
        demos_expired_unswept=demos_expired_unswept,
    )


@router.get("/demo-config", response_model=AdminDemoConfigOut, summary="Effective demo settings")
def demo_config() -> AdminDemoConfigOut:
    return AdminDemoConfigOut(
        enabled=settings.demo_mode_enabled,
        ttl_minutes=settings.demo_account_ttl_minutes,
        max_active=settings.demo_max_active,
        max_per_ip_per_hour=settings.demo_max_per_ip_per_hour,
        self_signup_mode=settings.self_signup_mode,
    )


# --------------------------------------------------------------------------
# Provision a permanent user into an organization (T-227)
# --------------------------------------------------------------------------


@router.post(
    "/users/provision",
    response_model=ProvisionUserOut,
    status_code=status.HTTP_201_CREATED,
    summary="Provision a permanent user into a workspace",
)
def provision_user(
    payload: ProvisionUserIn,
    db: Session = Depends(get_db),
    actor: User = Depends(require_superadmin),
) -> ProvisionUserOut:
    organization = db.get(Organization, payload.organization_id)
    if organization is None or organization.archived_at is not None:
        raise NotFoundError("ORG_NOT_FOUND", "That workspace was not found.")

    email = payload.email.lower().strip()
    existing = db.execute(select(User).where(User.email == email)).scalars().first()
    if existing is not None:
        raise ConflictError("EMAIL_TAKEN", "An account with this email already exists.")

    temp_password = generate_temp_password()
    user = User(
        email=email,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(temp_password),
        platform_role="user",
        is_active=True,
        created_by=actor.id,
    )
    db.add(user)
    db.flush()
    db.add(
        Membership(
            organization_id=organization.id,
            user_id=user.id,
            role=payload.role,
            status="active",
            invited_by=actor.id,
        )
    )
    write_audit(
        db,
        action="USER_PROVISIONED",
        actor_user_id=actor.id,
        organization_id=organization.id,
        target_type="user",
        target_id=user.id,
        metadata={"email": user.email, "role": payload.role},
    )
    db.commit()
    logger.info("User provisioned user_id=%s org_id=%s by %s", user.id, organization.id, actor.email)
    return ProvisionUserOut(user=user, temp_password=temp_password, membership_role=payload.role)
