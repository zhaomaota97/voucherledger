"""API 冒烟测试：健康检查、登录、账套、状态、注册隔离、管理空间。"""
import json
import sys
import urllib.error
import urllib.request
import os

BASE = "http://127.0.0.1:8789"


def call(method, path, body=None, token=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw or b"{}")
        except Exception:
            return e.code, {"raw": raw[:200].decode("utf-8", "ignore")}


def main():
    ok = True

    st, body = call("GET", "/api/health")
    print(f"[health] {st} {body}")
    ok &= st == 200

    st, body = call("POST", "/api/auth/login", {"account": os.environ.get("SMOKE_ADMIN_ACCOUNT", "admin"), "password": os.environ.get("SMOKE_ADMIN_PASSWORD", "")})
    print(f"[admin login] {st} role={body.get('user', {}).get('role')}")
    ok &= st == 200 and body.get("user", {}).get("role") == "admin"
    admin_token = body.get("token")

    st, body = call("POST", "/api/auth/login", {"account": os.environ.get("SMOKE_ACCOUNT", ""), "password": os.environ.get("SMOKE_PASSWORD", "")})
    print(f"[preset login] {st} user={body.get('user', {}).get('account')}")
    ok &= st == 200
    user_token = body.get("token")

    st, body = call("GET", "/api/auth/me", token=user_token)
    print(f"[me] {st} account={body.get('account')} enterprises={body.get('enterprise_ids')}")
    ok &= st == 200

    st, body = call("GET", "/api/state", token=user_token)
    payload = body.get("payload") or {}
    dbe = payload.get("dataByEnterprise") or {}
    total = sum(len(v.get("vouchers") or []) for v in dbe.values())
    print(f"[state] {st} enterprises={len(dbe)} vouchers={total}")
    ok &= st == 200 and total == 1062

    st, body = call("GET", "/api/enterprises", token=user_token)
    print(f"[enterprises] {st} {body.get('items')}")
    ok &= st == 200 and len(body.get("items") or []) == 1

    st, body = call("GET", "/api/admin/users", token=user_token)
    print(f"[admin as user] {st} (应为 403)")
    ok &= st == 403

    st, body = call("GET", "/api/admin/users", token=admin_token)
    print(f"[admin users] {st} count={len(body.get('items') or [])}")
    ok &= st == 200

    st, body = call("GET", "/api/admin/stats", token=admin_token)
    print(f"[admin stats] {st} {body}")
    ok &= st == 200 and body.get("vouchers") == 1062

    # 注册新账号 → 应无数据
    st, body = call("POST", "/api/auth/register", {"account": os.environ.get("SMOKE_NEW_ACCOUNT", ""), "password": os.environ.get("SMOKE_NEW_PASSWORD", "")})
    print(f"[register] {st} role={body.get('user', {}).get('role')}")
    ok &= st in (200, 409)
    new_token = body.get("token")
    if new_token:
        st, body = call("GET", "/api/state", token=new_token)
        print(f"[new user state] {st} empty={body.get('empty')} payload={body.get('payload')}")
        ok &= st == 200 and body.get("empty") is True and body.get("payload") is None

    print("\n=== 冒烟结果:", "全部通过" if ok else "有失败项", "===")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
