"""publish the results that existed before accounts as public showcase cases

Revision ID: 0004
Revises: 0003
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0004"
down_revision: Union[str, Sequence[str], None] = "0003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # "Pre-existing" = not owned by anyone yet, or created before the first account existed (i.e. already
    # claimed by it). Only finished tasks that still have a result image are worth showing.
    op.execute(
        """
        UPDATE generation_tasks
        SET is_public = 1, published_at = COALESCE(completed_at, created_at)
        WHERE status = 'succeeded'
          AND is_public = 0
          AND EXISTS (SELECT 1 FROM image_assets WHERE image_assets.task_id = generation_tasks.id)
          AND (user_id IS NULL OR created_at < (SELECT MIN(created_at) FROM users))
        """
    )


def downgrade() -> None:
    # The rows this published can't be told apart from ones an admin published later; leave them as they are.
    pass
