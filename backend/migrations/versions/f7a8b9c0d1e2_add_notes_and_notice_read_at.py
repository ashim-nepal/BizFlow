"""add notes and notice read state

Revision ID: f7a8b9c0d1e2
Revises: e6f7a8b9c0d1
Create Date: 2026-12-15 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'f7a8b9c0d1e2'
down_revision: Union[str, Sequence[str], None] = 'e6f7a8b9c0d1'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Per-recipient read receipts for the user/admin letter inbox.
    op.add_column('notice_recipients', sa.Column('read_at', sa.DateTime(timezone=True), nullable=True))
    op.create_index(
        'idx_notice_recipients_user_unread',
        'notice_recipients',
        ['user_id'],
        unique=False,
        postgresql_where=sa.text('read_at IS NULL'),
    )

    # Notes attached to exactly one task or project.
    op.create_table(
        'notes',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('organization_id', sa.Uuid(), nullable=False),
        sa.Column('task_id', sa.Uuid(), nullable=True),
        sa.Column('project_id', sa.Uuid(), nullable=True),
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('body', sa.Text(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint(
            '(task_id IS NOT NULL AND project_id IS NULL) OR (task_id IS NULL AND project_id IS NOT NULL)',
            name='ck_notes_single_target',
        ),
        sa.ForeignKeyConstraint(['organization_id'], ['organizations.id'], name=op.f('fk_notes_organization_id_organizations'), ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['project_id', 'organization_id'], ['projects.id', 'projects.organization_id'], name='fk_notes_project_org'),
        sa.ForeignKeyConstraint(['task_id', 'organization_id'], ['tasks.id', 'tasks.organization_id'], name='fk_notes_task_org'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_notes_user_id_users'), ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_notes')),
    )
    op.create_index('idx_notes_org_created_at', 'notes', ['organization_id', 'created_at'], unique=False)
    op.create_index('idx_notes_project_id', 'notes', ['project_id'], unique=False)
    op.create_index('idx_notes_task_id', 'notes', ['task_id'], unique=False)


def downgrade() -> None:
    op.drop_index('idx_notes_task_id', table_name='notes')
    op.drop_index('idx_notes_project_id', table_name='notes')
    op.drop_index('idx_notes_org_created_at', table_name='notes')
    op.drop_table('notes')
    op.drop_index('idx_notice_recipients_user_unread', table_name='notice_recipients')
    op.drop_column('notice_recipients', 'read_at')
