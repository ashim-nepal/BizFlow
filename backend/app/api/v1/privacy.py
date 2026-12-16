"""Privacy endpoints — data export + account deletion (T-257, T-258).

Exports are written to the private storage root under random names and
tracked in ``export_jobs``; only the requesting user can download them.
Account deletion either purges a demo sandbox outright or anonymizes the
permanent account while preserving referential integrity (T-258).
"""

import logging
import secrets
import uuid

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.api.deps import OrgContext, get_current_user, require_org_roles
from app.core.config import settings
from app.core.database import get_db
from app.core.errors import AppError
from app.core.rate_limit import limiter
from app.core.security import hash_password
from app.models import (
    ExportJob,
    Membership,
    Organization,
    PasswordResetToken,
    User,
    UserSession,
)
from app.models.base import utcnow
from app.schemas.privacy import (
    AccountDeleteIn,
    AccountDeleteOut,
    ExportJobOut,
    ExportListOut,
)
from app.services.audit import write_audit
from app.services.privacy import create_export_job, purge_expired_exports, read_export
from app.services.sessions import clear_session_cookie

logger = logging.getLogger("bizflow.privacy")

router = APIRouter(prefix="/privacy", tags=["privacy"])


def _job_out(job: ExportJob) -> ExportJobOut:
    downloadable = (
        job.status == "completed"
        and job.file_path is not None
        and (job.expires_at is None or job.expires_at > utcnow())
    )
    return ExportJobOut(
        id=job.id,
        scope=job.scope,
        status=job.status,
        organization_id=job.organization_id,
        created_at=job.created_at,
        expires_at=job.expires_at,
        download_url=f"/api/v1/privacy/exports/{job.id}" if downloadable else None,
    )


# ---------------------------------------------------------------------------
# T-257 — personal data export
# ---------------------------------------------------------------------------


@router.post(
    "/export",
    response_model=ExportJobOut,
    status_code=status.HTTP_201_CREATED,
    summary="Request a JSON export of your personal data (T-257)",
)
@limiter.limit("10/minute")
def request_user_export(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ExportJobOut:
    purge_expired_exports(db)
    job = create_export_job(db, scope="user", user=user)
    db.commit()
    db.refresh(job)
    return _job_out(job)


@router.post(
    "/export/organization",
    response_model=ExportJobOut,
    status_code=status.HTTP_201_CREATED,
    summary="Request a JSON export of this workspace (owner/admin; T-257)",
)
@limiter.limit("10/minute")
def request_org_export(
    request: Request,
    org: OrgContext = Depends(require_org_roles("owner", "admin")),
    db: Session = Depends(get_db),
) -> ExportJobOut:
    purge_expired_exports(db)
    job = create_export_job(
        db, scope="organization", user=org.user, organization=org.organization
    )
    db.commit()
    db.refresh(job)
    return _job_out(job)


@router.get(
    "/exports",
    response_model=ExportListOut,
    summary="List your export jobs",
)
def list_my_exports(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ExportListOut:
    purge_expired_exports(db)
    db.commit()
    rows = (
        db.execute(
            select(ExportJob)
            .where(ExportJob.requested_by == user.id)
            .order_by(ExportJob.created_at.desc())
            .limit(50)
        )
        .scalars()
        .all()
    )
    return ExportListOut(items=[_job_out(job) for job in rows], total=len(rows))


@router.get(
    "/exports/{job_id}",
    summary="Download one of your export files (T-257)",
)
@limiter.limit("10/minute")
def download_export(
    job_id: uuid.UUID,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    job = db.get(ExportJob, job_id)
    # Exports are private to their requester — anything else is a 404.
    if job is None or job.requested_by != user.id:
        raise AppError(404, "EXPORT_NOT_FOUND", "That export was not found.")
    content = read_export(db, job)
    filename = f"bizflow-export-{job.scope}-{str(job.id)[:8]}.json"
    return Response(
        content=content,
        media_type="application/json",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


# ---------------------------------------------------------------------------
# T-258 — account deletion
# ---------------------------------------------------------------------------


def _assert_deletable(db: Session, user: User) -> None:
    """Refuse deletions that would strand the platform or a workspace."""
    if user.platform_role == "superadmin":
        superadmins = int(
            db.execute(
                select(func.count())
                .select_from(User)
                .where(User.platform_role == "superadmin", User.is_active.is_(True))
            ).scalar_one()
        )
        if superadmins <= 1:
            raise AppError(
                422,
                "LAST_SUPERADMIN",
                "You are the last active superadmin — promote another admin first.",
            )

    owned = db.execute(
        select(Membership.organization_id, Organization.name)
        .join(Organization, Organization.id == Membership.organization_id)
        .where(
            Membership.user_id == user.id,
            Membership.role == "owner",
            Membership.status == "active",
            Organization.is_demo.is_(False),
        )
    ).all()
    stranded: list[str] = []
    for org_id, org_name in owned:
        other_owners = int(
            db.execute(
                select(func.count())
                .select_from(Membership)
                .where(
                    Membership.organization_id == org_id,
                    Membership.role == "owner",
                    Membership.status == "active",
                    Membership.user_id != user.id,
                )
            ).scalar_one()
        )
        if other_owners == 0:
            stranded.append(org_name)
    if stranded:
        raise AppError(
            422,
            "LAST_OWNER",
            "You are the only active owner of: " + ", ".join(stranded) + ". "
            "Transfer ownership or promote another owner first.",
            details={"organizations": stranded},
        )


def _purge_demo_user(db: Session, user: User) -> None:
    """Delete a demo sandbox outright: sessions, memberships, user, orphan
    demo orgs — the same shape as the sweeper but scoped to one user."""
    user_id = user.id
    db.execute(delete(UserSession).where(UserSession.user_id == user_id))
    db.execute(delete(Membership).where(Membership.user_id == user_id))
    db.execute(delete(User).where(User.id == user_id))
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
        action="ACCOUNT_DELETED",
        actor_user_id=None,
        target_type="user",
        target_id=user_id,
        metadata={"mode": "demo_purged"},
    )
    try:
        from app.modules.demo.service import invalidate_config_cache

        invalidate_config_cache()
    except Exception:  # pragma: no cover - cache invalidation is best-effort
        logger.warning("Demo config cache invalidation failed", exc_info=True)


def _anonymize_user(db: Session, user: User) -> None:
    """Erasure for a permanent account: identity scrubbed, sessions and
    recovery tokens removed, memberships released (rows kept so historical
    tasks/audits stay intact)."""
    now = utcnow()
    user.email = f"deleted-{uuid.uuid4().hex[:12]}@deleted.invalid"
    user.full_name = "Deleted user"
    user.password_hash = hash_password(secrets.token_urlsafe(32))
    user.platform_role = "user"
    user.is_active = False
    user.deactivated_at = now

    db.execute(
        update(Membership)
        .where(Membership.user_id == user.id)
        .values(status="removed")
    )
    db.execute(delete(UserSession).where(UserSession.user_id == user.id))
    db.execute(delete(PasswordResetToken).where(PasswordResetToken.user_id == user.id))

    write_audit(
        db,
        action="ACCOUNT_DELETED",
        actor_user_id=user.id,
        target_type="user",
        target_id=user.id,
        metadata={"mode": "account_anonymized"},
    )


@router.post(
    "/delete",
    response_model=AccountDeleteOut,
    summary="Delete your account (T-258)",
)
@limiter.limit("3/minute")
def delete_account(
    payload: AccountDeleteIn,
    request: Request,
    response: Response,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AccountDeleteOut:
    """Self-service account deletion with a typed email confirmation.

    Guards: last active superadmin and last active owner of any non-demo
    workspace are refused (422) so nothing is left stranded.  Demo
    accounts are purged outright; permanent accounts are anonymized.
    """
    if payload.confirm_email.strip().lower() != user.email:
        raise AppError(
            422,
            "CONFIRM_EMAIL_MISMATCH",
            "The confirmation email does not match your account email.",
        )

    _assert_deletable(db, user)

    if user.is_demo:
        _purge_demo_user(db, user)
        mode = "demo_purged"
        logger.info("Demo account deleted user_id=%s", user.id)
    else:
        _anonymize_user(db, user)
        mode = "account_anonymized"
        logger.info("Account anonymized user_id=%s", user.id)

    db.commit()
    clear_session_cookie(response)
    return AccountDeleteOut(mode=mode)
