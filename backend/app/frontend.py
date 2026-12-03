"""Serve the built React app (frontend/dist) from FastAPI, with SPA fallback."""
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles

from app.services import seo


class ImmutableStatic(StaticFiles):
    """Vite emits content-hashed filenames under /assets, so they can be cached forever."""

    def file_response(self, *args, **kwargs):  # noqa: ANN002, ANN003
        resp = super().file_response(*args, **kwargs)
        resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return resp


def mount_frontend(app: FastAPI, dist: Path) -> bool:
    dist = dist.resolve()
    index = dist / "index.html"
    if not index.is_file():
        return False
    if (dist / "assets").is_dir():
        app.mount("/assets", ImmutableStatic(directory=dist / "assets"), name="assets")
    template = index.read_text(encoding="utf-8")

    @app.get("/robots.txt", include_in_schema=False)
    async def robots(request: Request) -> PlainTextResponse:
        return PlainTextResponse(seo.robots_txt(str(request.base_url).rstrip("/")))

    @app.get("/sitemap.xml", include_in_schema=False)
    async def sitemap(request: Request) -> Response:
        xml = await seo.sitemap_xml(request.app.state.session_factory, str(request.base_url).rstrip("/"))
        return Response(xml, media_type="application/xml", headers={"Cache-Control": "public, max-age=600"})

    @app.get("/{path:path}", include_in_schema=False)
    async def spa(request: Request, path: str) -> Response:
        if path == "api" or path.startswith("api/"):
            raise HTTPException(404, "Not Found")
        candidate = (dist / path).resolve()
        if path and candidate.is_file() and candidate.is_relative_to(dist):
            return FileResponse(candidate)
        if "." in path.rsplit("/", 1)[-1]:
            # a missing file (.json, .php, .env …), not a client-side route: scanning bots must get a 404,
            # and search engines must not read the home page as a soft 404
            raise HTTPException(404, "Not Found")
        # client-side routes: decide the head tags here, because crawlers do not run JavaScript
        html = await seo.render(template, request)
        return HTMLResponse(html, headers={"Cache-Control": "no-cache"})

    return True
