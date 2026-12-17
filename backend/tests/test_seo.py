"""SEO and share previews: the server decides the head tags, because crawlers do not run JavaScript."""
import httpx
import pytest

from app import main as app_main
from app.config import BACKEND_DIR, Settings
from tests.test_api import FakeComfy, finish, new_client, upload  # noqa: F401

TEMPLATE = """<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" href="/favicon.svg" />
    <!--seo:start-->
    <title>fallback</title>
    <!--seo:end-->
  </head>
  <body><div id="root"></div></body>
</html>
"""


@pytest.fixture
async def site(tmp_path, monkeypatch):
    """The app serving a minimal build: a browser client plus the app itself."""
    monkeypatch.setattr(app_main, "ComfyUIClient", FakeComfy)
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text(TEMPLATE)
    (dist / "favicon.svg").write_text("<svg/>")
    app = app_main.create_app(Settings(storage_dir=tmp_path / "storage", frontend_dist=dist))
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://studio.test") as c:
            yield c, app


def head(html: str) -> str:
    return html.split("</head>")[0]


async def test_home_page_has_title_description_and_share_image(site):
    c, _ = site
    h = head((await c.get("/")).text)
    assert "<title>Qwen Image Studio — 免费 AI 图片生成与编辑工具</title>" in h
    assert "输入文字就能生成图片，或上传图片、用一句话描述修改" in h
    assert '<link rel="canonical" href="https://studio.test/" />' in h
    assert '<meta property="og:image" content="https://studio.test/og-cover.png" />' in h
    assert '<meta property="og:image:width" content="1200" />' in h
    assert '<meta name="twitter:card" content="summary_large_image" />' in h
    assert "fallback" not in h  # the template's placeholder was replaced


async def test_a_public_work_gets_its_own_preview(site):
    c, app = site
    async with new_client(app) as v:  # a visitor's work is published automatically
        up = await upload(v)
        r = await v.post("/generations", json={"upload_id": up["id"], "prompt": "把背景换成傍晚的海边"})
        task = await finish(v, r.json()["id"])

    page = (await c.get(f"/gallery?id={task['id']}")).text
    h = head(page)
    assert "把背景换成傍晚的海边 — Qwen Image Studio" in h
    assert f'<meta property="og:type" content="article" />' in h
    image = task["images"][0]["id"]
    assert f'content="https://studio.test/api/v1/assets/{image}/file"' in h
    assert f'<link rel="canonical" href="https://studio.test/gallery?id={task["id"]}" />' in h
    assert h.count("<title>") == 1  # nothing from the old block survived


async def test_a_text_to_image_work_is_not_described_as_an_edit(site):
    c, app = site
    async with new_client(app) as v:
        r = await v.post("/generations", json={"prompt": "雪地里的柴犬"})
        task = await finish(v, r.json()["id"])
    h = head((await c.get(f"/gallery?id={task['id']}")).text)
    assert "雪地里的柴犬 由 Qwen Image 生成。" in h
    assert "逐像素对比" not in h  # there is no original to compare with


async def test_unknown_or_private_pages_fall_back_gracefully(site):
    c, _ = site
    h = head((await c.get("/gallery?id=does-not-exist")).text)
    assert "公开作品 — Qwen Image Studio" in h
    assert "/og-cover.png" in h
    h = head((await c.get("/settings")).text)
    assert '<meta name="robots" content="noindex, nofollow" />' in h


async def test_robots_and_sitemap(site):
    c, app = site
    async with new_client(app) as v:
        up = await upload(v)
        r = await v.post("/generations", json={"upload_id": up["id"], "prompt": "概念艺术"})
        task = await finish(v, r.json()["id"])

    robots = (await c.get("/robots.txt")).text
    assert "Disallow: /api/" in robots and "Sitemap: https://studio.test/sitemap.xml" in robots
    # share-preview images live under /api/: crawlers that obey robots.txt (Twitterbot, Facebook) must reach them,
    # otherwise the card has no picture. The longer Allow rules outrank the blanket Disallow.
    assert "Allow: /api/v1/assets/*/file" in robots and "Allow: /api/v1/assets/*/thumbnail" in robots
    assert robots.index("Allow: /api/v1/assets/*/file") < robots.index("Disallow: /api/")
    xml = (await c.get("/sitemap.xml")).text
    assert "<loc>https://studio.test/</loc>" in xml and "<loc>https://studio.test/gallery</loc>" in xml
    assert f"https://studio.test/gallery?id={task['id']}" in xml


async def test_static_files_and_api_still_work(site):
    c, _ = site
    assert (await c.get("/favicon.svg")).status_code == 200
    assert (await c.get("/api/v1/health")).json()["status"] == "ok"
    assert (await c.get("/api/v1/nope")).status_code == 404


async def test_missing_files_are_404_not_the_home_page(site):
    """Scanning bots probe .json/.php names, and search engines must not see a soft 404 page."""
    c, _ = site
    for path in ("/google-credentials.json", "/google-key.json", "/wp-login.php", "/.env", "/missing.png"):
        assert (await c.get(path)).status_code == 404, path
    # real client-side routes still get the app
    for path in ("/", "/gallery", "/history", "/settings"):
        r = await c.get(path)
        assert r.status_code == 200 and "<title>" in r.text, path


def test_the_real_template_keeps_the_seo_markers():
    """The backend replaces whatever is between the markers; losing them silently disables all of this."""
    html = (BACKEND_DIR.parent / "frontend" / "index.html").read_text(encoding="utf-8")
    start, end = html.find("<!--seo:start-->"), html.find("<!--seo:end-->")
    assert start != -1 and end > start
    assert "<title>" in html[start:end] and 'property="og:image"' in html[start:end]
