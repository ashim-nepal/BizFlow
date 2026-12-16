"""Member workflow schemas (T-345 – T-347): tasks, projects, notes, letters."""

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.dashboard import DistributionItemOut


class _Base(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class _In(BaseModel):
    # Input models reject unknown keys — mass-assignment guard (T-260).
    model_config = ConfigDict(extra="forbid")


# ---------------------------------------------------------------------------
# Tasks
# ---------------------------------------------------------------------------


class UserTaskOut(_Base):
    id: uuid.UUID
    organization_id: uuid.UUID
    project_id: uuid.UUID | None = None
    project_name: str | None = None
    assignee_id: uuid.UUID | None = None
    assignee_name: str | None = None
    title: str
    description: str | None = None
    status: str
    priority: str
    due_date: date | None = None
    completed_at: datetime | None = None
    created_at: datetime
    updated_at: datetime | None = None


class TaskDetailOut(UserTaskOut):
    note_count: int = 0


class TaskStatusLogOut(_Base):
    """One append-only task status transition (T-368)."""

    id: uuid.UUID
    from_status: str | None = None
    to_status: str
    actor_user_id: uuid.UUID | None = None
    actor_email: str | None = None
    actor_name: str | None = None
    note: str | None = None
    created_at: datetime


class TaskCreateIn(_In):
    project_id: uuid.UUID | None = None
    assignee_id: uuid.UUID | None = None
    title: str = Field(min_length=2, max_length=255)
    description: str | None = Field(default=None, max_length=4000)
    status: Literal["todo", "in_progress", "review", "done", "cancelled"] = "todo"
    priority: Literal["low", "medium", "high", "urgent"] = "medium"
    due_date: date | None = None


class TaskUpdateIn(_In):
    status: Literal["todo", "in_progress", "review", "done", "cancelled"] | None = None
    priority: Literal["low", "medium", "high", "urgent"] | None = None
    description: str | None = Field(default=None, max_length=4000)

    @model_validator(mode="after")
    def _require_change(self):
        if not self.model_fields_set:
            raise ValueError("Provide at least one field to update.")
        return self


# ---------------------------------------------------------------------------
# Projects
# ---------------------------------------------------------------------------


class ProjectOut(_Base):
    id: uuid.UUID
    organization_id: uuid.UUID
    name: str
    description: str | None = None
    status: str
    customer_id: uuid.UUID | None = None
    customer_name: str | None = None
    start_date: date | None = None
    due_date: date | None = None
    archived_at: datetime | None = None
    created_at: datetime
    task_count: int = 0
    tasks_done: int = 0
    member_count: int = 0
    my_role: str | None = None


class ProjectCreateIn(_In):
    name: str = Field(min_length=2, max_length=255)
    description: str | None = Field(default=None, max_length=4000)
    status: Literal["planned", "in_progress", "on_hold", "completed", "cancelled"] = "planned"
    customer_id: uuid.UUID | None = None
    start_date: date | None = None
    due_date: date | None = None


class ProjectUpdateIn(_In):
    name: str | None = Field(default=None, min_length=2, max_length=255)
    description: str | None = Field(default=None, max_length=4000)
    status: Literal["planned", "in_progress", "on_hold", "completed", "cancelled"] | None = None
    # Explicit null clears the customer link (same-org validated server-side).
    customer_id: uuid.UUID | None = None
    start_date: date | None = None
    due_date: date | None = None

    @model_validator(mode="after")
    def _require_change(self):
        if not self.model_fields_set:
            raise ValueError("Provide at least one field to update.")
        return self


class ProjectMemberOut(_Base):
    user_id: uuid.UUID
    email: str
    full_name: str
    role: str


class ProjectStatusLogOut(_Base):
    """One append-only project status transition (T-368)."""

    id: uuid.UUID
    from_status: str | None = None
    to_status: str
    actor_user_id: uuid.UUID | None = None
    actor_email: str | None = None
    actor_name: str | None = None
    note: str | None = None
    created_at: datetime


# ---------------------------------------------------------------------------
# Notes
# ---------------------------------------------------------------------------


class NoteOut(_Base):
    id: uuid.UUID
    task_id: uuid.UUID | None = None
    project_id: uuid.UUID | None = None
    body: str
    author_id: uuid.UUID | None = None
    author_name: str | None = None
    author_email: str | None = None
    created_at: datetime


class NoteCreateIn(_In):
    body: str = Field(min_length=1, max_length=4000)

    @model_validator(mode="after")
    def _require_text(self):
        if not self.body.strip():
            raise ValueError("Note cannot be empty.")
        return self


# ---------------------------------------------------------------------------
# Letters / notices (inbox)
# ---------------------------------------------------------------------------


class UserNoticeOut(_Base):
    id: uuid.UUID
    kind: str
    title: str
    body: str
    audience_type: str
    organization_id: uuid.UUID | None = None
    organization_name: str | None = None
    project_id: uuid.UUID | None = None
    project_name: str | None = None
    from_user_id: uuid.UUID | None = None
    from_name: str | None = None
    from_email: str | None = None
    recipient_count: int = 0
    read_count: int | None = None
    created_at: datetime
    read_at: datetime | None = None
    in_reply_to_id: uuid.UUID | None = None


class NoticeReplyIn(_In):
    body: str = Field(min_length=1, max_length=8000)

    @model_validator(mode="after")
    def _require_text(self):
        if not self.body.strip():
            raise ValueError("Reply cannot be empty.")
        return self


class NoticeSendIn(_In):
    kind: Literal["notice", "letter"] = "letter"
    title: str = Field(min_length=2, max_length=255)
    body: str = Field(min_length=2, max_length=8000)
    audience_type: Literal["workspace", "project", "selected_users"] = "selected_users"
    project_id: uuid.UUID | None = None
    user_ids: list[uuid.UUID] = Field(default_factory=list)

    @model_validator(mode="after")
    def _validate_target(self):
        if self.audience_type == "project" and self.project_id is None:
            raise ValueError("Select a project.")
        if self.audience_type == "selected_users" and not self.user_ids:
            raise ValueError("Select at least one recipient.")
        return self


class UnreadCountOut(_Base):
    count: int


# ---------------------------------------------------------------------------
# Personal dashboard
# ---------------------------------------------------------------------------


class MyDashboardSummaryOut(_Base):
    organization_id: uuid.UUID
    organization_name: str
    generated_at: datetime

    my_tasks_total: int
    my_tasks_open: int
    my_tasks_done: int
    my_tasks_overdue: int
    my_tasks_due_soon: int
    my_task_status_distribution: list[DistributionItemOut]

    unread_notices: int
    recent_notices: list[UserNoticeOut]
    due_soon_tasks: list[UserTaskOut]
    overdue_tasks: list[UserTaskOut]
    recent_notes: list[NoteOut]

    my_projects_count: int
    workspace_projects_total: int
