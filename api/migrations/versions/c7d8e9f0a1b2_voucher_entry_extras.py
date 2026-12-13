"""voucher entry extras: 数量/单价/外币/汇率/现金流量项目

Revision ID: c7d8e9f0a1b2
Revises: b1f2c3d4e5f6
Create Date: 2026-12-13
"""

from alembic import op
import sqlalchemy as sa

revision = "c7d8e9f0a1b2"
down_revision = "b1f2c3d4e5f6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("voucher_entries", sa.Column("qty", sa.Numeric(18, 4), nullable=True))
    op.add_column("voucher_entries", sa.Column("price", sa.Numeric(18, 4), nullable=True))
    op.add_column("voucher_entries", sa.Column("currency", sa.String(length=8), nullable=True))
    op.add_column("voucher_entries", sa.Column("amount_fx", sa.Numeric(18, 2), nullable=True))
    op.add_column("voucher_entries", sa.Column("rate", sa.Numeric(18, 6), nullable=True))
    op.add_column("voucher_entries", sa.Column("cashflow_item", sa.String(length=128), nullable=True))


def downgrade() -> None:
    op.drop_column("voucher_entries", "cashflow_item")
    op.drop_column("voucher_entries", "rate")
    op.drop_column("voucher_entries", "amount_fx")
    op.drop_column("voucher_entries", "currency")
    op.drop_column("voucher_entries", "price")
    op.drop_column("voucher_entries", "qty")
