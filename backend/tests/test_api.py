"""Offline API tests: the real app with a fake ComfyUI client."""
import asyncio
import io

import httpx
import pytest
from PIL import Image

from app import main as app_main
from app.config import Settings
from app.services.comfyui_client import PromptResult


def png_bytes(size=(128, 96), color=(10, 120, 200)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, "PNG")
    return buf.getvalue()


class FakeComfy:
    def __init__(self, *a, **kw):
        self.base_url = "http://fake"
        self.submitted: list[dict] = []
        self.block = asyncio.Event()
        self.block.set()

    async def aclose(self): ...
    async def system_stats(self): return {"system": {"comfyui_version": "fake"}}
    async def upload_image(self, filename, data, mime): return f"comfy_{filename}"

    async def queue_prompt(self, workflow):
        self.submitted.append(workflow)
        return f"prompt-{len(self.submitted)}"

    async def wait_for_prompt(self, prompt_id, on_progress=None, timeout=0):
        if on_progress:
            await on_progress(5, 10, "483")
        await self.block.wait()
        if self.cancelled:
            return PromptResult("interrupted")
        return PromptResult("success", outputs={"461": {"images": [{"filename": "o.png", "subfolder": "", "type": "output"}]}})

    cancelled = False

    async def view(self, filename, subfolder="", type_="output"): return png_bytes((256, 192))

    async def cancel_prompt(self, prompt_id):
        self.cancelled = True
        self.block.set()
        return "interrupted"


async def login(c, name="alice", password="correct horse") -> dict:
    """Sign in as `name`, registering first if needed. The client keeps the session cookie."""
    r = await c.post("/auth/register", json={"username": name, "password": password})
    if r.status_code == 409:
        r = await c.post("/auth/login", json={"username": name, "password": password})
    assert r.status_code in (200, 201), r.text
    return r.json()


def new_client(app) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://t/api/v1")


@pytest.fixture
async def ctx(tmp_path, monkeypatch):
    monkeypatch.setattr(app_main, "ComfyUIClient", FakeComfy)
    app = app_main.create_app(Settings(storage_dir=tmp_path / "storage"))
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="https://t/api/v1") as c:
            await login(c)  # the first account is the admin
            yield c, app


async def upload(c) -> dict:
    r = await c.post("/uploads", files={"file": ("a.png", png_bytes(), "image/png")})
    assert r.status_code == 201, r.text
    return r.json()


async def finish(c, task_id, want="succeeded") -> dict:
    for _ in range(100):
        t = (await c.get(f"/generations/{task_id}")).json()
        if t["status"] == want:
            return t
        await asyncio.sleep(0.05)
    raise AssertionError(f"task stuck in {t['status']}")


async def test_full_flow_and_workflow_injection(ctx):
    c, app = ctx
    up = await upload(c)
    assert up["width"] == 128
    assert (await c.get(up["thumbnail_url"].removeprefix("/api/v1"))).headers["content-type"] == "image/webp"
    r = await c.post("/generations", json={"upload_id": up["id"], "prompt": "hello", "seed": 42, "steps": 10})
    assert r.status_code == 202
    task = await finish(c, r.json()["id"])
    assert task["generation_params"]["seed"] == 42 and len(task["images"]) == 1
    wf = app.state.comfy.submitted[0]
    assert wf["486"]["inputs"]["prompt"] == "hello" and wf["483"]["inputs"]["steps"] == 10
    assert wf["470"]["inputs"]["image"].startswith("comfy_qis_")  # server-generated name
    img = task["images"][0]
    assert (await c.get(img["url"].removeprefix("/api/v1"))).status_code == 200
    assert (await c.get(img["thumbnail_url"].removeprefix("/api/v1"))).headers["content-type"] == "image/webp"


async def test_upload_validation(ctx):
    c, _ = ctx
    assert (await c.post("/uploads", files={"file": ("a.png", b"not an image", "image/png")})).status_code == 400
    tiny = io.BytesIO()
    Image.new("RGB", (16, 16)).save(tiny, "PNG")
    assert (await c.post("/uploads", files={"file": ("a.png", tiny.getvalue(), "image/png")})).status_code == 422
    gif = io.BytesIO()
    Image.new("RGB", (128, 128)).save(gif, "GIF")
    assert (await c.post("/uploads", files={"file": ("a.gif", gif.getvalue(), "image/gif")})).status_code == 415


async def test_upload_accepts_iphone_mpo_jpeg(ctx):
    """iPhone JPEGs carry extra pictures (depth/gain map); Pillow reports them as MPO, not JPEG."""
    c, _ = ctx
    a, b = Image.new("RGB", (128, 96), (10, 120, 200)), Image.new("RGB", (128, 96), (200, 120, 10))
    buf = io.BytesIO()
    a.save(buf, "MPO", save_all=True, append_images=[b])
    r = await c.post("/uploads", files={"file": ("IMG_0001.JPG", buf.getvalue(), "image/jpeg")})
    assert r.status_code == 201, r.text
    assert r.json()["mime_type"] == "image/jpeg"


async def test_search_filter_and_delete(ctx):
    c, app = ctx
    up = await upload(c)
    ids = []
    for prompt in ("remove the cat", "make it night"):
        r = await c.post("/generations", json={"upload_id": up["id"], "prompt": prompt})
        ids.append(r.json()["id"])
        await finish(c, ids[-1])
    page = (await c.get("/generations", params={"q": "cat"})).json()
    assert page["total"] == 1 and page["items"][0]["id"] == ids[0]
    assert (await c.get("/generations", params={"status": "failed"})).json()["total"] == 0
    assert (await c.get("/generations")).json()["total"] == 2

    storage = app.state.storage
    img_path = next(storage.root.glob("images/*/*/*.png"))
    assert img_path.exists()
    assert (await c.delete(f"/generations/{ids[0]}")).status_code == 204
    assert (await c.get(f"/generations/{ids[0]}")).status_code == 404
    assert (await c.get(f"/uploads/{up['id']}")).status_code == 200  # still used by the other task
    assert (await c.delete(f"/generations/{ids[1]}")).status_code == 204
    assert (await c.get(f"/uploads/{up['id']}")).status_code == 404  # orphan input removed
    assert not list(storage.root.glob("images/*/*/*")) and not list(storage.root.glob("input/*"))
    assert not list(storage.root.glob("thumbnails/*/*/*"))


async def test_cannot_delete_running_task_but_can_cancel(ctx):
    c, app = ctx
    app.state.comfy.block.clear()
    up = await upload(c)
    tid = (await c.post("/generations", json={"upload_id": up["id"], "prompt": "x"})).json()["id"]
    await asyncio.sleep(0.3)
    assert (await c.delete(f"/generations/{tid}")).status_code == 409
    await c.post(f"/generations/{tid}/cancel")
    assert (await finish(c, tid, "cancelled"))["status"] == "cancelled"
    assert (await c.delete(f"/generations/{tid}")).status_code == 204


async def test_settings_roundtrip_and_validation(ctx):
    c, _ = ctx
    assert (await c.get("/settings")).json()["theme"] == "system"
    r = await c.put("/settings", json={"theme": "dark", "default_params": {"steps": 30, "resolution": 1280}})
    assert r.status_code == 200
    got = (await c.get("/settings")).json()
    assert got["theme"] == "dark" and got["default_params"]["steps"] == 30
    assert (await c.put("/settings", json={"theme": "light"})).json()["default_params"]["steps"] == 30  # partial update
    assert (await c.put("/settings", json={"default_params": {"steps": 999}})).status_code == 422


async def test_queue_limit_returns_429_and_frees_up(tmp_path, monkeypatch):
    monkeypatch.setattr(app_main, "ComfyUIClient", FakeComfy)
    app = app_main.create_app(Settings(storage_dir=tmp_path / "storage", max_active_tasks=2))
    async with app.router.lifespan_context(app):
        app.state.comfy.block.clear()
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://t/api/v1") as c:
            await login(c)
            up = await upload(c)
            body = {"upload_id": up["id"], "prompt": "x"}
            ids = [(await c.post("/generations", json=body)).json()["id"] for _ in range(2)]
            r = await c.post("/generations", json=body)
            assert r.status_code == 429 and r.headers["retry-after"] == "30" and "上限" in r.json()["detail"]
            await asyncio.sleep(0.2)
            await c.post(f"/generations/{ids[0]}/cancel")
            await finish(c, ids[0], "cancelled")
            app.state.comfy.block.clear()  # the fake's cancel releases every waiter; hold new ones again
            app.state.comfy.cancelled = False
            await asyncio.sleep(0.3)
            assert (await c.post("/generations", json=body)).status_code == 202  # slot freed
            while (await c.post("/generations", json=body)).status_code == 202:
                pass  # fill every remaining slot
            assert (await c.post(f"/generations/{ids[0]}/retry")).status_code == 429  # retry is limited too
            n = (await c.get("/generations")).json()["total"]
            assert (await c.post("/generations", json=body)).status_code == 429
            assert (await c.get("/generations")).json()["total"] == n  # rejected request left no row


async def test_queue_status_counts(ctx):
    c, app = ctx
    assert (await c.get("/generations/queue")).json() == {"waiting": 0, "running": 0, "limit": 5}
    app.state.comfy.block.clear()
    up = await upload(c)
    for _ in range(3):
        await c.post("/generations", json={"upload_id": up["id"], "prompt": "x"})
    await asyncio.sleep(0.3)
    assert (await c.get("/generations/queue")).json() == {"waiting": 2, "running": 1, "limit": 5}


# ---------------------------------------------------------------- version history
async def _gen(c, up, prompt, source=None, **extra):
    body = {"upload_id": up["id"], "prompt": prompt, **extra}
    if source:
        body["source_upload_id"] = source["id"]
    r = await c.post("/generations", json=body)
    assert r.status_code == 202, r.text
    return await finish(c, r.json()["id"])


async def test_versions_group_by_original(ctx):
    c, _ = ctx
    orig = await upload(c)
    # same input reused -> same group; two marked copies of the same original -> same group
    a = await _gen(c, orig, "v1")
    b = await _gen(c, orig, "v2")
    m1, m2 = await upload(c), await upload(c)
    d = await _gen(c, m1, "v3", source=orig)
    e = await _gen(c, m2, "v4", source=orig)
    other = await upload(c)
    f = await _gen(c, other, "unrelated")

    assert a["source_id"] == b["source_id"] == d["source_id"] == e["source_id"] == orig["id"]
    assert d["upload_id"] == m1["id"] and d["source"]["id"] == orig["id"]
    assert f["source_id"] == other["id"]  # a different upload is a different group

    page = (await c.get("/generations", params={"source_id": orig["id"]})).json()
    assert page["total"] == 4 and {t["prompt"] for t in page["items"]} == {"v1", "v2", "v3", "v4"}

    groups = (await c.get("/generations/groups")).json()
    assert groups["total"] == 2
    g = next(x for x in groups["items"] if x["source_id"] == orig["id"])
    assert g["version_count"] == 4 and g["succeeded_count"] == 4 and g["latest"]["prompt"] == "v4"
    assert groups["items"][0]["source_id"] == other["id"]  # most recently active group first

    # a search matches a group if any version matches, but the group still reports all versions
    hit = (await c.get("/generations/groups", params={"q": "v2"})).json()
    assert hit["total"] == 1 and hit["items"][0]["version_count"] == 4


async def test_unknown_source_upload_is_rejected(ctx):
    c, _ = ctx
    up = await upload(c)
    r = await c.post("/generations", json={"upload_id": up["id"], "source_upload_id": "nope", "prompt": "x"})
    assert r.status_code == 404


async def test_retry_keeps_the_version_group(ctx):
    c, _ = ctx
    orig, marked = await upload(c), await upload(c)
    t = await _gen(c, marked, "again", source=orig)
    r = await c.post(f"/generations/{t['id']}/retry")
    assert r.status_code == 202 and r.json()["source_id"] == orig["id"]


async def test_original_is_kept_until_the_last_version_is_deleted(ctx):
    c, app = ctx
    orig, m1, m2 = await upload(c), await upload(c), await upload(c)
    t1 = await _gen(c, m1, "one", source=orig)
    t2 = await _gen(c, m2, "two", source=orig)
    st = app.state.storage
    # the clean original is never a task input, yet it must be protected from direct deletion
    assert (await c.delete(f"/uploads/{orig['id']}")).status_code == 409

    assert (await c.delete(f"/generations/{t1['id']}")).status_code == 204
    assert (await c.get(f"/uploads/{m1['id']}")).status_code == 404  # its marked copy goes with it
    assert (await c.get(f"/uploads/{orig['id']}")).status_code == 200  # original still needed by t2
    assert (await c.get(f"/generations/{t2['id']}")).json()["source"]["id"] == orig["id"]

    assert (await c.delete(f"/generations/{t2['id']}")).status_code == 204
    assert (await c.get(f"/uploads/{orig['id']}")).status_code == 404
    assert (await c.get(f"/uploads/{m2['id']}")).status_code == 404
    assert not list(st.root.glob("input/*"))


async def test_cleanup_never_removes_an_original_that_has_versions(ctx):
    from datetime import UTC, datetime, timedelta

    from app.models import UploadAsset
    from app.services.maintenance import cleanup_orphan_uploads

    c, app = ctx
    orig, marked, stray = await upload(c), await upload(c), await upload(c)
    await _gen(c, marked, "x", source=orig)
    sf = app.state.session_factory
    async with sf() as s:
        for u in (orig, marked, stray):
            row = await s.get(UploadAsset, u["id"])
            row.created_at = datetime.now(UTC) - timedelta(hours=48)
        await s.commit()
    assert await cleanup_orphan_uploads(sf, app.state.storage, older_than_hours=24) == 1  # only the stray one
    assert (await c.get(f"/uploads/{orig['id']}")).status_code == 200
    assert (await c.get(f"/uploads/{stray['id']}")).status_code == 404


# ---------------------------------------------------------------- text-to-image (no input image)
async def test_text_to_image_uses_the_t2i_workflow(ctx):
    c, app = ctx
    r = await c.post(
        "/generations",
        json={"prompt": "a red fox", "seed": 5, "steps": 12, "resolution": 1536, "aspect_ratio": "16:9", "denoise": 0.3},
    )
    assert r.status_code == 202, r.text
    task = await finish(c, r.json()["id"])
    assert task["upload"] is None and task["source"] is None and task["source_id"] is None
    p = task["generation_params"]
    assert p["aspect_ratio"] == "16:9" and p["denoise"] == 1.0  # denoise is not a text-to-image knob
    wf = app.state.comfy.submitted[0]
    assert wf["471"]["inputs"]["prompt"] == "a red fox" and wf["476"]["inputs"]["steps"] == 12
    assert wf["13"]["inputs"]["aspect_ratio"] == "16:9 (Widescreen)"
    assert wf["13"]["inputs"]["megapixels"] == 2.25  # 1536² px
    assert "470" in wf and wf["470"]["class_type"] == "UNETLoader"  # the t2i graph, not the i2i one
    assert len(task["images"]) == 1


async def test_text_to_image_defaults_and_validation(ctx):
    c, app = ctx
    r = await c.post("/generations", json={"prompt": "x"})
    assert r.status_code == 202
    assert r.json()["generation_params"]["aspect_ratio"] == "9:16"
    assert (await c.post("/generations", json={"prompt": "x", "aspect_ratio": "5:7"})).status_code == 422
    up = await upload(c)
    assert (await c.post("/generations", json={"prompt": "x", "source_upload_id": up["id"]})).status_code == 422
    # an input image wins: the aspect ratio is ignored and the i2i workflow runs
    r = await c.post("/generations", json={"upload_id": up["id"], "prompt": "x", "aspect_ratio": "1:1"})
    assert r.json()["generation_params"]["aspect_ratio"] is None
    r = await c.get("/models")
    assert "16:9" in r.json()["aspect_ratios"] and r.json()["default_aspect_ratio"] == "9:16"


async def test_text_to_image_history_retry_and_delete(ctx):
    c, _ = ctx
    a = (await c.post("/generations", json={"prompt": "one", "aspect_ratio": "1:1"})).json()
    b = (await c.post("/generations", json={"prompt": "two"})).json()
    await finish(c, a["id"])
    await finish(c, b["id"])
    groups = (await c.get("/generations/groups")).json()
    assert groups["total"] == 2  # every text-to-image task is its own group
    assert {g["source_id"] for g in groups["items"]} == {a["id"], b["id"]}
    assert all(g["source"] is None for g in groups["items"])
    assert (await c.get("/generations/groups", params={"q": "one"})).json()["total"] == 1
    by_key = (await c.get("/generations", params={"source_id": a["id"]})).json()
    assert [t["id"] for t in by_key["items"]] == [a["id"]]
    r = await c.post(f"/generations/{a['id']}/retry")
    assert r.status_code == 202 and r.json()["generation_params"]["aspect_ratio"] == "1:1"
    assert r.json()["upload_id"] is None
    await finish(c, r.json()["id"])
    assert (await c.delete(f"/generations/{a['id']}")).status_code == 204


async def test_text_to_image_does_not_break_orphan_cleanup_or_showcase(ctx):
    """A NULL upload_id in the 'used' set must not stop stray uploads from being cleaned (NOT IN + NULL)."""
    from datetime import UTC, datetime, timedelta

    from app.models import UploadAsset
    from app.services.maintenance import cleanup_orphan_uploads

    c, app = ctx
    t = (await c.post("/generations", json={"prompt": "no image"})).json()
    await finish(c, t["id"])
    stray = await upload(c)
    sf = app.state.session_factory
    async with sf() as s:
        (await s.get(UploadAsset, stray["id"])).created_at = datetime.now(UTC) - timedelta(hours=48)
        await s.commit()
    assert await cleanup_orphan_uploads(sf, app.state.storage, older_than_hours=24) == 1
    assert (await c.put(f"/admin/generations/{t['id']}/public", json={"is_public": True})).status_code == 200
    item = (await c.get(f"/public/generations/{t['id']}")).json()
    assert item["source"] is None and len(item["images"]) == 1
