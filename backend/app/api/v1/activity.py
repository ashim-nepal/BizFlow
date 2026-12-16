"""Org-scoped audit activity feed for workspace members (T-256).

The platform-wide feed lives at ``GET /admin/activity`` behind
``require_platform_admin``; this endpoint exposes the same data scoped to
the workspaces the caller actively belongs to (superadmins stay
unscoped).  Metadata has already been redacted at write time by
``app.services.audit``.
"""

import uuid
from datetime import timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import actor_org_ids, get_current_user
from app.core.database import get_db
from app.models import AuditLog, Organization, User
from app.models.base import utcnow
from app.schemas.activity import ActivityEntryOut, ActivityListOut

router = APIRouter(tags=["activity"])


@router.get(
    "/activity",
    response_model=ActivityListOut,
    summary="Org-scoped audit activity feed (T-256)",
)
def list_activity(
    q: str | None = Query(default=None, max_length=100),
    action: str | None = Query(default=None, max_length=64),
    organization_id: uuid.UUID | None = Query(default=None),
    actor_user_id: uuid.UUID | None = Query(default=None),
    days: int = Query(default=30, ge=1, le=365),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
    actor: User = Depends(get_current_user),
) -> ActivityListOut:
    """Activity of the caller's workspaces (T-256/T-275).

    Superadmins are unscoped; everyone else only sees rows whose
    ``organization_id`` is one of their active memberships, plus audit
    rows they personally produced.  A foreign ``organization_id`` filter
    simply yields an empty page (no cross-tenant leak).
    """
    conditions = [AuditLog.created_at >= utcnow() - timedelta(days=days)]
    org_ids = actor_org_ids(db, actor)
    if org_ids is not None:
        if org_ids:
            conditions.append(
                or_(
                    AuditLog.organization_id.in_(org_ids),
                    AuditLog.actor_user_id == actor.id,
                )
            )
        else:
            conditions.append(AuditLog.actor_user_id == actor.id)
    if q and q.strip():
        needle = f"%{q.strip()}%"
        conditions.append(
            or_(AuditLog.action.ilike(needle), User.email.ilike(needle))
        )
    if action:
        conditions.append(AuditLog.action == action)
    if organization_id is not None:
        conditions.append(AuditLog.organization_id == organization_id)
    if actor_user_id is not None:
        conditions.append(AuditLog.actor_user_id == actor_user_id)

    total = int(
        db.execute(
            select(func.count())
            .select_from(AuditLog)
            .join(User, User.id == AuditLog.actor_user_id, isouter=True)
            .where(*conditions)
        ).scalar_one()
    )
    rows = db.execute(
        select(AuditLog, User.email, User.full_name, Organization.name)
        .join(User, User.id == AuditLog.actor_user_id, isouter=True)
        .join(Organization, Organization.id == AuditLog.organization_id, isouter=True)
        .where(*conditions)
        .order_by(AuditLog.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return ActivityListOut(
        items=[
            ActivityEntryOut(
                id=log.id,
                action=log.action,
                actor_user_id=log.actor_user_id,
                actor_email=email,
                actor_name=name,
                organization_id=log.organization_id,
                organization_name=org_name,
                target_type=log.target_type,
                target_id=log.target_id,
                created_at=log.created_at,
                metadata=log.event_metadata,
            )
            for log, email, name, org_name in rows
        ],
        total=total,
        page=page,
        page_size=page_size,
    )
