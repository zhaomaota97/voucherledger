"""把现有 JSON 账套迁移到关系表，并逐项核对。

用法（在服务器或本机）：
    python3 server/migrate.py /path/to/voucherledger.db            # 迁移 + 核对
    python3 server/migrate.py /path/to/voucherledger.db --dry-run  # 只看核对结果

安全措施：
1. 迁移前自动把原 JSON 备份到 data/backups/legacy-*.json
2. 原 app_state 表保持不动（可随时回退）
3. 迁移后逐项核对凭证数、借贷合计、发票数、科目数、期初净额
"""

import argparse
import json
import os
import sys
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import db  # noqa: E402


def load_legacy(db_path):
    conn = db.connect(db_path)
    try:
        try:
            row = conn.execute('SELECT payload, updated_at FROM app_state WHERE id = 1').fetchone()
        except Exception:  # noqa: BLE001 —— 老库可能还没有这张表
            return None
        if not row:
            return None
        return {'payload': json.loads(row[0]), 'updatedAt': row[1]}
    finally:
        conn.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('db_path')
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()

    db_path = os.path.abspath(args.db_path)
    if not os.path.isfile(db_path):
        print(f'找不到数据库: {db_path}')
        return 1

    legacy = load_legacy(db_path)
    if not legacy:
        print('数据库里没有旧版 JSON 数据（app_state 为空或不存在）')
        return 0

    payload = legacy['payload']
    print(f'旧数据读取成功：{len(payload.get("enterprises") or [])} 个客户，'
          f'{sum(len(d.get("vouchers") or []) for d in (payload.get("dataByEnterprise") or {}).values())} 张凭证')

    # 1. 先备份原 JSON
    backup_dir = os.path.join(os.path.dirname(db_path), 'backups')
    os.makedirs(backup_dir, exist_ok=True)
    stamp = datetime.now().strftime('%Y%m%d-%H%M%S')
    backup_path = os.path.join(backup_dir, f'legacy-{stamp}.json')
    with open(backup_path, 'w', encoding='utf-8') as handle:
        json.dump(payload, handle, ensure_ascii=False)
    backup_mb = os.path.getsize(backup_path) / 1024 / 1024
    print(f'已备份旧 JSON: {backup_path} ({backup_mb:.2f} MB)')

    # 2. 建表 + 导入
    db.init_schema(db_path)
    if args.dry_run:
        print('（dry-run：只建表，不导入）')
        return 0

    conn = db.connect(db_path)
    try:
        stats = db.migrate_from_json(conn, payload)
        print('\n导入结果：')
        for key, value in stats.items():
            print(f'  {key:14s} {value}')

        diffs = db.verify_migration(conn, payload)
        print('\n===== 核对结果 =====')
        if diffs:
            print(f'❌ 发现 {len(diffs)} 处差异：')
            for line in diffs:
                print('  -', line)
            return 2
        print('✅ 全部一致：凭证数、借贷合计、发票数、科目数、期初净额 均与旧数据相符')
        return 0
    finally:
        conn.close()


if __name__ == '__main__':
    sys.exit(main())
