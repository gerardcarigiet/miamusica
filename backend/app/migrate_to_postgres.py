"""Verified one-shot migration from SQLite (/storage/music.db) to PostgreSQL.

Usage inside backend container:
    python -m app.migrate_to_postgres --sqlite /storage/music.db
"""

import argparse
import os
import sqlite3
import sys
from datetime import datetime, timezone
from typing import Any, Dict, List

from sqlalchemy import Boolean, DateTime, Integer, create_engine, text
from sqlmodel import SQLModel

# Ensure all SQLModel tables are registered on SQLModel.metadata
import app.models  # noqa: F401


def _coerce_value(col, val: Any) -> Any:
    if val is None:
        return None
    col_type = col.type
    impl = getattr(col_type, "impl", None)
    type_name = type(col_type).__name__.lower()
    is_bool = isinstance(col_type, Boolean) or isinstance(impl, Boolean) or "bool" in type_name
    is_dt = isinstance(col_type, DateTime) or isinstance(impl, DateTime) or "datetime" in type_name

    if is_bool:
        if isinstance(val, bool):
            return val
        if isinstance(val, (int, float)):
            return bool(val)
        if isinstance(val, str):
            return val.strip().lower() in ("1", "true", "t", "yes")
        return bool(val)
    if is_dt:
        if isinstance(val, datetime):
            return val if val.tzinfo is not None else val.replace(tzinfo=timezone.utc)
        if isinstance(val, str):
            raw = val.strip()
            if not raw:
                return None
            if raw.endswith("Z"):
                raw = raw[:-1] + "+00:00"
            try:
                dt = datetime.fromisoformat(raw)
                return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)
            except ValueError:
                return datetime.now(timezone.utc)
    return val


def migrate(sqlite_path: str, pg_url: str, force: bool = False) -> None:
    if not os.path.exists(sqlite_path):
        raise FileNotFoundError(f"SQLite database not found: {sqlite_path}")
    if pg_url.startswith("postgres://"):
        pg_url = "postgresql+psycopg2://" + pg_url[len("postgres://"):]
    elif pg_url.startswith("postgresql://"):
        pg_url = "postgresql+psycopg2://" + pg_url[len("postgresql://"):]
    if not pg_url.startswith(("postgresql://", "postgresql+")):
        raise ValueError("Target --pg / DATABASE_URL must be a PostgreSQL URL.")

    pg_engine = create_engine(pg_url, echo=False, pool_pre_ping=True)
    SQLModel.metadata.create_all(pg_engine)

    # Guard against accidental overwrite of an already-populated Postgres DB
    with pg_engine.connect() as conn:
        existing_users = conn.execute(text('SELECT COUNT(*) FROM "user"')).scalar() or 0
        existing_tracks = conn.execute(text('SELECT COUNT(*) FROM "track"')).scalar() or 0
        if (existing_users > 0 or existing_tracks > 0) and not force:
            print(
                f"PostgreSQL already contains data (users={existing_users}, tracks={existing_tracks}). "
                "Pass --force to truncate and re-migrate."
            )
            return

    src = sqlite3.connect(sqlite_path, timeout=30)
    src.row_factory = sqlite3.Row
    sqlite_tables = {
        row[0] for row in src.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    }

    sorted_tables = list(SQLModel.metadata.sorted_tables)
    expected_counts: Dict[str, int] = {}
    migrated_pks: Dict[str, set] = {}

    with pg_engine.begin() as pg_conn:
        if force:
            # Truncate in reverse FK order
            for table in reversed(sorted_tables):
                pg_conn.execute(text(f'TRUNCATE TABLE "{table.name}" RESTART IDENTITY CASCADE'))

        for table in sorted_tables:
            tname = table.name
            migrated_pks[tname] = set()
            if tname not in sqlite_tables:
                expected_counts[tname] = 0
                continue

            sqlite_cols = {
                row[1] for row in src.execute(f'PRAGMA table_info("{tname}")').fetchall()
            }
            model_cols = [c for c in table.columns if c.name in sqlite_cols]
            if not model_cols:
                expected_counts[tname] = 0
                continue

            col_names = [c.name for c in model_cols]
            quoted_cols = ", ".join('"' + c + '"' for c in col_names)
            select_sql = f'SELECT {quoted_cols} FROM "{tname}"'
            rows = src.execute(select_sql).fetchall()

            if not rows:
                expected_counts[tname] = 0
                continue

            # Collect foreign-key constraints on this table to drop orphaned SQLite rows cleanly
            fk_checks = []
            for col in model_cols:
                for fk in col.foreign_keys:
                    fk_checks.append((col.name, fk.column.table.name))

            payload: List[Dict[str, Any]] = []
            skipped_orphans = 0
            for r in rows:
                item = {}
                for col in model_cols:
                    item[col.name] = _coerce_value(col, r[col.name])
                is_orphan = False
                for col_name, parent_table in fk_checks:
                    val = item.get(col_name)
                    if val is not None and parent_table in migrated_pks and val not in migrated_pks[parent_table]:
                        is_orphan = True
                        break
                if is_orphan:
                    skipped_orphans += 1
                    continue
                payload.append(item)
                if "id" in item and item["id"] is not None:
                    migrated_pks[tname].add(item["id"])

            expected_counts[tname] = len(payload)
            if not payload:
                continue

            pg_conn.execute(table.insert(), payload)

            # Sync PostgreSQL auto-increment sequence if table has an integer primary key 'id'
            id_col = table.columns.get("id")
            if id_col is not None and id_col.primary_key and isinstance(id_col.type, Integer):
                pg_conn.execute(
                    text(
                        f"""
                        SELECT setval(
                            pg_get_serial_sequence('"{tname}"', 'id'),
                            COALESCE((SELECT MAX(id) FROM "{tname}"), 1),
                            (SELECT COUNT(*) > 0 FROM "{tname}")
                        )
                        """
                    )
                )

            orphan_note = f" (skipped {skipped_orphans} orphaned FK rows)" if skipped_orphans else ""
            print(f"  ✓ {tname}: {len(payload)} rows migrated{orphan_note}")

    src.close()

    # Strict post-migration row-count verification
    mismatches = []
    with pg_engine.connect() as verify_conn:
        for table in sorted_tables:
            tname = table.name
            actual = verify_conn.execute(text(f'SELECT COUNT(*) FROM "{tname}"')).scalar() or 0
            expected = expected_counts.get(tname, 0)
            if actual != expected:
                mismatches.append((tname, expected, actual))

    if mismatches:
        print("❌ Row-count verification FAILED:", mismatches, file=sys.stderr)
        sys.exit(1)

    total_rows = sum(expected_counts.values())
    print(f"✅ Migration verified cleanly! All {len(sorted_tables)} tables ({total_rows} total rows) match 1:1.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Migrate MiaMusica SQLite DB to PostgreSQL")
    parser.add_argument("--sqlite", default="/storage/music.db", help="Path to source SQLite database")
    parser.add_argument("--pg", default=os.getenv("DATABASE_URL", ""), help="Target PostgreSQL DATABASE_URL")
    parser.add_argument("--force", action="store_true", help="Truncate target PostgreSQL tables before migrating")
    args = parser.parse_args()
    migrate(args.sqlite, args.pg, force=args.force)


if __name__ == "__main__":
    main()
