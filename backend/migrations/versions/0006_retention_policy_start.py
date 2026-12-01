"""record when the 24h retention policy started, so data that already existed is kept

Revision ID: 0006
Revises: 0005
"""
from datetime import UTC, datetime
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0006"
down_revision: Union[str, Sequence[str], None] = "0005"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Tasks created before this moment are never auto-deleted (see services/maintenance.py).
    settings = sa.table("app_settings", sa.column("key", sa.String), sa.column("value", sa.JSON))
    op.bulk_insert(settings, [{"key": "retention_since", "value": datetime.now(UTC).isoformat()}])


def downgrade() -> None:
    op.execute("DELETE FROM app_settings WHERE key = 'retention_since'")
