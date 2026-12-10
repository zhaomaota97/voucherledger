"""关系型存储层：把原来「一份大 JSON」改成按实体分表的多用户结构。

设计要点
--------
1. 所有业务表都带 `enterprise_id`，天然按客户分片——改一张凭证只写一行，
   不再整份重写，多人同时改不同客户互不影响。
2. `enterprises.version` 做乐观锁：客户端保存时带上版本号，
   服务端发现落后就返回冲突，杜绝「后保存的静默覆盖」。
3. 金额沿用 REAL（与现有前端口径一致，四舍五入到分），
   如需绝对精度可后续迁移为整数分。
4. 迁移是幂等的：重复执行只会补齐缺失行，不会重复插入。
"""

import json
import os
import sqlite3
from datetime import datetime

SCHEMA = """
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- 用户与会话（多用户后端）
CREATE TABLE IF NOT EXISTS users (
    id            TEXT PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE,
    display_name  TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL DEFAULT '',
    role          TEXT NOT NULL DEFAULT 'accountant',   -- admin | accountant
    enabled       INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
    token      TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
);

-- 客户（账套）
CREATE TABLE IF NOT EXISTS enterprises (
    id             TEXT PRIMARY KEY,
    name           TEXT NOT NULL,
    short_name     TEXT NOT NULL DEFAULT '',
    tax_no         TEXT NOT NULL DEFAULT '',
    period         TEXT NOT NULL,
    standard       TEXT NOT NULL DEFAULT '',
    taxpayer_type  TEXT NOT NULL DEFAULT '',
    version        INTEGER NOT NULL DEFAULT 1,
    updated_at     TEXT NOT NULL
);

-- 谁能看哪个客户
CREATE TABLE IF NOT EXISTS user_clients (
    user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    enterprise_id TEXT NOT NULL REFERENCES enterprises(id) ON DELETE CASCADE,
    permission    TEXT NOT NULL DEFAULT 'edit',   -- view | edit
    PRIMARY KEY (user_id, enterprise_id)
);

-- 凭证
CREATE TABLE IF NOT EXISTS vouchers (
    id            TEXT PRIMARY KEY,
    enterprise_id TEXT NOT NULL REFERENCES enterprises(id) ON DELETE CASCADE,
    number        TEXT NOT NULL,
    date          TEXT NOT NULL,
    summary       TEXT NOT NULL DEFAULT '',
    status        TEXT NOT NULL DEFAULT 'posted',
    source        TEXT NOT NULL DEFAULT 'manual',
    template_name TEXT NOT NULL DEFAULT '',
    invoice_ids   TEXT NOT NULL DEFAULT '[]',
    created_at    TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_vouchers_ent_date ON vouchers(enterprise_id, date);
CREATE INDEX IF NOT EXISTS idx_vouchers_number ON vouchers(enterprise_id, number);

CREATE TABLE IF NOT EXISTS voucher_entries (
    id           TEXT PRIMARY KEY,
    voucher_id   TEXT NOT NULL REFERENCES vouchers(id) ON DELETE CASCADE,
    seq          INTEGER NOT NULL DEFAULT 0,
    summary      TEXT NOT NULL DEFAULT '',
    account_code TEXT NOT NULL,
    account_name TEXT NOT NULL DEFAULT '',
    debit        REAL NOT NULL DEFAULT 0,
    credit       REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_entries_voucher ON voucher_entries(voucher_id);

-- 发票
CREATE TABLE IF NOT EXISTS invoices (
    id            TEXT PRIMARY KEY,
    enterprise_id TEXT NOT NULL REFERENCES enterprises(id) ON DELETE CASCADE,
    number        TEXT NOT NULL,
    date          TEXT NOT NULL,
    direction     TEXT NOT NULL,
    type          TEXT NOT NULL DEFAULT '',
    counterparty  TEXT NOT NULL DEFAULT '',
    amount        REAL NOT NULL DEFAULT 0,
    tax           REAL NOT NULL DEFAULT 0,
    total         REAL NOT NULL DEFAULT 0,
    tax_rate      REAL NOT NULL DEFAULT 0,
    status        TEXT NOT NULL DEFAULT 'pending',
    template_name TEXT NOT NULL DEFAULT '',
    voucher_id    TEXT,
    lines_json    TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_invoices_ent ON invoices(enterprise_id, date);

-- 科目表
CREATE TABLE IF NOT EXISTS accounts (
    enterprise_id TEXT NOT NULL REFERENCES enterprises(id) ON DELETE CASCADE,
    code          TEXT NOT NULL,
    name          TEXT NOT NULL DEFAULT '',
    category      TEXT NOT NULL DEFAULT 'asset',
    direction     TEXT NOT NULL DEFAULT 'debit',
    enabled       INTEGER NOT NULL DEFAULT 1,
    is_cash       INTEGER NOT NULL DEFAULT 0,
    parent        TEXT,
    level         INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (enterprise_id, code)
);

-- 期初余额（按期间）
CREATE TABLE IF NOT EXISTS openings (
    enterprise_id TEXT NOT NULL REFERENCES enterprises(id) ON DELETE CASCADE,
    period_key    TEXT NOT NULL,
    code          TEXT NOT NULL,
    name          TEXT NOT NULL DEFAULT '',
    debit         REAL NOT NULL DEFAULT 0,
    credit        REAL NOT NULL DEFAULT 0,
    PRIMARY KEY (enterprise_id, period_key, code)
);

-- 凭证附件
CREATE TABLE IF NOT EXISTS attachments (
    id            TEXT PRIMARY KEY,
    enterprise_id TEXT NOT NULL REFERENCES enterprises(id) ON DELETE CASCADE,
    voucher_id    TEXT NOT NULL REFERENCES vouchers(id) ON DELETE CASCADE,
    name          TEXT NOT NULL,
    mime          TEXT NOT NULL DEFAULT '',
    size          INTEGER NOT NULL DEFAULT 0,
    data_url      TEXT NOT NULL DEFAULT '',
    uploaded_at   TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_attachments_voucher ON attachments(voucher_id);

-- 票据影像库（尚未挂到凭证）
CREATE TABLE IF NOT EXISTS pendings (
    id            TEXT PRIMARY KEY,
    enterprise_id TEXT NOT NULL REFERENCES enterprises(id) ON DELETE CASCADE,
    name          TEXT NOT NULL,
    mime          TEXT NOT NULL DEFAULT '',
    size          INTEGER NOT NULL DEFAULT 0,
    data_url      TEXT NOT NULL DEFAULT '',
    uploaded_at   TEXT NOT NULL DEFAULT '',
    note          TEXT NOT NULL DEFAULT ''
);

-- 客户看账分享令牌
CREATE TABLE IF NOT EXISTS shares (
    enterprise_id TEXT PRIMARY KEY REFERENCES enterprises(id) ON DELETE CASCADE,
    token         TEXT NOT NULL,
    created_at    TEXT NOT NULL,
    expires_at    TEXT
);

-- 操作留痕
CREATE TABLE IF NOT EXISTS audit (
    id            TEXT PRIMARY KEY,
    at            TEXT NOT NULL,
    action        TEXT NOT NULL,
    detail        TEXT NOT NULL DEFAULT '',
    user_id       TEXT,
    enterprise_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit(at DESC);
"""


def connect(db_path):
    os.makedirs(os.path.dirname(db_path) or '.', exist_ok=True)
    conn = sqlite3.connect(db_path, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA journal_mode = WAL')
    conn.execute('PRAGMA foreign_keys = ON')
    return conn


def init_schema(db_path):
    conn = connect(db_path)
    try:
        conn.executescript(SCHEMA)
        conn.commit()
    finally:
        conn.close()


def _now():
    return datetime.now().isoformat(timespec='seconds')


def _round2(value):
    return round(float(value or 0), 2)


def _as_int(value):
    return 1 if value else 0


def migrate_from_json(conn, payload):
    """把整份 JSON 账套导入关系表。幂等：已存在的行会被覆盖为 JSON 中的值。"""
    stats = {'enterprises': 0, 'vouchers': 0, 'entries': 0, 'invoices': 0,
             'accounts': 0, 'openings': 0, 'attachments': 0, 'pendings': 0,
             'shares': 0, 'audit': 0}

    enterprises = payload.get('enterprises') or []
    data_by_ent = payload.get('dataByEnterprise') or {}

    for ent in enterprises:
        ent_id = ent.get('id')
        if not ent_id:
            continue
        conn.execute(
            """
            INSERT INTO enterprises (id, name, short_name, tax_no, period, standard, taxpayer_type, version, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name, short_name = excluded.short_name, tax_no = excluded.tax_no,
                period = excluded.period, standard = excluded.standard,
                taxpayer_type = excluded.taxpayer_type, updated_at = excluded.updated_at
            """,
            (ent_id, ent.get('name', ''), ent.get('shortName', ''), ent.get('taxNo', ''),
             ent.get('period', ''), ent.get('standard', ''), ent.get('taxpayerType', ''), _now()),
        )
        stats['enterprises'] += 1

        data = data_by_ent.get(ent_id) or {}

        for account in data.get('accounts') or []:
            conn.execute(
                """
                INSERT INTO accounts (enterprise_id, code, name, category, direction, enabled, is_cash, parent, level)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(enterprise_id, code) DO UPDATE SET
                    name = excluded.name, category = excluded.category, direction = excluded.direction,
                    enabled = excluded.enabled, is_cash = excluded.is_cash,
                    parent = excluded.parent, level = excluded.level
                """,
                (ent_id, account.get('code'), account.get('name', ''),
                 account.get('category', 'asset'), account.get('direction', 'debit'),
                 _as_int(account.get('enabled', True)), _as_int(account.get('isCash')),
                 account.get('parent'), int(account.get('level') or 1)),
            )
            stats['accounts'] += 1

        for voucher in data.get('vouchers') or []:
            voucher_id = voucher.get('id')
            if not voucher_id:
                continue
            conn.execute(
                """
                INSERT INTO vouchers (id, enterprise_id, number, date, summary, status, source, template_name, invoice_ids, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    number = excluded.number, date = excluded.date, summary = excluded.summary,
                    status = excluded.status, source = excluded.source,
                    template_name = excluded.template_name, invoice_ids = excluded.invoice_ids
                """,
                (voucher_id, ent_id, voucher.get('number', ''), voucher.get('date', ''),
                 voucher.get('summary', ''), voucher.get('status', 'posted'),
                 voucher.get('source', 'manual'), voucher.get('templateName', ''),
                 json.dumps(voucher.get('invoiceIds') or [], ensure_ascii=False),
                 voucher.get('createdAt', '')),
            )
            stats['vouchers'] += 1

            conn.execute('DELETE FROM voucher_entries WHERE voucher_id = ?', (voucher_id,))
            for seq, entry in enumerate(voucher.get('entries') or []):
                conn.execute(
                    """
                    INSERT INTO voucher_entries (id, voucher_id, seq, summary, account_code, account_name, debit, credit)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (entry.get('id') or f'{voucher_id}-e{seq + 1}', voucher_id, seq,
                     entry.get('summary', ''), entry.get('accountCode', ''),
                     entry.get('accountName', ''), _round2(entry.get('debit')),
                     _round2(entry.get('credit'))),
                )
                stats['entries'] += 1

            for attachment in voucher.get('attachments') or []:
                conn.execute(
                    """
                    INSERT INTO attachments (id, enterprise_id, voucher_id, name, mime, size, data_url, uploaded_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET name = excluded.name, data_url = excluded.data_url
                    """,
                    (attachment.get('id'), ent_id, voucher_id, attachment.get('name', ''),
                     attachment.get('mime', ''), int(attachment.get('size') or 0),
                     attachment.get('dataUrl', ''), attachment.get('uploadedAt', '')),
                )
                stats['attachments'] += 1

        for invoice in data.get('invoices') or []:
            invoice_id = invoice.get('id')
            if not invoice_id:
                continue
            conn.execute(
                """
                INSERT INTO invoices (id, enterprise_id, number, date, direction, type, counterparty,
                                      amount, tax, total, tax_rate, status, template_name, voucher_id, lines_json)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    number = excluded.number, date = excluded.date, direction = excluded.direction,
                    counterparty = excluded.counterparty, amount = excluded.amount, tax = excluded.tax,
                    total = excluded.total, tax_rate = excluded.tax_rate, status = excluded.status,
                    template_name = excluded.template_name, voucher_id = excluded.voucher_id,
                    lines_json = excluded.lines_json
                """,
                (invoice_id, ent_id, invoice.get('number', ''), invoice.get('date', ''),
                 invoice.get('direction', 'input'), invoice.get('type', ''),
                 invoice.get('counterparty', ''), _round2(invoice.get('amount')),
                 _round2(invoice.get('tax')), _round2(invoice.get('total')),
                 float(invoice.get('taxRate') or 0), invoice.get('status', 'pending'),
                 invoice.get('templateName', ''), invoice.get('voucherId'),
                 json.dumps(invoice.get('lines') or [], ensure_ascii=False)),
            )
            stats['invoices'] += 1

        for period_key, rows in (data.get('openings') or {}).items():
            for row in rows or []:
                conn.execute(
                    """
                    INSERT INTO openings (enterprise_id, period_key, code, name, debit, credit)
                    VALUES (?, ?, ?, ?, ?, ?)
                    ON CONFLICT(enterprise_id, period_key, code) DO UPDATE SET
                        name = excluded.name, debit = excluded.debit, credit = excluded.credit
                    """,
                    (ent_id, period_key, row.get('code'), row.get('name', ''),
                     _round2(row.get('debit')), _round2(row.get('credit'))),
                )
                stats['openings'] += 1

        for doc in data.get('pendings') or []:
            conn.execute(
                """
                INSERT INTO pendings (id, enterprise_id, name, mime, size, data_url, uploaded_at, note)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET name = excluded.name, data_url = excluded.data_url
                """,
                (doc.get('id'), ent_id, doc.get('name', ''), doc.get('mime', ''),
                 int(doc.get('size') or 0), doc.get('dataUrl', ''),
                 doc.get('uploadedAt', ''), doc.get('note', '')),
            )
            stats['pendings'] += 1

        share = data.get('share')
        if share and share.get('token'):
            conn.execute(
                """
                INSERT INTO shares (enterprise_id, token, created_at, expires_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(enterprise_id) DO UPDATE SET
                    token = excluded.token, created_at = excluded.created_at, expires_at = excluded.expires_at
                """,
                (ent_id, share.get('token'), share.get('createdAt', ''), share.get('expiresAt')),
            )
            stats['shares'] += 1

    for item in payload.get('audit') or []:
        audit_id = item.get('id')
        if not audit_id:
            continue
        conn.execute(
            """
            INSERT INTO audit (id, at, action, detail, user_id, enterprise_id)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET action = excluded.action, detail = excluded.detail
            """,
            (audit_id, item.get('at', ''), item.get('action', ''), item.get('detail', ''),
             item.get('userId'), item.get('enterpriseId')),
        )
        stats['audit'] += 1

    conn.commit()
    return stats


def verify_migration(conn, payload):
    """把 JSON 与关系表的关键数字逐项对照，返回差异列表（空表示完全一致）。"""
    diffs = []

    for ent in payload.get('enterprises') or []:
        ent_id = ent.get('id')
        data = (payload.get('dataByEnterprise') or {}).get(ent_id) or {}
        vouchers = data.get('vouchers') or []

        def scalar(sql, params=()):
            row = conn.execute(sql, params).fetchone()
            return row[0] if row else 0

        db_vouchers = scalar('SELECT COUNT(*) FROM vouchers WHERE enterprise_id = ?', (ent_id,))
        if db_vouchers != len(vouchers):
            diffs.append(f'{ent_id} 凭证数 JSON={len(vouchers)} DB={db_vouchers}')

        json_debit = _round2(sum(e.get('debit', 0) for v in vouchers for e in (v.get('entries') or [])))
        db_debit = _round2(scalar(
            """SELECT COALESCE(SUM(e.debit), 0) FROM voucher_entries e
               JOIN vouchers v ON v.id = e.voucher_id WHERE v.enterprise_id = ?""", (ent_id,)))
        if abs(json_debit - db_debit) > 0.005:
            diffs.append(f'{ent_id} 借方合计 JSON={json_debit} DB={db_debit}')

        json_credit = _round2(sum(e.get('credit', 0) for v in vouchers for e in (v.get('entries') or [])))
        db_credit = _round2(scalar(
            """SELECT COALESCE(SUM(e.credit), 0) FROM voucher_entries e
               JOIN vouchers v ON v.id = e.voucher_id WHERE v.enterprise_id = ?""", (ent_id,)))
        if abs(json_credit - db_credit) > 0.005:
            diffs.append(f'{ent_id} 贷方合计 JSON={json_credit} DB={db_credit}')

        invoices = data.get('invoices') or []
        db_invoices = scalar('SELECT COUNT(*) FROM invoices WHERE enterprise_id = ?', (ent_id,))
        if db_invoices != len(invoices):
            diffs.append(f'{ent_id} 发票数 JSON={len(invoices)} DB={db_invoices}')

        json_invoice_total = _round2(sum(i.get('total', 0) for i in invoices))
        db_invoice_total = _round2(scalar(
            'SELECT COALESCE(SUM(total), 0) FROM invoices WHERE enterprise_id = ?', (ent_id,)))
        if abs(json_invoice_total - db_invoice_total) > 0.005:
            diffs.append(f'{ent_id} 发票合计 JSON={json_invoice_total} DB={db_invoice_total}')

        accounts = data.get('accounts') or []
        db_accounts = scalar('SELECT COUNT(*) FROM accounts WHERE enterprise_id = ?', (ent_id,))
        if db_accounts != len(accounts):
            diffs.append(f'{ent_id} 科目数 JSON={len(accounts)} DB={db_accounts}')

        openings = data.get('openings') or {}
        json_opening_rows = sum(len(rows or []) for rows in openings.values())
        db_openings = scalar('SELECT COUNT(*) FROM openings WHERE enterprise_id = ?', (ent_id,))
        if db_openings < json_opening_rows:
            diffs.append(f'{ent_id} 期初行数 JSON={json_opening_rows} DB={db_openings}')

        json_opening_net = _round2(sum(
            (row.get('debit') or 0) - (row.get('credit') or 0)
            for rows in openings.values() for row in (rows or [])))
        db_opening_net = _round2(scalar(
            'SELECT COALESCE(SUM(debit - credit), 0) FROM openings WHERE enterprise_id = ?', (ent_id,)))
        if abs(json_opening_net - db_opening_net) > 0.005:
            diffs.append(f'{ent_id} 期初净额 JSON={json_opening_net} DB={db_opening_net}')

    return diffs


def rebuild_payload(conn):
    """把关系表还原成原来的 JSON 结构，用于等价性验证与回退导出。"""
    enterprises = [dict(row) for row in conn.execute(
        'SELECT id, name, short_name, tax_no, period, standard, taxpayer_type FROM enterprises ORDER BY id')]
    payload = {
        'enterprises': [
            {
                'id': e['id'], 'name': e['name'], 'shortName': e['short_name'], 'taxNo': e['tax_no'],
                'period': e['period'], 'standard': e['standard'], 'taxpayerType': e['taxpayer_type'],
            }
            for e in enterprises
        ],
        'dataByEnterprise': {},
        'audit': [
            {'id': row['id'], 'at': row['at'], 'action': row['action'], 'detail': row['detail']}
            for row in conn.execute('SELECT id, at, action, detail FROM audit ORDER BY at')
        ],
    }

    for enterprise in enterprises:
        ent_id = enterprise['id']
        accounts = [
            {
                'code': row['code'], 'name': row['name'], 'category': row['category'],
                'direction': row['direction'], 'enabled': bool(row['enabled']),
                'isCash': bool(row['is_cash']), 'parent': row['parent'], 'level': row['level'],
            }
            for row in conn.execute('SELECT * FROM accounts WHERE enterprise_id = ? ORDER BY code', (ent_id,))
        ]

        voucher_rows = list(conn.execute(
            'SELECT * FROM vouchers WHERE enterprise_id = ? ORDER BY date, number', (ent_id,)))
        vouchers = []
        for voucher in voucher_rows:
            entries = [
                {
                    'id': row['id'], 'summary': row['summary'], 'accountCode': row['account_code'],
                    'accountName': row['account_name'], 'debit': row['debit'], 'credit': row['credit'],
                }
                for row in conn.execute(
                    'SELECT * FROM voucher_entries WHERE voucher_id = ? ORDER BY seq', (voucher['id'],))
            ]
            attachments = [
                {
                    'id': row['id'], 'name': row['name'], 'mime': row['mime'],
                    'size': row['size'], 'dataUrl': row['data_url'], 'uploadedAt': row['uploaded_at'],
                }
                for row in conn.execute('SELECT * FROM attachments WHERE voucher_id = ?', (voucher['id'],))
            ]
            voucher_dict = {
                'id': voucher['id'], 'number': voucher['number'], 'date': voucher['date'],
                'summary': voucher['summary'], 'status': voucher['status'], 'source': voucher['source'],
                'templateName': voucher['template_name'], 'invoiceIds': json.loads(voucher['invoice_ids'] or '[]'),
                'entries': entries, 'createdAt': voucher['created_at'],
            }
            if attachments:
                voucher_dict['attachments'] = attachments
            vouchers.append(voucher_dict)

        invoices = [
            {
                'id': row['id'], 'number': row['number'], 'date': row['date'], 'direction': row['direction'],
                'type': row['type'], 'counterparty': row['counterparty'], 'amount': row['amount'],
                'tax': row['tax'], 'total': row['total'], 'taxRate': row['tax_rate'],
                'status': row['status'], 'templateName': row['template_name'],
                'voucherId': row['voucher_id'], 'lines': json.loads(row['lines_json'] or '[]'),
            }
            for row in conn.execute('SELECT * FROM invoices WHERE enterprise_id = ? ORDER BY date', (ent_id,))
        ]

        openings = {}
        for row in conn.execute(
                'SELECT * FROM openings WHERE enterprise_id = ? ORDER BY period_key, code', (ent_id,)):
            openings.setdefault(row['period_key'], []).append(
                {'code': row['code'], 'name': row['name'], 'debit': row['debit'], 'credit': row['credit']})

        pendings = [
            {
                'id': row['id'], 'name': row['name'], 'mime': row['mime'], 'size': row['size'],
                'dataUrl': row['data_url'], 'uploadedAt': row['uploaded_at'], 'note': row['note'],
            }
            for row in conn.execute('SELECT * FROM pendings WHERE enterprise_id = ?', (ent_id,))
        ]

        share_row = conn.execute('SELECT * FROM shares WHERE enterprise_id = ?', (ent_id,)).fetchone()
        share = None
        if share_row:
            share = {'token': share_row['token'], 'createdAt': share_row['created_at']}
            if share_row['expires_at']:
                share['expiresAt'] = share_row['expires_at']

        data = {'invoices': invoices, 'vouchers': vouchers, 'accounts': accounts, 'openings': openings}
        if pendings:
            data['pendings'] = pendings
        if share:
            data['share'] = share
        payload['dataByEnterprise'][ent_id] = data

    return payload