"""voucher review fields

Revision ID: d8e9f0a1b2c3
Revises: c7d8e9f0a1b2
"""
from alembic import op
import sqlalchemy as sa


revision = "d8e9f0a1b2c3"
down_revision = "c7d8e9f0a1b2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("vouchers", sa.Column("reviewed_by", sa.String(length=64), nullable=False, server_default=""))
    op.add_column("vouchers", sa.Column("reviewed_at", sa.String(length=32), nullable=False, server_default=""))


def downgrade() -> None:
    op.drop_column("vouchers", "reviewed_by")
    op.drop_column("vouchers", "reviewed_at")
