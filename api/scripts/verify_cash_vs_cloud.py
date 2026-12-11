"""现金口径校验：本地凭证引擎每月期末现金 vs 账无忧报表快照。

用法：
    python scripts/verify_cash_vs_cloud.py [--db-url ...]
退出码 0 表示全部一致。
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from sqlalchemy import create_engine, text

HERE = Path(__file__).resolve().parents[1]
CLOUD = HERE / "seed" / "cloud-reports.json"
CASH_PREFIXES = ("1001", "1002", "1012")


def is_cash(code: str) -> bool:
    return any((code or "").startswith(p) for p in CASH_PREFIXES)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--db-url", default=f"sqlite:///{(HERE / 'dev.db').as_posix()}")
    args = ap.parse_args()

    if not CLOUD.exists():
        print("缺少", CLOUD)
        return 2
    cloud = json.loads(CLOUD.read_text(encoding="utf-8"))

    engine = create_engine(args.db_url, future=True)
    with engine.connect() as conn:
        ent = conn.execute(text("select id from enterprises order by id limit 1")).scalar()
        if ent is None:
            print("没有账套")
            return 2
        openings = conn.execute(
            text("select period, account_code, debit, credit from openings where enterprise_id=:e"),
            {"e": ent},
        ).fetchall()
        vouchers = conn.execute(
            text("select id, date from vouchers where enterprise_id=:e and deleted_at is null"),
            {"e": ent},
        ).fetchall()
        entries = conn.execute(text("select voucher_id, account_code, debit, credit from voucher_entries")).fetchall()

    by_voucher: dict[int, list] = {}
    for vid, code, debit, credit in entries:
        by_voucher.setdefault(vid, []).append((code, debit or 0, credit or 0))

    print(f"{'期间':<10}{'本地期末现金':>16}{'账无忧':>14}{'差异':>12}")
    bad = 0
    checked = 0
    for period in sorted(cloud):
        if period.endswith("12") or cloud[period].get("cash") is None:
            continue
        label = f"{period[:4]}-{period[4:]}"
        opening_cash = sum(d - cr for p, code, d, cr in openings if p == label and is_cash(code))
        move = 0.0
        for vid, date in vouchers:
            if (date or "")[:7] != label:
                continue
            for code, d, cr in by_voucher.get(vid, []):
                if is_cash(code):
                    move += d - cr
        ours = round(opening_cash + move, 2)
        target = float(cloud[period]["cash"])
        diff = round(ours - target, 2)
        checked += 1
        flag = "" if abs(diff) < 0.01 else "  <-- 不一致"
        if flag:
            bad += 1
        print(f"{label:<10}{ours:>16,.2f}{target:>14,.2f}{diff:>12,.2f}{flag}")

    print(f"\n核对 {checked} 个月，不一致 {bad} 个")
    return 0 if bad == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
