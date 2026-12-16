import uuid
from datetime import UTC, datetime

from sqlalchemy import JSON, Boolean, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


def _uuid() -> str:
    return uuid.uuid4().hex


def _now() -> datetime:
    return datetime.now(UTC)


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    username: Mapped[str] = mapped_column(String(32), unique=True)  # stored lower-case
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(16), default="user")  # "user" | "admin"
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class UserSession(Base):
    __tablename__ = "sessions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)  # sha256 of the cookie token, never the token
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class UploadAsset(Base):
    __tablename__ = "upload_assets"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    storage_key: Mapped[str] = mapped_column(String(255), unique=True)
    original_name: Mapped[str] = mapped_column(String(255))
    mime_type: Mapped[str] = mapped_column(String(64))
    size_bytes: Mapped[int] = mapped_column(Integer)
    width: Mapped[int] = mapped_column(Integer)
    height: Mapped[int] = mapped_column(Integer)
    comfy_filename: Mapped[str] = mapped_column(String(255))
    # NULL only for rows that predate accounts; they are claimed by the first registered user.
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), index=True)
    # Anonymous visitors are identified by the random id in their `qis_guest` cookie.
    guest_id: Mapped[str | None] = mapped_column(String(32), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class GenerationTask(Base):
    __tablename__ = "generation_tasks"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    prompt_id: Mapped[str | None] = mapped_column(String(64), index=True)
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), index=True)
    guest_id: Mapped[str | None] = mapped_column(String(32), index=True)
    # Showcase flag: set by an admin on their own tasks, or automatically on a visitor's free creation.
    is_public: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0", index=True)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Both NULL for text-to-image tasks (no input image).
    upload_id: Mapped[str | None] = mapped_column(ForeignKey("upload_assets.id"))
    # The clean original this version was made from. Equals upload_id unless upload_id is a marked-up
    # copy (local repaint). All tasks sharing a source_id form one version history.
    source_id: Mapped[str | None] = mapped_column(ForeignKey("upload_assets.id"), index=True)
    prompt: Mapped[str] = mapped_column(Text)
    negative_prompt: Mapped[str] = mapped_column(Text, default="")
    model: Mapped[str] = mapped_column(String(64))
    generation_params: Mapped[dict] = mapped_column(JSON)
    status: Mapped[str] = mapped_column(String(16), index=True, default="queued")
    progress: Mapped[float] = mapped_column(Float, default=0.0)
    error_message: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    upload: Mapped[UploadAsset | None] = relationship(lazy="joined", foreign_keys=[upload_id])
    source: Mapped[UploadAsset | None] = relationship(lazy="joined", foreign_keys=[source_id])
    images: Mapped[list["ImageAsset"]] = relationship(
        back_populates="task", lazy="selectin", cascade="all, delete-orphan", order_by="ImageAsset.created_at"
    )


class ImageAsset(Base):
    __tablename__ = "image_assets"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_uuid)
    task_id: Mapped[str] = mapped_column(ForeignKey("generation_tasks.id", ondelete="CASCADE"), index=True)
    storage_key: Mapped[str] = mapped_column(String(255), unique=True)
    thumbnail_key: Mapped[str] = mapped_column(String(255))
    width: Mapped[int] = mapped_column(Integer)
    height: Mapped[int] = mapped_column(Integer)
    size_bytes: Mapped[int] = mapped_column(Integer)
    format: Mapped[str] = mapped_column(String(16))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    task: Mapped[GenerationTask] = relationship(back_populates="images")


class AppSetting(Base):
    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[dict | list | str | int | float | bool | None] = mapped_column(JSON)


class AnalyticsEvent(Base):
    """One anonymous product-analytics event. `visitor_id` is a random id the browser made up: no IP, no UA, no account."""

    __tablename__ = "analytics_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(32))  # "page_view" | "cta_click" | "scene_click"
    visitor_id: Mapped[str] = mapped_column(String(32))
    path: Mapped[str] = mapped_column(String(128), default="/")
    referrer: Mapped[str] = mapped_column(String(128), default="")  # host only, "" = direct / same site
    detail: Mapped[str] = mapped_column(String(32), default="")  # scene_click: which scene card
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)


class Feedback(Base):
    """A bug report or suggestion. Visitors may send these anonymously; no IP is stored (rate limiting is in memory)."""

    __tablename__ = "feedback"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    kind: Mapped[str] = mapped_column(String(16), default="other")  # "bug" | "suggestion" | "other"
    body: Mapped[str] = mapped_column(Text)
    contact: Mapped[str] = mapped_column(String(128), default="")  # optional, so the admin can reply
    path: Mapped[str] = mapped_column(String(128), default="/")
    user_agent: Mapped[str] = mapped_column(String(255), default="")  # Safari vs. Chrome, iPhone vs. desktop
    context: Mapped[str] = mapped_column(String(64), default="")  # e.g. a task id
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), index=True)
    guest_id: Mapped[str | None] = mapped_column(String(32), index=True)
    is_resolved: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, index=True)
