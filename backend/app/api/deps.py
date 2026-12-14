import secrets
from collections.abc import AsyncIterator, Mapping
from datetime import UTC, datetime
from urllib.parse import urlsplit

from fastapi import Depends, HTTPException, Request, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.requests import HTTPConnection

from app.models import User, UserSession
from app.services.access import GUEST_ID_RE, Actor
from app.services.security import token_id

SESSION_COOKIE = "qis_session"


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    async with request.app.state.session_factory() as session:
        yield session


async def user_from_token(s: AsyncSession, token: str | None) -> User | None:
    if not token:
        return None
    row = await s.get(UserSession, token_id(token))
    if row is None:
        return None
    if row.expires_at.replace(tzinfo=row.expires_at.tzinfo or UTC) <= datetime.now(UTC):
        return None
    user = await s.get(User, row.user_id)
    return user if user is not None and user.is_active else None


async def optional_user(request: Request, s: AsyncSession = Depends(get_session)) -> User | None:
    return await user_from_token(s, request.cookies.get(SESSION_COOKIE))


async def current_user(user: User | None = Depends(optional_user)) -> User:
    if user is None:
        raise HTTPException(401, "请先登录")
    return user


async def admin_user(user: User = Depends(current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(403, "需要管理员权限")
    return user


GUEST_COOKIE = "qis_guest"


def guest_id_from(cookies: Mapping[str, str]) -> str | None:
    gid = cookies.get(GUEST_COOKIE)
    return gid if gid and GUEST_ID_RE.match(gid) else None


async def current_actor(request: Request, user: User | None = Depends(optional_user)) -> Actor:
    """A signed-in user, else the anonymous visitor behind the guest cookie (possibly none yet)."""
    return Actor(user=user) if user else Actor(guest_id=guest_id_from(request.cookies))


def ensure_guest(request: Request, response: Response, actor: Actor) -> Actor:
    """Give a first-time visitor their guest cookie (a random id; it only names them, it grants nothing)."""
    if actor.user or actor.guest_id:
        return actor
    gid = secrets.token_hex(16)
    response.set_cookie(
        GUEST_COOKIE,
        gid,
        max_age=365 * 86400,
        httponly=True,
        samesite="lax",
        secure=True,  # the site is only ever served over HTTPS
        path="/",
    )
    return Actor(guest_id=gid)


def client_ip(conn: HTTPConnection) -> str:
    return conn.client.host if conn.client else "?"


def admit_guest(request: Request) -> None:
    """Visitors may start work (an upload, or a text-to-image request) if guest creation is on, but not in bulk.

    Both entry points share one per-IP hourly limit, so skipping the upload cannot be used to dodge it.
    """
    if not request.app.state.settings.allow_guest_creation:
        raise HTTPException(403, "请登录后使用")
    limiter, ip = request.app.state.limiters["guest_upload"], client_ip(request)
    if limiter.blocked(ip):
        raise HTTPException(429, "操作过于频繁，请稍后再试", headers={"Retry-After": "3600"})
    limiter.hit(ip)


def origin_allowed(origin: str | None, host: str | None, allowed: list[str]) -> bool:
    """Cookies are ambient credentials, so state-changing requests and WebSockets must come from our own pages.

    A missing Origin (curl, server-to-server) is allowed: browsers always send it on cross-site writes.
    """
    if not origin:
        return True
    return origin in allowed or urlsplit(origin).netloc == (host or "")
