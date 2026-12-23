from pathlib import Path
from alembic import command
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from sqlalchemy import create_engine, inspect, text


BACKEND_DIR = Path(__file__).resolve().parent.parent


def _make_alembic_cfg(db_url: str) -> Config:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    cfg.set_main_option("sqlalchemy.url", db_url.replace("%", "%%"))
    return cfg


def test_alembic_upgrade_and_downgrade_fresh_sqlite(tmp_path):
    db_file = tmp_path / "alembic_fresh.db"
    db_url = f"sqlite:///{db_file}"
    cfg = _make_alembic_cfg(db_url)

    command.upgrade(cfg, "head")

    engine = create_engine(db_url)
    try:
        inspector = inspect(engine)
        tables = set(inspector.get_table_names())
        assert "alembic_version" in tables
        assert "user" in tables
        assert "track" in tables
        assert "family" in tables
        assert "playlist" in tables
        assert "vouchercode" in tables

        with engine.connect() as conn:
            ctx = MigrationContext.configure(conn)
            assert ctx.get_current_revision() == "0003_add_voucher_code"

            # Verify performance indexes were created
            idx_names = {
                row[0]
                for row in conn.execute(
                    text("SELECT name FROM sqlite_master WHERE type='index'")
                ).fetchall()
            }
            assert "idx_track_family_id" in idx_names
            assert "idx_playevent_user_played_at" in idx_names

        # Downgrade back to base cleanly
        command.downgrade(cfg, "base")
        inspector = inspect(engine)
        remaining = set(inspector.get_table_names()) - {"alembic_version"}
        assert remaining == set()
    finally:
        engine.dispose()


def test_alembic_stamp_existing_database(tmp_path):
    db_file = tmp_path / "alembic_legacy.db"
    db_url = f"sqlite:///{db_file}"
    engine = create_engine(db_url)
    try:
        from sqlmodel import SQLModel
        from app import models as _models  # noqa: F401

        SQLModel.metadata.create_all(engine)
        assert not inspect(engine).has_table("alembic_version")

        cfg = _make_alembic_cfg(db_url)
        command.stamp(cfg, "head")

        assert inspect(engine).has_table("alembic_version")
        with engine.connect() as conn:
            ctx = MigrationContext.configure(conn)
            assert ctx.get_current_revision() == "0003_add_voucher_code"
    finally:
        engine.dispose()
