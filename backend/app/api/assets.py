from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user, get_session, optional_user
from app.models import GenerationTask, ImageAsset, User
from app.schemas import ImageAssetOut, Page
from app.services.access import get_owned_image, get_viewable_image
from app.services.serializers import image_out
from app.services.storage import EXT_MIME

router = APIRouter(prefix="/assets", tags=["assets"])


@router.get("", response_model=Page[ImageAssetOut])
async def list_assets(
    q: str | None = Query(None, description="按提示词搜索"),
    limit: int = Query(30, ge=1, le=100),
    offset: int = Query(0, ge=0),
    s: AsyncSession = Depends(get_session),
    user: User = Depends(current_user),
) -> Page[ImageAssetOut]:
    cond = [GenerationTask.user_id == user.id]
    if q:
        cond.append(GenerationTask.prompt.contains(q, autoescape=True))
    stmt = select(ImageAsset).join(GenerationTask).where(*cond)
    count = select(func.count()).select_from(ImageAsset).join(GenerationTask).where(*cond)
    total = await s.scalar(count)
    rows = await s.scalars(stmt.order_by(ImageAsset.created_at.desc()).limit(limit).offset(offset))
    return Page(items=[image_out(a) for a in rows], total=total or 0, limit=limit, offset=offset)


# HEAD too: link-preview crawlers probe og:image URLs (see services/seo.py) with HEAD before fetching them.
@router.api_route("/{asset_id}/file", methods=["GET", "HEAD"])
async def asset_file(
    asset_id: str, request: Request, s: AsyncSession = Depends(get_session), user: User | None = Depends(optional_user)
) -> FileResponse:
    a = await get_viewable_image(s, asset_id, user)
    return FileResponse(
        request.app.state.storage.resolve(a.storage_key),
        media_type=EXT_MIME.get(a.format, "application/octet-stream"),
        filename=f"qwen-{a.id[:8]}.{a.format}",
        content_disposition_type="inline",
    )


@router.get("/{asset_id}/thumbnail")
async def asset_thumbnail(
    asset_id: str, request: Request, s: AsyncSession = Depends(get_session), user: User | None = Depends(optional_user)
) -> FileResponse:
    a = await get_viewable_image(s, asset_id, user)
    return FileResponse(request.app.state.storage.resolve(a.thumbnail_key), media_type="image/webp")


@router.delete("/{asset_id}", status_code=204)
async def delete_asset(
    asset_id: str, request: Request, s: AsyncSession = Depends(get_session), user: User = Depends(current_user)
) -> None:
    a = await get_owned_image(s, asset_id, user)
    request.app.state.storage.delete(a.storage_key, a.thumbnail_key)
    await s.delete(a)
    await s.commit()
