"""导入现金流量初始金额（结构 + 金额）。

账无忧该账套的金额列全为空，这里按结构导入 0 值，保证报表行次与云端一致。
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import create_engine, delete, select  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.models import CashflowOpening, Enterprise  # noqa: E402

HERE = Path(__file__).resolve().parents[1]


def parse_amount(raw: str) -> float:
    s = (raw or "").replace(",", "").replace("¥", "").strip()
    if not s or s in ("-", "--"):
        return 0.0
    try:
        return float(s)
    except ValueError:
        return 0.0


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--db-url", default=f"sqlite:///{(HERE / 'dev.db').as_posix()}")
    ap.add_argument("--json", default=r"C:\Users\ning\Desktop\test\kdzwy-cashflow-opening.json")
    args = ap.parse_args()

    src = Path(args.json)
    if not src.is_file():
        print("JSON 不存在:", src)
        return
    rows = json.loads(src.read_text(encoding="utf-8"))

    engine = create_engine(args.db_url, future=True)
    with Session(engine) as db:
        ent = db.scalar(select(Enterprise))
        if ent is None:
            print("没有账套")
            return
        db.execute(delete(CashflowOpening).where(CashflowOpening.enterprise_id == ent.id))
        added = 0
        for r in rows:
            item = (r[0] if len(r) > 0 else "").strip()
            row_no = (r[1] if len(r) > 1 else "").strip()
            amount = parse_amount(r[2] if len(r) > 2 else "")
            if item:
                db.add(CashflowOpening(enterprise_id=ent.id, item=item, row_no=row_no, amount=amount))
                added += 1
            # 右侧「补充资料」半栏
            item2 = (r[3] if len(r) > 3 else "").strip()
            row_no2 = (r[4] if len(r) > 4 else "").strip()
            amount2 = parse_amount(r[5] if len(r) > 5 else "")
            if item2 and item2 not in ("补 充 资 料",):
                db.add(CashflowOpening(enterprise_id=ent.id, item=item2, row_no=row_no2, amount=amount2))
                added += 1
        db.commit()
        total = len(db.scalars(select(CashflowOpening)).all())
        print(f"导入 {added} 条，库内合计 {total} 条")


if __name__ == "__main__":
    main()
