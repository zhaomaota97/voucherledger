"""账套列表：普通用户只看自己的，admin 看全部。"""
from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Enterprise, User
from ..security import current_user, user_enterprise_ids

router = APIRouter()


@router.get("")
def list_enterprises(user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    ids = user_enterprise_ids(db, user)
    rows = db.scalars(select(Enterprise).where(Enterprise.id.in_(ids))).all() if ids else []
    return {
        "ok": True,
        "items": [
            {
                "eid": e.eid,
                "name": e.name,
                "credit_code": e.credit_code,
                "taxpayer_type": e.taxpayer_type,
                "period": e.period,
            }
            for e in rows
        ],
    }
