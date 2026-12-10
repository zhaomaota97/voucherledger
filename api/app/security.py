"""密码哈希、JWT 签发与依赖注入。"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
import bcrypt
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import get_settings
from .db import get_db
from .models import User

settings = get_settings()
bearer = HTTPBearer(auto_error=False)


def hash_password(raw: str) -> str:
    # bcrypt 只接受前 72 字节
    return bcrypt.hashpw(raw.encode("utf-8")[:72], bcrypt.gensalt()).decode("utf-8")


def verify_password(raw: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(raw.encode("utf-8")[:72], hashed.encode("utf-8"))
    except (ValueError, TypeError):
        return False


def create_access_token(user_id: int, role: str) -> str:
    expire = datetime.now(timezone.utc) + timedelta(minutes=settings.jwt_expire_minutes)
    payload = {"sub": str(user_id), "role": role, "exp": expire}
    return jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def current_user(
    cred: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
) -> User:
    if cred is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "未登录")
    try:
        payload = jwt.decode(cred.credentials, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
        user_id = int(payload["sub"])
    except (JWTError, KeyError, ValueError):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "登录已失效")
    user = db.get(User, user_id)
    if user is None or user.status != "active":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "账号不可用")
    return user


def require_admin(user: User = Depends(current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "需要管理员权限")
    return user


def user_enterprise_ids(db: Session, user: User) -> list[int]:
    """用户可见的账套 id：自己拥有的 + 授权的；admin 可见全部。"""
    from .models import Enterprise, UserEnterprise

    if user.role == "admin":
        return [row for row in db.scalars(select(Enterprise.id)).all()]
    owned = db.scalars(select(Enterprise.id).where(Enterprise.owner_user_id == user.id)).all()
    granted = db.scalars(select(UserEnterprise.enterprise_id).where(UserEnterprise.user_id == user.id)).all()
    return sorted(set(owned) | set(granted))


def resolve_enterprise(db: Session, user: User, eid: str):
    """按 eid 取账套并校验访问权限。"""
    from .models import Enterprise

    ent = db.scalar(select(Enterprise).where(Enterprise.eid == eid))
    if ent is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "账套不存在")
    if user.role != "admin" and ent.id not in user_enterprise_ids(db, user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "无权访问该账套")
    return ent
