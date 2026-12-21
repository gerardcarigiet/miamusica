"""Initial baseline schema and performance indexes.

Revision ID: 0001_initial_baseline
Revises:
Create Date: 2026-12-21
"""
from typing import Sequence, Union

from alembic import op
from sqlalchemy import text
from sqlmodel import SQLModel

# Ensure all models are registered on SQLModel.metadata
from app import models as _models  # noqa: F401

revision: str = "0001_initial_baseline"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

PERFORMANCE_INDEXES = [
    "CREATE INDEX IF NOT EXISTS idx_track_created_at ON track (created_at)",
    "CREATE INDEX IF NOT EXISTS idx_track_artist ON track (artist)",
    "CREATE INDEX IF NOT EXISTS idx_track_album ON track (album)",
    "CREATE INDEX IF NOT EXISTS idx_track_genre ON track (genre)",
    "CREATE INDEX IF NOT EXISTS idx_track_release_year ON track (release_year)",
    "CREATE INDEX IF NOT EXISTS idx_track_play_count ON track (play_count)",
    "CREATE INDEX IF NOT EXISTS idx_playevent_played_at ON playevent (played_at)",
    "CREATE INDEX IF NOT EXISTS idx_playevent_track_id ON playevent (track_id)",
    "CREATE INDEX IF NOT EXISTS idx_playevent_user_played_at ON playevent (user_id, played_at)",
    "CREATE INDEX IF NOT EXISTS idx_tracklike_user_track ON tracklike (user_id, track_id)",
    "CREATE INDEX IF NOT EXISTS idx_favorite_user_track ON favorite (user_id, track_id)",
    "CREATE INDEX IF NOT EXISTS idx_trackdislike_user_track ON trackdislike (user_id, track_id)",
    "CREATE INDEX IF NOT EXISTS idx_recfeedback_user_key ON recommendationfeedback (user_id, norm_key)",
    "CREATE INDEX IF NOT EXISTS idx_recfeedback_user_track ON recommendationfeedback (user_id, track_id)",
    "CREATE INDEX IF NOT EXISTS idx_track_family_id ON track (family_id)",
    'CREATE INDEX IF NOT EXISTS idx_user_family_id ON "user" (family_id)',
    'CREATE INDEX IF NOT EXISTS idx_user_email ON "user" (email)',
    "CREATE INDEX IF NOT EXISTS idx_playlist_family_id ON playlist (family_id)",
    "CREATE INDEX IF NOT EXISTS idx_familyinvite_family_id ON familyinvite (family_id)",
    "CREATE INDEX IF NOT EXISTS idx_customradio_family_id ON customradiostation (family_id)",
]


def upgrade() -> None:
    bind = op.get_bind()
    SQLModel.metadata.create_all(bind=bind)
    for idx_sql in PERFORMANCE_INDEXES:
        op.execute(text(idx_sql))


def downgrade() -> None:
    bind = op.get_bind()
    SQLModel.metadata.drop_all(bind=bind)
