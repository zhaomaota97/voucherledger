"""管理空间：仅 admin 可访问。"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import AppSetting, AuditLog, Enterprise, User, Voucher
from ..security import hash_password, require_admin

router = APIRouter()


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
