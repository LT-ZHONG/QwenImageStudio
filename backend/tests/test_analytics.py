"""Anonymous usage stats: visitors and clicks on the "start creating" button."""
from datetime import UTC, datetime, timedelta

from sqlalchemy import update

from app.models import AnalyticsEvent
from tests.test_api import ctx, login, new_client  # noqa: F401

V1, V2 = "a" * 32, "b" * 32


async def send(c, name, vid, path="/", referrer="", ua="Mozilla/5.0", detail=""):
    return await c.post(
        "/analytics/events",
        json={"name": name, "visitor_id": vid, "path": path, "referrer": referrer, "detail": detail},
        headers={"user-agent": ua},
    )


async def test_counts_distinct_visitors_and_cta_clicks(ctx):
    admin, app = ctx
    async with new_client(app) as v:
        for args in [
            ("page_view", V1, "/", "news.example.com"),
            ("page_view", V1, "/gallery", ""),
            ("cta_click", V1, "/", ""),
            ("cta_click", V1, "/", ""),  # same person clicking twice: 2 clicks, 1 person
            ("page_view", V2, "/gallery", ""),  # never saw the home page
        ]:
            assert (await send(v, *args)).status_code == 204

    r = await admin.get("/admin/analytics", params={"days": 7})
    assert r.status_code == 200, r.text
    t = r.json()["totals"]
    assert t == {
        "visitors": 2, "home_visitors": 1, "page_views": 3, "cta_visitors": 1, "cta_clicks": 2,
        "scene_visitors": 0, "scene_clicks": 0, "start_visitors": 1,
    }
    assert len(r.json()["daily"]) == 7 and r.json()["daily"][-1]["cta_clicks"] == 2
    assert r.json()["top_referrers"] == [["news.example.com", 1]]


async def test_stats_are_admin_only_and_events_are_validated(ctx):
    admin, app = ctx
    async with new_client(app) as anon:
        assert (await anon.get("/admin/analytics")).status_code == 401
        assert (await send(anon, "page_view", "not-an-id")).status_code == 422
        assert (await send(anon, "purchase", V1)).status_code == 422  # only known event names
    async with new_client(app) as user:
        await login(user, "bob")
        assert (await user.get("/admin/analytics")).status_code == 403


async def test_bots_are_ignored_and_events_are_rate_limited(ctx):
    admin, app = ctx
    async with new_client(app) as v:
        assert (await send(v, "page_view", V1, ua="Googlebot/2.1")).status_code == 204
        for _ in range(120):
            assert (await send(v, "page_view", V2)).status_code == 204
        assert (await send(v, "page_view", V2)).status_code == 429
    t = (await admin.get("/admin/analytics")).json()["totals"]
    assert t["visitors"] == 1 and t["page_views"] == 120  # the bot never counted


async def test_days_follow_the_admin_timezone(ctx):
    admin, app = ctx
    async with new_client(app) as v:
        await send(v, "page_view", V1)
    for offset in (-720, 0, 840):  # the event lands on whatever calendar day it is for the admin
        today = (datetime.now(UTC) + timedelta(minutes=offset)).date().isoformat()
        last = (await admin.get("/admin/analytics", params={"days": 3, "tz_offset": offset})).json()["daily"][-1]
        assert last["date"] == today and last["page_views"] == 1


async def test_old_events_are_pruned(ctx):
    from app.services.maintenance import cleanup_old_analytics

    admin, app = ctx
    async with new_client(app) as v:
        await send(v, "page_view", V1)
    sf = app.state.session_factory
    async with sf() as s:  # pretend it happened 400 days ago
        await s.execute(update(AnalyticsEvent).values(created_at=datetime.now(UTC) - timedelta(days=400)))
        await s.commit()
    assert (await admin.get("/admin/analytics", params={"days": 30})).json()["totals"]["visitors"] == 0
    assert await cleanup_old_analytics(sf, 365) == 1
    assert await cleanup_old_analytics(sf, 0) == 0  # 0 = keep forever


async def test_scene_clicks_are_counted_apart_from_the_button(ctx):
    admin, app = ctx
    async with new_client(app) as v:
        await send(v, "page_view", V1)
        await send(v, "cta_click", V1)  # V1 used the button and a scene: still one person heading to /create
        await send(v, "scene_click", V1, detail="blog")
        await send(v, "scene_click", V1, detail="blog")
        await send(v, "page_view", V2)
        await send(v, "scene_click", V2, detail="blog")
        await send(v, "scene_click", V2, detail="mockup")
        assert (await send(v, "scene_click", V2, detail="Bad Key!")).status_code == 422

    r = (await admin.get("/admin/analytics")).json()
    t = r["totals"]
    assert (t["cta_visitors"], t["scene_visitors"], t["scene_clicks"], t["start_visitors"]) == (1, 2, 4, 2)
    assert r["scenes"] == [
        {"scene": "blog", "visitors": 2, "clicks": 3},
        {"scene": "mockup", "visitors": 1, "clicks": 1},
    ]
