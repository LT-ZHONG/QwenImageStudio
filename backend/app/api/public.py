from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import admin_user, get_session
from app.models import GenerationTask, User
from app.schemas import TERMINAL, GenerationOut, Page, PublicGenerationOut, PublishRequest
from app.services.access import get_owned_task
from app.services.delete_task import delete_task
from app.services.serializers import public_out, task_out

router = APIRouter(prefix="/public", tags=["public"])
admin_router = APIRouter(prefix="/admin", tags=["admin"])

# a case whose result image was deleted has nothing to show, so it drops out of the public pages
_SHOWCASE = (
    GenerationTask.is_public.is_(True),
    GenerationTask.status == "succeeded",
    GenerationTask.images.any(),
)


@router.get("/generations", response_model=Page[PublicGenerationOut])
async def list_public(
    q: str | None = Query(None, description="按提示词搜索"),
    limit: int = Query(24, ge=1, le=100),
    offset: int = Query(0, ge=0),
    s: AsyncSession = Depends(get_session),
) -> Page[PublicGenerationOut]:
    cond = list(_SHOWCASE)
    if q:
        cond.append(GenerationTask.prompt.contains(q, autoescape=True))
    total = await s.scalar(select(func.count()).select_from(GenerationTask).where(*cond))
    rows = (
        await s.scalars(
            select(GenerationTask).where(*cond).order_by(GenerationTask.published_at.desc()).limit(limit).offset(offset)
        )
    ).unique()
    return Page(items=[public_out(t) for t in rows], total=total or 0, limit=limit, offset=offset)


@router.get("/generations/{task_id}", response_model=PublicGenerationOut)
async def get_public(task_id: str, s: AsyncSession = Depends(get_session)) -> PublicGenerationOut:
    t = await s.scalar(select(GenerationTask).where(GenerationTask.id == task_id, *_SHOWCASE))
    if t is None:
        raise HTTPException(404, "作品不存在")
    return public_out(t)


@admin_router.put("/generations/{task_id}/public", response_model=GenerationOut)
async def set_public(
    task_id: str, body: PublishRequest, s: AsyncSession = Depends(get_session), admin: User = Depends(admin_user)
) -> GenerationOut:
    """Publish one of the admin's own finished generations, or unpublish ANY showcase case (moderation)."""
    if body.is_public:
        task = await get_owned_task(s, task_id, admin)
        if not (task.status == "succeeded" and task.images):
            raise HTTPException(409, "只能发布已成功生成的任务")
    else:
        task = await s.get(GenerationTask, task_id)
        if task is None or not (task.is_public or task.user_id == admin.id):
            raise HTTPException(404, "任务不存在")  # private tasks of other people stay invisible even to the admin
    if body.is_public != task.is_public:
        task.is_public = body.is_public
        task.published_at = datetime.now(UTC) if body.is_public else None
        await s.commit()
    return task_out(task)


@admin_router.delete("/generations/{task_id}", status_code=204)
async def takedown(
    task_id: str, request: Request, s: AsyncSession = Depends(get_session), _: User = Depends(admin_user)
) -> None:
    """Delete a public case together with its files (e.g. an inappropriate anonymous upload).

    Only public cases: the admin cannot delete other people's private data this way. A visitor's free creation
    stays spent, because the quota ledger is independent of the task row.
    """
    task = await s.get(GenerationTask, task_id)
    if task is None or not task.is_public:
        raise HTTPException(404, "作品不存在")
    if task.status not in TERMINAL:
        raise HTTPException(409, "任务仍在进行中，请稍后再试")
    await delete_task(s, request.app.state.storage, task)


@admin_router.delete("/generations", status_code=200)
async def bulk_takedown(
    body: list[str], request: Request, s: AsyncSession = Depends(get_session), _: User = Depends(admin_user)
) -> dict[str, list[str]]:
    """Delete several public cases at once (moderation). Each case is handled on its own, so one bad id
    does not stop the rest; the response names the ids that were deleted and the ones that were skipped."""
    deleted, skipped = [], []
    for task_id in dict.fromkeys(body):  # ignore duplicates, keep the caller's order
        task = await s.get(GenerationTask, task_id)
        if task is None or not task.is_public or task.status not in TERMINAL:
            skipped.append(task_id)  # same rule as the single-case takedown: only finished, public cases
            continue
        await delete_task(s, request.app.state.storage, task)
        deleted.append(task_id)
    return {"deleted": deleted, "skipped": skipped}
