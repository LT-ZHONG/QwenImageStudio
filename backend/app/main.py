import asyncio
import logging
import uuid
from contextlib import asynccontextmanager

from alembic import command
from alembic.config import Config
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware

from app.api import assets, auth, generations, guest, public, settings as settings_api, system, uploads
from app.api.deps import origin_allowed
from app.config import BACKEND_DIR, Settings, get_settings
from app.db import make_engine, make_session_factory
from app.frontend import mount_frontend
from app.logging_setup import setup_logging
from app.models import AppSetting
from app.services.maintenance import maintenance_loop, retention_loop
from app.services.comfyui_client import ComfyUIClient
from app.services.hub import EventHub
from app.services.storage import Storage
from app.services.task_manager import TaskManager
from app.services.workflow_manager import WorkflowManager

log = logging.getLogger(__name__)


def _migrate(settings: Settings) -> None:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    cfg.set_main_option("sqlalchemy.url", settings.sync_db_url)
    command.upgrade(cfg, "head")


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    setup_logging(settings.logs_path, settings.log_level)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        storage = Storage(settings.storage_dir, settings.thumbnail_edge)
        await asyncio.to_thread(_migrate, settings)
        engine = make_engine(settings.db_url)
        sf = make_session_factory(engine)
        id_file = settings.storage_dir / "comfyui_client_id"
        if not id_file.exists():
            id_file.write_text(uuid.uuid4().hex)
        comfy = ComfyUIClient(
            settings.comfyui_url, settings.http_timeout, settings.poll_interval, client_id=id_file.read_text().strip()
        )
        hub = EventHub()
        workflows = WorkflowManager(settings.mapping_file)
        tasks = TaskManager(
            sf, comfy, workflows, storage, hub, settings.task_timeout, settings.max_active_tasks,
            settings.max_active_per_user, settings.guest_creations,
        )
        # Salt for hashing visitor IPs. Kept in the DB so the quota ledger stays valid.
        async with sf() as s:
            salt_row = await s.get(AppSetting, "guest_salt")
            if salt_row is None:
                salt_row = AppSetting(key="guest_salt", value=uuid.uuid4().hex)
                s.add(salt_row)
                await s.commit()
            guest_salt = str(salt_row.value)
        for name, value in dict(
            settings=settings, storage=storage, session_factory=sf, comfy=comfy,
            hub=hub, workflows=workflows, tasks=tasks, guest_salt=guest_salt,
            limiters=auth.make_limiters(settings.guest_uploads_per_hour),
        ).items():
            setattr(app.state, name, value)
        await tasks.start()
        maintenance = asyncio.create_task(
            maintenance_loop(sf, storage, settings.orphan_upload_hours, settings.maintenance_interval_hours),
            name="maintenance",
        )
        retention = asyncio.create_task(
            retention_loop(sf, storage, settings.retention_hours), name="retention"
        )
        log.info("Qwen Image Studio started (ComfyUI: %s, storage: %s)", settings.comfyui_url, settings.storage_dir)
        yield
        maintenance.cancel()
        retention.cancel()
        await asyncio.gather(maintenance, retention, return_exceptions=True)  # let them unwind before the engine closes
        await tasks.stop()
        await comfy.aclose()
        await engine.dispose()

    app = FastAPI(title="Qwen Image Studio", version="0.1.0", lifespan=lifespan)

    @app.middleware("http")
    async def same_origin_writes(request: Request, call_next):
        # Login is a cookie, so a foreign site must not be able to make the browser send writes.
        if request.method not in ("GET", "HEAD", "OPTIONS") and not origin_allowed(
            request.headers.get("origin"), request.headers.get("host"), settings.cors_origins
        ):
            return JSONResponse({"detail": "不允许的请求来源"}, status_code=403)
        return await call_next(request)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    for r in (
        system.router, auth.router, uploads.router, generations.router, assets.router, settings_api.router,
        public.router, public.admin_router, guest.router, generations.ws_router,
    ):
        app.include_router(r, prefix="/api/v1")
    if mount_frontend(app, settings.frontend_dist):
        log.info("serving frontend from %s", settings.frontend_dist)
    else:
        log.warning("frontend build not found at %s (API only; run `npm run build` in frontend/)", settings.frontend_dist)
    return app


app = create_app()
