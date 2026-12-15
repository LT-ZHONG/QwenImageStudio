"""Anonymous visitors: they can create freely, every result is published, and they have no private history."""
import httpx
import pytest
from starlette.testclient import TestClient

from app import main as app_main
from app.config import Settings
from tests.test_api import FakeComfy, ctx, finish, login, new_client, png_bytes, upload  # noqa: F401


def visitor(app) -> httpx.AsyncClient:
    """A fresh anonymous browser: no cookies."""
    return new_client(app)


async def guest_gen(c, prompt="guest prompt") -> dict:
    up = await upload(c)
    r = await c.post("/generations", json={"upload_id": up["id"], "prompt": prompt})
    assert r.status_code == 202, r.text
    return await finish(c, r.json()["id"])


# ---------------------------------------------------------------- creating without an account
async def test_visitor_can_create_repeatedly_and_every_result_is_published(ctx):
    _, app = ctx
    async with visitor(app) as v:
        first = await guest_gen(v, "first")
        second = await guest_gen(v, "second")  # no limit on how many times
        third = await guest_gen(v, "third")
        for t in (first, second, third):
            assert t["status"] == "succeeded" and t["is_public"] is True and t["images"]
        assert "qis_guest" in v.cookies

        async with new_client(app) as anon:  # all of them are on the public page, without owner details
            page = (await anon.get("/public/generations")).json()
            assert page["total"] == 3 and {i["prompt"] for i in page["items"]} == {"first", "second", "third"}
            assert "guest_id" not in str(page) and "user_id" not in str(page)
            assert (await anon.get(page["items"][0]["images"][0]["url"].removeprefix("/api/v1"))).status_code == 200
            assert (await anon.get(page["items"][0]["source"]["url"].removeprefix("/api/v1"))).status_code == 200


async def test_visitors_have_no_private_history(ctx):
    """The only thing a visitor can look up is a task they made, by id; there is no list of their works."""
    _, app = ctx
    async with visitor(app) as v:
        t = await guest_gen(v)
        assert (await v.get("/generations")).status_code == 401
        assert (await v.get("/generations/groups")).status_code == 401
        assert (await v.get("/assets")).status_code == 401
        assert (await v.get("/settings")).status_code == 401
        assert (await v.get(f"/generations/{t['id']}")).status_code == 200  # by id, to follow the running task


async def test_visitors_cannot_see_or_delete_each_others_tasks(ctx):
    _, app = ctx
    async with visitor(app) as a:
        t = await guest_gen(a)
        assert (await a.delete(f"/generations/{t['id']}")).status_code == 401  # public by design: only an admin removes it
        async with visitor(app) as b:
            assert (await b.get(f"/generations/{t['id']}")).status_code == 404
            assert (await b.post(f"/generations/{t['id']}/cancel")).status_code == 404
            await upload(b)
            r = await b.post("/generations", json={"upload_id": t["upload_id"], "prompt": "steal"})
            assert r.status_code == 404
        assert (await a.get(f"/generations/{t['id']}")).status_code == 200


async def test_retry_works_for_a_visitor(ctx):
    _, app = ctx
    async with visitor(app) as v:
        t = await guest_gen(v)
        r = await v.post(f"/generations/{t['id']}/retry")
        assert r.status_code == 202 and r.json()["is_public"] is True
        await finish(v, r.json()["id"])


async def test_signed_in_users_are_unaffected(ctx):
    c, _ = ctx  # alice
    await guest_gen(c, "one")
    await guest_gen(c, "two")
    assert (await c.get("/generations")).json()["total"] == 2  # their own history exists, unlike a visitor's


# ---------------------------------------------------------------- limits that remain
async def test_visitor_creation_can_be_switched_off(tmp_path, monkeypatch):
    monkeypatch.setattr(app_main, "ComfyUIClient", FakeComfy)
    app = app_main.create_app(Settings(storage_dir=tmp_path / "s", allow_guest_creation=False))
    async with app.router.lifespan_context(app), new_client(app) as v:
        r = await v.post("/uploads", files={"file": ("a.png", png_bytes(), "image/png")})
        assert r.status_code == 403


async def test_visitor_uploads_are_rate_limited(tmp_path, monkeypatch):
    monkeypatch.setattr(app_main, "ComfyUIClient", FakeComfy)
    app = app_main.create_app(Settings(storage_dir=tmp_path / "s", guest_uploads_per_hour=2))
    async with app.router.lifespan_context(app), new_client(app) as v:
        for _ in range(2):
            await upload(v)
        r = await v.post("/uploads", files={"file": ("a.png", png_bytes(), "image/png")})
        assert r.status_code == 429


async def test_one_visitor_cannot_fill_the_queue(tmp_path, monkeypatch):
    monkeypatch.setattr(app_main, "ComfyUIClient", FakeComfy)
    app = app_main.create_app(Settings(storage_dir=tmp_path / "s", max_active_tasks=5, max_active_per_user=1))
    async with app.router.lifespan_context(app), new_client(app) as a, new_client(app) as b:
        app.state.comfy.block.clear()  # the GPU job never finishes
        ua, ub = await upload(a), await upload(b)
        assert (await a.post("/generations", json={"upload_id": ua["id"], "prompt": "x"})).status_code == 202
        r = await a.post("/generations", json={"upload_id": ua["id"], "prompt": "x"})
        assert r.status_code == 429 and "你的" in r.json()["detail"]
        assert (await b.post("/generations", json={"upload_id": ub["id"], "prompt": "x"})).status_code == 202
        app.state.comfy.block.set()


# ---------------------------------------------------------------- guests vs. first-user claim
async def test_visitor_work_made_before_the_first_signup_is_not_claimed_by_it(tmp_path, monkeypatch):
    monkeypatch.setattr(app_main, "ComfyUIClient", FakeComfy)
    app = app_main.create_app(Settings(storage_dir=tmp_path / "s"))
    async with app.router.lifespan_context(app):
        async with new_client(app) as v:
            t = await guest_gen(v)  # nobody has registered yet
        async with new_client(app) as admin:
            await login(admin, "alice")
            assert (await admin.get("/generations")).json()["total"] == 0  # not swallowed into the admin's history
            assert (await admin.get(f"/generations/{t['id']}")).status_code == 404
            assert (await admin.get("/public/generations")).json()["total"] == 1  # still on the showcase


# ---------------------------------------------------------------- moderation
async def test_admin_can_unpublish_or_take_down_a_visitors_work(ctx):
    admin, app = ctx
    async with visitor(app) as v, new_client(app) as anon:
        t = await guest_gen(v)
        async with new_client(app) as bob:  # a plain user has no say
            await login(bob, "bob")
            assert (await bob.put(f"/admin/generations/{t['id']}/public", json={"is_public": False})).status_code == 403
            assert (await bob.delete(f"/admin/generations/{t['id']}")).status_code == 403

        r = await admin.put(f"/admin/generations/{t['id']}/public", json={"is_public": False})
        assert r.status_code == 200 and r.json()["is_public"] is False
        assert (await anon.get("/public/generations")).json()["total"] == 0
        assert (await v.get(f"/generations/{t['id']}")).status_code == 200  # still the visitor's own

        # the admin cannot *publish* someone else's task, only remove
        assert (await admin.put(f"/admin/generations/{t['id']}/public", json={"is_public": True})).status_code == 404


async def test_takedown_deletes_the_work_and_its_files(ctx):
    admin, app = ctx
    async with visitor(app) as v, new_client(app) as anon:
        t = await guest_gen(v)
        img = t["images"][0]["url"].removeprefix("/api/v1")
        assert (await anon.get(img)).status_code == 200

        assert (await admin.delete(f"/admin/generations/{t['id']}")).status_code == 204
        assert (await anon.get("/public/generations")).json()["total"] == 0
        assert (await anon.get(img)).status_code == 404
        assert (await v.get(f"/generations/{t['id']}")).status_code == 404


async def test_takedown_only_reaches_public_works(ctx):
    admin, app = ctx
    async with new_client(app) as bob:
        await login(bob, "bob")
        private = await finish(bob, (await bob.post(
            "/generations", json={"upload_id": (await upload(bob))["id"], "prompt": "mine"})).json()["id"])
    assert (await admin.delete(f"/admin/generations/{private['id']}")).status_code == 404  # not public -> untouchable
    assert (await admin.put(f"/admin/generations/{private['id']}/public", json={"is_public": False})).status_code == 404


def test_visitor_websocket_only_for_their_own_task(tmp_path, monkeypatch):
    from starlette.websockets import WebSocketDisconnect

    monkeypatch.setattr(app_main, "ComfyUIClient", FakeComfy)
    app = app_main.create_app(Settings(storage_dir=tmp_path / "s"))
    with TestClient(app, base_url="https://t") as a, TestClient(app, base_url="https://t") as b:
        up = a.post("/api/v1/uploads", files={"file": ("a.png", png_bytes(), "image/png")}).json()
        tid = a.post("/api/v1/generations", json={"upload_id": up["id"], "prompt": "x"}).json()["id"]
        url = f"/api/v1/ws/generations/{tid}"

        with a.websocket_connect(url, headers={"Cookie": f"qis_guest={a.cookies.get('qis_guest')}"}) as ws:
            assert ws.receive_json()["type"] == "task"
        with pytest.raises(WebSocketDisconnect) as e:  # no cookie at all
            with b.websocket_connect(url):
                pass
        assert e.value.code == 4401
        b.post("/api/v1/uploads", files={"file": ("a.png", png_bytes(), "image/png")})  # b becomes a visitor too
        with b.websocket_connect(url, headers={"Cookie": f"qis_guest={b.cookies.get('qis_guest')}"}) as ws:
            assert ws.receive_json()["type"] == "error"  # not theirs


# ---------------------------------------------------------------- the 2K option is for accounts only
async def test_visitors_cannot_use_the_2k_option(ctx):
    """A 4 MP render is much heavier on the shared GPU, so the largest resolution stays behind the login."""
    _, app = ctx
    async with visitor(app) as v:
        up = await upload(v)
        r = await v.post("/generations", json={"upload_id": up["id"], "prompt": "big", "resolution": 2048})
        assert r.status_code == 403 and "登录" in r.json()["detail"]
        # the ceiling the visitor's UI reads never offers it either
        assert (await v.get("/models")).json()["params"]["resolution"]["max"] == 1536
        # everything up to the cap still works
        r = await v.post("/generations", json={"upload_id": up["id"], "prompt": "ok", "resolution": 1536})
        assert r.status_code == 202
        assert (await finish(v, r.json()["id"]))["generation_params"]["resolution"] == 1536


async def test_the_guest_cap_is_configurable(ctx):
    _, app = ctx
    app.state.settings.guest_max_resolution = 2048
    async with visitor(app) as v:
        up = await upload(v)
        r = await v.post("/generations", json={"upload_id": up["id"], "prompt": "big", "resolution": 2048})
        assert r.status_code == 202


async def test_signed_in_users_may_use_the_2k_option(ctx):
    c, _ = ctx
    assert (await c.get("/models")).json()["params"]["resolution"]["max"] == 2048
    up = await upload(c)
    r = await c.post("/generations", json={"upload_id": up["id"], "prompt": "big", "resolution": 2048})
    assert r.status_code == 202
    t = await finish(c, r.json()["id"])
    assert t["generation_params"]["resolution"] == 2048


async def test_visitor_text_to_image_is_capped_and_published(ctx):
    c, app = ctx
    async with visitor(app) as v:
        too_big = await v.post("/generations", json={"prompt": "a cat", "resolution": 2048})
        assert too_big.status_code == 403  # the 2K ceiling applies without an input image too
        r = await v.post("/generations", json={"prompt": "a cat", "resolution": 1536, "aspect_ratio": "1:1"})
        assert r.status_code == 202, r.text
        t = await finish(v, r.json()["id"])
        assert t["is_public"] and t["source"] is None
        item = (await v.get(f"/public/generations/{t['id']}")).json()
        assert item["source"] is None and "guest_id" not in str(item)


async def test_visitor_text_to_image_shares_the_upload_rate_limit_and_the_off_switch(tmp_path, monkeypatch):
    monkeypatch.setattr(app_main, "ComfyUIClient", FakeComfy)
    app = app_main.create_app(Settings(storage_dir=tmp_path / "s", guest_uploads_per_hour=2))
    async with app.router.lifespan_context(app), new_client(app) as v:
        assert (await v.post("/generations", json={"prompt": "a"})).status_code == 202
        assert (await v.post("/generations", json={"prompt": "b"})).status_code == 202
        assert (await v.post("/generations", json={"prompt": "c"})).status_code == 429  # fresh cookies don't help
    off = app_main.create_app(Settings(storage_dir=tmp_path / "o", allow_guest_creation=False))
    async with off.router.lifespan_context(off), new_client(off) as v:
        assert (await v.post("/generations", json={"prompt": "a"})).status_code == 403


# ---------------------------------------------------------------- link-preview crawlers probe images with HEAD
async def test_published_image_answers_head_like_get_but_without_a_body(ctx):
    _, app = ctx
    async with visitor(app) as v:
        t = await guest_gen(v)
    url = t["images"][0]["url"].removeprefix("/api/v1")
    async with new_client(app) as anon:  # a crawler: no cookies
        got = await anon.get(url)
        head = await anon.head(url)
        assert head.status_code == 200 and got.status_code == 200
        assert head.headers["content-type"] == got.headers["content-type"] == "image/png"
        assert head.headers["content-length"] == got.headers["content-length"]
        assert head.content == b""


async def test_head_does_not_expose_private_images(ctx):
    c, app = ctx  # the admin's own, unpublished result
    up = await upload(c)
    r = await c.post("/generations", json={"upload_id": up["id"], "prompt": "private"})
    t = await finish(c, r.json()["id"])
    assert t["is_public"] is False
    url = t["images"][0]["url"].removeprefix("/api/v1")
    async with new_client(app) as anon:
        assert (await anon.head(url)).status_code == 404
        assert (await anon.get(url)).status_code == 404
    assert (await c.head(url)).status_code == 200
