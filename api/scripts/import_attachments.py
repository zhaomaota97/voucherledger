"""导入账无忧附件文件到 storage，并登记到 attachments 表。"""
from __future__ import annotations

import argparse
import hashlib
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import create_engine, select  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.models import Attachment, Enterprise  # noqa: E402

HERE = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = Path(r"C:\Users\ning\Desktop\test\kdzwy-downloads\attachments")


def sha256_of(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--db-url", default=f"sqlite:///{(HERE / 'dev.db').as_posix()}")
    ap.add_argument("--source", default=str(DEFAULT_SOURCE))
    ap.add_argument("--storage", default=str(HERE / "storage"))
    args = ap.parse_args()

    src = Path(args.source)
    if not src.is_dir():
        print("附件目录不存在:", src)
        return

    engine = create_engine(args.db_url, future=True)
    storage = Path(args.storage) / "attachments"
    storage.mkdir(parents=True, exist_ok=True)

    with Session(engine) as db:
        ent = db.scalar(select(Enterprise))
        if ent is None:
            print("没有账套，先跑 bootstrap")
            return

        existing = {row for row in db.scalars(select(Attachment.sha256)).all()}
        added = skipped = 0
        for f in sorted(src.glob("*")):
            if not f.is_file():
                continue
            digest = sha256_of(f)
            if digest in existing:
                skipped += 1
                continue
            dest = storage / f"{digest[:12]}_{f.name}"
            shutil.copy2(f, dest)
            db.add(
                Attachment(
                    enterprise_id=ent.id,
                    filename=f.name,
                    stored_path=str(dest.relative_to(Path(args.storage))).replace("\\", "/"),
                    content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    if f.suffix.lower() in (".xlsx", ".xls")
                    else "application/octet-stream",
                    size_bytes=f.stat().st_size,
                    sha256=digest,
                )
            )
            existing.add(digest)
            added += 1
        db.commit()

        total = len(db.scalars(select(Attachment)).all())
        print(f"新增附件 {added}，跳过重复 {skipped}，库内合计 {total}")
        print("存储目录:", storage)


if __name__ == "__main__":
    main()
