import re
import time
import uuid
from typing import Any, Dict, Optional

import requests
from sqlmodel import Session, select

from app.database import COVERS_DIR, engine
from app.models import Track
from app.security import safe_fetch_bytes
from app.utils.quality import resolve_track_file_path


def is_generic_meta(title: Optional[str], artist: Optional[str]) -> bool:
    t = (title or "").strip().lower()
    a = (artist or "").strip().lower()
    if a in ("", "unknown", "unknown artist", "unbekannter künstler"):
        return True
    if t in ("", "unknown", "unknown title", "unbekannter titel"):
        return True
    if re.match(r"^(\d+\s+)?(titel|track|neue aufnahme)\b", t):
        return True
    return False


def track_has_valid_cover(tr: Track) -> bool:
    if not tr.cover_path:
        return False
    if tr.cover_path.startswith("/api/covers/"):
        fname = tr.cover_path.replace("/api/covers/", "")
        return (COVERS_DIR / fname).exists()
    return True


def save_cover_from_url(url: str) -> Optional[str]:
    try:
        content, ctype = safe_fetch_bytes(url, max_bytes=10 * 1024 * 1024, timeout=10)
        if content:
            ext = "png" if "png" in ctype else "jpg"
            c_name = f"{uuid.uuid4().hex}.{ext}"
            c_path = COVERS_DIR / c_name
            with open(c_path, "wb") as f:
                f.write(content)
            return f"/api/covers/{c_name}"
    except Exception as e:
        print(f"[EnrichmentService] Cover download failed ({url}): {e}")
    return None


def lookup_deezer_cover(artist: str, title: str, album: Optional[str] = None) -> Optional[str]:
    """Return high-res cover URL from Deezer public API (album first, then track)."""
    try:
        alb = (album or "").strip()
        if alb and alb.lower() not in ("unknown album", "unbekanntes album", "single", "unknown"):
            r = requests.get(
                "https://api.deezer.com/search/album",
                params={"q": f"{artist} {alb}".strip(), "limit": 2},
                headers={"User-Agent": "MiaMusica/1.0"},
                timeout=6,
            )
            if r.status_code == 200:
                items = r.json().get("data") or []
                if items:
                    url = items[0].get("cover_big") or items[0].get("cover_medium")
                    if url:
                        return url
        r2 = requests.get(
            "https://api.deezer.com/search/track",
            params={"q": f"{artist} {title}".strip(), "limit": 2},
            headers={"User-Agent": "MiaMusica/1.0"},
            timeout=6,
        )
        if r2.status_code == 200:
            items = r2.json().get("data") or []
            if items:
                alb_obj = items[0].get("album") or {}
                url = alb_obj.get("cover_big") or alb_obj.get("cover_medium")
                if url:
                    return url
    except Exception as e:
        print(f"[EnrichmentService] Deezer cover lookup error ({artist} - {album or title}): {e}")
    return None


def lookup_itunes_cover(artist: str, title: str) -> tuple[Optional[str], bool]:
    """Return (cover_url, rate_limited) from iTunes Search API."""
    try:
        r = requests.get(
            "https://itunes.apple.com/search",
            params={"term": f"{artist} {title}", "entity": "song", "limit": 1},
            headers={"User-Agent": "MiaMusica/1.0"},
            timeout=10,
        )
        if r.status_code in (403, 429):
            return None, True
        if r.status_code == 200:
            results = r.json().get("results", [])
            if results:
                art = results[0].get("artworkUrl100")
                if art:
                    return art.replace("100x100bb", "600x600bb"), False
    except Exception as e:
        print(f"[EnrichmentService] iTunes cover lookup error ({artist} - {title}): {e}")
    return None, False


def extract_year_from_audio_file(file_path: str) -> Optional[int]:
    try:
        from mutagen import File as MutagenFile

        audio = MutagenFile(file_path)
        if not audio or not audio.tags:
            return None
        for key in ("date", "year", "TDRC", "TYER", "©day", "\xa9day"):
            val = audio.tags.get(key)
            if val:
                text_val = str(val[0] if isinstance(val, list) else val)
                m = re.search(r"(19\d{2}|20[0-2]\d)", text_val)
                if m:
                    return int(m.group(1))
    except Exception:
        pass
    return None


def lookup_year_online(artist: str, title: str) -> Optional[int]:
    try:
        r = requests.get(
            "https://itunes.apple.com/search",
            params={"term": f"{artist} {title}".strip(), "entity": "song", "limit": 1},
            headers={"User-Agent": "MiaMusica/1.0"},
            timeout=6,
        )
        if r.status_code == 200:
            res = r.json().get("results") or []
            if res and res[0].get("releaseDate"):
                m = re.search(r"(19\d{2}|20[0-2]\d)", str(res[0]["releaseDate"]))
                if m:
                    return int(m.group(1))
    except Exception:
        pass
    return None


def populate_missing_release_years(family_id: Optional[int] = None) -> Dict[str, int]:
    """Populate Track.release_year from local embedded tags first, then iTunes lookup (family-scoped)."""
    updated = 0
    checked = 0
    with Session(engine) as session:
        stmt = select(Track).where(Track.release_year == None)  # noqa: E711
        if family_id is not None:
            stmt = stmt.where(Track.family_id == family_id)
        tracks = session.exec(stmt).all()
        for tr in tracks:
            checked += 1
            year = None
            resolved = resolve_track_file_path(tr.file_path)
            if resolved and resolved.exists():
                year = extract_year_from_audio_file(str(resolved))
            if not year and not is_generic_meta(tr.title, tr.artist):
                year = lookup_year_online(tr.artist, tr.title)
                time.sleep(0.25)
            if year and 1900 <= year <= 2035:
                tr.release_year = year
                session.add(tr)
                updated += 1
                if updated % 15 == 0:
                    session.commit()
        session.commit()
    return {"checked": checked, "updated": updated}


def _parse_int_pair(raw: Any) -> Optional[int]:
    if raw is None:
        return None
    if isinstance(raw, list) and raw:
        raw = raw[0]
    if isinstance(raw, tuple) and raw:
        try:
            return int(raw[0])
        except Exception:
            return None
    m = re.match(r"\s*(\d+)", str(raw))
    return int(m.group(1)) if m else None


def populate_track_order_and_album_artist() -> Dict[str, int]:
    """Fast local tag scan to populate track_number, disc_number, and album_artist from audio files."""
    from mutagen import File as MutagenFile

    updated = 0
    checked = 0
    with Session(engine) as session:
        tracks = session.exec(select(Track)).all()
        for tr in tracks:
            checked += 1
            resolved = resolve_track_file_path(tr.file_path)
            if not resolved or not resolved.exists():
                continue
            try:
                audio = MutagenFile(str(resolved))
                if not audio or not audio.tags:
                    continue
                tags = audio.tags
                changed = False

                if tr.track_number is None:
                    for k in ("trkn", "TRCK", "tracknumber"):
                        if k in tags:
                            val = _parse_int_pair(tags.get(k))
                            if val and 1 <= val <= 999:
                                tr.track_number = val
                                changed = True
                                break

                if tr.disc_number is None:
                    for k in ("disk", "TPOS", "discnumber"):
                        if k in tags:
                            val = _parse_int_pair(tags.get(k))
                            if val and 1 <= val <= 99:
                                tr.disc_number = val
                                changed = True
                                break

                if not tr.album_artist:
                    for k in ("aART", "TPE2", "albumartist", "album_artist"):
                        if k in tags:
                            v = tags.get(k)
                            val = str(v[0] if isinstance(v, list) and v else v).strip()
                            if val:
                                tr.album_artist = val
                                changed = True
                                break

                if changed:
                    session.add(tr)
                    updated += 1
            except Exception:
                continue
        session.commit()
    return {"checked": checked, "updated": updated}
