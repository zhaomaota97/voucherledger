"""凭证册：把「凭证 + 发票 + 附件影像」成组呈现，并支持影像上传与绑定。"""
from __future__ import annotations

import hashlib
import shutil
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..config import get_settings
from ..db import get_db
from ..models import Attachment, AuditLog, Invoice, User, Voucher
from ..security import current_user, resolve_enterprise

router = APIRouter()
settings = get_settings()
STORAGE = Path(settings.storage_dir)
UPLOAD_DIR = STORAGE / "invoice-images"
ALLOWED = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".pdf", ".ofd"}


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
    voucher_id: int | None = None
    invoice_id: str | None = None


@router.post("/vouchers/{vid}/attachments")
async def upload_attachment(
    eid: str,
    vid: int,
    file: UploadFile = File(...),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    ent = resolve_enterprise(db, user, eid)
    v = db.get(Voucher, vid)
    if v is None or v.enterprise_id != ent.id:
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
    db.commit()
    db.refresh(row)
    return {"ok": True, "id": row.id, "url": f"/api/enterprises/{eid}/attachments/{row.id}/file"}


@router.post("/attachments/{aid}/link")
def link_attachment(
    eid: str, aid: int, data: LinkIn, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> dict:
    ent = resolve_enterprise(db, user, eid)
    row = db.get(Attachment, aid)
    if row is None or row.enterprise_id != ent.id:
        raise HTTPException(404, "附件不存在")
    if data.voucher_id is not None:
        row.voucher_id = data.voucher_id
    db.commit()
    return {"ok": True}


@router.get("/attachments/{aid}/file")
def attachment_file(eid: str, aid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    ent = resolve_enterprise(db, user, eid)
    row = db.get(Attachment, aid)
    if row is None or row.enterprise_id != ent.id:
        raise HTTPException(404, "附件不存在")
    path = STORAGE / row.stored_path
    if not path.is_file():
        raise HTTPException(404, "文件已丢失")
    return FileResponse(path, media_type=row.content_type or "application/octet-stream", filename=row.filename)


@router.get("/attachments")
def list_attachments(eid: str, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    ent = resolve_enterprise(db, user, eid)
    rows = db.scalars(
        select(Attachment).where(Attachment.enterprise_id == ent.id).order_by(Attachment.id.desc())
    ).all()
    return {
        "ok": True,
        "items": [
            {
                "id": a.id,
                "filename": a.filename,
                "content_type": a.content_type,
                "size_bytes": a.size_bytes,
                "voucher_id": a.voucher_id,
                "created_at": a.created_at.isoformat() if a.created_at else None,
                "url": f"/api/enterprises/{eid}/attachments/{a.id}/file",
            }
            for a in rows
        ],
    }
