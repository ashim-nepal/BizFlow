"""add project and task status logs

Append-only status trails for projects and tasks (T-368), mirroring
invoice_status_logs: every create/status/archive transition is recorded with
the actor so all workspace members can follow who changed what and when.

Revision ID: a9b0c1d2e3f4
Revises: c8d9e0f1a2b3
Create Date: 2026-12-16
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a9b0c1d2e3f4"
down_revision: Union[str, Sequence[str], None] = "c8d9e0f1a2b3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _status_log_table(name: str, parent_table: str, parent_column: str, fk_name: str, index_name: str) -> None:
    op.create_table(
        name,
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column(parent_column, sa.Uuid(), nullable=False),
        sa.Column("from_status", sa.String(length=32), nullable=True),
        sa.Column("to_status", sa.String(length=32), nullable=False),
        sa.Column("actor_user_id", sa.Uuid(), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.ForeignKeyConstraint(
            ["actor_user_id"],
            ["users.id"],
            name=f"fk_{name}_actor_user_id_users",
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name=f"fk_{name}_organization_id_organizations",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            [parent_column, "organization_id"],
            [f"{parent_table}.id", f"{parent_table}.organization_id"],
            name=fk_name,
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(index_name, name, [parent_column, "created_at"], unique=False)


def upgrade() -> None:
    _status_log_table(
        "project_status_logs",
        "projects",
        "project_id",
        "fk_project_status_logs_project_org",
        "idx_project_status_logs_project_created",
    )
    _status_log_table(
        "task_status_logs",
        "tasks",
        "task_id",
        "fk_task_status_logs_task_org",
        "idx_task_status_logs_task_created",
    )


def downgrade() -> None:
    op.drop_index("idx_task_status_logs_task_created", table_name="task_status_logs")
    op.drop_table("task_status_logs")
    op.drop_index("idx_project_status_logs_project_created", table_name="project_status_logs")
    op.drop_table("project_status_logs")
