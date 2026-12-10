"""模板与规则数据：凭证模板 / 票据凭证模板 / 票据类型。"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import TicketType, TicketVoucherTemplate, User, VoucherTemplate
from ..security import current_user, resolve_enterprise

router = APIRouter()


class VoucherTemplateIn(BaseModel):
    category: str = ""
    name: str
    summary_template: str = ""
    entries: list = []
    enabled: bool = True
    version: str = "1"


@router.get("/templates")
def list_templates(eid: str, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    ent = resolve_enterprise(db, user, eid)
    rows = db.scalars(
        select(VoucherTemplate).where(VoucherTemplate.enterprise_id == ent.id).order_by(VoucherTemplate.category, VoucherTemplate.name)
    ).all()
    return {
        "ok": True,
        "items": [
            {
                "id": r.id,
                "category": r.category,
                "name": r.name,
                "summary_template": r.summary_template,
                "entries": r.entries,
                "enabled": r.enabled,
                "version": r.version,
            }
            for r in rows
        ],
    }


@router.post("/templates")
def create_template(
    eid: str, data: VoucherTemplateIn, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> dict:
    ent = resolve_enterprise(db, user, eid)
    row = VoucherTemplate(
        enterprise_id=ent.id,
        category=data.category,
        name=data.name,
        summary_template=data.summary_template,
        entries=data.entries,
        enabled=data.enabled,
        version=data.version,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"ok": True, "id": row.id}


@router.put("/templates/{tid}")
def update_template(
    eid: str, tid: int, data: VoucherTemplateIn, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> dict:
    ent = resolve_enterprise(db, user, eid)
    row = db.get(VoucherTemplate, tid)
    if row is None or row.enterprise_id != ent.id:
        raise HTTPException(404, "模板不存在")
    row.category = data.category
    row.name = data.name
    row.summary_template = data.summary_template
    row.entries = data.entries
    row.enabled = data.enabled
    row.version = data.version
    db.commit()
    return {"ok": True}


@router.delete("/templates/{tid}")
def delete_template(eid: str, tid: int, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    ent = resolve_enterprise(db, user, eid)
    row = db.get(VoucherTemplate, tid)
    if row is None or row.enterprise_id != ent.id:
        raise HTTPException(404, "模板不存在")
    db.delete(row)
    db.commit()
    return {"ok": True}


@router.get("/ticket-types")
def list_ticket_types(eid: str, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    ent = resolve_enterprise(db, user, eid)
    rows = db.scalars(select(TicketType).where(TicketType.enterprise_id == ent.id).order_by(TicketType.code)).all()
    return {"ok": True, "items": [{"code": r.code, "category": r.category, "name": r.name} for r in rows]}


@router.get("/ticket-templates")
def list_ticket_templates(
    eid: str, ticket_type: str | None = None, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> dict:
    ent = resolve_enterprise(db, user, eid)
    stmt = select(TicketVoucherTemplate).where(TicketVoucherTemplate.enterprise_id == ent.id)
    if ticket_type:
        stmt = stmt.where(TicketVoucherTemplate.ticket_type == ticket_type)
    rows = db.scalars(stmt.order_by(TicketVoucherTemplate.ticket_type, TicketVoucherTemplate.seq)).all()
    return {
        "ok": True,
        "items": [
            {
                "id": r.id,
                "ticket_type": r.ticket_type,
                "seq": r.seq,
                "settle_type": r.settle_type,
                "biz_type": r.biz_type,
                "summary_template": r.summary_template,
                "entries": r.entries,
            }
            for r in rows
        ],
    }


class TicketTemplateIn(BaseModel):
    ticket_type: str
    seq: int = 1
    settle_type: str = ""
    biz_type: str = ""
    summary_template: str = ""
    entries: list = []


@router.post("/ticket-templates")
def create_ticket_template(
    eid: str, data: TicketTemplateIn, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> dict:
    ent = resolve_enterprise(db, user, eid)
    row = TicketVoucherTemplate(
        enterprise_id=ent.id,
        ticket_type=data.ticket_type,
        seq=data.seq,
        settle_type=data.settle_type,
        biz_type=data.biz_type,
        summary_template=data.summary_template,
        entries=data.entries,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"ok": True, "id": row.id}


@router.put("/ticket-templates/{tid}")
def update_ticket_template(
    eid: str, tid: int, data: TicketTemplateIn, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> dict:
    ent = resolve_enterprise(db, user, eid)
    row = db.get(TicketVoucherTemplate, tid)
    if row is None or row.enterprise_id != ent.id:
        raise HTTPException(404, "模板不存在")
    row.ticket_type = data.ticket_type
    row.seq = data.seq
    row.settle_type = data.settle_type
    row.biz_type = data.biz_type
    row.summary_template = data.summary_template
    row.entries = data.entries
    db.commit()
    return {"ok": True}


@router.delete("/ticket-templates/{tid}")
def delete_ticket_template(
    eid: str, tid: int, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> dict:
    ent = resolve_enterprise(db, user, eid)
    row = db.get(TicketVoucherTemplate, tid)
    if row is None or row.enterprise_id != ent.id:
        raise HTTPException(404, "模板不存在")
    db.delete(row)
    db.commit()
    return {"ok": True}
