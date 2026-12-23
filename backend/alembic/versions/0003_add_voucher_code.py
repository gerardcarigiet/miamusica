"""Add VoucherCode table for CD-Retter gift cards and partner vouchers.

Revision ID: 0003_add_voucher_code
Revises: 0002_add_stripe_webhook_event
Create Date: 2026-12-23
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision: str = "0003_add_voucher_code"
down_revision: Union[str, None] = "0002_add_stripe_webhook_event"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    if not inspector.has_table("vouchercode"):
        op.create_table(
            "vouchercode",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("code", sa.String(), nullable=False),
            sa.Column("product", sa.String(), nullable=False, server_default="family_cloud"),
            sa.Column("months", sa.Integer(), nullable=False, server_default="12"),
            sa.Column("partner_slug", sa.String(), nullable=True),
            sa.Column("label", sa.String(), nullable=False, server_default="CD-Retter · 1 Jahr Family Cloud"),
            sa.Column("created_by_user_id", sa.Integer(), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("expires_at", sa.DateTime(), nullable=True),
            sa.Column("redeemed_by_user_id", sa.Integer(), nullable=True),
            sa.Column("redeemed_by_family_id", sa.Integer(), nullable=True),
            sa.Column("redeemed_at", sa.DateTime(), nullable=True),
            sa.Column("valid_until", sa.DateTime(), nullable=True),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_vouchercode_code", "vouchercode", ["code"], unique=True)
        op.create_index("ix_vouchercode_partner_slug", "vouchercode", ["partner_slug"], unique=False)
        op.create_index("ix_vouchercode_redeemed_by_family_id", "vouchercode", ["redeemed_by_family_id"], unique=False)


def downgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    if inspector.has_table("vouchercode"):
        op.drop_table("vouchercode")
