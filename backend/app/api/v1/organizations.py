"""Organization + membership endpoints (T-240 – T-242).

Role model (per Tasks.md):
- Platform ``admin``/``superadmin`` create workspaces (T-240); the creator
  becomes the workspace ``owner``.
- Any authenticated user lists their own workspaces and resolves the
  current one (T-241); org switching is the ``X-Organization-Id`` header,
  always membership-verified by ``get_active_org``.
- Workspace ``owner``/``admin`` members (and superadmins) include existing
  users in the workspace (T-242); invitations proper are T-244 – T-246.
"""

import logging
import re
import secrets

from fastapi import APIRouter, Depends, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import (
    OrgContext,
    get_active_org,
    get_current_user,
    require_org_roles,
    require_platform_admin,
)
from app.core.database import get_db
from app.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationAppError
from app.core.rate_limit import limiter
from app.models import Membership, Organization, User
from app.schemas.organizations import (
    CurrentOrganizationOut,
    MemberAddIn,
    MemberOut,
    OrganizationCreateIn,
    OrganizationOut,
)
from app.services.audit import write_audit

logger = logging.getLogger("bizflow.organizations")

router = APIRouter(prefix="/organizations", tags=["organizations"])


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    return slug[:40] or "workspace"


def _unique_slug(db: Session, name: str) -> str:
    base = _slugify(name)
    for _ in range(8):
        candidate = f"{base}-{secrets.token_hex(3)}"
        taken = db.execute(
            select(Organization.id).where(Organization.slug == candidate)
        ).first()
        if taken is None:
            return candidate
    return f"{base}-{secrets.token_hex(8)}"


def _member_count(db: Session, org_id) -> int:
    return int(
        db.execute(
            select(func.count())
            .select_from(Membership)
            .where(
                Membership.organization_id == org_id,
                Membership.status == "active",
            )
        ).scalar_one()
    )


# ---------------------------------------------------------------------------
# T-240: create organization (platform admin/superadmin; creator = owner)
# ---------------------------------------------------------------------------


@router.post(
    "",
    response_model=OrganizationOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a workspace (platform admin/superadmin)",
)
@limiter.limit("10/minute")
def create_organization(
    payload: OrganizationCreateIn,
    request: Request,
    user: User = Depends(require_platform_admin),
    db: Session = Depends(get_db),
) -> OrganizationOut:
    name = payload.name.strip()
    organization = Organization(
        name=name,
        slug=_unique_slug(db, name),
        created_by=user.id,
    )
    db.add(organization)
    db.flush()

    membership = Membership(
        organization_id=organization.id,
        user_id=user.id,
        role="owner",
        status="active",
    )
    db.add(membership)

    write_audit(
        db,
        action="ORGANIZATION_CREATED",
        actor_user_id=user.id,
        organization_id=organization.id,
        target_type="organization",
        target_id=organization.id,
        metadata={"source": "api", "name": name},
    )
    db.commit()
    db.refresh(organization)
    db.refresh(membership)
    logger.info("Workspace created org_id=%s by user_id=%s", organization.id, user.id)
    return OrganizationOut(
        id=organization.id,
        name=organization.name,
        slug=organization.slug,
        is_demo=organization.is_demo,
        created_at=organization.created_at,
        role=membership.role,
        status=membership.status,
        member_count=1,
    )


# ---------------------------------------------------------------------------
# T-241: my organizations + current organization
# ---------------------------------------------------------------------------


@router.get("", response_model=list[OrganizationOut], summary="List my workspaces")
def list_my_organizations(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[OrganizationOut]:
    rows = db.execute(
        select(Membership, Organization)
        .join(Organization, Organization.id == Membership.organization_id)
        .where(
            Membership.user_id == user.id,
            Membership.status == "active",
            Organization.archived_at.is_(None),
        )
        .order_by(Membership.created_at.asc())
    ).all()
    return [
        OrganizationOut(
            id=org.id,
            name=org.name,
            slug=org.slug,
            is_demo=org.is_demo,
            created_at=org.created_at,
            role=membership.role,
            status=membership.status,
            member_count=_member_count(db, org.id),
        )
        for membership, org in rows
    ]


@router.get(
    "/current",
    response_model=CurrentOrganizationOut,
    summary="Resolve the current workspace (header or first membership)",
)
def current_organization(
    org: OrgContext = Depends(get_active_org),
) -> CurrentOrganizationOut:
    return CurrentOrganizationOut(
        organization_id=org.organization.id,
        organization_name=org.organization.name,
        organization_slug=org.organization.slug,
        is_demo=org.organization.is_demo,
        role=org.membership.role if org.membership else "superadmin",
        status=org.membership.status if org.membership else "active",
    )


# ---------------------------------------------------------------------------
# T-242: members of the current workspace
# ---------------------------------------------------------------------------


@router.get(
    "/current/members",
    response_model=list[MemberOut],
    summary="List members of the current workspace",
)
def list_members(
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> list[MemberOut]:
    rows = db.execute(
        select(Membership, User)
        .join(User, User.id == Membership.user_id)
        .where(Membership.organization_id == org.organization.id)
        .order_by(Membership.created_at.asc())
    ).all()
    return [
        MemberOut(
            user_id=user.id,
            email=user.email,
            full_name=user.full_name,
            role=membership.role,
            status=membership.status,
            created_at=membership.created_at,
        )
        for membership, user in rows
    ]


@router.post(
    "/current/members",
    response_model=MemberOut,
    status_code=status.HTTP_201_CREATED,
    summary="Add an existing user to the current workspace (owner/admin)",
)
@limiter.limit("30/minute")
def add_member(
    payload: MemberAddIn,
    request: Request,
    org: OrgContext = Depends(require_org_roles("owner", "admin")),
    db: Session = Depends(get_db),
) -> MemberOut:
    if payload.role == "owner":
        raise ForbiddenError(
            "OWNER_ROLE_RESERVED",
            "Ownership is assigned when a workspace is created; add members as admin or member.",
        )
    if not payload.email and payload.user_id is None:
        raise ValidationAppError("Provide the member's email or user id.")

    if payload.user_id is not None:
        target = db.get(User, payload.user_id)
    else:
        target = db.execute(
            select(User).where(User.email == payload.email.strip().lower())
        ).scalars().first()
    if target is None:
        raise NotFoundError("USER_NOT_FOUND", "No account exists for that user. Ask them to register first.")
    if not target.is_active:
        raise ConflictError("USER_INACTIVE", "That account is deactivated and cannot join a workspace.")

    existing = db.execute(
        select(Membership).where(
            Membership.organization_id == org.organization.id,
            Membership.user_id == target.id,
        )
    ).scalars().first()
    if existing is not None and existing.status == "active":
        raise ConflictError("ALREADY_MEMBER", "That user is already in this workspace.")

    reactivated = existing is not None
    if existing is None:
        existing = Membership(
            organization_id=org.organization.id,
            user_id=target.id,
            role=payload.role,
            status="active",
            invited_by=org.user.id,
        )
        db.add(existing)
    else:
        existing.role = payload.role
        existing.status = "active"
        existing.invited_by = org.user.id

    write_audit(
        db,
        action="MEMBER_ADDED",
        actor_user_id=org.user.id,
        organization_id=org.organization.id,
        target_type="user",
        target_id=target.id,
        metadata={"role": payload.role, "reactivated": reactivated},
    )
    db.commit()
    db.refresh(existing)
    logger.info(
        "Member added user_id=%s org_id=%s role=%s by=%s",
        target.id, org.organization.id, payload.role, org.user.id,
    )
    return MemberOut(
        user_id=target.id,
        email=target.email,
        full_name=target.full_name,
        role=existing.role,
        status=existing.status,
        created_at=existing.created_at,
    )
