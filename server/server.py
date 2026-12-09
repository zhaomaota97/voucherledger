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
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.dirname(ROOT)
DATA_DIR = os.path.join(PROJECT, 'data')
DB_PATH = os.path.join(DATA_DIR, 'voucherledger.db')
DIST_DIR = os.path.join(PROJECT, 'dist')
PORT = int(os.environ.get('VL_PORT', '8787'))
MAX_BODY = 32 * 1024 * 1024  # 单次写入上限 32MB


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
        self.send_header('Access-Control-Allow-Methods', 'GET, PUT, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.end_headers()

    def do_GET(self):
        if self.path.startswith('/api/health'):
            self._send_json(200, {'ok': True, 'db': DB_PATH})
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
        if not self.path.startswith('/api/state'):
            self._send_json(404, {'ok': False, 'error': 'not found'})
            return
        try:
            payload = self._read_json()
            if payload is None:
                self._send_json(400, {'ok': False, 'error': 'empty body'})
                return
            updated_at = write_state(payload)
        except Exception as error:  # noqa: BLE001
            self._send_json(400, {'ok': False, 'error': str(error)})
            return
        self._send_json(200, {'ok': True, 'updatedAt': updated_at})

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
    server = ThreadingHTTPServer(('127.0.0.1', PORT), Handler)
    print(f'Voucher Ledger server: http://127.0.0.1:{PORT}')
    print(f'  database: {DB_PATH}')
    print(f'  static  : {DIST_DIR if os.path.isdir(DIST_DIR) else "(未构建)"}')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nbye')


if __name__ == '__main__':
    main()
