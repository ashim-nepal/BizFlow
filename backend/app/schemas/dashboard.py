"""Org-scoped dashboard summary schemas (T-253)."""

import uuid
from datetime import date, datetime

from pydantic import BaseModel, ConfigDict


class _Base(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class DistributionItemOut(_Base):
    label: str
    value: int


class ActivityItemOut(_Base):
    id: uuid.UUID
    action: str
    actor_email: str | None = None
    target_type: str | None = None
    created_at: datetime
    summary: str | None = None


class TaskItemOut(_Base):
    id: uuid.UUID
    title: str
    status: str
    due_date: date | None = None
    priority: str
    completed: bool


class DashboardSummaryOut(_Base):
    organization_id: uuid.UUID
    organization_name: str
    generated_at: datetime

    # Metric cards
    projects_total: int
    tasks_open: int
    tasks_overdue: int
    tasks_due_soon: int
    customers_total: int
    invoices_pending: int
    invoices_overdue: int

    # Breakdowns
    project_status_distribution: list[DistributionItemOut]
    task_status_distribution: list[DistributionItemOut]

    # Items
    due_soon_tasks: list[TaskItemOut]
    overdue_tasks: list[TaskItemOut]
    recent_activity: list[ActivityItemOut]
