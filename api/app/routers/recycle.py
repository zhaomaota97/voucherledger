"""凭证回收站：软删除凭证的查看、恢复与彻底删除。"""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..db import get_db
from ..models import AuditLog, User, Voucher
from ..security import current_user, resolve_enterprise

router = APIRouter()


@router.get("/recycle")
def list_deleted(eid: str, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    ent = resolve_enterprise(db, user, eid)
    rows = db.scalars(
        select(Voucher)
        .where(Voucher.enterprise_id == ent.id, Voucher.deleted_at.is_not(None))
        .options(selectinload(Voucher.entries))
        .order_by(Voucher.deleted_at.desc())
    ).all()
    return {
        "ok": True,
        "items": [
            {
                "id": v.id,
                "number": v.number,
                "date": v.date,
                "summary": v.summary,
                "deleted_at": v.deleted_at.isoformat() if v.deleted_at else None,
                "entries": len(v.entries),
                "amount": float(sum(e.debit or 0 for e in v.entries)),
            }
            for v in rows
        ],
    }


@router.post("/recycle/{vid}/restore")
def restore(eid: str, vid: int, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    ent = resolve_enterprise(db, user, eid)
    v = db.get(Voucher, vid)
    if v is None or v.enterprise_id != ent.id:
        raise HTTPException(404, "凭证不存在")
    clash = db.scalar(
        select(Voucher.id).where(
            Voucher.enterprise_id == ent.id,
            Voucher.number == v.number,
            Voucher.deleted_at.is_(None),
            Voucher.id != v.id,
        )
    )
    if clash:
        raise HTTPException(409, "该凭证号已被占用，请先整理凭证号再恢复")
    v.deleted_at = None
    db.add(AuditLog(user_id=user.id, enterprise_id=ent.id, action="voucher.restore", target=v.number))
    db.commit()
    return {"ok": True}


@router.delete("/recycle/{vid}")
def purge(eid: str, vid: int, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    ent = resolve_enterprise(db, user, eid)
    v = db.get(Voucher, vid)
    if v is None or v.enterprise_id != ent.id:
        raise HTTPException(404, "凭证不存在")
    number = v.number
    db.delete(v)
    db.add(AuditLog(user_id=user.id, enterprise_id=ent.id, action="voucher.purge", target=number))
    db.commit()
    return {"ok": True}


@router.post("/vouchers/{vid}/soft-delete")
def soft_delete(eid: str, vid: int, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    ent = resolve_enterprise(db, user, eid)
    v = db.get(Voucher, vid)
    if v is None or v.enterprise_id != ent.id:
        raise HTTPException(404, "凭证不存在")
    v.deleted_at = datetime.now(timezone.utc)
    db.add(AuditLog(user_id=user.id, enterprise_id=ent.id, action="voucher.delete", target=v.number))
    db.commit()
    return {"ok": True}
