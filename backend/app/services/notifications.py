"""Task status notifications (T-347).

When a task transitions into or out of ``done``, an in-app notice is fanned
out to workspace admins/owners and the project lead so the admin portal
learns about completions without polling the task list.
"""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Membership, Notice, NoticeRecipient, ProjectMember, Task, User
from app.services.audit import write_audit


def notify_task_status_change(
    db: Session,
    *,
    task: Task,
    actor: User,
    old_status: str,
    new_status: str,
) -> int:
    """Fan out a completion/reopen notice to workspace admins.

    Returns the number of recipients notified (0 when there was no
    done-transition or nobody to notify). Flushes only — the caller commits.
    """
    if old_status == new_status:
        return 0
    became_done = new_status == "done" and old_status != "done"
    reopened = old_status == "done" and new_status != "done"
    if not (became_done or reopened):
        return 0

    recipient_ids: set = set(
        db.execute(
            select(Membership.user_id).where(
                Membership.organization_id == task.organization_id,
                Membership.status == "active",
                Membership.role.in_(["owner", "admin"]),
            )
        ).scalars()
    )
    if task.project_id is not None:
        recipient_ids |= set(
            db.execute(
                select(ProjectMember.user_id).where(
                    ProjectMember.project_id == task.project_id,
                    ProjectMember.organization_id == task.organization_id,
                    ProjectMember.role == "lead",
                )
            ).scalars()
        )
    if recipient_ids:
        active = set(
            db.execute(
                select(User.id).where(User.id.in_(recipient_ids), User.is_active.is_(True))
            ).scalars()
        )
        recipient_ids &= active
    recipient_ids.discard(actor.id)
    if not recipient_ids:
        return 0

    if became_done:
        title = f"Task completed: {task.title}"
        body = f"{actor.full_name} marked \"{task.title}\" as done."
    else:
        title = f"Task reopened: {task.title}"
        body = f"{actor.full_name} moved \"{task.title}\" out of done (now {new_status})."

    notice = Notice(
        organization_id=task.organization_id,
        project_id=task.project_id,
        created_by=actor.id,
        kind="notice",
        title=title,
        body=body,
        audience_type="selected_users",
    )
    db.add(notice)
    db.flush()
    for uid in recipient_ids:
        db.add(NoticeRecipient(notice_id=notice.id, user_id=uid))
    write_audit(
        db,
        action="TASK_STATUS_NOTICE",
        actor_user_id=actor.id,
        organization_id=task.organization_id,
        target_type="task",
        target_id=task.id,
        metadata={"from": old_status, "to": new_status, "recipients": len(recipient_ids)},
    )
    return len(recipient_ids)
