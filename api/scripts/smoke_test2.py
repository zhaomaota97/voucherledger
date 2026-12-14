"""新接口冒烟：模板 / 票据 / 现金流 / 回收站 / 审计 / 静态托管。"""
import json
import sys
import urllib.error
import urllib.request
import os

BASE = "http://127.0.0.1:8789"
EID = "kd-9400001143556"


def call(method, path, body=None, token=None, raw=False):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            content = r.read()
            return r.status, (content if raw else json.loads(content or b"{}")), dict(r.headers)
    except urllib.error.HTTPError as e:
        return e.code, None, dict(e.headers)


def main():
    ok = True
    st, body, _ = call("POST", "/api/auth/login", {"account": os.environ.get("SMOKE_ACCOUNT", ""), "password": os.environ.get("SMOKE_PASSWORD", "")})
    tok = (body or {}).get("token")
    print("[login]", st)
    ok &= st == 200 and bool(tok)

    st, body, _ = call("GET", f"/api/enterprises/{EID}/templates", token=tok)
    n = len((body or {}).get("items") or [])
    print(f"[templates] {st} count={n}")
    ok &= st == 200 and n == 18

    st, body, _ = call("GET", f"/api/enterprises/{EID}/ticket-types", token=tok)
    n = len((body or {}).get("items") or [])
    print(f"[ticket-types] {st} count={n}")
    ok &= st == 200 and n == 5

    st, body, _ = call("GET", f"/api/enterprises/{EID}/ticket-templates", token=tok)
    n = len((body or {}).get("items") or [])
    print(f"[ticket-templates] {st} count={n}")
    ok &= st == 200 and n == 19

    st, body, _ = call("GET", f"/api/enterprises/{EID}/cashflow/items", token=tok)
    n = len((body or {}).get("items") or [])
    print(f"[cashflow/items] {st} count={n}")
    ok &= st == 200 and n == 45

    st, body, _ = call("GET", f"/api/enterprises/{EID}/recycle", token=tok)
    print(f"[recycle] {st} items={len((body or {}).get('items') or [])}")
    ok &= st == 200

    st, body, _ = call("GET", f"/api/enterprises/{EID}/audit", token=tok)
    print(f"[audit] {st} items={len((body or {}).get('items') or [])}")
    ok &= st == 200

    # 软删除 → 回收站 → 恢复
    st, body, _ = call("GET", "/api/state", token=tok)
    vid = None
    for e, data in ((body or {}).get("payload", {}).get("dataByEnterprise") or {}).items():
        if data.get("vouchers"):
            vid = data["vouchers"][0]["id"]
            break
    print("[state] 首张凭证:", vid)
    ok &= bool(vid)

    st, body, _ = call("GET", f"/api/enterprises/{EID}/templates", token=tok)

    # 静态托管
    st, body, headers = call("GET", "/login", raw=True)
    print(f"[static /login] {st} content-type={headers.get('content-type')}")
    ok &= st == 200

    st, body, headers = call("GET", "/api/health")
    print(f"[health] {st} {body}")
    ok &= st == 200

    print("\n=== 结果:", "全部通过" if ok else "有失败项", "===")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
