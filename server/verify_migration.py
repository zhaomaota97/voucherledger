"""迁移等价性验证：把关系表还原成 JSON，再用前端的会计引擎重算报表，与原始 JSON 比对。

用法：
    python3 server/verify_migration.py /path/to/db.json   # 输出两份 JSON 供 Node 比对
"""

import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import db  # noqa: E402


def main():
    if len(sys.argv) < 3:
        print('用法: verify_migration.py <db路径> <输出目录>')
        return 1
    db_path, out_dir = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
    os.makedirs(out_dir, exist_ok=True)

    conn = db.connect(db_path)
    try:
        conn.execute('SELECT 1 FROM app_state LIMIT 1')
        row = conn.execute('SELECT payload FROM app_state WHERE id = 1').fetchone()
        original = json.loads(row[0]) if row else None
        rebuilt = db.rebuild_payload(conn)
    except Exception as error:  # noqa: BLE001
        print('读取失败:', error)
        return 1
    finally:
        conn.close()

    with open(os.path.join(out_dir, 'original.json'), 'w', encoding='utf-8') as handle:
        json.dump(original, handle, ensure_ascii=False)
    with open(os.path.join(out_dir, 'rebuilt.json'), 'w', encoding='utf-8') as handle:
        json.dump(rebuilt, handle, ensure_ascii=False)

    print(f'已导出原始数据与重建数据到 {out_dir}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
