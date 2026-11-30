"""group generation tasks by their original image (version history)

Revision ID: 0002
Revises: 0001
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0002"
down_revision: Union[str, Sequence[str], None] = "0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("generation_tasks") as batch:
        batch.add_column(sa.Column("source_id", sa.String(length=32), nullable=True))
    # Existing tasks had no notion of a shared original: each becomes its own group.
    op.execute("UPDATE generation_tasks SET source_id = upload_id")
    with op.batch_alter_table("generation_tasks") as batch:
        batch.alter_column("source_id", existing_type=sa.String(length=32), nullable=False)
        batch.create_foreign_key("fk_generation_tasks_source_id", "upload_assets", ["source_id"], ["id"])
        batch.create_index("ix_generation_tasks_source_id", ["source_id"])


def downgrade() -> None:
    with op.batch_alter_table("generation_tasks") as batch:
        batch.drop_index("ix_generation_tasks_source_id")
        batch.drop_constraint("fk_generation_tasks_source_id", type_="foreignkey")
        batch.drop_column("source_id")
