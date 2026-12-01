from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import client_hash_of, current_actor, get_session
from app.services.access import Actor
from app.services.guests import guest_uses

router = APIRouter(prefix="/guest", tags=["guest"])


class GuestQuotaOut(BaseModel):
    enabled: bool  # false: anonymous creation is switched off, visitors must sign in
    limit: int
    used: int
    exhausted: bool


@router.get("/quota", response_model=GuestQuotaOut)
async def quota(
    request: Request, s: AsyncSession = Depends(get_session), actor: Actor = Depends(current_actor)
) -> GuestQuotaOut:
    """How much of the free anonymous creation this visitor has left (signed-in users are not limited here)."""
    limit = request.app.state.settings.guest_creations
    used = await guest_uses(s, actor.guest_id, client_hash_of(request))
    return GuestQuotaOut(enabled=limit > 0, limit=limit, used=used, exhausted=used >= limit)
