"""add builds.base_ref and builds.merged_ref (ADR 0009 §Amendment 2026-12-24)

Revision ID: b8e4a1d73c52
Revises: f2c8a4d61b37
Create Date: 2026-12-24 00:00:00.000000

Two nullable strings: the project's `confirmed_ref` a modify build was staged from, and the
`confirmed_ref` the build's own confirm produced. Together they say whether another change was
confirmed after the build was staged. Not backfilled: nothing recorded which ref an existing build
was cloned from, and NULL means exactly that. Column changes on an existing table go through
`op.batch_alter_table` so the migration runs unmodified on SQLite and Postgres.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'b8e4a1d73c52'
down_revision: Union[str, None] = 'f2c8a4d61b37'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('builds') as batch_op:
        batch_op.add_column(sa.Column('base_ref', sa.String(), nullable=True))
        batch_op.add_column(sa.Column('merged_ref', sa.String(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('builds') as batch_op:
        batch_op.drop_column('merged_ref')
        batch_op.drop_column('base_ref')
