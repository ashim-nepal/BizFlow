"""Member workflow API (T-345 – T-347) + tenant project management (T-251).

Regular workspace members use these endpoints for their personal portal:
- project list/detail/members/notes **plus** owner/admin project
  create/update/archive with same-org customer validation (T-251),
- task list/create/get/patch (status updates; completion notifies admins),
- letters/notices inbox with read receipts + compose to workspace/project/users,
- personal dashboard summary (``GET /dashboard/me``).
"""

import uuid
from datetime import date, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy import and_, case, func, select, update
from sqlalchemy.orm import Session

from app.api.deps import OrgContext, get_active_org, get_current_user, require_org_roles
from app.core.database import get_db
from app.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationAppError
from app.core.rate_limit import limiter
from app.models import (
    Customer,
    Membership,
    Note,
    Notice,
    NoticeRecipient,
    Organization,
    Project,
    ProjectMember,
    Task,
    User,
)
from app.models.base import utcnow
from app.schemas.dashboard import DistributionItemOut
from app.schemas.workflow import (
    MyDashboardSummaryOut,
    NoteCreateIn,
    NoteOut,
    NoticeReplyIn,
    NoticeSendIn,
    ProjectCreateIn,
    ProjectMemberOut,
    ProjectOut,
    ProjectStatusLogOut,
    ProjectUpdateIn,
    TaskCreateIn,
    TaskDetailOut,
    TaskStatusLogOut,
    TaskUpdateIn,
    UnreadCountOut,
    UserNoticeOut,
    UserTaskOut,
)
from app.services.audit import write_audit
from app.services.notifications import notify_task_status_change
from app.services.status_log import (
    ARCHIVED,
    log_project_status,
    log_task_status,
    project_logs_out,
    task_logs_out,
)
from app.services.tenant import get_scoped

router = APIRouter(tags=["workflow"])

TASK_STATUS_ORDER = ("todo", "in_progress", "review", "done", "cancelled")
TASK_STATUS_LABELS = {
    "todo": "To do",
    "in_progress": "In progress",
    "review": "Review",
    "done": "Done",
    "cancelled": "Cancelled",
}


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _require_project(db: Session, organization_id: uuid.UUID, project_id: uuid.UUID) -> Project:
    project = db.get(Project, project_id)
    if project is None or project.organization_id != organization_id or project.archived_at is not None:
        raise NotFoundError("PROJECT_NOT_FOUND", "That project was not found.")
    return project


def _require_task(db: Session, organization_id: uuid.UUID, task_id: uuid.UUID) -> Task:
    task = db.get(Task, task_id)
    if task is None or task.organization_id != organization_id:
        raise NotFoundError("TASK_NOT_FOUND", "That task was not found.")
    return task


def _user_task_out(
    db: Session, task: Task, *, project_name: str | None = None, assignee_name: str | None = None
) -> UserTaskOut:
    if project_name is None and task.project_id is not None:
        project = db.get(Project, task.project_id)
        project_name = project.name if project else None
    if assignee_name is None and task.assignee_id is not None:
        assignee = db.get(User, task.assignee_id)
        assignee_name = assignee.full_name if assignee else None
    return UserTaskOut(
        id=task.id,
        organization_id=task.organization_id,
        project_id=task.project_id,
        project_name=project_name,
        assignee_id=task.assignee_id,
        assignee_name=assignee_name,
        title=task.title,
        description=task.description,
        status=task.status,
        priority=task.priority,
        due_date=task.due_date,
        completed_at=task.completed_at,
        created_at=task.created_at,
        updated_at=task.updated_at,
    )


def _note_out(note: Note, author: User | None) -> NoteOut:
    return NoteOut(
        id=note.id,
        task_id=note.task_id,
        project_id=note.project_id,
        body=note.body,
        author_id=note.user_id,
        author_name=author.full_name if author else None,
        author_email=author.email if author else None,
        created_at=note.created_at,
    )


def _list_notes(db: Session, *, task_id: uuid.UUID | None, project_id: uuid.UUID | None) -> list[NoteOut]:
    stmt = select(Note, User).join(User, User.id == Note.user_id, isouter=True)
    if task_id is not None:
        stmt = stmt.where(Note.task_id == task_id)
    else:
        stmt = stmt.where(Note.project_id == project_id)
    rows = db.execute(stmt.order_by(Note.created_at.desc()).limit(100)).all()
    return [_note_out(note, author) for note, author in rows]


def _create_note(
    db: Session,
    *,
    organization_id: uuid.UUID,
    user_id: uuid.UUID,
    body: str,
    task_id: uuid.UUID | None = None,
    project_id: uuid.UUID | None = None,
) -> NoteOut:
    note = Note(
        organization_id=organization_id,
        task_id=task_id,
        project_id=project_id,
        user_id=user_id,
        body=body.strip(),
    )
    db.add(note)
    db.flush()
    write_audit(
        db,
        action="NOTE_CREATED",
        actor_user_id=user_id,
        organization_id=organization_id,
        target_type="task" if task_id is not None else "project",
        target_id=task_id if task_id is not None else project_id,
        metadata={"note_id": str(note.id)},
    )
    db.commit()
    db.refresh(note)
    return _note_out(note, db.get(User, user_id))


def _unread_count(db: Session, user_id: uuid.UUID) -> int:
    return int(
        db.execute(
            select(func.count())
            .select_from(NoticeRecipient)
            .where(
                NoticeRecipient.user_id == user_id,
                NoticeRecipient.read_at.is_(None),
            )
        ).scalar_one()
    )


def _notice_out(
    db: Session,
    notice: Notice,
    *,
    read_at: datetime | None = None,
    include_read_count: bool = False,
) -> UserNoticeOut:
    org = db.get(Organization, notice.organization_id) if notice.organization_id else None
    project = db.get(Project, notice.project_id) if notice.project_id else None
    creator = db.get(User, notice.created_by) if notice.created_by else None
    recipient_count = int(
        db.execute(
            select(func.count())
            .select_from(NoticeRecipient)
            .where(NoticeRecipient.notice_id == notice.id)
        ).scalar_one()
    )
    read_count = None
    if include_read_count:
        read_count = int(
            db.execute(
                select(func.count())
                .select_from(NoticeRecipient)
                .where(
                    NoticeRecipient.notice_id == notice.id,
                    NoticeRecipient.read_at.is_not(None),
                )
            ).scalar_one()
        )
    return UserNoticeOut(
        id=notice.id,
        kind=notice.kind,
        title=notice.title,
        body=notice.body,
        audience_type=notice.audience_type,
        organization_id=notice.organization_id,
        organization_name=org.name if org else None,
        project_id=notice.project_id,
        project_name=project.name if project else None,
        from_user_id=notice.created_by,
        from_name=creator.full_name if creator else None,
        from_email=creator.email if creator else None,
        recipient_count=recipient_count,
        read_count=read_count,
        created_at=notice.created_at,
        read_at=read_at,
        in_reply_to_id=notice.in_reply_to_id,
    )


def _projects_out(db: Session, projects: list[Project], viewer_id: uuid.UUID) -> list[ProjectOut]:
    if not projects:
        return []
    ids = [p.id for p in projects]
    task_rows = db.execute(
        select(
            Task.project_id,
            func.count(),
            func.coalesce(func.sum(case((Task.status == "done", 1), else_=0)), 0),
        )
        .where(Task.project_id.in_(ids))
        .group_by(Task.project_id)
    ).all()
    task_counts = {pid: (int(total), int(done)) for pid, total, done in task_rows}
    member_counts = dict(
        db.execute(
            select(ProjectMember.project_id, func.count())
            .where(ProjectMember.project_id.in_(ids))
            .group_by(ProjectMember.project_id)
        ).all()
    )
    my_roles = dict(
        db.execute(
            select(ProjectMember.project_id, ProjectMember.role)
            .where(ProjectMember.project_id.in_(ids), ProjectMember.user_id == viewer_id)
        ).all()
    )
    customer_ids = {p.customer_id for p in projects if p.customer_id is not None}
    customer_names: dict[uuid.UUID, str] = {}
    if customer_ids:
        customer_names = dict(
            db.execute(select(Customer.id, Customer.name).where(Customer.id.in_(customer_ids))).all()
        )
    out: list[ProjectOut] = []
    for project in projects:
        total, done = task_counts.get(project.id, (0, 0))
        out.append(
            ProjectOut(
                id=project.id,
                organization_id=project.organization_id,
                name=project.name,
                description=project.description,
                status=project.status,
                customer_id=project.customer_id,
                customer_name=customer_names.get(project.customer_id),
                start_date=project.start_date,
                due_date=project.due_date,
                archived_at=project.archived_at,
                created_at=project.created_at,
                task_count=total,
                tasks_done=done,
                member_count=int(member_counts.get(project.id, 0)),
                my_role=my_roles.get(project.id),
            )
        )
    return out


# ---------------------------------------------------------------------------
# Projects
# ---------------------------------------------------------------------------


@router.get("/projects", response_model=list[ProjectOut])
def list_projects(
    response: Response,
    q: str | None = Query(default=None, max_length=100),
    project_status: Literal["planned", "in_progress", "on_hold", "completed", "cancelled"]
    | None = Query(default=None, alias="status"),
    customer_id: uuid.UUID | None = Query(default=None),
    include_archived: bool = Query(default=False),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=100, ge=1, le=200),
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> list[ProjectOut]:
    """Org-scoped project list with filters + pagination (T-251/T-262).

    Rows come back as an array; ``X-Total-Count`` carries the match count.
    """
    stmt = select(Project).where(Project.organization_id == org.organization.id)
    if not include_archived:
        stmt = stmt.where(Project.archived_at.is_(None))
    if q and q.strip():
        stmt = stmt.where(Project.name.ilike(f"%{q.strip()}%"))
    if project_status is not None:
        stmt = stmt.where(Project.status == project_status)
    if customer_id is not None:
        stmt = stmt.where(Project.customer_id == customer_id)
    total = int(db.execute(select(func.count()).select_from(stmt.subquery())).scalar_one())
    projects = (
        db.execute(
            stmt.order_by(Project.name.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .scalars()
        .all()
    )
    response.headers["X-Total-Count"] = str(total)
    response.headers["X-Page"] = str(page)
    response.headers["X-Page-Size"] = str(page_size)
    return _projects_out(db, projects, viewer_id=org.user.id)


@router.get("/projects/{project_id}", response_model=ProjectOut)
def get_project(
    project_id: uuid.UUID,
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> ProjectOut:
    project = _require_project(db, org.organization.id, project_id)
    return _projects_out(db, [project], viewer_id=org.user.id)[0]


@router.get(
    "/projects/{project_id}/status-log",
    response_model=list[ProjectStatusLogOut],
    summary="Project status history (any workspace member; T-368)",
)
def get_project_status_log(
    project_id: uuid.UUID,
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> list[ProjectStatusLogOut]:
    # Archived projects keep their history readable.
    project = get_scoped(
        db,
        Project,
        project_id,
        org.organization.id,
        error_code="PROJECT_NOT_FOUND",
        message="That project was not found.",
    )
    return project_logs_out(db, project.id)


def _resolve_customer(db: Session, organization_id: uuid.UUID, customer_id: uuid.UUID | None) -> Customer | None:
    """Same-org customer validation for project links (T-251)."""
    if customer_id is None:
        return None
    customer = db.get(Customer, customer_id)
    if customer is None or customer.organization_id != organization_id:
        raise ValidationAppError("Selected customer does not belong to this workspace.")
    return customer


def _ensure_unique_project_name(
    db: Session, organization_id: uuid.UUID, name: str, *, exclude_id: uuid.UUID | None = None
) -> None:
    stmt = select(Project.id).where(
        Project.organization_id == organization_id,
        func.lower(func.btrim(Project.name)) == name.lower(),
    )
    if exclude_id is not None:
        stmt = stmt.where(Project.id != exclude_id)
    if db.execute(stmt).scalar_one_or_none() is not None:
        raise ConflictError(
            "PROJECT_NAME_EXISTS", "A project with this name already exists in this workspace."
        )


@router.post(
    "/projects",
    response_model=ProjectOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a project (owner/admin; T-251)",
)
@limiter.limit("60/minute")
def create_project(
    payload: ProjectCreateIn,
    request: Request,
    org: OrgContext = Depends(require_org_roles("owner", "admin")),
    db: Session = Depends(get_db),
) -> ProjectOut:
    name = payload.name.strip()
    _resolve_customer(db, org.organization.id, payload.customer_id)
    _ensure_unique_project_name(db, org.organization.id, name)
    project = Project(
        organization_id=org.organization.id,
        customer_id=payload.customer_id,
        name=name,
        description=payload.description.strip() if payload.description else None,
        status=payload.status,
        start_date=payload.start_date,
        due_date=payload.due_date,
        created_by=org.user.id,
    )
    db.add(project)
    db.flush()
    log_project_status(db, project, None, project.status, org.user.id, note="Project created")
    write_audit(
        db,
        action="PROJECT_CREATED",
        actor_user_id=org.user.id,
        organization_id=org.organization.id,
        target_type="project",
        target_id=project.id,
        metadata={"name": project.name, "status": project.status},
    )
    db.commit()
    db.refresh(project)
    return _projects_out(db, [project], viewer_id=org.user.id)[0]


@router.patch(
    "/projects/{project_id}",
    response_model=ProjectOut,
    summary="Update a project (owner/admin; T-251)",
)
@limiter.limit("60/minute")
def update_project(
    project_id: uuid.UUID,
    payload: ProjectUpdateIn,
    request: Request,
    org: OrgContext = Depends(require_org_roles("owner", "admin")),
    db: Session = Depends(get_db),
) -> ProjectOut:
    project = _require_project(db, org.organization.id, project_id)
    data = payload.model_dump(exclude_unset=True)
    old_status = project.status

    if "customer_id" in data:
        _resolve_customer(db, org.organization.id, data["customer_id"])
    if "name" in data and data["name"] is not None:
        name = data["name"].strip()
        _ensure_unique_project_name(db, org.organization.id, name, exclude_id=project.id)
        data["name"] = name
    if "description" in data and isinstance(data["description"], str):
        data["description"] = data["description"].strip() or None

    fields = sorted(data.keys())
    for key, value in data.items():
        setattr(project, key, value)
    if project.status != old_status:
        log_project_status(db, project, old_status, project.status, org.user.id)
    write_audit(
        db,
        action="PROJECT_UPDATED",
        actor_user_id=org.user.id,
        organization_id=org.organization.id,
        target_type="project",
        target_id=project.id,
        metadata={"fields": fields, "status": project.status},
    )
    db.commit()
    db.refresh(project)
    return _projects_out(db, [project], viewer_id=org.user.id)[0]


@router.post(
    "/projects/{project_id}/archive",
    response_model=ProjectOut,
    summary="Archive a project (owner/admin; T-251)",
)
@limiter.limit("30/minute")
def archive_project(
    project_id: uuid.UUID,
    request: Request,
    org: OrgContext = Depends(require_org_roles("owner", "admin")),
    db: Session = Depends(get_db),
) -> ProjectOut:
    project = _require_project(db, org.organization.id, project_id)
    project.archived_at = utcnow()
    log_project_status(db, project, project.status, ARCHIVED, org.user.id, note="Project archived")
    write_audit(
        db,
        action="PROJECT_ARCHIVED",
        actor_user_id=org.user.id,
        organization_id=org.organization.id,
        target_type="project",
        target_id=project.id,
        metadata={"name": project.name},
    )
    db.commit()
    db.refresh(project)
    return _projects_out(db, [project], viewer_id=org.user.id)[0]


@router.post(
    "/projects/{project_id}/unarchive",
    response_model=ProjectOut,
    summary="Restore an archived project (owner/admin; T-251)",
)
@limiter.limit("30/minute")
def unarchive_project(
    project_id: uuid.UUID,
    request: Request,
    org: OrgContext = Depends(require_org_roles("owner", "admin")),
    db: Session = Depends(get_db),
) -> ProjectOut:
    project = get_scoped(
        db,
        Project,
        project_id,
        org.organization.id,
        error_code="PROJECT_NOT_FOUND",
        message="That project was not found.",
    )
    if project.archived_at is not None:
        project.archived_at = None
        log_project_status(db, project, ARCHIVED, project.status, org.user.id, note="Project restored")
        write_audit(
            db,
            action="PROJECT_UNARCHIVED",
            actor_user_id=org.user.id,
            organization_id=org.organization.id,
            target_type="project",
            target_id=project.id,
            metadata={"name": project.name},
        )
        db.commit()
        db.refresh(project)
    return _projects_out(db, [project], viewer_id=org.user.id)[0]


@router.get("/projects/{project_id}/members", response_model=list[ProjectMemberOut])
def list_project_members(
    project_id: uuid.UUID,
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> list[ProjectMemberOut]:
    project = _require_project(db, org.organization.id, project_id)
    rows = (
        db.execute(
            select(ProjectMember, User)
            .join(User, User.id == ProjectMember.user_id)
            .where(
                ProjectMember.project_id == project.id,
                User.is_active.is_(True),
            )
            .order_by(User.full_name.asc())
        ).all()
    )
    return [
        ProjectMemberOut(user_id=user.id, email=user.email, full_name=user.full_name, role=pm.role)
        for pm, user in rows
    ]


@router.get("/members", response_model=list[ProjectMemberOut])
def list_workspace_members(
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> list[ProjectMemberOut]:
    """Active workspace members — lets the member portal address letters."""
    rows = (
        db.execute(
            select(Membership, User)
            .join(User, User.id == Membership.user_id)
            .where(
                Membership.organization_id == org.organization.id,
                Membership.status == "active",
                User.is_active.is_(True),
            )
            .order_by(User.full_name.asc())
        ).all()
    )
    return [
        ProjectMemberOut(user_id=user.id, email=user.email, full_name=user.full_name, role=m.role)
        for m, user in rows
    ]


# ---------------------------------------------------------------------------
# Notes (tasks + projects)
# ---------------------------------------------------------------------------


@router.get("/tasks/{task_id}/notes", response_model=list[NoteOut])
def list_task_notes(
    task_id: uuid.UUID,
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> list[NoteOut]:
    task = _require_task(db, org.organization.id, task_id)
    return _list_notes(db, task_id=task.id, project_id=None)


@router.post("/tasks/{task_id}/notes", response_model=NoteOut, status_code=status.HTTP_201_CREATED)
@limiter.limit("60/minute")
def create_task_note(
    task_id: uuid.UUID,
    payload: NoteCreateIn,
    request: Request,
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> NoteOut:
    task = _require_task(db, org.organization.id, task_id)
    return _create_note(
        db,
        organization_id=task.organization_id,
        user_id=org.user.id,
        body=payload.body,
        task_id=task.id,
    )


@router.get("/projects/{project_id}/notes", response_model=list[NoteOut])
def list_project_notes(
    project_id: uuid.UUID,
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> list[NoteOut]:
    project = _require_project(db, org.organization.id, project_id)
    return _list_notes(db, task_id=None, project_id=project.id)


@router.post("/projects/{project_id}/notes", response_model=NoteOut, status_code=status.HTTP_201_CREATED)
@limiter.limit("60/minute")
def create_project_note(
    project_id: uuid.UUID,
    payload: NoteCreateIn,
    request: Request,
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> NoteOut:
    project = _require_project(db, org.organization.id, project_id)
    return _create_note(
        db,
        organization_id=project.organization_id,
        user_id=org.user.id,
        body=payload.body,
        project_id=project.id,
    )


# ---------------------------------------------------------------------------
# Tasks
# ---------------------------------------------------------------------------


@router.get("/tasks", response_model=list[UserTaskOut])
def list_tasks(
    scope: Literal["mine", "projects", "workspace"] = Query(default="mine"),
    task_status: Literal["todo", "in_progress", "review", "done", "cancelled"]
    | None = Query(default=None, alias="status"),
    q: str | None = Query(default=None, max_length=100),
    limit: int = Query(default=100, ge=1, le=200),
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> list[UserTaskOut]:
    stmt = (
        select(Task, Project.name, User.full_name)
        .select_from(Task)
        .join(
            Project,
            and_(Project.id == Task.project_id, Project.organization_id == Task.organization_id),
            isouter=True,
        )
        .join(User, User.id == Task.assignee_id, isouter=True)
        .where(Task.organization_id == org.organization.id)
    )
    if scope == "mine":
        stmt = stmt.where(Task.assignee_id == org.user.id)
    elif scope == "projects":
        stmt = stmt.where(
            Task.project_id.in_(
                select(ProjectMember.project_id).where(ProjectMember.user_id == org.user.id)
            )
        )
    if task_status is not None:
        stmt = stmt.where(Task.status == task_status)
    if q and q.strip():
        stmt = stmt.where(Task.title.ilike(f"%{q.strip()}%"))
    stmt = stmt.order_by(
        case((Task.status.in_(["done", "cancelled"]), 1), else_=0).asc(),
        Task.due_date.asc(),
        Task.created_at.desc(),
    ).limit(limit)
    rows = db.execute(stmt).all()
    return [
        _user_task_out(db, task, project_name=pname, assignee_name=aname)
        for task, pname, aname in rows
    ]


@router.get("/tasks/{task_id}", response_model=TaskDetailOut)
def get_task(
    task_id: uuid.UUID,
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> TaskDetailOut:
    task = _require_task(db, org.organization.id, task_id)
    note_count = int(
        db.execute(
            select(func.count()).select_from(Note).where(Note.task_id == task.id)
        ).scalar_one()
    )
    base = _user_task_out(db, task)
    return TaskDetailOut(**base.model_dump(), note_count=note_count)


@router.get(
    "/tasks/{task_id}/status-log",
    response_model=list[TaskStatusLogOut],
    summary="Task status history (any workspace member; T-368)",
)
def get_task_status_log(
    task_id: uuid.UUID,
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> list[TaskStatusLogOut]:
    task = _require_task(db, org.organization.id, task_id)
    return task_logs_out(db, task.id)


@router.post("/tasks", response_model=UserTaskOut, status_code=status.HTTP_201_CREATED)
@limiter.limit("120/minute")
def create_task(
    payload: TaskCreateIn,
    request: Request,
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> UserTaskOut:
    org_id = org.organization.id
    actor = org.user
    if payload.project_id is not None:
        _require_project(db, org_id, payload.project_id)
    assignee_id = payload.assignee_id if payload.assignee_id is not None else actor.id
    if assignee_id != actor.id:
        assignee = db.get(User, assignee_id)
        if assignee is None or not assignee.is_active:
            raise NotFoundError("USER_NOT_FOUND", "That user account was not found.")
        membership = db.execute(
            select(Membership).where(
                Membership.organization_id == org_id,
                Membership.user_id == assignee_id,
                Membership.status == "active",
            )
        ).scalars().first()
        if membership is None:
            raise ValidationAppError("Assignee must be an active member of this workspace.")
    task = Task(
        organization_id=org_id,
        project_id=payload.project_id,
        assignee_id=assignee_id,
        title=payload.title.strip(),
        description=payload.description.strip() if payload.description else None,
        status=payload.status,
        priority=payload.priority,
        due_date=payload.due_date,
        created_by=actor.id,
        completed_at=utcnow() if payload.status == "done" else None,
    )
    db.add(task)
    db.flush()
    log_task_status(db, task, None, task.status, actor.id, note="Task created")
    write_audit(
        db,
        action="TASK_CREATED",
        actor_user_id=actor.id,
        organization_id=org_id,
        target_type="task",
        target_id=task.id,
        metadata={"title": task.title, "status": task.status},
    )
    db.commit()
    db.refresh(task)
    return _user_task_out(db, task)


@router.patch("/tasks/{task_id}", response_model=UserTaskOut)
@limiter.limit("120/minute")
def update_task(
    task_id: uuid.UUID,
    payload: TaskUpdateIn,
    request: Request,
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> UserTaskOut:
    task = _require_task(db, org.organization.id, task_id)
    actor = org.user
    membership = org.membership
    is_workspace_admin = actor.platform_role == "superadmin" or (
        membership is not None and membership.role in ("owner", "admin")
    )
    if task.assignee_id != actor.id and not is_workspace_admin:
        raise ForbiddenError("INSUFFICIENT_ROLE", "You can only update tasks assigned to you.")
    data = payload.model_dump(exclude_unset=True)
    old_status = task.status
    if data.get("status") is not None:
        task.status = data["status"]
    if data.get("priority") is not None:
        task.priority = data["priority"]
    if "description" in data:
        description = data["description"]
        task.description = (
            description.strip() if isinstance(description, str) and description.strip() else None
        )
    if task.status == "done" and task.completed_at is None:
        task.completed_at = utcnow()
    if task.status != "done":
        task.completed_at = None
    if task.status != old_status:
        log_task_status(db, task, old_status, task.status, actor.id)
    write_audit(
        db,
        action="TASK_UPDATED",
        actor_user_id=actor.id,
        organization_id=task.organization_id,
        target_type="task",
        target_id=task.id,
        metadata={"fields": sorted(data.keys()), "status": task.status},
    )
    notify_task_status_change(
        db, task=task, actor=actor, old_status=old_status, new_status=task.status
    )
    db.commit()
    db.refresh(task)
    return _user_task_out(db, task)


# ---------------------------------------------------------------------------
# Letters / notices (personal inbox)
# ---------------------------------------------------------------------------


@router.get("/notices", response_model=list[UserNoticeOut])
def list_my_notices(
    box: Literal["inbox", "sent"] = Query(default="inbox"),
    unread: bool = Query(default=False),
    limit: int = Query(default=50, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[UserNoticeOut]:
    if box == "sent":
        rows = (
            db.execute(
                select(Notice)
                .where(Notice.created_by == user.id)
                .order_by(Notice.created_at.desc())
                .limit(limit)
            )
            .scalars()
            .all()
        )
        return [_notice_out(db, n, include_read_count=True) for n in rows]
    stmt = (
        select(Notice, NoticeRecipient.read_at)
        .join(NoticeRecipient, NoticeRecipient.notice_id == Notice.id)
        .where(NoticeRecipient.user_id == user.id)
    )
    if unread:
        stmt = stmt.where(NoticeRecipient.read_at.is_(None))
    rows = db.execute(stmt.order_by(Notice.created_at.desc()).limit(limit)).all()
    return [_notice_out(db, notice, read_at=read_at) for notice, read_at in rows]


@router.get("/notices/unread-count", response_model=UnreadCountOut)
def unread_notice_count(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UnreadCountOut:
    return UnreadCountOut(count=_unread_count(db, user.id))


@router.post("/notices/{notice_id}/read", response_model=UserNoticeOut)
def mark_notice_read(
    notice_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserNoticeOut:
    row = db.execute(
        select(Notice, NoticeRecipient)
        .join(NoticeRecipient, NoticeRecipient.notice_id == Notice.id)
        .where(Notice.id == notice_id, NoticeRecipient.user_id == user.id)
    ).first()
    if row is None:
        raise NotFoundError("NOTICE_NOT_FOUND", "That notice was not found.")
    notice, recipient = row
    if recipient.read_at is None:
        recipient.read_at = utcnow()
        db.commit()
        db.refresh(recipient)
    return _notice_out(db, notice, read_at=recipient.read_at)


@router.post("/notices/read-all", response_model=UnreadCountOut)
@limiter.limit("30/minute")
def mark_all_notices_read(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UnreadCountOut:
    db.execute(
        update(NoticeRecipient)
        .where(
            NoticeRecipient.user_id == user.id,
            NoticeRecipient.read_at.is_(None),
        )
        .values(read_at=utcnow())
    )
    db.commit()
    return UnreadCountOut(count=0)


@router.post("/notices/{notice_id}/reply", response_model=UserNoticeOut, status_code=status.HTTP_201_CREATED)
@limiter.limit("30/minute")
def reply_to_notice(
    notice_id: uuid.UUID,
    payload: NoticeReplyIn,
    request: Request,
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> UserNoticeOut:
    """Reply to a received notice/letter: a new notice to the original sender (T-352)."""
    original = db.get(Notice, notice_id)
    if original is None or original.organization_id != org.organization.id:
        raise NotFoundError("Notice not found.")
    recipient_row = db.execute(
        select(NoticeRecipient).where(
            NoticeRecipient.notice_id == original.id,
            NoticeRecipient.user_id == org.user.id,
        )
    ).scalars().first()
    if recipient_row is None:
        raise ForbiddenError("Only recipients can reply to this notice.")
    if original.created_by is None or original.created_by == org.user.id:
        raise ValidationAppError("You cannot reply to this notice.")
    sender = db.get(User, original.created_by)
    if sender is None or not sender.is_active:
        raise ValidationAppError("The original sender is no longer available.")

    # Replying implies the original was read.
    if recipient_row.read_at is None:
        recipient_row.read_at = utcnow()

    title = original.title
    if not title.lower().startswith("re:"):
        title = f"Re: {title}"
    notice = Notice(
        organization_id=org.organization.id,
        project_id=original.project_id,
        created_by=org.user.id,
        in_reply_to_id=original.id,
        kind=original.kind,
        title=title[:255],
        body=payload.body.strip(),
        audience_type="selected_users",
    )
    db.add(notice)
    db.flush()
    db.add(NoticeRecipient(notice_id=notice.id, user_id=sender.id))
    write_audit(
        db,
        action="NOTICE_REPLIED",
        actor_user_id=org.user.id,
        organization_id=org.organization.id,
        target_type="notice",
        target_id=notice.id,
        metadata={"in_reply_to_id": str(original.id), "to_user_id": str(sender.id)},
    )
    db.commit()
    db.refresh(notice)
    return _notice_out(db, notice)


@router.post("/notices", response_model=UserNoticeOut, status_code=status.HTTP_201_CREATED)
@limiter.limit("30/minute")
def send_notice(
    payload: NoticeSendIn,
    request: Request,
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> UserNoticeOut:
    org_id = org.organization.id
    actor = org.user
    project = None
    if payload.audience_type == "project":
        project = _require_project(db, org_id, payload.project_id)
        recipient_ids = list(
            db.execute(
                select(ProjectMember.user_id).where(ProjectMember.project_id == project.id)
            ).scalars()
        )
        if not recipient_ids:
            recipient_ids = list(
                db.execute(
                    select(Membership.user_id).where(
                        Membership.organization_id == org_id,
                        Membership.status == "active",
                    )
                ).scalars()
            )
    elif payload.audience_type == "workspace":
        recipient_ids = list(
            db.execute(
                select(Membership.user_id).where(
                    Membership.organization_id == org_id,
                    Membership.status == "active",
                )
            ).scalars()
        )
    else:
        recipient_ids = []
        for uid in payload.user_ids:
            membership = db.execute(
                select(Membership).where(
                    Membership.organization_id == org_id,
                    Membership.user_id == uid,
                    Membership.status == "active",
                )
            ).scalars().first()
            if membership is None:
                continue
            target = db.get(User, uid)
            if target is None or not target.is_active:
                continue
            recipient_ids.append(uid)
    unique_ids = list(dict.fromkeys(recipient_ids))
    if not unique_ids:
        raise ValidationAppError("No recipients matched this selection.")

    notice = Notice(
        organization_id=org_id,
        project_id=project.id if project else None,
        created_by=actor.id,
        kind=payload.kind,
        title=payload.title.strip(),
        body=payload.body.strip(),
        audience_type=payload.audience_type,
    )
    db.add(notice)
    db.flush()
    for uid in unique_ids:
        db.add(NoticeRecipient(notice_id=notice.id, user_id=uid))
    write_audit(
        db,
        action="NOTICE_SENT",
        actor_user_id=actor.id,
        organization_id=org_id,
        target_type="notice",
        target_id=notice.id,
        metadata={
            "kind": payload.kind,
            "audience_type": payload.audience_type,
            "recipient_count": len(unique_ids),
        },
    )
    db.commit()
    db.refresh(notice)
    return _notice_out(db, notice, include_read_count=True)


# ---------------------------------------------------------------------------
# Personal dashboard
# ---------------------------------------------------------------------------


@router.get("/dashboard/me", response_model=MyDashboardSummaryOut)
def my_dashboard(
    org: OrgContext = Depends(get_active_org),
    db: Session = Depends(get_db),
) -> MyDashboardSummaryOut:
    org_id = org.organization.id
    me = org.user.id
    today = date.today()

    open_tasks = (
        db.execute(
            select(Task).where(
                Task.organization_id == org_id,
                Task.assignee_id == me,
                Task.status.notin_(["done", "cancelled"]),
            )
        )
        .scalars()
        .all()
    )
    overdue = sorted(
        [t for t in open_tasks if t.due_date is not None and t.due_date < today],
        key=lambda t: t.due_date,
    )
    due_soon = sorted(
        [
            t
            for t in open_tasks
            if t.due_date is not None and today <= t.due_date <= today + timedelta(days=7)
        ],
        key=lambda t: t.due_date,
    )

    my_tasks_total = int(
        db.execute(
            select(func.count())
            .select_from(Task)
            .where(Task.organization_id == org_id, Task.assignee_id == me)
        ).scalar_one()
    )
    my_tasks_done = int(
        db.execute(
            select(func.count())
            .select_from(Task)
            .where(Task.organization_id == org_id, Task.assignee_id == me, Task.status == "done")
        ).scalar_one()
    )

    status_rows = db.execute(
        select(Task.status, func.count())
        .where(Task.organization_id == org_id, Task.assignee_id == me)
        .group_by(Task.status)
    ).all()
    status_counts = {str(s): int(c) for s, c in status_rows}
    distribution = [
        DistributionItemOut(label=TASK_STATUS_LABELS[s], value=status_counts.get(s, 0))
        for s in TASK_STATUS_ORDER
    ]

    notice_rows = db.execute(
        select(Notice, NoticeRecipient.read_at)
        .join(NoticeRecipient, NoticeRecipient.notice_id == Notice.id)
        .where(NoticeRecipient.user_id == me)
        .order_by(Notice.created_at.desc())
        .limit(5)
    ).all()
    recent_notices = [_notice_out(db, n, read_at=ra) for n, ra in notice_rows]

    note_rows = db.execute(
        select(Note, User.full_name, User.email, Task.title, Project.name)
        .select_from(Note)
        .join(User, User.id == Note.user_id, isouter=True)
        .join(Task, Task.id == Note.task_id, isouter=True)
        .join(Project, Project.id == Note.project_id, isouter=True)
        .where(Note.organization_id == org_id)
        .order_by(Note.created_at.desc())
        .limit(5)
    ).all()
    recent_notes = [
        NoteOut(
            id=note.id,
            task_id=note.task_id,
            project_id=note.project_id,
            body=note.body,
            author_id=note.user_id,
            author_name=full_name,
            author_email=email,
            created_at=note.created_at,
        )
        for note, full_name, email, _task_title, _project_name in note_rows
    ]

    my_projects_count = int(
        db.execute(
            select(func.count(func.distinct(ProjectMember.project_id))).where(
                ProjectMember.organization_id == org_id,
                ProjectMember.user_id == me,
            )
        ).scalar_one()
    )
    workspace_projects_total = int(
        db.execute(
            select(func.count())
            .select_from(Project)
            .where(Project.organization_id == org_id, Project.archived_at.is_(None))
        ).scalar_one()
    )

    return MyDashboardSummaryOut(
        organization_id=org_id,
        organization_name=org.organization.name,
        generated_at=utcnow(),
        my_tasks_total=my_tasks_total,
        my_tasks_open=len(open_tasks),
        my_tasks_done=my_tasks_done,
        my_tasks_overdue=len(overdue),
        my_tasks_due_soon=len(due_soon),
        my_task_status_distribution=distribution,
        unread_notices=_unread_count(db, me),
        recent_notices=recent_notices,
        due_soon_tasks=[_user_task_out(db, t) for t in due_soon[:5]],
        overdue_tasks=[_user_task_out(db, t) for t in overdue[:5]],
        recent_notes=recent_notes,
        my_projects_count=my_projects_count,
        workspace_projects_total=workspace_projects_total,
    )
