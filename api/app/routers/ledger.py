"""账簿报表 API：总账 / 科目余额表 / 明细账 / 多栏账。

字段语义对齐金蝶在线会计：
- 余额表：beginDebit/beginCredit（期初）、debit/credit（本期）、ytdDebit/ytdCredit（本年累计）、endDebit/endCredit（期末）
- 总账：每条一级科目给出 期初余额 / 本期合计 / 本年累计 / 期末余额
"""
from __future__ import annotations

from collections import defaultdict

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Account, AppSetting, AuditLog, Opening, User, Voucher, VoucherEntry
from ..security import current_user, resolve_enterprise

router = APIRouter()

CASH_LEVEL = 4


def _r2(v: float) -> float:
    return round(v + 1e-9, 2)


def _period_months(period: str) -> list[str]:
    year = period[:4]
    end = int(period[4:6] or 12)
    return [f"{year}{m:02d}" for m in range(1, end + 1)]


def _load(
    db: Session,
    enterprise_id: int,
    period: str,
    account: str | None = None,
    ytd: bool = True,
):
    """返回 (openings, 本期分录, 本年分录)"""
    opens = db.scalars(
        select(Opening).where(Opening.enterprise_id == enterprise_id, Opening.period == f"{period[:4]}-{period[4:6]}")
    ).all()
    months = _period_months(period) if ytd else [period]

    rows = db.execute(
        select(VoucherEntry.account_code, VoucherEntry.account_name, VoucherEntry.debit, VoucherEntry.credit, Voucher.date)
        .join(Voucher, Voucher.id == VoucherEntry.voucher_id)
        .where(Voucher.enterprise_id == enterprise_id, Voucher.deleted_at.is_(None))
    ).all()

    cur = defaultdict(lambda: [0.0, 0.0])
    ytd_map = defaultdict(lambda: [0.0, 0.0])
    for code, name, debit, credit, date in rows:
        p = (date or "")[:7].replace("-", "")
        if account and not str(code or "").startswith(account):
            continue
        if p == period:
            cur[code][0] += float(debit or 0)
            cur[code][1] += float(credit or 0)
        if p in months:
            ytd_map[code][0] += float(debit or 0)
            ytd_map[code][1] += float(credit or 0)
    return opens, cur, ytd_map, rows


def _accounts(db: Session, enterprise_id: int) -> dict[str, Account]:
    rows = db.scalars(select(Account).where(Account.enterprise_id == enterprise_id)).all()
    return {a.code: a for a in rows}


@router.get("/report/trial")
def trial(
    eid: str,
    period: str = Query(..., description="YYYYMM"),
    from_level: int = 1,
    to_level: int = 1,
    include_item: int = 0,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    ent = resolve_enterprise(db, user, eid)
    opens, cur, ytd, _ = _load(db, ent.id, period)
    accs = _accounts(db, ent.id)

    # 按级次汇总：一级 = 科目编码前 4 位
    kf = (lambda c: str(c or "")[:4]) if from_level == 1 else (lambda c: str(c or ""))

    begin = defaultdict(lambda: [0.0, 0.0])
    for o in opens:
        begin[kf(o.account_code)][0] += float(o.debit or 0)
        begin[kf(o.account_code)][1] += float(o.credit or 0)

    cur_l = defaultdict(lambda: [0.0, 0.0])
    for k, (d, c) in cur.items():
        cur_l[kf(k)][0] += d
        cur_l[kf(k)][1] += c
    ytd_l = defaultdict(lambda: [0.0, 0.0])
    for k, (d, c) in ytd.items():
        ytd_l[kf(k)][0] += d
        ytd_l[kf(k)][1] += c

    codes = sorted(set(begin) | set(cur_l) | set(ytd_l))
    rows = []
    for code in codes:
        acc = accs.get(code)
        bd, bc = begin.get(code, [0.0, 0.0])
        d, c = cur_l.get(code, [0.0, 0.0])
        yd, yc = ytd_l.get(code, [0.0, 0.0])
        end_net = bd - bc + d - c
        if abs(bd) + abs(bc) + abs(d) + abs(c) + abs(yd) + abs(yc) < 0.005:
            continue
        rows.append(
            {
                "number": code,
                "name": acc.name if acc else "",
                "beginDebit": _r2(bd - bc) if (bd - bc) >= 0 else 0.0,
                "beginCredit": _r2(bc - bd) if (bd - bc) < 0 else 0.0,
                "debit": _r2(d),
                "credit": _r2(c),
                "ytdDebit": _r2(yd),
                "ytdCredit": _r2(yc),
                "endDebit": _r2(end_net) if end_net >= 0 else 0.0,
                "endCredit": _r2(-end_net) if end_net < 0 else 0.0,
            }
        )
    return {"ok": True, "total": len(rows), "rows": rows}


@router.get("/report/general")
def general(
    eid: str,
    period: str = Query(..., description="YYYYMM"),
    level: int = 1,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    ent = resolve_enterprise(db, user, eid)
    opens, cur, ytd, _ = _load(db, ent.id, period)
    accs = _accounts(db, ent.id)

    begin = defaultdict(lambda: [0.0, 0.0])
    for o in opens:
        begin[o.account_code[:4]][0] += float(o.debit or 0)
        begin[o.account_code[:4]][1] += float(o.credit or 0)
    cur4 = defaultdict(lambda: [0.0, 0.0])
    for k, (d, c) in cur.items():
        cur4[k[:4]][0] += d
        cur4[k[:4]][1] += c
    ytd4 = defaultdict(lambda: [0.0, 0.0])
    for k, (d, c) in ytd.items():
        ytd4[k[:4]][0] += d
        ytd4[k[:4]][1] += c

    rows = []
    for code in sorted(set(begin) | set(cur4) | set(ytd4)):
        acc = accs.get(code)
        bd, bc = begin.get(code, [0.0, 0.0])
        d, c = cur4.get(code, [0.0, 0.0])
        yd, yc = ytd4.get(code, [0.0, 0.0])
        end = bd - bc + d - c
        rows.append(
            {
                "number": code,
                "name": acc.name if acc else "",
                "beginBalance": _r2(abs(bd - bc)),
                "beginDcType": "借" if (bd - bc) >= 0 else "贷",
                "periodDebit": _r2(d),
                "periodCredit": _r2(c),
                "ytdDebit": _r2(yd),
                "ytdCredit": _r2(yc),
                "dcType": "借" if end >= 0 else "贷",
                "endBalance": _r2(abs(end)),
            }
        )
    return {"ok": True, "total": len(rows), "rows": rows}


@router.get("/report/detail")
def detail(
    eid: str,
    period: str = Query(..., description="YYYYMM"),
    account: str = Query(..., description="科目编码前缀"),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    ent = resolve_enterprise(db, user, eid)
    opens, cur, ytd, rows = _load(db, ent.id, period, account)
    accs = _accounts(db, ent.id)
    acc = accs.get(account[:4])

    begin = 0.0
    for o in opens:
        if o.account_code.startswith(account):
            begin += float(o.debit or 0) - float(o.credit or 0)

    # 金蝶明细账要显示「凭证字号 + 摘要」，这里单独取
    detail_rows = db.execute(
        select(
            VoucherEntry.account_code,
            VoucherEntry.account_name,
            VoucherEntry.summary,
            VoucherEntry.debit,
            VoucherEntry.credit,
            Voucher.date,
            Voucher.number,
            Voucher.id,
        )
        .join(Voucher, Voucher.id == VoucherEntry.voucher_id)
        .where(Voucher.enterprise_id == ent.id, Voucher.deleted_at.is_(None))
    ).all()

    lines = []
    balance = begin
    for code, name, summary, debit, credit, date, number, voucher_id in detail_rows:
        p = (date or "")[:7].replace("-", "")
        if p != period or not str(code or "").startswith(account):
            continue
        debit = float(debit or 0)
        credit = float(credit or 0)
        balance += debit - credit
        lines.append(
            {
                "date": date,
                "number": number,
                "voucherId": voucher_id,
                "summary": summary or "",
                "accountCode": code,
                "accountName": name,
                "debit": _r2(debit),
                "credit": _r2(credit),
                "balance": _r2(balance),
                "dcType": "借" if balance >= 0 else "贷",
            }
        )
    lines.sort(key=lambda x: (x["date"] or "", x["number"] or ""))

    # 本期合计 / 本年累计
    pdeb = sum(v[0] for k, v in cur.items() if str(k).startswith(account))
    pcre = sum(v[1] for k, v in cur.items() if str(k).startswith(account))
    ydeb = sum(v[0] for k, v in ytd.items() if str(k).startswith(account))
    ycre = sum(v[1] for k, v in ytd.items() if str(k).startswith(account))

    return {
        "ok": True,
        "account": account,
        "accountName": acc.name if acc else "",
        "beginBalance": _r2(begin),
        "rows": lines,
        "periodTotal": {"debit": _r2(pdeb), "credit": _r2(pcre)},
        "yearTotal": {"debit": _r2(ydeb), "credit": _r2(ycre)},
        "endBalance": _r2(balance),
    }


@router.get("/report/multicolumn")
def multicolumn(
    eid: str,
    period: str = Query(..., description="YYYYMM"),
    parent: str = Query(..., description="上级科目编码"),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    ent = resolve_enterprise(db, user, eid)
    opens, cur, ytd, rows = _load(db, ent.id, period, parent)
    accs = _accounts(db, ent.id)
    children = [a for a in accs.values() if a.code.startswith(parent) and a.code != parent]
    columns = [{"code": a.code, "name": a.name} for a in sorted(children, key=lambda a: a.code)] or [
        {"code": parent, "name": accs.get(parent).name if accs.get(parent) else ""}
    ]

    by_month: dict[str, dict[str, float]] = defaultdict(dict)
    for code, name, debit, credit, date in rows:
        p = (date or "")[:7]
        if not p or not str(code or "").startswith(parent):
            continue
        col = next((c["code"] for c in columns if code.startswith(c["code"])), columns[0]["code"])
        by_month[p][col] = by_month[p].get(col, 0.0) + float(debit or 0) - float(credit or 0)

    out_rows = []
    for p in sorted(by_month):
        rec = {c["code"]: _r2(by_month[p].get(c["code"], 0.0)) for c in columns}
        rec["period"] = p
        rec["total"] = _r2(sum(rec[c["code"]] for c in columns))
        out_rows.append(rec)
    return {"ok": True, "columns": columns, "rows": out_rows}

# ------------------------------------------------------------------ 结账 / 反结账

class CloseIn(BaseModel):
    period: str


def _closed_key(enterprise_id: int) -> str:
    return f"closed_periods:{enterprise_id}"


@router.get("/periods")
def list_period_status(eid: str, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    from ..models import AppSetting

    ent = resolve_enterprise(db, user, eid)
    row = db.get(AppSetting, _closed_key(ent.id))
    closed = list((row.value or {}).get("items") or []) if row else []
    return {"ok": True, "closed": closed}


@router.post("/periods/close")
def close_period(eid: str, data: CloseIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    from ..models import AppSetting

    ent = resolve_enterprise(db, user, eid)
    key = _closed_key(ent.id)
    row = db.get(AppSetting, key)
    items = set((row.value or {}).get("items") or []) if row else set()
    if data.period in items:
        return {"ok": True, "closed": sorted(items), "note": "已结账"}
    items.add(data.period)
    if row is None:
        db.add(AppSetting(key=key, value={"items": sorted(items)}, note="已结账期间"))
    else:
        row.value = {"items": sorted(items)}
    db.add(AuditLog(user_id=user.id, enterprise_id=ent.id, action="period.close", target=data.period))
    db.commit()
    return {"ok": True, "closed": sorted(items)}


@router.post("/periods/unclose")
def unclose_period(eid: str, data: CloseIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    """误操作还原：仅允许从最后一个已结账期间往回取消。"""
    from ..models import AppSetting

    ent = resolve_enterprise(db, user, eid)
    key = _closed_key(ent.id)
    row = db.get(AppSetting, key)
    items = sorted((row.value or {}).get("items") or []) if row else []
    if data.period not in items:
        raise HTTPException(400, "该期间未结账")
    if items[-1] != data.period:
        raise HTTPException(400, f"只能取消最后一个已结账期间（当前为 {items[-1]}）")
    items.remove(data.period)
    if row is None:
        db.add(AppSetting(key=key, value={"items": items}, note="已结账期间"))
    else:
        row.value = {"items": items}
    db.add(AuditLog(user_id=user.id, enterprise_id=ent.id, action="period.unclose", target=data.period))
    db.commit()
    return {"ok": True, "closed": items}
