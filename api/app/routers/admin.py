"""管理空间：仅 admin 可访问。"""
from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from ..config import get_settings
from ..db import get_db
from ..models import AppSetting, AuditLog, Enterprise, Opening, User, Voucher
from ..security import hash_password, require_admin

router = APIRouter()
settings = get_settings()
BACKUP_DIR = Path(settings.storage_dir) / "backups"


class UserPatch(BaseModel):
    status: str | None = None
    role: str | None = None
    display_name: str | None = None
    new_password: str | None = None


@router.get("/users")
def list_users(_: User = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    rows = db.scalars(select(User).order_by(User.id)).all()
    counts = dict(
        db.execute(select(Enterprise.owner_user_id, func.count(Enterprise.id)).group_by(Enterprise.owner_user_id)).all()
    )
    return {
        "ok": True,
        "items": [
            {
                "id": u.id,
                "account": u.account,
                "display_name": u.display_name,
                "role": u.role,
                "status": u.status,
                "enterprises": counts.get(u.id, 0),
                "last_login_at": u.last_login_at.isoformat() if u.last_login_at else None,
                "created_at": u.created_at.isoformat() if u.created_at else None,
            }
            for u in rows
        ],
    }


@router.put("/users/{user_id}")
def patch_user(user_id: int, data: UserPatch, _: User = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(404, "用户不存在")
    if data.status in ("active", "disabled"):
        user.status = data.status
    if data.role in ("admin", "user"):
        user.role = data.role
    if data.display_name is not None:
        user.display_name = data.display_name
    if data.new_password:
        user.password_hash = hash_password(data.new_password)
    db.commit()
    return {"ok": True}


@router.get("/stats")
def stats(_: User = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    return {
        "ok": True,
        "users": db.scalar(select(func.count(User.id))) or 0,
        "enterprises": db.scalar(select(func.count(Enterprise.id))) or 0,
        "vouchers": db.scalar(select(func.count(Voucher.id)).where(Voucher.deleted_at.is_(None))) or 0,
    }


@router.get("/audit")
def audit(limit: int = 100, _: User = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    rows = db.scalars(select(AuditLog).order_by(AuditLog.id.desc()).limit(min(limit, 500))).all()
    return {
        "ok": True,
        "items": [
            {
                "id": a.id,
                "user_id": a.user_id,
                "action": a.action,
                "target": a.target,
                "created_at": a.created_at.isoformat() if a.created_at else None,
            }
            for a in rows
        ],
    }


@router.get("/settings")
def get_settings(_: User = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    rows = db.scalars(select(AppSetting)).all()
    return {"ok": True, "items": {r.key: r.value for r in rows}}


@router.put("/settings/{key}")
def put_setting(key: str, value: dict, _: User = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    row = db.get(AppSetting, key)
    if row is None:
        row = AppSetting(key=key, value=value)
        db.add(row)
    else:
        row.value = value
    db.commit()
    return {"ok": True}

# ------------------------------------------------------------------ 数据管理


@router.get("/backups")
def list_backups(_: User = Depends(require_admin)) -> dict:
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    items = []
    for p in sorted(BACKUP_DIR.glob("state-*.json"), reverse=True)[:50]:
        st = p.stat()
        items.append(
            {
                "name": p.name,
                "bytes": st.st_size,
                "created_at": datetime.fromtimestamp(st.st_mtime).isoformat(timespec="seconds"),
            }
        )
    return {"ok": True, "items": items}


@router.post("/backups")
def create_backup(_: User = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    payload = {"createdAt": datetime.now().isoformat(timespec="seconds"), "enterprises": {}}
    for ent in db.scalars(select(Enterprise)).all():
        vouchers = db.scalars(
            select(Voucher)
            .where(Voucher.enterprise_id == ent.id, Voucher.deleted_at.is_(None))
            .options(selectinload(Voucher.entries))
            .order_by(Voucher.date, Voucher.number)
        ).all()
        openings = db.scalars(select(Opening).where(Opening.enterprise_id == ent.id)).all()
        payload["enterprises"][ent.eid] = {
            "name": ent.name,
            "vouchers": [
                {
                    "number": v.number,
                    "date": v.date,
                    "summary": v.summary,
                    "entries": [
                        {
                            "summary": e.summary,
                            "accountCode": e.account_code,
                            "accountName": e.account_name,
                            "debit": float(e.debit or 0),
                            "credit": float(e.credit or 0),
                        }
                        for e in v.entries
                    ],
                }
                for v in vouchers
            ],
            "openings": [
                {"period": o.period, "code": o.account_code, "name": o.account_name,
                 "debit": float(o.debit or 0), "credit": float(o.credit or 0)}
                for o in openings
            ],
        }
    name = f"state-{datetime.now().strftime('%Y%m%d-%H%M%S')}.json"
    path = BACKUP_DIR / name
    path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    db.add(AuditLog(action="backup.create", target=name))
    db.commit()
    return {"ok": True, "name": name, "bytes": path.stat().st_size}


@router.get("/backups/{name}")
def download_backup(name: str, _: User = Depends(require_admin)):
    safe = Path(name).name
    if not safe.startswith("state-") or not safe.endswith(".json"):
        raise HTTPException(400, "备份名不合法")
    path = BACKUP_DIR / safe
    if not path.is_file():
        raise HTTPException(404, "备份不存在")
    return FileResponse(path, media_type="application/json", filename=safe)
