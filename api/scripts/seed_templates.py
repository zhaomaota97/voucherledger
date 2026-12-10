"""导入账无忧的 18 个凭证模板（名录）。

分录规则在账无忧「凭证模版 → 编辑」弹层中为空壳，未能取到，
这里先落名称与类别，entries 留空，待后续从「票据凭证模板」补齐。
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import create_engine, select  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.models import Enterprise, VoucherTemplate  # noqa: E402

HERE = Path(__file__).resolve().parents[1]

TEMPLATES = [
    ("工资", "发放工资"),
    ("工资", "计提工资"),
    ("日常支出", "付水电房租物业管理费"),
    ("日常支出", "利息收入"),
    ("日常支出", "报销业务招待费"),
    ("日常支出", "报销差旅费"),
    ("日常支出", "提现"),
    ("日常支出", "支付电话费"),
    ("日常支出", "支付银行手续费"),
    ("日常支出", "购入固定资产"),
    ("税金", "缴纳税款"),
    ("税金", "计提地税"),
    ("税金", "计提所得税"),
    ("采购", "付货款"),
    ("采购", "采购商品"),
    ("销售", "收货款"),
    ("销售", "现款销售"),
    ("销售", "赊销"),
]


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
        existing = {
            r for r in db.scalars(select(VoucherTemplate.name).where(VoucherTemplate.enterprise_id == ent.id)).all()
        }
        added = 0
        for category, name in TEMPLATES:
            if name in existing:
                continue
            db.add(
                VoucherTemplate(
                    enterprise_id=ent.id,
                    category=category,
                    name=name,
                    summary_template="",
                    entries=[],
                    enabled=True,
                    version="1",
                )
            )
            added += 1
        db.commit()
        total = len(db.scalars(select(VoucherTemplate)).all())
        print(f"新增 {added} 个，库内合计 {total} 个凭证模板")


if __name__ == "__main__":
    main()
