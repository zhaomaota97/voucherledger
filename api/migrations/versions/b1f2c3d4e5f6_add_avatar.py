"""add avatar to users

Revision ID: b1f2c3d4e5f6
Revises: d0325e0923fa
Create Date: 2026-12-11
"""
from alembic import op
import sqlalchemy as sa

revision = "b1f2c3d4e5f6"
down_revision = "d0325e0923fa"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("avatar", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "avatar")
