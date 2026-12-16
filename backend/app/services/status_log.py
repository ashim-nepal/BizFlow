"""Append-only status trails for projects and tasks (T-368).

Mirrors the invoice status log: callers record the transition right after
mutating the entity, then commit with the rest of the request. Actor ids are
nullable so anonymized/deleted users keep their history (FK SET NULL).
"""

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.project import Project
from app.models.project_status_log import ProjectStatusLog
from app.models.task import Task
from app.models.task_status_log import TaskStatusLog
from app.models.user import User
from app.schemas.workflow import ProjectStatusLogOut, TaskStatusLogOut

# Bookkeeping pseudo-status for archive events on the project trail.
ARCHIVED = "archived"


def log_project_status(
    db: Session,
    project: Project,
    from_status: str | None,
    to_status: str,
    actor_user_id: uuid.UUID | None,
    note: str | None = None,
) -> None:
    """Append one row to a project's status trail."""
    db.add(
        ProjectStatusLog(
            organization_id=project.organization_id,
            project_id=project.id,
            from_status=from_status,
            to_status=to_status,
            actor_user_id=actor_user_id,
            note=note,
        )
    )
    db.flush()


def log_task_status(
    db: Session,
    task: Task,
    from_status: str | None,
    to_status: str,
    actor_user_id: uuid.UUID | None,
    note: str | None = None,
) -> None:
    """Append one row to a task's status trail."""
    db.add(
        TaskStatusLog(
            organization_id=task.organization_id,
            task_id=task.id,
            from_status=from_status,
            to_status=to_status,
            actor_user_id=actor_user_id,
            note=note,
        )
    )
    db.flush()


def project_logs_out(db: Session, project_id: uuid.UUID) -> list[ProjectStatusLogOut]:
    """Project status trail with actor identity joined (readable by every member)."""
    rows = db.execute(
        select(ProjectStatusLog, User.email, User.full_name)
        .outerjoin(User, User.id == ProjectStatusLog.actor_user_id)
        .where(ProjectStatusLog.project_id == project_id)
        .order_by(ProjectStatusLog.created_at.asc())
    ).all()
    return [
        ProjectStatusLogOut(
            id=log.id,
            from_status=log.from_status,
            to_status=log.to_status,
            actor_user_id=log.actor_user_id,
            actor_email=email,
            actor_name=full_name,
            note=log.note,
            created_at=log.created_at,
        )
        for log, email, full_name in rows
    ]


def task_logs_out(db: Session, task_id: uuid.UUID) -> list[TaskStatusLogOut]:
    """Task status trail with actor identity joined (readable by every member)."""
    rows = db.execute(
        select(TaskStatusLog, User.email, User.full_name)
        .outerjoin(User, User.id == TaskStatusLog.actor_user_id)
        .where(TaskStatusLog.task_id == task_id)
        .order_by(TaskStatusLog.created_at.asc())
    ).all()
    return [
        TaskStatusLogOut(
            id=log.id,
            from_status=log.from_status,
            to_status=log.to_status,
            actor_user_id=log.actor_user_id,
            actor_email=email,
            actor_name=full_name,
            note=log.note,
            created_at=log.created_at,
        )
        for log, email, full_name in rows
    ]
