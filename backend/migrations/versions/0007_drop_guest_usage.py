"""drop the anonymous free-use ledger: visitors are no longer limited to one creation

Revision ID: 0007
Revises: 0006
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0007"
down_revision: Union[str, Sequence[str], None] = "0006"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_index("ix_guest_usages_client_hash", "guest_usages")
    op.drop_index("ix_guest_usages_guest_id", "guest_usages")
    op.drop_table("guest_usages")
    op.execute("DELETE FROM app_settings WHERE key = 'guest_salt'")  # only used to hash visitor IPs for the ledger


def downgrade() -> None:
    op.create_table(
        "guest_usages",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("task_id", sa.String(32), nullable=False, unique=True),
        sa.Column("guest_id", sa.String(32), nullable=False),
        sa.Column("client_hash", sa.String(64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_guest_usages_guest_id", "guest_usages", ["guest_id"])
    op.create_index("ix_guest_usages_client_hash", "guest_usages", ["client_hash"])
