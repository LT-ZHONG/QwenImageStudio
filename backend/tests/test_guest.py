"""Anonymous visitors: one free creation, published automatically, with admin moderation."""
import uuid

import httpx
import pytest
from sqlalchemy import update
from starlette.testclient import TestClient

from app import main as app_main
from app.config import Settings
from app.models import GenerationTask
from tests.test_api import FakeComfy, ctx, finish, login, new_client, png_bytes, upload  # noqa: F401


def visitor(app) -> httpx.AsyncClient:
    """A visitor on a different network: same app, fresh cookies, and an IP hash that doesn't match anyone's."""
    app.state.guest_salt = uuid.uuid4().hex  # the IP hash is salted, so a new salt == a new IP
    return new_client(app)


async def guest_gen(c, prompt="guest prompt") -> dict:
    up = await upload(c)
    r = await c.post("/generations", json={"upload_id": up["id"], "prompt": prompt})
    assert r.status_code == 202, r.text
    return await finish(c, r.json()["id"])


# ---------------------------------------------------------------- the free creation
async def test_visitor_creates_once_and_the_result_is_published(ctx):
    _, app = ctx
    async with visitor(app) as v:
        assert (await v.get("/guest/quota")).json() == {"enabled": True, "limit": 1, "used": 0, "exhausted": False}
        t = await guest_gen(v)
        assert t["status"] == "succeeded" and t["is_public"] is True and t["images"]
        assert "qis_guest" in v.cookies

        # published straight away, readable by anyone, without owner details
        async with new_client(app) as anon:
            page = (await anon.get("/public/generations")).json()
            assert page["total"] == 1 and page["items"][0]["prompt"] == "guest prompt"
            assert "guest_id" not in str(page) and "user_id" not in str(page)
            assert (await anon.get(page["items"][0]["images"][0]["url"].removeprefix("/api/v1"))).status_code == 200
            assert (await anon.get(page["items"][0]["source"]["url"].removeprefix("/api/v1"))).status_code == 200

        # ... and that was the one free try
        assert (await v.get("/guest/quota")).json()["exhausted"] is True
        up2 = await v.post("/uploads", files={"file": ("a.png", png_bytes(), "image/png")})
        assert up2.status_code == 403 and "一次" in up2.json()["detail"]
        r = await v.post(f"/generations/{t['id']}/retry")
        assert r.status_code == 403  # retrying is a second creation


async def test_clearing_cookies_does_not_grant_another_try(ctx):
    _, app = ctx
    async with visitor(app) as v:
        await guest_gen(v)
    async with new_client(app) as same_ip_no_cookie:  # same salt -> same IP hash, no cookie
        r = await same_ip_no_cookie.post("/uploads", files={"file": ("a.png", png_bytes(), "image/png")})
        assert r.status_code == 403


async def test_changing_ip_does_not_grant_another_try_either(ctx):
    _, app = ctx
    async with visitor(app) as v:
        await guest_gen(v)
        app.state.guest_salt = uuid.uuid4().hex  # "moved to another network", same browser cookie
        r = await v.post("/uploads", files={"file": ("a.png", png_bytes(), "image/png")})
        assert r.status_code == 403
    async with visitor(app) as stranger:  # a different person on a different network is fine
        assert (await stranger.get("/guest/quota")).json()["exhausted"] is False
        assert (await guest_gen(stranger, "second visitor"))["status"] == "succeeded"


async def test_a_failed_creation_is_refunded(ctx):
    _, app = ctx
    async with visitor(app) as v:
        t = await guest_gen(v)
        assert (await v.get("/guest/quota")).json()["exhausted"] is True
        async with app.state.session_factory() as s:  # as if the GPU job had failed
            await s.execute(update(GenerationTask).where(GenerationTask.id == t["id"]).values(status="failed"))
            await s.commit()
        assert (await v.get("/guest/quota")).json()["exhausted"] is False


async def test_visitors_cannot_see_or_delete_each_others_tasks(ctx):
    _, app = ctx
    async with visitor(app) as a:
        t = await guest_gen(a)
        assert (await a.delete(f"/generations/{t['id']}")).status_code == 401  # their creation is public by design
        async with visitor(app) as b:
            assert (await b.get(f"/generations/{t['id']}")).status_code == 404
            assert (await b.post(f"/generations/{t['id']}/cancel")).status_code == 404
            up = await upload(b)
            r = await b.post("/generations", json={"upload_id": t["upload_id"], "prompt": "steal"})
            assert r.status_code == 404 and up["id"] != t["upload_id"]
        assert (await a.get(f"/generations/{t['id']}")).status_code == 200


async def test_visitor_can_be_switched_off(tmp_path, monkeypatch):
    monkeypatch.setattr(app_main, "ComfyUIClient", FakeComfy)
    app = app_main.create_app(Settings(storage_dir=tmp_path / "s", guest_creations=0))
    async with app.router.lifespan_context(app), new_client(app) as v:
        assert (await v.get("/guest/quota")).json()["enabled"] is False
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


async def test_signed_in_users_are_not_held_to_the_visitor_quota(ctx):
    c, _ = ctx  # alice
    await guest_gen(c, "one")
    await guest_gen(c, "two")  # no 403: the quota is for anonymous visitors only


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
async def test_admin_can_unpublish_or_take_down_a_visitors_case(ctx):
    admin, app = ctx
    async with visitor(app) as v, new_client(app) as anon:
        t = await guest_gen(v)
        # a plain user has no say
        async with new_client(app) as bob:
            await login(bob, "bob")
            assert (await bob.put(f"/admin/generations/{t['id']}/public", json={"is_public": False})).status_code == 403
            assert (await bob.delete(f"/admin/generations/{t['id']}")).status_code == 403

        r = await admin.put(f"/admin/generations/{t['id']}/public", json={"is_public": False})
        assert r.status_code == 200 and r.json()["is_public"] is False
        assert (await anon.get("/public/generations")).json()["total"] == 0
        assert (await v.get(f"/generations/{t['id']}")).status_code == 200  # still the visitor's own

        # the admin cannot *publish* someone else's task, only remove
        assert (await admin.put(f"/admin/generations/{t['id']}/public", json={"is_public": True})).status_code == 404


async def test_takedown_deletes_the_case_but_the_free_try_stays_spent(ctx):
    admin, app = ctx
    async with visitor(app) as v, new_client(app) as anon:
        t = await guest_gen(v)
        img = t["images"][0]["url"].removeprefix("/api/v1")
        assert (await anon.get(img)).status_code == 200

        assert (await admin.delete(f"/admin/generations/{t['id']}")).status_code == 204
        assert (await anon.get("/public/generations")).json()["total"] == 0
        assert (await anon.get(img)).status_code == 404
        assert (await v.get(f"/generations/{t['id']}")).status_code == 404

        assert (await v.get("/guest/quota")).json()["exhausted"] is True  # deleting does not refund
        r = await v.post("/uploads", files={"file": ("a.png", png_bytes(), "image/png")})
        assert r.status_code == 403


async def test_takedown_only_reaches_public_cases(ctx):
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
        app.state.guest_salt = uuid.uuid4().hex  # b is on another network (a's free try is already spent)
        b.post("/api/v1/uploads", files={"file": ("a.png", png_bytes(), "image/png")})  # b becomes a visitor too
        with b.websocket_connect(url, headers={"Cookie": f"qis_guest={b.cookies.get('qis_guest')}"}) as ws:
            assert ws.receive_json()["type"] == "error"  # not theirs
