#!/usr/bin/env python3
"""Voucher Ledger 本地服务

- 把整份应用状态存进 SQLite（data/voucherledger.db）
- 生产模式下同时托管 dist/ 静态站点

用法：
    python server/server.py            # 默认 http://127.0.0.1:8787
    VL_PORT=9000 python server/server.py

零第三方依赖，只用标准库。
"""

import json
import mimetypes
import os
import sqlite3
import time
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.dirname(ROOT)
DATA_DIR = os.path.join(PROJECT, 'data')
DB_PATH = os.path.join(DATA_DIR, 'voucherledger.db')
BACKUP_DIR = os.path.join(DATA_DIR, 'backups')
DIST_DIR = os.path.join(PROJECT, 'dist')
PORT = int(os.environ.get('VL_PORT', '8787'))
# 默认只监听本机；部署到云服务器时设 VL_HOST=0.0.0.0
HOST = os.environ.get('VL_HOST', '127.0.0.1')
# 部署到公网时建议设置 VL_AUTH=用户名:密码，所有请求需 HTTP 基本认证
AUTH = os.environ.get('VL_AUTH', '').strip()
MAX_BODY = 32 * 1024 * 1024  # 单次写入上限 32MB
BACKUP_INTERVAL = int(os.environ.get('VL_BACKUP_INTERVAL', '300'))  # 秒
BACKUP_KEEP = int(os.environ.get('VL_BACKUP_KEEP', '30'))  # 保留份数

_last_backup_at = 0.0


def connect():
    os.makedirs(DATA_DIR, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS app_state (
            id         INTEGER PRIMARY KEY CHECK (id = 1),
            payload    TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )
    conn.commit()
    return conn


def read_state():
    conn = connect()
    try:
        row = conn.execute('SELECT payload, updated_at FROM app_state WHERE id = 1').fetchone()
    finally:
        conn.close()
    if not row:
        return None
    return {'payload': json.loads(row[0]), 'updatedAt': row[1]}


def write_state(payload):
    now = datetime.now().isoformat(timespec='seconds')
    conn = connect()
    try:
        conn.execute(
            """
            INSERT INTO app_state (id, payload, updated_at) VALUES (1, ?, ?)
            ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at
            """,
            (json.dumps(payload, ensure_ascii=False), now),
        )
        conn.commit()
    finally:
        conn.close()
    return now


def prune_backups():
    try:
        files = sorted(
            (name for name in os.listdir(BACKUP_DIR) if name.startswith('state-') and name.endswith('.json'))
        )
    except FileNotFoundError:
        return
    extra = len(files) - BACKUP_KEEP
    for name in files[:max(extra, 0)]:
        try:
            os.remove(os.path.join(BACKUP_DIR, name))
        except OSError:
            pass


def backup_state(payload, force=False):
    """把当前状态快照到 data/backups/，按间隔节流，只保留最近若干份。"""
    global _last_backup_at
    now = time.time()
    if not force and now - _last_backup_at < BACKUP_INTERVAL:
        return None
    os.makedirs(BACKUP_DIR, exist_ok=True)
    stamp = datetime.now().strftime('%Y%m%d-%H%M%S')
    path = os.path.join(BACKUP_DIR, f'state-{stamp}.json')
    with open(path, 'w', encoding='utf-8') as handle:
        json.dump(payload, handle, ensure_ascii=False)
    _last_backup_at = now
    prune_backups()
    return path


def list_backups():
    if not os.path.isdir(BACKUP_DIR):
        return []
    items = []
    for name in sorted(os.listdir(BACKUP_DIR), reverse=True):
        if not (name.startswith('state-') and name.endswith('.json')):
            continue
        full = os.path.join(BACKUP_DIR, name)
        try:
            stat = os.stat(full)
        except OSError:
            continue
        summary = {'enterprises': 0, 'vouchers': 0}
        try:
            with open(full, encoding='utf-8') as handle:
                snapshot = json.load(handle)
            summary['enterprises'] = len(snapshot.get('enterprises') or [])
            for data in (snapshot.get('dataByEnterprise') or {}).values():
                summary['vouchers'] += len(data.get('vouchers') or [])
        except (OSError, ValueError):
            summary['broken'] = True
        items.append({
            'name': name,
            'bytes': stat.st_size,
            'createdAt': datetime.fromtimestamp(stat.st_mtime).isoformat(timespec='seconds'),
            'enterprises': summary['enterprises'],
            'vouchers': summary['vouchers'],
            'broken': summary.get('broken', False),
        })
    return items


class Handler(BaseHTTPRequestHandler):
    server_version = 'VoucherLedger/0.1'

    # ---------- 基础工具 ----------
    def log_message(self, fmt, *args):  # 安静一点，只留错误
        if args and str(args[0]).startswith(('4', '5')):
            super().log_message(fmt, *args)

    def _send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()
        self.wfile.write(body)

    def _authorized(self):
        """未配置 VL_AUTH 时不做校验；配置后除健康检查外都要求基本认证。"""
        if not AUTH:
            return True
        if self.path.startswith('/api/health'):
            return True
        header = self.headers.get('Authorization') or ''
        if not header.startswith('Basic '):
            return False
        import base64
        try:
            decoded = base64.b64decode(header[6:]).decode('utf-8')
        except Exception:  # noqa: BLE001
            return False
        return decoded == AUTH

    def _require_auth(self):
        if self._authorized():
            return True
        self.send_response(401)
        self.send_header('WWW-Authenticate', 'Basic realm="voucherledger"')
        self.send_header('Content-Length', '0')
        self.end_headers()
        return False

    def _read_json(self):
        length = int(self.headers.get('Content-Length') or 0)
        if length <= 0:
            return None
        if length > MAX_BODY:
            raise ValueError('payload too large')
        raw = self.rfile.read(length)
        return json.loads(raw.decode('utf-8'))

    # ---------- 路由 ----------
    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, PUT, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.end_headers()

    def do_GET(self):
        if not self._require_auth():
            return
        if self.path.startswith('/api/health'):
            self._send_json(200, {'ok': True, 'db': DB_PATH})
            return
        if self.path.startswith('/api/backups/'):
            name = os.path.basename(self.path.split('/api/backups/', 1)[1].split('?')[0])
            path = os.path.join(BACKUP_DIR, name)
            if not (name.startswith('state-') and name.endswith('.json')) or not os.path.isfile(path):
                self._send_json(404, {'ok': False, 'error': '备份不存在'})
                return
            try:
                with open(path, 'r', encoding='utf-8') as handle:
                    payload = json.load(handle)
            except Exception as error:  # noqa: BLE001
                self._send_json(500, {'ok': False, 'error': str(error)})
                return
            self._send_json(200, {'ok': True, 'name': name, 'payload': payload})
            return
        if self.path.startswith('/api/backups'):
            self._send_json(200, {'ok': True, 'backups': list_backups()})
            return
        if self.path.startswith('/api/state'):
            try:
                state = read_state()
            except Exception as error:  # noqa: BLE001
                self._send_json(500, {'ok': False, 'error': str(error)})
                return
            if not state:
                self._send_json(200, {'ok': True, 'payload': None, 'updatedAt': None})
                return
            self._send_json(200, {'ok': True, **state})
            return
        self._serve_static()

    def do_PUT(self):
        if not self._require_auth():
            return
        if not self.path.startswith('/api/state'):
            self._send_json(404, {'ok': False, 'error': 'not found'})
            return
        try:
            payload = self._read_json()
            if payload is None:
                self._send_json(400, {'ok': False, 'error': 'empty body'})
                return
            updated_at = write_state(payload)
            backup_path = backup_state(payload)
        except Exception as error:  # noqa: BLE001
            self._send_json(400, {'ok': False, 'error': str(error)})
            return
        self._send_json(200, {'ok': True, 'updatedAt': updated_at})

    def do_POST(self):
        """手动立即备份：POST /api/backups（不节流，返回新备份信息）"""
        if not self._require_auth():
            return
        if not self.path.startswith('/api/backups'):
            self._send_json(404, {'ok': False, 'error': 'not found'})
            return
        try:
            state = read_state()
            if not state:
                self._send_json(400, {'ok': False, 'error': '还没有存档可以备份'})
                return
            path = backup_state(state['payload'], force=True)
        except Exception as error:  # noqa: BLE001
            self._send_json(500, {'ok': False, 'error': str(error)})
            return
        self._send_json(200, {'ok': True, 'name': os.path.basename(path) if path else None, 'backups': list_backups()})

    # ---------- 静态文件 ----------
    def _serve_static(self):
        if not os.path.isdir(DIST_DIR):
            self._send_json(404, {'ok': False, 'error': 'dist/ 不存在，请先 npm run build'})
            return
        path = self.path.split('?')[0]
        if path in ('', '/'):
            path = '/index.html'
        target = os.path.normpath(os.path.join(DIST_DIR, path.lstrip('/')))
        if not target.startswith(DIST_DIR) or not os.path.isfile(target):
            # SPA 路由回退
            target = os.path.join(DIST_DIR, 'index.html')
            if not os.path.isfile(target):
                self._send_json(404, {'ok': False, 'error': 'not found'})
                return
        content_type = mimetypes.guess_type(target)[0] or 'application/octet-stream'
        with open(target, 'rb') as handle:
            body = handle.read()
        self.send_response(200)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def main():
    connect().close()
    existing = read_state()
    if existing and existing.get('payload'):
        path = backup_state(existing['payload'], force=True)
        if path:
            print(f'startup backup: {path}')
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f'Voucher Ledger server: http://{HOST}:{PORT}')
    print(f'  auth    : {"已启用基本认证" if AUTH else "未启用（仅建议在可信网络内使用）"}')
    print(f'  database: {DB_PATH}')
    print(f'  backups : {BACKUP_DIR} (每 {BACKUP_INTERVAL}s 最多一份，保留 {BACKUP_KEEP} 份)')
    print(f'  static  : {DIST_DIR if os.path.isdir(DIST_DIR) else "(未构建)"}')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nbye')


if __name__ == '__main__':
    main()
