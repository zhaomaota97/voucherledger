from fastapi import APIRouter, Depends, HTTPException, status, Body
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import AppSetting, AuditLog, User, UserEnterprise
from ..security import create_access_token, current_user, hash_password, verify_password

router = APIRouter()


class RegisterIn(BaseModel):
    account: str = Field(min_length=3, max_length=64)
    password: str = Field(min_length=6, max_length=128)
    display_name: str = ""


class LoginIn(BaseModel):
    account: str
    password: str


class UserOut(BaseModel):
    id: int
    account: str
    display_name: str
    role: str
    status: str


class TokenOut(BaseModel):
    token: str
    user: UserOut


@router.post("/register", response_model=TokenOut)
def register(data: RegisterIn, db: Session = Depends(get_db)) -> TokenOut:
    exists = db.scalar(select(User).where(User.account == data.account))
    if exists:
        raise HTTPException(status.HTTP_409_CONFLICT, "账号已存在")
    user = User(
        account=data.account,
        password_hash=hash_password(data.password),
        display_name=data.display_name or data.account,
        role="user",
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    db.add(AuditLog(user_id=user.id, action="register", target=user.account))
    db.commit()
    # 新账号不授予任何账套：零数据
    return TokenOut(
        token=create_access_token(user.id, user.role),
        user=UserOut(id=user.id, account=user.account, display_name=user.display_name, role=user.role, status=user.status),
    )


@router.post("/login", response_model=TokenOut)
def login(data: LoginIn, db: Session = Depends(get_db)) -> TokenOut:
    user = db.scalar(select(User).where(User.account == data.account))
    if not user or not verify_password(data.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "账号或密码错误")
    if user.status != "active":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "账号已被禁用")
    db.add(AuditLog(user_id=user.id, action="login", target=user.account))
    db.commit()
    return TokenOut(
        token=create_access_token(user.id, user.role),
        user=UserOut(id=user.id, account=user.account, display_name=user.display_name, role=user.role, status=user.status),
    )


@router.get("/me")
def me(user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    grants = db.scalars(select(UserEnterprise.enterprise_id).where(UserEnterprise.user_id == user.id)).all()
    tour = db.get(AppSetting, f"tour_done:{user.id}")
    return {
        "id": user.id,
        "account": user.account,
        "display_name": user.display_name,
        "avatar": user.avatar or "",
        "role": user.role,
        "status": user.status,
        "enterprise_ids": list(grants),
        "tour_done": bool(tour and (tour.value or {}).get("done")),
        "tour_version": int((tour.value or {}).get("version") or 0) if tour else 0,
    }


@router.post("/tour-done")
def tour_done(
    payload: dict | None = Body(default=None),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    key = f"tour_done:{user.id}"
    version = int((payload or {}).get("version") or 0)
    row = db.get(AppSetting, key)
    if row is None:
        db.add(
            AppSetting(
                key=key,
                value={"done": True, "version": version},
                note=f"新手引导已完成 user={user.account}",
            )
        )
    else:
        row.value = {"done": True, "version": max(int((row.value or {}).get("version") or 0), version)}
    db.commit()
    return {"ok": True}


@router.post("/logout")
def logout(_: User = Depends(current_user)) -> dict:
    # JWT 无状态，前端丢弃 token 即可
    return {"ok": True}


class ProfileIn(BaseModel):
    display_name: str = Field(default="", max_length=64)
    avatar: str | None = Field(default=None, max_length=400000)


class PasswordIn(BaseModel):
    old_password: str
    new_password: str = Field(min_length=6, max_length=128)


@router.put("/profile")
def update_profile(data: ProfileIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    if data.display_name.strip():
        user.display_name = data.display_name.strip()
    if data.avatar is not None:
        # 只接受 data URL 或空字符串，避免存入任意 URL
        if data.avatar and not data.avatar.startswith('data:image/'):
            raise HTTPException(400, '头像格式不正确')
        user.avatar = data.avatar
    db.add(AuditLog(user_id=user.id, action="user.profile", target=user.account))
    db.commit()
    return {
        "ok": True,
        "user": {
            "id": user.id,
            "account": user.account,
            "display_name": user.display_name,
            "avatar": user.avatar or "",
            "role": user.role,
            "status": user.status,
        },
    }


@router.post("/change-password")
def change_password(data: PasswordIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    if not verify_password(data.old_password, user.password_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "原密码不正确")
    if data.old_password == data.new_password:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "新密码不能与原密码相同")
    user.password_hash = hash_password(data.new_password)
    db.add(AuditLog(user_id=user.id, action="user.password", target=user.account))
    db.commit()
    return {"ok": True}
