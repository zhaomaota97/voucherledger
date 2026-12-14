"""初始化数据库并导入账无忧全量数据。

用法：
    python scripts/bootstrap.py                       # 默认 SQLite 开发库 api/dev.db
    python scripts/bootstrap.py --db-url postgresql+psycopg://...  # 生产 PG

数据来源：
    ../data/voucherledger.db        账无忧导出的 1062 张凭证 / 404 科目 / 12 期期初
    <extra>/kdzwy-smart-rules.json  票据类型 5 + 现金流量项目模板 45
    <extra>/kdzwy-ticket-voucher-templates.json  票据凭证模板（销售 2 + 银行 17）
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import create_engine, select  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.models import (  # noqa: E402
    Account,
    Base,
    CashflowItem,
    Enterprise,
    Invoice,
    Opening,
    TicketType,
    TicketVoucherTemplate,
    User,
    UserEnterprise,
    Voucher,
    VoucherEntry,
)
from app.security import hash_password  # noqa: E402

HERE = Path(__file__).resolve().parents[1]
REPO = HERE.parent
DEFAULT_SQLITE = REPO / "data" / "voucherledger.db"
EXTRA_DIRS = [Path(r"C:\Users\ning\Desktop\test")]

PRESET_ACCOUNT = os.environ.get("BOOTSTRAP_ACCOUNT", "")
PRESET_PASSWORD = os.environ.get("BOOTSTRAP_PASSWORD", "")
ADMIN_ACCOUNT = "admin"
ADMIN_PASSWORD = os.environ.get("BOOTSTRAP_ADMIN_PASSWORD", "")


def load_extras(name: str):
    for d in EXTRA_DIRS:
        p = d / name
        if p.exists():
            with open(p, encoding="utf-8") as f:
                return json.load(f)
    return None

def split_subject(subject: str) -> tuple[str, str]:
    subject = (subject or "").strip()
    if not subject:
        return "", ""
    parts = subject.split(" ", 1)
    code = parts[0]
    name = parts[1] if len(parts) > 1 else ""
    return code, name


def import_legacy(db: Session, sqlite_path: Path) -> dict:
    conn = sqlite3.connect(f"file:{sqlite_path}?mode=ro", uri=True)
    payload = json.loads(conn.execute("SELECT payload FROM app_state WHERE id=1").fetchone()[0])
    conn.close()

    stats = {"vouchers": 0, "accounts": 0, "openings": 0, "invoices": 0, "enterprises": 0}
    for eid, data in (payload.get("dataByEnterprise") or {}).items():
        meta = next((e for e in (payload.get("enterprises") or []) if e.get("id") == eid), {})
        ent = Enterprise(
            eid=eid,
            name=meta.get("name") or eid,
            credit_code=meta.get("creditCode") or "",
            taxpayer_type=meta.get("taxpayerType") or "small",
            period=meta.get("period") or "",
            source="kdzwy",
        )
        db.add(ent)
        db.flush()
        stats["enterprises"] += 1

        for a in data.get("accounts") or []:
            code = str(a.get("code") or "")
            if not code:
                continue
            db.add(
                Account(
                    enterprise_id=ent.id,
                    code=code,
                    name=a.get("name") or "",
                    category=a.get("category") or "asset",
                    direction=a.get("direction") or "debit",
                    is_cash=bool(a.get("isCash")),
                    status=a.get("status") or "enabled",
                    parent_code=code[:4] if len(code) > 4 else None,
                    level=1 if len(code) <= 4 else 2,
                )
            )
            stats["accounts"] += 1

        for period, rows in (data.get("openings") or {}).items():
            for r in rows:
                db.add(
                    Opening(
                        enterprise_id=ent.id,
                        period=period,
                        account_code=str(r.get("code") or ""),
                        account_name=r.get("name") or "",
                        debit=r.get("debit") or 0,
                        credit=r.get("credit") or 0,
                    )
                )
                stats["openings"] += 1

        for v in data.get("vouchers") or []:
            number = v.get("number") or v.get("id") or ""
            date = v.get("date") or ""
            voucher = Voucher(
                enterprise_id=ent.id,
                number=number,
                date=date,
                period=date[:7],
                summary=v.get("summary") or "",
                status=v.get("status") or "posted",
                source=v.get("source") or "manual",
                template_name=v.get("templateName") or "",
                attach_count=len(v.get("attachments") or []),
            )
            db.add(voucher)
            db.flush()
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
                    )
                )
            stats["vouchers"] += 1

        for inv in data.get("invoices") or []:
            db.add(
                Invoice(
                    id=str(inv.get("id") or ""),
                    enterprise_id=ent.id,
                    number=inv.get("number") or "",
                    code=inv.get("code") or "",
                    direction=inv.get("direction") or "input",
                    issue_date=inv.get("issueDate") or "",
                    counterparty=inv.get("counterparty") or "",
                    amount=inv.get("amount") or 0,
                    tax=inv.get("tax") or 0,
                    total=inv.get("total") or 0,
                    tax_rate=inv.get("taxRate") or 0,
                    status=inv.get("status") or "pending",
                    template_name=inv.get("templateName") or "",
                )
            )
            stats["invoices"] += 1
        return ent, stats
    return None, stats


def import_rules(db: Session, ent: Enterprise) -> dict:
    stats = {"ticket_types": 0, "cashflow_items": 0, "ticket_templates": 0}

    smart = load_extras("kdzwy-smart-rules.json") or {}
    for row in smart.get("票据类型") or []:
        if len(row) < 3:
            continue
        db.add(
            TicketType(
                enterprise_id=ent.id,
                code=str(row[0]),
                category=row[1],
                name=row[2],
            )
        )
        stats["ticket_types"] += 1

    for row in smart.get("现金流量项目模板") or []:
        if len(row) < 5:
            continue
        db.add(
            CashflowItem(
                enterprise_id=ent.id,
                account_code=str(row[0]),
                account_name=row[1],
                main_item=row[4] if len(row) > 4 else "",
                schedule_item=row[5] if len(row) > 5 else "",
                inflow_flag=row[6] if len(row) > 6 else "",
                outflow_flag=row[7] if len(row) > 7 else "",
            )
        )
        stats["cashflow_items"] += 1

    tpl = load_extras("kdzwy-ticket-voucher-templates.json") or {}
    for ticket_type, rows in tpl.items():
        if ticket_type not in ("销售增值税发票", "银行票据"):
            continue
        for row in rows:
            if len(row) < 6:
                continue
            summary = row[4] or ""
            entries_text = row[5] or ""
            parts = [p.strip() for p in re.split(r"(?=借:|贷:)", entries_text) if p.strip()]
            entries = []
            for p in parts:
                side = "debit" if p.startswith("借") else "credit"
                body = p.replace("借:", "").replace("贷:", "").strip()
                entries.append({"side": side, "raw": body})
            db.add(
                TicketVoucherTemplate(
                    enterprise_id=ent.id,
                    ticket_type=ticket_type,
                    seq=int(row[0]) if str(row[0]).isdigit() else 0,
                    summary_template=summary,
                    entries=entries,
                )
            )
            stats["ticket_templates"] += 1

    return stats


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--db-url", default=f"sqlite:///{(HERE / 'dev.db').as_posix()}")
    ap.add_argument("--legacy", default=str(DEFAULT_SQLITE))
    ap.add_argument("--extra", default="", help="规则 JSON 所在目录（如 /opt/.../shared）")
    ap.add_argument("--reset", action="store_true", help="先删表再建")
    args = ap.parse_args()

    if args.extra:
        EXTRA_DIRS.insert(0, Path(args.extra))

    engine = create_engine(args.db_url, future=True)
    if args.reset:
        Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)

    with Session(engine) as db:
        if db.scalar(select(User).where(User.account == ADMIN_ACCOUNT)) is None:
            db.add(User(account=ADMIN_ACCOUNT, password_hash=hash_password(ADMIN_PASSWORD),
                        display_name="管理员", role="admin"))
            db.flush()

        preset = db.scalar(select(User).where(User.account == PRESET_ACCOUNT))
        if preset is None:
            preset = User(account=PRESET_ACCOUNT, password_hash=hash_password(PRESET_PASSWORD),
                          display_name="李凡", role="user")
            db.add(preset)
            db.flush()

        if db.scalar(select(Enterprise)) is None:
            ent, stats = import_legacy(db, Path(args.legacy))
            print("导入账务数据:", stats)
            if ent is not None:
                ent.owner_user_id = preset.id
                db.add(UserEnterprise(user_id=preset.id, enterprise_id=ent.id, role_in_ent="owner"))
                db.flush()
                rule_stats = import_rules(db, ent)
                print("导入规则数据:", rule_stats)
        db.commit()

        # 汇总
        print("\n=== 库内统计 ===")
        print("  用户:", len(db.scalars(select(User)).all()))
        print("  账套:", len(db.scalars(select(Enterprise)).all()))
        print("  科目:", len(db.scalars(select(Account)).all()))
        print("  凭证:", len(db.scalars(select(Voucher)).all()))
        print("  分录:", len(db.scalars(select(VoucherEntry)).all()))
        print("  期初:", len(db.scalars(select(Opening)).all()))
        print("  票据类型:", len(db.scalars(select(TicketType)).all()))
        print("  现金流项目:", len(db.scalars(select(CashflowItem)).all()))
        print("  票据凭证模板:", len(db.scalars(select(TicketVoucherTemplate)).all()))
        print(f"\n管理员: {ADMIN_ACCOUNT} / {ADMIN_PASSWORD}")
        print(f"预置账号: {PRESET_ACCOUNT} / {PRESET_PASSWORD}")


if __name__ == "__main__":
    main()
