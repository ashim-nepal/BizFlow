"""Invoice project link + status audit log + new statuses (T-356..T-358).

Revision ID: c8d9e0f1a2b3
Revises: a1b2c3d4e5f6
"""

from alembic import op
import sqlalchemy as sa

revision = "c8d9e0f1a2b3"
down_revision = "a1b2c3d4e5f6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # New lifecycle states: user-submitted (locked), admin-closed (green),
    # admin-returned incomplete (red). Enum values cannot be removed on
    # downgrade — they stay declared but unused.
    op.execute("ALTER TYPE invoice_status ADD VALUE IF NOT EXISTS 'submitted'")
    op.execute("ALTER TYPE invoice_status ADD VALUE IF NOT EXISTS 'closed'")
    op.execute("ALTER TYPE invoice_status ADD VALUE IF NOT EXISTS 'incomplete'")

    op.add_column("invoices", sa.Column("project_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        "fk_invoices_project_id_projects",
        "invoices",
        "projects",
        ["project_id"],
        ["id"],
        ondelete="SET NULL",
    )

    op.create_table(
        "invoice_status_logs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("invoice_id", sa.Uuid(), nullable=False),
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
            name="fk_invoice_status_logs_actor_user_id_users",
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name="fk_invoice_status_logs_organization_id_organizations",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["invoice_id", "organization_id"],
            ["invoices.id", "invoices.organization_id"],
            name="fk_invoice_status_logs_invoice_org",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("idx_invoice_status_logs_invoice_created", "invoice_status_logs", ["invoice_id", "created_at"])


def downgrade() -> None:
    op.drop_index("idx_invoice_status_logs_invoice_created", table_name="invoice_status_logs")
    op.drop_table("invoice_status_logs")
    op.drop_constraint("fk_invoices_project_id_projects", "invoices", type_="foreignkey")
    op.drop_column("invoices", "project_id")
    # invoice_status enum values (submitted/closed/incomplete) cannot be
    # removed in PostgreSQL; they remain declared after downgrade.
