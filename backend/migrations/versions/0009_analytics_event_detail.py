"""analytics events: which scene card was clicked

Revision ID: 0009
Revises: 0008
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0009"
down_revision: Union[str, Sequence[str], None] = "0008"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("analytics_events") as b:
        b.add_column(sa.Column("detail", sa.String(32), nullable=False, server_default=""))


def downgrade() -> None:
    with op.batch_alter_table("analytics_events") as b:
        b.drop_column("detail")
