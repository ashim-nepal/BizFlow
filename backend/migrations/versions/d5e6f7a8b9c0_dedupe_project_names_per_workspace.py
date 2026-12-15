"""dedupe project names per workspace and enforce uniqueness

Revision ID: d5e6f7a8b9c0
Revises: c4d5e6f7a8b9
Create Date: 2026-12-15 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "d5e6f7a8b9c0"
down_revision: Union[str, Sequence[str], None] = "c4d5e6f7a8b9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Rename duplicate project names within a workspace, then enforce uniqueness."""
    op.execute(
        sa.text(
            """
            WITH ranked AS (
                SELECT
                    id,
                    name,
                    ROW_NUMBER() OVER (
                        PARTITION BY organization_id, lower(btrim(name))
                        ORDER BY created_at ASC, id ASC
                    ) AS rn
                FROM projects
            )
            UPDATE projects AS p
            SET name = p.name || ' (' || ranked.rn || ')'
            FROM ranked
            WHERE p.id = ranked.id
              AND ranked.rn > 1
            """
        )
    )
    op.create_index(
        "uq_projects_org_lower_name",
        "projects",
        ["organization_id", sa.text("lower(btrim(name))")],
        unique=True,
    )


def downgrade() -> None:
    """Drop uniqueness enforcement (renamed duplicates are not restored)."""
    op.drop_index("uq_projects_org_lower_name", table_name="projects")
