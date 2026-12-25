"""add users.notices_seen_at

Revision ID: a6d1e8c3f724
Revises: c5d2f7a90e36
Create Date: 2026-12-25 00:00:00.000000

One timestamp, NOT NULL: how far a user has read their notices (`routers/notices.py`). Existing rows
get the time of the upgrade, so that nobody's whole history arrives as unread; the value is written by
an UPDATE because no literal default means "now" on SQLite and Postgres alike. `op.batch_alter_table`
per the project convention.
"""
from datetime import datetime, timezone
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'a6d1e8c3f724'
down_revision: Union[str, None] = 'c5d2f7a90e36'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_users = sa.table('users', sa.column('notices_seen_at', sa.DateTime(timezone=True)))


def upgrade() -> None:
    with op.batch_alter_table('users') as batch_op:
        batch_op.add_column(sa.Column('notices_seen_at', sa.DateTime(timezone=True), nullable=True))
    op.execute(_users.update().values(notices_seen_at=datetime.now(timezone.utc)))
    with op.batch_alter_table('users') as batch_op:
        batch_op.alter_column(
            'notices_seen_at', existing_type=sa.DateTime(timezone=True), nullable=False
        )


def downgrade() -> None:
    with op.batch_alter_table('users') as batch_op:
        batch_op.drop_column('notices_seen_at')
