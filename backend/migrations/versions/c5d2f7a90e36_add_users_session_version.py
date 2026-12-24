"""add users.session_version (ADR 0022 §Amendment 2026-12-24)

Revision ID: c5d2f7a90e36
Revises: b8e4a1d73c52
Create Date: 2026-12-24 00:00:00.000000

One integer column, NOT NULL: the number a session cookie has to carry to be accepted, raised by
every password change. Existing rows are backfilled to 0 with a `server_default` at column-add time
(SQLite and Postgres alike), then the default is dropped so the model stays the single source of
the default (`User.session_version`, `default=0`). A cookie issued before this revision carries no
number and is read as 0, so nobody is signed out by the upgrade. `op.batch_alter_table` per the
project convention.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'c5d2f7a90e36'
down_revision: Union[str, None] = 'b8e4a1d73c52'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('users') as batch_op:
        batch_op.add_column(
            sa.Column('session_version', sa.Integer(), nullable=False, server_default='0')
        )
    with op.batch_alter_table('users') as batch_op:
        batch_op.alter_column('session_version', server_default=None)


def downgrade() -> None:
    with op.batch_alter_table('users') as batch_op:
        batch_op.drop_column('session_version')
