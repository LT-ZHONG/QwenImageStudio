"""Accounts, ownership isolation and the public showcase (anonymous / owner / other user / admin)."""
import httpx
import pytest
from starlette.testclient import TestClient

from app import main as app_main
from app.config import Settings
from app.models import GenerationTask, UploadAsset
from tests.test_api import FakeComfy, ctx, finish, login, new_client, png_bytes, upload  # noqa: F401


async def gen(c, up, prompt="a prompt", **extra) -> dict:
    r = await c.post("/generations", json={"upload_id": up["id"], "prompt": prompt, **extra})
    assert r.status_code == 202, r.text
    return await finish(c, r.json()["id"])


# ---------------------------------------------------------------- sign-up / sign-in
async def test_visitor_state_and_first_user_is_admin(ctx):
    c, app = ctx  # alice registered first
    assert (await c.get("/auth/me")).json()["role"] == "admin"
    async with new_client(app) as anon:
        assert (await anon.get("/auth/me")).json() is None
        bob = await login(anon, "bob")
        assert bob["role"] == "user" and "password" not in str(bob)


async def test_credentials_validation_and_unique_username(ctx):
    c, app = ctx
    async with new_client(app) as x:
        for bad in ({"username": "ab", "password": "longenough1"}, {"username": "bob", "password": "short"},
                    {"username": "b o b", "password": "longenough1"}):
            assert (await x.post("/auth/register", json=bad)).status_code == 422
        assert (await x.post("/auth/register", json={"username": "ALICE", "password": "longenough1"})).status_code == 409


async def test_login_errors_are_indistinguishable_and_rate_limited(ctx):
    c, app = ctx
    async with new_client(app) as x:
        wrong = await x.post("/auth/login", json={"username": "alice", "password": "not the one"})
        ghost = await x.post("/auth/login", json={"username": "nobody", "password": "not the one"})
        assert wrong.status_code == ghost.status_code == 401 and wrong.json() == ghost.json()
        for _ in range(7):
            await x.post("/auth/login", json={"username": "alice", "password": "not the one"})
        # locked out, even for the right password
        assert (await x.post("/auth/login", json={"username": "alice", "password": "correct horse"})).status_code == 429


async def test_logout_invalidates_the_session_server_side(ctx):
    c, app = ctx
    token = c.cookies.get("qis_session")
    assert (await c.post("/auth/logout")).status_code == 204
    assert (await c.get("/generations")).status_code == 401
    async with new_client(app) as x:  # replaying the old cookie must not work
        x.cookies.set("qis_session", token)
        assert (await x.get("/generations")).status_code == 401


async def test_registration_can_be_switched_off(tmp_path, monkeypatch):
    monkeypatch.setattr(app_main, "ComfyUIClient", FakeComfy)
    app = app_main.create_app(Settings(storage_dir=tmp_path / "s", allow_registration=False))
    async with app.router.lifespan_context(app), new_client(app) as c:
        r = await c.post("/auth/register", json={"username": "alice", "password": "longenough1"})
        assert r.status_code == 403


async def test_legacy_rows_are_claimed_by_the_first_user_only(tmp_path, monkeypatch):
    monkeypatch.setattr(app_main, "ComfyUIClient", FakeComfy)
    app = app_main.create_app(Settings(storage_dir=tmp_path / "s"))
    async with app.router.lifespan_context(app):
        async with app.state.session_factory() as s:  # as left behind by a pre-accounts install
            u = UploadAsset(storage_key="input/x.png", original_name="x.png", mime_type="image/png",
                            size_bytes=1, width=64, height=64, comfy_filename="x")
            s.add(u)
            await s.flush()
            s.add(GenerationTask(upload_id=u.id, source_id=u.id, prompt="old", model="m",
                              generation_params={"seed": 1, "steps": 8, "cfg": 1.0, "denoise": 1.0, "resolution": 1024}))
            await s.commit()
        async with new_client(app) as a, new_client(app) as b:
            await login(a, "alice")
            await login(b, "bob")
            assert (await a.get("/generations")).json()["total"] == 1
            assert (await b.get("/generations")).json()["total"] == 0


# ---------------------------------------------------------------- everything private needs a login
@pytest.mark.parametrize("method,path", [
    ("GET", "/generations"), ("GET", "/generations/groups"), ("DELETE", "/generations/x"),
    ("GET", "/assets"), ("DELETE", "/assets/x"), ("GET", "/settings"), ("PUT", "/settings"),
    ("PUT", "/admin/generations/x/public"), ("DELETE", "/admin/generations/x"),
])
async def test_anonymous_is_rejected(ctx, method, path):
    _, app = ctx
    async with new_client(app) as anon:
        r = await anon.request(method, path, json={} if method in ("POST", "PUT") else None)
        assert r.status_code == 401, (method, path, r.status_code)


@pytest.mark.parametrize("method,path", [
    ("GET", "/generations/x"), ("POST", "/generations/x/cancel"), ("POST", "/generations/x/retry"),
    ("GET", "/uploads/x"), ("GET", "/uploads/x/file"), ("DELETE", "/uploads/x"),
])
async def test_visitors_only_reach_what_they_own(ctx, method, path):
    """Visitors may use the create flow, so these don't say 'sign in' - they just find nothing that is theirs."""
    _, app = ctx
    async with new_client(app) as anon:
        assert (await anon.request(method, path)).status_code == 404


# ---------------------------------------------------------------- isolation between users
async def test_users_cannot_touch_each_others_data(ctx):
    a, app = ctx
    up = await upload(a)
    t = await gen(a, up)
    img = t["images"][0]
    async with new_client(app) as b:
        await login(b, "bob")
        assert (await b.get("/generations")).json()["total"] == 0
        assert (await b.get("/generations/groups")).json()["total"] == 0
        assert (await b.get("/assets")).json()["total"] == 0
        for method, path in [
            ("GET", f"/generations/{t['id']}"), ("POST", f"/generations/{t['id']}/cancel"),
            ("POST", f"/generations/{t['id']}/retry"), ("DELETE", f"/generations/{t['id']}"),
            ("GET", f"/uploads/{up['id']}"), ("GET", f"/uploads/{up['id']}/file"),
            ("GET", f"/uploads/{up['id']}/thumbnail"), ("DELETE", f"/uploads/{up['id']}"),
            ("GET", f"/assets/{img['id']}/file"), ("GET", f"/assets/{img['id']}/thumbnail"),
            ("DELETE", f"/assets/{img['id']}"),
        ]:
            r = await b.request(method, path)
            assert r.status_code == 404, (method, path, r.status_code)  # 404, not 403: ids can't be probed
        # cannot build a generation on someone else's upload
        r = await b.post("/generations", json={"upload_id": up["id"], "prompt": "steal"})
        assert r.status_code == 404
    assert (await a.get(f"/generations/{t['id']}")).status_code == 200  # untouched by bob's attempts
    assert (await a.get(img["url"].removeprefix("/api/v1"))).status_code == 200


async def test_settings_are_per_user(ctx):
    a, app = ctx
    await a.put("/settings", json={"theme": "dark"})
    async with new_client(app) as b:
        await login(b, "bob")
        assert (await b.get("/settings")).json()["theme"] == "system"
        assert (await a.get("/settings")).json()["theme"] == "dark"


async def test_per_user_queue_limit_leaves_room_for_others(tmp_path, monkeypatch):
    monkeypatch.setattr(app_main, "ComfyUIClient", FakeComfy)
    app = app_main.create_app(Settings(storage_dir=tmp_path / "s", max_active_tasks=5, max_active_per_user=1))
    async with app.router.lifespan_context(app), new_client(app) as a, new_client(app) as b:
        await login(a, "alice")
        await login(b, "bob")
        app.state.comfy.block.clear()
        ua, ub = await upload(a), await upload(b)
        assert (await a.post("/generations", json={"upload_id": ua["id"], "prompt": "x"})).status_code == 202
        r = await a.post("/generations", json={"upload_id": ua["id"], "prompt": "x"})
        assert r.status_code == 429 and "你的" in r.json()["detail"]
        assert (await b.post("/generations", json={"upload_id": ub["id"], "prompt": "x"})).status_code == 202
        app.state.comfy.block.set()


# ---------------------------------------------------------------- public showcase
async def test_only_admin_can_publish_and_only_own_finished_tasks(ctx):
    a, app = ctx  # alice = admin
    t = await gen(a, await upload(a))
    async with new_client(app) as b:
        await login(b, "bob")
        bt = await gen(b, await upload(b))
        assert (await b.put(f"/admin/generations/{bt['id']}/public", json={"is_public": True})).status_code == 403
    # admin cannot publish another user's task (404, as if it didn't exist)
    assert (await a.put(f"/admin/generations/{bt['id']}/public", json={"is_public": True})).status_code == 404
    r = await a.put(f"/admin/generations/{t['id']}/public", json={"is_public": True})
    assert r.status_code == 200 and r.json()["is_public"] and r.json()["published_at"]
    assert (await a.get("/public/generations")).json()["total"] == 1


async def test_unfinished_task_cannot_be_published(ctx):
    a, app = ctx
    app.state.comfy.block.clear()
    up = await upload(a)
    r = await a.post("/generations", json={"upload_id": up["id"], "prompt": "x"})
    r = await a.put(f"/admin/generations/{r.json()['id']}/public", json={"is_public": True})
    assert r.status_code == 409
    app.state.comfy.block.set()


async def test_anonymous_sees_only_the_curated_cases_and_only_safe_fields(ctx):
    a, app = ctx
    original = await upload(a)
    marked = await upload(a)  # stands in for a marked-up (mask) copy of the original
    shown = await gen(a, marked, "show me", source_upload_id=original["id"])
    hidden = await gen(a, await upload(a), "keep private")
    await a.put(f"/admin/generations/{shown['id']}/public", json={"is_public": True})

    async with new_client(app) as anon:
        page = (await anon.get("/public/generations")).json()
        assert page["total"] == 1
        case = page["items"][0]
        assert case["prompt"] == "show me" and case["negative_prompt"] == ""  # full prompt is shown
        assert case["source"]["id"] == original["id"]  # ...with the clean original
        flat = str(case)
        for leaked in ("user_id", "original_name", "upload_id", marked["id"], "alice"):
            assert leaked not in flat, leaked
        assert (await anon.get(f"/public/generations/{shown['id']}")).status_code == 200
        assert (await anon.get(f"/public/generations/{hidden['id']}")).status_code == 404
        assert (await anon.get("/public/generations", params={"q": "private"})).json()["total"] == 0
        # files of the showcase case: result + original are open, everything else stays closed
        assert (await anon.get(case["images"][0]["url"].removeprefix("/api/v1"))).status_code == 200
        assert (await anon.get(case["images"][0]["thumbnail_url"].removeprefix("/api/v1"))).status_code == 200
        assert (await anon.get(case["source"]["url"].removeprefix("/api/v1"))).status_code == 200
        assert (await anon.get(case["source"]["thumbnail_url"].removeprefix("/api/v1"))).status_code == 200
        assert (await anon.get(f"/uploads/{marked['id']}/file")).status_code == 404  # the markup copy
        assert (await anon.get(hidden["images"][0]["url"].removeprefix("/api/v1"))).status_code == 404
        assert (await anon.get(f"/uploads/{original['id']}")).status_code == 404  # metadata is for the owner only
        # a signed-in stranger gets the same view as a visitor
        await login(anon, "bob")
        assert (await anon.get(case["images"][0]["url"].removeprefix("/api/v1"))).status_code == 200
        assert (await anon.get(hidden["images"][0]["url"].removeprefix("/api/v1"))).status_code == 404
        assert (await anon.get("/generations")).json()["total"] == 0


async def test_unpublish_and_delete_remove_the_case(ctx):
    a, app = ctx
    t1, t2 = await gen(a, await upload(a), "one"), await gen(a, await upload(a), "two")
    for t in (t1, t2):
        await a.put(f"/admin/generations/{t['id']}/public", json={"is_public": True})
    async with new_client(app) as anon:
        assert (await anon.get("/public/generations")).json()["total"] == 2
        await a.put(f"/admin/generations/{t1['id']}/public", json={"is_public": False})
        assert (await anon.get(t1["images"][0]["url"].removeprefix("/api/v1"))).status_code == 404
        await a.delete(f"/generations/{t2['id']}")
        assert (await anon.get("/public/generations")).json()["total"] == 0
    assert (await a.get(f"/generations/{t1['id']}")).json()["is_public"] is False  # still in alice's history


# ---------------------------------------------------------------- cross-site requests
async def test_cross_origin_writes_are_refused(ctx):
    c, _ = ctx
    r = await c.post("/auth/logout", headers={"Origin": "http://evil.example"})
    assert r.status_code == 403
    assert (await c.get("/auth/me")).json() is not None  # the forged logout did nothing
    ok = await c.put("/settings", json={"theme": "dark"}, headers={"Origin": "http://t"})  # same host
    assert ok.status_code == 200
    dev = await c.put("/settings", json={"theme": "dark"}, headers={"Origin": "http://127.0.0.1:5173"})  # Vite dev
    assert dev.status_code == 200


def test_websocket_requires_login_ownership_and_same_origin(tmp_path, monkeypatch):
    from starlette.websockets import WebSocketDisconnect

    monkeypatch.setattr(app_main, "ComfyUIClient", FakeComfy)
    app = app_main.create_app(Settings(storage_dir=tmp_path / "s"))
    with TestClient(app, base_url="https://t") as a, TestClient(app, base_url="https://t") as b:
        cred = {"password": "correct horse"}
        a.post("/api/v1/auth/register", json={"username": "alice", **cred})
        b.post("/api/v1/auth/register", json={"username": "bob", **cred})
        up = a.post("/api/v1/uploads", files={"file": ("a.png", png_bytes(), "image/png")}).json()
        tid = a.post("/api/v1/generations", json={"upload_id": up["id"], "prompt": "x"}).json()["id"]
        url = f"/api/v1/ws/generations/{tid}"

        def cookie(client, **extra):  # Starlette's TestClient doesn't replay its cookie jar on WebSockets
            return {"headers": {"Cookie": f"qis_session={client.cookies.get('qis_session')}", **extra}}

        with a.websocket_connect(url, **cookie(a)) as ws:  # owner: gets the task snapshot
            assert ws.receive_json()["type"] == "task"
        anon = TestClient(app, base_url="https://t")
        with pytest.raises(WebSocketDisconnect) as e:
            with anon.websocket_connect(url):
                pass
        assert e.value.code == 4401
        with b.websocket_connect(url, **cookie(b)) as ws:  # another user: same reply as for a missing task
            assert ws.receive_json()["type"] == "error"
        with pytest.raises(WebSocketDisconnect) as e:  # hijack from a foreign page with the owner's cookie
            with a.websocket_connect(url, **cookie(a, Origin="http://evil.example")):
                pass
        assert e.value.code == 4403


async def test_case_without_a_result_image_is_not_shown(ctx):
    a, app = ctx
    t = await gen(a, await upload(a), "will lose its image")
    await a.put(f"/admin/generations/{t['id']}/public", json={"is_public": True})
    async with new_client(app) as anon:
        assert (await anon.get("/public/generations")).json()["total"] == 1
        assert (await a.delete(f"/assets/{t['images'][0]['id']}")).status_code == 204
        assert (await anon.get("/public/generations")).json()["total"] == 0
        assert (await anon.get(f"/public/generations/{t['id']}")).status_code == 404


# ---------------------------------------------------------------- change password
async def test_change_password_signs_out_other_devices_but_not_this_one(ctx):
    c, app = ctx  # alice, signed in on "laptop"
    async with new_client(app) as phone:
        await login(phone, "alice")
        assert (await phone.get("/auth/me")).json() is not None

        r = await c.post("/auth/password", json={"old_password": "correct horse", "new_password": "a brand new one"})
        assert r.status_code == 204
        assert (await c.get("/auth/me")).json() is not None  # the device that changed it stays signed in
        assert (await phone.get("/auth/me")).json() is None  # every other login is gone

    async with new_client(app) as x:
        old = await x.post("/auth/login", json={"username": "alice", "password": "correct horse"})
        assert old.status_code == 401
        new = await x.post("/auth/login", json={"username": "alice", "password": "a brand new one"})
        assert new.status_code == 200


async def test_change_password_needs_the_current_password_and_is_throttled(ctx):
    c, _ = ctx
    bad = {"old_password": "not the one", "new_password": "a brand new one"}
    r = await c.post("/auth/password", json=bad)
    assert r.status_code == 403 and "当前密码" in r.json()["detail"]
    for _ in range(7):
        await c.post("/auth/password", json=bad)
    good = {"old_password": "correct horse", "new_password": "a brand new one"}
    assert (await c.post("/auth/password", json=good)).status_code == 429  # guessing is capped like login
    assert (await c.get("/auth/me")).json() is not None


async def test_change_password_validation_and_login_required(ctx):
    c, app = ctx
    same = {"old_password": "correct horse", "new_password": "correct horse"}
    assert (await c.post("/auth/password", json=same)).status_code == 422
    short = {"old_password": "correct horse", "new_password": "short"}
    assert (await c.post("/auth/password", json=short)).status_code == 422
    async with new_client(app) as anon:
        assert (await anon.post("/auth/password", json=same)).status_code == 401


# ---------------------------------------------------------------- batch moderation
async def test_admin_deletes_public_cases_in_batch(ctx):
    a, app = ctx
    shown = [await gen(a, await upload(a), f"show {i}") for i in range(3)]
    private = await gen(a, await upload(a), "keep private")
    for t in shown:
        await a.put(f"/admin/generations/{t['id']}/public", json={"is_public": True})

    ids = [t["id"] for t in shown]
    r = await a.request("DELETE", "/admin/generations", json=[*ids, private["id"], "missing", ids[0]])
    assert r.status_code == 200
    assert r.json() == {"deleted": ids, "skipped": [private["id"], "missing"]}  # duplicates are not re-deleted
    async with new_client(app) as anon:
        assert (await anon.get("/public/generations")).json()["total"] == 0
        for task_id in ids:
            assert (await anon.get(f"/public/generations/{task_id}")).status_code == 404
    assert (await a.get(f"/generations/{private['id']}")).json()["prompt"] == "keep private"


async def test_batch_moderation_needs_an_admin(ctx):
    _, app = ctx
    async with new_client(app) as anon:
        assert (await anon.request("DELETE", "/admin/generations", json=["x"])).status_code == 401
    async with new_client(app) as bob:
        await login(bob, "bob")
        assert (await bob.request("DELETE", "/admin/generations", json=["x"])).status_code == 403
