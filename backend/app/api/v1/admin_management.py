"""Admin management API (projects/tasks/customers/notices).

Extends the admin portal so platform admins/superadmins can manage
workspace operations (projects, assignments, tasks) and broadcast
letters/notices to users/workspaces/projects.
"""

import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy import and_, delete, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import actor_org_ids, get_current_user, require_platform_admin, require_superadmin
from app.core.database import get_db
from app.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationAppError
from app.core.rate_limit import limiter
from app.models import (
    AuditLog,
    Customer,
    Membership,
    Notice,
    NoticeRecipient,
    Organization,
    Project,
    ProjectMember,
    Task,
    User,
)
from app.models.base import utcnow
from app.schemas.admin_management import (
    AdminCustomerCreateIn,
    AdminCustomerOut,
    AdminNoticeCreateIn,
    AdminNoticeOut,
    AdminProjectAssignIn,
    AdminProjectCreateIn,
    AdminProjectMemberOut,
    AdminProjectOut,
    AdminProjectUpdateIn,
    AdminTaskCreateIn,
    AdminTaskOut,
    AdminTaskUpdateIn,
)
from app.schemas.admin import AdminOrgMemberOut
from app.schemas.workflow import ProjectStatusLogOut, TaskStatusLogOut
from app.services.audit import write_audit
from app.services.notifications import notify_task_status_change
from app.services.status_log import (
    ARCHIVED,
    log_project_status,
    log_task_status,
    project_logs_out,
    task_logs_out,
)

router = APIRouter(prefix="/admin", tags=["admin-management"], dependencies=[Depends(require_platform_admin)])


def _scoped_org_ids(db: Session, actor: User) -> list[uuid.UUID] | None:
    ids = actor_org_ids(db, actor)
    return None if ids is None else list(ids)


def _scoped_org_ids_for(
    db: Session, actor: User, admin_user_id: uuid.UUID | None
) -> list[uuid.UUID] | None:
    """Actor scope, optionally narrowed to one admin user's workspaces (T-365)."""
    scoped = _scoped_org_ids(db, actor)
    if admin_user_id is None:
        return scoped
    target = db.get(User, admin_user_id)
    if target is None:
        raise NotFoundError("ADMIN_USER_NOT_FOUND", "That admin user was not found.")
    target_ids = actor_org_ids(db, target)
    if target_ids is None:  # target is a superadmin → every workspace
        return scoped
    if scoped is None:
        return list(target_ids)
    return [o for o in target_ids if o in scoped]


def _require_org_scope(db: Session, actor: User, organization_id: uuid.UUID) -> Organization:
    org = db.get(Organization, organization_id)
    if org is None or org.archived_at is not None:
        raise NotFoundError("ORG_NOT_FOUND", "That workspace was not found.")
    ids = actor_org_ids(db, actor)
    if ids is not None and organization_id not in ids:
        raise ForbiddenError("INSUFFICIENT_ROLE", "You can only manage your own workspaces.")
    return org


def _require_active_workspace_member(db: Session, organization_id: uuid.UUID, user_id: uuid.UUID) -> Membership:
    user = db.get(User, user_id)
    if user is None or not user.is_active:
        raise NotFoundError("USER_NOT_FOUND", "That user account was not found.")
    membership = db.execute(
        select(Membership).where(
            Membership.organization_id == organization_id,
            Membership.user_id == user_id,
            Membership.status == "active",
        )
    ).scalars().first()
    if membership is None:
        raise ValidationAppError("User must be an active member of this workspace before assignment.")
    return membership


def _project_out(db: Session, project: Project) -> AdminProjectOut:
    org = db.get(Organization, project.organization_id)
    customer = db.get(Customer, project.customer_id) if project.customer_id else None
    task_count = int(db.execute(select(func.count()).select_from(Task).where(Task.project_id == project.id)).scalar_one())
    member_count = int(db.execute(select(func.count()).select_from(ProjectMember).where(ProjectMember.project_id == project.id)).scalar_one())
    return AdminProjectOut(
        id=project.id,
        organization_id=project.organization_id,
        organization_name=org.name if org else None,
        customer_id=project.customer_id,
        customer_name=customer.name if customer else None,
        name=project.name,
        description=project.description,
        status=project.status,
        start_date=project.start_date,
        due_date=project.due_date,
        created_at=project.created_at,
        archived_at=project.archived_at,
        is_active=project.archived_at is None,
        task_count=task_count,
        member_count=member_count,
    )


def _task_out(db: Session, task: Task) -> AdminTaskOut:
    org = db.get(Organization, task.organization_id)
    project = db.get(Project, task.project_id) if task.project_id else None
    assignee = db.get(User, task.assignee_id) if task.assignee_id else None
    return AdminTaskOut(
        id=task.id,
        organization_id=task.organization_id,
        organization_name=org.name if org else None,
        project_id=task.project_id,
        project_name=project.name if project else None,
        assignee_id=task.assignee_id,
        assignee_name=assignee.full_name if assignee else None,
        title=task.title,
        description=task.description,
        status=task.status,
        priority=task.priority,
        due_date=task.due_date,
        completed_at=task.completed_at,
        created_at=task.created_at,
        updated_at=task.updated_at,
    )


# --------------------------------------------------------------------------
# Customers (lightweight, needed for project creation)
# --------------------------------------------------------------------------


@router.get("/customers", response_model=list[AdminCustomerOut])
def list_customers(
    organization_id: uuid.UUID | None = Query(default=None),
    q: str | None = Query(default=None, max_length=100),
    db: Session = Depends(get_db),
    actor: User = Depends(require_platform_admin),
):
    scoped = _scoped_org_ids(db, actor)
    conditions = [Customer.archived_at.is_(None)]
    if organization_id is not None:
        _require_org_scope(db, actor, organization_id)
        conditions.append(Customer.organization_id == organization_id)
    elif scoped is not None:
        if not scoped:
            return []
        conditions.append(Customer.organization_id.in_(scoped))
    if q and q.strip():
        needle = f"%{q.strip()}%"
        conditions.append(or_(Customer.name.ilike(needle), Customer.company.ilike(needle), Customer.email.ilike(needle)))
    rows = db.execute(select(Customer).where(*conditions).order_by(Customer.created_at.desc()).limit(200)).scalars().all()
    return [AdminCustomerOut.model_validate(r) for r in rows]


@router.post("/customers", response_model=AdminCustomerOut, status_code=status.HTTP_201_CREATED)
@limiter.limit("60/minute")
def create_customer(
    payload: AdminCustomerCreateIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_platform_admin),
):
    _require_org_scope(db, actor, payload.organization_id)
    row = Customer(
        organization_id=payload.organization_id,
        name=payload.name.strip(),
        email=payload.email.lower().strip() if payload.email else None,
        phone=payload.phone.strip() if payload.phone else None,
        company=payload.company.strip() if payload.company else None,
        notes=payload.notes.strip() if payload.notes else None,
        created_by=actor.id,
    )
    db.add(row)
    db.flush()
    write_audit(db, action="ADMIN_CUSTOMER_CREATED", actor_user_id=actor.id, organization_id=row.organization_id, target_type="customer", target_id=row.id, metadata={"name": row.name})
    db.commit()
    db.refresh(row)
    return AdminCustomerOut.model_validate(row)


# --------------------------------------------------------------------------
# Projects
# --------------------------------------------------------------------------


@router.get("/projects", response_model=list[AdminProjectOut])
def list_projects(
    organization_id: uuid.UUID | None = Query(default=None),
    admin_user_id: uuid.UUID | None = Query(default=None),
    q: str | None = Query(default=None, max_length=100),
    db: Session = Depends(get_db),
    actor: User = Depends(require_platform_admin),
):
    scoped = _scoped_org_ids_for(db, actor, admin_user_id)
    conditions = []
    if organization_id is not None:
        _require_org_scope(db, actor, organization_id)
        if scoped is not None and organization_id not in scoped:
            return []
        conditions.append(Project.organization_id == organization_id)
    elif scoped is not None:
        if not scoped:
            return []
        conditions.append(Project.organization_id.in_(scoped))
    if q and q.strip():
        conditions.append(Project.name.ilike(f"%{q.strip()}%"))
    rows = db.execute(select(Project).where(*conditions).order_by(Project.archived_at.is_not(None).asc(), Project.created_at.desc()).limit(200)).scalars().all()
    return [_project_out(db, p) for p in rows]


@router.post("/projects", response_model=AdminProjectOut, status_code=status.HTTP_201_CREATED)
@limiter.limit("60/minute")
def create_project(
    payload: AdminProjectCreateIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_platform_admin),
):
    _require_org_scope(db, actor, payload.organization_id)
    if payload.customer_id is not None:
        customer = db.get(Customer, payload.customer_id)
        if customer is None or customer.organization_id != payload.organization_id:
            raise ValidationAppError("Selected customer does not belong to this workspace.")
    name = payload.name.strip()
    existing = db.execute(
        select(Project.id).where(
            Project.organization_id == payload.organization_id,
            func.lower(func.btrim(Project.name)) == name.lower(),
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise ConflictError("PROJECT_NAME_EXISTS", "A project with this name already exists in this workspace.")
    project = Project(
        organization_id=payload.organization_id,
        customer_id=payload.customer_id,
        name=name,
        description=payload.description.strip() if payload.description else None,
        status=payload.status,
        start_date=payload.start_date,
        due_date=payload.due_date,
        created_by=actor.id,
    )
    db.add(project)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise ConflictError("PROJECT_NAME_EXISTS", "A project with this name already exists in this workspace.")
    log_project_status(db, project, None, project.status, actor.id, note="Project created")
    write_audit(db, action="ADMIN_PROJECT_CREATED", actor_user_id=actor.id, organization_id=project.organization_id, target_type="project", target_id=project.id, metadata={"name": project.name})
    db.commit()
    db.refresh(project)
    return _project_out(db, project)


@router.patch("/projects/{project_id}", response_model=AdminProjectOut)
def update_project(
    project_id: uuid.UUID,
    payload: AdminProjectUpdateIn,
    db: Session = Depends(get_db),
    actor: User = Depends(require_platform_admin),
):
    project = db.get(Project, project_id)
    if project is None:
        raise NotFoundError("PROJECT_NOT_FOUND", "That project was not found.")
    _require_org_scope(db, actor, project.organization_id)
    data = payload.model_dump(exclude_unset=True)
    old_status = project.status
    if "customer_id" in data and data["customer_id"] is not None:
        customer = db.get(Customer, data["customer_id"])
        if customer is None or customer.organization_id != project.organization_id:
            raise ValidationAppError("Selected customer does not belong to this workspace.")
    if "name" in data and data["name"] is not None:
        name = str(data["name"]).strip()
        dup = db.execute(
            select(Project.id).where(
                Project.organization_id == project.organization_id,
                func.lower(func.btrim(Project.name)) == name.lower(),
                Project.id != project.id,
            )
        ).scalar_one_or_none()
        if dup is not None:
            raise ConflictError("PROJECT_NAME_EXISTS", "A project with this name already exists in this workspace.")
        data["name"] = name
    is_active = data.pop("is_active", None)
    for key, value in data.items():
        setattr(project, key, value.strip() if isinstance(value, str) else value)
    if is_active is True and project.archived_at is not None:
        project.archived_at = None
        log_project_status(db, project, ARCHIVED, project.status, actor.id, note="Project restored")
    elif is_active is False and project.archived_at is None:
        project.archived_at = utcnow()
        log_project_status(db, project, project.status, ARCHIVED, actor.id, note="Project archived")
    elif is_active is True:
        project.archived_at = None
    elif is_active is False:
        project.archived_at = utcnow()
    if project.status != old_status:
        log_project_status(db, project, old_status, project.status, actor.id)
    write_audit(db, action="ADMIN_PROJECT_UPDATED", actor_user_id=actor.id, organization_id=project.organization_id, target_type="project", target_id=project.id, metadata={"fields": list(data.keys())})
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise ConflictError("PROJECT_NAME_EXISTS", "A project with this name already exists in this workspace.")
    db.refresh(project)
    return _project_out(db, project)



@router.delete("/projects/{project_id}", status_code=status.HTTP_200_OK)
def delete_project(
    project_id: uuid.UUID,
    db: Session = Depends(get_db),
    actor: User = Depends(require_superadmin),
):
    project = db.get(Project, project_id)
    if project is None:
        raise NotFoundError("PROJECT_NOT_FOUND", "That project was not found.")
    org_id = project.organization_id
    # detach references that don't cascade to projects
    db.execute(
        Task.__table__.update().where(Task.project_id == project_id).values(project_id=None)
    )
    db.execute(
        Notice.__table__.update().where(Notice.project_id == project_id).values(project_id=None)
    )
    db.delete(project)
    write_audit(db, action="ADMIN_PROJECT_DELETED", actor_user_id=actor.id, organization_id=org_id, target_type="project", target_id=project_id, metadata={"name": project.name})
    db.commit()
    return {"ok": True}

@router.get("/projects/{project_id}/members", response_model=list[AdminProjectMemberOut])
def list_project_members(
    project_id: uuid.UUID,
    db: Session = Depends(get_db),
    actor: User = Depends(require_platform_admin),
):
    project = db.get(Project, project_id)
    if project is None or project.archived_at is not None:
        raise NotFoundError("PROJECT_NOT_FOUND", "That project was not found.")
    _require_org_scope(db, actor, project.organization_id)
    rows = db.execute(
        select(ProjectMember, User)
        .join(User, User.id == ProjectMember.user_id)
        .where(ProjectMember.project_id == project_id)
        .order_by(ProjectMember.created_at.asc())
    ).all()
    return [AdminProjectMemberOut(user_id=u.id, email=u.email, full_name=u.full_name, role=m.role) for m, u in rows]


@router.get("/projects/{project_id}/status-log", response_model=list[ProjectStatusLogOut])
def get_project_status_log(
    project_id: uuid.UUID,
    db: Session = Depends(get_db),
    actor: User = Depends(require_platform_admin),
):
    """Project status history for the admin portal (T-368)."""
    project = db.get(Project, project_id)
    if project is None:
        raise NotFoundError("PROJECT_NOT_FOUND", "That project was not found.")
    _require_org_scope(db, actor, project.organization_id)
    return project_logs_out(db, project.id)


@router.post("/projects/{project_id}/members", response_model=AdminProjectMemberOut, status_code=status.HTTP_201_CREATED)
def assign_project_member(
    project_id: uuid.UUID,
    payload: AdminProjectAssignIn,
    db: Session = Depends(get_db),
    actor: User = Depends(require_platform_admin),
):
    project = db.get(Project, project_id)
    if project is None or project.archived_at is not None:
        raise NotFoundError("PROJECT_NOT_FOUND", "That project was not found.")
    _require_org_scope(db, actor, project.organization_id)
    user = db.get(User, payload.user_id)
    if user is None:
        raise NotFoundError("USER_NOT_FOUND", "That user account was not found.")
    _require_active_workspace_member(db, project.organization_id, user.id)
    role = payload.role if payload.role in {"lead", "member"} else "member"
    existing = db.execute(select(ProjectMember).where(ProjectMember.project_id == project_id, ProjectMember.user_id == user.id)).scalars().first()
    if existing:
        existing.role = role
    else:
        db.add(ProjectMember(organization_id=project.organization_id, project_id=project_id, user_id=user.id, role=role))
    write_audit(db, action="ADMIN_PROJECT_MEMBER_ASSIGNED", actor_user_id=actor.id, organization_id=project.organization_id, target_type="project", target_id=project.id, metadata={"user_id": str(user.id), "role": role})
    db.commit()
    return AdminProjectMemberOut(user_id=user.id, email=user.email, full_name=user.full_name, role=role)


# --------------------------------------------------------------------------
# Tasks
# --------------------------------------------------------------------------


@router.get("/tasks", response_model=list[AdminTaskOut])
def list_tasks(
    organization_id: uuid.UUID | None = Query(default=None),
    admin_user_id: uuid.UUID | None = Query(default=None),
    project_id: uuid.UUID | None = Query(default=None),
    q: str | None = Query(default=None, max_length=100),
    db: Session = Depends(get_db),
    actor: User = Depends(require_platform_admin),
):
    scoped = _scoped_org_ids_for(db, actor, admin_user_id)
    conditions = []
    if organization_id is not None:
        _require_org_scope(db, actor, organization_id)
        if scoped is not None and organization_id not in scoped:
            return []
        conditions.append(Task.organization_id == organization_id)
    elif scoped is not None:
        if not scoped:
            return []
        conditions.append(Task.organization_id.in_(scoped))
    if project_id is not None:
        conditions.append(Task.project_id == project_id)
    if q and q.strip():
        conditions.append(Task.title.ilike(f"%{q.strip()}%"))
    rows = db.execute(select(Task).where(*conditions).order_by(Task.created_at.desc()).limit(300)).scalars().all()
    return [_task_out(db, t) for t in rows]


@router.post("/tasks", response_model=AdminTaskOut, status_code=status.HTTP_201_CREATED)
@limiter.limit("120/minute")
def create_task(
    payload: AdminTaskCreateIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_platform_admin),
):
    _require_org_scope(db, actor, payload.organization_id)
    if payload.project_id is not None:
        project = db.get(Project, payload.project_id)
        if project is None or project.organization_id != payload.organization_id:
            raise ValidationAppError("Selected project does not belong to this workspace.")
    if payload.assignee_id is not None:
        _require_active_workspace_member(db, payload.organization_id, payload.assignee_id)
    task = Task(
        organization_id=payload.organization_id,
        project_id=payload.project_id,
        assignee_id=payload.assignee_id,
        title=payload.title.strip(),
        description=payload.description.strip() if payload.description else None,
        status=payload.status,
        priority=payload.priority,
        due_date=payload.due_date,
        created_by=actor.id,
    )
    db.add(task)
    db.flush()
    log_task_status(db, task, None, task.status, actor.id, note="Task created")
    write_audit(db, action="ADMIN_TASK_CREATED", actor_user_id=actor.id, organization_id=task.organization_id, target_type="task", target_id=task.id, metadata={"title": task.title, "assignee_id": str(task.assignee_id) if task.assignee_id else None})
    db.commit()
    db.refresh(task)
    return _task_out(db, task)


@router.patch("/tasks/{task_id}", response_model=AdminTaskOut)
def update_task(
    task_id: uuid.UUID,
    payload: AdminTaskUpdateIn,
    db: Session = Depends(get_db),
    actor: User = Depends(require_platform_admin),
):
    task = db.get(Task, task_id)
    if task is None:
        raise NotFoundError("TASK_NOT_FOUND", "That task was not found.")
    _require_org_scope(db, actor, task.organization_id)
    data = payload.model_dump(exclude_unset=True)
    clear_assignee = data.pop("clear_assignee", False)
    old_status = task.status
    if "project_id" in data and data["project_id"] is not None:
        project = db.get(Project, data["project_id"])
        if project is None or project.organization_id != task.organization_id:
            raise ValidationAppError("Selected project does not belong to this workspace.")
    if "assignee_id" in data and data["assignee_id"] is not None:
        _require_active_workspace_member(db, task.organization_id, data["assignee_id"])
    for key, value in data.items():
        setattr(task, key, value.strip() if isinstance(value, str) else value)
    if clear_assignee:
        task.assignee_id = None
    if task.status == "done" and task.completed_at is None:
        task.completed_at = utcnow()
    if task.status != "done":
        task.completed_at = None
    if task.status != old_status:
        log_task_status(db, task, old_status, task.status, actor.id)
    write_audit(db, action="ADMIN_TASK_UPDATED", actor_user_id=actor.id, organization_id=task.organization_id, target_type="task", target_id=task.id, metadata={"fields": list(data.keys()) + (["assignee_id"] if clear_assignee else [])})
    notify_task_status_change(db, task=task, actor=actor, old_status=old_status, new_status=task.status)
    db.commit()
    db.refresh(task)
    return _task_out(db, task)


@router.get("/tasks/{task_id}/status-log", response_model=list[TaskStatusLogOut])
def get_task_status_log(
    task_id: uuid.UUID,
    db: Session = Depends(get_db),
    actor: User = Depends(require_platform_admin),
):
    """Task status history for the admin portal (T-368)."""
    task = db.get(Task, task_id)
    if task is None:
        raise NotFoundError("TASK_NOT_FOUND", "That task was not found.")
    _require_org_scope(db, actor, task.organization_id)
    return task_logs_out(db, task.id)


# --------------------------------------------------------------------------
# Notices / letters
# --------------------------------------------------------------------------


def _resolve_notice_recipients(db: Session, actor: User, payload: AdminNoticeCreateIn) -> tuple[list[uuid.UUID], uuid.UUID | None, uuid.UUID | None]:
    scoped = actor_org_ids(db, actor)
    org_id = payload.organization_id
    project_id = payload.project_id
    project = None
    if project_id is not None:
        project = db.get(Project, project_id)
        if project is None:
            raise NotFoundError("PROJECT_NOT_FOUND", "That project was not found.")
        org_id = project.organization_id
    if org_id is not None:
        _require_org_scope(db, actor, org_id)

    if payload.audience_type == "all_users":
        if actor.platform_role != "superadmin":
            raise ForbiddenError("INSUFFICIENT_ROLE", "Only superadmins can send to all users.")
        ids = db.execute(select(User.id).where(User.is_active.is_(True))).scalars().all()
    elif payload.audience_type == "all_admins":
        if actor.platform_role != "superadmin":
            raise ForbiddenError("INSUFFICIENT_ROLE", "Only superadmins can send to all admins.")
        ids = db.execute(
            select(User.id).where(User.is_active.is_(True), User.platform_role == "admin")
        ).scalars().all()
    elif payload.audience_type == "workspace":
        if org_id is None:
            raise ValidationAppError("Select a workspace.")
        ids = db.execute(select(Membership.user_id).where(Membership.organization_id == org_id, Membership.status == "active")).scalars().all()
    elif payload.audience_type == "project":
        if project is None:
            raise ValidationAppError("Select a project.")
        ids = db.execute(select(ProjectMember.user_id).where(ProjectMember.project_id == project.id)).scalars().all()
        if not ids:
            # fallback to workspace members if no explicit project members
            ids = db.execute(select(Membership.user_id).where(Membership.organization_id == project.organization_id, Membership.status == "active")).scalars().all()
    else:
        ids = []
        for uid in payload.user_ids:
            user = db.get(User, uid)
            if user is None or not user.is_active:
                continue
            if scoped is not None:
                # allow only users sharing scope
                shared = db.execute(select(Membership.id).where(Membership.user_id == uid, Membership.organization_id.in_(list(scoped)), Membership.status == "active").limit(1)).first()
                if shared is None:
                    continue
            ids.append(uid)
    unique = list(dict.fromkeys(ids))
    if not unique:
        raise ValidationAppError("No recipients matched this selection.")
    return unique, org_id, project_id


@router.get("/notices", response_model=list[AdminNoticeOut])
def list_notices(
    organization_id: uuid.UUID | None = Query(default=None),
    box: Literal["all", "sent", "received"] = Query(default="all"),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
    actor: User = Depends(require_platform_admin),
):
    scoped = _scoped_org_ids(db, actor)
    sent_cond = Notice.created_by == actor.id
    received_cond = (
        select(NoticeRecipient.id)
        .where(
            NoticeRecipient.notice_id == Notice.id,
            NoticeRecipient.user_id == actor.id,
        )
        .exists()
    )
    if box == "sent":
        cond = sent_cond
    elif box == "received":
        cond = received_cond
    elif scoped is None:
        cond = None  # superadmin "all": full platform log
    else:
        cond = or_(sent_cond, received_cond, Notice.organization_id.in_(scoped))
    if organization_id is not None:
        _require_org_scope(db, actor, organization_id)
        org_cond = Notice.organization_id == organization_id
        cond = org_cond if cond is None else and_(cond, org_cond)
    stmt = select(Notice)
    if cond is not None:
        stmt = stmt.where(cond)
    rows = db.execute(stmt.order_by(Notice.created_at.desc()).limit(limit)).scalars().all()
    out = []
    for n in rows:
        org = db.get(Organization, n.organization_id) if n.organization_id else None
        project = db.get(Project, n.project_id) if n.project_id else None
        creator = db.get(User, n.created_by) if n.created_by else None
        count = int(db.execute(select(func.count()).select_from(NoticeRecipient).where(NoticeRecipient.notice_id == n.id)).scalar_one())
        read_count = int(db.execute(select(func.count()).select_from(NoticeRecipient).where(NoticeRecipient.notice_id == n.id, NoticeRecipient.read_at.is_not(None))).scalar_one())
        my_recipient = db.execute(
            select(NoticeRecipient).where(
                NoticeRecipient.notice_id == n.id,
                NoticeRecipient.user_id == actor.id,
            )
        ).scalars().first()
        out.append(AdminNoticeOut(id=n.id, organization_id=n.organization_id, organization_name=org.name if org else None, project_id=n.project_id, project_name=project.name if project else None, kind=n.kind, title=n.title, body=n.body, audience_type=n.audience_type, recipient_count=count, read_count=read_count, created_by_email=creator.email if creator else None, from_name=creator.full_name if creator else None, read_at=my_recipient.read_at if my_recipient else None, created_at=n.created_at))
    return out


@router.post("/notices", response_model=AdminNoticeOut, status_code=status.HTTP_201_CREATED)
@limiter.limit("30/minute")
def create_notice(
    payload: AdminNoticeCreateIn,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_platform_admin),
):
    recipient_ids, org_id, project_id = _resolve_notice_recipients(db, actor, payload)
    notice = Notice(
        organization_id=org_id,
        project_id=project_id,
        created_by=actor.id,
        kind=payload.kind,
        title=payload.title.strip(),
        body=payload.body.strip(),
        audience_type=payload.audience_type,
    )
    db.add(notice)
    db.flush()
    for uid in recipient_ids:
        db.add(NoticeRecipient(notice_id=notice.id, user_id=uid))
    write_audit(db, action="ADMIN_NOTICE_SENT", actor_user_id=actor.id, organization_id=org_id, target_type="notice", target_id=notice.id, metadata={"kind": payload.kind, "audience_type": payload.audience_type, "recipient_count": len(recipient_ids)})
    db.commit()
    org = db.get(Organization, org_id) if org_id else None
    project = db.get(Project, project_id) if project_id else None
    return AdminNoticeOut(id=notice.id, organization_id=org_id, organization_name=org.name if org else None, project_id=project_id, project_name=project.name if project else None, kind=notice.kind, title=notice.title, body=notice.body, audience_type=notice.audience_type, recipient_count=len(recipient_ids), created_by_email=actor.email, created_at=notice.created_at)


# --------------------------------------------------------------------------
# Workspace members (admin portal)
# --------------------------------------------------------------------------


@router.get("/organizations/{organization_id}/members", response_model=list[AdminOrgMemberOut])
def list_org_members(
    organization_id: uuid.UUID,
    db: Session = Depends(get_db),
    actor: User = Depends(require_platform_admin),
):
    _require_org_scope(db, actor, organization_id)
    rows = db.execute(
        select(Membership, User)
        .join(User, User.id == Membership.user_id)
        .where(Membership.organization_id == organization_id)
        .order_by(Membership.created_at.asc())
    ).all()
    return [
        AdminOrgMemberOut(
            user_id=u.id,
            email=u.email,
            full_name=u.full_name,
            platform_role=u.platform_role,
            role=m.role,
            status=m.status,
            created_at=m.created_at,
        )
        for m, u in rows
    ]


@router.post("/organizations/{organization_id}/members", response_model=AdminOrgMemberOut, status_code=status.HTTP_201_CREATED)
@limiter.limit("60/minute")
def add_org_member(
    organization_id: uuid.UUID,
    payload: AdminProjectAssignIn,  # reuse: user_id + role
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_platform_admin),
):
    _require_org_scope(db, actor, organization_id)
    user = db.get(User, payload.user_id)
    if user is None:
        raise NotFoundError("USER_NOT_FOUND", "That user account was not found.")
    if not user.is_active:
        raise ValidationAppError("That user account is inactive. Reactivate it before adding it to a workspace.")
    existing = db.execute(
        select(Membership).where(Membership.organization_id == organization_id, Membership.user_id == user.id)
    ).scalars().first()
    # Workspace member assignment from admin portal grants member access only.
    role = "member"
    if existing:
        if existing.status == "active" and existing.role == "member":
            return AdminOrgMemberOut(user_id=user.id, email=user.email, full_name=user.full_name, platform_role=user.platform_role, role=existing.role, status=existing.status, created_at=existing.created_at)
        existing.role = role
        existing.status = "active"
        membership = existing
    else:
        membership = Membership(organization_id=organization_id, user_id=user.id, role=role, status="active")
        db.add(membership)
    write_audit(db, action="ADMIN_ORG_MEMBER_ADDED", actor_user_id=actor.id, organization_id=organization_id, target_type="user", target_id=user.id, metadata={"role": role})
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = db.execute(
            select(Membership).where(Membership.organization_id == organization_id, Membership.user_id == user.id)
        ).scalars().first()
        if existing is None:
            raise
        existing.role = role
        existing.status = "active"
        db.commit()
        membership = existing
    db.refresh(membership)
    return AdminOrgMemberOut(user_id=user.id, email=user.email, full_name=user.full_name, platform_role=user.platform_role, role=membership.role, status=membership.status, created_at=membership.created_at)


@router.delete("/organizations/{organization_id}/members/{user_id}", status_code=status.HTTP_200_OK)
def remove_org_member(
    organization_id: uuid.UUID,
    user_id: uuid.UUID,
    db: Session = Depends(get_db),
    actor: User = Depends(require_platform_admin),
):
    _require_org_scope(db, actor, organization_id)
    membership = db.execute(
        select(Membership).where(Membership.organization_id == organization_id, Membership.user_id == user_id)
    ).scalars().first()
    if membership is None:
        raise NotFoundError("MEMBERSHIP_NOT_FOUND", "That workspace member was not found.")
    # don't remove last owner
    if membership.role == "owner":
        owners = int(db.execute(select(func.count()).select_from(Membership).where(Membership.organization_id == organization_id, Membership.role == "owner", Membership.status == "active")).scalar_one())
        if owners <= 1:
            raise ValidationAppError("Cannot remove the last active owner from a workspace.")
    removed_role = membership.role
    membership.status = "removed"
    cleared_project_roles = int(
        db.execute(
            delete(ProjectMember).where(
                ProjectMember.organization_id == organization_id,
                ProjectMember.user_id == user_id,
            )
        ).rowcount
        or 0
    )
    unassigned_tasks = int(
        db.execute(
            update(Task)
            .where(Task.organization_id == organization_id, Task.assignee_id == user_id)
            .values(assignee_id=None)
        ).rowcount
        or 0
    )
    write_audit(db, action="ADMIN_ORG_MEMBER_REMOVED", actor_user_id=actor.id, organization_id=organization_id, target_type="user", target_id=user_id, metadata={"role": removed_role, "cleared_project_roles": cleared_project_roles, "unassigned_tasks": unassigned_tasks})
    db.commit()
    return {"ok": True, "cleared_project_roles": cleared_project_roles, "unassigned_tasks": unassigned_tasks}
