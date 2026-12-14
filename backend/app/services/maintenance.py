"""Housekeeping: remove uploads that no task ever used, and files that have no DB row."""
import asyncio
import logging
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models import AnalyticsEvent, AppSetting, GenerationTask, ImageAsset, UploadAsset, User, UserSession
from app.schemas import TERMINAL
from app.services.delete_task import delete_task
from app.services.storage import Storage

log = logging.getLogger(__name__)
FILE_GRACE_SECONDS = 3600  # never touch files younger than this (an upload may be mid-flight)


async def cleanup_orphan_uploads(
    sf: async_sessionmaker[AsyncSession], storage: Storage, older_than_hours: float
) -> int:
    cutoff = datetime.now(UTC) - timedelta(hours=older_than_hours)
    async with sf() as s:
        # text-to-image tasks have NULL here, and one NULL in a NOT IN list makes the whole test unknown
        used = (
            select(GenerationTask.upload_id).where(GenerationTask.upload_id.is_not(None))
            .union(select(GenerationTask.source_id).where(GenerationTask.source_id.is_not(None)))
        )
        rows = (
            await s.scalars(select(UploadAsset).where(UploadAsset.id.not_in(used), UploadAsset.created_at < cutoff))
        ).all()
        keys = []
        for u in rows:
            keys += [u.storage_key, storage.input_thumbnail_key(u.storage_key)]
            await s.delete(u)
        await s.commit()
    storage.delete(*keys)
    return len(rows)


async def cleanup_orphan_files(sf: async_sessionmaker[AsyncSession], storage: Storage) -> int:
    """Delete stored files that no DB row points to (e.g. crash between file write and commit)."""
    async with sf() as s:
        known = set(await s.scalars(select(UploadAsset.storage_key)))
        known |= {k for k in await s.scalars(select(ImageAsset.storage_key))}
        known |= {k for k in await s.scalars(select(ImageAsset.thumbnail_key))}
        known |= {storage.input_thumbnail_key(k) for k in await s.scalars(select(UploadAsset.storage_key))}
    now = time.time()
    removed = 0
    for sub in ("input", "images", "thumbnails"):
        for path in Path(storage.root / sub).rglob("*"):
            if not path.is_file() or now - path.stat().st_mtime < FILE_GRACE_SECONDS:
                continue
            if path.relative_to(storage.root).as_posix() not in known:
                path.unlink(missing_ok=True)
                removed += 1
    return removed


async def cleanup_expired_sessions(sf: async_sessionmaker[AsyncSession]) -> int:
    async with sf() as s:
        res = await s.execute(delete(UserSession).where(UserSession.expires_at < datetime.now(UTC)))
        await s.commit()
        return res.rowcount or 0


async def cleanup_old_analytics(sf: async_sessionmaker[AsyncSession], retention_days: int) -> int:
    if retention_days <= 0:
        return 0
    async with sf() as s:
        res = await s.execute(
            delete(AnalyticsEvent).where(AnalyticsEvent.created_at < datetime.now(UTC) - timedelta(days=retention_days))
        )
        await s.commit()
        return res.rowcount or 0


async def cleanup_expired_tasks(sf: async_sessionmaker[AsyncSession], storage: Storage, retention_hours: float) -> int:
    """Permanently delete finished tasks (with their images and unused inputs) 24h after they completed.

    Never touched: tasks still queued/running, public works, an admin's own tasks, and anything created before
    the policy started (`retention_since`, written by migration 0006) - existing data is kept.
    """
    if retention_hours <= 0:
        return 0
    async with sf() as s:
        row = await s.get(AppSetting, "retention_since")
        if row is None or not isinstance(row.value, str):
            return 0  # no recorded start: delete nothing rather than risk old data
        since = datetime.fromisoformat(row.value)
        cutoff = datetime.now(UTC) - timedelta(hours=retention_hours)
        ids = (
            await s.scalars(
                select(GenerationTask.id)
                .outerjoin(User, User.id == GenerationTask.user_id)
                .where(
                    GenerationTask.status.in_(TERMINAL),
                    GenerationTask.is_public.is_(False),
                    GenerationTask.created_at >= since,
                    func.coalesce(GenerationTask.completed_at, GenerationTask.created_at) < cutoff,
                    or_(User.id.is_(None), User.role != "admin"),
                )
            )
        ).all()
    removed = 0
    for task_id in ids:  # one transaction per task: a failure leaves the others untouched
        try:
            async with sf() as s:
                task = await s.get(GenerationTask, task_id)
                if task is not None and task.status in TERMINAL and not task.is_public:  # re-check: it may have changed
                    await delete_task(s, storage, task)
                    removed += 1
        except Exception:  # noqa: BLE001
            log.exception("retention: failed to delete task %s", task_id)
    return removed


async def run_retention(sf, storage, retention_hours: float) -> None:
    try:
        removed = await cleanup_expired_tasks(sf, storage, retention_hours)
        if removed:
            log.info("retention: deleted %d expired tasks", removed)
    except Exception:  # noqa: BLE001
        log.exception("retention failed")


async def retention_loop(
    sf, storage, retention_hours: float, interval_minutes: float = 15.0, initial_delay: float = 90.0
) -> None:
    await asyncio.sleep(initial_delay)  # let startup recovery finish first
    while True:
        await run_retention(sf, storage, retention_hours)
        await asyncio.sleep(interval_minutes * 60)


async def run_maintenance(sf, storage, older_than_hours: float, analytics_retention_days: int = 0) -> None:
    try:
        uploads = await cleanup_orphan_uploads(sf, storage, older_than_hours)
        files = await cleanup_orphan_files(sf, storage)
        await cleanup_expired_sessions(sf)
        await cleanup_old_analytics(sf, analytics_retention_days)
        if uploads or files:
            log.info("maintenance: removed %d orphan uploads, %d orphan files", uploads, files)
    except Exception:  # noqa: BLE001
        log.exception("maintenance failed")


async def maintenance_loop(
    sf, storage, older_than_hours: float, interval_hours: float, initial_delay: float = 60.0,
    analytics_retention_days: int = 0,
) -> None:
    await asyncio.sleep(initial_delay)  # don't compete with startup recovery
    while True:
        await run_maintenance(sf, storage, older_than_hours, analytics_retention_days)
        await asyncio.sleep(interval_hours * 3600)
