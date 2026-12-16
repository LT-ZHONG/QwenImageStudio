import asyncio
import logging
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import SESSION_COOKIE, current_user, get_session, optional_user
from app.models import AppSetting, GenerationTask, UploadAsset, User, UserSession
from app.schemas import Credentials, PasswordChange, UserOut
from app.services.security import (
    DUMMY_HASH,
    RateLimiter,
    hash_password,
    new_session_token,
    token_id,
    verify_password,
)

log = logging.getLogger(__name__)
router = APIRouter(prefix="/auth", tags=["auth"])

_register_lock = asyncio.Lock()  # makes "am I the first user?" atomic


def make_limiters(guest_uploads_per_hour: int = 8) -> dict[str, RateLimiter]:
    return {
        "login": RateLimiter(limit=8, window=900),  # failures per IP+username
        "register": RateLimiter(limit=10, window=3600),  # sign-ups per IP
        "guest_upload": RateLimiter(limit=guest_uploads_per_hour, window=3600),  # anonymous uploads per IP
        "analytics": RateLimiter(limit=120, window=60),  # analytics events per IP (a real visit sends a handful)
        "feedback": RateLimiter(limit=5, window=3600),  # feedback reports per IP
    }


def _ip(request: Request) -> str:
    return request.client.host if request.client else "?"


async def _start_session(request: Request, response: Response, s: AsyncSession, user: User) -> None:
    cfg = request.app.state.settings
    token = new_session_token()
    now = datetime.now(UTC)
    # Logins never expire (until logout): far-future on the server; browsers cap cookie age at ~400 days anyway.
    days = 36500
    s.add(UserSession(id=token_id(token), user_id=user.id, expires_at=now + timedelta(days=days)))
    await s.commit()
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=400 * 86400,
        httponly=True,
        samesite="lax",
        secure=True,  # the site is only ever served over HTTPS
        path="/",
    )


async def _claim_legacy_data(s: AsyncSession, user: User) -> None:
    """Rows created before accounts existed have no owner: the first (admin) user takes them over.

    Anonymous visitors' rows also have no user_id, but they carry a guest_id and stay the visitor's (and public).
    """
    await s.execute(
        update(UploadAsset).where(UploadAsset.user_id.is_(None), UploadAsset.guest_id.is_(None)).values(user_id=user.id)
    )
    await s.execute(
        update(GenerationTask)
        .where(GenerationTask.user_id.is_(None), GenerationTask.guest_id.is_(None))
        .values(user_id=user.id)
    )
    legacy = await s.get(AppSetting, "preferences")
    if legacy is not None:
        s.add(AppSetting(key=f"preferences:{user.id}", value=legacy.value))
        await s.delete(legacy)


@router.post("/register", response_model=UserOut, status_code=201)
async def register(
    body: Credentials, request: Request, response: Response, s: AsyncSession = Depends(get_session)
) -> UserOut:
    if not request.app.state.settings.allow_registration:
        raise HTTPException(403, "当前未开放注册")
    ip, hits = _ip(request), request.app.state.limiters["register"]
    if hits.blocked(ip):
        raise HTTPException(429, "注册过于频繁，请稍后再试", headers={"Retry-After": "3600"})
    pw_hash = await asyncio.to_thread(hash_password, body.password)
    async with _register_lock:
        if await s.scalar(select(User.id).where(User.username == body.username)):
            raise HTTPException(409, "用户名已被占用")
        first = (await s.scalar(select(func.count()).select_from(User))) == 0
        user = User(username=body.username, password_hash=pw_hash, role="admin" if first else "user")
        s.add(user)
        await s.flush()
        if first:
            await _claim_legacy_data(s, user)
            log.info("first user %r registered and became admin", user.username)
        await s.commit()
    hits.hit(ip)
    await _start_session(request, response, s, user)
    return UserOut.model_validate(user)


@router.post("/login", response_model=UserOut)
async def login(
    body: Credentials, request: Request, response: Response, s: AsyncSession = Depends(get_session)
) -> UserOut:
    key, failures = f"{_ip(request)}|{body.username}", request.app.state.limiters["login"]
    if failures.blocked(key):
        raise HTTPException(429, "尝试次数过多，请 15 分钟后再试", headers={"Retry-After": "900"})
    user = await s.scalar(select(User).where(User.username == body.username))
    ok = await asyncio.to_thread(verify_password, body.password, user.password_hash if user else DUMMY_HASH)
    if not (ok and user and user.is_active):
        failures.hit(key)
        raise HTTPException(401, "用户名或密码错误")
    failures.reset(key)
    await _start_session(request, response, s, user)
    return UserOut.model_validate(user)


@router.post("/logout", status_code=204)
async def logout(request: Request, response: Response, s: AsyncSession = Depends(get_session)) -> None:
    token = request.cookies.get(SESSION_COOKIE)
    if token and (row := await s.get(UserSession, token_id(token))):
        await s.delete(row)
        await s.commit()
    response.delete_cookie(SESSION_COOKIE, path="/")


@router.post("/password", status_code=204)
async def change_password(
    body: PasswordChange,
    request: Request,
    s: AsyncSession = Depends(get_session),
    user: User = Depends(current_user),
) -> None:
    """Change the signed-in user's password. Every OTHER login of this account is signed out."""
    # Shares the login limiter: this endpoint must not become a way to guess the password without being throttled.
    key, failures = f"{_ip(request)}|{user.username}", request.app.state.limiters["login"]
    if failures.blocked(key):
        raise HTTPException(429, "尝试次数过多，请 15 分钟后再试", headers={"Retry-After": "900"})
    if not await asyncio.to_thread(verify_password, body.old_password, user.password_hash):
        failures.hit(key)
        raise HTTPException(403, "当前密码不正确")
    if body.new_password == body.old_password:
        raise HTTPException(422, "新密码不能与当前密码相同")
    failures.reset(key)
    user.password_hash = await asyncio.to_thread(hash_password, body.new_password)
    keep = token_id(request.cookies.get(SESSION_COOKIE, ""))
    await s.execute(delete(UserSession).where(UserSession.user_id == user.id, UserSession.id != keep))
    await s.commit()
    log.info("user %r changed their password", user.username)


@router.get("/me", response_model=UserOut | None)
async def me(user: User | None = Depends(optional_user)) -> UserOut | None:
    """200 with null for visitors, so the frontend can tell 'not signed in' from a real error."""
    return UserOut.model_validate(user) if user else None
