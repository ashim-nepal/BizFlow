"""Org-scoped dashboard summary endpoint (T-253).

Serves the workspace dashboard (frontend T-320) with the aggregates the
task lists: open/overdue/due-soon tasks, project status distribution,
task status distribution, customer count and pending invoices, plus the
recent org activity feed.
"""

from datetime import date, timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import OrgContext, get_active_org
from app.core.database import get_db
from app.models import AuditLog, Customer, Invoice, Project, Task, User
from app.schemas.dashboard import (
    ActivityItemOut,
    DashboardSummaryOut,
    DistributionItemOut,
    TaskItemOut,
)
from app.models.base import utcnow

router = APIRouter(tags=["dashboard"])


def _task_out(task: Task) -> TaskItemOut:
    return TaskItemOut(
        id=task.id,
        title=task.title,
        status=task.status,
        due_date=task.due_date,
        priority=task.priority,
        completed=task.status == "done",
    )


@router.get("/dashboard", response_model=DashboardSummaryOut)
def org_dashboard(
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> DashboardSummaryOut:
    org_id = org.organization.id
    today = date.today()

    projects_total = int(
        db.execute(
            select(func.count())
            .select_from(Project)
            .where(
                Project.organization_id == org_id,
                Project.archived_at.is_(None),
            )
        ).scalar_one()
    )

    project_status_rows = db.execute(
        select(Project.status, func.count())
        .where(
            Project.organization_id == org_id,
            Project.archived_at.is_(None),
        )
        .group_by(Project.status)
    ).all()
    project_status_distribution = [
        DistributionItemOut(label=str(status), value=int(count))
        for status, count in project_status_rows
    ]

    open_tasks = (
        db.execute(
            select(Task).where(
                Task.organization_id == org_id,
                Task.status.notin_(["done", "cancelled"]),
            )
        )
        .scalars()
        .all()
    )
    overdue = [t for t in open_tasks if t.due_date is not None and t.due_date < today]
    due_soon = [
        t
        for t in open_tasks
        if t.due_date is not None and today <= t.due_date <= today + timedelta(days=7)
    ]

    task_status_rows = db.execute(
        select(Task.status, func.count())
        .where(
            Task.organization_id == org_id,
            Task.status.notin_(["done", "cancelled"]),
        )
        .group_by(Task.status)
    ).all()
    task_status_distribution = [
        DistributionItemOut(label=str(status), value=int(count))
        for status, count in task_status_rows
    ]

    customers_total = int(
        db.execute(
            select(func.count())
            .select_from(Customer)
            .where(
                Customer.organization_id == org_id,
                Customer.archived_at.is_(None),
            )
        ).scalar_one()
    )

    invoices_pending = int(
        db.execute(
            select(func.count())
            .select_from(Invoice)
            .where(
                Invoice.organization_id == org_id,
                Invoice.status.in_(["draft", "sent"]),
            )
        ).scalar_one()
    )
    invoices_overdue = int(
        db.execute(
            select(func.count())
            .select_from(Invoice)
            .where(
                Invoice.organization_id == org_id,
                Invoice.status == "overdue",
            )
        ).scalar_one()
    )

    activity_rows = db.execute(
        select(AuditLog, User.email)
        .join(User, User.id == AuditLog.actor_user_id, isouter=True)
        .where(AuditLog.organization_id == org_id)
        .order_by(AuditLog.created_at.desc())
        .limit(15)
    ).all()

    return DashboardSummaryOut(
        organization_id=org_id,
        organization_name=org.organization.name,
        generated_at=utcnow(),
        projects_total=projects_total,
        tasks_open=len(open_tasks),
        tasks_overdue=len(overdue),
        tasks_due_soon=len(due_soon),
        customers_total=customers_total,
        invoices_pending=invoices_pending,
        invoices_overdue=invoices_overdue,
        project_status_distribution=project_status_distribution,
        task_status_distribution=task_status_distribution,
        due_soon_tasks=[_task_out(t) for t in due_soon],
        overdue_tasks=[_task_out(t) for t in overdue],
        recent_activity=[
            ActivityItemOut(
                id=log.id,
                action=log.action,
                actor_email=email,
                target_type=log.target_type,
                created_at=log.created_at,
                summary=None,
            )
            for log, email in activity_rows
        ],
    )
