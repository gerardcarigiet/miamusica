import os
import shutil
import subprocess
import threading
import mimetypes
from pathlib import Path
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Header, Query, Request, status
from fastapi.responses import FileResponse, RedirectResponse
from sqlmodel import Session
from app.database import get_session, COVERS_DIR, AUDIO_DIR
from app.models import Track, User
from app.auth import get_current_user
from app.security import is_within_directory
from app.services.storage_service import storage_backend
from app.services.tenant_service import get_family_id

router = APIRouter(tags=["stream"])

CHUNK_SIZE = 1024 * 1024  # 1 MB chunk size
_TRANSCODE_SEMAPHORE = threading.Semaphore(4)  # Cap concurrent ffmpeg transcodes against CPU DoS
_TRACK_LOCKS_GUARD = threading.Lock()
_TRACK_LOCKS: dict[int, threading.Lock] = {}

MOBILE_PASSTHROUGH_FORMATS = {"mp3", "m4a", "aac", "ogg", "opus", "webm", "mp4"}
MOBILE_PASSTHROUGH_MAX_BYTES = 12 * 1024 * 1024  # 12 MB
MOBILE_CACHE_MAX_BYTES = 500 * 1024 * 1024  # 500 MB LRU cache for transcoded mobile MP3s


def _get_track_lock(track_id: int) -> threading.Lock:
    with _TRACK_LOCKS_GUARD:
        lock = _TRACK_LOCKS.get(track_id)
        if lock is None:
            lock = threading.Lock()
            _TRACK_LOCKS[track_id] = lock
        return lock


def _prune_mobile_cache(cache_dir: Path, max_bytes: int = MOBILE_CACHE_MAX_BYTES) -> None:
    try:
        files = []
        total = 0
        for entry in cache_dir.iterdir():
            if entry.is_file() and entry.suffix == ".mp3":
                st = entry.stat()
                total += st.st_size
                files.append((st.st_mtime, st.st_size, entry))
        if total <= max_bytes:
            return
        files.sort(key=lambda item: item[0])  # oldest first
        for _, size, path in files:
            if total <= max_bytes:
                break
            try:
                path.unlink(missing_ok=True)
                total -= size
            except OSError:
                pass
    except Exception:
        pass


def _get_or_create_mobile_mp3(track_id: int, file_path: str, file_size: int) -> Optional[Path]:
    """Transcode lossless/large audio to a cached 128k MP3 file so FileResponse serves HTTP 206 Range requests."""
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        return None

    cache_dir = AUDIO_DIR.parent / "cache" / "mobile"
    cache_dir.mkdir(parents=True, exist_ok=True)
    mtime_int = int(os.path.getmtime(file_path))
    cache_path = cache_dir / f"{track_id}_{mtime_int}_{file_size}_128k.mp3"

    if cache_path.exists() and cache_path.stat().st_size > 0:
        try:
            os.utime(cache_path, None)
        except OSError:
            pass
        return cache_path

    track_lock = _get_track_lock(track_id)
    with track_lock:
        if cache_path.exists() and cache_path.stat().st_size > 0:
            return cache_path

        if not _TRANSCODE_SEMAPHORE.acquire(blocking=False):
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Zu viele gleichzeitige Transcodierungen. Bitte kurz warten.",
            )

        tmp_path = cache_dir / f".{track_id}_{mtime_int}_{threading.get_ident()}.tmp.mp3"
        try:
            result = subprocess.run(
                [
                    ffmpeg_bin,
                    "-y",
                    "-v", "error",
                    "-i", file_path,
                    "-vn",
                    "-acodec", "libmp3lame",
                    "-b:a", "128k",
                    "-f", "mp3",
                    str(tmp_path),
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=90,
                check=False,
            )
            if result.returncode == 0 and tmp_path.exists() and tmp_path.stat().st_size > 0:
                os.replace(tmp_path, cache_path)
                _prune_mobile_cache(cache_dir)
                return cache_path
            tmp_path.unlink(missing_ok=True)
            return None
        except Exception:
            tmp_path.unlink(missing_ok=True)
            return None
        finally:
            _TRANSCODE_SEMAPHORE.release()

def resolve_file_path(path_str: str) -> Optional[str]:
    if not path_str:
        return None
    candidate = Path(path_str)
    if is_within_directory(candidate, AUDIO_DIR) and candidate.exists() and candidate.is_file():
        return str(candidate.resolve())
    filename = os.path.basename(path_str)
    audio_path = AUDIO_DIR / filename
    if is_within_directory(audio_path, AUDIO_DIR) and audio_path.exists() and audio_path.is_file():
        return str(audio_path.resolve())
    return None

@router.get("/api/stream/{track_id}")
def stream_track(
    track_id: int,
    request: Request,
    quality: str = Query("original"),
    range: Optional[str] = Header(None),
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    track = session.get(Track, track_id)
    if not track or int(getattr(track, "family_id", 1) or 1) != get_family_id(current_user):
        raise HTTPException(status_code=404, detail="Track or audio file not found")

    if (track.file_path or "").startswith("s3://"):
        presigned = storage_backend.get_presigned_stream_url(track.file_path, expires_in=3600)
        if not presigned:
            raise HTTPException(status_code=503, detail="Object Storage stream unavailable")
        return RedirectResponse(url=presigned, status_code=307)

    file_path = resolve_file_path(track.file_path)
    if not file_path or not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="Track or audio file not found")

    file_size = os.path.getsize(file_path)

    # Mobile data-saver mode:
    # - Already compact lossy files (m4a/mp3/aac/ogg/opus <= 12 MB) pass through directly with full HTTP 206 Range support.
    # - Lossless or oversized files (e.g. FLAC/WAV) are transcoded once into an LRU disk cache and served via FileResponse
    #   so iOS/mobile browsers always receive Content-Length + Accept-Ranges (no restart at 0:00 on reconnect/seek).
    if (quality or "original").lower() == "mobile":
        ext = (Path(file_path).suffix.lstrip(".") or track.file_format or "").lower()
        needs_transcode = (ext not in MOBILE_PASSTHROUGH_FORMATS) or (file_size > MOBILE_PASSTHROUGH_MAX_BYTES)
        if needs_transcode:
            cached_mp3 = _get_or_create_mobile_mp3(track_id, file_path, file_size)
            if cached_mp3 is not None:
                return FileResponse(
                    path=str(cached_mp3),
                    media_type="audio/mpeg",
                    headers={
                        "Accept-Ranges": "bytes",
                        "Cache-Control": "private, max-age=3600",
                    },
                )

    # Determine MIME type
    mime_type, _ = mimetypes.guess_type(file_path)
    if not mime_type:
        fmt = (track.file_format or "").lower()
        if fmt == "flac":
            mime_type = "audio/flac"
        elif fmt in ["m4a", "aac", "mp4"]:
            mime_type = "audio/mp4"
        elif fmt == "ogg":
            mime_type = "audio/ogg"
        elif fmt == "wav":
            mime_type = "audio/wav"
        elif fmt == "webm":
            mime_type = "audio/webm"
        else:
            mime_type = "audio/mpeg"

    # Starlette's FileResponse natively handles HTTP Range (206 Partial Content),
    # Accept-Ranges, Content-Length, and ETag reliably across all browsers & proxies.
    return FileResponse(
        path=file_path,
        media_type=mime_type,
        headers={
            "Accept-Ranges": "bytes",
            "Cache-Control": "private, max-age=3600",
        },
    )

@router.get("/api/covers/{filename}")
@router.get("/covers/{filename}")
def get_cover(
    filename: str,
    thumb: int = 0,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    from sqlmodel import select
    from app.services.tenant_service import get_family_id
    from app.security import is_within_directory
    clean_filename = os.path.basename(filename)
    cover_file = (COVERS_DIR / clean_filename).resolve()
    if not is_within_directory(cover_file, COVERS_DIR) or not cover_file.is_file():
        raise HTTPException(status_code=404, detail="Cover image not found")

    fid = get_family_id(current_user)
    api_cover_path = f"/api/covers/{clean_filename}"
    raw_cover_path = f"/covers/{clean_filename}"
    owns_cover = session.exec(
        select(Track.id).where(
            Track.family_id == fid,
            (Track.cover_path == api_cover_path) | (Track.cover_path == raw_cover_path) | (Track.cover_path == clean_filename),
        ).limit(1)
    ).first()
    if not owns_cover:
        # Also allow superadmin or freshly identified/temp covers matching artist/temp prefixes
        from app.auth import is_superadmin
        if not is_superadmin(current_user) and not clean_filename.startswith(("artist_", "identified_", "shazam_", "itunes_")):
            raise HTTPException(status_code=404, detail="Cover image not found")

    headers = {"Cache-Control": "private, max-age=604800, immutable"}

    if thumb:
        try:
            thumbs_dir = COVERS_DIR / "thumbs"
            thumbs_dir.mkdir(parents=True, exist_ok=True)
            thumb_file = thumbs_dir / f"{cover_file.name}.webp"
            if not thumb_file.exists():
                from PIL import Image
                tmp_file = thumbs_dir / f".{cover_file.name}.{os.getpid()}.tmp.webp"
                with Image.open(cover_file) as img:
                    img = img.convert("RGB")
                    img.thumbnail((300, 300))
                    img.save(tmp_file, format="WEBP", quality=82, method=4)
                os.replace(tmp_file, thumb_file)
            return FileResponse(path=thumb_file, media_type="image/webp", headers=headers)
        except Exception:
            pass

    return FileResponse(path=cover_file, headers=headers)
