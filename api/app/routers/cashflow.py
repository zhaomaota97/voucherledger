"""现金流量：科目映射 + 初始金额。"""
from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import CashflowItem, CashflowOpening, User
from ..security import current_user, resolve_enterprise

router = APIRouter()


class CashflowItemIn(BaseModel):
    account_code: str
    account_name: str = ""
    main_item: str = ""
    schedule_item: str = ""
    inflow_flag: str = ""
    outflow_flag: str = ""


class CashflowOpeningIn(BaseModel):
    item: str
    row_no: str = ""
    amount: float = 0


@router.get("/cashflow/items")
def list_items(eid: str, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    ent = resolve_enterprise(db, user, eid)
    rows = db.scalars(
        select(CashflowItem).where(CashflowItem.enterprise_id == ent.id).order_by(CashflowItem.account_code)
    ).all()
    return {
        "ok": True,
        "items": [
            {
                "account_code": r.account_code,
                "account_name": r.account_name,
                "main_item": r.main_item,
                "schedule_item": r.schedule_item,
                "inflow_flag": r.inflow_flag,
                "outflow_flag": r.outflow_flag,
            }
            for r in rows
        ],
    }


@router.put("/cashflow/items")
def replace_items(
    eid: str, items: list[CashflowItemIn], user: User = Depends(current_user), db: Session = Depends(get_db)
) -> dict:
    ent = resolve_enterprise(db, user, eid)
    db.execute(delete(CashflowItem).where(CashflowItem.enterprise_id == ent.id))
    for it in items:
        db.add(
            CashflowItem(
                enterprise_id=ent.id,
                account_code=it.account_code,
                account_name=it.account_name,
                main_item=it.main_item,
                schedule_item=it.schedule_item,
                inflow_flag=it.inflow_flag,
                outflow_flag=it.outflow_flag,
            )
        )
    db.commit()
    return {"ok": True, "count": len(items)}


@router.get("/cashflow/opening")
def list_opening(eid: str, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    ent = resolve_enterprise(db, user, eid)
    rows = db.scalars(select(CashflowOpening).where(CashflowOpening.enterprise_id == ent.id)).all()
    return {
        "ok": True,
        "items": [{"item": r.item, "row_no": r.row_no, "amount": float(r.amount or 0)} for r in rows],
    }


@router.put("/cashflow/opening")
def replace_opening(
    eid: str, items: list[CashflowOpeningIn], user: User = Depends(current_user), db: Session = Depends(get_db)
) -> dict:
    ent = resolve_enterprise(db, user, eid)
    db.execute(delete(CashflowOpening).where(CashflowOpening.enterprise_id == ent.id))
    for it in items:
        db.add(CashflowOpening(enterprise_id=ent.id, item=it.item, row_no=it.row_no, amount=it.amount))
    db.commit()
    return {"ok": True, "count": len(items)}
