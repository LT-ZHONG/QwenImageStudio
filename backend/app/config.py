from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="QIS_", env_file=".env", extra="ignore")

    comfyui_url: str = "http://127.0.0.1:8188"
    storage_dir: Path = BACKEND_DIR / "storage"
    database_path: Path | None = None  # default: <storage_dir>/qwen_studio.db
    mapping_file: Path = BACKEND_DIR / "workflow_mapping.json"
    t2i_mapping_file: Path = BACKEND_DIR / "workflow_mapping_t2i.json"  # used when a request has no input image
    max_active_tasks: int = 5  # queued + running tasks allowed at once; more are rejected with 429
    max_active_per_user: int = 3  # same, per user, so one account cannot fill the whole queue
    allow_registration: bool = True  # kill switch for open sign-up
    allow_guest_creation: bool = True  # anonymous visitors may create; their results are published automatically
    guest_max_resolution: int = 1536  # visitors cannot pick the 2K option (a 4 MP render costs far more VRAM)
    guest_uploads_per_hour: int = 8  # per IP, so visitors can't fill the disk with unused uploads
    max_upload_bytes: int = 20 * 1024 * 1024
    max_image_edge: int = 4096
    min_image_edge: int = 64
    thumbnail_edge: int = 512
    http_timeout: float = 30.0
    task_timeout: float = 3600.0
    poll_interval: float = 2.0
    frontend_dist: Path = BACKEND_DIR.parent / "frontend" / "dist"
    log_dir: Path | None = None  # default: <storage_dir>/logs
    log_level: str = "INFO"
    orphan_upload_hours: float = 24.0  # uploads never used by a task are removed after this long
    retention_hours: float = 24.0  # finished private tasks + images are deleted this long after completion; 0 = keep forever
    maintenance_interval_hours: float = 6.0
    analytics_retention_days: int = 365  # anonymous analytics events older than this are dropped; 0 = keep forever
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

    @property
    def logs_path(self) -> Path:
        return self.log_dir or (self.storage_dir / "logs")

    @property
    def db_file(self) -> Path:
        return self.database_path or (self.storage_dir / "qwen_studio.db")

    @property
    def db_url(self) -> str:
        return f"sqlite+aiosqlite:///{self.db_file}"

    @property
    def sync_db_url(self) -> str:
        return f"sqlite:///{self.db_file}"


def get_settings() -> Settings:
    return Settings()
