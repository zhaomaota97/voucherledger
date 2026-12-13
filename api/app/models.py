"""数据模型：多租户（用户 → 账套 → 业务数据）。

设计原则：
1. 金额统一 Numeric(18, 2)，单位「元」，与前端一致（账无忧导出的是「分」，导入时除以 100）。
2. 凭证软删除（deleted_at），对应「凭证回收站」。
3. 模板、现金流量项目等规则数据按账套隔离，允许多套账各配一套。
"""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


# SQLite 只有 INTEGER PRIMARY KEY 会自增，PG 用 BIGSERIAL；用 variant 兼容两边。
PK = BigInteger().with_variant(Integer, "sqlite")


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


# --------------------------------------------------------------------------- 账号


class User(Base, TimestampMixin):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    account: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    display_name: Mapped[str] = mapped_column(String(64), default="")
    # 头像：存 data URL（base64），限制大小
    avatar: Mapped[str] = mapped_column(Text, default="")
    # admin = 管理员；user = 普通用户
    role: Mapped[str] = mapped_column(String(16), default="user", index=True)
    # active / disabled
    status: Mapped[str] = mapped_column(String(16), default="active")
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    grants: Mapped[list[UserEnterprise]] = relationship(back_populates="user", cascade="all, delete-orphan")


class Enterprise(Base, TimestampMixin):
    """账套（一家客户公司）。"""

    __tablename__ = "enterprises"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # 前端沿用的 eid，如 kd-9400001143556
    eid: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(255))
    credit_code: Mapped[str] = mapped_column(String(64), default="")
    taxpayer_type: Mapped[str] = mapped_column(String(16), default="small")
    period: Mapped[str] = mapped_column(String(32), default="")
    source: Mapped[str] = mapped_column(String(32), default="local")
    owner_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    grants: Mapped[list[UserEnterprise]] = relationship(back_populates="enterprise", cascade="all, delete-orphan")


class UserEnterprise(Base):
    """用户 ↔ 账套 授权。role_in_ent: owner / editor / viewer。"""

    __tablename__ = "user_enterprises"
    __table_args__ = (UniqueConstraint("user_id", "enterprise_id", name="uq_user_enterprise"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    enterprise_id: Mapped[int] = mapped_column(ForeignKey("enterprises.id", ondelete="CASCADE"), index=True)
    role_in_ent: Mapped[str] = mapped_column(String(16), default="owner")

    user: Mapped[User] = relationship(back_populates="grants")
    enterprise: Mapped[Enterprise] = relationship(back_populates="grants")


# --------------------------------------------------------------------------- 科目与期初


class Account(Base, TimestampMixin):
    __tablename__ = "accounts"
    __table_args__ = (UniqueConstraint("enterprise_id", "code", name="uq_account_code"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    enterprise_id: Mapped[int] = mapped_column(ForeignKey("enterprises.id", ondelete="CASCADE"), index=True)
    code: Mapped[str] = mapped_column(String(32), index=True)
    name: Mapped[str] = mapped_column(String(128))
    category: Mapped[str] = mapped_column(String(16), default="asset")
    direction: Mapped[str] = mapped_column(String(8), default="debit")
    is_cash: Mapped[bool] = mapped_column(Boolean, default=False)
    status: Mapped[str] = mapped_column(String(16), default="enabled")
    parent_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    level: Mapped[int] = mapped_column(Integer, default=1)


class Opening(Base, TimestampMixin):
    """期初余额：按期间 × 科目。"""

    __tablename__ = "openings"
    __table_args__ = (
        UniqueConstraint("enterprise_id", "period", "account_code", name="uq_opening_period_account"),
    )

    id: Mapped[int] = mapped_column(PK, primary_key=True)
    enterprise_id: Mapped[int] = mapped_column(ForeignKey("enterprises.id", ondelete="CASCADE"), index=True)
    period: Mapped[str] = mapped_column(String(16), index=True)
    account_code: Mapped[str] = mapped_column(String(32))
    account_name: Mapped[str] = mapped_column(String(128), default="")
    debit: Mapped[float] = mapped_column(Numeric(18, 2), default=0)
    credit: Mapped[float] = mapped_column(Numeric(18, 2), default=0)


# --------------------------------------------------------------------------- 凭证


class Voucher(Base, TimestampMixin):
    __tablename__ = "vouchers"
    __table_args__ = (
        UniqueConstraint("enterprise_id", "number", name="uq_voucher_number"),
        Index("ix_voucher_ent_date", "enterprise_id", "date"),
    )

    id: Mapped[int] = mapped_column(PK, primary_key=True)
    enterprise_id: Mapped[int] = mapped_column(ForeignKey("enterprises.id", ondelete="CASCADE"), index=True)
    number: Mapped[str] = mapped_column(String(32), index=True)
    date: Mapped[str] = mapped_column(String(10), index=True)
    period: Mapped[str] = mapped_column(String(8), index=True)
    summary: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(16), default="posted")
    source: Mapped[str] = mapped_column(String(16), default="manual")
    template_name: Mapped[str] = mapped_column(String(64), default="")
    attach_count: Mapped[int] = mapped_column(Integer, default=0)
    # 金蝶「现金流量项目指定」原始行（JSON 数组）：code/dc/amount/item/schedule
    cashflow_json: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    # 审核：记录审核人显示名与审核时间（字符串即可，随整份 state 一起存取）
    reviewed_by: Mapped[str] = mapped_column(String(64), default="")
    reviewed_at: Mapped[str] = mapped_column(String(32), default="")
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, index=True)

    entries: Mapped[list[VoucherEntry]] = relationship(
        back_populates="voucher", cascade="all, delete-orphan", order_by="VoucherEntry.seq"
    )


class VoucherEntry(Base):
    __tablename__ = "voucher_entries"

    id: Mapped[int] = mapped_column(PK, primary_key=True)
    voucher_id: Mapped[int] = mapped_column(ForeignKey("vouchers.id", ondelete="CASCADE"), index=True)
    seq: Mapped[int] = mapped_column(Integer, default=1)
    summary: Mapped[str] = mapped_column(Text, default="")
    account_code: Mapped[str] = mapped_column(String(32))
    account_name: Mapped[str] = mapped_column(String(128), default="")
    debit: Mapped[float] = mapped_column(Numeric(18, 2), default=0)
    credit: Mapped[float] = mapped_column(Numeric(18, 2), default=0)
    # 数量金额式 / 外币 / 现金流量项目（录凭证行级扩展，原来缺失导致刷新后丢失）
    qty: Mapped[float | None] = mapped_column(Numeric(18, 4), nullable=True)
    price: Mapped[float | None] = mapped_column(Numeric(18, 4), nullable=True)
    currency: Mapped[str | None] = mapped_column(String(8), nullable=True)
    amount_fx: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True)
    rate: Mapped[float | None] = mapped_column(Numeric(18, 6), nullable=True)
    cashflow_item: Mapped[str | None] = mapped_column(String(128), nullable=True)

    voucher: Mapped[Voucher] = relationship(back_populates="entries")


# --------------------------------------------------------------------------- 发票与附件


class Invoice(Base, TimestampMixin):
    __tablename__ = "invoices"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    enterprise_id: Mapped[int] = mapped_column(ForeignKey("enterprises.id", ondelete="CASCADE"), index=True)
    number: Mapped[str] = mapped_column(String(64), default="")
    code: Mapped[str] = mapped_column(String(64), default="")
    direction: Mapped[str] = mapped_column(String(16), default="input")
    issue_date: Mapped[str] = mapped_column(String(10), default="")
    counterparty: Mapped[str] = mapped_column(String(255), default="")
    amount: Mapped[float] = mapped_column(Numeric(18, 2), default=0)
    tax: Mapped[float] = mapped_column(Numeric(18, 2), default=0)
    total: Mapped[float] = mapped_column(Numeric(18, 2), default=0)
    tax_rate: Mapped[float] = mapped_column(Numeric(8, 4), default=0)
    status: Mapped[str] = mapped_column(String(16), default="pending")
    template_name: Mapped[str] = mapped_column(String(64), default="")
    voucher_id: Mapped[int | None] = mapped_column(ForeignKey("vouchers.id", ondelete="SET NULL"), nullable=True)
    ticket_type: Mapped[str] = mapped_column(String(16), default="")
    lines: Mapped[list | None] = mapped_column(JSON, nullable=True)


class Attachment(Base, TimestampMixin):
    __tablename__ = "attachments"

    id: Mapped[int] = mapped_column(PK, primary_key=True)
    enterprise_id: Mapped[int] = mapped_column(ForeignKey("enterprises.id", ondelete="CASCADE"), index=True)
    voucher_id: Mapped[int | None] = mapped_column(ForeignKey("vouchers.id", ondelete="SET NULL"), nullable=True)
    filename: Mapped[str] = mapped_column(String(255))
    stored_path: Mapped[str] = mapped_column(String(512))
    content_type: Mapped[str] = mapped_column(String(128), default="")
    size_bytes: Mapped[int] = mapped_column(BigInteger, default=0)
    sha256: Mapped[str] = mapped_column(String(64), default="", index=True)
    uploaded_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)


# --------------------------------------------------------------------------- 规则 / 模板（账无忧补齐项）


class VoucherTemplate(Base, TimestampMixin):
    """凭证模板（分录模板），对应账无忧「设置 → 凭证模版」的 18 个。"""

    __tablename__ = "voucher_templates"
    __table_args__ = (UniqueConstraint("enterprise_id", "name", name="uq_vtemplate_name"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    enterprise_id: Mapped[int] = mapped_column(ForeignKey("enterprises.id", ondelete="CASCADE"), index=True)
    category: Mapped[str] = mapped_column(String(32), default="")
    name: Mapped[str] = mapped_column(String(128))
    summary_template: Mapped[str] = mapped_column(Text, default="")
    # [{seq, summary, account_code, account_name, debit_expr, credit_expr}]
    entries: Mapped[list] = mapped_column(JSON, default=list)
    version: Mapped[str] = mapped_column(String(16), default="1")
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)


class TicketType(Base, TimestampMixin):
    """票据类型：销售发票 / 采购普票 / 采购专票 / 费用票 / 银行票据。"""

    __tablename__ = "ticket_types"
    __table_args__ = (UniqueConstraint("enterprise_id", "code", name="uq_ticket_type_code"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    enterprise_id: Mapped[int] = mapped_column(ForeignKey("enterprises.id", ondelete="CASCADE"), index=True)
    code: Mapped[str] = mapped_column(String(16))
    category: Mapped[str] = mapped_column(String(32), default="")
    name: Mapped[str] = mapped_column(String(64))


class TicketVoucherTemplate(Base, TimestampMixin):
    """票据 → 凭证的分录规则（票据类型 × 结算方式 × 业务类型）。"""

    __tablename__ = "ticket_voucher_templates"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    enterprise_id: Mapped[int] = mapped_column(ForeignKey("enterprises.id", ondelete="CASCADE"), index=True)
    ticket_type: Mapped[str] = mapped_column(String(16), index=True)
    seq: Mapped[int] = mapped_column(Integer, default=1)
    settle_type: Mapped[str] = mapped_column(String(32), default="")
    biz_type: Mapped[str] = mapped_column(String(32), default="")
    summary_template: Mapped[str] = mapped_column(Text, default="")
    entries: Mapped[list] = mapped_column(JSON, default=list)


class CashflowItem(Base, TimestampMixin):
    """科目 → 现金流量主表/附表项目映射。"""

    __tablename__ = "cashflow_items"
    __table_args__ = (UniqueConstraint("enterprise_id", "account_code", name="uq_cashflow_account"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    enterprise_id: Mapped[int] = mapped_column(ForeignKey("enterprises.id", ondelete="CASCADE"), index=True)
    account_code: Mapped[str] = mapped_column(String(32))
    account_name: Mapped[str] = mapped_column(String(128), default="")
    main_item: Mapped[str] = mapped_column(String(128), default="")
    schedule_item: Mapped[str] = mapped_column(String(128), default="")
    inflow_flag: Mapped[str] = mapped_column(String(32), default="")
    outflow_flag: Mapped[str] = mapped_column(String(32), default="")


class CashflowOpening(Base, TimestampMixin):
    __tablename__ = "cashflow_openings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    enterprise_id: Mapped[int] = mapped_column(ForeignKey("enterprises.id", ondelete="CASCADE"), index=True)
    item: Mapped[str] = mapped_column(String(128))
    row_no: Mapped[str] = mapped_column(String(16), default="")
    amount: Mapped[float] = mapped_column(Numeric(18, 2), default=0)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(PK, primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    enterprise_id: Mapped[int | None] = mapped_column(
        ForeignKey("enterprises.id", ondelete="SET NULL"), nullable=True
    )
    action: Mapped[str] = mapped_column(String(64), index=True)
    target: Mapped[str] = mapped_column(String(128), default="")
    detail: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)


class AppSetting(Base, TimestampMixin):
    """系统设置（管理空间）。"""

    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[dict] = mapped_column(JSON, default=dict)
    note: Mapped[str] = mapped_column(String(255), default="")
