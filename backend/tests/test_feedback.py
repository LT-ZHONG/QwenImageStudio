"""Visitor feedback: anonymous submission, rate limiting, admin list / resolve / delete."""
from tests.test_api import ctx, login, new_client  # noqa: F401


async def test_feedback_is_anonymous_and_admin_reads_it(ctx):
    admin, app = ctx
    async with new_client(app) as anon:
        r = await anon.post(
            "/feedback",
            json={"kind": "bug", "body": "上传 iPhone 照片失败", "path": "/create", "context": "upload-413"},
        )
        assert r.status_code == 204, r.text

    items = (await admin.get("/admin/feedback")).json()
    assert len(items) == 1
    f = items[0]
    assert f["kind"] == "bug" and f["body"] == "上传 iPhone 照片失败"
    assert f["path"] == "/create" and f["context"] == "upload-413"
    assert f["actor"] == "anonymous" and f["is_resolved"] is False


async def test_feedback_rejects_bots_before_rate_limiting(ctx):
    admin, _ = ctx
    ok = await admin.post("/feedback", json={"kind": "other", "body": "hello"})
    assert ok.status_code == 204
    assert (await admin.post("/feedback", json={"kind": "other", "body": "hello", "website": "spam"})).status_code == 400
    assert (await admin.post("/feedback", json={"kind": "other", "body": "   "})).status_code == 422


async def test_feedback_rate_limited(ctx):
    admin, app = ctx
    limiter = app.state.limiters["feedback"]
    assert limiter.limit == 5
    for _ in range(5):
        assert (await admin.post("/feedback", json={"kind": "other", "body": "hello"})).status_code == 204
    assert (await admin.post("/feedback", json={"kind": "other", "body": "hello"})).status_code == 429


async def test_feedback_admin_actions_require_admin(ctx):
    admin, app = ctx
    await admin.post("/feedback", json={"kind": "suggestion", "body": "加个英文版"})
    fid = (await admin.get("/admin/feedback")).json()[0]["id"]

    async with new_client(app) as user:
        await login(user, "bob")  # not the first account, so not an admin
        assert (await user.get("/admin/feedback")).status_code == 403
        assert (await user.put(f"/admin/feedback/{fid}", params={"is_resolved": True})).status_code == 403
        assert (await user.delete(f"/admin/feedback/{fid}")).status_code == 403

    r = await admin.put(f"/admin/feedback/{fid}", params={"is_resolved": True})
    assert r.status_code == 200 and r.json()["is_resolved"] is True
    assert (await admin.get("/admin/feedback")).json() == []  # resolved are hidden by default
    assert len((await admin.get("/admin/feedback", params={"include_resolved": True})).json()) == 1

    assert (await admin.delete(f"/admin/feedback/{fid}")).status_code == 204
    assert (await admin.get("/admin/feedback", params={"include_resolved": True})).json() == []
