"""FastAPI 入口。"""
from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .config import get_settings
from .routers import admin, audit, auth, book, cashflow, enterprises, ledger, recycle, snapshots, state, templates

settings = get_settings()

app = FastAPI(title="voucherledger-api", version="2.0.0")

app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=5)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_list or ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router, prefix="/api/auth", tags=["auth"])
app.include_router(admin.router, prefix="/api/admin", tags=["admin"])
app.include_router(enterprises.router, prefix="/api/enterprises", tags=["enterprises"])
app.include_router(templates.router, prefix="/api/enterprises/{eid}", tags=["templates"])
app.include_router(cashflow.router, prefix="/api/enterprises/{eid}", tags=["cashflow"])
app.include_router(recycle.router, prefix="/api/enterprises/{eid}", tags=["recycle"])
app.include_router(audit.router, prefix="/api/enterprises/{eid}", tags=["audit"])
app.include_router(book.router, prefix="/api/enterprises/{eid}", tags=["book"])
app.include_router(ledger.router, prefix="/api/enterprises/{eid}", tags=["ledger"])
app.include_router(snapshots.router, prefix="/api/enterprises/{eid}", tags=["snapshots"])
app.include_router(state.router, prefix="/api", tags=["state"])


@app.get("/api/health")
def health() -> dict:
    return {"ok": True, "app": settings.app_name, "env": settings.app_env}


# ---- 托管前端 dist：本地开发与单机部署都可用；生产也可交给 nginx ----
DIST = Path(__file__).resolve().parents[2] / "dist"

if DIST.is_dir():
    assets = DIST / "assets"
    if assets.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets)), name="assets")
        # 前端 base=/app-assets/：由后端提供，才能享受 GZipMiddleware 压缩
        app.mount("/app-assets", StaticFiles(directory=str(DIST)), name="app-assets")
        # /api 会被 nginx 反代到后端：把静态资源放在 /api/static 下才能拿到 gzip
        app.mount("/api/static", StaticFiles(directory=str(DIST)), name="api-static")

        @app.middleware("http")
        async def _asset_cache(request, call_next):
            response = await call_next(request)
            if request.url.path.startswith(("/app-assets/", "/api/static/")):
                response.headers["Cache-Control"] = "public, max-age=2592000"
            return response

    @app.get("/{full_path:path}")
    def spa(full_path: str):
        if full_path.startswith("api/") or full_path == "api":
            raise HTTPException(404, "not found")
        candidate = DIST / full_path
        if full_path and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(DIST / "index.html")
