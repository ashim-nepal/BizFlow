"""Authentication endpoints (T-211 – T-218).

All session cookies are HttpOnly; only SHA-256 digests are stored.
Every response goes through the standard error envelope (T-201).
"""

import logging
import re
import secrets
import uuid

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import AuthContext, build_auth_context, get_auth_context, get_optional_auth
from app.core.config import settings
from app.core.database import get_db
from app.core.errors import ConflictError, ForbiddenError, NotFoundError, UnauthorizedError, ValidationAppError
from app.core.csrf import CSRF_COOKIE_NAME, csrf_cookie_params, issue_csrf_token
from app.core.rate_limit import limiter
from app.core.security import (
    DUMMY_PASSWORD_HASH,
    hash_password,
    needs_rehash,
    password_reset_url,
    verify_password,
)
from app.schemas.auth import (
    AuthContextOut,
    CsrfOut,
    ForgotPasswordIn,
    LoginIn,
    PasswordChangeIn,
    RegisterIn,
    ResetPasswordIn,
    SessionOut,
)
from app.models import Membership, Organization, User, UserSession
from app.models.base import utcnow
from app.modules.demo.service import purge_expired as purge_expired_demos
from app.services import password_reset as reset_service
from app.services.audit import write_audit
from app.services.sessions import (
    clear_session_cookie,
    create_session,
    list_active_sessions,
    revoke_all_user_sessions,
    revoke_session,
    set_session_cookie,
)

logger = logging.getLogger("bizflow.auth")

router = APIRouter(prefix="/auth", tags=["auth"])


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


def _user_agent(request: Request) -> str | None:
    return request.headers.get("user-agent")


# --------------------------------------------------------------------------
# CSRF bootstrap (T-210)
# --------------------------------------------------------------------------


@router.get("/csrf", response_model=CsrfOut, summary="Issue CSRF token")
@limiter.limit("120/minute")
def get_csrf_token(request: Request, response: Response) -> CsrfOut:
    """Return a CSRF token and set its readable cookie.

    The frontend calls this once at boot (and on 403 CSRF errors) and
    echoes the value in ``X-CSRF-Token`` on every state-changing request.
    """
    existing = request.cookies.get(CSRF_COOKIE_NAME, "")
    token = existing or issue_csrf_token()
    response.set_cookie(**{**csrf_cookie_params(), "value": token})
    return CsrfOut(token=token)


# --------------------------------------------------------------------------
# Register (T-211)
# --------------------------------------------------------------------------


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    return slug[:40] or "workspace"


@router.post(
    "/register",
    response_model=AuthContextOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create account (mode-aware)",
)
@limiter.limit("5/minute")
def register(payload: RegisterIn, request: Request, response: Response, db: Session = Depends(get_db)) -> AuthContextOut:
    mode = settings.self_signup_mode
    if mode == "invite_only":
        raise ForbiddenError(
            "SIGNUP_INVITE_ONLY",
            "Registration is invite-only. Ask a workspace admin for an invitation link.",
        )
    if mode == "closed":
        raise ForbiddenError("SIGNUP_CLOSED", "Self-registration is currently disabled.")

    email = payload.email.lower().strip()
    existing = db.execute(select(User).where(User.email == email)).scalars().first()
    if existing is not None:
        raise ConflictError("EMAIL_TAKEN", "An account with this email already exists. Try signing in instead.")

    user = User(
        email=email,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        platform_role="user",
        is_active=True,
    )
    db.add(user)
    db.flush()

    # Self-signup provisions a personal workspace so the user lands somewhere
    # usable (owner membership — see T-240 for the standalone org API).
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
        )
    )

    write_audit(
        db,
        action="USER_REGISTERED",
        actor_user_id=user.id,
        organization_id=organization.id,
        target_type="user",
        target_id=user.id,
        metadata={"signup_mode": mode, "ip": _client_ip(request)},
    )
    write_audit(
        db,
        action="ORGANIZATION_CREATED",
        actor_user_id=user.id,
        organization_id=organization.id,
        target_type="organization",
        target_id=organization.id,
        metadata={"source": "self_signup"},
    )

    _, raw_token = create_session(
        db, user, ip=_client_ip(request), user_agent=_user_agent(request)
    )
    db.commit()
    set_session_cookie(response, raw_token)
    logger.info("User registered user_id=%s org_id=%s", user.id, organization.id)
    return AuthContextOut.model_validate(build_auth_context(db, user))


# --------------------------------------------------------------------------
# Login / logout (T-212, T-213)
# --------------------------------------------------------------------------


@router.post("/login", response_model=AuthContextOut, summary="Sign in")
@limiter.limit("10/minute")
def login(payload: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)) -> AuthContextOut:
    email = payload.email.lower().strip()
    user = db.execute(select(User).where(User.email == email)).scalars().first()

    # Always run one Argon2 verification so timing does not reveal whether
    # the account exists.
    if user is None:
        verify_password(DUMMY_PASSWORD_HASH, payload.password)
        raise UnauthorizedError("INVALID_CREDENTIALS", "Invalid email or password.")

    if not verify_password(user.password_hash, payload.password):
        raise UnauthorizedError("INVALID_CREDENTIALS", "Invalid email or password.")

    if not user.is_active:
        raise UnauthorizedError("ACCOUNT_DISABLED", "This account has been deactivated. Contact your administrator.")

    if user.is_demo and (
        not settings.demo_mode_enabled
        or user.expires_at is None
        or user.expires_at <= utcnow()
    ):
        # T-233: lazy enforcement — purge (set-based) then reject.
        purge_expired_demos(db)
        db.commit()
        raise UnauthorizedError("DEMO_EXPIRED", "This demo session has expired. Start a new demo to keep exploring.")

    if needs_rehash(user.password_hash):
        user.password_hash = hash_password(payload.password)

    # Rotate: a brand-new session is issued on every login.
    _, raw_token = create_session(
        db, user, ip=_client_ip(request), user_agent=_user_agent(request)
    )
    write_audit(
        db,
        action="USER_LOGIN",
        actor_user_id=user.id,
        target_type="user",
        target_id=user.id,
        metadata={"ip": _client_ip(request)},
    )
    db.commit()
    set_session_cookie(response, raw_token)
    return AuthContextOut.model_validate(build_auth_context(db, user))


@router.post("/logout", summary="Sign out (idempotent)")
def logout(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> dict:
    ctx: AuthContext | None = get_optional_auth(request, db)
    if ctx is not None:
        revoke_session(db, ctx.session)
        write_audit(
            db,
            action="USER_LOGOUT",
            actor_user_id=ctx.user.id,
            target_type="session",
            target_id=ctx.session.id,
        )
        db.commit()
    clear_session_cookie(response)
    return {"ok": True}


# --------------------------------------------------------------------------
# Current user (T-214)
# --------------------------------------------------------------------------


@router.get("/me", response_model=AuthContextOut, summary="Current user + org context")
def me(ctx: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)) -> AuthContextOut:
    return AuthContextOut.model_validate(build_auth_context(db, ctx.user))


# --------------------------------------------------------------------------
# Session listing / revocation (T-215)
# --------------------------------------------------------------------------


@router.get("/sessions", response_model=list[SessionOut], summary="List active sessions")
def list_sessions(
    ctx: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> list[SessionOut]:
    sessions = list_active_sessions(db, ctx.user.id)
    return [
        SessionOut(
            id=s.id,
            created_at=s.created_at,
            expires_at=s.expires_at,
            last_used_at=s.last_used_at,
            ip=s.ip,
            user_agent=s.user_agent,
            current=s.id == ctx.session.id,
        )
        for s in sessions
    ]


@router.delete("/sessions/{session_id}", summary="Revoke one of your sessions")
def revoke_one_session(
    session_id: uuid.UUID,
    request: Request,
    response: Response,
    ctx: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> dict:
    # Scoped to the current user — someone else's session ID is a 404.
    session = db.execute(
        select(UserSession).where(
            UserSession.id == session_id,
            UserSession.user_id == ctx.user.id,
        )
    ).scalars().first()
    if session is None:
        raise NotFoundError("SESSION_NOT_FOUND", "That session was not found.")

    was_current = session.id == ctx.session.id
    revoke_session(db, session)
    write_audit(
        db,
        action="SESSION_REVOKED",
        actor_user_id=ctx.user.id,
        target_type="session",
        target_id=session.id,
        metadata={"current": was_current},
    )
    db.commit()
    if was_current:
        clear_session_cookie(response)
    return {"ok": True, "was_current": was_current}


# --------------------------------------------------------------------------
# Password recovery / reset / change (T-216 – T-218)
# --------------------------------------------------------------------------


@router.post("/password/forgot", summary="Request a password reset link")
@limiter.limit("3/minute")
def forgot_password(payload: ForgotPasswordIn, request: Request, db: Session = Depends(get_db)) -> dict:
    email = payload.email.lower().strip()
    user = db.execute(select(User).where(User.email == email)).scalars().first()

    generic = {
        "ok": True,
        "message": "If an account with that email exists, reset instructions have been sent.",
    }

    if user is None or not user.is_active:
        # Same generic response — never reveal whether the account exists.
        logger.info("Password reset requested for unknown/disabled account")
        return generic

    raw_token = reset_service.issue_reset_token(db, user, ip=_client_ip(request))
    write_audit(
        db,
        action="PASSWORD_RESET_REQUESTED",
        actor_user_id=user.id,
        target_type="user",
        target_id=user.id,
        metadata={"ip": _client_ip(request)},
    )
    db.commit()

    # No email provider in MVP — surface the link in server logs only.
    # In development, also return it so the flow is testable end-to-end.
    link = password_reset_url(settings.frontend_url, raw_token)
    logger.warning("Password reset link for %s: %s", user.email, link)
    if settings.app_env != "production":
        return {**generic, "dev_reset_url": link}
    return generic


@router.post("/password/reset", summary="Confirm password reset with token")
@limiter.limit("10/minute")
def reset_password(payload: ResetPasswordIn, request: Request, response: Response, db: Session = Depends(get_db)) -> dict:
    user = reset_service.consume_reset_token(db, payload.token)
    if user is None:
        raise ValidationAppError(
            "This reset link is invalid or has expired. Request a new one.",
            details=[{"field": "token", "message": "Invalid or expired token."}],
        )

    user.password_hash = hash_password(payload.new_password)
    revoked = revoke_all_user_sessions(db, user.id)
    write_audit(
        db,
        action="PASSWORD_RESET_COMPLETED",
        actor_user_id=user.id,
        target_type="user",
        target_id=user.id,
        metadata={"sessions_revoked": revoked, "ip": _client_ip(request)},
    )
    db.commit()
    clear_session_cookie(response)
    logger.info("Password reset completed user_id=%s sessions_revoked=%d", user.id, revoked)
    return {"ok": True, "sessions_revoked": revoked}


@router.post("/password/change", summary="Change your password")
@limiter.limit("10/minute")
def change_password(
    payload: PasswordChangeIn,
    request: Request,
    response: Response,
    ctx: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_db),
) -> dict:
    user = ctx.user
    if not verify_password(user.password_hash, payload.current_password):
        raise UnauthorizedError("CURRENT_PASSWORD_INCORRECT", "Your current password is incorrect.")

    if payload.current_password == payload.new_password:
        raise ValidationAppError(
            "The new password must be different from your current password.",
            details=[{"field": "new_password", "message": "Choose a different password."}],
        )

    user.password_hash = hash_password(payload.new_password)
    # Rotate every session, then issue a fresh one for this request so the
    # user stays signed in everywhere else is logged out.
    revoke_all_user_sessions(db, user.id)
    _, raw_token = create_session(
        db, user, ip=_client_ip(request), user_agent=_user_agent(request)
    )
    write_audit(
        db,
        action="PASSWORD_CHANGED",
        actor_user_id=user.id,
        target_type="user",
        target_id=user.id,
        metadata={"ip": _client_ip(request)},
    )
    db.commit()
    set_session_cookie(response, raw_token)
    return {"ok": True}


# --------------------------------------------------------------------------
# Demo module (T-230 – T-237): one flag-guarded include.  With the flag off
# no demo routes exist at all (DEMO_ACCOUNTS.md R1) — /auth/demo and
# /auth/demo-config both answer 404 and the login page hides its CTAs.
# --------------------------------------------------------------------------

if settings.demo_mode_enabled:
    from app.modules.demo.router import router as demo_router

    router.include_router(demo_router)
