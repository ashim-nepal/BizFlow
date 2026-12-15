"""payments table + notices.in_reply_to_id (T-350, T-352).

Revision ID: a1b2c3d4e5f6
Revises: f7a8b9c0d1e2
"""

from alembic import op
import sqlalchemy as sa

revision = "a1b2c3d4e5f6"
down_revision = "f7a8b9c0d1e2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "payments",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("invoice_id", sa.Uuid(), nullable=False),
        sa.Column("customer_id", sa.Uuid(), nullable=True),
        sa.Column("amount", sa.Numeric(14, 2), nullable=False),
        sa.Column("method", sa.String(length=32), nullable=False, server_default="bank"),
        sa.Column("reference", sa.String(length=128), nullable=True),
        sa.Column("received_on", sa.Date(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_by", sa.Uuid(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint("amount > 0", name="amount_positive"),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name="fk_payments_created_by_users", ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            name="fk_payments_organization_id_organizations",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["invoice_id", "organization_id"],
            ["invoices.id", "invoices.organization_id"],
            name="fk_payments_invoice_org",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("idx_payments_invoice_id", "payments", ["invoice_id"])
    op.create_index(
        "idx_payments_organization_received_on", "payments", ["organization_id", "received_on"]
    )

    op.add_column(
        "notices",
        sa.Column("in_reply_to_id", sa.Uuid(), nullable=True),
    )
    op.create_foreign_key(
        "fk_notices_in_reply_to_id_notices",
        "notices",
        "notices",
        ["in_reply_to_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index("idx_notices_in_reply_to_id", "notices", ["in_reply_to_id"])


def downgrade() -> None:
    op.drop_index("idx_notices_in_reply_to_id", table_name="notices")
    op.drop_constraint("fk_notices_in_reply_to_id_notices", "notices", type_="foreignkey")
    op.drop_column("notices", "in_reply_to_id")

    op.drop_index("idx_payments_organization_received_on", table_name="payments")
    op.drop_index("idx_payments_invoice_id", table_name="payments")
    op.drop_table("payments")
