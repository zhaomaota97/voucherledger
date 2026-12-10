"""操作日志：按账套查看审计轨迹。"""
from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import AuditLog, User
from ..security import current_user, resolve_enterprise

router = APIRouter()


@router.get("/audit")
def list_audit(
    eid: str, limit: int = 100, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> dict:
    ent = resolve_enterprise(db, user, eid)
    rows = db.scalars(
        select(AuditLog)
        .where(or_(AuditLog.enterprise_id == ent.id, AuditLog.enterprise_id.is_(None)))
        .order_by(AuditLog.id.desc())
        .limit(min(max(limit, 1), 500))
    ).all()
    return {
        "ok": True,
        "items": [
            {
                "id": a.id,
                "user_id": a.user_id,
                "action": a.action,
                "target": a.target,
                "detail": a.detail,
                "created_at": a.created_at.isoformat() if a.created_at else None,
            }
            for a in rows
        ],
    }
