"""SEO and link previews for the single-page app.

Search engines and social crawlers (WeChat, Slack, Telegram…) do not run JavaScript, so the
head of index.html is decided on the server for every route. The template carries a marked
block that is replaced here; the markers stay so a replacement is idempotent. The same content
is what the client renders, so there is nothing to drift apart.
"""
from dataclasses import dataclass

from fastapi import Request
from sqlalchemy import func, select

from app.models import GenerationTask

BLOCK_START = "<!--seo:start-->"
BLOCK_END = "<!--seo:end-->"
SITE = "Qwen Image Studio"
DEFAULT_TITLE = "Qwen Image Studio — 免费 AI 图片生成与编辑工具"
DEFAULT_DESC = (
    "输入文字就能生成图片，或上传图片、用一句话描述修改，几秒得到结果。适合博客配图、社交帖子、概念艺术和产品模型，"
    "编辑时可与原图逐像素对比，无需注册即可使用。"
)
KEYWORDS = "AI 图片生成,AI 文生图,AI 图片编辑,以图修图,在线修图,免费修图工具,博客配图,社交配图,概念艺术,产品模型,Qwen Image"
# pages that exist for the browser but are not useful in a search result
PRIVATE = {"login", "register", "history", "settings"}
_API = "/api/v1"
_SHOWCASE = (GenerationTask.is_public.is_(True), GenerationTask.status == "succeeded")


@dataclass(frozen=True)
class Meta:
    title: str = DEFAULT_TITLE
    description: str = DEFAULT_DESC
    path: str = "/"  # canonical path, relative to the site root
    image: str | None = None  # absolute URL; None = the site cover
    image_size: tuple[int, int] = (1200, 630)
    kind: str = "website"
    noindex: bool = False


def _e(text: str) -> str:
    return (
        text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")
    )


def _clip(text: str, n: int) -> str:
    text = " ".join(text.split())
    return text if len(text) <= n else text[: n - 1].rstrip() + "…"


def render_tags(meta: Meta, base: str) -> str:
    url = base + meta.path
    image = meta.image or base + "/og-cover.png"
    w, h = meta.image_size
    lines = [
        f"<title>{_e(meta.title)}</title>",
        f'<meta name="description" content="{_e(meta.description)}" />',
        f'<meta name="keywords" content="{_e(KEYWORDS)}" />',
        f'<link rel="canonical" href="{_e(url)}" />',
        f'<meta property="og:type" content="{meta.kind}" />',
        f'<meta property="og:site_name" content="{_e(SITE)}" />',
        '<meta property="og:locale" content="zh_CN" />',
        f'<meta property="og:title" content="{_e(meta.title)}" />',
        f'<meta property="og:description" content="{_e(meta.description)}" />',
        f'<meta property="og:url" content="{_e(url)}" />',
        f'<meta property="og:image" content="{_e(image)}" />',
        f'<meta property="og:image:width" content="{w}" />',
        f'<meta property="og:image:height" content="{h}" />',
        '<meta name="twitter:card" content="summary_large_image" />',
        f'<meta name="twitter:title" content="{_e(meta.title)}" />',
        f'<meta name="twitter:description" content="{_e(meta.description)}" />',
        f'<meta name="twitter:image" content="{_e(image)}" />',
    ]
    if meta.noindex:
        lines.append('<meta name="robots" content="noindex, nofollow" />')
    return "\n    ".join(lines)


async def _work_meta(sf, base: str, task_id: str) -> Meta | None:
    async with sf() as s:
        t = await s.scalar(select(GenerationTask).where(GenerationTask.id == task_id, *_SHOWCASE))
        if t is None or not t.images:
            return None
        img = t.images[0]
    prompt = " ".join(t.prompt.split())
    return Meta(
        title=f"{_clip(prompt, 40)} — {SITE}",
        description=f"{_clip(prompt, 110)} 由 Qwen Image 生成。"
        if t.source_id is None  # text-to-image: there is no original to compare with
        else f"{_clip(prompt, 110)} 由 Qwen Image 编辑生成，可与原图逐像素对比。",
        path=f"/gallery?id={t.id}",
        image=f"{base}{_API}/assets/{img.id}/file",
        image_size=(img.width, img.height),
        kind="article",
    )


async def meta_for(request: Request, path: str, base: str) -> Meta:
    if path == "gallery":
        task_id = request.query_params.get("id")
        if task_id:
            meta = await _work_meta(request.app.state.session_factory, base, task_id)
            if meta is not None:
                return meta
        return Meta(
            title=f"公开作品 — {SITE}",
            description="看看别人用 Qwen Image Studio 生成和编辑的图片作品，点击即可查看提示词与参数；编辑类作品还能查看原图与结果的逐像素对比。",
            path="/gallery",
        )
    if path in ("", "/"):
        return Meta()
    if path in PRIVATE:
        return Meta(title=f"登录 — {SITE}", description="登录后才可以访问该页面。", noindex=True)
    return Meta(title=f"{path} — {SITE}", description=DEFAULT_DESC, path="/")


def inject(template: str, tags: str) -> str:
    start = template.find(BLOCK_START)
    end = template.find(BLOCK_END)
    if start == -1 or end == -1:
        return template  # an old build without markers: serve it as it is
    return template[:start] + BLOCK_START + "\n    " + tags + "\n    " + template[end:]


async def render(template: str, request: Request) -> str:
    base = str(request.base_url).rstrip("/")
    meta = await meta_for(request, request.url.path.strip("/"), base)
    return inject(template, render_tags(meta, base))


def robots_txt(base: str) -> str:
    return "\n".join(
        [
            "User-agent: *",
            "Allow: /",
            # Share previews point og:image at these files. Twitterbot, facebookexternalhit & co. obey robots.txt,
            # so without these lines the image is refused and the card shows no picture. Allow wins over the
            # shorter Disallow below because the longer (more specific) rule takes precedence.
            "Allow: /api/v1/assets/*/file",
            "Allow: /api/v1/assets/*/thumbnail",
            "Disallow: /api/",
            "Disallow: /login",
            "Disallow: /register",
            "Disallow: /history",
            "Disallow: /settings",
            "",
            f"Sitemap: {base}/sitemap.xml",
            "",
        ]
    )


async def sitemap_xml(sf, base: str, limit: int = 5000) -> str:
    async with sf() as s:
        rows = (
            await s.execute(
                select(GenerationTask.id, GenerationTask.published_at)
                .where(*_SHOWCASE)
                .order_by(func.coalesce(GenerationTask.published_at, GenerationTask.created_at).desc())
                .limit(limit)
            )
        ).all()
    urls = [f"{base}/", f"{base}/gallery"]
    urls += [f"{base}/gallery?id={task_id}" for task_id, _ in rows]
    body = "\n".join(
        f"  <url><loc>{_e(u)}</loc>{'<changefreq>daily</changefreq>' if u.endswith(('/','/gallery')) else ''}</url>"
        for u in urls
    )
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + body + "\n</urlset>\n"
    )
