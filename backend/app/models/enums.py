"""Shared native enum types (PostgreSQL ENUM)."""

from sqlalchemy import Enum

platform_role_enum = Enum(
    "superadmin", "admin", "user", name="platform_role", native_enum=True
)

demo_type_enum = Enum(
    "demo_user", "demo_admin", name="demo_type", native_enum=True
)

membership_role_enum = Enum(
    "owner", "admin", "member", name="membership_role", native_enum=True
)

membership_status_enum = Enum(
    "active", "suspended", "removed", name="membership_status", native_enum=True
)

project_status_enum = Enum(
    "planned",
    "in_progress",
    "on_hold",
    "completed",
    "cancelled",
    name="project_status",
    native_enum=True,
)

task_status_enum = Enum(
    "todo",
    "in_progress",
    "review",
    "done",
    "cancelled",
    name="task_status",
    native_enum=True,
)

task_priority_enum = Enum(
    "low", "medium", "high", "urgent", name="task_priority", native_enum=True
)

invoice_status_enum = Enum(
    "draft",
    "sent",
    "paid",
    "overdue",
    "submitted",
    "closed",
    "incomplete",
    "void",
    name="invoice_status",
    native_enum=True,
)

export_scope_enum = Enum(
    "user", "organization", name="export_scope", native_enum=True
)

export_status_enum = Enum(
    "pending",
    "processing",
    "completed",
    "failed",
    "expired",
    name="export_status",
    native_enum=True,
)
