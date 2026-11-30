import asyncio

from fastapi import APIRouter, Depends, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_session
from app.models import GenerationTask, UploadAsset
from app.schemas import TERMINAL, GenerationCreate, GenerationOut, Page, QueueStatus, RetryRequest, VersionGroupOut, TaskStatus
from app.services.serializers import task_out
from app.services.task_manager import QueueFullError
from app.services.upload_refs import upload_in_use

router = APIRouter(prefix="/generations", tags=["generations"])
ws_router = APIRouter(tags=["realtime"])


async def _get(s: AsyncSession, task_id: str) -> GenerationTask:
    t = await s.get(GenerationTask, task_id)
    if t is None:
        raise HTTPException(404, "任务不存在")
    return t


@router.post("", response_model=GenerationOut, status_code=202)
async def create_generation(
    body: GenerationCreate, request: Request, s: AsyncSession = Depends(get_session)
) -> GenerationOut:
    if await s.get(UploadAsset, body.upload_id) is None:
        raise HTTPException(404, "upload_id 不存在")
    if body.source_upload_id and await s.get(UploadAsset, body.source_upload_id) is None:
        raise HTTPException(404, "source_upload_id 不存在")
    try:
        task = await request.app.state.tasks.create(s, body, body.upload_id)
    except QueueFullError as e:
        raise HTTPException(429, str(e), headers={"Retry-After": "30"}) from e
    return task_out(task)


@router.get("", response_model=Page[GenerationOut])
async def list_generations(
    status: TaskStatus | None = None,
    q: str | None = Query(None, description="按提示词搜索"),
    source_id: str | None = Query(None, description="只看同一原图的所有版本"),
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    s: AsyncSession = Depends(get_session),
) -> Page[GenerationOut]:
    cond = []
    if source_id:
        cond.append(GenerationTask.source_id == source_id)
    if status:
        cond.append(GenerationTask.status == status)
    if q:
        cond.append(GenerationTask.prompt.contains(q, autoescape=True))
    total = await s.scalar(select(func.count()).select_from(GenerationTask).where(*cond))
    rows = (
        await s.scalars(
            select(GenerationTask).where(*cond).order_by(GenerationTask.created_at.desc()).limit(limit).offset(offset)
        )
    ).unique()
    return Page(items=[task_out(t) for t in rows], total=total or 0, limit=limit, offset=offset)


@router.get("/groups", response_model=Page[VersionGroupOut])  # declared before /{task_id}
async def list_groups(
    status: TaskStatus | None = None,
    q: str | None = Query(None, description="按提示词搜索（任一版本匹配即显示该原图）"),
    limit: int = Query(24, ge=1, le=100),
    offset: int = Query(0, ge=0),
    s: AsyncSession = Depends(get_session),
) -> Page[VersionGroupOut]:
    cond = []
    if status:
        cond.append(GenerationTask.status == status)
    if q:
        cond.append(GenerationTask.prompt.contains(q, autoescape=True))
    matching = select(GenerationTask.source_id).where(*cond) if cond else None
    group = select(
        GenerationTask.source_id, func.max(GenerationTask.created_at).label("last")
    ).group_by(GenerationTask.source_id)
    if matching is not None:
        group = group.where(GenerationTask.source_id.in_(matching))
    total = await s.scalar(select(func.count()).select_from(group.subquery()))
    page = (await s.execute(group.order_by(func.max(GenerationTask.created_at).desc()).limit(limit).offset(offset))).all()
    ids = [r[0] for r in page]
    tasks = (
        (await s.scalars(select(GenerationTask).where(GenerationTask.source_id.in_(ids)).order_by(GenerationTask.created_at.desc())))
        .unique()
        .all()
        if ids
        else []
    )
    by_source: dict[str, list[GenerationTask]] = {}
    for t in tasks:
        by_source.setdefault(t.source_id, []).append(t)
    items = []
    for sid, last in page:
        versions = by_source[sid]
        succeeded = [t for t in versions if t.status == "succeeded" and t.images]
        latest = (succeeded or versions)[0]
        items.append(
            VersionGroupOut(
                source_id=sid,
                source=task_out(latest).source,
                version_count=len(versions),
                succeeded_count=len(succeeded),
                latest=task_out(latest),
                last_activity=last,
            )
        )
    return Page(items=items, total=total or 0, limit=limit, offset=offset)


@router.get("/queue", response_model=QueueStatus)  # declared before /{task_id}
async def queue_status(request: Request, s: AsyncSession = Depends(get_session)) -> QueueStatus:
    rows = dict(
        (await s.execute(
            select(GenerationTask.status, func.count())
            .where(GenerationTask.status.in_(["queued", "submitting", "running", "cancelling"]))
            .group_by(GenerationTask.status)
        )).all()
    )
    return QueueStatus(
        waiting=rows.get("queued", 0),
        running=sum(rows.get(k, 0) for k in ("submitting", "running", "cancelling")),
        limit=request.app.state.tasks.max_active,
    )


@router.get("/{task_id}", response_model=GenerationOut)
async def get_generation(task_id: str, s: AsyncSession = Depends(get_session)) -> GenerationOut:
    return task_out(await _get(s, task_id))


@router.delete("/{task_id}", status_code=204)
async def delete_generation(task_id: str, request: Request, s: AsyncSession = Depends(get_session)) -> None:
    """Delete a finished task together with its result images (and its input if nothing else uses it)."""
    task = await _get(s, task_id)
    if task.status not in TERMINAL:
        raise HTTPException(409, "任务仍在进行中，请先取消")
    storage = request.app.state.storage
    keys = [k for img in task.images for k in (img.storage_key, img.thumbnail_key)]
    candidates = {task.upload_id, task.source_id}
    uploads = {u.id: u for u in (task.upload, task.source)}
    await s.delete(task)  # cascades to ImageAsset rows
    await s.flush()
    for uid in candidates:  # an original is only removed once no version needs it any more
        if not await upload_in_use(s, uid):
            u = uploads[uid]
            keys += [u.storage_key, storage.input_thumbnail_key(u.storage_key)]
            await s.delete(u)
    await s.commit()
    storage.delete(*keys)  # files go only after the DB commit succeeded


@router.post("/{task_id}/cancel", response_model=GenerationOut)
async def cancel_generation(task_id: str, request: Request, s: AsyncSession = Depends(get_session)) -> GenerationOut:
    await _get(s, task_id)
    task = await request.app.state.tasks.cancel(task_id)
    return task_out(task)


@router.post("/{task_id}/retry", response_model=GenerationOut, status_code=202)
async def retry_generation(
    task_id: str, request: Request, body: RetryRequest | None = None, s: AsyncSession = Depends(get_session)
) -> GenerationOut:
    old = await _get(s, task_id)
    if old.status not in TERMINAL:
        raise HTTPException(409, "任务仍在进行中")
    p = old.generation_params
    randomize = (body.randomize_seed if body else False) or p.get("seed_mode") == "random"
    req = GenerationCreate(
        upload_id=old.upload_id,
        source_upload_id=old.source_id if old.source_id != old.upload_id else None,
        prompt=old.prompt,
        negative_prompt=old.negative_prompt,
        seed=None if randomize else p["seed"],
        steps=p["steps"],
        cfg=p["cfg"],
        denoise=p["denoise"],
        resolution=p["resolution"],
    )
    try:
        return task_out(await request.app.state.tasks.create(s, req, old.upload_id))
    except QueueFullError as e:
        raise HTTPException(429, str(e), headers={"Retry-After": "30"}) from e


@ws_router.websocket("/ws/generations/{task_id}")
async def ws_generation(ws: WebSocket, task_id: str) -> None:
    app = ws.app
    await ws.accept()
    q = app.state.hub.subscribe(task_id)  # subscribe first so no update is missed
    try:
        async with app.state.session_factory() as s:
            task = await s.get(GenerationTask, task_id)
            if task is None:
                await ws.send_json({"type": "error", "detail": "任务不存在"})
                await ws.close(code=4404)
                return
            snapshot = task_out(task).model_dump(mode="json")
        await ws.send_json({"type": "task", "task": snapshot})
        if snapshot["status"] in TERMINAL:
            await ws.close()
            return
        while True:
            try:
                event = await asyncio.wait_for(q.get(), 30)
            except TimeoutError:
                await ws.send_json({"type": "ping"})
                continue
            await ws.send_json(event)
            if event["task"]["status"] in TERMINAL:
                await ws.close()
                return
    except WebSocketDisconnect:
        pass
    finally:
        app.state.hub.unsubscribe(task_id, q)
