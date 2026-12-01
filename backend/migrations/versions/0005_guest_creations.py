"""anonymous (guest) creations: owner id on uploads/tasks and the free-use ledger

Revision ID: 0005
Revises: 0004
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0005"
down_revision: Union[str, Sequence[str], None] = "0004"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    for table in ("upload_assets", "generation_tasks"):
        with op.batch_alter_table(table) as batch:
            batch.add_column(sa.Column("guest_id", sa.String(32), nullable=True))
            batch.create_index(f"ix_{table}_guest_id", ["guest_id"])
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


def downgrade() -> None:
    op.drop_index("ix_guest_usages_client_hash", "guest_usages")
    op.drop_index("ix_guest_usages_guest_id", "guest_usages")
    op.drop_table("guest_usages")
    for table in ("generation_tasks", "upload_assets"):
        with op.batch_alter_table(table) as batch:
            batch.drop_index(f"ix_{table}_guest_id")
            batch.drop_column("guest_id")
