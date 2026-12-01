"""Anonymous visitors: who they are, and the "one free creation" quota."""
import hashlib
from dataclasses import dataclass

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import GenerationTask, GuestUsage


@dataclass(frozen=True)
class GuestIdentity:
    guest_id: str  # random id from the visitor's cookie
    client_hash: str  # salted hash of the IP: clearing cookies alone must not grant another try


class GuestQuotaError(Exception):
    def __init__(self) -> None:
        super().__init__("未登录用户只能免费创作一次，请登录或注册后继续使用")


def hash_client(salt: str, ip: str) -> str:
    return hashlib.sha256(f"{salt}|{ip}".encode()).hexdigest()


async def guest_uses(s: AsyncSession, guest_id: str | None, client_hash: str) -> int:
    """Creations already spent by this visitor, matched by cookie OR by IP.

    A task that FAILED is refunded (the visitor got nothing). A cancelled or deleted one is not.
    """
    who = GuestUsage.client_hash == client_hash
    if guest_id:
        who = or_(who, GuestUsage.guest_id == guest_id)
    stmt = (
        select(func.count())
        .select_from(GuestUsage)
        .outerjoin(GenerationTask, GenerationTask.id == GuestUsage.task_id)
        .where(who, or_(GenerationTask.id.is_(None), GenerationTask.status != "failed"))
    )
    return (await s.scalar(stmt)) or 0
