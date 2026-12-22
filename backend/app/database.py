import os
from pathlib import Path
from sqlmodel import SQLModel, create_engine, Session, text

# Define storage directories
BASE_STORAGE = Path(os.getenv("STORAGE_DIR", "/storage"))
if not BASE_STORAGE.exists() and not os.getenv("DOCKER_ENV"):
    # Fallback to local storage dir if not running in docker and /storage is unavailable
    BASE_STORAGE = Path(__file__).resolve().parent.parent / "storage"

AUDIO_DIR = BASE_STORAGE / "audio"
COVERS_DIR = BASE_STORAGE / "covers"
BACKUPS_DIR = BASE_STORAGE / "backups"
FEEDBACK_DIR = BASE_STORAGE / "feedback"

# Ensure directories exist
AUDIO_DIR.mkdir(parents=True, exist_ok=True)
COVERS_DIR.mkdir(parents=True, exist_ok=True)
BACKUPS_DIR.mkdir(parents=True, exist_ok=True)
FEEDBACK_DIR.mkdir(parents=True, exist_ok=True)

DB_PATH = BASE_STORAGE / "music.db"
sqlite_url = f"sqlite:///{DB_PATH}"

_raw_db_url = (os.getenv("DATABASE_URL") or "").strip()
if _raw_db_url.startswith("postgres://"):
    _raw_db_url = "postgresql+psycopg2://" + _raw_db_url[len("postgres://"):]
elif _raw_db_url.startswith("postgresql://"):
    _raw_db_url = "postgresql+psycopg2://" + _raw_db_url[len("postgresql://"):]
DATABASE_URL = _raw_db_url or sqlite_url
IS_POSTGRES = DATABASE_URL.startswith("postgresql://") or DATABASE_URL.startswith("postgresql+")

from sqlalchemy import event

if IS_POSTGRES:
    engine = create_engine(
        DATABASE_URL,
        echo=False,
        pool_pre_ping=True,
        pool_size=10,
        max_overflow=20,
    )
else:
    connect_args = {"check_same_thread": False, "timeout": 15}
    engine = create_engine(DATABASE_URL, echo=False, connect_args=connect_args, pool_pre_ping=True)

    @event.listens_for(engine, "connect")
    def set_sqlite_pragma(dbapi_connection, connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA synchronous=NORMAL")
        cursor.execute("PRAGMA busy_timeout=15000")
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA cache_size=-32000")
        cursor.execute("PRAGMA temp_store=MEMORY")
        cursor.execute("PRAGMA mmap_size=268435456")
        cursor.close()

def _add_column_if_missing(conn, table_name: str, col_name: str, col_type: str) -> None:
    quoted_table = f'"{table_name}"'
    if_not_exists = "IF NOT EXISTS " if IS_POSTGRES else ""
    try:
        conn.execute(text(f"ALTER TABLE {quoted_table} ADD COLUMN {if_not_exists}{col_name} {col_type}"))
        conn.commit()
    except Exception:
        conn.rollback()

def init_db():
    SQLModel.metadata.create_all(engine)
    bool_false = "FALSE" if IS_POSTGRES else "0"
    bool_true = "TRUE" if IS_POSTGRES else "1"
    with engine.connect() as conn:
        for col_name, col_type in [
            ("lyrics", "TEXT"),
            ("uploader_id", "INTEGER"),
            ("cover_path", "TEXT"),
            ("audio_fingerprint", "TEXT"),
            ("genre", "TEXT"),
            ("youtube_url", "TEXT"),
            ("play_count", "INTEGER DEFAULT 0"),
            ("bpm", "REAL"),
            ("musical_key", "TEXT"),
            ("camelot_key", "TEXT"),
            ("energy", "REAL"),
            ("danceability", "REAL"),
            ("valence", "REAL"),
            ("mood_label", "TEXT"),
            ("loudness_lufs", "REAL"),
            ("replay_gain_db", "REAL"),
            ("waveform_json", "TEXT"),
            ("release_year", "INTEGER"),
            ("exclude_from_shuffle", f"BOOLEAN DEFAULT {bool_false}"),
            ("tags", "TEXT"),
            ("track_number", "INTEGER"),
            ("disc_number", "INTEGER"),
            ("album_artist", "TEXT"),
            ("intro_start_sec", "REAL"),
            ("outro_start_sec", "REAL"),
            ("family_id", "INTEGER DEFAULT 1"),
            ("file_size_bytes", "BIGINT DEFAULT 0"),
        ]:
            _add_column_if_missing(conn, "track", col_name, col_type)

        _add_column_if_missing(conn, "artiststory", "track_title", "TEXT")
        _add_column_if_missing(conn, "playlist", "is_shared", f"BOOLEAN DEFAULT {bool_false}")
        _add_column_if_missing(conn, "partyqueueitem", "votes", "INTEGER DEFAULT 1")

        # Multi-tenancy columns for all tenant-scoped tables
        for tbl_name in [
            "playlist",
            "importjob",
            "partyqueueitem",
            "familyinvite",
            "trackmemory",
            "familytip",
            "guestpartypass",
            "sharelink",
            "customradiostation",
        ]:
            _add_column_if_missing(conn, tbl_name, "family_id", "INTEGER DEFAULT 1")
        _add_column_if_missing(conn, "radiostation", "family_id", "INTEGER")
        _add_column_if_missing(conn, "family", "stripe_customer_id", "TEXT")

        for user_col_name, user_col_type in [
            ("family_id", "INTEGER DEFAULT 1"),
            ("email", "TEXT"),
            ("skin_plays", "INTEGER DEFAULT 0"),
            ("unlocked_skins_json", "TEXT DEFAULT '[]'"),
            ("all_worlds_pass", f"BOOLEAN DEFAULT {bool_false}"),
            ("early_adopter", f"BOOLEAN DEFAULT {bool_true}"),
            ("pro_studio", f"BOOLEAN DEFAULT {bool_false}"),
            ("family_cloud", f"BOOLEAN DEFAULT {bool_false}"),
            ("stripe_customer_id", "TEXT"),
            ("data_saver", f"BOOLEAN DEFAULT {bool_false}"),
            ("audio_prefs_json", "TEXT DEFAULT '{}'"),
            ("token_version", "INTEGER DEFAULT 0"),
            ("created_at", "TIMESTAMP"),
        ]:
            _add_column_if_missing(conn, "user", user_col_name, user_col_type)

        for pe_col_name, pe_col_type in [
            ("played_seconds", "REAL"),
            ("track_duration", "REAL"),
            ("completed", f"BOOLEAN DEFAULT {bool_false}"),
            ("skipped", f"BOOLEAN DEFAULT {bool_false}"),
            ("source", "TEXT DEFAULT 'manual'"),
        ]:
            _add_column_if_missing(conn, "playevent", pe_col_name, pe_col_type)

        for cr_col_name, cr_col_type in [
            ("blocked_track_ids_json", "TEXT DEFAULT '[]'"),
            ("blocked_artists_json", "TEXT DEFAULT '[]'"),
            ("theme_keywords", "TEXT DEFAULT ''"),
            ("theme_strict", f"BOOLEAN DEFAULT {bool_false}"),
        ]:
            _add_column_if_missing(conn, "customradiostation", cr_col_name, cr_col_type)

        # Performance indexes for fast library sorting, filtering & analytics
        for idx_sql in [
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
            "CREATE INDEX IF NOT EXISTS idx_track_family_cover ON track (family_id, cover_path)",
            "CREATE INDEX IF NOT EXISTS idx_track_family_created ON track (family_id, created_at)",
            "CREATE INDEX IF NOT EXISTS idx_track_family_artist ON track (family_id, artist)",
            "CREATE INDEX IF NOT EXISTS idx_track_family_album ON track (family_id, album)",
            "CREATE INDEX IF NOT EXISTS idx_user_family_id ON \"user\" (family_id)",
            "CREATE INDEX IF NOT EXISTS idx_user_email ON \"user\" (email)",
            "CREATE INDEX IF NOT EXISTS idx_playlist_family_id ON playlist (family_id)",
            "CREATE INDEX IF NOT EXISTS idx_playlist_family_user ON playlist (family_id, user_id)",
            "CREATE INDEX IF NOT EXISTS idx_playlistitem_playlist_pos ON playlistitem (playlist_id, position)",
            "CREATE INDEX IF NOT EXISTS idx_playlistitem_track ON playlistitem (track_id)",
            "CREATE INDEX IF NOT EXISTS idx_familyinvite_family_id ON familyinvite (family_id)",
            "CREATE INDEX IF NOT EXISTS idx_customradio_family_id ON customradiostation (family_id)",
        ]:
            try:
                conn.execute(text(idx_sql))
                conn.commit()
            except Exception:
                conn.rollback()

        # Ensure default Family tenant (id=1) exists for backwards-compatible single-family setups
        try:
            if IS_POSTGRES:
                conn.execute(text("ALTER TABLE family ALTER COLUMN storage_quota_bytes TYPE BIGINT"))
                conn.execute(text("ALTER TABLE track ALTER COLUMN file_size_bytes TYPE BIGINT"))
                conn.commit()
        except Exception:
            conn.rollback()

        try:
            default_exists = conn.execute(text("SELECT 1 FROM family WHERE id = 1")).first()
            if not default_exists:
                conn.execute(
                    text(
                        """
                        INSERT INTO family (id, name, slug, plan, storage_quota_bytes, max_members, created_at)
                        VALUES (1, 'Meine Familie', 'default', 'free', 5368709120, 8, CURRENT_TIMESTAMP)
                        """
                    )
                )
                conn.commit()
            if IS_POSTGRES:
                conn.execute(
                    text("SELECT setval(pg_get_serial_sequence('family', 'id'), GREATEST(1, (SELECT MAX(id) FROM family)))")
                )
                conn.commit()
        except Exception:
            conn.rollback()

        # Backfill NULL family_id values to default tenant (id=1)
        for tbl_name in [
            '"user"',
            "track",
            "playlist",
            "importjob",
            "partyqueueitem",
            "familyinvite",
            "trackmemory",
            "familytip",
            "guestpartypass",
            "sharelink",
            "customradiostation",
        ]:
            try:
                conn.execute(text(f"UPDATE {tbl_name} SET family_id = 1 WHERE family_id IS NULL"))
                conn.commit()
            except Exception:
                conn.rollback()

        # Backfill NULL created_at on legacy users so reverse-trial does not reset endlessly
        try:
            conn.execute(text('UPDATE "user" SET created_at = CURRENT_TIMESTAMP WHERE created_at IS NULL'))
            conn.commit()
        except Exception:
            conn.rollback()

        # Invariant backfill: every existing Favorite must also be liked in the background
        try:
            conn.execute(
                text(
                    """
                    INSERT INTO tracklike (user_id, track_id, created_at)
                    SELECT f.user_id, f.track_id, f.created_at
                    FROM favorite f
                    WHERE NOT EXISTS (
                        SELECT 1 FROM tracklike l
                        WHERE l.user_id = f.user_id AND l.track_id = f.track_id
                    )
                    """
                )
            )
            conn.commit()
        except Exception:
            conn.rollback()

    _sync_alembic_revision()


def _sync_alembic_revision() -> None:
    """Ensure Alembic version tracking is initialized and upgraded to head.

    - Fresh databases or already-tracked databases run `alembic upgrade head`.
    - Pre-Alembic databases (tables exist, no `alembic_version` table yet) are
      stamped at `head` after `init_db()` has ensured schema parity.
    """
    alembic_ini = Path(__file__).resolve().parent.parent / "alembic.ini"
    if not alembic_ini.exists():
        return
    try:
        from alembic import command
        from alembic.config import Config
        from sqlalchemy import inspect

        cfg = Config(str(alembic_ini))
        cfg.set_main_option("script_location", str(alembic_ini.parent / "alembic"))
        cfg.set_main_option("sqlalchemy.url", DATABASE_URL.replace("%", "%%"))

        inspector = inspect(engine)
        has_version_table = inspector.has_table("alembic_version")
        has_existing_tables = inspector.has_table("user") or inspector.has_table("track")

        with engine.connect() as conn:
            cfg.attributes["connection"] = conn
            if not has_version_table and has_existing_tables:
                command.stamp(cfg, "head")
            else:
                command.upgrade(cfg, "head")
    except Exception:
        # Never block startup if Alembic is unavailable in a minimal runtime
        pass

def get_session():
    session = Session(engine)
    try:
        yield session
    except Exception as e:
        session.rollback()
        # If SQLite disk I/O error or connection invalidation occurred, dispose pool
        if "disk I/O error" in str(e) or "database is locked" in str(e):
            engine.dispose()
        raise
    finally:
        session.close()
