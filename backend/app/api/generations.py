import asyncio

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, WebSocket, WebSocketDisconnect
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import (
    SESSION_COOKIE,
    admit_guest,
    current_actor,
    current_user,
    ensure_guest,
    get_session,
    guest_id_from,
    origin_allowed,
    user_from_token,
)
from app.models import GenerationTask, User
from app.schemas import TERMINAL, GenerationCreate, GenerationOut, Page, QueueStatus, RetryRequest, VersionGroupOut, TaskStatus
from app.services.access import Actor, get_owned_task, get_owned_upload
from app.services.delete_task import delete_task
from app.services.serializers import task_out
from app.services.task_manager import QueueFullError

router = APIRouter(prefix="/generations", tags=["generations"])
ws_router = APIRouter(tags=["realtime"])


async def _spawn(request: Request, s: AsyncSession, actor: Actor, req: GenerationCreate, upload_id: str | None) -> GenerationTask:
    """Queue a task for whoever the actor is: a signed-in user, or an anonymous visitor (published automatically)."""
    tasks = request.app.state.tasks
    try:
        if actor.user:
            return await tasks.create(s, req, upload_id, user_id=actor.user.id)
        settings = request.app.state.settings
        if not settings.allow_guest_creation or not actor.guest_id:
            raise HTTPException(403, "请登录后使用")
        if req.resolution > settings.guest_max_resolution:
            # 4 MP renders are much heavier on the shared GPU, so the largest option is for accounts only
            raise HTTPException(403, "2K 画质仅登录用户可用，请登录后再试")
        return await tasks.create(s, req, upload_id, guest_id=actor.guest_id)
    except QueueFullError as e:
        raise HTTPException(429, str(e), headers={"Retry-After": "30"}) from e


@router.post("", response_model=GenerationOut, status_code=202)
async def create_generation(
    body: GenerationCreate,
    request: Request,
    response: Response,
    s: AsyncSession = Depends(get_session),
    actor: Actor = Depends(current_actor),
) -> GenerationOut:
    if body.upload_id is None and not actor.user:
        # text-to-image has no upload that would have introduced the visitor, so do it here (with the same limit)
        admit_guest(request)
        actor = ensure_guest(request, response, actor)
    for field, uid in (("upload_id", body.upload_id), ("source_upload_id", body.source_upload_id)):
        if uid:
            try:
                await get_owned_upload(s, uid, actor)
            except HTTPException:
                raise HTTPException(404, f"{field} 不存在") from None
    return task_out(await _spawn(request, s, actor, body, body.upload_id))


@router.get("", response_model=Page[GenerationOut])
async def list_generations(
    status: TaskStatus | None = None,
    q: str | None = Query(None, description="按提示词搜索"),
    source_id: str | None = Query(None, description="只看同一原图的所有版本"),
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    s: AsyncSession = Depends(get_session),
    user: User = Depends(current_user),
) -> Page[GenerationOut]:
    cond = [GenerationTask.user_id == user.id]
    if source_id:  # a text-to-image task is its own group, keyed by its id
        cond.append(or_(GenerationTask.source_id == source_id, and_(GenerationTask.source_id.is_(None), GenerationTask.id == source_id)))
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
    user: User = Depends(current_user),
) -> Page[VersionGroupOut]:
    mine = GenerationTask.user_id == user.id
    cond = []
    if status:
        cond.append(GenerationTask.status == status)
    if q:
        cond.append(GenerationTask.prompt.contains(q, autoescape=True))
    key = func.coalesce(GenerationTask.source_id, GenerationTask.id)  # text-to-image tasks group alone
    matching = select(key).where(mine, *cond) if cond else None
    group = select(key.label("gkey"), func.max(GenerationTask.created_at).label("last")).where(mine).group_by(key)
    if matching is not None:
        group = group.where(key.in_(matching))
    total = await s.scalar(select(func.count()).select_from(group.subquery()))
    page = (await s.execute(group.order_by(func.max(GenerationTask.created_at).desc()).limit(limit).offset(offset))).all()
    ids = [r[0] for r in page]
    tasks = (
        (await s.scalars(select(GenerationTask)
                .where(mine, key.in_(ids))
                .order_by(GenerationTask.created_at.desc())))
        .unique()
        .all()
        if ids
        else []
    )
    by_source: dict[str, list[GenerationTask]] = {}
    for t in tasks:
        by_source.setdefault(t.source_id or t.id, []).append(t)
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
    """Aggregate numbers only, so it is open to anonymous visitors too (they need it on the create page)."""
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
async def get_generation(
    task_id: str, s: AsyncSession = Depends(get_session), actor: Actor = Depends(current_actor)
) -> GenerationOut:
    return task_out(await get_owned_task(s, task_id, actor))


@router.delete("/{task_id}", status_code=204)
async def delete_generation(
    task_id: str, request: Request, s: AsyncSession = Depends(get_session), user: User = Depends(current_user)
) -> None:
    """Delete a finished task together with its result images (and its input if nothing else uses it).

    Deleting a showcase case also takes it off the public page. Anonymous visitors can't delete: their
    creation is public by design, and only an admin can take it down.
    """
    task = await get_owned_task(s, task_id, user)
    if task.status not in TERMINAL:
        raise HTTPException(409, "任务仍在进行中，请先取消")
    await delete_task(s, request.app.state.storage, task)


@router.post("/{task_id}/cancel", response_model=GenerationOut)
async def cancel_generation(
    task_id: str, request: Request, s: AsyncSession = Depends(get_session), actor: Actor = Depends(current_actor)
) -> GenerationOut:
    await get_owned_task(s, task_id, actor)
    task = await request.app.state.tasks.cancel(task_id)
    return task_out(task)


@router.post("/{task_id}/retry", response_model=GenerationOut, status_code=202)
async def retry_generation(
    task_id: str,
    request: Request,
    body: RetryRequest | None = None,
    s: AsyncSession = Depends(get_session),
    actor: Actor = Depends(current_actor),
) -> GenerationOut:
    old = await get_owned_task(s, task_id, actor)
    if old.status not in TERMINAL:
        raise HTTPException(409, "任务仍在进行中")
    p = old.generation_params
    randomize = (body.randomize_seed if body else False) or p.get("seed_mode") == "random"
    req = GenerationCreate(
        upload_id=old.upload_id,
        source_upload_id=old.source_id if old.upload_id and old.source_id != old.upload_id else None,
        prompt=old.prompt,
        negative_prompt=old.negative_prompt,
        seed=None if randomize else p["seed"],
        steps=p["steps"],
        cfg=p["cfg"],
        denoise=p["denoise"],
        resolution=p["resolution"],
        aspect_ratio=p.get("aspect_ratio"),
    )
    return task_out(await _spawn(request, s, actor, req, old.upload_id))


@ws_router.websocket("/ws/generations/{task_id}")
async def ws_generation(ws: WebSocket, task_id: str) -> None:
    app = ws.app
    # Browsers attach cookies to cross-site WebSockets, so check Origin as well as the session.
    if not origin_allowed(ws.headers.get("origin"), ws.headers.get("host"), app.state.settings.cors_origins):
        await ws.close(code=4403)
        return
    q = app.state.hub.subscribe(task_id)  # subscribe before the snapshot so no update is missed
    try:
        async with app.state.session_factory() as s:
            user = await user_from_token(s, ws.cookies.get(SESSION_COOKIE))
            actor = Actor(user=user) if user else Actor(guest_id=guest_id_from(ws.cookies))
            task = await s.get(GenerationTask, task_id) if (actor.user or actor.guest_id) else None
            snapshot = task_out(task).model_dump(mode="json") if task and actor.owns(task) else None
        if not (actor.user or actor.guest_id):
            await ws.close(code=4401)
            return
        await ws.accept()
        if snapshot is None:  # same answer for "missing" and "not yours"
            await ws.send_json({"type": "error", "detail": "任务不存在"})
            await ws.close(code=4404)
            return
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
