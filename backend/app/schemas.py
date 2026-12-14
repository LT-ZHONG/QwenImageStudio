from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.config import get_settings
from app.services.workflow_manager import WorkflowManager

_wm = WorkflowManager(get_settings().mapping_file)
_L = {k: _wm.limits(k) for k in ("resolution", "seed", "steps", "cfg", "denoise")}
_t2i = WorkflowManager(get_settings().t2i_mapping_file)
ASPECT_RATIOS = list(_t2i.aspect_ratios)
DEFAULT_ASPECT_RATIO = _t2i.default_aspect_ratio

TaskStatus = Literal["queued", "submitting", "running", "cancelling", "succeeded", "failed", "cancelled"]
TERMINAL = {"succeeded", "failed", "cancelled"}


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---- auth ------------------------------------------------------------------
class Credentials(BaseModel):
    username: str = Field(min_length=3, max_length=32, pattern=r"^[A-Za-z0-9_.-]+$")
    password: str = Field(min_length=8, max_length=128)

    @model_validator(mode="after")
    def _lower(self):
        self.username = self.username.lower()
        return self


class PasswordChange(BaseModel):
    old_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class UserOut(ORM):
    id: str
    username: str
    role: Literal["user", "admin"]
    created_at: datetime


# ---- system ----------------------------------------------------------------
class HealthOut(BaseModel):
    status: str
    version: str


class ComfyStatusOut(BaseModel):
    online: bool
    url: str
    comfyui_version: str | None = None
    detail: str | None = None


class ModelsOut(BaseModel):
    model: str
    files: dict[str, str]
    params: dict[str, dict]
    aspect_ratios: list[str] = []  # text-to-image only
    default_aspect_ratio: str | None = None


# ---- uploads ---------------------------------------------------------------
class UploadOut(ORM):
    id: str
    original_name: str
    mime_type: str
    size_bytes: int
    width: int
    height: int
    created_at: datetime
    url: str = ""
    thumbnail_url: str = ""


# ---- generations -----------------------------------------------------------
class GenerationParams(BaseModel):
    seed: int = Field(ge=0, le=int(_L["seed"].max))
    steps: int = Field(ge=int(_L["steps"].min), le=int(_L["steps"].max))
    cfg: float = Field(ge=_L["cfg"].min, le=_L["cfg"].max)
    denoise: float = Field(ge=_L["denoise"].min, le=_L["denoise"].max)
    resolution: int = Field(ge=int(_L["resolution"].min), le=int(_L["resolution"].max))
    seed_mode: Literal["random", "fixed"] = "fixed"
    aspect_ratio: str | None = None  # set only for text-to-image tasks

    @model_validator(mode="after")
    def _step_multiple(self):
        step = int(_L["resolution"].step or 1)
        if self.resolution % step:
            raise ValueError(f"resolution 必须是 {step} 的倍数")
        return self


class GenerationCreate(BaseModel):
    upload_id: str | None = Field(default=None, description="为空 = 文生图（没有输入图）")
    source_upload_id: str | None = Field(
        default=None, description="upload_id 是标记过的副本时，对应的干净原图；用于把多个版本归到同一原图"
    )
    prompt: str = Field(min_length=1, max_length=4000)
    negative_prompt: str = Field(default="", max_length=4000)
    seed: int | None = Field(default=None, ge=0, le=int(_L["seed"].max), description="为空则由后端随机生成")
    steps: int = Field(default=_L["steps"].default, ge=int(_L["steps"].min), le=int(_L["steps"].max))
    cfg: float = Field(default=_L["cfg"].default, ge=_L["cfg"].min, le=_L["cfg"].max)
    denoise: float = Field(default=_L["denoise"].default, ge=_L["denoise"].min, le=_L["denoise"].max)
    resolution: int = Field(
        default=_L["resolution"].default, ge=int(_L["resolution"].min), le=int(_L["resolution"].max)
    )

    aspect_ratio: str | None = Field(default=None, description="仅文生图使用；为空则用默认比例")

    @model_validator(mode="after")
    def _check(self):
        if not self.prompt.strip():
            raise ValueError("提示词不能为空")
        if self.upload_id is None:
            if self.source_upload_id:
                raise ValueError("文生图不能指定 source_upload_id")
            self.aspect_ratio = self.aspect_ratio or DEFAULT_ASPECT_RATIO
            if self.aspect_ratio not in ASPECT_RATIOS:
                raise ValueError(f"aspect_ratio 必须是 {', '.join(ASPECT_RATIOS)} 之一")
        else:
            self.aspect_ratio = None  # the output size follows the input image
        step = int(_L["resolution"].step or 1)
        if self.resolution % step:
            raise ValueError(f"resolution 必须是 {step} 的倍数")
        return self


class RetryRequest(BaseModel):
    randomize_seed: bool = False


class ImageAssetOut(ORM):
    id: str
    task_id: str
    width: int
    height: int
    size_bytes: int
    format: str
    created_at: datetime
    url: str = ""
    thumbnail_url: str = ""


class GenerationOut(ORM):
    id: str
    prompt_id: str | None
    upload_id: str | None
    source_id: str | None
    prompt: str
    negative_prompt: str
    model: str
    generation_params: GenerationParams
    status: TaskStatus
    progress: float
    error_message: str | None
    is_public: bool
    published_at: datetime | None
    created_at: datetime
    started_at: datetime | None
    completed_at: datetime | None
    upload: UploadOut | None
    source: UploadOut | None
    images: list[ImageAssetOut]


class PublicUploadOut(BaseModel):
    """The clean original of a showcase case. No filename: it can carry personal information."""

    id: str
    width: int
    height: int
    url: str
    thumbnail_url: str


class PublicGenerationOut(BaseModel):
    id: str
    prompt: str
    negative_prompt: str
    model: str
    generation_params: GenerationParams
    published_at: datetime
    source: PublicUploadOut | None  # None for text-to-image cases: there is no original
    images: list[ImageAssetOut]


class PublishRequest(BaseModel):
    is_public: bool


class VersionGroupOut(BaseModel):
    source_id: str  # the group key: the original's id, or the task's own id for text-to-image
    source: UploadOut | None
    version_count: int
    succeeded_count: int
    latest: GenerationOut  # newest succeeded version if any, else newest task
    last_activity: datetime


class QueueStatus(BaseModel):
    waiting: int  # queued, not yet sent to ComfyUI
    running: int  # submitting / running / cancelling
    limit: int


class Page[T](BaseModel):
    items: list[T]
    total: int
    limit: int
    offset: int


# ---- settings --------------------------------------------------------------
class DefaultParams(BaseModel):
    steps: int = Field(default=_L["steps"].default, ge=int(_L["steps"].min), le=int(_L["steps"].max))
    cfg: float = Field(default=_L["cfg"].default, ge=_L["cfg"].min, le=_L["cfg"].max)
    denoise: float = Field(default=_L["denoise"].default, ge=_L["denoise"].min, le=_L["denoise"].max)
    resolution: int = Field(
        default=_L["resolution"].default, ge=int(_L["resolution"].min), le=int(_L["resolution"].max)
    )
    seed_mode: Literal["random", "fixed"] = "random"

    @model_validator(mode="after")
    def _step_multiple(self):
        step = int(_L["resolution"].step or 1)
        if self.resolution % step:
            raise ValueError(f"resolution 必须是 {step} 的倍数")
        return self


class SettingsOut(BaseModel):
    theme: Literal["light", "dark", "system"] = "system"
    default_params: DefaultParams = Field(default_factory=DefaultParams)


class SettingsUpdate(BaseModel):
    theme: Literal["light", "dark", "system"] | None = None
    default_params: DefaultParams | None = None
