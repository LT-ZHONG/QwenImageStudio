"""user accounts, per-user ownership and the public showcase flag

Revision ID: 0003
Revises: 0002
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: Union[str, Sequence[str], None] = "0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("username", sa.String(32), nullable=False, unique=True),
        sa.Column("password_hash", sa.String(255), nullable=False),
        sa.Column("role", sa.String(16), nullable=False, server_default="user"),
        sa.Column("is_active", sa.Boolean, nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "sessions",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("user_id", sa.String(32), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_sessions_user_id", "sessions", ["user_id"])
    op.create_index("ix_sessions_expires_at", "sessions", ["expires_at"])

    # Existing rows keep user_id NULL; the first account to register claims them (see api/auth.py).
    with op.batch_alter_table("upload_assets") as batch:
        batch.add_column(sa.Column("user_id", sa.String(32), nullable=True))
        batch.create_foreign_key("fk_upload_assets_user_id", "users", ["user_id"], ["id"])
        batch.create_index("ix_upload_assets_user_id", ["user_id"])
    with op.batch_alter_table("generation_tasks") as batch:
        batch.add_column(sa.Column("user_id", sa.String(32), nullable=True))
        batch.add_column(sa.Column("is_public", sa.Boolean, nullable=False, server_default="0"))
        batch.add_column(sa.Column("published_at", sa.DateTime(timezone=True), nullable=True))
        batch.create_foreign_key("fk_generation_tasks_user_id", "users", ["user_id"], ["id"])
        batch.create_index("ix_generation_tasks_user_id", ["user_id"])
        batch.create_index("ix_generation_tasks_is_public", ["is_public"])


def downgrade() -> None:
    with op.batch_alter_table("generation_tasks") as batch:
        batch.drop_index("ix_generation_tasks_is_public")
        batch.drop_index("ix_generation_tasks_user_id")
        batch.drop_constraint("fk_generation_tasks_user_id", type_="foreignkey")
        batch.drop_column("published_at")
        batch.drop_column("is_public")
        batch.drop_column("user_id")
    with op.batch_alter_table("upload_assets") as batch:
        batch.drop_index("ix_upload_assets_user_id")
        batch.drop_constraint("fk_upload_assets_user_id", type_="foreignkey")
        batch.drop_column("user_id")
    op.drop_index("ix_sessions_expires_at", "sessions")
    op.drop_index("ix_sessions_user_id", "sessions")
    op.drop_table("sessions")
    op.drop_table("users")
