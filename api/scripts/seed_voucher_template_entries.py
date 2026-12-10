"""给 18 个凭证模板（口头记账用）自动补全分录。

规则按中文会计常识 + 当前账套科目表匹配；匹配不到的模板保持为空，等人工在页面上补。
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import create_engine, select  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.models import Account, Enterprise, VoucherTemplate  # noqa: E402

HERE = Path(__file__).resolve().parents[1]

# 模板名 → [(dc, 科目匹配正则, 取数来源)]，取数来源 0=手工录入金额
RULES: dict[str, list[tuple[int, str, int]]] = {
    "计提工资": [(1, r"管理费用", 0), (-1, r"应付职工薪酬", 0)],
    "发放工资": [
        (1, r"应付职工薪酬", 0),
        (-1, r"应交税费.*个人所得税|应交个人所得税", 0),
        (-1, r"银行存款", 0),
    ],
    "付水电房租物业管理费": [(1, r"管理费用", 0), (-1, r"银行存款", 0)],
    "利息收入": [(1, r"银行存款", 0), (-1, r"财务费用", 0)],
    "报销业务招待费": [(1, r"管理费用.*招待|管理费用", 0), (-1, r"库存现金", 0)],
    "报销差旅费": [(1, r"管理费用.*差旅|管理费用", 0), (-1, r"库存现金", 0)],
    "提现": [(1, r"库存现金", 0), (-1, r"银行存款", 0)],
    "支付电话费": [(1, r"管理费用.*通讯|管理费用", 0), (-1, r"银行存款", 0)],
    "支付银行手续费": [(1, r"财务费用.*手续费|财务费用", 0), (-1, r"银行存款", 0)],
    "购入固定资产": [(1, r"固定资产", 0), (-1, r"银行存款", 0)],
    "缴纳税款": [(1, r"应交税费", 0), (-1, r"银行存款", 0)],
    "计提地税": [(1, r"税金及附加|营业税金及附加", 0), (-1, r"应交税费", 0)],
    "计提所得税": [(1, r"所得税费用", 0), (-1, r"应交税费", 0)],
    "付货款": [(1, r"应付账款", 0), (-1, r"银行存款", 0)],
    "采购商品": [(1, r"库存商品", 0), (-1, r"应付账款", 0)],
    "收货款": [(1, r"银行存款", 0), (-1, r"应收账款", 0)],
    "现款销售": [(1, r"库存现金", 0), (-1, r"主营业务收入", 0)],
    "赊销": [(1, r"应收账款", 0), (-1, r"主营业务收入", 0)],
}


def pick_account(accounts: list[Account], pattern: str) -> Account | None:
    rx = re.compile(pattern)
    hits = [a for a in accounts if rx.search(a.name or "")]
    if not hits:
        return None
    # 优先取编码最短（一级科目）且名称最短的
    hits.sort(key=lambda a: (len(a.code or ""), len(a.name or "")))
    return hits[0]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--db-url", default=f"sqlite:///{(HERE / 'dev.db').as_posix()}")
    ap.add_argument("--force", action="store_true", help="已有分录也重建")
    args = ap.parse_args()

    engine = create_engine(args.db_url, future=True)
    with Session(engine) as db:
        ent = db.scalar(select(Enterprise))
        if ent is None:
            print("没有账套")
            return
        accounts = list(db.scalars(select(Account).where(Account.enterprise_id == ent.id)).all())
        templates = list(db.scalars(select(VoucherTemplate).where(VoucherTemplate.enterprise_id == ent.id)).all())
        filled = 0
        for tpl in templates:
            if tpl.entries and not args.force:
                continue
            rule = RULES.get(tpl.name or "")
            if not rule:
                print(f"  跳过（无规则）：{tpl.name}")
                continue
            entries = []
            for idx, (dc, pattern, source) in enumerate(rule, start=1):
                acc = pick_account(accounts, pattern)
                if acc is None:
                    print(f"  跳过（缺科目 {pattern}）：{tpl.name}")
                    entries = []
                    break
                entries.append(
                    {
                        "seq": idx,
                        "dc": dc,
                        "side": "debit" if dc == 1 else "credit",
                        "accountNumber": acc.code,
                        "accountName": acc.name,
                        "amountSource": source,
                        "amountSourceName": "手工录入金额" if source == 0 else "金额",
                        "fabstract": tpl.name,
                    }
                )
            if entries:
                tpl.entries = entries
                filled += 1
        db.commit()
        total_with = len([t for t in templates if t.entries])
        print(f"补全 {filled} 个模板，当前已配分录 {total_with} / {len(templates)}")


if __name__ == "__main__":
    main()
