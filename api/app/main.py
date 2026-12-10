"""FastAPI 入口。"""
from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import get_settings
from .routers import admin, auth, enterprises, state

settings = get_settings()

app = FastAPI(title="voucherledger-api", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_list or ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router, prefix="/api/auth", tags=["auth"])
app.include_router(enterprises.router, prefix="/api/enterprises", tags=["enterprises"])
app.include_router(state.router, prefix="/api", tags=["state"])
app.include_router(admin.router, prefix="/api/admin", tags=["admin"])


@app.get("/api/health")
def health() -> dict:
    return {"ok": True, "app": settings.app_name, "env": settings.app_env}
