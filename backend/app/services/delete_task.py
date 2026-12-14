"""Deleting a task and the files only it was using (shared by owners and by admin takedowns)."""
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import GenerationTask
from app.services.storage import Storage
from app.services.upload_refs import upload_in_use


async def delete_task(s: AsyncSession, storage: Storage, task: GenerationTask) -> None:
    """Remove the task, its result images and any input nothing else uses. The task must be finished."""
    keys = [k for img in task.images for k in (img.storage_key, img.thumbnail_key)]
    uploads = {u.id: u for u in (task.upload, task.source) if u is not None}  # none for text-to-image
    candidates = set(uploads)
    await s.delete(task)  # cascades to ImageAsset rows
    await s.flush()
    for uid in candidates:  # an original is only removed once no version needs it any more
        if not await upload_in_use(s, uid):
            u = uploads[uid]
            keys += [u.storage_key, storage.input_thumbnail_key(u.storage_key)]
            await s.delete(u)
    await s.commit()
    storage.delete(*keys)  # files go only after the DB commit succeeded
