from app.models import GenerationTask, ImageAsset, UploadAsset
from app.schemas import GenerationOut, ImageAssetOut, PublicGenerationOut, PublicUploadOut, UploadOut

API = "/api/v1"


def upload_out(u: UploadAsset) -> UploadOut:
    out = UploadOut.model_validate(u)
    out.url = f"{API}/uploads/{u.id}/file"
    out.thumbnail_url = f"{API}/uploads/{u.id}/thumbnail"
    return out


def image_out(a: ImageAsset) -> ImageAssetOut:
    out = ImageAssetOut.model_validate(a)
    out.url = f"{API}/assets/{a.id}/file"
    out.thumbnail_url = f"{API}/assets/{a.id}/thumbnail"
    return out


def task_out(t: GenerationTask) -> GenerationOut:
    data = {c: getattr(t, c) for c in GenerationOut.model_fields if c not in ("upload", "source", "images")}
    data["upload"] = upload_out(t.upload) if t.upload else None
    data["source"] = upload_out(t.source) if t.source else None
    data["images"] = [image_out(i) for i in t.images]
    return GenerationOut(**data)


def public_out(t: GenerationTask) -> PublicGenerationOut:
    """What anonymous visitors may see: no owner, no marked-up input copy, no original filename."""
    src = upload_out(t.source) if t.source else None
    return PublicGenerationOut(
        id=t.id,
        prompt=t.prompt,
        negative_prompt=t.negative_prompt,
        model=t.model,
        generation_params=t.generation_params,
        published_at=t.published_at,
        source=src
        and PublicUploadOut(id=src.id, width=src.width, height=src.height, url=src.url, thumbnail_url=src.thumbnail_url),
        images=[image_out(i) for i in t.images],
    )
