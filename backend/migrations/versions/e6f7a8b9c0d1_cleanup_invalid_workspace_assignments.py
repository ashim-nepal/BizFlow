"""cleanup invalid workspace assignments

Revision ID: e6f7a8b9c0d1
Revises: d5e6f7a8b9c0
Create Date: 2026-12-15 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op


revision: str = "e6f7a8b9c0d1"
down_revision: Union[str, Sequence[str], None] = "d5e6f7a8b9c0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        DELETE FROM project_members pm
        WHERE NOT EXISTS (
            SELECT 1
            FROM memberships m
            WHERE m.organization_id = pm.organization_id
              AND m.user_id = pm.user_id
              AND m.status = 'active'
        )
        """
    )
    op.execute(
        """
        UPDATE tasks t
        SET assignee_id = NULL
        WHERE t.assignee_id IS NOT NULL
          AND NOT EXISTS (
              SELECT 1
              FROM memberships m
              WHERE m.organization_id = t.organization_id
                AND m.user_id = t.assignee_id
                AND m.status = 'active'
          )
        """
    )


def downgrade() -> None:
    pass
