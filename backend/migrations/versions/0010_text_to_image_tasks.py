"""text-to-image tasks have no input image: upload_id / source_id become nullable

Revision ID: 0010
Revises: 0009
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0010"
down_revision: Union[str, Sequence[str], None] = "0009"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("generation_tasks") as batch:
        batch.alter_column("upload_id", existing_type=sa.String(length=32), nullable=True)
        batch.alter_column("source_id", existing_type=sa.String(length=32), nullable=True)


def downgrade() -> None:
    # tasks without an input image cannot exist in the old schema
    op.execute("DELETE FROM image_assets WHERE task_id IN (SELECT id FROM generation_tasks WHERE upload_id IS NULL)")
    op.execute("DELETE FROM generation_tasks WHERE upload_id IS NULL")
    with op.batch_alter_table("generation_tasks") as batch:
        batch.alter_column("upload_id", existing_type=sa.String(length=32), nullable=False)
        batch.alter_column("source_id", existing_type=sa.String(length=32), nullable=False)
