import asyncio
import os
import re
import time
from pathlib import Path
from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel
from sqlalchemy import func
from sqlmodel import Session, select, or_
from app.database import get_session, AUDIO_DIR, COVERS_DIR
from app.models import Track, User, PlaylistItem, Favorite, ImportJob, PlayEvent, TrackLike, TrackDislike
from app.services.ranking_service import (
    compute_user_library_ranking,
    is_skip_playback,
    is_completed_playback,
)
from app.auth import get_current_user, require_admin
from app.security import is_within_directory, validate_public_http_url
from app.services.plan_service import require_feature
from app.services.tenant_service import get_family_id
from app.utils.metadata import sync_metadata_to_file

router = APIRouter(prefix="/api/tracks", tags=["tracks"])


def _get_family_track(session: Session, track_id: int, current_user: User) -> Track:
    track = session.get(Track, track_id)
    if not track or int(getattr(track, "family_id", 1) or 1) != get_family_id(current_user):
        raise HTTPException(status_code=404, detail="Track not found")
    return track

_SORTABLE_TRACK_COLUMNS = {
    "id": Track.id,
    "title": Track.title,
    "artist": Track.artist,
    "album": Track.album,
    "genre": Track.genre,
    "duration": Track.duration,
    "play_count": Track.play_count,
    "release_year": Track.release_year,
    "bpm": Track.bpm,
    "created_at": Track.created_at,
}

_LAST_RESCAN_TS: float = 0.0
_RESCAN_INTERVAL_SEC: float = 300.0  # Auto-rescan at most every 5 minutes


def rescan_audio_directory(session: Session, force: bool = False):
    global _LAST_RESCAN_TS
    now = time.monotonic()
    if not force and (now - _LAST_RESCAN_TS) < _RESCAN_INTERVAL_SEC:
        return
    _LAST_RESCAN_TS = now
    try:
        from app.database import AUDIO_DIR
        from app.routers.import_api import extract_metadata_and_cover
        from app.routers.radios import extract_clean_artist_and_title
        if AUDIO_DIR.exists():
            # Fetch all existing paths in ONE query (O(1) set lookup instead of N LIKE queries)
            existing_paths = session.exec(select(Track.file_path)).all()
            existing_full = set()
            existing_names = set()
            for p in existing_paths:
                if p:
                    existing_full.add(p)
                    existing_names.add(os.path.basename(p))

            indexed_count = 0
            for file_path in AUDIO_DIR.glob("*"):
                ext = file_path.suffix.lstrip('.').lower()
                if ext in ["mp3", "flac", "m4a", "wav", "ogg", "webm", "mp4"]:
                    str_path = str(file_path)
                    filename = file_path.name
                    if str_path not in existing_full and filename not in existing_names:
                        try:
                            title, artist, album, duration, cover_url = extract_metadata_and_cover(str_path, filename)
                            c_art, c_tit = extract_clean_artist_and_title(artist, title)
                            if c_art != "Unknown Artist":
                                artist, title = c_art, c_tit
                            track = Track(
                                title=title,
                                artist=artist,
                                album=album,
                                duration=duration,
                                file_path=str_path,
                                cover_path=cover_url,
                                file_format=ext,
                                uploader_id=1
                            )
                            session.add(track)
                            existing_full.add(str_path)
                            existing_names.add(filename)
                            indexed_count += 1
                            print(f"Auto-indexed audio file: {filename} ('{title}' by {artist})")
                        except Exception as ex:
                            print(f"Error indexing {filename}: {ex}")
            if indexed_count > 0:
                session.commit()
    except Exception as e:
        print(f"Auto-scan error: {e}")

@router.get("", response_model=List[Track])
def get_tracks(
    response: Response,
    q: Optional[str] = Query(None, description="Search query for title, artist, or album"),
    sort_by: Optional[str] = Query("created_at", description="Field to sort by"),
    order: Optional[str] = Query("desc", description="Sort order: asc or desc"),
    skip: int = Query(0, ge=0, description="Number of items to skip"),
    limit: Optional[int] = Query(None, ge=1, description="Number of items to return"),
    tz_offset_minutes: Optional[int] = Query(None, ge=-840, le=840, description="Client JS timezone offset in minutes (UTC - local)"),
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    # Throttled background-safe rescan (max once every 5 min, O(1) lookup)
    fid = get_family_id(current_user)
    if fid == 1:
        rescan_audio_directory(session, force=False)

    statement = select(Track).where(Track.family_id == fid)
    count_stmt = select(func.count()).select_from(Track).where(Track.family_id == fid)
    if q:
        search_pattern = f"%{q}%"
        search_filter = or_(
            Track.title.ilike(search_pattern),
            Track.artist.ilike(search_pattern),
            Track.album.ilike(search_pattern)
        )
        statement = statement.where(search_filter)
        count_stmt = count_stmt.where(search_filter)

    total_count = session.exec(count_stmt).one()
    response.headers["X-Total-Count"] = str(total_count)

    if sort_by == "for_you":
        all_matching = list(session.exec(statement).all())
        ranking = compute_user_library_ranking(
            session,
            current_user.id,
            tracks=all_matching,
            tz_offset_minutes=tz_offset_minutes,
        )
        track_map = {t.id: t for t in all_matching if t.id is not None}
        ordered = [track_map[tid] for tid in ranking["ordered_ids"] if tid in track_map]
        if (order or "desc").lower() == "asc":
            ordered.reverse()
        if skip:
            ordered = ordered[skip:]
        if limit is not None:
            ordered = ordered[:limit]
        return ordered

    # Sorting logic (strict allowlist)
    sort_column = _SORTABLE_TRACK_COLUMNS.get(sort_by or "created_at", Track.created_at)
    if (order or "desc").lower() == "desc":
        statement = statement.order_by(sort_column.desc())
    else:
        statement = statement.order_by(sort_column.asc())

    statement = statement.offset(skip)
    if limit is not None:
        statement = statement.limit(limit)

    tracks = session.exec(statement).all()
    return tracks


@router.get("/user-ranking")
def get_user_library_ranking(
    tz_offset_minutes: Optional[int] = Query(None, ge=-840, le=840, description="Client JS timezone offset in minutes (UTC - local)"),
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """
    Returns strictly user-scoped personalized library ranking, scores, reasons, and
    per-user play counts (zero influence from other family members).
    """
    fid = get_family_id(current_user)
    fam_tracks = list(session.exec(select(Track).where(Track.family_id == fid)).all())
    return compute_user_library_ranking(
        session,
        current_user.id,
        tracks=fam_tracks,
        tz_offset_minutes=tz_offset_minutes,
    )

@router.post("/rescan")
def rescan_tracks(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    from app.auth import is_superadmin
    if not is_superadmin(current_user):
        raise HTTPException(status_code=403, detail="Superadmin privileges required")
    rescan_audio_directory(session, force=True)
    total_tracks = session.exec(select(func.count()).select_from(Track)).one()
    return {"message": "Audio directory rescanned", "total_tracks": total_tracks}

@router.post("/autotag-genres")
def autotag_all_genres(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    import requests
    fid = get_family_id(current_user)
    tracks = session.exec(select(Track).where(Track.family_id == fid)).all()
    updated_count = 0
    
    for tr in tracks:
        if not tr.genre or tr.genre.lower() in ["unbekannt", "unknown", "none", ""]:
            if tr.artist and tr.artist.lower() not in ["unknown artist", "unbekannter künstler"]:
                try:
                    res = requests.get(
                        "https://itunes.apple.com/search",
                        params={"term": f"{tr.artist} {tr.title}", "entity": "song", "limit": 1},
                        headers={"User-Agent": "MiaMusicaApp/1.0"},
                        timeout=4
                    )
                    if res.status_code == 200:
                        data = res.json()
                        if data.get("resultCount", 0) > 0:
                            gnr = data["results"][0].get("primaryGenreName")
                            if gnr:
                                tr.genre = gnr
                                session.add(tr)
                                updated_count += 1
                except Exception as e:
                    print(f"Auto-tag genre error for track {tr.id}: {e}")
    if updated_count > 0:
        session.commit()
    return {"message": "Genre-Autotagging abgeschlossen", "updated_tracks": updated_count}

@router.get("/duplicates")
def get_duplicate_tracks_route(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    return detect_duplicate_tracks(session=session, current_user=current_user)


@router.get("/{track_id}", response_model=Track)
def get_track(
    track_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    track = _get_family_track(session, track_id, current_user)
    return track

class PlaybackEventRequest(BaseModel):
    played_seconds: float = 0.0
    track_duration: Optional[float] = None
    completed: bool = False
    skipped: Optional[bool] = None
    source: str = "manual"  # "manual" | "queue" | "autoplay"


@router.post("/{track_id}/playback-event")
def record_playback_event(
    track_id: int,
    payload: PlaybackEventRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """
    Records a user-scoped playback session with actual listened duration.
    - < 15s (or < 50% for < 30s tracks) without completion counts as a skip
      (and does NOT increment play_count / skin_plays).
    - >= 15s or completed counts as a qualified play.
    """
    if track_id >= 999000:
        return {"track_id": track_id, "recorded": False}
    track = _get_family_track(session, track_id, current_user)

    played_sec = max(0.0, float(payload.played_seconds or 0.0))
    duration = float(payload.track_duration) if payload.track_duration is not None else float(track.duration or 0.0)
    completed = is_completed_playback(played_sec, duration, completed=bool(payload.completed))
    if payload.skipped is not None:
        skipped = bool(payload.skipped) and not completed
    else:
        skipped = is_skip_playback(played_sec, duration, completed=completed)

    source = payload.source if payload.source in ("manual", "queue", "autoplay") else "manual"

    session.add(
        PlayEvent(
            user_id=current_user.id,
            track_id=track.id,
            played_seconds=round(played_sec, 2),
            track_duration=round(duration, 2) if duration > 0 else None,
            completed=completed,
            skipped=skipped,
            source=source,
        )
    )

    if not skipped:
        track.play_count = (track.play_count or 0) + 1
        current_user.skin_plays = (current_user.skin_plays or 0) + 1
        session.add(track)
        session.add(current_user)

    session.commit()
    session.refresh(track)
    return {
        "track_id": track.id,
        "recorded": True,
        "skipped": skipped,
        "completed": completed,
        "played_seconds": round(played_sec, 2),
        "play_count": track.play_count,
        "user_skin_plays": current_user.skin_plays,
    }


@router.post("/{track_id}/play")
def record_track_play(
    track_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    if track_id >= 999000:
        return {"track_id": track_id, "play_count": 1}
    track = _get_family_track(session, track_id, current_user)
    track.play_count = (track.play_count or 0) + 1
    current_user.skin_plays = (current_user.skin_plays or 0) + 1
    session.add(track)
    session.add(current_user)
    session.add(PlayEvent(user_id=current_user.id, track_id=track.id))
    session.commit()
    session.refresh(track)
    return {
        "track_id": track.id,
        "play_count": track.play_count,
        "user_skin_plays": current_user.skin_plays,
    }

@router.get("/{track_id}/lyrics")
def get_track_lyrics(
    track_id: int,
    force: bool = False,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    track = _get_family_track(session, track_id, current_user)

    # If database lyrics exist and are already synced (contain timestamp bracket '[')
    if not force and track.lyrics and "[" in track.lyrics:
        return {"lyrics": track.lyrics, "source": "database"}

    if (os.getenv("ENABLE_EXTERNAL_LYRICS", "true") or "true").strip().lower() in ("0", "false", "no", "off"):
        if track.lyrics:
            return {"lyrics": track.lyrics, "source": "database_unsynced"}
        return {"lyrics": None, "source": "disabled"}

    # Fetch from LRCLIB API for syncedLyrics
    import requests
    try:
        res = requests.get(
            "https://lrclib.net/api/get",
            params={"artist_name": track.artist, "track_name": track.title},
            timeout=5
        )
        if res.status_code == 200:
            data = res.json()
            lyrics = data.get("syncedLyrics") or data.get("plainLyrics")
            if lyrics:
                track.lyrics = lyrics
                session.add(track)
                session.commit()
                return {"lyrics": lyrics, "source": "lrclib"}
    except Exception as e:
        print(f"LRCLIB fetch error: {e}")

    # Fallback search if exact match failed
    try:
        res = requests.get(
            "https://lrclib.net/api/search",
            params={"q": f"{track.artist} {track.title}"},
            timeout=5
        )
        if res.status_code == 200:
            results = res.json()
            if results and isinstance(results, list):
                # Try to find a result with syncedLyrics first
                synced_match = next((item for item in results if item.get("syncedLyrics")), results[0])
                lyrics = synced_match.get("syncedLyrics") or synced_match.get("plainLyrics")
                if lyrics:
                    track.lyrics = lyrics
                    session.add(track)
                    session.commit()
                    return {"lyrics": lyrics, "source": "lrclib_search"}
    except Exception as e:
        print(f"LRCLIB search error: {e}")

    if track.lyrics:
        return {"lyrics": track.lyrics, "source": "database_unsynced"}

    return {"lyrics": None, "source": "none"}

class AlbumBulkEditRequest(BaseModel):
    current_album: str
    new_album: Optional[str] = None
    album_artist: Optional[str] = None
    genre: Optional[str] = None
    release_year: Optional[int] = None


@router.patch("/album-bulk")
def bulk_edit_album(
    payload: AlbumBulkEditRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_feature("album_bulk_edit")),
):
    """Bulk-rename an album or update album_artist, genre & release_year for all tracks in one click."""
    fid = get_family_id(current_user)
    target_tracks = session.exec(
        select(Track).where(Track.family_id == fid, Track.album == payload.current_album)
    ).all()
    if not target_tracks:
        raise HTTPException(status_code=404, detail="Album nicht gefunden.")

    updated = 0
    for tr in target_tracks:
        if payload.new_album is not None and payload.new_album.strip():
            tr.album = payload.new_album.strip()
        if payload.album_artist is not None:
            tr.album_artist = payload.album_artist.strip() or None
        if payload.genre is not None and payload.genre.strip():
            tr.genre = payload.genre.strip()
        if payload.release_year is not None:
            if 1900 <= payload.release_year <= 2035:
                tr.release_year = payload.release_year
            elif payload.release_year == 0:
                tr.release_year = None
        session.add(tr)
        updated += 1
    session.commit()
    return {"status": "ok", "updated": updated}


class OrganizeTrackRequest(BaseModel):
    release_year: Optional[int] = None
    exclude_from_shuffle: Optional[bool] = None
    tags: Optional[str] = None


@router.patch("/{track_id}/organize")
def organize_track(
    track_id: int,
    payload: OrganizeTrackRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    track = _get_family_track(session, track_id, current_user)
    if payload.release_year is not None:
        if 1900 <= payload.release_year <= 2035:
            track.release_year = payload.release_year
        elif payload.release_year == 0:
            track.release_year = None
    if payload.exclude_from_shuffle is not None:
        track.exclude_from_shuffle = bool(payload.exclude_from_shuffle)
    if payload.tags is not None:
        cleaned = ", ".join(
            dict.fromkeys(
                t.strip().lstrip("#") for t in payload.tags.split(",") if t.strip().lstrip("#")
            )
        )
        track.tags = cleaned or None
    session.add(track)
    session.commit()
    session.refresh(track)
    return track


def _delete_track_references(session: Session, track_id: int) -> None:
    from app.models import PartyQueueItem, TrackMemory, FamilyTip
    for job in session.exec(select(ImportJob).where(ImportJob.track_id == track_id)).all():
        job.track_id = None
        session.add(job)
    for model in (PlaylistItem, Favorite, TrackLike, TrackDislike, PlayEvent, PartyQueueItem, TrackMemory, FamilyTip):
        for row in session.exec(select(model).where(model.track_id == track_id)).all():
            session.delete(row)
    session.flush()


def _remove_file_if_safe_audio(file_path: Optional[str]) -> None:
    if not file_path:
        return
    if file_path.startswith("s3://"):
        from app.services.storage_service import storage_backend
        storage_backend.delete_stored_file(file_path)
        return
    audio_disk_path = Path(file_path)
    if is_within_directory(audio_disk_path, AUDIO_DIR) and audio_disk_path.exists() and audio_disk_path.is_file():
        try:
            os.remove(audio_disk_path)
        except Exception as e:
            print(f"Error removing audio file {file_path}: {e}")


def _remove_cover_if_unreferenced(session: Session, cover_path: Optional[str]) -> None:
    if not cover_path or not cover_path.startswith(("/api/covers/", "/covers/")):
        return
    clean_cover = os.path.basename(cover_path)
    api_p = f"/api/covers/{clean_cover}"
    raw_p = f"/covers/{clean_cover}"
    still_used = session.exec(
        select(Track.id).where(
            (Track.cover_path == api_p) | (Track.cover_path == raw_p) | (Track.cover_path == clean_cover)
        ).limit(1)
    ).first()
    if still_used is not None:
        return
    cover_disk_path = COVERS_DIR / clean_cover
    if is_within_directory(cover_disk_path, COVERS_DIR) and cover_disk_path.exists() and cover_disk_path.is_file():
        try:
            os.remove(cover_disk_path)
        except Exception as e:
            print(f"Error removing cover file {cover_disk_path}: {e}")


@router.delete("/{track_id}")
def delete_track(
    track_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    track = _get_family_track(session, track_id, current_user)

    # Family delete protection: only Admin or the original uploader may delete from shared library
    if current_user.role != "admin" and track.uploader_id != current_user.id:
        raise HTTPException(
            status_code=403,
            detail="Nur der Admin oder wer den Titel hochgeladen hat, darf ihn aus der gemeinsamen Mediathek löschen."
        )

    audio_path_to_remove = track.file_path
    cover_path_to_remove = track.cover_path

    try:
        _delete_track_references(session, track_id)
        session.delete(track)
        session.commit()
    except Exception as err:
        session.rollback()
        print(f"Error deleting track {track_id}: {err}")
        raise HTTPException(status_code=500, detail="Fehler beim Löschen des Tracks.")

    # Delete physical files only AFTER DB commit succeeds
    _remove_file_if_safe_audio(audio_path_to_remove)
    _remove_cover_if_unreferenced(session, cover_path_to_remove)
    return {"message": "Track deleted successfully"}

class TrackUpdateRequest(BaseModel):
    title: Optional[str] = None
    artist: Optional[str] = None
    album: Optional[str] = None
    genre: Optional[str] = None
    cover_path: Optional[str] = None
    youtube_url: Optional[str] = None

@router.patch("/{track_id}", response_model=Track)
def update_track(
    track_id: int,
    payload: TrackUpdateRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    track = _get_family_track(session, track_id, current_user)

    if payload.title is not None:
        track.title = payload.title
    if payload.artist is not None:
        track.artist = payload.artist
    if payload.album is not None:
        track.album = payload.album
    if payload.genre is not None:
        track.genre = payload.genre
    if payload.cover_path is not None:
        cp = payload.cover_path.strip()
        if cp == "":
            track.cover_path = None
        elif cp.startswith("/api/covers/"):
            fname = os.path.basename(cp.replace("/api/covers/", "", 1))
            if not fname or not re.match(r"^[a-zA-Z0-9._-]+$", fname):
                raise HTTPException(status_code=400, detail="Ungültiger Cover-Dateiname.")
            from app.auth import is_superadmin
            fid = get_family_id(current_user)
            api_p = f"/api/covers/{fname}"
            raw_p = f"/covers/{fname}"
            owns_cover = session.exec(
                select(Track.id).where(
                    Track.family_id == fid,
                    (Track.cover_path == api_p) | (Track.cover_path == raw_p) | (Track.cover_path == fname),
                ).limit(1)
            ).first()
            if not owns_cover and not is_superadmin(current_user) and not fname.startswith(("artist_", "identified_", "shazam_", "itunes_")):
                raise HTTPException(status_code=403, detail="Keine Berechtigung für dieses Cover.")
            track.cover_path = api_p
        elif cp.startswith(("http://", "https://")):
            try:
                track.cover_path = validate_public_http_url(cp)
            except ValueError as e:
                raise HTTPException(status_code=400, detail=f"Ungültige Cover-URL: {e}")
        else:
            raise HTTPException(status_code=400, detail="Ungültiger Cover-Pfad.")
    if payload.youtube_url is not None:
        yu = payload.youtube_url.strip()
        if yu == "":
            track.youtube_url = None
        elif yu.startswith(("http://", "https://")):
            try:
                track.youtube_url = validate_public_http_url(yu)
            except ValueError as e:
                raise HTTPException(status_code=400, detail=f"Ungültige YouTube-URL: {e}")
        else:
            raise HTTPException(status_code=400, detail="Ungültige YouTube-URL.")

    session.add(track)
    session.commit()
    session.refresh(track)

    if track.file_path:
        sync_metadata_to_file(
            track.file_path,
            title=track.title,
            artist=track.artist,
            album=track.album,
            cover_path=track.cover_path
        )

    return track

def is_generic_metadata(title: str, artist: str) -> bool:
    import re
    t = (title or "").lower().strip()
    a = (artist or "").lower().strip()
    if not a or a in ["unknown artist", "unbekannter künstler", "artist"]:
        return True
    if not t or t in ["unknown title", "unbekannter titel", "downloaded track"]:
        return True
    if re.search(r'^(\d+\s+)?(titel|track|neue aufnahme)\b', t, re.I):
        return True
    if re.search(r'^[a-f0-9]{32}', t, re.I):
        return True
    return False

def identify_via_acoustid(file_path: str) -> Optional[tuple]:
    """Generates audio fingerprint using Chromaprint/fpcalc and queries AcoustID database"""
    if not file_path or not os.path.exists(file_path):
        return None

    ACOUSTID_API_KEY = "8XaAsAhH"  # AcoustID Client API Key
    try:
        import acoustid
        for score, recording_id, title, artist in acoustid.match(ACOUSTID_API_KEY, file_path):
            if score >= 0.4 and title and artist:
                return (title, artist, score)
    except Exception as e:
        print(f"AcoustID match lookup failed: {e}")

    try:
        import subprocess
        import json
        import requests
        res = subprocess.run(["fpcalc", "-json", file_path], capture_output=True, text=True, timeout=10)
        if res.returncode == 0:
            data = json.loads(res.stdout)
            fp = data.get("fingerprint")
            dur = data.get("duration")
            if fp and dur:
                r = requests.get(
                    "https://api.acoustid.org/v2/lookup",
                    params={
                        "client": ACOUSTID_API_KEY,
                        "meta": "recordings+releasegroups",
                        "duration": int(dur),
                        "fingerprint": fp
                    },
                    timeout=8
                )
                if r.status_code == 200:
                    res_json = r.json()
                    results = res_json.get("results", [])
                    for result in results:
                        if result.get("score", 0) >= 0.4:
                            recordings = result.get("recordings", [])
                            for rec in recordings:
                                rec_title = rec.get("title")
                                artists = rec.get("artists", [])
                                rec_artist = artists[0].get("name") if artists else None
                                if rec_title and rec_artist:
                                    return (rec_title, rec_artist, result.get("score", 0.4))
    except Exception as fe:
        print(f"fpcalc direct lookup failed: {fe}")

    return None

@router.post("/{track_id}/identify")
async def identify_track_metadata(
    track_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    import re
    import uuid
    import requests
    from app.database import COVERS_DIR

    # Handle synthetic web radio tracks (ID >= 999000)
    if track_id >= 999000:
        return {
            "track_id": track_id,
            "current_title": "Web Radio Stream",
            "current_artist": "Radio Station",
            "current_album": "Web Radio",
            "current_cover": None,
            "proposed_title": "Web Radio Stream",
            "proposed_artist": "Radio Station",
            "proposed_album": "Web Radio",
            "proposed_cover": None,
            "confidence": "medium",
            "found": False,
            "source": "none"
        }

    track = session.get(Track, track_id)
    if not track or int(getattr(track, "family_id", 1) or 1) != get_family_id(current_user):
        return {
            "track_id": track_id,
            "current_title": "Unbekannter Titel",
            "current_artist": "Unbekannter Künstler",
            "current_album": "Unbekanntes Album",
            "current_cover": None,
            "proposed_title": "Unbekannter Titel",
            "proposed_artist": "Unbekannter Künstler",
            "proposed_album": "Unbekanntes Album",
            "proposed_cover": None,
            "confidence": "low",
            "found": False,
            "source": "none"
        }

    proposed_title = track.title
    proposed_artist = track.artist
    proposed_album = track.album or "Unknown Album"
    proposed_cover = track.cover_path
    confidence = "medium"
    found = False
    source = "none"

    # STAGE 1: Shazam AI Audio Spectrogram Engine
    if track.file_path and os.path.exists(track.file_path):
        try:
            from app.services.recognizer import recognize_with_shazam
            shazam_res = await recognize_with_shazam(track.file_path)
            if shazam_res and shazam_res.get("found"):
                proposed_title = shazam_res["title"]
                proposed_artist = shazam_res["artist"]
                proposed_album = shazam_res.get("album", proposed_album)
                shazam_cover = shazam_res.get("cover_url")

                if shazam_cover:
                    try:
                        c_name = f"{uuid.uuid4().hex}.jpg"
                        c_path = COVERS_DIR / c_name
                        r_c = requests.get(shazam_cover, timeout=10)
                        if r_c.status_code == 200:
                            with open(c_path, "wb") as f:
                                f.write(r_c.content)
                            proposed_cover = f"/api/covers/{c_name}"
                    except Exception as ce:
                        print(f"Shazam cover download error: {ce}")

                found = True
                confidence = "high"
                source = "shazam"
                print(f"Shazam AI matched track {track.id}: '{proposed_artist} - {proposed_title}'")
        except Exception as se:
            print(f"Shazam AI recognition pipeline error: {se}")

    # STAGE 2: ImportJob original title recovery if generic
    if not found and is_generic_metadata(track.title, track.artist):
        job = session.exec(select(ImportJob).where(ImportJob.track_id == track.id)).first()
        if job and job.title and not is_generic_metadata(job.title, job.artist or ""):
            proposed_title = job.title
            if job.artist:
                proposed_artist = job.artist
            found = True
            confidence = "high"
            source = "import_job"

    # AcoustID Audio Fingerprinting
    search_query = ""
    if not found and is_generic_metadata(track.title, track.artist) and track.file_path:
        print(f"Generic metadata for track {track.id} ('{track.artist} - {track.title}'). Running AcoustID audio fingerprinting...")
        acoustid_res = identify_via_acoustid(track.file_path)
        if acoustid_res:
            ac_title, ac_artist, ac_score = acoustid_res
            proposed_title = ac_title
            proposed_artist = ac_artist
            confidence = "high" if ac_score >= 0.7 else "medium"
            found = True
            search_query = f"{ac_artist} {ac_title}"
            print(f"AcoustID matched audio fingerprint: '{ac_artist} - {ac_title}' (score: {ac_score})")

    if not search_query:
        query_parts = []
        if track.artist and track.artist != "Unknown Artist":
            query_parts.append(track.artist)
        if track.title and track.title != "Downloaded Track" and not re.match(r'^[a-f0-9]{32}$', track.title, re.I):
            query_parts.append(track.title)

        if not query_parts and track.file_path:
            filename = os.path.basename(track.file_path)
            clean_name = os.path.splitext(filename)[0]
            clean_name = re.sub(r'^[a-f0-9]{32}', '', clean_name, flags=re.I).strip()
            if clean_name:
                query_parts.append(clean_name)

        search_query = " ".join(query_parts).strip()
        if not search_query:
            search_query = track.title

    # Query iTunes Search API for exact song metadata & cover art
    if search_query and not re.match(r'^[a-f0-9]{32}$', search_query, re.I):
        try:
            res = requests.get(
                "https://itunes.apple.com/search",
                params={"term": search_query, "entity": "song", "limit": 1},
                timeout=7
            )
            if res.status_code == 200:
                data = res.json()
                if data.get("resultCount", 0) > 0:
                    match = data["results"][0]
                    if not found:
                        proposed_title = match.get("trackName", proposed_title)
                        proposed_artist = match.get("artistName", proposed_artist)
                    proposed_album = match.get("collectionName", proposed_album)
                    artwork = match.get("artworkUrl100")
                    if artwork:
                        artwork_hires = artwork.replace("100x100bb", "600x600bb")
                        try:
                            c_name = f"{uuid.uuid4().hex}.jpg"
                            c_path = COVERS_DIR / c_name
                            r_cover = requests.get(artwork_hires, timeout=10)
                            if r_cover.status_code == 200:
                                with open(c_path, "wb") as f:
                                    f.write(r_cover.content)
                                proposed_cover = f"/api/covers/{c_name}"
                        except Exception as ce:
                            print(f"Cover download error: {ce}")
                    confidence = "high"
                    found = True
        except Exception as e:
            print(f"iTunes API search error: {e}")

    # Fallback to LRCLIB Search API if still not found
    if not found and search_query and not re.match(r'^[a-f0-9]{32}$', search_query, re.I):
        try:
            res = requests.get(
                "https://lrclib.net/api/search",
                params={"q": search_query},
                timeout=5
            )
            if res.status_code == 200:
                results = res.json()
                if results and isinstance(results, list):
                    match = results[0]
                    proposed_title = match.get("trackName", proposed_title)
                    proposed_artist = match.get("artistName", proposed_artist)
                    proposed_album = match.get("albumName", proposed_album)
                    confidence = "medium"
                    found = True
        except Exception as e:
            print(f"LRCLIB search fallback error: {e}")

    return {
        "track_id": track.id,
        "current_title": track.title,
        "current_artist": track.artist,
        "current_album": track.album,
        "current_cover": track.cover_path,
        "proposed_title": proposed_title,
        "proposed_artist": proposed_artist,
        "proposed_album": proposed_album,
        "proposed_cover": proposed_cover,
        "confidence": confidence,
        "found": found,
        "source": source
    }

def compute_audio_fingerprint(file_path: str) -> Optional[str]:
    if not file_path or not os.path.exists(file_path):
        return None
    try:
        import subprocess
        import json
        res = subprocess.run(["fpcalc", "-json", file_path], capture_output=True, text=True, timeout=10)
        if res.returncode == 0:
            data = json.loads(res.stdout)
            return data.get("fingerprint")
    except Exception as e:
        print(f"fpcalc error for {file_path}: {e}")

    try:
        import acoustid
        dur, fp = acoustid.fingerprint_file(file_path)
        if fp:
            return fp.decode('utf-8') if isinstance(fp, bytes) else str(fp)
    except Exception as ae:
        print(f"acoustid fingerprint error for {file_path}: {ae}")
    return None

class CleanDuplicatesRequest(BaseModel):
    track_ids: List[int]

def detect_duplicate_tracks(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    all_tracks = session.exec(select(Track).where(Track.family_id == get_family_id(current_user))).all()

    # Populate missing fingerprints
    updated = False
    for tr in all_tracks:
        if not tr.audio_fingerprint and tr.file_path and os.path.exists(tr.file_path):
            fp = compute_audio_fingerprint(tr.file_path)
            if fp:
                tr.audio_fingerprint = fp
                session.add(tr)
                updated = True
    if updated:
        session.commit()

    # Group duplicates by audio_fingerprint OR filename & duration similarity
    fp_groups = {}
    for tr in all_tracks:
        key = tr.audio_fingerprint
        if not key:
            clean_t = re.sub(r'[^a-zA-Z0-9]', '', tr.title.lower())
            key = f"title_{clean_t}_{int(tr.duration)}"

        if key not in fp_groups:
            fp_groups[key] = []
        fp_groups[key].append(tr)

    final_groups = []
    seen_track_ids = set()

    for key, tracks in fp_groups.items():
        if len(tracks) > 1:
            group_tracks = []
            for t in tracks:
                if t.id not in seen_track_ids:
                    seen_track_ids.add(t.id)
                    group_tracks.append({
                        "id": t.id,
                        "title": t.title,
                        "artist": t.artist,
                        "album": t.album,
                        "duration": t.duration,
                        "file_path": t.file_path,
                        "cover_path": t.cover_path,
                        "file_format": t.file_format,
                        "created_at": t.created_at.isoformat() if t.created_at else None,
                        "is_generic": is_generic_metadata(t.title, t.artist)
                    })

            if len(group_tracks) > 1:
                best_track = next((tr for tr in group_tracks if not tr["is_generic"]), group_tracks[0])
                final_groups.append({
                    "group_key": str(key)[:16],
                    "title": f"{best_track['artist']} - {best_track['title']}",
                    "recommended_keep_id": best_track["id"],
                    "tracks": group_tracks
                })

    return {"duplicate_groups": final_groups, "total_duplicate_groups": len(final_groups)}

@router.post("/duplicates/clean")
def clean_duplicate_tracks(
    req: CleanDuplicatesRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    deleted_count = 0
    errors = []
    files_to_remove: list[tuple[Optional[str], Optional[str]]] = []

    for track_id in req.track_ids:
        track = session.get(Track, track_id)
        if not track or int(getattr(track, "family_id", 1) or 1) != get_family_id(current_user):
            continue

        # Enforce same delete authorization as DELETE /api/tracks/{track_id}
        if current_user.role != "admin" and track.uploader_id != current_user.id:
            errors.append(f"Keine Berechtigung zum Löschen von Track {track_id}.")
            continue

        files_to_remove.append((track.file_path, track.cover_path))
        _delete_track_references(session, track_id)
        session.delete(track)
        deleted_count += 1

    try:
        session.commit()
    except Exception as err:
        session.rollback()
        print(f"Error cleaning duplicate tracks: {err}")
        raise HTTPException(status_code=500, detail="Fehler beim Bereinigen der Duplikate.")

    for audio_p, cover_p in files_to_remove:
        _remove_file_if_safe_audio(audio_p)
        _remove_cover_if_unreferenced(session, cover_p)

    return {"deleted_count": deleted_count, "errors": errors}


_CUE_ANALYSIS_SEMAPHORE = asyncio.Semaphore(2)


@router.get("/{track_id}/cue-points")
async def get_track_cue_points(
    track_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_feature("sweet_fades_auto_dj")),
):
    """Return (and lazily compute + cache) radio cue-in / cue-out silence points for gapless transitions."""
    track = _get_family_track(session, track_id, current_user)

    if track.intro_start_sec is not None and track.outro_start_sec is not None:
        return {
            "track_id": track.id,
            "intro_start_sec": track.intro_start_sec,
            "outro_start_sec": track.outro_start_sec,
            "duration": track.duration,
        }

    from app.routers.stream import resolve_file_path
    from app.services.audio_analyzer import analyze_cue_points

    resolved = resolve_file_path(track.file_path)
    if not resolved or not os.path.exists(resolved):
        return {
            "track_id": track.id,
            "intro_start_sec": track.intro_start_sec or 0.0,
            "outro_start_sec": track.outro_start_sec,
            "duration": track.duration,
        }

    async with _CUE_ANALYSIS_SEMAPHORE:
        cues = await asyncio.to_thread(analyze_cue_points, resolved)

    if cues:
        track.intro_start_sec = cues.get("intro_start_sec", 0.0)
        track.outro_start_sec = cues.get("outro_start_sec")
        session.add(track)
        session.commit()
        session.refresh(track)

    return {
        "track_id": track.id,
        "intro_start_sec": track.intro_start_sec or 0.0,
        "outro_start_sec": track.outro_start_sec,
        "duration": track.duration,
    }
