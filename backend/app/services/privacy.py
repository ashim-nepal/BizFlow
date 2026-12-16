"""Privacy data export + retention (T-257, T-265).

Produces a JSON snapshot of a user's (or workspace's) data, writes it to
the private storage root under a random name, and tracks it in
``export_jobs`` with an expiry.  Files are only readable through the
authenticated download endpoint; expired jobs are unlinked by the lazy
purge (called on every export list/create) and by the background
sweeper.
"""

import json
import logging
import uuid
from datetime import timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import AppError
from app.core.storage import delete_private, write_private
from app.models import (
    AuditLog,
    Customer,
    ExportJob,
    Invitation,
    Invoice,
    Membership,
    Note,
    Notice,
    NoticeRecipient,
    Organization,
    Payment,
    Project,
    Task,
    User,
    UserSession,
)
from app.models.base import utcnow
from app.services.audit import write_audit

logger = logging.getLogger("bizflow.privacy")

# Per-section cap so a huge workspace cannot produce an unbounded file.
_MAX_ROWS = 2000

_USER_EXPORT = "user"
_ORG_EXPORT = "organization"


def _iso(value: Any) -> Any:
    return value.isoformat() if hasattr(value, "isoformat") else value


def _rows(rows: list[dict[str, Any]]) -> dict[str, Any]:
    """Cap a section and flag truncation so the consumer knows."""
    if len(rows) > _MAX_ROWS:
        return {"items": rows[:_MAX_ROWS], "truncated": True, "count": len(rows)}
    return {"items": rows, "truncated": False, "count": len(rows)}


# ---------------------------------------------------------------------------
# Export builders
# ---------------------------------------------------------------------------


def build_user_export(db: Session, user: User) -> dict[str, Any]:
    """Everything the platform holds about one person (their own rows)."""
    memberships = db.execute(
        select(Membership, Organization)
        .join(Organization, Organization.id == Membership.organization_id)
        .where(Membership.user_id == user.id)
        .order_by(Membership.created_at.asc())
    ).all()

    sessions = db.execute(
        select(UserSession)
        .where(UserSession.user_id == user.id)
        .order_by(UserSession.created_at.desc())
        .limit(_MAX_ROWS)
    ).scalars().all()

    tasks = db.execute(
        select(Task, Organization.name)
        .join(Organization, Organization.id == Task.organization_id, isouter=True)
        .where((Task.assignee_id == user.id) | (Task.created_by == user.id))
        .order_by(Task.created_at.desc())
        .limit(_MAX_ROWS)
    ).all()

    notes = db.execute(
        select(Note)
        .where(Note.user_id == user.id)
        .order_by(Note.created_at.desc())
        .limit(_MAX_ROWS)
    ).scalars().all()

    sent_notices = db.execute(
        select(Notice)
        .where(Notice.created_by == user.id)
        .order_by(Notice.created_at.desc())
        .limit(_MAX_ROWS)
    ).scalars().all()

    received_rows = db.execute(
        select(Notice, NoticeRecipient.read_at)
        .join(NoticeRecipient, NoticeRecipient.notice_id == Notice.id)
        .where(NoticeRecipient.user_id == user.id)
        .order_by(Notice.created_at.desc())
        .limit(_MAX_ROWS)
    ).all()

    authored_audit = db.execute(
        select(AuditLog)
        .where(AuditLog.actor_user_id == user.id)
        .order_by(AuditLog.created_at.desc())
        .limit(_MAX_ROWS)
    ).scalars().all()

    invitations = db.execute(
        select(Invitation)
        .where(Invitation.email == user.email)
        .order_by(Invitation.created_at.desc())
        .limit(_MAX_ROWS)
    ).scalars().all()

    return {
        "profile": {
            "id": str(user.id),
            "email": user.email,
            "full_name": user.full_name,
            "platform_role": user.platform_role,
            "is_active": user.is_active,
            "is_demo": user.is_demo,
            "created_at": _iso(user.created_at),
        },
        "memberships": _rows(
            [
                {
                    "organization_id": str(org.id),
                    "organization_name": org.name,
                    "role": m.role,
                    "status": m.status,
                    "joined_at": _iso(m.created_at),
                }
                for m, org in memberships
            ]
        ),
        "sessions": _rows(
            [
                {
                    "created_at": _iso(s.created_at),
                    "expires_at": _iso(s.expires_at),
                    "last_used_at": _iso(s.last_used_at),
                    "revoked_at": _iso(s.revoked_at),
                    "ip": s.ip,
                    "user_agent": s.user_agent,
                }
                for s in sessions
            ]
        ),
        "tasks": _rows(
            [
                {
                    "id": str(t.id),
                    "organization_name": org_name,
                    "title": t.title,
                    "status": t.status,
                    "priority": t.priority,
                    "due_date": _iso(t.due_date),
                    "created_at": _iso(t.created_at),
                }
                for t, org_name in tasks
            ]
        ),
        "notes": _rows(
            [
                {"id": str(n.id), "body": n.body, "created_at": _iso(n.created_at)}
                for n in notes
            ]
        ),
        "notices_sent": _rows(
            [
                {
                    "id": str(n.id),
                    "kind": n.kind,
                    "title": n.title,
                    "body": n.body,
                    "created_at": _iso(n.created_at),
                }
                for n in sent_notices
            ]
        ),
        "notices_received": _rows(
            [
                {
                    "id": str(n.id),
                    "kind": n.kind,
                    "title": n.title,
                    "body": n.body,
                    "created_at": _iso(n.created_at),
                    "read_at": _iso(read_at),
                }
                for n, read_at in received_rows
            ]
        ),
        "invitations": _rows(
            [
                {
                    "id": str(i.id),
                    "email": i.email,
                    "role": i.role,
                    "expires_at": _iso(i.expires_at),
                    "accepted_at": _iso(i.accepted_at),
                    "revoked_at": _iso(i.revoked_at),
                }
                for i in invitations
            ]
        ),
        "activity": _rows(
            [
                {
                    "action": a.action,
                    "target_type": a.target_type,
                    "target_id": str(a.target_id) if a.target_id else None,
                    "created_at": _iso(a.created_at),
                    "metadata": a.event_metadata,
                }
                for a in authored_audit
            ]
        ),
    }


def build_org_export(db: Session, organization: Organization) -> dict[str, Any]:
    """Workspace snapshot — owner/admin authorized (T-257 org scope)."""
    org_id = organization.id

    members = db.execute(
        select(Membership, User)
        .join(User, User.id == Membership.user_id)
        .where(Membership.organization_id == org_id)
        .order_by(Membership.created_at.asc())
        .limit(_MAX_ROWS)
    ).all()

    customers = db.execute(
        select(Customer)
        .where(Customer.organization_id == org_id)
        .order_by(Customer.created_at.asc())
        .limit(_MAX_ROWS)
    ).scalars().all()

    projects = db.execute(
        select(Project)
        .where(Project.organization_id == org_id)
        .order_by(Project.created_at.asc())
        .limit(_MAX_ROWS)
    ).scalars().all()

    tasks = db.execute(
        select(Task)
        .where(Task.organization_id == org_id)
        .order_by(Task.created_at.asc())
        .limit(_MAX_ROWS)
    ).scalars().all()

    invoices = db.execute(
        select(Invoice)
        .where(Invoice.organization_id == org_id)
        .limit(_MAX_ROWS)
    ).scalars().all()

    payments = db.execute(
        select(Payment)
        .where(Payment.organization_id == org_id)
        .order_by(Payment.created_at.asc())
        .limit(_MAX_ROWS)
    ).scalars().all()

    invitations = db.execute(
        select(Invitation)
        .where(Invitation.organization_id == org_id)
        .order_by(Invitation.created_at.asc())
        .limit(_MAX_ROWS)
    ).scalars().all()

    notices = db.execute(
        select(Notice)
        .where(Notice.organization_id == org_id)
        .order_by(Notice.created_at.asc())
        .limit(_MAX_ROWS)
    ).scalars().all()

    audit_rows = db.execute(
        select(AuditLog)
        .where(AuditLog.organization_id == org_id)
        .order_by(AuditLog.created_at.asc())
        .limit(_MAX_ROWS)
    ).scalars().all()

    invoice_items_by_invoice: dict[uuid.UUID, list[dict[str, Any]]] = {}
    for invoice in invoices:
        invoice_items_by_invoice[invoice.id] = [
            {
                "description": item.description,
                "quantity": str(item.quantity),
                "unit_price": str(item.unit_price),
                "line_total": str(item.line_total),
            }
            for item in invoice.items
        ]

    return {
        "organization": {
            "id": str(organization.id),
            "name": organization.name,
            "slug": organization.slug,
            "is_demo": organization.is_demo,
            "created_at": _iso(organization.created_at),
        },
        "members": _rows(
            [
                {
                    "email": u.email,
                    "full_name": u.full_name,
                    "role": m.role,
                    "status": m.status,
                    "joined_at": _iso(m.created_at),
                }
                for m, u in members
            ]
        ),
        "customers": _rows(
            [
                {
                    "name": c.name,
                    "email": c.email,
                    "phone": c.phone,
                    "company": c.company,
                    "created_at": _iso(c.created_at),
                }
                for c in customers
            ]
        ),
        "projects": _rows(
            [
                {
                    "name": p.name,
                    "description": p.description,
                    "status": p.status,
                    "start_date": _iso(p.start_date),
                    "due_date": _iso(p.due_date),
                    "archived": p.archived_at is not None,
                }
                for p in projects
            ]
        ),
        "tasks": _rows(
            [
                {
                    "title": t.title,
                    "status": t.status,
                    "priority": t.priority,
                    "due_date": _iso(t.due_date),
                    "created_at": _iso(t.created_at),
                }
                for t in tasks
            ]
        ),
        "invoices": _rows(
            [
                {
                    "invoice_number": inv.invoice_number,
                    "status": inv.status,
                    "currency": inv.currency,
                    "subtotal": str(inv.subtotal),
                    "total": str(inv.total),
                    "issue_date": _iso(inv.issue_date),
                    "due_date": _iso(inv.due_date),
                    "items": invoice_items_by_invoice.get(inv.id, []),
                }
                for inv in invoices
            ]
        ),
        "payments": _rows(
            [
                {
                    "invoice_id": str(p.invoice_id),
                    "amount": str(p.amount),
                    "method": p.method,
                    "reference": p.reference,
                    "received_on": _iso(p.received_on),
                }
                for p in payments
            ]
        ),
        "invitations": _rows(
            [
                {
                    "email": i.email,
                    "role": i.role,
                    "expires_at": _iso(i.expires_at),
                    "accepted_at": _iso(i.accepted_at),
                    "revoked_at": _iso(i.revoked_at),
                }
                for i in invitations
            ]
        ),
        "notices": _rows(
            [
                {
                    "kind": n.kind,
                    "title": n.title,
                    "body": n.body,
                    "created_at": _iso(n.created_at),
                }
                for n in notices
            ]
        ),
        "activity": _rows(
            [
                {
                    "action": a.action,
                    "target_type": a.target_type,
                    "target_id": str(a.target_id) if a.target_id else None,
                    "created_at": _iso(a.created_at),
                    "metadata": a.event_metadata,
                }
                for a in audit_rows
            ]
        ),
    }


# ---------------------------------------------------------------------------
# Job lifecycle
# ---------------------------------------------------------------------------


def create_export_job(
    db: Session,
    *,
    scope: str,
    user: User,
    organization: Organization | None = None,
) -> ExportJob:
    """Build the snapshot, write it privately, and register the job."""
    data = (
        build_org_export(db, organization)
        if scope == _ORG_EXPORT and organization is not None
        else build_user_export(db, user)
    )
    payload = {
        "export": {
            "scope": scope,
            "generated_at": _iso(utcnow()),
            "requested_by": user.email,
            "retention_days": settings.export_retention_days,
        },
        "data": data,
    }
    raw = json.dumps(payload, indent=2, default=str, ensure_ascii=False).encode("utf-8")
    rel_path = write_private("exports", raw, suffix=".json")

    now = utcnow()
    job = ExportJob(
        organization_id=organization.id if organization is not None else None,
        requested_by=user.id,
        scope=scope,
        status="completed",
        file_path=rel_path,
        expires_at=now + timedelta(days=settings.export_retention_days),
        completed_at=now,
    )
    db.add(job)
    db.flush()
    write_audit(
        db,
        action="PRIVACY_EXPORT_REQUESTED",
        actor_user_id=user.id,
        organization_id=organization.id if organization is not None else None,
        target_type="export_job",
        target_id=job.id,
        metadata={"scope": scope, "bytes": len(raw)},
    )
    logger.info("Privacy export created job_id=%s scope=%s by=%s", job.id, scope, user.id)
    return job


def read_export(db: Session, job: ExportJob) -> bytes:
    """Read an export file; expired jobs are purged and reported as 410."""
    if job.status == "expired" or (job.expires_at is not None and job.expires_at <= utcnow()):
        delete_private(job.file_path)
        job.file_path = None
        job.status = "expired"
        db.commit()
        raise AppError(410, "EXPORT_EXPIRED", "This export has expired and was deleted.")
    if job.status != "completed" or not job.file_path:
        raise AppError(410, "EXPORT_UNAVAILABLE", "This export is no longer available.")
    from app.core.storage import read_private

    return read_private(job.file_path)


def purge_expired_exports(db: Session) -> int:
    """Unlink expired export files and mark their jobs ``expired`` (T-265)."""
    now = utcnow()
    jobs = (
        db.execute(
            select(ExportJob).where(
                ExportJob.status == "completed",
                ExportJob.expires_at.is_not(None),
                ExportJob.expires_at <= now,
            )
        )
        .scalars()
        .all()
    )
    for job in jobs:
        delete_private(job.file_path)
        job.file_path = None
        job.status = "expired"
    if jobs:
        db.flush()
    return len(jobs)
