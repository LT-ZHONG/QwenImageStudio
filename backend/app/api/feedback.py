"""Visitor feedback: anonymous bug reports and suggestions, read by the admin on the settings page.

No IP address is stored: the per-IP rate limiter only counts in memory. A bot honeypot field keeps
the common crawlers out, and the body length is bounded so one report cannot fill the database.
"""
import re
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import admin_user, client_ip, current_actor, get_session
from app.models import Feedback, User
from app.services.access import Actor

router = APIRouter(prefix="/feedback", tags=["feedback"])
admin_router = APIRouter(prefix="/admin", tags=["admin"])

_BOT = re.compile(r"bot|spider|crawl|slurp|headless|preview|monitor|curl|python-requests", re.I)
MAX_BODY = 2000


class FeedbackIn(BaseModel):
    kind: Literal["bug", "suggestion", "other"]
    body: str = Field(min_length=1, max_length=MAX_BODY)
    contact: str = Field(default="", max_length=128)
    path: str = Field(default="/", max_length=128)
    context: str = Field(default="", max_length=64)
    # A hidden field real browsers leave empty; simple bots fill in every field they find.
    website: str = Field(default="", max_length=128)

    def stripped_body(self) -> str:
        return self.body.strip()


class FeedbackOut(BaseModel):
    id: int
    kind: str
    body: str
    contact: str
    path: str
    user_agent: str
    context: str
    actor: str  # "user:<name>" | "guest" | "anonymous"
    is_resolved: bool
    created_at: datetime


def _out(f: Feedback, usernames: dict[str, str]) -> FeedbackOut:
    actor = f"user:{usernames[f.user_id]}" if f.user_id and f.user_id in usernames else (
        "guest" if f.guest_id else "anonymous"
    )
    return FeedbackOut(
        id=f.id, kind=f.kind, body=f.body, contact=f.contact, path=f.path,
        user_agent=f.user_agent, context=f.context, actor=actor,
        is_resolved=f.is_resolved, created_at=f.created_at,
    )


@router.post("", status_code=204)
async def create_feedback(
    body: FeedbackIn, request: Request, s: AsyncSession = Depends(get_session),
    actor: Actor = Depends(current_actor),
) -> None:
    if body.website:
        raise HTTPException(400, "非法请求")
    if _BOT.search(request.headers.get("user-agent", "")):
        raise HTTPException(400, "非法请求")
    if not body.stripped_body():
        raise HTTPException(422, "反馈内容不能为空")
    limiter, ip = request.app.state.limiters["feedback"], client_ip(request)
    if limiter.blocked(ip):
        raise HTTPException(429, "反馈过于频繁，请稍后再试", headers={"Retry-After": "3600"})
    limiter.hit(ip)
    path = body.path if body.path.startswith("/") else "/"
    s.add(Feedback(
        kind=body.kind,
        body=body.stripped_body(),
        contact=body.contact.strip(),
        path=path[:128],
        user_agent=request.headers.get("user-agent", "")[:255],
        context=body.context[:64],
        user_id=actor.user.id if actor.user else None,
        guest_id=actor.guest_id,
    ))
    await s.commit()


@admin_router.get("/feedback", response_model=list[FeedbackOut])
async def list_feedback(
    include_resolved: bool = False, limit: int = 200, _: User = Depends(admin_user),
    s: AsyncSession = Depends(get_session),
) -> list[FeedbackOut]:
    q = select(Feedback).order_by(Feedback.created_at.desc()).limit(min(max(limit, 1), 500))
    if not include_resolved:
        q = q.where(Feedback.is_resolved.is_(False))
    rows = list((await s.execute(q)).scalars())
    ids = {r.user_id for r in rows if r.user_id}
    names = {
        u.id: u.username for u in (await s.execute(select(User).where(User.id.in_(ids)))).scalars()
    } if ids else {}
    return [_out(r, names) for r in rows]


@admin_router.put("/feedback/{feedback_id}", response_model=FeedbackOut)
async def resolve_feedback(
    feedback_id: int, is_resolved: bool = True, _: User = Depends(admin_user),
    s: AsyncSession = Depends(get_session),
) -> FeedbackOut:
    f = await s.get(Feedback, feedback_id)
    if f is None:
        raise HTTPException(404, "反馈不存在")
    f.is_resolved = is_resolved
    await s.commit()
    names = {u.id: u.username for u in (await s.execute(select(User).where(User.id == f.user_id))).scalars()}
    return _out(f, names)


@admin_router.delete("/feedback/{feedback_id}", status_code=204)
async def delete_feedback(
    feedback_id: int, _: User = Depends(admin_user), s: AsyncSession = Depends(get_session)
) -> None:
    f = await s.get(Feedback, feedback_id)
    if f is None:
        raise HTTPException(404, "反馈不存在")
    await s.delete(f)
    await s.commit()
