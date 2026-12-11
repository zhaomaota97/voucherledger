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

@router.get("/cashflow/item-names")
def list_item_names(eid: str, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    """可选现金流量项目名：来自金蝶 findItem(type=0/1) 快照 + 科目映射里出现的项目。"""
    import json
    from pathlib import Path

    ent = resolve_enterprise(db, user, eid)
    names: list[dict] = []
    seen: set[str] = set()

    seed_dir = Path(__file__).resolve().parents[2] / "seed"
    for fname, group in (("cashflow-items-type1.json", "主表"), ("cashflow-items-type0.json", "补充资料")):
        path = seed_dir / fname
        if not path.exists():
            continue
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            continue
        items = (payload.get("data") or {}).get("items") or []
        for item in items:
            name = (item.get("name") or "").strip()
            if not name or name in seen:
                continue
            seen.add(name)
            names.append({"name": name, "group": group, "dc": item.get("dc", 0), "reportitem": item.get("reportitem", "")})

    rows = db.scalars(select(CashflowItem).where(CashflowItem.enterprise_id == ent.id)).all()
    for row in rows:
        for raw in (row.main_item or "", row.schedule_item or ""):
            for part in str(raw).replace("；", ";").split(";"):
                name = part.split(":")[-1].strip()
                if not name or name in seen or name == "现金及现金等价物":
                    continue
                seen.add(name)
                names.append({"name": name, "group": "科目映射", "dc": 0, "reportitem": ""})

    return {"ok": True, "items": names}
