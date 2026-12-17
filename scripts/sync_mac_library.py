#!/usr/bin/env python3
"""
MiaMusica Mac Library Batch Sync
Scans your local macOS Music library (or any folder) and imports all supported audio files
into MiaMusica. Existing tracks are automatically skipped unless the local file has higher quality.

Usage:
  python3 scripts/sync_mac_library.py --url http://localhost:8000 --user admin --password adminpassword
  python3 scripts/sync_mac_library.py --dir ~/Music/Music/Media.localized/Music
"""

import argparse
import os
import sys
from pathlib import Path
import requests

SUPPORTED_EXTS = {".mp3", ".flac", ".m4a", ".wav", ".ogg", ".aiff", ".aif"}


def find_default_music_dir() -> Path:
    candidates = [
        Path.home() / "Music" / "Music" / "Media.localized" / "Music",
        Path.home() / "Music" / "iTunes" / "iTunes Media" / "Music",
        Path.home() / "Music",
    ]
    for c in candidates:
        if c.exists() and c.is_dir():
            return c
    return Path.home() / "Music"


def collect_audio_files(root: Path):
    files = []
    for dirpath, _, filenames in os.walk(root):
        for fname in sorted(filenames):
            if fname.startswith("._"):
                continue
            p = Path(dirpath) / fname
            if p.suffix.lower() in SUPPORTED_EXTS:
                files.append(p)
    return files


def main():
    parser = argparse.ArgumentParser(description="Sync Mac Music library to MiaMusica")
    parser.add_argument("--url", default="http://localhost:8000", help="MiaMusica server URL")
    parser.add_argument("--dir", default=None, help="Music folder path (auto-detected if omitted)")
    parser.add_argument("--user", default="admin", help="MiaMusica username")
    parser.add_argument("--password", default="adminpassword", help="MiaMusica password")
    args = parser.parse_args()

    base_url = args.url.rstrip("/")
    music_dir = Path(args.dir).expanduser() if args.dir else find_default_music_dir()

    if not music_dir.exists():
        print(f"Ordner nicht gefunden: {music_dir}")
        sys.exit(1)

    session = requests.Session()
    print(f"Melde an bei {base_url} als '{args.user}'...")
    login_res = session.post(
        f"{base_url}/api/auth/login",
        json={"username": args.user, "password": args.password},
        timeout=10,
    )
    if login_res.status_code != 200:
        # Fallback to form login if OAuth2 form is used
        login_res = session.post(
            f"{base_url}/api/auth/login",
            data={"username": args.user, "password": args.password},
            timeout=10,
        )
    if login_res.status_code != 200:
        print(f"Anmeldung fehlgeschlagen ({login_res.status_code}): {login_res.text}")
        sys.exit(1)

    files = collect_audio_files(music_dir)
    print(f"Gefunden: {len(files)} Audiodateien in {music_dir}")
    if not files:
        return

    imported = 0
    skipped = 0
    failed = 0

    for idx, fpath in enumerate(files, start=1):
        prefix = f"[{idx}/{len(files)}]"
        try:
            with open(fpath, "rb") as f:
                res = session.post(
                    f"{base_url}/api/import/file",
                    files={"file": (fpath.name, f)},
                    timeout=180,
                )
            if res.status_code in (200, 201):
                imported += 1
                data = res.json()
                print(f"{prefix} ✓ Importiert/Upgrade: {data.get('artist')} - {data.get('title')} ({data.get('file_format')})")
            elif res.status_code == 409:
                skipped += 1
                print(f"{prefix} ⏭️ Übersprungen (bereits in gleicher/besserer Qualität): {fpath.name}")
            else:
                failed += 1
                print(f"{prefix} ✕ Fehler ({res.status_code}): {fpath.name} -> {res.text[:120]}")
        except Exception as e:
            failed += 1
            print(f"{prefix} ✕ Fehler: {fpath.name} -> {e}")

    print("\n--- Zusammenfassung ---")
    print(f"✓ Importiert / Upgrade: {imported}")
    print(f"⏭️ Übersprungen:         {skipped}")
    print(f"✕ Fehler:               {failed}")


if __name__ == "__main__":
    main()
