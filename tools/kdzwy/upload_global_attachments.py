import json
import os
import urllib.request
import uuid

BASE = "https://zzb.focus.beer/api"
DEST = r"C:\Users\ning\Desktop\test\kdzwy-attachments"
ACCOUNT, PASSWORD = os.environ.get("KD_PHONE", ""), os.environ.get("KD_PASSWORD", "")


def post_json(path, body):
    req = urllib.request.Request(
        BASE + path,
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode())


def get_json(path, token):
    req = urllib.request.Request(BASE + path, headers={"Authorization": f"Bearer {token}"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode())


login = post_json("/auth/login", {"account": ACCOUNT, "password": PASSWORD})
token = login["token"]
ents = get_json("/enterprises", token)
eid = ents["items"][0]["eid"]
print("eid:", eid)

meta = json.load(open(os.path.join(DEST, "meta.json"), encoding="utf-8"))
print("待导入:", len(meta))

# 构造 multipart
boundary = "----vl" + uuid.uuid4().hex
parts = []
for m in meta:
    path = os.path.join(DEST, m["file"])
    data = open(path, "rb").read()
    parts.append(
        (
            b"--" + boundary.encode() + b"\r\n"
            b'Content-Disposition: form-data; name="files"; filename="'
            + m["name"].encode("utf-8")
            + b'"\r\n'
            b"Content-Type: application/octet-stream\r\n\r\n"
            + data
            + b"\r\n"
        )
    )
body = b"".join(parts) + b"--" + boundary.encode() + b"--\r\n"

req = urllib.request.Request(
    BASE + f"/enterprises/{eid}/attachments/batch",
    data=body,
    headers={
        "Authorization": f"Bearer {token}",
        "Content-Type": f"multipart/form-data; boundary={boundary}",
    },
    method="POST",
)
with urllib.request.urlopen(req, timeout=180) as r:
    res = json.loads(r.read().decode())
print("结果:", json.dumps(res, ensure_ascii=False)[:600])
