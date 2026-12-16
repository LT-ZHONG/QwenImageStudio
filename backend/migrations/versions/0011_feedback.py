"""feedback: visitor bug reports and suggestions

Revision ID: 0011
Revises: 0010
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0011"
down_revision: Union[str, Sequence[str], None] = "0010"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "feedback",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("kind", sa.String(16), nullable=False, server_default="other"),
        sa.Column("body", sa.Text, nullable=False),
        sa.Column("contact", sa.String(128), nullable=False, server_default=""),
        sa.Column("path", sa.String(128), nullable=False, server_default="/"),
        sa.Column("user_agent", sa.String(255), nullable=False, server_default=""),
        sa.Column("context", sa.String(64), nullable=False, server_default=""),
        sa.Column("user_id", sa.String(32), nullable=True),
        sa.Column("guest_id", sa.String(32), nullable=True),
        sa.Column("is_resolved", sa.Boolean, nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    for name, col in (
        ("ix_feedback_user_id", "user_id"),
        ("ix_feedback_guest_id", "guest_id"),
        ("ix_feedback_is_resolved", "is_resolved"),
        ("ix_feedback_created_at", "created_at"),
    ):
        op.create_index(name, "feedback", [col])


def downgrade() -> None:
    op.drop_table("feedback")
