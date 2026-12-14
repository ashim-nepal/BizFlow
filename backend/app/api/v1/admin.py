"""Superadmin console API (T-220 – T-229, T-238 – T-239).

Every route behind this router requires ``platform_role == "superadmin"``.
The console is the platform control plane: full user directory (all roles
and demo accounts), create/update/delete, password resets, session
revocation, organization cleanup, runtime demo controls, and a
deliberately high-friction superadmin password change.

Admin-created accounts receive a one-time copy-ready temporary password;
only its Argon2id hash is stored.
"""

import logging
import re
import secrets
import uuid
from datetime import timedelta

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy import delete, func, or_, select, update as sa_update
from sqlalchemy.orm import Session

from app.api.deps import require_superadmin
from app.core.config import settings
from app.core.database import get_db
from app.core.errors import (
    ConflictError,
    ForbiddenError,
    NotFoundError,
    UnauthorizedError,
    ValidationAppError,
)
from app.core.rate_limit import limiter
from app.core.security import generate_temp_password, hash_password, verify_password
from app.models import (
    Customer,
    ExportJob,
    Invitation,
    Invoice,
    InvoiceItem,
    Membership,
    Organization,
    Project,
    Task,
    User,
    UserSession,
)
from app.models.base import utcnow
from app.modules.demo.service import (
    get_effective_settings,
    purge_all_demos,
    update_demo_settings,
)
from app.schemas.admin import (
    AdminCreateIn,
    AdminDemoConfigOut,
    AdminDemoConfigUpdateIn,
    AdminDemoPurgeOut,
    AdminMembershipOut,
    AdminOrgListOut,
    AdminOrgOut,
    AdminOut,
    AdminPasswordResetOut,
    AdminStatsOut,
    AdminUpdateIn,
    AdminUserCreateIn,
    AdminUserCreatedOut,
    AdminUserDetailOut,
    AdminUserListOut,
    AdminUserOut,
    AdminUserUpdateIn,
    ProvisionUserIn,
    ProvisionUserOut,
    RevokeSessionsOut,
    SuperadminPasswordChangeIn,
    TempPasswordOut,
)
from app.services.audit import write_audit
from app.services.sessions import (
    create_session,
    revoke_all_user_sessions,
    set_session_cookie,
)

logger = logging.getLogger("bizflow.admin")

router = APIRouter(
    prefix="/admin",
    tags=["admin"],
    dependencies=[Depends(require_superadmin)],
)

_ADMIN_ROLES = ("superadmin", "admin")


# --------------------------------------------------------------------------
# Shared helpers
# --------------------------------------------------------------------------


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


def _last_login_map(db: Session, ids: list[uuid.UUID]) -> dict[uuid.UUID, object]:
    if not ids:
        return {}
    rows = db.execute(
        select(UserSession.user_id, func.max(UserSession.created_at))
        .where(UserSession.user_id.in_(ids))
        .group_by(UserSession.user_id)
    ).all()
    return {user_id: last for user_id, last in rows}


def _membership_map(
    db: Session, ids: list[uuid.UUID]
) -> dict[uuid.UUID, list[AdminMembershipOut]]:
    if not ids:
        return {}
    rows = db.execute(
        select(Membership, Organization)
        .join(Organization, Organization.id == Membership.organization_id)
        .where(Membership.user_id.in_(ids))
        .order_by(Membership.created_at.asc())
    ).all()
    grouped: dict[uuid.UUID, list[AdminMembershipOut]] = {}
    for membership, org in rows:
        grouped.setdefault(membership.user_id, []).append(
            AdminMembershipOut(
                organization_id=org.id,
                organization_name=org.name,
                organization_slug=org.slug,
                role=membership.role,
                status=membership.status,
            )
        )
    return grouped


def _user_out(
    user: User,
    memberships: list[AdminMembershipOut] | None = None,
    last_login_at: object | None = None,
) -> AdminUserOut:
    return AdminUserOut(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        platform_role=user.platform_role,
        is_active=user.is_active,
        is_demo=user.is_demo,
        demo_type=user.demo_type,
        expires_at=user.expires_at,
        created_at=user.created_at,
        deactivated_at=user.deactivated_at,
        last_login_at=last_login_at,
        memberships=memberships or [],
    )


def _active_superadmin_count(db: Session, *, excluding: uuid.UUID | None = None) -> int:
    conditions = [User.platform_role == "superadmin", User.is_active.is_(True)]
    if excluding is not None:
        conditions.append(User.id != excluding)
    return int(
        db.execute(select(func.count()).select_from(User).where(*conditions)).scalar_one()
    )


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    return slug[:40] or "workspace"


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
    last_logins = _last_login_map(db, [u.id for u in admins])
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
# Full user directory (T-228) — every role, demos included
# --------------------------------------------------------------------------


@router.get("/users", response_model=AdminUserListOut, summary="List every platform user")
def list_users(
    q: str | None = Query(default=None, max_length=100),
    platform_role: str | None = Query(default=None, pattern="^(superadmin|admin|user)$"),
    is_demo: bool | None = Query(default=None),
    is_active: bool | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
) -> AdminUserListOut:
    conditions = []
    if q and q.strip():
        needle = f"%{q.strip()}%"
        conditions.append(or_(User.email.ilike(needle), User.full_name.ilike(needle)))
    if platform_role is not None:
        conditions.append(User.platform_role == platform_role)
    if is_demo is not None:
        conditions.append(User.is_demo.is_(is_demo))
    if is_active is not None:
        conditions.append(User.is_active.is_(is_active))

    total = int(
        db.execute(select(func.count()).select_from(User).where(*conditions)).scalar_one()
    )
    users = (
        db.execute(
            select(User)
            .where(*conditions)
            .order_by(User.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .scalars()
        .all()
    )
    ids = [u.id for u in users]
    memberships = _membership_map(db, ids)
    last_logins = _last_login_map(db, ids)
    return AdminUserListOut(
        items=[
            _user_out(u, memberships.get(u.id, []), last_logins.get(u.id))
            for u in users
        ],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.post(
    "/users",
    response_model=AdminUserCreatedOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a permanent user (optionally into a workspace)",
)
def create_user(
    payload: AdminUserCreateIn,
    db: Session = Depends(get_db),
    actor: User = Depends(require_superadmin),
) -> AdminUserCreatedOut:
    email = payload.email.lower().strip()
    existing = db.execute(select(User).where(User.email == email)).scalars().first()
    if existing is not None:
        raise ConflictError("EMAIL_TAKEN", "An account with this email already exists.")

    generated = payload.password is None
    password = payload.password or generate_temp_password()

    user = User(
        email=email,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(password),
        platform_role=payload.platform_role,
        is_active=True,
        created_by=actor.id,
    )
    db.add(user)
    db.flush()

    membership_role: str | None = None
    if payload.organization_id is not None:
        organization = db.get(Organization, payload.organization_id)
        if organization is None or organization.archived_at is not None:
            raise NotFoundError("ORG_NOT_FOUND", "That workspace was not found.")
        db.add(
            Membership(
                organization_id=organization.id,
                user_id=user.id,
                role=payload.membership_role,
                status="active",
                invited_by=actor.id,
            )
        )
        membership_role = payload.membership_role
    elif payload.platform_role == "user":
        # Give a workspace-less permanent user somewhere to land.
        first_name = payload.full_name.strip().split()[0] if payload.full_name.strip() else "My"
        suffix = secrets.token_hex(3)
        organization = Organization(
            name=f"{first_name}'s Workspace",
            slug=f"{_slugify(first_name)}-workspace-{suffix}",
            created_by=user.id,
        )
        db.add(organization)
        db.flush()
        db.add(
            Membership(
                organization_id=organization.id,
                user_id=user.id,
                role="owner",
                status="active",
                invited_by=actor.id,
            )
        )
        membership_role = "owner"

    write_audit(
        db,
        action="ADMIN_USER_CREATED",
        actor_user_id=actor.id,
        target_type="user",
        target_id=user.id,
        metadata={
            "email": user.email,
            "platform_role": payload.platform_role,
            "membership_role": membership_role,
        },
    )
    memberships = _membership_map(db, [user.id])
    result = _user_out(user, memberships.get(user.id, []), None)
    db.commit()
    logger.info("User created user_id=%s role=%s by %s", user.id, payload.platform_role, actor.email)
    return AdminUserCreatedOut(
        user=result,
        temp_password=password if generated else None,
        generated_password=generated,
        membership_role=membership_role,
    )


@router.get(
    "/users/{user_id}",
    response_model=AdminUserDetailOut,
    summary="User detail with memberships and live sessions",
)
def get_user(user_id: uuid.UUID, db: Session = Depends(get_db)) -> AdminUserDetailOut:
    user = db.get(User, user_id)
    if user is None:
        raise NotFoundError("USER_NOT_FOUND", "That user account was not found.")

    memberships = _membership_map(db, [user.id])
    last_logins = _last_login_map(db, [user.id])
    active_sessions = int(
        db.execute(
            select(func.count())
            .select_from(UserSession)
            .where(
                UserSession.user_id == user.id,
                UserSession.revoked_at.is_(None),
                UserSession.expires_at > utcnow(),
            )
        ).scalar_one()
    )
    base = _user_out(user, memberships.get(user.id, []), last_logins.get(user.id))
    return AdminUserDetailOut(
        **base.model_dump(),
        active_sessions=active_sessions,
    )


@router.patch(
    "/users/{user_id}",
    response_model=AdminUserOut,
    summary="Update a user (name, role, status, demo expiry)",
)
def update_user(
    user_id: uuid.UUID,
    payload: AdminUserUpdateIn,
    db: Session = Depends(get_db),
    actor: User = Depends(require_superadmin),
) -> AdminUserOut:
    target = db.get(User, user_id)
    if target is None:
        raise NotFoundError("USER_NOT_FOUND", "That user account was not found.")

    if target.id == actor.id:
        if payload.is_active is False:
            raise ForbiddenError(
                "SELF_DEACTIVATION",
                "You cannot deactivate your own superadmin account.",
            )
        if payload.platform_role is not None and payload.platform_role != target.platform_role:
            raise ForbiddenError(
                "SELF_ROLE_CHANGE",
                "You cannot change your own platform role.",
            )

    changes: dict[str, object] = {}

    if payload.full_name is not None:
        target.full_name = payload.full_name.strip()
        changes["full_name"] = target.full_name

    if payload.platform_role is not None and payload.platform_role != target.platform_role:
        if (
            target.platform_role == "superadmin"
            and _active_superadmin_count(db, excluding=target.id) == 0
        ):
            raise ValidationAppError(
                "At least one active superadmin must remain on the platform.",
                details=[{"field": "platform_role", "message": "Cannot demote the last active superadmin."}],
            )
        target.platform_role = payload.platform_role
        changes["platform_role"] = payload.platform_role

    if payload.is_active is not None and payload.is_active != target.is_active:
        target.is_active = payload.is_active
        target.deactivated_at = None if payload.is_active else utcnow()
        changes["is_active"] = payload.is_active
        if not payload.is_active:
            changes["sessions_revoked"] = revoke_all_user_sessions(db, target.id)

    if payload.extend_demo_minutes is not None:
        if not target.is_demo:
            raise ValidationAppError(
                "Only demo accounts can have their access extended.",
                details=[{"field": "extend_demo_minutes", "message": "Not a demo account."}],
            )
        target.expires_at = utcnow() + timedelta(minutes=payload.extend_demo_minutes)
        changes["demo_expires_at"] = target.expires_at.isoformat()

    if changes:
        write_audit(
            db,
            action="ADMIN_USER_UPDATED",
            actor_user_id=actor.id,
            target_type="user",
            target_id=target.id,
            metadata=changes,
        )
        db.commit()
        logger.info("User updated user_id=%s fields=%s by %s", target.id, list(changes), actor.email)

    memberships = _membership_map(db, [target.id])
    last_logins = _last_login_map(db, [target.id])
    return _user_out(target, memberships.get(target.id, []), last_logins.get(target.id))


@router.delete(
    "/users/{user_id}",
    summary="Delete any user account (including admins and demos)",
)
def delete_user(
    user_id: uuid.UUID,
    db: Session = Depends(get_db),
    actor: User = Depends(require_superadmin),
) -> dict:
    target = db.get(User, user_id)
    if target is None:
        raise NotFoundError("USER_NOT_FOUND", "That user account was not found.")

    if target.id == actor.id:
        raise ForbiddenError(
            "SELF_DELETE",
            "You cannot delete your own superadmin account.",
        )
    if (
        target.platform_role == "superadmin"
        and target.is_active
        and _active_superadmin_count(db, excluding=target.id) == 0
    ):
        raise ForbiddenError(
            "LAST_SUPERADMIN",
            "At least one active superadmin must remain on the platform.",
        )

    metadata = {
        "email": target.email,
        "platform_role": target.platform_role,
        "is_demo": target.is_demo,
    }

    # Explicit cleanup keeps the operation deterministic regardless of how
    # the database cascade is configured.
    db.execute(delete(UserSession).where(UserSession.user_id == target.id))
    db.execute(delete(Membership).where(Membership.user_id == target.id))
    db.delete(target)
    db.flush()

    write_audit(
        db,
        action="ADMIN_USER_DELETED",
        actor_user_id=actor.id,
        target_type="user",
        target_id=user_id,
        metadata=metadata,
    )
    db.commit()
    logger.info("User deleted user_id=%s by %s", user_id, actor.email)
    return {"ok": True, "deleted": str(user_id)}


@router.post(
    "/users/{user_id}/reset-password",
    response_model=AdminPasswordResetOut,
    summary="Reset any user's password (revokes their sessions)",
)
def reset_user_password(
    user_id: uuid.UUID,
    db: Session = Depends(get_db),
    actor: User = Depends(require_superadmin),
) -> AdminPasswordResetOut:
    target = db.get(User, user_id)
    if target is None:
        raise NotFoundError("USER_NOT_FOUND", "That user account was not found.")

    temp_password = generate_temp_password()
    target.password_hash = hash_password(temp_password)
    sessions_revoked = revoke_all_user_sessions(db, target.id)
    self_reset = target.id == actor.id

    write_audit(
        db,
        action="ADMIN_USER_PASSWORD_RESET",
        actor_user_id=actor.id,
        target_type="user",
        target_id=target.id,
        metadata={"sessions_revoked": sessions_revoked, "self_reset": self_reset},
    )
    memberships = _membership_map(db, [target.id])
    result = _user_out(target, memberships.get(target.id, []), None)
    db.commit()
    logger.info("User password reset user_id=%s by %s", target.id, actor.email)
    return AdminPasswordResetOut(
        user=result,
        temp_password=temp_password,
        self_reset=self_reset,
    )


@router.post(
    "/users/{user_id}/revoke-sessions",
    response_model=RevokeSessionsOut,
    summary="Revoke every active session for a user",
)
def revoke_user_sessions(
    user_id: uuid.UUID,
    db: Session = Depends(get_db),
    actor: User = Depends(require_superadmin),
) -> RevokeSessionsOut:
    target = db.get(User, user_id)
    if target is None:
        raise NotFoundError("USER_NOT_FOUND", "That user account was not found.")

    revoked = revoke_all_user_sessions(db, target.id)
    write_audit(
        db,
        action="ADMIN_USER_SESSIONS_REVOKED",
        actor_user_id=actor.id,
        target_type="user",
        target_id=target.id,
        metadata={"sessions_revoked": revoked},
    )
    db.commit()
    return RevokeSessionsOut(revoked=revoked)


# --------------------------------------------------------------------------
# Provision a permanent user into an organization (T-227, legacy contract)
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


# --------------------------------------------------------------------------
# Organizations directory (T-229)
# --------------------------------------------------------------------------


@router.get("/organizations", response_model=AdminOrgListOut, summary="List all workspaces")
def list_organizations(
    q: str | None = Query(default=None, max_length=100),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
) -> AdminOrgListOut:
    conditions = []
    if q and q.strip():
        needle = f"%{q.strip()}%"
        conditions.append(or_(Organization.name.ilike(needle), Organization.slug.ilike(needle)))

    total = int(
        db.execute(
            select(func.count()).select_from(Organization).where(*conditions)
        ).scalar_one()
    )
    orgs = (
        db.execute(
            select(Organization)
            .where(*conditions)
            .order_by(Organization.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .scalars()
        .all()
    )
    ids = [o.id for o in orgs]
    counts: dict[uuid.UUID, int] = {}
    if ids:
        rows = db.execute(
            select(Membership.organization_id, func.count())
            .where(Membership.organization_id.in_(ids))
            .group_by(Membership.organization_id)
        ).all()
        counts = {org_id: int(count) for org_id, count in rows}

    return AdminOrgListOut(
        items=[
            AdminOrgOut(
                id=org.id,
                name=org.name,
                slug=org.slug,
                is_demo=org.is_demo,
                member_count=counts.get(org.id, 0),
                created_at=org.created_at,
                archived_at=org.archived_at,
            )
            for org in orgs
        ],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.delete(
    "/organizations/{org_id}",
    summary="Delete a workspace and all of its tenant data",
)
def delete_organization(
    org_id: uuid.UUID,
    db: Session = Depends(get_db),
    actor: User = Depends(require_superadmin),
) -> dict:
    org = db.get(Organization, org_id)
    if org is None:
        raise NotFoundError("ORG_NOT_FOUND", "That workspace was not found.")

    metadata = {"name": org.name, "slug": org.slug, "is_demo": org.is_demo}

    # Delete in FK-dependency order (children first, then the org itself).
    db.execute(delete(InvoiceItem).where(InvoiceItem.organization_id == org_id))
    db.execute(delete(Invoice).where(Invoice.organization_id == org_id))
    db.execute(delete(Task).where(Task.organization_id == org_id))
    db.execute(delete(Project).where(Project.organization_id == org_id))
    db.execute(delete(Customer).where(Customer.organization_id == org_id))
    db.execute(delete(Invitation).where(Invitation.organization_id == org_id))
    db.execute(delete(Membership).where(Membership.organization_id == org_id))
    db.execute(
        sa_update(ExportJob)
        .where(ExportJob.organization_id == org_id)
        .values(organization_id=None)
    )
    db.execute(delete(Organization).where(Organization.id == org_id))

    write_audit(
        db,
        action="ADMIN_ORGANIZATION_DELETED",
        actor_user_id=actor.id,
        organization_id=None,
        target_type="organization",
        target_id=org_id,
        metadata=metadata,
    )
    db.commit()
    logger.info("Organization deleted org_id=%s by %s", org_id, actor.email)
    return {"ok": True, "deleted": str(org_id)}


# --------------------------------------------------------------------------
# Platform stats & demo settings (T-225, T-226, T-238)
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
def demo_config(db: Session = Depends(get_db)) -> AdminDemoConfigOut:
    effective = get_effective_settings(db)
    return AdminDemoConfigOut(
        enabled=effective["enabled"],
        ttl_minutes=effective["ttl_minutes"],
        max_active=effective["max_active"],
        max_per_ip_per_hour=effective["max_per_ip_per_hour"],
        self_signup_mode=settings.self_signup_mode,
    )


@router.patch(
    "/demo-config",
    response_model=AdminDemoConfigOut,
    summary="Change demo TTL / concurrency at runtime",
)
@limiter.limit("30/minute")
def update_demo_config(
    payload: AdminDemoConfigUpdateIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_superadmin),
) -> AdminDemoConfigOut:
    effective = update_demo_settings(
        db,
        actor_id=actor.id,
        ttl_minutes=payload.ttl_minutes,
        max_active=payload.max_active,
        apply_to_active=payload.apply_to_active,
    )
    write_audit(
        db,
        action="DEMO_SETTINGS_UPDATED",
        actor_user_id=actor.id,
        target_type="demo",
        metadata={
            "ttl_minutes": effective["ttl_minutes"],
            "max_active": effective["max_active"],
            "apply_to_active": payload.apply_to_active,
        },
    )
    db.commit()
    logger.info(
        "Demo settings updated ttl=%s max_active=%s by %s",
        effective["ttl_minutes"],
        effective["max_active"],
        actor.email,
    )
    return AdminDemoConfigOut(
        enabled=effective["enabled"],
        ttl_minutes=effective["ttl_minutes"],
        max_active=effective["max_active"],
        max_per_ip_per_hour=effective["max_per_ip_per_hour"],
        self_signup_mode=settings.self_signup_mode,
    )


@router.post(
    "/demo/purge",
    response_model=AdminDemoPurgeOut,
    summary="Force-delete every demo account (frees all slots)",
)
@limiter.limit("10/minute")
def purge_demo_accounts(
    request: Request,
    db: Session = Depends(get_db),
) -> AdminDemoPurgeOut:
    purged = purge_all_demos(db)
    db.commit()
    return AdminDemoPurgeOut(purged=purged)


# --------------------------------------------------------------------------
# Superadmin self-service password change (T-239)
# --------------------------------------------------------------------------


@router.post(
    "/account/password",
    summary="Change the superadmin password (2x old, 3x new confirmation)",
)
@limiter.limit("10/minute")
def change_superadmin_password(
    payload: SuperadminPasswordChangeIn,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    actor: User = Depends(require_superadmin),
) -> dict:
    if not verify_password(actor.password_hash, payload.current_password):
        raise UnauthorizedError(
            "CURRENT_PASSWORD_INCORRECT",
            "Your current password is incorrect.",
        )

    actor.password_hash = hash_password(payload.new_password)
    revoked = revoke_all_user_sessions(db, actor.id)
    _, raw_token = create_session(
        db,
        actor,
        ip=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    )
    write_audit(
        db,
        action="SUPERADMIN_PASSWORD_CHANGED",
        actor_user_id=actor.id,
        target_type="user",
        target_id=actor.id,
        metadata={"sessions_revoked": revoked},
    )
    db.commit()
    set_session_cookie(response, raw_token)
    logger.info("Superadmin password changed user_id=%s sessions_revoked=%d", actor.id, revoked)
    return {"ok": True, "sessions_revoked": revoked}
