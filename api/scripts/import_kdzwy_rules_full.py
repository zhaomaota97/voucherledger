"""导入账无忧完整规则：票据凭证模板(44)、科目现金流量映射(404)、现金流初始金额(29)。

数据来源：api/seed/ 下的抓取结果（浏览器会话内取到的 /gl/acctrule 与 /gj/cash 响应）。
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import create_engine, delete, select  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.models import CashflowItem, CashflowOpening, Enterprise, TicketVoucherTemplate  # noqa: E402

HERE = Path(__file__).resolve().parents[1]
SEED = HERE / "seed"

BILL_TO_TICKET = {
    "销售增值税发票": "1001",
    "采购增值税普通发票": "2001",
    "采购增值税专用发票": "2002",
    "费用票据": "4001",
    "银行票据": "3001",
}


def load(name: str):
    p = SEED / name
    if not p.exists():
        return None
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def import_ticket_templates(db: Session, ent: Enterprise) -> int:
    rows = load("ticket-templates-full.json") or []
    db.execute(delete(TicketVoucherTemplate).where(TicketVoucherTemplate.enterprise_id == ent.id))
    seq_by_type: dict[str, int] = {}
    for r in rows:
        ttype = r.get("newBillTypeName") or ""
        code = BILL_TO_TICKET.get(ttype, ttype)
        seq_by_type[code] = seq_by_type.get(code, 0) + 1
        db.add(
            TicketVoucherTemplate(
                enterprise_id=ent.id,
                ticket_type=code,
                seq=seq_by_type[code],
                settle_type=r.get("settlementName") or "",
                biz_type=r.get("businessName") or "",
                summary_template=r.get("fabstract") or "",
                entries=r.get("entries") or [],
            )
        )
    return len(rows)


def import_cashflow_items(db: Session, ent: Enterprise) -> int:
    total = 0
    db.execute(delete(CashflowItem).where(CashflowItem.enterprise_id == ent.id))
    for cls in (1, 2, 3, 4, 5, 6, 7):
        data = load(f"cashmap-class{cls}.json")
        if not data:
            continue
        items = ((data.get("data") or {}).get("items")) or []
        for it in items:
            number = it.get("number") or ""
            if not number:
                continue
            debit_maj = (it.get("debitMaj") or "").strip()
            credit_maj = (it.get("creditMaj") or "").strip()
            debit_addit = (it.get("debitAddit") or "").strip()
            credit_addit = (it.get("creditAddit") or "").strip()
            dc_type = it.get("dcType") or ""
            db.add(
                CashflowItem(
                    enterprise_id=ent.id,
                    account_code=number,
                    account_name=it.get("fullName") or "",
                    main_item=f"借:{debit_maj}|贷:{credit_maj}",
                    schedule_item=f"借:{debit_addit}|贷:{credit_addit}",
                    inflow_flag="借" if dc_type == "借" else "",
                    outflow_flag="贷" if dc_type == "贷" else "",
                )
            )
            total += 1
    return total


def import_cashflow_opening(db: Session, ent: Enterprise) -> int:
    data = load("cashflow-opening.json") or {}
    items = ((data.get("data") or {}).get("items")) or []
    db.execute(delete(CashflowOpening).where(CashflowOpening.enterprise_id == ent.id))
    n = 0
    for it in items:
        for side in ("0", "1"):
            name = (it.get(f"name_{side}") or "").strip()
            if not name:
                continue
            bal = (it.get(f"balance_{side}") or "").strip()
            amount = 0.0
            if bal:
                try:
                    amount = float(bal.replace(",", ""))
                except ValueError:
                    amount = 0.0
            db.add(
                CashflowOpening(
                    enterprise_id=ent.id,
                    item=name,
                    row_no=str(it.get(f"rownum_{side}") or ""),
                    amount=amount,
                )
            )
            n += 1
    return n


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--db-url", default=f"sqlite:///{(HERE / 'dev.db').as_posix()}")
    args = ap.parse_args()

    engine = create_engine(args.db_url, future=True)
    with Session(engine) as db:
        ent = db.scalar(select(Enterprise))
        if ent is None:
            print("没有账套，先跑 bootstrap")
            return
        t = import_ticket_templates(db, ent)
        c = import_cashflow_items(db, ent)
        o = import_cashflow_opening(db, ent)
        db.commit()
        print(f"票据凭证模板 {t} 条 / 科目现金流映射 {c} 条 / 现金流初始 {o} 条")


if __name__ == "__main__":
    main()
