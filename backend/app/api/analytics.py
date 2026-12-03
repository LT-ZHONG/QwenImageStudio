"""First-party, cookie-less usage stats: how many people visit, and how many click the "start creating" button.

The browser makes up a random visitor id and keeps it in localStorage. Nothing else about the visitor is stored:
no IP address, no user agent, no account link.
"""
import re
from datetime import UTC, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import admin_user, get_session
from app.models import AnalyticsEvent, User

router = APIRouter(prefix="/analytics", tags=["analytics"])
admin_router = APIRouter(prefix="/admin", tags=["admin"])

_BOT = re.compile(r"bot|spider|crawl|slurp|headless|preview|monitor|curl|python-requests", re.I)


class EventIn(BaseModel):
    name: Literal["page_view", "cta_click", "scene_click"]
    visitor_id: str = Field(pattern=r"^[0-9a-f]{32}$")
    path: str = Field(default="/", max_length=128)
    referrer: str = Field(default="", max_length=128)
    detail: str = Field(default="", max_length=32, pattern=r"^[a-z0-9_-]*$")


@router.post("/events", status_code=204)
async def record_event(
    body: EventIn, request: Request, s: AsyncSession = Depends(get_session)
) -> Response:
    if _BOT.search(request.headers.get("user-agent", "")):
        return Response(status_code=204)  # crawlers would only inflate the numbers
    limiter = request.app.state.limiters["analytics"]
    ip = request.client.host if request.client else "?"
    if limiter.blocked(ip):
        raise HTTPException(429, "请求过于频繁")
    limiter.hit(ip)
    path = body.path if body.path.startswith("/") else "/"
    s.add(AnalyticsEvent(name=body.name, visitor_id=body.visitor_id, path=path, referrer=body.referrer.lower(), detail=body.detail))
    await s.commit()
    return Response(status_code=204)


class DayStats(BaseModel):
    date: str
    visitors: int
    page_views: int
    cta_visitors: int
    cta_clicks: int


class Totals(BaseModel):
    visitors: int  # distinct people who opened any page
    home_visitors: int  # ... who opened the home page
    page_views: int
    cta_visitors: int  # distinct people who clicked the button
    cta_clicks: int
    scene_visitors: int  # ... who clicked a scene card
    scene_clicks: int
    start_visitors: int  # ... who clicked the button or a scene card: everyone who headed for the creation page


class SceneStats(BaseModel):
    scene: str
    visitors: int
    clicks: int


class AnalyticsOut(BaseModel):
    days: int
    totals: Totals
    daily: list[DayStats]
    scenes: list[SceneStats]
    top_referrers: list[tuple[str, int]]


def _distinct(col) -> object:
    return func.count(func.distinct(col))


@admin_router.get("/analytics", response_model=AnalyticsOut)
async def analytics_summary(
    days: int = Query(7, ge=1, le=365),
    tz_offset: int = Query(0, ge=-840, le=840, description="minutes ahead of UTC, so days match the admin's clock"),
    _: User = Depends(admin_user),
    s: AsyncSession = Depends(get_session),
) -> AnalyticsOut:
    shift = f"{tz_offset:+d} minutes"
    local_now = datetime.now(UTC) + timedelta(minutes=tz_offset)
    first_day = (local_now - timedelta(days=days - 1)).date()
    since = datetime.combine(first_day, datetime.min.time(), tzinfo=UTC) - timedelta(minutes=tz_offset)

    E = AnalyticsEvent
    day = func.date(E.created_at, shift)
    pv, cta, scene = E.name == "page_view", E.name == "cta_click", E.name == "scene_click"

    rows = await s.execute(
        select(
            day,
            _distinct(E.visitor_id).filter(pv),
            func.count().filter(pv),
            _distinct(E.visitor_id).filter(cta),
            func.count().filter(cta),
        )
        .where(E.created_at >= since)
        .group_by(day)
    )
    by_day = {d: DayStats(date=d, visitors=v, page_views=p, cta_visitors=cv, cta_clicks=c) for d, v, p, cv, c in rows}
    daily = []
    for i in range(days):
        d = (first_day + timedelta(days=i)).isoformat()
        daily.append(by_day.get(d) or DayStats(date=d, visitors=0, page_views=0, cta_visitors=0, cta_clicks=0))

    t = (
        await s.execute(
            select(
                _distinct(E.visitor_id).filter(pv),
                _distinct(E.visitor_id).filter(pv & (E.path == "/")),
                func.count().filter(pv),
                _distinct(E.visitor_id).filter(cta),
                func.count().filter(cta),
                _distinct(E.visitor_id).filter(scene),
                func.count().filter(scene),
                _distinct(E.visitor_id).filter(cta | scene),
            ).where(E.created_at >= since)
        )
    ).one()

    scenes = await s.execute(
        select(E.detail, _distinct(E.visitor_id), func.count())
        .where(E.created_at >= since, scene, E.detail != "")
        .group_by(E.detail)
        .order_by(func.count().desc())
    )
    refs = await s.execute(
        select(E.referrer, _distinct(E.visitor_id))
        .where(E.created_at >= since, pv, E.referrer != "")
        .group_by(E.referrer)
        .order_by(_distinct(E.visitor_id).desc())
        .limit(10)
    )
    return AnalyticsOut(
        days=days,
        totals=Totals(
            visitors=t[0], home_visitors=t[1], page_views=t[2], cta_visitors=t[3], cta_clicks=t[4],
            scene_visitors=t[5], scene_clicks=t[6], start_visitors=t[7],
        ),
        daily=daily,
        scenes=[SceneStats(scene=k, visitors=v, clicks=c) for k, v, c in scenes],
        top_referrers=[(r, n) for r, n in refs],
    )
