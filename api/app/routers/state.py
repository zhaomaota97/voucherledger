"""兼容层：保持旧的 `/api/state` 契约，内部改由 PostgreSQL 存储。

前端 `src/bookkeeping/remote.ts` 直接调用这里，因此无需改动页面逻辑。
"""
from __future__ import annotations

import json
from collections import defaultdict
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session, selectinload

from ..db import get_db
from ..models import Account, AppSetting, Attachment, Enterprise, Invoice, Opening, User, Voucher, VoucherEntry
from ..security import current_user, user_enterprise_ids

router = APIRouter()

# /api/state 结果缓存：整份账套 JSON 序列化很贵（1MB+），同一版本直接复用
_STATE_CACHE: dict[str, tuple[str, dict, str]] = {}


def _state_version(db: Session) -> str:
    import uuid as _uuid

    row = db.get(AppSetting, "state_version")
    if row is None or not (row.value or {}).get("v"):
        if row is None:
            row = AppSetting(key="state_version", value={})
            db.add(row)
        row.value = {"v": _uuid.uuid4().hex, "n": int((row.value or {}).get("n") or 0)}
        db.commit()
    return str((row.value or {}).get("v") or "")


def _bump_state_version(db: Session) -> None:
    import uuid as _uuid

    row = db.get(AppSetting, "state_version")
    if row is None:
        row = AppSetting(key="state_version", value={})
        db.add(row)
    row.value = {"v": _uuid.uuid4().hex, "n": int((row.value or {}).get("n") or 0) + 1}


def _load_cashflow(v: Voucher) -> list:
    """金蝶「现金流量项目指定」原始行（主表/附表）。"""
    try:
        return json.loads(v.cashflow_json or "[]")
    except Exception:
        return []


def _opt_num(value):
    """空字符串 / None 统一转 None，避免 Numeric 列报错。"""
    try:
        if value is None or value == "":
            return None
        return float(value)
    except (TypeError, ValueError):
        return None


def _voucher_out(v: Voucher, attach_count: int | None = None, maker_name: str = "") -> dict:
    return {
        "id": v.number,
        "number": v.number,
        "date": v.date,
        "summary": v.summary,
        "status": v.status,
        "createdBy": maker_name or "",
        "reviewedBy": v.reviewed_by or "",
        "reviewedAt": v.reviewed_at or "",
        "source": v.source,
        "templateName": v.template_name,
        "invoiceIds": [],
        "attachCount": int(v.attach_count or 0),
        "attachmentCount": int(attach_count or 0),
        "cashflow": _load_cashflow(v),
        "entries": [
            {
                "id": f"{v.number}-{e.seq}",
                "summary": e.summary,
                "accountCode": e.account_code,
                "accountName": e.account_name,
                "debit": float(e.debit or 0),
                "credit": float(e.credit or 0),
                "qty": float(e.qty) if e.qty is not None else None,
                "price": float(e.price) if e.price is not None else None,
                "currency": e.currency or None,
                "amountFx": float(e.amount_fx) if e.amount_fx is not None else None,
                "rate": float(e.rate) if e.rate is not None else None,
                "cashflowItem": e.cashflow_item or None,
            }
            for e in v.entries
        ],
    }


@router.get("/state")
def get_state(request: Request, user: User = Depends(current_user), db: Session = Depends(get_db)):
    version = _state_version(db)
    etag = 'W/"%s"' % version
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers={"ETag": etag})
    cache_key = f"{user.id}:{version}"
    cached = _STATE_CACHE.get(cache_key)
    if cached is None:
        # 跨进程缓存：整份序列化后的 JSON 存库，多 worker 也能命中
        row = db.get(AppSetting, "state_body_cache")
        if row is not None and (row.value or {}).get("version") == version:
            cached = (row.value or {}).get("body") or None
    if cached is not None:
        _STATE_CACHE[cache_key] = cached
        return Response(
            content=cached,
            media_type="application/json",
            headers={"ETag": etag, "Cache-Control": "private, no-cache"},
        )
    result = _build_state_payload(user, db)
    body = json.dumps(result, ensure_ascii=False, separators=(",", ":"))
    row = db.get(AppSetting, "state_body_cache")
    if row is None:
        row = AppSetting(key="state_body_cache", value={})
        db.add(row)
    row.value = {"version": version, "body": body}
    db.commit()
    if len(_STATE_CACHE) > 8:
        _STATE_CACHE.clear()
    _STATE_CACHE[cache_key] = body
    return Response(
        content=body,
        media_type="application/json",
        headers={"ETag": etag, "Cache-Control": "private, no-cache"},
    )
def _build_state_payload(user: User, db: Session) -> dict:
    ids = user_enterprise_ids(db, user)
    if not ids:
        # 新账号：返回空账套状态，前端会正常降级
        return {"ok": True, "payload": None, "updatedAt": None, "empty": True}

    ents = db.scalars(select(Enterprise).where(Enterprise.id.in_(ids))).all()
    data_by_ent: dict[str, dict] = {}

    for ent in ents:
        vouchers = db.scalars(
            select(Voucher)
            .where(Voucher.enterprise_id == ent.id, Voucher.deleted_at.is_(None))
            .options(selectinload(Voucher.entries))
            .order_by(Voucher.date, Voucher.number)
        ).all()
        maker_ids = {v.created_by for v in vouchers if v.created_by}
        maker_names = (
            {
                u.id: (u.display_name or u.account)
                for u in db.scalars(select(User).where(User.id.in_(maker_ids)))
            }
            if maker_ids
            else {}
        )
        accounts = db.scalars(select(Account).where(Account.enterprise_id == ent.id).order_by(Account.code)).all()
        openings = db.scalars(select(Opening).where(Opening.enterprise_id == ent.id)).all()
        invoices = db.scalars(select(Invoice).where(Invoice.enterprise_id == ent.id)).all()

        openings_map: dict[str, list] = defaultdict(list)
        for o in openings:
            openings_map[o.period].append(
                {"code": o.account_code, "name": o.account_name, "debit": float(o.debit or 0), "credit": float(o.credit or 0)}
            )

        attach_counts = {
            vid: int(total or 0)
            for vid, total in db.execute(
                select(Attachment.voucher_id, func.count())
                .where(Attachment.enterprise_id == ent.id, Attachment.voucher_id.is_not(None))
                .group_by(Attachment.voucher_id)
            ).all()
        }
        data_by_ent[ent.eid] = {
            "vouchers": [
                _voucher_out(v, attach_counts.get(v.id, 0), maker_names.get(v.created_by, ""))
                for v in vouchers
            ],
            "accounts": [
                {
                    "code": a.code,
                    "name": a.name,
                    "category": a.category,
                    "direction": a.direction,
                    "isCash": a.is_cash,
                    "status": a.status,
                }
                for a in accounts
            ],
            "openings": dict(openings_map),
            "invoices": [
                {
                    "id": i.id,
                    "number": i.number,
                    "code": i.code,
                    "direction": i.direction,
                    "issueDate": i.issue_date,
                    "counterparty": i.counterparty,
                    "amount": float(i.amount or 0),
                    "tax": float(i.tax or 0),
                    "total": float(i.total or 0),
                    "taxRate": float(i.tax_rate or 0),
                    "status": i.status,
                    "templateName": i.template_name,
                }
                for i in invoices
            ],
            "share": {},
        }

    first_eid = ents[0].eid if ents else None
    payload = {
        "version": 2,
        "scope": "enterprise",
        "enterpriseId": first_eid,
        "dataByEnterprise": data_by_ent,
        "enterprises": [
            {
                "id": e.eid,
                "name": e.name,
                "taxpayerType": e.taxpayer_type,
                "period": e.period,
            }
            for e in ents
        ],
        "audit": [],
        "savedAt": datetime.now().isoformat(timespec="seconds"),
    }
    return {"ok": True, "payload": payload, "updatedAt": datetime.now().isoformat(timespec="seconds")}


@router.put("/state")
def put_state(body: dict, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    """整包写回。内部按表拆分，先清后插（保留期初与附件，避免误删上传文件）。"""
    payload = body.get("payload") if isinstance(body, dict) and "payload" in body else body
    if not isinstance(payload, dict) or "dataByEnterprise" not in payload:
        raise HTTPException(400, "payload 结构错误")

    ids = set(user_enterprise_ids(db, user))
    if not ids:
        raise HTTPException(403, "当前账号没有可写账套")

    written = 0
    for eid, data in payload["dataByEnterprise"].items():
        ent = db.scalar(select(Enterprise).where(Enterprise.eid == eid))
        if ent is None or ent.id not in ids:
            continue

        # 按「凭证字号」做 upsert：不再删光重建，否则凭证 id 每次都变，
        # attachments.voucher_id 会被外键 ON DELETE SET NULL 清空。
        existing = {
            v.number: v
            for v in db.scalars(select(Voucher).where(Voucher.enterprise_id == ent.id)).all()
        }

        number_to_voucher: dict[str, Voucher] = {}
        invoice_to_number: dict[str, str] = {}
        incoming: set[str] = set()
        for v in data.get("vouchers") or []:
            for inv_id in v.get("invoiceIds") or []:
                invoice_to_number[inv_id] = v.get("number") or ""

        for v in data.get("vouchers") or []:
            number = v.get("number") or v.get("id") or ""
            if not number:
                continue
            incoming.add(number)
            date = v.get("date") or ""
            voucher = existing.get(number)
            if voucher is None:
                voucher = Voucher(enterprise_id=ent.id, number=number)
                # 只有新建的凭证才记制单人，避免历史凭证被回填成当前用户
                voucher.created_by = user.id
                db.add(voucher)
            if voucher.deleted_at is not None:
                voucher.deleted_at = None
            voucher.date = date
            voucher.period = date[:7]
            voucher.summary = v.get("summary") or ""
            voucher.status = v.get("status") or "posted"
            voucher.reviewed_by = v.get("reviewedBy") or ""
            voucher.reviewed_at = v.get("reviewedAt") or ""
            voucher.source = v.get("source") or "manual"
            voucher.template_name = v.get("templateName") or ""
            voucher.attach_count = int(v.get("attachCount") or len(v.get("attachments") or []))
            cashflow_rows = v.get("cashflow") or []
            if cashflow_rows or not (voucher.cashflow_json or ''):
                voucher.cashflow_json = json.dumps(cashflow_rows, ensure_ascii=False)
            db.flush()

            # 只重写这张凭证的分录（凭证 id 保持不变）
            # 保护：payload 里分录为空、而库里已有分录时，保留库里的，避免误清
            incoming_entries = v.get("entries") or []
            if not incoming_entries:
                has_rows = db.scalar(
                    select(func.count()).select_from(VoucherEntry).where(VoucherEntry.voucher_id == voucher.id)
                )
                if has_rows:
                    written += 1
                    number_to_voucher[number] = voucher
                    continue
            db.execute(delete(VoucherEntry).where(VoucherEntry.voucher_id == voucher.id))
            for seq, e in enumerate(v.get("entries") or [], 1):
                db.add(
                    VoucherEntry(
                        voucher_id=voucher.id,
                        seq=seq,
                        summary=e.get("summary") or "",
                        account_code=e.get("accountCode") or "",
                        account_name=e.get("accountName") or "",
                        debit=e.get("debit") or 0,
                        credit=e.get("credit") or 0,
                        qty=_opt_num(e.get("qty")),
                        price=_opt_num(e.get("price")),
                        currency=(e.get("currency") or None),
                        amount_fx=_opt_num(e.get("amountFx")),
                        rate=_opt_num(e.get("rate")),
                        cashflow_item=(e.get("cashflowItem") or None),
                    )
                )
            written += 1
            number_to_voucher[number] = voucher

        # 科目表：前端把整张表放在 payload 里，这里按 code upsert（不删，避免误删被凭证引用的科目）
        incoming_accounts = data.get("accounts") or []
        if incoming_accounts:
            existing_accounts = {
                a.code: a
                for a in db.scalars(select(Account).where(Account.enterprise_id == ent.id)).all()
            }
            for a in incoming_accounts:
                code = str(a.get("code") or "").strip()
                if not code:
                    continue
                acc = existing_accounts.get(code)
                if acc is None:
                    acc = Account(enterprise_id=ent.id, code=code, name=str(a.get("name") or code))
                    db.add(acc)
                if a.get("name"):
                    acc.name = str(a["name"])[:128]
                if a.get("category"):
                    acc.category = str(a["category"])
                if a.get("direction"):
                    acc.direction = str(a["direction"])
                acc.is_cash = bool(a.get("isCash"))
                acc.status = str(a.get("status") or "enabled")
            db.flush()

        # 本次数据里已经没有的凭证：软删除（进回收站），不是直接物理删除
        gone = [v for num, v in existing.items() if num not in incoming and v.deleted_at is None]
        if gone:
            gone_ids = [v.id for v in gone]
            db.execute(
                update(Voucher)
                .where(Voucher.id.in_(gone_ids))
                .values(deleted_at=datetime.now(timezone.utc))
            )
        db.execute(delete(Invoice).where(Invoice.enterprise_id == ent.id))

        # 发票：按「凭证的 invoiceIds」回填 voucher_id，凭证册据此成组
        for inv in data.get("invoices") or []:
            inv_id = inv.get("id") or ""
            if not inv_id:
                continue
            vnum = invoice_to_number.get(inv_id) or ""
            link = number_to_voucher.get(vnum)
            db.add(
                Invoice(
                    id=inv_id,
                    enterprise_id=ent.id,
                    number=inv.get("number") or "",
                    code=inv.get("code") or "",
                    direction=inv.get("direction") or "input",
                    issue_date=inv.get("date") or "",
                    counterparty=inv.get("counterparty") or "",
                    amount=inv.get("amount") or 0,
                    tax=inv.get("tax") or 0,
                    total=inv.get("total") or 0,
                    tax_rate=inv.get("taxRate") or 0,
                    status=inv.get("status") or "pending",
                    template_name=inv.get("templateName") or "",
                    voucher_id=link.id if link else None,
                )
            )
    db.commit()
    _bump_state_version(db)
    db.commit()
    _STATE_CACHE.clear()
    return {"ok": True, "vouchers": written, "updatedAt": datetime.now().isoformat(timespec="seconds")}


@router.post("/state/reset-maker")
def reset_maker(user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    """一次性维护：清空历史凭证被误回填的制单人（只清今天之前创建的凭证）。"""
    ids = user_enterprise_ids(db, user)
    if not ids:
        return {"ok": True, "cleared": 0}
    cutoff = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    result = db.execute(
        update(Voucher)
        .where(
            Voucher.enterprise_id.in_(ids),
            Voucher.created_at < cutoff,
            Voucher.created_by.is_not(None),
        )
        .values(created_by=None)
    )
    db.commit()
    return {"ok": True, "cleared": result.rowcount or 0}

@router.post("/state/repair-entries")
def repair_entries(user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    """一次性维护：清理异常膨胀的凭证分录（>200 行且大量完全重复时去重）。"""
    ids = user_enterprise_ids(db, user)
    if not ids:
        return {"ok": True, "vouchers": 0, "removed": 0}
    removed_total = 0
    fixed = 0
    for ent in db.scalars(select(Enterprise).where(Enterprise.id.in_(ids))).all():
        vouchers = db.scalars(
            select(Voucher)
            .where(Voucher.enterprise_id == ent.id)
            .options(selectinload(Voucher.entries))
        ).all()
        for v in vouchers:
            rows = list(v.entries)
            if len(rows) <= 200:
                continue
            seen: set = set()
            keep = []
            for e in rows:
                key = (
                    e.summary, e.account_code, e.account_name, float(e.debit or 0), float(e.credit or 0),
                    e.qty, e.price, e.currency, e.amount_fx, e.rate, e.cashflow_item,
                )
                if key in seen:
                    continue
                seen.add(key)
                keep.append(e)
            if len(keep) == len(rows):
                continue
            keep_ids = {e.id for e in keep}
            for e in rows:
                if e.id not in keep_ids:
                    db.delete(e)
            removed_total += len(rows) - len(keep)
            fixed += 1
            for i, e in enumerate(keep, 1):
                e.seq = i
    _bump_state_version(db)
    db.commit()
    _STATE_CACHE.clear()
    return {"ok": True, "vouchers": fixed, "removed": removed_total}

@router.post("/state/repair-accounts")
def repair_accounts(user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    """一次性维护：凭证引用了但科目表里没有的科目，按编码前缀推断类别补建。"""
    ids = user_enterprise_ids(db, user)
    created = 0
    details = []
    for ent in db.scalars(select(Enterprise).where(Enterprise.id.in_(ids))).all():
        known = {a.code for a in db.scalars(select(Account).where(Account.enterprise_id == ent.id)).all()}
        rows = db.execute(
            select(VoucherEntry.account_code, VoucherEntry.account_name)
            .join(Voucher, Voucher.id == VoucherEntry.voucher_id)
            .where(Voucher.enterprise_id == ent.id, Voucher.deleted_at.is_(None))
        ).all()
        names: dict[str, str] = {}
        for code, name in rows:
            if code and code not in known and code not in names:
                names[code] = name or code
        for code, name in names.items():
            head = code[0]
            category = {"1": "asset", "2": "liability", "3": "equity", "4": "equity"}.get(head, "profit")
            direction = "debit" if category in ("asset",) or (category == "profit" and head in ("5",)) else "credit"
            if category == "profit":
                direction = "credit" if head == "5" else "debit"
            db.add(
                Account(
                    enterprise_id=ent.id,
                    code=code,
                    name=name[:128],
                    category=category,
                    direction=direction,
                    is_cash=code[:4] in ("1001", "1002", "1012"),
                    status="enabled",
                )
            )
            created += 1
            details.append({"eid": ent.eid, "code": code, "name": name, "category": category})
    if created:
        _bump_state_version(db)
        db.commit()
        _STATE_CACHE.clear()
    return {"ok": True, "created": created, "details": details}
