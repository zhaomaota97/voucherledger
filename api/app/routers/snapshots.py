"""账套快照 / 恢复：把金蝶导出的原始数据固化成不可变快照，开发测试后可一键还原。

设计要点：
- 快照 = 某账套在某一刻的完整业务数据（凭证+分录、科目、期初、账套设置、附件关联）
- 快照文件只增不改（文件名带时间戳），恢复前会先自动生成一份「恢复前快照」，避免误操作丢数据
- 附件实体文件不删除、不重写，只恢复附件与凭证的关联关系
"""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from sqlalchemy import delete, select
from sqlalchemy.orm import Session, selectinload

from ..config import get_settings
from ..db import get_db
from ..models import Account, AppSetting, Attachment, AuditLog, Opening, User, Voucher, VoucherEntry
from ..security import current_user, resolve_enterprise

router = APIRouter()

SNAP_ROOT = Path(get_settings().storage_dir) / "snapshots"


def _dir(eid: int) -> Path:
    d = SNAP_ROOT / str(eid)
    d.mkdir(parents=True, exist_ok=True)
    return d


def _dump(db: Session, ent) -> dict:
    vouchers = db.scalars(
        select(Voucher)
        .where(Voucher.enterprise_id == ent.id, Voucher.deleted_at.is_(None))
        .options(selectinload(Voucher.entries))
        .order_by(Voucher.date, Voucher.number)
    ).all()
    accounts = db.scalars(select(Account).where(Account.enterprise_id == ent.id).order_by(Account.code)).all()
    openings = db.scalars(select(Opening).where(Opening.enterprise_id == ent.id).order_by(Opening.period, Opening.account_code)).all()
    attachments = db.scalars(select(Attachment).where(Attachment.enterprise_id == ent.id).order_by(Attachment.id)).all()
    by_id = {v.id: v.number for v in vouchers}
    settings = db.scalars(select(AppSetting).where(AppSetting.key.like(f"ent:{ent.id}:%"))).all()

    return {
        "version": 1,
        "createdAt": datetime.now().isoformat(timespec="seconds"),
        "enterprise": {"eid": ent.eid, "name": ent.name},
        "counts": {"vouchers": len(vouchers), "accounts": len(accounts), "openings": len(openings), "attachments": len(attachments)},
        "vouchers": [
            {
                "number": v.number,
                "date": v.date,
                "period": v.period,
                "summary": v.summary,
                "status": getattr(v, "status", "posted"),
                "source": getattr(v, "source", "manual"),
                "template_name": getattr(v, "template_name", ""),
                "attach_count": int(getattr(v, "attach_count", 0) or 0),
                "entries": [
                    {
                        "seq": e.seq,
                        "summary": e.summary,
                        "accountCode": e.account_code,
                        "accountName": e.account_name,
                        "debit": float(e.debit or 0),
                        "credit": float(e.credit or 0),
                    }
                    for e in v.entries
                ],
            }
            for v in vouchers
        ],
        "accounts": [
            {
                "code": a.code,
                "name": a.name,
                "category": a.category,
                "direction": a.direction,
                "is_cash": bool(a.is_cash),
                "status": a.status,
                "parent_code": a.parent_code,
            }
            for a in accounts
        ],
        "openings": [
            {
                "period": o.period,
                "account_code": o.account_code,
                "account_name": o.account_name,
                "debit": float(o.debit or 0),
                "credit": float(o.credit or 0),
            }
            for o in openings
        ],
        "attachments": [
            {
                "voucher_number": by_id.get(a.voucher_id) if a.voucher_id else None,
                "filename": a.filename,
                "stored_path": a.stored_path,
                "content_type": a.content_type,
                "size_bytes": int(a.size_bytes or 0),
                "sha256": a.sha256,
            }
            for a in attachments
        ],
        "settings": {row.key.split(":", 2)[-1]: row.value for row in settings},
    }


def _write_snapshot(db: Session, ent, kind: str = "auto") -> dict:
    payload = _dump(db, ent)
    name = f"snap-{datetime.now().strftime('%Y%m%d-%H%M%S')}-{kind}.json"
    path = _dir(ent.id) / name
    path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    return {"name": name, "bytes": path.stat().st_size, "counts": payload["counts"], "createdAt": payload["createdAt"]}


@router.get("/snapshots")
def list_snapshots(eid: str, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    ent = resolve_enterprise(db, user, eid)
    items = []
    for p in sorted(_dir(ent.id).glob("snap-*.json"), reverse=True)[:100]:
        st = p.stat()
        counts = {}
        try:
            counts = (json.loads(p.read_text(encoding="utf-8")).get("counts") or {})
        except Exception:
            pass
        items.append(
            {
                "name": p.name,
                "bytes": st.st_size,
                "created_at": datetime.fromtimestamp(st.st_mtime).isoformat(timespec="seconds"),
                "counts": counts,
            }
        )
    return {"ok": True, "items": items}


@router.post("/snapshots")
def create_snapshot(
    eid: str,
    body: dict | None = None,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    ent = resolve_enterprise(db, user, eid)
    kind = str((body or {}).get("kind") or "manual")
    if kind not in ("manual", "baseline"):
        kind = "manual"
    info = _write_snapshot(db, ent, kind)
    db.add(AuditLog(user_id=user.id, enterprise_id=ent.id, action=f"snapshot.create.{kind}", target=info["name"]))
    db.commit()
    return {"ok": True, **info}


@router.get("/snapshots/{name}")
def download_snapshot(name: str, eid: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    ent = resolve_enterprise(db, user, eid)
    safe = Path(name).name
    if not safe.startswith("snap-") or not safe.endswith(".json"):
        raise HTTPException(400, "快照名不合法")
    path = _dir(ent.id) / safe
    if not path.is_file():
        raise HTTPException(404, "快照不存在")
    return FileResponse(path, media_type="application/json", filename=safe)


@router.post("/snapshots/{name}/restore")
def restore_snapshot(name: str, eid: str, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    ent = resolve_enterprise(db, user, eid)
    safe = Path(name).name
    if not safe.startswith("snap-") or not safe.endswith(".json"):
        raise HTTPException(400, "快照名不合法")
    path = _dir(ent.id) / safe
    if not path.is_file():
        raise HTTPException(404, "快照不存在")
    data = json.loads(path.read_text(encoding="utf-8"))

    # 1) 恢复前先固化当前状态，避免误操作不可逆
    safety = _write_snapshot(db, ent, "before-restore")

    # 2) 清空该账套业务数据（附件文件保留，只重建关联）
    voucher_ids = list(db.scalars(select(Voucher.id).where(Voucher.enterprise_id == ent.id)).all())
    if voucher_ids:
        db.execute(delete(VoucherEntry).where(VoucherEntry.voucher_id.in_(voucher_ids)))
    db.execute(delete(Attachment).where(Attachment.enterprise_id == ent.id))
    db.execute(delete(Voucher).where(Voucher.enterprise_id == ent.id))
    db.execute(delete(Opening).where(Opening.enterprise_id == ent.id))
    db.execute(delete(Account).where(Account.enterprise_id == ent.id))
    db.execute(delete(AppSetting).where(AppSetting.key.like(f"ent:{ent.id}:%")))

    # 3) 重建科目 / 期初 / 设置
    for a in data.get("accounts") or []:
        db.add(
            Account(
                enterprise_id=ent.id,
                code=a["code"],
                name=a["name"],
                category=a.get("category") or "asset",
                direction=a.get("direction") or "debit",
                is_cash=bool(a.get("is_cash")),
                status=a.get("status") or "enabled",
                parent_code=a.get("parent_code"),
            )
        )
    for o in data.get("openings") or []:
        db.add(
            Opening(
                enterprise_id=ent.id,
                period=o["period"],
                account_code=o["account_code"],
                account_name=o.get("account_name") or "",
                debit=o.get("debit") or 0,
                credit=o.get("credit") or 0,
            )
        )
    for key, value in (data.get("settings") or {}).items():
        db.add(AppSetting(key=f"ent:{ent.id}:{key}", value=value, note=f"设置:{key}"))

    # 4) 重建凭证与分录
    number_to_id: dict[str, int] = {}
    for v in data.get("vouchers") or []:
        row = Voucher(
            enterprise_id=ent.id,
            number=v["number"],
            date=v["date"],
            period=v.get("period") or "",
            summary=v.get("summary") or "",
        )
        for field in ("status", "source", "template_name", "attach_count"):
            if hasattr(row, field):
                setattr(row, field, v.get(field))
        db.add(row)
        db.flush()
        number_to_id[v["number"]] = row.id
        for e in v.get("entries") or []:
            db.add(
                VoucherEntry(
                    voucher_id=row.id,
                    seq=int(e.get("seq") or 1),
                    summary=e.get("summary") or "",
                    account_code=e.get("accountCode") or "",
                    account_name=e.get("accountName") or "",
                    debit=e.get("debit") or 0,
                    credit=e.get("credit") or 0,
                )
            )

    # 5) 重建附件关联
    for a in data.get("attachments") or []:
        db.add(
            Attachment(
                enterprise_id=ent.id,
                voucher_id=number_to_id.get(a.get("voucher_number") or ""),
                filename=a.get("filename") or "",
                stored_path=a.get("stored_path") or "",
                content_type=a.get("content_type") or "",
                size_bytes=int(a.get("size_bytes") or 0),
                sha256=a.get("sha256") or "",
                uploaded_by=user.id,
            )
        )

    db.add(AuditLog(user_id=user.id, enterprise_id=ent.id, action="snapshot.restore", target=safe))
    db.commit()
    return {"ok": True, "restored": safe, "safety_snapshot": safety["name"], "counts": data.get("counts") or {}}
