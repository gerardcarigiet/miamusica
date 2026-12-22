"""Add StripeWebhookEvent idempotency table and composite performance indexes.

Revision ID: 0002_add_stripe_webhook_event
Revises: 0001_initial_baseline
Create Date: 2026-12-22
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect, text

revision: str = "0002_add_stripe_webhook_event"
down_revision: Union[str, None] = "0001_initial_baseline"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

COMPOSITE_INDEXES = [
    "CREATE INDEX IF NOT EXISTS idx_track_family_cover ON track (family_id, cover_path)",
    "CREATE INDEX IF NOT EXISTS idx_track_family_created ON track (family_id, created_at)",
    "CREATE INDEX IF NOT EXISTS idx_track_family_artist ON track (family_id, artist)",
    "CREATE INDEX IF NOT EXISTS idx_track_family_album ON track (family_id, album)",
    "CREATE INDEX IF NOT EXISTS idx_playlist_family_user ON playlist (family_id, user_id)",
    "CREATE INDEX IF NOT EXISTS idx_playlistitem_playlist_pos ON playlistitem (playlist_id, position)",
    "CREATE INDEX IF NOT EXISTS idx_playlistitem_track ON playlistitem (track_id)",
]


def upgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    if not inspector.has_table("stripewebhookevent"):
        op.create_table(
            "stripewebhookevent",
            sa.Column("event_id", sa.String(), nullable=False),
            sa.Column("event_type", sa.String(), nullable=False, server_default=""),
            sa.Column("processed_at", sa.DateTime(), nullable=False),
            sa.PrimaryKeyConstraint("event_id"),
        )
        op.create_index(
            "ix_stripewebhookevent_processed_at",
            "stripewebhookevent",
            ["processed_at"],
            unique=False,
        )

    for idx_sql in COMPOSITE_INDEXES:
        try:
            bind.execute(text(idx_sql))
        except Exception:
            pass


def downgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    if inspector.has_table("stripewebhookevent"):
        op.drop_table("stripewebhookevent")
