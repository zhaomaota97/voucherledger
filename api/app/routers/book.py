"""凭证册：把「凭证 + 发票 + 附件影像」成组呈现，并支持影像上传与绑定。"""
from __future__ import annotations

import hashlib
import mimetypes
from urllib.parse import quote
import re
import shutil
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session, selectinload

from ..config import get_settings
from ..db import get_db
from ..models import Attachment, AuditLog, Invoice, User, Voucher, VoucherEntry
from ..security import current_user, resolve_enterprise

router = APIRouter()
settings = get_settings()
STORAGE = Path(settings.storage_dir)
UPLOAD_DIR = STORAGE / "invoice-images"
ALLOWED = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".pdf", ".ofd", ".xlsx", ".xls", ".doc", ".docx", ".csv", ".txt", ".zip"}


def period_of(date: str) -> str:
    return (date or "")[:7]


@router.get("/book")
def book(
    eid: str,
    period: str | None = None,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    ent = resolve_enterprise(db, user, eid)
    stmt = (
        select(Voucher)
        .where(Voucher.enterprise_id == ent.id, Voucher.deleted_at.is_(None))
        .options(selectinload(Voucher.entries))
        .order_by(Voucher.date, Voucher.number)
    )
    vouchers = db.scalars(stmt).all()
    invoices = db.scalars(select(Invoice).where(Invoice.enterprise_id == ent.id)).all()
    attachments = db.scalars(select(Attachment).where(Attachment.enterprise_id == ent.id)).all()

    by_voucher_inv: dict[int, list] = {}
    for inv in invoices:
        if inv.voucher_id:
            by_voucher_inv.setdefault(inv.voucher_id, []).append(inv)
    by_voucher_att: dict[int, list] = {}
    for att in attachments:
        if att.voucher_id:
            by_voucher_att.setdefault(att.voucher_id, []).append(att)

    groups = []
    for v in vouchers:
        if period and period_of(v.date) != period:
            continue
        groups.append(
            {
                "id": v.id,
                "number": v.number,
                "date": v.date,
                "summary": v.summary,
                "status": v.status,
                "template_name": v.template_name,
                "debit": float(sum(e.debit or 0 for e in v.entries)),
                "credit": float(sum(e.credit or 0 for e in v.entries)),
                "entries": [
                    {
                        "summary": e.summary,
                        "account_code": e.account_code,
                        "account_name": e.account_name,
                        "debit": float(e.debit or 0),
                        "credit": float(e.credit or 0),
                    }
                    for e in v.entries
                ],
                "invoices": [
                    {
                        "id": i.id,
                        "number": i.number,
                        "date": i.issue_date,
                        "counterparty": i.counterparty,
                        "amount": float(i.amount or 0),
                        "tax": float(i.tax or 0),
                        "total": float(i.total or 0),
                    }
                    for i in by_voucher_inv.get(v.id, [])
                ],
                "attachments": [
                    {
                        "id": a.id,
                        "filename": a.filename,
                        "content_type": a.content_type,
                        "url": f"/api/enterprises/{eid}/attachments/{a.id}/file",
                    }
                    for a in by_voucher_att.get(v.id, [])
                ],
            }
        )
    return {"ok": True, "period": period or "", "count": len(groups), "groups": groups}


class LinkIn(BaseModel):
    voucher_id: int | str | None = None
    invoice_id: str | None = None


@router.post("/attachments/batch")
async def upload_batch(
    eid: str,
    files: list[UploadFile] = File(...),
    voucher_id: str | None = Form(None),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    """批量导入发票影像：按文件名里的发票号或凭证号自动挂到对应凭证。"""
    ent = resolve_enterprise(db, user, eid)
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

    invoices = db.scalars(select(Invoice).where(Invoice.enterprise_id == ent.id)).all()
    vouchers = db.scalars(select(Voucher).where(Voucher.enterprise_id == ent.id)).all()
    inv_by_number = [(re.sub(r"\D", "", i.number or ""), i) for i in invoices if i.number]
    voucher_by_number = {v.number: v for v in vouchers}

    fixed: Voucher | None = None
    if voucher_id and str(voucher_id).strip():
        fixed = _voucher_by_ref(db, ent, voucher_id)

    results = []
    for f in files:
        suffix = Path(f.filename or "").suffix.lower()
        if suffix not in ALLOWED:
            results.append({"filename": f.filename, "matched": "skip", "reason": f"不支持的类型 {suffix}"})
            continue
        data = await f.read()
        if len(data) > 20 * 1024 * 1024:
            results.append({"filename": f.filename, "matched": "skip", "reason": "超过 20MB"})
            continue
        digest = hashlib.sha256(data).hexdigest()
        dest = UPLOAD_DIR / f"{digest[:16]}{suffix}"
        dest.write_bytes(data)

        target: Voucher | None = fixed
        matched = "voucher" if fixed else "none"
        name = f.filename or ""

        if target is None:
            digits = re.sub(r"\D", "", Path(name).stem)
            # 发票号匹配：取文件名里长度 ≥8 的数字串，与发票号码做包含匹配
            hit_inv = None
            for number, inv in inv_by_number:
                if digits and (digits in number or number in digits):
                    hit_inv = inv
                    break
            if hit_inv is not None and hit_inv.voucher_id:
                target = db.get(Voucher, hit_inv.voucher_id)
                matched = "invoice"

        if target is None:
            for number, v in voucher_by_number.items():
                if number and number in name:
                    target = v
                    matched = "voucher"
                    break

        row = Attachment(
            enterprise_id=ent.id,
            voucher_id=target.id if target else None,
            filename=name or dest.name,
            stored_path=str(dest.relative_to(STORAGE)).replace("\\", "/"),
            content_type=f.content_type or "",
            size_bytes=len(data),
            sha256=digest,
            uploaded_by=user.id,
        )
        db.add(row)
        db.flush()
        if target is not None:
            _sync_attach_count(db, target)
        results.append(
            {
                "filename": name,
                "matched": matched,
                "voucher": target.number if target else None,
                "id": row.id,
            }
        )

    db.add(AuditLog(user_id=user.id, enterprise_id=ent.id, action="attachment.batch", target=f"{len(results)} files"))
    db.commit()
    return {"ok": True, "results": results}


@router.get("/cloud-reports")
def cloud_reports(eid: str, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    """账无忧报表基线（抓取快照），用于本地报表比对。"""
    resolve_enterprise(db, user, eid)
    path = Path(__file__).resolve().parents[2] / "seed" / "cloud-reports.json"
    if not path.is_file():
        return {"ok": True, "items": {}}
    import json as _json

    return {"ok": True, "items": _json.loads(path.read_text(encoding="utf-8"))}



def _voucher_by_ref(db: Session, ent, ref) -> "Voucher | None":
    """凭证定位：支持数字 id 或凭证字号（记-202610-001）"""
    if ref is None:
        return None
    text = str(ref).strip()
    if text.isdigit():
        v = db.get(Voucher, int(text))
        return v if v is not None and v.enterprise_id == ent.id else None
    return db.scalar(
        select(Voucher).where(Voucher.enterprise_id == ent.id, Voucher.number == text)
    )

@router.post("/vouchers/{vid}/attachments")
async def upload_attachment(
    eid: str,
    vid: str,
    file: UploadFile = File(...),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    ent = resolve_enterprise(db, user, eid)
    v = _voucher_by_ref(db, ent, vid)
    if v is None:
        raise HTTPException(404, "凭证不存在")
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in ALLOWED:
        raise HTTPException(400, f"不支持的文件类型 {suffix}")
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    data = await file.read()
    if len(data) > 20 * 1024 * 1024:
        raise HTTPException(400, "文件超过 20MB")
    digest = hashlib.sha256(data).hexdigest()
    dest = UPLOAD_DIR / f"{digest[:16]}{suffix}"
    dest.write_bytes(data)
    row = Attachment(
        enterprise_id=ent.id,
        voucher_id=v.id,
        filename=file.filename or dest.name,
        stored_path=str(dest.relative_to(STORAGE)).replace("\\", "/"),
        content_type=file.content_type or "",
        size_bytes=len(data),
        sha256=digest,
        uploaded_by=user.id,
    )
    db.add(row)
    db.add(AuditLog(user_id=user.id, enterprise_id=ent.id, action="attachment.upload", target=v.number))
    db.flush()
    _sync_attach_count(db, v)
    db.commit()
    db.refresh(row)
    return {"ok": True, "id": row.id, "url": f"/api/enterprises/{eid}/attachments/{row.id}/file"}


@router.delete("/attachments/{aid}")
def delete_attachment(
    eid: str,
    aid: int,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    """删除凭证附件（同时清掉磁盘文件）"""
    ent = resolve_enterprise(db, user, eid)
    row = db.get(Attachment, aid)
    if row is None or row.enterprise_id != ent.id:
        raise HTTPException(404, "附件不存在")
    stored = row.stored_path
    vid = row.voucher_id
    db.delete(row)
    db.add(AuditLog(user_id=user.id, enterprise_id=ent.id, action="attachment.delete", target=row.filename))
    db.commit()
    try:
        target = (STORAGE / stored).resolve()
        if target.is_file() and STORAGE.resolve() in target.parents:
            target.unlink()
    except Exception:
        pass
    # 删除后回写「附单据」张数，避免张数残留
    if vid:
        _sync_attach_count(db, db.get(Voucher, vid))
        db.commit()
    return {"ok": True}


@router.post("/vouchers/{vid}/entries")
def replace_entries(
    eid: str,
    vid: str,
    body: dict,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    """整表替换凭证分录（用于金蝶分录回灌/修复）。"""
    ent = resolve_enterprise(db, user, eid)
    v = _voucher_by_ref(db, ent, vid)
    if v is None:
        raise HTTPException(404, "凭证不存在")
    entries = body.get("entries") or []
    if not entries:
        raise HTTPException(400, "分录不能为空")
    db.execute(delete(VoucherEntry).where(VoucherEntry.voucher_id == v.id))
    for seq, e in enumerate(entries, 1):
        db.add(
            VoucherEntry(
                voucher_id=v.id,
                seq=seq,
                summary=e.get("summary") or "",
                account_code=e.get("accountCode") or "",
                account_name=e.get("accountName") or "",
                debit=e.get("debit") or 0,
                credit=e.get("credit") or 0,
            )
        )
    db.add(AuditLog(user_id=user.id, enterprise_id=ent.id, action="voucher.entries.replace", target=v.number))
    db.commit()
    return {"ok": True, "entries": len(entries)}


@router.post("/vouchers/{vid}/save-as-template")
def save_as_template(
    eid: str,
    vid: int,
    name: str = Form(""),
    category: str = Form("日常支出"),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    """把一张凭证的分录保存成「凭证模板」，等同于账无忧录凭证页的「保存为凭证模板」。"""
    from ..models import VoucherTemplate

    ent = resolve_enterprise(db, user, eid)
    v = db.get(Voucher, vid)
    if v is None or v.enterprise_id != ent.id:
        raise HTTPException(404, "凭证不存在")
    base_name = (name or f"模板-{v.number}").strip() or f"模板-{v.number}"
    # 模板名在同一账套内唯一：重名自动加序号
    exists = {
        n for n in db.scalars(select(VoucherTemplate.name).where(VoucherTemplate.enterprise_id == ent.id)).all()
    }
    final_name = base_name
    idx = 2
    while final_name in exists:
        final_name = f"{base_name}（{idx}）"
        idx += 1
    entries = []
    for seq, e in enumerate(v.entries, 1):
        entries.append(
            {
                "seq": seq,
                "dc": 1 if (e.debit or 0) > 0 else -1,
                "side": "debit" if (e.debit or 0) > 0 else "credit",
                "accountNumber": e.account_code,
                "accountName": e.account_name,
                "amountSource": 0,
                "amountSourceName": "手工录入金额",
                "fabstract": e.summary or v.summary,
            }
        )
    row = VoucherTemplate(
        enterprise_id=ent.id,
        category=category or "日常支出",
        name=final_name,
        summary_template=v.summary,
        entries=entries,
        enabled=True,
        version="1",
    )
    db.add(row)
    db.add(AuditLog(user_id=user.id, enterprise_id=ent.id, action="template.save", target=v.number))
    db.commit()
    db.refresh(row)
    return {"ok": True, "id": row.id, "name": row.name, "entries": len(entries)}


def _sync_attach_count(db: Session, voucher: Voucher | None) -> None:
    """把凭证的「附单据」张数同步为实际关联的附件数。"""
    if voucher is None:
        return
    total = db.scalar(
        select(func.count()).select_from(Attachment).where(Attachment.voucher_id == voucher.id)
    )
    voucher.attach_count = int(total or 0)


@router.post("/attachments/{aid}/link")
def link_attachment(
    eid: str, aid: int, data: LinkIn, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> dict:
    ent = resolve_enterprise(db, user, eid)
    row = db.get(Attachment, aid)
    if row is None or row.enterprise_id != ent.id:
        raise HTTPException(404, "附件不存在")
    old_voucher = db.get(Voucher, row.voucher_id) if row.voucher_id else None
    if data.voucher_id is not None and str(data.voucher_id).strip():
        target = _voucher_by_ref(db, ent, data.voucher_id)
        if target is None:
            raise HTTPException(404, "凭证不存在")
        row.voucher_id = target.id
        _sync_attach_count(db, target)
    else:
        row.voucher_id = None
    _sync_attach_count(db, old_voucher)
    db.commit()
    return {"ok": True}


@router.get("/attachments/{aid}/file")
def attachment_file(
    eid: str,
    aid: int,
    download: bool = False,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    ent = resolve_enterprise(db, user, eid)
    row = db.get(Attachment, aid)
    if row is None or row.enterprise_id != ent.id:
        raise HTTPException(404, "附件不存在")
    path = STORAGE / row.stored_path
    if not path.is_file():
        raise HTTPException(404, "文件已丢失")

    # 导入的历史附件 content_type 多为 application/octet-stream，
    # 直接返回会让浏览器下载而不是预览，这里按扩展名重新推断。
    media = mimetypes.guess_type(row.filename or row.stored_path)[0]
    if not media or media == "application/octet-stream":
        media = row.content_type or "application/octet-stream"
    quoted = quote(row.filename or path.name)
    disposition = "attachment" if download else "inline"
    return FileResponse(
        path,
        media_type=media,
        headers={"Content-Disposition": f"{disposition}; filename*=UTF-8''{quoted}"},
    )


@router.get("/attachments")
def list_attachments(eid: str, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    ent = resolve_enterprise(db, user, eid)
    rows = db.scalars(
        select(Attachment).where(Attachment.enterprise_id == ent.id).order_by(Attachment.id.desc())
    ).all()
    # 前端凭证用「凭证字号」定位（账套里 id 是数字，字号是 记-YYYYMM-NNN）
    numbers = {
        v.id: v.number
        for v in db.scalars(select(Voucher).where(Voucher.enterprise_id == ent.id)).all()
    }
    return {
        "ok": True,
        "items": [
            {
                "id": a.id,
                "filename": a.filename,
                "content_type": a.content_type,
                "size_bytes": a.size_bytes,
                "voucher_id": a.voucher_id,
                "voucher_number": numbers.get(a.voucher_id, "") if a.voucher_id else "",
                "created_at": a.created_at.isoformat() if a.created_at else None,
                "url": f"/api/enterprises/{eid}/attachments/{a.id}/file",
            }
            for a in rows
        ],
    }

# ------------------------------------------------------------------ 凭证字

class VoucherWordIn(BaseModel):
    items: list[dict]


@router.get("/voucher-words")
def get_voucher_words(eid: str, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    from ..models import AppSetting

    ent = resolve_enterprise(db, user, eid)
    row = db.get(AppSetting, f"voucher_words:{ent.id}")
    items = (row.value or {}).get("items") if row else None
    if not items:
        items = [{"name": "记", "title": "记账凭证", "default": True}]
    return {"ok": True, "items": items}


@router.put("/voucher-words")
def put_voucher_words(
    eid: str, data: VoucherWordIn, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> dict:
    from ..models import AppSetting

    ent = resolve_enterprise(db, user, eid)
    key = f"voucher_words:{ent.id}"
    row = db.get(AppSetting, key)
    if row is None:
        db.add(AppSetting(key=key, value={"items": data.items}, note="凭证字"))
    else:
        row.value = {"items": data.items}
    db.add(AuditLog(user_id=user.id, enterprise_id=ent.id, action="voucher_words.update", target=str(len(data.items))))
    db.commit()
    return {"ok": True, "items": data.items}

# ------------------------------------------------------------------ 币别

@router.get("/currencies")
def get_currencies(eid: str, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    from ..models import AppSetting

    ent = resolve_enterprise(db, user, eid)
    row = db.get(AppSetting, f"currencies:{ent.id}")
    items = (row.value or {}).get("items") if row else None
    if not items:
        items = [{"code": "RMB", "name": "人民币", "rate": 1, "base": True}]
    return {"ok": True, "items": items}


@router.put("/currencies")
def put_currencies(
    eid: str, data: VoucherWordIn, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> dict:
    from ..models import AppSetting

    ent = resolve_enterprise(db, user, eid)
    if not any(c.get("base") for c in data.items):
        raise HTTPException(400, "必须保留一个本位币")
    key = f"currencies:{ent.id}"
    row = db.get(AppSetting, key)
    if row is None:
        db.add(AppSetting(key=key, value={"items": data.items}, note="币别"))
    else:
        row.value = {"items": data.items}
    db.add(AuditLog(user_id=user.id, enterprise_id=ent.id, action="currencies.update", target=str(len(data.items))))
    db.commit()
    return {"ok": True, "items": data.items}

# ------------------------------------------------------------------ 套打模版

@router.get("/print-templates")
def get_print_templates(eid: str, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    from ..models import AppSetting

    ent = resolve_enterprise(db, user, eid)
    row = db.get(AppSetting, f"print_templates:{ent.id}")
    cfg = (row.value or {}) if row else {}
    if not cfg:
        cfg = {"paper": "A4", "perPage": 2, "showChinese": True, "font": "宋体", "margin": 10}
    return {"ok": True, "config": cfg}


@router.put("/print-templates")
def put_print_templates(
    eid: str, data: VoucherWordIn, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> dict:
    from ..models import AppSetting

    ent = resolve_enterprise(db, user, eid)
    key = f"print_templates:{ent.id}"
    payload = {"items": data.items}
    row = db.get(AppSetting, key)
    if row is None:
        db.add(AppSetting(key=key, value=payload, note="套打模版"))
    else:
        row.value = payload
    db.add(AuditLog(user_id=user.id, enterprise_id=ent.id, action="print_templates.update", target="cfg"))
    db.commit()
    return {"ok": True, "config": payload}

# ------------------------------------------------------------------ 自动取号

@router.get("/vouchers/next-number")
def next_voucher_number(
    eid: str,
    period: str = "2026-11",
    word: str = "记",
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    """并发安全取号：按上次号码 +1。

    PostgreSQL 下用事务级 advisory lock 串行化同一账套-期间-凭证字的取号，
    避免两个人同时点新增拿到同一个号。
    """
    from sqlalchemy import text as sql_text

    ent = resolve_enterprise(db, user, eid)
    key = f"vchnum:{ent.id}:{period}:{word}"
    try:
        if db.bind and db.bind.dialect.name == "postgresql":
            db.execute(sql_text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": key})
    except Exception:
        pass

    prefix = f"{word}-{period.replace('-', '')}-"
    numbers = db.execute(
        select(Voucher.number).where(
            Voucher.enterprise_id == ent.id,
            Voucher.deleted_at.is_(None),
            Voucher.number.like(f"{prefix}%"),
        )
    ).scalars().all()

    seq = 0
    for number in numbers:
        tail = str(number or "").split("-")[-1]
        if tail.isdigit():
            seq = max(seq, int(tail))

    return {"ok": True, "next": seq + 1, "prefix": prefix}

# ------------------------------------------------------------------ 摘要常用语库

class SummaryListIn(BaseModel):
    items: list[str]
    append: bool = False


def _summary_key(enterprise_id: int) -> str:
    return f"summaries:{enterprise_id}"


@router.get("/summaries")
def list_summaries(eid: str, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    """摘要库：先取手工维护的，为空时用历史凭证里的摘要自动生成。"""
    from ..models import AppSetting

    ent = resolve_enterprise(db, user, eid)
    row = db.get(AppSetting, _summary_key(ent.id))
    items = list((row.value or {}).get("items") or []) if row else []
    if not items:
        rows = db.execute(
            select(VoucherEntry.summary)
            .join(Voucher, Voucher.id == VoucherEntry.voucher_id)
            .where(Voucher.enterprise_id == ent.id, Voucher.deleted_at.is_(None), VoucherEntry.summary != "")
        ).scalars().all()
        seen: list[str] = []
        for text in rows:
            value = str(text or "").strip()
            if value and value not in seen:
                seen.append(value)
            if len(seen) >= 80:
                break
        items = seen
    return {"ok": True, "items": items}


@router.put("/summaries")
def put_summaries(
    eid: str, data: SummaryListIn, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> dict:
    from ..models import AppSetting

    ent = resolve_enterprise(db, user, eid)
    key = _summary_key(ent.id)
    row = db.get(AppSetting, key)
    current = list((row.value or {}).get("items") or []) if row else []
    if data.append:
        for text in data.items:
            value = str(text or "").strip()
            if value and value not in current:
                current.append(value)
        items = current[:200]
    else:
        items = [str(x).strip() for x in data.items if str(x).strip()]

    if row is None:
        db.add(AppSetting(key=key, value={"items": items}, note="摘要库"))
    else:
        row.value = {"items": items}
    db.add(AuditLog(user_id=user.id, enterprise_id=ent.id, action="summaries.update", target=str(len(items))))
    db.commit()
    return {"ok": True, "items": items}

# ------------------------------------------------------------------ 结算模板（银行流水 → 凭证）

DEFAULT_SETTLE_TEMPLATES = [
    {"name": "收到货款", "direction": "in", "keywords": ["货款", "销售", "收款", "回款"],
     "debitCode": "1002", "debitName": "银行存款", "creditCode": "1122", "creditName": "应收账款"},
    {"name": "收到利息", "direction": "in", "keywords": ["利息", "结息"],
     "debitCode": "1002", "debitName": "银行存款", "creditCode": "6603", "creditName": "财务费用"},
    {"name": "支付工资", "direction": "out", "keywords": ["工资", "薪酬", "奖金", "社保", "公积金"],
     "debitCode": "2211", "debitName": "应付职工薪酬", "creditCode": "1002", "creditName": "银行存款"},
    {"name": "缴纳税费", "direction": "out", "keywords": ["税", "税款", "扣税"],
     "debitCode": "2221", "debitName": "应交税费", "creditCode": "1002", "creditName": "银行存款"},
    {"name": "支付货款", "direction": "out", "keywords": ["货款", "采购", "材料", "供应商"],
     "debitCode": "2202", "debitName": "应付账款", "creditCode": "1002", "creditName": "银行存款"},
    {"name": "银行手续费", "direction": "out", "keywords": ["手续费", "服务费", "工本费", "结算费"],
     "debitCode": "6602", "debitName": "管理费用", "creditCode": "1002", "creditName": "银行存款"},
]


@router.get("/settle-templates")
def get_settle_templates(eid: str, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    from ..models import AppSetting

    ent = resolve_enterprise(db, user, eid)
    row = db.get(AppSetting, f"settle_templates:{ent.id}")
    items = (row.value or {}).get("items") if row else None
    if not items:
        items = DEFAULT_SETTLE_TEMPLATES
    return {"ok": True, "items": items}


@router.put("/settle-templates")
def put_settle_templates(
    eid: str, data: VoucherWordIn, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> dict:
    from ..models import AppSetting

    ent = resolve_enterprise(db, user, eid)
    key = f"settle_templates:{ent.id}"
    row = db.get(AppSetting, key)
    if row is None:
        db.add(AppSetting(key=key, value={"items": data.items}, note="结算模板"))
    else:
        row.value = {"items": data.items}
    db.add(AuditLog(user_id=user.id, enterprise_id=ent.id, action="settle_templates.update", target=str(len(data.items))))
    db.commit()
    return {"ok": True, "items": data.items}
