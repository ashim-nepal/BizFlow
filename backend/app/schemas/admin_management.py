"""Admin management schemas (projects, tasks, notices)."""

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class _Base(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class _In(BaseModel):
    # Input models reject unknown keys (mass-assignment guard, T-260).
    model_config = ConfigDict(extra="forbid")


class AdminCustomerOut(_Base):
    id: uuid.UUID
    organization_id: uuid.UUID
    name: str
    email: str | None = None
    company: str | None = None
    created_at: datetime


class AdminCustomerCreateIn(_In):
    organization_id: uuid.UUID
    name: str = Field(min_length=2, max_length=255)
    email: str | None = Field(default=None, max_length=255)
    phone: str | None = Field(default=None, max_length=50)
    company: str | None = Field(default=None, max_length=255)
    notes: str | None = Field(default=None, max_length=2000)


class AdminProjectOut(_Base):
    id: uuid.UUID
    organization_id: uuid.UUID
    organization_name: str | None = None
    customer_id: uuid.UUID | None = None
    customer_name: str | None = None
    name: str
    description: str | None = None
    status: str
    start_date: date | None = None
    due_date: date | None = None
    created_at: datetime
    archived_at: datetime | None = None
    is_active: bool = True
    task_count: int = 0
    member_count: int = 0


class AdminProjectCreateIn(_In):
    organization_id: uuid.UUID
    name: str = Field(min_length=2, max_length=255)
    description: str | None = Field(default=None, max_length=4000)
    customer_id: uuid.UUID | None = None
    status: Literal["planned", "in_progress", "on_hold", "completed", "cancelled"] = "planned"
    start_date: date | None = None
    due_date: date | None = None


class AdminProjectUpdateIn(_In):
    name: str | None = Field(default=None, min_length=2, max_length=255)
    description: str | None = Field(default=None, max_length=4000)
    customer_id: uuid.UUID | None = None
    status: Literal["planned", "in_progress", "on_hold", "completed", "cancelled"] | None = None
    start_date: date | None = None
    due_date: date | None = None
    is_active: bool | None = None

    @model_validator(mode="after")
    def _require_change(self):
        # Explicit nulls count as changes too (e.g. clearing a deadline).
        if not self.model_fields_set:
            raise ValueError("Provide at least one field to update.")
        return self


class AdminProjectAssignIn(_In):
    user_id: uuid.UUID
    role: str = Field(default="member", max_length=32)


class AdminProjectMemberOut(_Base):
    user_id: uuid.UUID
    email: str
    full_name: str
    role: str


class AdminTaskOut(_Base):
    id: uuid.UUID
    organization_id: uuid.UUID
    organization_name: str | None = None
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


class AdminTaskCreateIn(_In):
    organization_id: uuid.UUID
    project_id: uuid.UUID | None = None
    assignee_id: uuid.UUID | None = None
    title: str = Field(min_length=2, max_length=255)
    description: str | None = Field(default=None, max_length=4000)
    status: Literal["todo", "in_progress", "review", "done", "cancelled"] = "todo"
    priority: Literal["low", "medium", "high", "urgent"] = "medium"
    due_date: date | None = None


class AdminTaskUpdateIn(_In):
    project_id: uuid.UUID | None = None
    assignee_id: uuid.UUID | None = None
    clear_assignee: bool = False
    title: str | None = Field(default=None, min_length=2, max_length=255)
    description: str | None = Field(default=None, max_length=4000)
    status: Literal["todo", "in_progress", "review", "done", "cancelled"] | None = None
    priority: Literal["low", "medium", "high", "urgent"] | None = None
    due_date: date | None = None

    @model_validator(mode="after")
    def _require_change(self):
        # Explicit nulls count as changes too (e.g. clearing a deadline).
        if not self.clear_assignee and not self.model_fields_set:
            raise ValueError("Provide at least one field to update.")
        return self


class AdminNoticeOut(_Base):
    id: uuid.UUID
    organization_id: uuid.UUID | None = None
    organization_name: str | None = None
    project_id: uuid.UUID | None = None
    project_name: str | None = None
    kind: str
    title: str
    body: str
    audience_type: str
    recipient_count: int = 0
    read_count: int | None = None
    created_by_email: str | None = None
    from_name: str | None = None
    read_at: datetime | None = None
    created_at: datetime


class AdminNoticeCreateIn(_In):
    kind: Literal["notice", "letter"] = "notice"
    title: str = Field(min_length=2, max_length=255)
    body: str = Field(min_length=2, max_length=8000)
    audience_type: Literal["all_users", "all_admins", "workspace", "project", "selected_users"]
    organization_id: uuid.UUID | None = None
    project_id: uuid.UUID | None = None
    user_ids: list[uuid.UUID] = Field(default_factory=list)

    @model_validator(mode="after")
    def _validate_target(self):
        if self.audience_type in ("workspace", "project") and self.organization_id is None and self.project_id is None:
            raise ValueError("Select a workspace for this audience.")
        if self.audience_type == "project" and self.project_id is None:
            raise ValueError("Select a project for this audience.")
        if self.audience_type == "selected_users" and not self.user_ids:
            raise ValueError("Select at least one user.")
        return self
