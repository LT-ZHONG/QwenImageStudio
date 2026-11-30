"""An upload may be referenced as a task's input (upload_id) or as its original (source_id)."""
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import GenerationTask


async def upload_in_use(s: AsyncSession, upload_id: str) -> bool:
    n = await s.scalar(
        select(func.count())
        .select_from(GenerationTask)
        .where(or_(GenerationTask.upload_id == upload_id, GenerationTask.source_id == upload_id))
    )
    return bool(n)
