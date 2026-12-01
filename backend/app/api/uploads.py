import asyncio
import io

from fastapi import APIRouter, Depends, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse
from PIL import Image, UnidentifiedImageError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import client_hash_of, client_ip, current_actor, ensure_guest, get_session
from app.models import UploadAsset
from app.schemas import UploadOut
from app.services.access import Actor, get_owned_upload, get_viewable_upload
from app.services.comfyui_client import ComfyUIError
from app.services.guests import GuestQuotaError, guest_uses
from app.services.serializers import upload_out
from app.services.upload_refs import upload_in_use
from app.services.storage import EXT_MIME, FORMAT_EXT

router = APIRouter(prefix="/uploads", tags=["uploads"])


async def _admit_guest(request: Request, s: AsyncSession, actor: Actor) -> None:
    """Visitors may upload only while they still have a free creation, and not in bulk."""
    cfg = request.app.state.settings
    if cfg.guest_creations <= 0:
        raise HTTPException(403, "请登录后使用")
    if await guest_uses(s, actor.guest_id, client_hash_of(request)) >= cfg.guest_creations:
        raise HTTPException(403, str(GuestQuotaError()))
    limiter, ip = request.app.state.limiters["guest_upload"], client_ip(request)
    if limiter.blocked(ip):
        raise HTTPException(429, "上传过于频繁，请稍后再试", headers={"Retry-After": "3600"})
    limiter.hit(ip)


@router.post("", response_model=UploadOut, status_code=201)
async def create_upload(
    request: Request,
    response: Response,
    file: UploadFile,
    s: AsyncSession = Depends(get_session),
    actor: Actor = Depends(current_actor),
) -> UploadOut:
    cfg, storage, comfy = request.app.state.settings, request.app.state.storage, request.app.state.comfy
    if not actor.user:
        await _admit_guest(request, s, actor)
        actor = ensure_guest(request, response, actor)
    data = await file.read(cfg.max_upload_bytes + 1)
    if len(data) > cfg.max_upload_bytes:
        raise HTTPException(413, f"文件超过 {cfg.max_upload_bytes // 1024 // 1024}MB 限制")
    if not data:
        raise HTTPException(400, "文件为空")
    try:
        with Image.open(io.BytesIO(data)) as img:
            img.verify()
        with Image.open(io.BytesIO(data)) as img:  # verify() invalidates the handle
            fmt, (w, h) = img.format, img.size
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
        raise HTTPException(400, "无法识别的图片文件") from None
    if fmt not in FORMAT_EXT:
        raise HTTPException(415, "仅支持 PNG、JPG、JPEG、WEBP")
    if max(w, h) > cfg.max_image_edge or min(w, h) < cfg.min_image_edge:
        raise HTTPException(
            422, f"图片尺寸需在 {cfg.min_image_edge}–{cfg.max_image_edge}px 之间，当前 {w}x{h}"
        )
    ext = FORMAT_EXT[fmt]
    mime = EXT_MIME[ext]
    key = storage.save_input(data, ext)  # server-generated name; client filename is never trusted
    upload = UploadAsset(
        storage_key=key,
        original_name=(file.filename or "image")[:255],
        mime_type=mime,
        size_bytes=len(data),
        width=w,
        height=h,
        comfy_filename="",
        user_id=actor.user.id if actor.user else None,
        guest_id=actor.guest_id,
    )
    try:
        comfy_name = await comfy.upload_image(f"qis_{key.split('/')[-1]}", data, mime)
    except ComfyUIError as e:
        storage.delete(key)
        raise HTTPException(503, f"上传到 ComfyUI 失败: {e}") from e
    upload.comfy_filename = comfy_name
    s.add(upload)
    await s.commit()
    return upload_out(upload)


@router.get("/{upload_id}", response_model=UploadOut)
async def get_upload(
    upload_id: str, s: AsyncSession = Depends(get_session), actor: Actor = Depends(current_actor)
) -> UploadOut:
    return upload_out(await get_owned_upload(s, upload_id, actor))


@router.get("/{upload_id}/file")
async def upload_file(
    upload_id: str, request: Request, s: AsyncSession = Depends(get_session), actor: Actor = Depends(current_actor)
) -> FileResponse:
    u = await get_viewable_upload(s, upload_id, actor)
    return FileResponse(request.app.state.storage.resolve(u.storage_key), media_type=u.mime_type)


@router.get("/{upload_id}/thumbnail")
async def upload_thumbnail(
    upload_id: str, request: Request, s: AsyncSession = Depends(get_session), actor: Actor = Depends(current_actor)
) -> FileResponse:
    u = await get_viewable_upload(s, upload_id, actor)
    storage = request.app.state.storage
    key = await asyncio.to_thread(storage.input_thumbnail, u.storage_key)
    return FileResponse(storage.resolve(key), media_type="image/webp")


@router.delete("/{upload_id}", status_code=204)
async def delete_upload(
    upload_id: str, request: Request, s: AsyncSession = Depends(get_session), actor: Actor = Depends(current_actor)
) -> None:
    u = await get_owned_upload(s, upload_id, actor)
    if await upload_in_use(s, u.id):
        raise HTTPException(409, "该图片已被生成任务引用，无法删除")
    storage = request.app.state.storage
    storage.delete(u.storage_key, storage.input_thumbnail_key(u.storage_key))
    await s.delete(u)
    await s.commit()
