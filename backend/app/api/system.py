from fastapi import APIRouter, Depends, Request

from app.api.deps import current_actor
from app.schemas import ComfyStatusOut, HealthOut, ModelsOut
from app.services.access import Actor
from app.services.comfyui_client import ComfyUIError

router = APIRouter(tags=["system"])


@router.get("/health", response_model=HealthOut)
async def health() -> HealthOut:
    return HealthOut(status="ok", version="0.1.0")


@router.get("/comfyui/status", response_model=ComfyStatusOut)
async def comfy_status(request: Request) -> ComfyStatusOut:
    client = request.app.state.comfy
    try:
        stats = await client.system_stats()
        return ComfyStatusOut(
            online=True, url=client.base_url, comfyui_version=stats.get("system", {}).get("comfyui_version")
        )
    except ComfyUIError as e:
        return ComfyStatusOut(online=False, url=client.base_url, detail=str(e))


@router.get("/models", response_model=ModelsOut)
async def models(request: Request, actor: Actor = Depends(current_actor)) -> ModelsOut:
    wm = request.app.state.workflows
    params = {
        name: {k: v for k, v in spec.items() if k in ("default", "min", "max", "step")}
        for name, spec in wm.mapping["params"].items()
        if name in ("resolution", "steps", "cfg", "denoise", "seed")
    }
    if not actor.user and "resolution" in params:
        # visitors get a lower ceiling here so the UI never offers what the API would reject
        cap = request.app.state.settings.guest_max_resolution
        res = params["resolution"]
        res["max"] = min(res["max"], cap)
        if isinstance(res.get("default"), int):
            res["default"] = min(res["default"], res["max"])
    t2i = request.app.state.t2i_workflows
    return ModelsOut(
        model=wm.model,
        files=wm.model_files(),
        params=params,
        aspect_ratios=list(t2i.aspect_ratios),
        default_aspect_ratio=t2i.default_aspect_ratio,
    )
