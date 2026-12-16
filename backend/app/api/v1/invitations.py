"""Invitation endpoints (T-244 – T-246).

Workspace ``owner``/``admin`` members invite by email: the raw token is
returned once to the inviter (there is no email service — they share the
link), the database stores only its SHA-256 hash, and every token is
single-use with a 7-day expiry.  Accepting attaches (or creates) the
membership; accepting with a brand-new email provisions the account plus
a personal workspace and signs the user in.
"""

import logging
import re
import secrets
import uuid as uuid_module
from datetime import timedelta

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import (
    AuthContext,
    OrgContext,
    build_auth_context,
    get_optional_auth,
    require_org_roles,
)
from app.core.config import settings
from app.core.database import get_db
from app.core.errors import (
    AppError,
    ConflictError,
    ForbiddenError,
    NotFoundError,
    ValidationAppError,
)
from app.core.rate_limit import limiter
from app.core.security import generate_token, hash_password, hash_token
from app.models import Invitation, Membership, Organization, User
from app.models.base import utcnow
from app.schemas.auth import AuthContextOut
from app.schemas.invitations import (
    InvitationAcceptIn,
    InvitationCreateIn,
    InvitationCreateOut,
    InvitationListOut,
    InvitationOut,
    InvitationPreviewOut,
)
from app.services.audit import write_audit
from app.services.sessions import create_session, set_session_cookie

logger = logging.getLogger("bizflow.invitations")

router = APIRouter(prefix="/invitations", tags=["invitations"])

INVITE_TTL = timedelta(days=7)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    return slug[:40] or "workspace"


def _status_of(invitation: Invitation, now) -> str:
    if invitation.accepted_at is not None:
        return "accepted"
    if invitation.revoked_at is not None:
        return "revoked"
    if invitation.expires_at <= now:
        return "expired"
    return "pending"


def _invite_out(db: Session, invitation: Invitation) -> InvitationOut:
    inviter = db.get(User, invitation.invited_by) if invitation.invited_by else None
    return InvitationOut(
        id=invitation.id,
        email=invitation.email,
        role=invitation.role,
        status=_status_of(invitation, utcnow()),
        invited_by_id=invitation.invited_by,
        invited_by_email=inviter.email if inviter else None,
        created_at=invitation.created_at,
        expires_at=invitation.expires_at,
        accepted_at=invitation.accepted_at,
        revoked_at=invitation.revoked_at,
    )


def _create_out(db: Session, invitation: Invitation, token: str) -> InvitationCreateOut:
    return InvitationCreateOut(
        **_invite_out(db, invitation).model_dump(),
        token=token,
        invite_url=f"{settings.frontend_url.rstrip('/')}/invite/{token}",
    )


def _find_by_token(db: Session, raw_token: str) -> Invitation:
    invitation = db.execute(
        select(Invitation).where(Invitation.token_hash == hash_token(raw_token.strip()))
    ).scalars().first()
    if invitation is None:
        raise NotFoundError("INVITATION_INVALID", "This invitation link is not valid.")
    return invitation


def _assert_usable(invitation: Invitation) -> None:
    now = utcnow()
    if invitation.accepted_at is not None:
        raise ConflictError("INVITATION_USED", "This invitation has already been accepted.")
    if invitation.revoked_at is not None:
        raise AppError(410, "INVITATION_REVOKED", "This invitation was revoked. Ask for a new link.")
    if invitation.expires_at <= now:
        raise AppError(410, "INVITATION_EXPIRED", "This invitation has expired. Ask for a new link.")


def _attach_membership(
    db: Session, invitation: Invitation, user: User, *, actor_id
) -> Membership:
    """Create or reactivate the invited user's membership (T-245)."""
    existing = db.execute(
        select(Membership).where(
            Membership.organization_id == invitation.organization_id,
            Membership.user_id == user.id,
        )
    ).scalars().first()
    if existing is not None and existing.status == "active":
        return existing
    if existing is not None:
        existing.role = invitation.role
        existing.status = "active"
        existing.invited_by = invitation.invited_by
        return existing
    membership = Membership(
        organization_id=invitation.organization_id,
        user_id=user.id,
        role=invitation.role,
        status="active",
        invited_by=invitation.invited_by or actor_id,
    )
    db.add(membership)
    db.flush()
    return membership


# ---------------------------------------------------------------------------
# T-244: create invitation (owner/admin)
# ---------------------------------------------------------------------------


@router.post(
    "",
    response_model=InvitationCreateOut,
    status_code=status.HTTP_201_CREATED,
    summary="Invite someone to the current workspace (owner/admin)",
)
@limiter.limit("10/minute")
def create_invitation(
    payload: InvitationCreateIn,
    request: Request,
    org: OrgContext = Depends(require_org_roles("owner", "admin")),
    db: Session = Depends(get_db),
) -> InvitationCreateOut:
    email = payload.email
    invited_user = db.execute(select(User).where(User.email == email)).scalars().first()
    if invited_user is not None:
        membership = db.execute(
            select(Membership).where(
                Membership.organization_id == org.organization.id,
                Membership.user_id == invited_user.id,
                Membership.status == "active",
            )
        ).scalars().first()
        if membership is not None:
            raise ConflictError("ALREADY_MEMBER", "That user is already in this workspace.")

    now = utcnow()
    pending = db.execute(
        select(Invitation).where(
            Invitation.organization_id == org.organization.id,
            Invitation.email == email,
            Invitation.accepted_at.is_(None),
            Invitation.revoked_at.is_(None),
            Invitation.expires_at > now,
        )
    ).scalars().first()
    if pending is not None:
        raise ConflictError(
            "INVITATION_PENDING",
            "An invitation is already pending for that email — resend it instead.",
        )

    raw_token = generate_token(32)
    invitation = Invitation(
        organization_id=org.organization.id,
        email=email,
        role=payload.role,
        token_hash=hash_token(raw_token),
        invited_by=org.user.id,
        expires_at=now + INVITE_TTL,
    )
    db.add(invitation)
    db.flush()
    write_audit(
        db,
        action="INVITATION_CREATED",
        actor_user_id=org.user.id,
        organization_id=org.organization.id,
        target_type="invitation",
        target_id=invitation.id,
        metadata={"role": payload.role},
    )
    db.commit()
    db.refresh(invitation)
    logger.info(
        "Invitation created org_id=%s invitation_id=%s role=%s by=%s",
        org.organization.id, invitation.id, payload.role, org.user.id,
    )
    return _create_out(db, invitation, raw_token)


# ---------------------------------------------------------------------------
# T-246: list / resend / revoke (owner/admin)
# ---------------------------------------------------------------------------


@router.get("", response_model=InvitationListOut, summary="List workspace invitations")
def list_invitations(
    invitation_status: str | None = Query(
        default=None, alias="status", pattern="^(pending|accepted|revoked|expired)$"
    ),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    org: OrgContext = Depends(require_org_roles("owner", "admin")),
    db: Session = Depends(get_db),
) -> InvitationListOut:
    now = utcnow()
    base = [Invitation.organization_id == org.organization.id]
    if invitation_status == "pending":
        base += [
            Invitation.accepted_at.is_(None),
            Invitation.revoked_at.is_(None),
            Invitation.expires_at > now,
        ]
    elif invitation_status == "accepted":
        base.append(Invitation.accepted_at.is_not(None))
    elif invitation_status == "revoked":
        base += [Invitation.accepted_at.is_(None), Invitation.revoked_at.is_not(None)]
    elif invitation_status == "expired":
        base += [
            Invitation.accepted_at.is_(None),
            Invitation.revoked_at.is_(None),
            Invitation.expires_at <= now,
        ]

    total = int(
        db.execute(select(func.count()).select_from(Invitation).where(*base)).scalar_one()
    )
    rows = (
        db.execute(
            select(Invitation)
            .where(*base)
            .order_by(Invitation.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .scalars()
        .all()
    )
    return InvitationListOut(
        items=[_invite_out(db, i) for i in rows],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.post(
    "/{invitation_id}/resend",
    response_model=InvitationCreateOut,
    summary="Re-issue an invitation with a fresh link (owner/admin)",
)
@limiter.limit("10/minute")
def resend_invitation(
    invitation_id: str,
    request: Request,
    org: OrgContext = Depends(require_org_roles("owner", "admin")),
    db: Session = Depends(get_db),
) -> InvitationCreateOut:
    try:
        inv_uuid = uuid_module.UUID(invitation_id)
    except ValueError:
        raise NotFoundError("INVITATION_NOT_FOUND", "That invitation was not found.")
    invitation = db.get(Invitation, inv_uuid)
    if invitation is None or invitation.organization_id != org.organization.id:
        raise NotFoundError("INVITATION_NOT_FOUND", "That invitation was not found.")
    if invitation.accepted_at is not None:
        raise ConflictError("INVITATION_USED", "That invitation has already been accepted.")

    raw_token = generate_token(32)
    invitation.token_hash = hash_token(raw_token)
    invitation.expires_at = utcnow() + INVITE_TTL
    invitation.revoked_at = None
    write_audit(
        db,
        action="INVITATION_RESENT",
        actor_user_id=org.user.id,
        organization_id=org.organization.id,
        target_type="invitation",
        target_id=invitation.id,
        metadata={"role": invitation.role},
    )
    db.commit()
    db.refresh(invitation)
    return _create_out(db, invitation, raw_token)


@router.delete(
    "/{invitation_id}",
    summary="Revoke a pending invitation (owner/admin)",
)
@limiter.limit("30/minute")
def revoke_invitation(
    invitation_id: str,
    request: Request,
    org: OrgContext = Depends(require_org_roles("owner", "admin")),
    db: Session = Depends(get_db),
) -> dict:
    try:
        inv_uuid = uuid_module.UUID(invitation_id)
    except ValueError:
        raise NotFoundError("INVITATION_NOT_FOUND", "That invitation was not found.")
    invitation = db.get(Invitation, inv_uuid)
    if invitation is None or invitation.organization_id != org.organization.id:
        raise NotFoundError("INVITATION_NOT_FOUND", "That invitation was not found.")
    if invitation.accepted_at is not None:
        raise ConflictError("INVITATION_USED", "That invitation has already been accepted.")
    if invitation.revoked_at is None:
        invitation.revoked_at = utcnow()
        write_audit(
            db,
            action="INVITATION_REVOKED",
            actor_user_id=org.user.id,
            organization_id=org.organization.id,
            target_type="invitation",
            target_id=invitation.id,
            metadata={"role": invitation.role},
        )
        db.commit()
    return {"ok": True, "id": str(invitation.id)}


# ---------------------------------------------------------------------------
# Public preview + accept (T-245)
# ---------------------------------------------------------------------------


@router.get(
    "/preview",
    response_model=InvitationPreviewOut,
    summary="Show invitation context before signing in",
)
@limiter.limit("30/minute")
def preview_invitation(
    request: Request,
    token: str = Query(min_length=16, max_length=256),
    db: Session = Depends(get_db),
) -> InvitationPreviewOut:
    invitation = _find_by_token(db, token)
    _assert_usable(invitation)
    organization = db.get(Organization, invitation.organization_id)
    if organization is None or organization.archived_at is not None:
        raise NotFoundError("INVITATION_INVALID", "This invitation link is not valid.")
    existing = db.execute(select(User.id).where(User.email == invitation.email)).first()
    return InvitationPreviewOut(
        organization_name=organization.name,
        email=invitation.email,
        role=invitation.role,
        status=_status_of(invitation, utcnow()),
        expires_at=invitation.expires_at,
        requires_registration=existing is None,
    )


@router.post(
    "/accept",
    response_model=AuthContextOut,
    status_code=status.HTTP_201_CREATED,
    summary="Accept an invitation (join or create the account)",
)
@limiter.limit("10/minute")
def accept_invitation(
    payload: InvitationAcceptIn,
    request: Request,
    response: Response,
    ctx: AuthContext | None = Depends(get_optional_auth),
    db: Session = Depends(get_db),
) -> AuthContextOut:
    invitation = _find_by_token(db, payload.token)
    _assert_usable(invitation)
    organization = db.get(Organization, invitation.organization_id)
    if organization is None or organization.archived_at is not None:
        raise NotFoundError("INVITATION_INVALID", "This invitation link is not valid.")

    user = db.execute(select(User).where(User.email == invitation.email)).scalars().first()

    if ctx is not None and ctx.user.email.lower() != invitation.email:
        raise ForbiddenError(
            "INVITE_EMAIL_MISMATCH",
            "This invitation was sent to a different email address. Sign out and open the link again.",
        )

    created_account = False
    if user is None:
        # New account: the invite is the authorization (bypasses
        # SELF_SIGNUP_MODE — an admin explicitly asked for this person).
        if ctx is not None:
            # Logged-in account whose email differs is blocked above, so a
            # match here means the row simply was not found by email —
            # fall back to the session user.
            user = ctx.user
        else:
            if not payload.full_name or not payload.password:
                raise ValidationAppError(
                    "Enter your name and a password to finish creating your account."
                )
            user = User(
                email=invitation.email,
                full_name=payload.full_name.strip(),
                password_hash=hash_password(payload.password),
                platform_role="user",
                is_active=True,
            )
            db.add(user)
            db.flush()
            first_name = payload.full_name.strip().split()[0]
            suffix = secrets.token_hex(3)
            personal_org = Organization(
                name=f"{first_name}'s Workspace",
                slug=f"{_slugify(first_name)}-workspace-{suffix}",
                created_by=user.id,
            )
            db.add(personal_org)
            db.flush()
            db.add(
                Membership(
                    organization_id=personal_org.id,
                    user_id=user.id,
                    role="owner",
                    status="active",
                )
            )
            write_audit(
                db,
                action="USER_REGISTERED",
                actor_user_id=user.id,
                organization_id=personal_org.id,
                target_type="user",
                target_id=user.id,
                metadata={"signup_mode": "invitation"},
            )
            write_audit(
                db,
                action="ORGANIZATION_CREATED",
                actor_user_id=user.id,
                organization_id=personal_org.id,
                target_type="organization",
                target_id=personal_org.id,
                metadata={"source": "invitation"},
            )
            created_account = True
    elif ctx is None:
        # Account exists but nobody is signed in as that person: never
        # attach memberships (or issue a session) without authentication.
        raise AppError(
            401,
            "INVITE_LOGIN_REQUIRED",
            "An account already exists for this email. Sign in first, then reopen the invitation link.",
        )

    _attach_membership(db, invitation, user, actor_id=user.id)
    invitation.accepted_at = utcnow()
    write_audit(
        db,
        action="INVITATION_ACCEPTED",
        actor_user_id=user.id,
        organization_id=invitation.organization_id,
        target_type="invitation",
        target_id=invitation.id,
        metadata={"role": invitation.role},
    )
    write_audit(
        db,
        action="MEMBER_ADDED",
        actor_user_id=user.id,
        organization_id=invitation.organization_id,
        target_type="user",
        target_id=user.id,
        metadata={"role": invitation.role, "via": "invitation"},
    )

    if created_account:
        _, raw_token = create_session(
            db,
            user,
            ip=request.client.host if request.client else None,
            user_agent=request.headers.get("user-agent"),
        )
        db.commit()
        set_session_cookie(response, raw_token)
    else:
        db.commit()

    logger.info(
        "Invitation accepted invitation_id=%s user_id=%s org_id=%s created=%s",
        invitation.id, user.id, invitation.organization_id, created_account,
    )
    return AuthContextOut.model_validate(build_auth_context(db, user))
