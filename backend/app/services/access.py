"""Who may see what. Everything is owner-only except showcase (is_public) cases.

An owner is either a signed-in user or an anonymous visitor (identified by their guest cookie).
Lookups that fail the check raise 404, not 403, so ids of other people's data can't be probed.
"""
import re
from dataclasses import dataclass

from fastapi import HTTPException
from sqlalchemy import exists, false, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import GenerationTask, ImageAsset, UploadAsset, User

GUEST_ID_RE = re.compile(r"^[0-9a-f]{32}$")


@dataclass(frozen=True)
class Actor:
    user: User | None = None
    guest_id: str | None = None

    def owns(self, row: GenerationTask | UploadAsset) -> bool:
        if self.user:
            return row.user_id == self.user.id
        return bool(self.guest_id) and row.guest_id == self.guest_id

    def owner_clause(self, model: type[GenerationTask] | type[UploadAsset]):
        if self.user:
            return model.user_id == self.user.id
        return model.guest_id == self.guest_id if self.guest_id else false()


def as_actor(who: "User | Actor | None") -> Actor:
    if isinstance(who, Actor):
        return who
    return Actor(user=who)


async def get_owned_task(s: AsyncSession, task_id: str, who: "User | Actor") -> GenerationTask:
    t = await s.get(GenerationTask, task_id)
    if t is None or not as_actor(who).owns(t):
        raise HTTPException(404, "任务不存在")
    return t


async def get_owned_upload(s: AsyncSession, upload_id: str, who: "User | Actor") -> UploadAsset:
    u = await s.get(UploadAsset, upload_id)
    if u is None or not as_actor(who).owns(u):
        raise HTTPException(404, "上传记录不存在")
    return u


async def get_owned_image(s: AsyncSession, asset_id: str, who: "User | Actor") -> ImageAsset:
    a = await s.scalar(
        select(ImageAsset)
        .join(GenerationTask)
        .where(ImageAsset.id == asset_id, as_actor(who).owner_clause(GenerationTask))
    )
    if a is None:
        raise HTTPException(404, "图片不存在")
    return a


async def get_viewable_image(s: AsyncSession, asset_id: str, who: "User | Actor | None") -> ImageAsset:
    visible = or_(GenerationTask.is_public.is_(True), as_actor(who).owner_clause(GenerationTask))
    a = await s.scalar(select(ImageAsset).join(GenerationTask).where(ImageAsset.id == asset_id, visible))
    if a is None:
        raise HTTPException(404, "图片不存在")
    return a


async def get_viewable_upload(s: AsyncSession, upload_id: str, who: "User | Actor | None") -> UploadAsset:
    """Owner, or anyone if this is the clean original of a *shown* case (never the marked-up input copy)."""
    is_showcase_source = exists().where(
        GenerationTask.source_id == UploadAsset.id,
        GenerationTask.is_public.is_(True),
        GenerationTask.status == "succeeded",
    )
    visible = or_(as_actor(who).owner_clause(UploadAsset), is_showcase_source)
    u = await s.scalar(select(UploadAsset).where(UploadAsset.id == upload_id, visible))
    if u is None:
        raise HTTPException(404, "上传记录不存在")
    return u
