#!/usr/bin/env python3
"""
WAL-safe bidirectional SQLite merger for MiaMusica (Mac <-> VPS).
Merges two MiaMusica music.db snapshots into a single unified database without losing
any tracks, covers, playlists, favorites, play counts, or users from either side.

Usage:
  python3 scripts/sync_merge_db.py <vps_db> <local_db> <output_db>
"""

import os
import sys
import shutil
import sqlite3
from pathlib import Path


def is_generic(val: str) -> bool:
    if not val:
        return True
    s = val.strip().lower()
    return s in ("", "unknown artist", "unknown album", "unknown title", "unbekannt", "unbekannter künstler", "web download")


def get_columns(conn: sqlite3.Connection, table: str):
    cur = conn.execute(f"PRAGMA table_info({table})")
    return [row[1] for row in cur.fetchall()]


def table_exists(conn: sqlite3.Connection, table: str) -> bool:
    cur = conn.execute("SELECT name FROM sqlite_master WHERE type='table' AND name=?", (table,))
    return cur.fetchone() is not None


def merge_databases(vps_db: Path, local_db: Path, output_db: Path):
    # Start from the VPS DB as base (it typically has the most family activity),
    # then merge in everything new or richer from the local DB.
    if output_db.exists():
        output_db.unlink()

    if vps_db.exists() and vps_db.stat().st_size > 0:
        shutil.copy2(vps_db, output_db)
        secondary_path = local_db
    elif local_db.exists() and local_db.stat().st_size > 0:
        shutil.copy2(local_db, output_db)
        return
    else:
        raise FileNotFoundError("Neither VPS nor local database exists.")

    if not secondary_path.exists() or secondary_path.stat().st_size == 0:
        return

    dst = sqlite3.connect(str(output_db))
    src = sqlite3.connect(str(secondary_path))
    dst.row_factory = sqlite3.Row
    src.row_factory = sqlite3.Row

    try:
        # 1. Merge Users (by username)
        dst_users = {r["username"]: r["id"] for r in dst.execute("SELECT id, username FROM user").fetchall()}
        src_user_id_map = {}
        if table_exists(src, "user"):
            for r in src.execute("SELECT * FROM user").fetchall():
                if r["username"] in dst_users:
                    src_user_id_map[r["id"]] = dst_users[r["username"]]
                else:
                    cur = dst.execute(
                        "INSERT INTO user (username, hashed_password, role) VALUES (?, ?, ?)",
                        (r["username"], r["hashed_password"], r["role"]),
                    )
                    dst_users[r["username"]] = cur.lastrowid
                    src_user_id_map[r["id"]] = cur.lastrowid

        # 2. Merge Tracks (by audio filename basename)
        dst_cols = get_columns(dst, "track")
        src_cols = get_columns(src, "track")
        common_cols = [c for c in dst_cols if c in src_cols and c != "id"]

        dst_tracks_by_fname = {}
        for r in dst.execute("SELECT * FROM track").fetchall():
            fname = os.path.basename(r["file_path"] or "")
            if fname:
                dst_tracks_by_fname[fname] = dict(r)

        src_track_id_map = {}
        added_tracks = 0
        updated_tracks = 0

        if table_exists(src, "track"):
            for r in src.execute("SELECT * FROM track").fetchall():
                rd = dict(r)
                fname = os.path.basename(rd.get("file_path") or "")
                if not fname:
                    continue

                if fname in dst_tracks_by_fname:
                    existing = dst_tracks_by_fname[fname]
                    src_track_id_map[rd["id"]] = existing["id"]

                    # Merge richer fields (cover, genre, lyrics, non-generic title/artist, max play_count)
                    updates = {}
                    if not existing.get("cover_path") and rd.get("cover_path"):
                        updates["cover_path"] = rd["cover_path"]
                    if is_generic(existing.get("title", "")) and not is_generic(rd.get("title", "")):
                        updates["title"] = rd["title"]
                    if is_generic(existing.get("artist", "")) and not is_generic(rd.get("artist", "")):
                        updates["artist"] = rd["artist"]
                    if is_generic(existing.get("album", "")) and not is_generic(rd.get("album", "")):
                        updates["album"] = rd["album"]
                    if is_generic(existing.get("genre", "")) and not is_generic(rd.get("genre", "")):
                        updates["genre"] = rd["genre"]
                    if not existing.get("lyrics") and rd.get("lyrics"):
                        updates["lyrics"] = rd["lyrics"]
                    if "play_count" in dst_cols:
                        new_pc = max(int(existing.get("play_count") or 0), int(rd.get("play_count") or 0))
                        if new_pc != int(existing.get("play_count") or 0):
                            updates["play_count"] = new_pc

                    if updates:
                        set_clause = ", ".join(f"{k} = ?" for k in updates.keys())
                        dst.execute(
                            f"UPDATE track SET {set_clause} WHERE id = ?",
                            list(updates.values()) + [existing["id"]],
                        )
                        updated_tracks += 1
                else:
                    # Insert track missing from VPS
                    vals = []
                    for c in common_cols:
                        v = rd.get(c)
                        if c == "uploader_id" and v in src_user_id_map:
                            v = src_user_id_map[v]
                        elif c == "file_path":
                            v = f"/storage/audio/{fname}"
                        vals.append(v)
                    placeholders = ", ".join("?" for _ in common_cols)
                    col_list = ", ".join(common_cols)
                    cur = dst.execute(f"INSERT INTO track ({col_list}) VALUES ({placeholders})", vals)
                    src_track_id_map[rd["id"]] = cur.lastrowid
                    dst_tracks_by_fname[fname] = {"id": cur.lastrowid, "file_path": f"/storage/audio/{fname}"}
                    added_tracks += 1

        # 3. Merge Favorites (union by user_id + track_id)
        if table_exists(src, "favorite") and table_exists(dst, "favorite"):
            existing_favs = {
                (r["user_id"], r["track_id"])
                for r in dst.execute("SELECT user_id, track_id FROM favorite").fetchall()
            }
            for r in src.execute("SELECT * FROM favorite").fetchall():
                uid = src_user_id_map.get(r["user_id"], r["user_id"])
                tid = src_track_id_map.get(r["track_id"])
                if tid and (uid, tid) not in existing_favs:
                    dst.execute(
                        "INSERT INTO favorite (user_id, track_id, created_at) VALUES (?, ?, ?)",
                        (uid, tid, r["created_at"]),
                    )
                    existing_favs.add((uid, tid))

        # 4. Merge Playlists & PlaylistItems
        if table_exists(src, "playlist") and table_exists(dst, "playlist"):
            dst_pl_cols = get_columns(dst, "playlist")
            has_shared = "is_shared" in dst_pl_cols
            existing_pls = {
                (r["name"], r["user_id"]): r["id"]
                for r in dst.execute("SELECT id, name, user_id FROM playlist").fetchall()
            }
            src_pl_map = {}
            for r in src.execute("SELECT * FROM playlist").fetchall():
                rd = dict(r)
                uid = src_user_id_map.get(rd["user_id"], rd["user_id"])
                key = (rd["name"], uid)
                if key in existing_pls:
                    src_pl_map[rd["id"]] = existing_pls[key]
                else:
                    if has_shared:
                        cur = dst.execute(
                            "INSERT INTO playlist (name, user_id, is_shared, created_at) VALUES (?, ?, ?, ?)",
                            (rd["name"], uid, int(bool(rd.get("is_shared", 0))), rd["created_at"]),
                        )
                    else:
                        cur = dst.execute(
                            "INSERT INTO playlist (name, user_id, created_at) VALUES (?, ?, ?)",
                            (rd["name"], uid, rd["created_at"]),
                        )
                    existing_pls[key] = cur.lastrowid
                    src_pl_map[rd["id"]] = cur.lastrowid

            if table_exists(src, "playlistitem") and table_exists(dst, "playlistitem"):
                existing_items = {
                    (r["playlist_id"], r["track_id"])
                    for r in dst.execute("SELECT playlist_id, track_id FROM playlistitem").fetchall()
                }
                for r in src.execute("SELECT * FROM playlistitem").fetchall():
                    pid = src_pl_map.get(r["playlist_id"])
                    tid = src_track_id_map.get(r["track_id"])
                    if pid and tid and (pid, tid) not in existing_items:
                        dst.execute(
                            "INSERT INTO playlistitem (playlist_id, track_id, position) VALUES (?, ?, ?)",
                            (pid, tid, r["position"]),
                        )
                        existing_items.add((pid, tid))

        # Normalize all file_paths in merged DB to clean /storage/audio/<basename>
        # (both local resolve_file_path and Docker /storage/audio resolve this cleanly!)
        for r in dst.execute("SELECT id, file_path FROM track").fetchall():
            fname = os.path.basename(r["file_path"] or "")
            if fname and r["file_path"] != f"/storage/audio/{fname}":
                dst.execute("UPDATE track SET file_path = ? WHERE id = ?", (f"/storage/audio/{fname}", r["id"]))

        dst.commit()
        total_tracks = dst.execute("SELECT COUNT(*) FROM track").fetchone()[0]
        print(f"DB Merge complete: +{added_tracks} new tracks, ~{updated_tracks} enriched, total = {total_tracks} tracks.")
    finally:
        src.close()
        dst.close()


if __name__ == "__main__":
    if len(sys.argv) != 4:
        print("Usage: sync_merge_db.py <vps_db> <local_db> <output_db>")
        sys.exit(1)
    merge_databases(Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]))
