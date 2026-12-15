"""Authentication / authorization dependencies (T-205 – T-207).

Request flow: session cookie → hashed lookup → live session → active
user → (optional) platform/role gate.  Every protected endpoint composes
these — the frontend is never an authorization boundary.
"""

import uuid
from collections import namedtuple
from datetime import datetime, timezone

from fastapi import Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.errors import ForbiddenError, UnauthorizedError
from app.models import Membership, Organization, User
from app.modules.demo.service import purge_expired as purge_expired_demos
from app.services.sessions import (
    find_session_by_token,
    revoke_session,
    touch_session,
)

AuthContext = namedtuple("AuthContext", ["user", "session"])


def get_auth_context(request: Request, db: Session = Depends(get_db)) -> AuthContext:
    """Resolve the authenticated user + live session from the cookie."""
    raw_token = request.cookies.get(settings.session_cookie_name, "")
    if not raw_token:
        raise UnauthorizedError("AUTH_REQUIRED", "Sign in to continue.")

    session = find_session_by_token(db, raw_token)
    if session is None:
        raise UnauthorizedError("SESSION_EXPIRED", "Your session is invalid or has expired. Please sign in again.")

    user = db.get(User, session.user_id)
    if user is None or not user.is_active:
        revoke_session(db, session)
        db.commit()
        raise UnauthorizedError("ACCOUNT_DISABLED", "This account has been deactivated.")

    # Lazy demo enforcement (T-233): expired or flag-disabled demos are
    # purged set-based (this user + any other overdue demos) in the same
    # transaction, then rejected with DEMO_EXPIRED. Real users skip this.
    if user.is_demo and (
        not settings.demo_mode_enabled
        or user.expires_at is None
        or user.expires_at <= datetime.now(timezone.utc)
    ):
        purge_expired_demos(db)
        db.commit()
        raise UnauthorizedError("DEMO_EXPIRED", "This demo session has expired. Start a new demo to keep exploring.")

    touch_session(db, session)
    db.commit()
    return AuthContext(user=user, session=session)


def get_current_user(ctx: AuthContext = Depends(get_auth_context)) -> User:
    return ctx.user


def get_optional_auth(
    request: Request, db: Session = Depends(get_db)
) -> AuthContext | None:
    """Auth context if a valid session exists, otherwise None (never raises)."""
    raw_token = request.cookies.get(settings.session_cookie_name, "")
    if not raw_token:
        return None
    session = find_session_by_token(db, raw_token)
    if session is None:
        return None
    user = db.get(User, session.user_id)
    if user is None or not user.is_active:
        return None
    if user.is_demo and user.expires_at is not None and user.expires_at <= datetime.now(timezone.utc):
        return None
    return AuthContext(user=user, session=session)


# --------------------------------------------------------------------------
# Platform-level RBAC (T-207)
# --------------------------------------------------------------------------


def require_platform_role(*roles: str):
    def dependency(ctx: AuthContext = Depends(get_auth_context)) -> User:
        if ctx.user.platform_role not in roles:
            raise ForbiddenError(
                "INSUFFICIENT_ROLE",
                "Your account does not have permission to perform this action.",
            )
        return ctx.user

    return dependency


require_superadmin = require_platform_role("superadmin")
require_platform_admin = require_platform_role("superadmin", "admin")


# --------------------------------------------------------------------------
# Organization context (T-206) + membership RBAC
# --------------------------------------------------------------------------

ORG_HEADER = "X-Organization-Id"

OrgContext = namedtuple("OrgContext", ["organization", "membership", "user"])


def get_active_org(
    request: Request,
    db: Session = Depends(get_db),
    ctx: AuthContext = Depends(get_auth_context),
) -> OrgContext:
    """Resolve the active organization for org-scoped endpoints (T-206/T-241).

    Resolution order (always membership-verified — a client-supplied org
    ID alone never grants access, README §10.4):

    1. ``X-Organization-Id`` header + an active membership in that org.
    2. Superadmin platform bypass: a superadmin may resolve any existing,
       non-archived org by header (``membership`` is then ``None``).
    3. No header: fall back to the caller's first active membership, so
       single-workspace users (and the first workspace of many) Just Work
       without the client having to know the header contract.
    4. Otherwise ``403 ORG_REQUIRED`` — the caller has no workspace yet or
       must pick one (superadmins pick via the header).
    """
    raw_org = request.headers.get(ORG_HEADER, "").strip()

    membership: Membership | None = None
    organization: Organization | None = None

    if raw_org:
        try:
            org_id = uuid.UUID(raw_org)
        except ValueError:
            raise ForbiddenError("ORG_INVALID", "The selected workspace is invalid.")

        organization = db.get(Organization, org_id)
        if organization is None or organization.archived_at is not None:
            # Non-disclosing: do not reveal whether the org exists (§10.4).
            raise ForbiddenError("NOT_A_MEMBER", "You do not have access to this workspace.")

        membership = db.execute(
            select(Membership).where(
                Membership.organization_id == org_id,
                Membership.user_id == ctx.user.id,
                Membership.status == "active",
            )
        ).scalars().first()

        if membership is None and ctx.user.platform_role == "superadmin":
            # Platform oversight: superadmins can inspect any workspace.
            return OrgContext(organization=organization, membership=None, user=ctx.user)
        if membership is None:
            raise ForbiddenError("NOT_A_MEMBER", "You do not have access to this workspace.")
    else:
        # No header: use the caller's oldest active membership (same
        # ordering as build_auth_context's active_organization).
        row = db.execute(
            select(Membership, Organization)
            .join(Organization, Organization.id == Membership.organization_id)
            .where(
                Membership.user_id == ctx.user.id,
                Membership.status == "active",
                Organization.archived_at.is_(None),
            )
            .order_by(Membership.created_at.asc())
            .limit(1)
        ).first()
        if row is None:
            raise ForbiddenError(
                "ORG_REQUIRED",
                "No workspace selected. Create or join a workspace and try again.",
            )
        membership, organization = row

    return OrgContext(organization=organization, membership=membership, user=ctx.user)


def actor_org_ids(db: Session, user: User) -> set[uuid.UUID] | None:
    """Workspace scope for portal endpoints (T-275).

    Superadmins are unscoped (``None`` = platform-wide). Platform admins
    are scoped to the workspaces they actively belong to — every admin
    portal read/write must stay inside that set.
    """
    if user.platform_role == "superadmin":
        return None
    rows = db.execute(
        select(Membership.organization_id).where(
            Membership.user_id == user.id,
            Membership.status == "active",
        )
    ).scalars().all()
    return set(rows)


def require_org_roles(*roles: str):
    def dependency(org: OrgContext = Depends(get_active_org)) -> OrgContext:
        # Superadmins bypass org-role gates (platform oversight, T-206);
        # everyone else needs a matching membership role.
        if org.user.platform_role == "superadmin":
            return org
        if org.membership is None or org.membership.role not in roles:
            raise ForbiddenError(
                "INSUFFICIENT_ROLE",
                "Your role in this workspace does not allow this action.",
            )
        return org

    return dependency


# --------------------------------------------------------------------------
# Auth context summary (shared by /auth/login, /auth/register, /auth/me)
# --------------------------------------------------------------------------


def build_auth_context(db: Session, user: User) -> dict:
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

    memberships = [
        {
            "organization_id": org.id,
            "organization_name": org.name,
            "organization_slug": org.slug,
            "role": membership.role,
            "status": membership.status,
        }
        for membership, org in rows
    ]
    return {
        "user": user,
        "memberships": memberships,
        "active_organization": memberships[0] if memberships else None,
    }
