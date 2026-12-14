import asyncio
import contextlib
import logging
import re
from collections.abc import AsyncIterator
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool
from starlette.middleware.sessions import SessionMiddleware
from starlette.types import ASGIApp, Receive, Scope, Send

from app.config import settings
from app.i18n import LanguageMiddleware, tr
from app.routers import (
    accounts,
    auth,
    backups,
    categories,
    debts,
    forecast,
    imports,
    recurring,
    reports,
    rules,
    transactions,
    users,
)
from app.services import backup as backup_service

log = logging.getLogger("budget")
PREFIX = re.compile(r"^(/[A-Za-z0-9._~-]+)+$")


def ingress_prefix(request: Request) -> str:
    """The path Home Assistant serves the app under, e.g. /api/hassio_ingress/<token>.

    HA 2026.12+ sends X-Forwarded-Prefix; older releases only X-Ingress-Path (same value). Read
    one, never both, or the path doubles. Anything that is not a plain path is ignored.
    """
    value = request.headers.get("x-forwarded-prefix") or request.headers.get("x-ingress-path")
    value = (value or "").rstrip("/")
    return value if PREFIX.match(value) else ""


class TrustedClientMiddleware:
    """In the Home Assistant app, accept connections only from the Supervisor's ingress proxy
    (and localhost, for the container health check)."""

    def __init__(self, app: ASGIApp, allowed: str) -> None:
        self.app = app
        self.allowed = {allowed, "127.0.0.1", "::1"}

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        client = scope.get("client")
        if scope["type"] in ("http", "websocket") and (not client or client[0] not in self.allowed):
            if scope["type"] == "http":
                await Response(tr("forbidden_client"), status_code=403)(scope, receive, send)
            return
        await self.app(scope, receive, send)


async def _daily_backups() -> None:
    while True:
        try:
            made = await run_in_threadpool(backup_service.ensure_daily)
            if made:
                log.info("Saved backup %s", made.name)
        except Exception:  # keep the app running; try again later
            log.exception("Daily backup failed")
        await asyncio.sleep(3600)


@contextlib.asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    task = asyncio.create_task(_daily_backups()) if settings.backup_schedule else None
    yield
    if task:
        task.cancel()


def create_app() -> FastAPI:
    app = FastAPI(title="Budget", version="0.1.0", lifespan=lifespan)
    app.add_middleware(
        SessionMiddleware,
        secret_key=settings.session_secret(),
        session_cookie="budget_session",
        max_age=settings.session_max_age_days * 86400,
        same_site="lax",
        https_only=settings.secure_cookies,
    )
    app.add_middleware(LanguageMiddleware)
    if settings.trusted_client:
        app.add_middleware(TrustedClientMiddleware, allowed=settings.trusted_client)
    for module in (
        auth,
        users,
        accounts,
        categories,
        debts,
        imports,
        transactions,
        rules,
        reports,
        recurring,
        forecast,
        backups,
    ):
        app.include_router(module.router)

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    _mount_frontend(app, settings.static_dir)
    return app


def _mount_frontend(app: FastAPI, static_dir: Path | None) -> None:
    """Serve the built React app, falling back to index.html for client-side routes."""
    if static_dir is None or not (static_dir / "index.html").exists():
        return
    app.mount("/assets", StaticFiles(directory=static_dir / "assets"), name="assets")
    root = static_dir.resolve()
    index = (root / "index.html").read_text(encoding="utf-8")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str, request: Request) -> Response:
        if path.startswith("api/"):
            raise HTTPException(404)
        candidate = (root / path).resolve()
        if path and path != "index.html" and candidate.is_file() and candidate.is_relative_to(root):
            return FileResponse(candidate)
        # Assets and API calls are relative to <base>, so the app also works under a prefix.
        base = f'<base href="{ingress_prefix(request)}/" />'
        return HTMLResponse(
            index.replace('<base href="/" />', base, 1), headers={"Cache-Control": "no-cache"}
        )


app = create_app()
