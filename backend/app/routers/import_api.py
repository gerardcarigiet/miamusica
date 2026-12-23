import os
import re
import uuid
import shutil
import asyncio
from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, BackgroundTasks, Form, status
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlmodel import Session, select
from app.database import get_session, AUDIO_DIR, COVERS_DIR, BASE_STORAGE, engine
from app.models import Track, User, Favorite, ImportJob
from app.auth import get_current_user, require_admin
from app.security import validate_public_http_url, safe_fetch_bytes
from app.services.tenant_service import get_family_id, check_family_storage_quota
from app.services.plan_service import require_feature
from app.services.storage_service import storage_backend
from app.utils.metadata import sync_metadata_to_file
from app.services.cd_ripper import (
    detect_audio_cds,
    get_available_encoders,
    convert_audio_file,
    eject_cd,
)
from app.utils.quality import (
    analyze_audio_quality,
    estimate_target_format_quality,
    is_quality_better,
    find_best_existing_track,
    upgrade_existing_track_in_place,
)
from pathlib import Path
import tempfile
import mutagen
from mutagen.mp3 import MP3
from mutagen.flac import FLAC
from mutagen.mp4 import MP4, MP4Cover
from mutagen.id3 import ID3, APIC
import requests

router = APIRouter(prefix="/api/import", tags=["import"])

def update_import_job(
    job_id: Optional[str],
    status: Optional[str] = None,
    progress: Optional[int] = None,
    title: Optional[str] = None,
    artist: Optional[str] = None,
    track_id: Optional[int] = None,
    cover_path: Optional[str] = None,
    error: Optional[str] = None
):
    if not job_id:
        return
    try:
        from datetime import datetime, timezone
        with Session(engine) as session:
            job = session.get(ImportJob, job_id)
            if not job:
                return
            if status is not None:
                job.status = status
            if progress is not None:
                job.progress = progress
            if title is not None:
                job.title = title
            if artist is not None:
                job.artist = artist
            if track_id is not None:
                job.track_id = track_id
            if cover_path is not None:
                job.cover_path = cover_path
            if error is not None:
                job.error = error or None
            elif status == "completed":
                job.error = None
            job.updated_at = datetime.now(timezone.utc)
            session.add(job)
            session.commit()
    except Exception as e:
        print(f"Error updating import job {job_id}: {e}")


def extract_metadata_and_cover(file_path: str, filename: str):
    title = os.path.splitext(filename)[0]
    artist = "Unknown Artist"
    album = "Unknown Album"
    duration = 0.0
    cover_filename = None

    try:
        audio = mutagen.File(file_path)
        if audio is not None:
            if hasattr(audio, "info") and hasattr(audio.info, "length"):
                duration = float(audio.info.length)

            # Check ID3 tags (MP3)
            if isinstance(audio, MP3) or (hasattr(audio, "tags") and audio.tags and not isinstance(audio, (FLAC, MP4))):
                tags = audio.tags
                if tags:
                    if "TIT2" in tags:
                        title = str(tags["TIT2"].text[0])
                    if "TPE1" in tags:
                        artist = str(tags["TPE1"].text[0])
                    if "TALB" in tags:
                        album = str(tags["TALB"].text[0])

                    # Extract APIC cover frame
                    for key in tags.keys():
                        if key.startswith("APIC"):
                            apic = tags[key]
                            mime = apic.mime.lower()
                            ext = "png" if "png" in mime else "jpg"
                            c_name = f"{uuid.uuid4().hex}.{ext}"
                            c_path = COVERS_DIR / c_name
                            with open(c_path, "wb") as f:
                                f.write(apic.data)
                            cover_filename = f"/api/covers/{c_name}"
                            break

            # Check FLAC tags
            elif isinstance(audio, FLAC):
                if audio.get("title"):
                    title = audio["title"][0]
                if audio.get("artist"):
                    artist = audio["artist"][0]
                if audio.get("album"):
                    album = audio["album"][0]

                if audio.pictures:
                    pic = audio.pictures[0]
                    mime = pic.mime.lower()
                    ext = "png" if "png" in mime else "jpg"
                    c_name = f"{uuid.uuid4().hex}.{ext}"
                    c_path = COVERS_DIR / c_name
                    with open(c_path, "wb") as f:
                        f.write(pic.data)
                    cover_filename = f"/api/covers/{c_name}"

            # Check M4A / MP4 tags
            elif isinstance(audio, MP4) or (hasattr(audio, "tags") and audio.tags and "©nam" in audio.tags):
                tags = audio.tags
                if tags:
                    if "©nam" in tags and tags["©nam"]:
                        title = str(tags["©nam"][0])
                    if "©ART" in tags and tags["©ART"]:
                        artist = str(tags["©ART"][0])
                    if "©alb" in tags and tags["©alb"]:
                        album = str(tags["©alb"][0])

                    if "covr" in tags and tags["covr"]:
                        try:
                            cover_data = tags["covr"][0]
                            ext = "png" if getattr(cover_data, "imageformat", None) == MP4Cover.FORMAT_PNG else "jpg"
                            c_name = f"{uuid.uuid4().hex}.{ext}"
                            c_path = COVERS_DIR / c_name
                            with open(c_path, "wb") as f:
                                f.write(bytes(cover_data))
                            cover_filename = f"/api/covers/{c_name}"
                        except Exception as e:
                            print(f"Error saving M4A cover: {e}")

            # Generic fallback for any other format (OGG, WAV, etc.)
            if hasattr(audio, "tags") and audio.tags:
                tags = audio.tags
                if title == os.path.splitext(filename)[0] and "title" in tags:
                    title = str(tags["title"][0])
                if artist == "Unknown Artist" and "artist" in tags:
                    artist = str(tags["artist"][0])
                if album == "Unknown Album" and "album" in tags:
                    album = str(tags["album"][0])

    except Exception as e:
        print(f"Error extracting tags from {file_path}: {e}")

    return title, artist, album, duration, cover_filename

MAX_AUDIO_UPLOAD_BYTES = 250 * 1024 * 1024  # 250 MB per file
MAX_BATCH_UPLOAD_FILES = 100
MAX_COOKIES_BYTES = 2 * 1024 * 1024  # 2 MB


async def _stream_upload_to_file(upload: UploadFile, dest_path: Path, max_bytes: int) -> tuple[int, bytes]:
    """Streams an UploadFile directly to disk in 64 KB chunks, returning (total_bytes, first_64_bytes).
    Aborts with 413 and removes dest_path if max_bytes is exceeded (avoids 250 MB RAM buffering).
    """
    total = 0
    header = bytearray()
    try:
        with open(dest_path, "wb") as out:
            while True:
                chunk = await upload.read(65536)
                if not chunk:
                    break
                total += len(chunk)
                if total > max_bytes:
                    raise HTTPException(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        detail=f"Datei überschreitet das maximale Größenlimit ({max_bytes // (1024 * 1024)} MB).",
                    )
                if len(header) < 64:
                    header.extend(chunk[: 64 - len(header)])
                out.write(chunk)
    except Exception:
        dest_path.unlink(missing_ok=True)
        raise
    return total, bytes(header)


def _cleanup_local_cover(cover_url: Optional[str]) -> None:
    if not cover_url or not cover_url.startswith(("/api/covers/", "/covers/")):
        return
    clean = os.path.basename(cover_url)
    p = (COVERS_DIR / clean).resolve()
    try:
        from app.security import is_within_directory
        if is_within_directory(p, COVERS_DIR) and p.is_file():
            p.unlink(missing_ok=True)
    except Exception:
        pass


def verify_audio_magic_bytes(header: bytes, filename: str = "") -> bool:
    """Strictly verifies that the binary header matches valid audio magic bytes."""
    if len(header) < 4:
        return False

    # ID3 (MP3), MPEG ADTS/MP3 sync frame (\xff\xe0+), FLAC, MP4/M4A ISO-BMFF box at offset 4, WAV RIFF, OGG, AIFF, WebM/Matroska
    if header.startswith(b'ID3') or (header[0] == 0xFF and (header[1] & 0xE0) == 0xE0):
        return True
    if header.startswith(b'fLaC'):
        return True
    if len(header) >= 8 and header[4:8] in (b'ftyp', b'styp', b'moov', b'mdat'):
        return True
    if len(header) >= 12 and header.startswith(b'RIFF') and header[8:12] in (b'WAVE', b'fmt '):
        return True
    if header.startswith(b'OggS'):
        return True
    if len(header) >= 12 and header.startswith(b'FORM') and header[8:12] in (b'AIFF', b'AIFC'):
        return True
    if header.startswith(b'\x1a\x45\xdf\xa3'):  # WebM / Matroska
        return True

    return False

def _download_cover_url_cached(cover_url: Optional[str]) -> Optional[str]:
    """Download a remote cover image safely (SSRF-checked) into COVERS_DIR, deduplicated by URL hash."""
    raw = (cover_url or "").strip()
    if not raw or not raw.lower().startswith(("http://", "https://")):
        return None
    try:
        import hashlib
        digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]
        for ext in ("jpg", "png", "webp"):
            existing = COVERS_DIR / f"cd_{digest}.{ext}"
            if existing.exists() and existing.stat().st_size > 256:
                return f"/api/covers/{existing.name}"

        img_bytes, content_type = safe_fetch_bytes(raw, max_bytes=5 * 1024 * 1024, timeout=8)
        if not img_bytes or len(img_bytes) < 256:
            return None
        ct = (content_type or "").lower()
        if ct and not (ct.startswith("image/") or "octet-stream" in ct):
            return None
        ext = "jpg"
        if "png" in ct or img_bytes[:8] == b"\x89PNG\r\n\x1a\n":
            ext = "png"
        elif "webp" in ct or img_bytes[:4] == b"RIFF":
            ext = "webp"
        out_path = COVERS_DIR / f"cd_{digest}.{ext}"
        out_path.write_bytes(img_bytes)
        return f"/api/covers/{out_path.name}"
    except Exception as e:
        print(f"Cover URL download skipped ({raw}): {e}")
        return None


def _analyze_imported_track_bg(track_id: int) -> None:
    """Background BPM/Key/Mood/Waveform analysis so ripped CDs immediately work in Personal Radio."""
    try:
        import json
        from app.services.audio_analyzer import analyze_audio_file

        with Session(engine) as bg_session:
            tr = bg_session.get(Track, track_id)
            if not tr or not tr.file_path or not os.path.exists(tr.file_path):
                return
            analysis = analyze_audio_file(tr.file_path)
            if not analysis:
                return
            tr.bpm = analysis.get("bpm")
            tr.musical_key = analysis.get("musical_key")
            tr.camelot_key = analysis.get("camelot_key")
            tr.energy = analysis.get("energy")
            tr.danceability = analysis.get("danceability")
            tr.valence = analysis.get("valence")
            tr.loudness_db = analysis.get("loudness_db")
            tr.mood_label = analysis.get("mood_label")
            if analysis.get("waveform"):
                tr.waveform_json = json.dumps(analysis["waveform"])
            tr.analyzed = True
            bg_session.add(tr)
            bg_session.commit()
    except Exception as e:
        print(f"Background audio analysis skipped for track {track_id}: {e}")


@router.post("/file", response_model=Track)
async def import_file(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    title_override: Optional[str] = Form(default=None, alias="title"),
    artist_override: Optional[str] = Form(default=None, alias="artist"),
    album_override: Optional[str] = Form(default=None, alias="album"),
    genre_override: Optional[str] = Form(default=None, alias="genre"),
    release_year_override: Optional[int] = Form(default=None, alias="release_year"),
    cover_url_override: Optional[str] = Form(default=None, alias="cover_url"),
    force_metadata: bool = Form(default=False),
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    orig_filename = file.filename or "upload.mp3"
    ext = orig_filename.rsplit(".", 1)[-1].lower() if "." in orig_filename else "mp3"
    if ext not in ["mp3", "flac", "m4a", "wav", "ogg", "aiff", "aif"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported audio format. Only MP3, FLAC, M4A, WAV, OGG, AIFF supported."
        )

    fid = get_family_id(current_user)
    with tempfile.NamedTemporaryFile(suffix=f".{ext}", delete=False) as tmp_f:
        staged_path = Path(tmp_f.name)
    uploaded_bytes, header = await _stream_upload_to_file(file, staged_path, MAX_AUDIO_UPLOAD_BYTES)
    if not verify_audio_magic_bytes(header, orig_filename):
        staged_path.unlink(missing_ok=True)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Security error: File binary header does not match valid audio format."
        )
    try:
        check_family_storage_quota(session, fid, incoming_bytes=uploaded_bytes)
    except Exception:
        staged_path.unlink(missing_ok=True)
        raise

    if ext in ["aiff", "aif"]:
        target_ext = "m4a" if (shutil.which("afconvert") or shutil.which("ffmpeg")) else "wav"
        unique_filename = f"{uuid.uuid4().hex}.{target_ext}"
        target_audio_path = AUDIO_DIR / unique_filename
        try:
            ext = convert_audio_file(staged_path, target_audio_path, target_ext)
        except Exception:
            target_audio_path.unlink(missing_ok=True)
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="AIFF-Konvertierung fehlgeschlagen."
            )
        finally:
            staged_path.unlink(missing_ok=True)
    else:
        unique_filename = f"{uuid.uuid4().hex}.{ext}"
        target_audio_path = AUDIO_DIR / unique_filename
        shutil.move(str(staged_path), str(target_audio_path))

    # Extract metadata & cover art
    title, artist, album, duration, cover_url = extract_metadata_and_cover(
        str(target_audio_path), file.filename
    )

    # Apply explicit CD/client metadata overrides BEFORE duplicate check
    clean_title = (title_override or "").strip()
    clean_artist = (artist_override or "").strip()
    clean_album = (album_override or "").strip()
    clean_genre = (genre_override or "").strip()

    if clean_title and (force_metadata or not title or title == "Unknown Title"):
        title = clean_title[:250]
    if clean_artist and (
        force_metadata or not artist or artist.strip().lower() in ("unknown artist", "unbekannt", "")
    ):
        artist = clean_artist[:250]
    if clean_album and (
        force_metadata or not album or album.strip().lower() in ("unknown album", "unbekannt", "single", "")
    ):
        album = clean_album[:250]

    resolved_genre = "Unbekannt"
    if clean_genre and clean_genre.lower() not in ("unbekannt", "unknown", "none"):
        resolved_genre = clean_genre[:80]

    resolved_year: Optional[int] = None
    if release_year_override is not None and 1900 <= int(release_year_override) <= 2100:
        resolved_year = int(release_year_override)

    if cover_url_override and (force_metadata or not cover_url):
        downloaded_cover = _download_cover_url_cached(cover_url_override)
        if downloaded_cover:
            cover_url = downloaded_cover

    # Check if title + artist already exists in family library and compare audio quality
    new_q = analyze_audio_quality(str(target_audio_path), ext)
    existing_match = find_best_existing_track(session, title, artist, family_id=fid)
    if existing_match:
        existing_track, existing_q = existing_match
        if is_quality_better(new_q, existing_q):
            upgraded = upgrade_existing_track_in_place(
                session=session,
                existing_track=existing_track,
                new_file_path=str(target_audio_path),
                new_file_format=ext,
                new_duration=duration,
                new_cover_path=cover_url,
                new_album=album,
            )
            return upgraded
        else:
            # Existing track has equal or better quality -> remove temp upload & skip
            try:
                target_audio_path.unlink(missing_ok=True)
                _cleanup_local_cover(cover_url)
            except Exception:
                pass
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"Übersprungen: '{title}' von {artist} ist bereits in gleicher oder besserer "
                    f"Qualität vorhanden ({existing_q['label']} vs. {new_q['label']})."
                ),
            )

    file_size_bytes = target_audio_path.stat().st_size if target_audio_path.exists() else uploaded_bytes
    stored_path = (
        storage_backend.store_audio_file(target_audio_path, fid, target_audio_path.name)
        if storage_backend.is_s3_enabled
        else str(target_audio_path)
    )

    track = Track(
        family_id=fid,
        title=title,
        artist=artist,
        album=album,
        genre=resolved_genre,
        release_year=resolved_year,
        duration=duration,
        file_path=stored_path,
        file_size_bytes=file_size_bytes,
        cover_path=cover_url,
        file_format=ext,
        uploader_id=current_user.id
    )

    session.add(track)
    session.commit()
    session.refresh(track)

    if track.id is not None and not storage_backend.is_s3_enabled:
        background_tasks.add_task(_analyze_imported_track_bg, track.id)

    return track

@router.post("/files", response_model=List[Track])
async def import_files(
    files: List[UploadFile] = File(...),
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    imported_tracks = []
    allowed_exts = ["mp3", "flac", "m4a", "wav", "ogg", "aiff", "aif"]

    if len(files) > MAX_BATCH_UPLOAD_FILES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Maximal {MAX_BATCH_UPLOAD_FILES} Dateien pro Batch-Upload erlaubt."
        )

    fid = get_family_id(current_user)
    cumulative_batch_bytes = 0
    for file in files:
        orig_filename = file.filename or "upload.mp3"
        ext = orig_filename.rsplit(".", 1)[-1].lower() if "." in orig_filename else "mp3"
        if ext not in allowed_exts:
            continue

        with tempfile.NamedTemporaryFile(suffix=f".{ext}", delete=False) as tmp_f:
            staged_path = Path(tmp_f.name)
        try:
            uploaded_bytes, header = await _stream_upload_to_file(file, staged_path, MAX_AUDIO_UPLOAD_BYTES)
        except HTTPException:
            print(f"Skipping oversized file {orig_filename}")
            continue
        if not verify_audio_magic_bytes(header, orig_filename):
            staged_path.unlink(missing_ok=True)
            print(f"Skipping non-audio file {orig_filename} (invalid magic bytes)")
            continue

        try:
            check_family_storage_quota(session, fid, incoming_bytes=cumulative_batch_bytes + uploaded_bytes)
        except Exception:
            staged_path.unlink(missing_ok=True)
            raise

        if ext in ["aiff", "aif"]:
            target_ext = "m4a" if (shutil.which("afconvert") or shutil.which("ffmpeg")) else "wav"
            unique_filename = f"{uuid.uuid4().hex}.{target_ext}"
            target_audio_path = AUDIO_DIR / unique_filename
            try:
                ext = convert_audio_file(staged_path, target_audio_path, target_ext)
            except Exception as e:
                target_audio_path.unlink(missing_ok=True)
                print(f"Skipping AIFF file {orig_filename} (conversion failed: {e})")
                continue
            finally:
                staged_path.unlink(missing_ok=True)
        else:
            unique_filename = f"{uuid.uuid4().hex}.{ext}"
            target_audio_path = AUDIO_DIR / unique_filename
            shutil.move(str(staged_path), str(target_audio_path))

        title, artist, album, duration, cover_url = extract_metadata_and_cover(
            str(target_audio_path), file.filename
        )

        new_q = analyze_audio_quality(str(target_audio_path), ext)
        existing_match = find_best_existing_track(session, title, artist, family_id=fid)
        if existing_match:
            existing_track, existing_q = existing_match
            if is_quality_better(new_q, existing_q):
                upgraded = upgrade_existing_track_in_place(
                    session=session,
                    existing_track=existing_track,
                    new_file_path=str(target_audio_path),
                    new_file_format=ext,
                    new_duration=duration,
                    new_cover_path=cover_url,
                    new_album=album,
                )
                imported_tracks.append(upgraded)
            else:
                try:
                    target_audio_path.unlink(missing_ok=True)
                    _cleanup_local_cover(cover_url)
                except Exception:
                    pass
            continue

        file_size_bytes = target_audio_path.stat().st_size if target_audio_path.exists() else uploaded_bytes
        cumulative_batch_bytes += file_size_bytes
        stored_path = (
            storage_backend.store_audio_file(target_audio_path, fid, target_audio_path.name)
            if storage_backend.is_s3_enabled
            else str(target_audio_path)
        )

        track = Track(
            family_id=fid,
            title=title,
            artist=artist,
            album=album,
            duration=duration,
            file_path=stored_path,
            file_size_bytes=file_size_bytes,
            cover_path=cover_url,
            file_format=ext,
            uploader_id=current_user.id
        )
        session.add(track)
        imported_tracks.append(track)

    session.commit()
    for track in imported_tracks:
        session.refresh(track)

    return imported_tracks


@router.get("/active")
def get_active_imports(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    active_statuses = ("downloading", "pending", "processing")
    active_jobs = session.exec(
        select(ImportJob)
        .where(
            ImportJob.user_id == current_user.id,
            ImportJob.status.in_(active_statuses),
        )
        .order_by(ImportJob.created_at.desc())
    ).all()
    recent_finished = session.exec(
        select(ImportJob)
        .where(
            ImportJob.user_id == current_user.id,
            ImportJob.status.not_in(active_statuses),
        )
        .order_by(ImportJob.created_at.desc())
        .limit(20)
    ).all()
    return list(active_jobs) + list(recent_finished)

@router.delete("/job/{job_id}")
def delete_import_job(
    job_id: str,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    job = session.get(ImportJob, job_id)
    if job and job.user_id == current_user.id:
        session.delete(job)
        session.commit()
    return {"status": "ok"}

@router.delete("/jobs/clear")
def clear_import_jobs(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    jobs = session.exec(
        select(ImportJob)
        .where(ImportJob.user_id == current_user.id)
        .where(ImportJob.status.in_(["completed", "error", "skipped"]))
    ).all()
    for j in jobs:
        session.delete(j)
    session.commit()
    return {"status": "ok"}

# --- Direct Audio-CD Import Endpoints ---

class CDTrackImportItem(BaseModel):
    track_number: int
    source_path: str
    title: str
    artist: Optional[str] = None
    duration: float = 0.0


class CDRipRequest(BaseModel):
    album: str = "Audio CD"
    artist: str = "Unknown Artist"
    genre: str = "Unbekannt"
    format: str = "m4a"
    cover_url: Optional[str] = None
    tracks: List[CDTrackImportItem]


class CDEjectRequest(BaseModel):
    mount_path: Optional[str] = None


def _is_valid_cd_source_path(path_str: str) -> Optional[Path]:
    """Ensure the CD track path is a real .aiff/.aif file inside /Volumes, /media, or /mnt."""
    try:
        p = Path(path_str).resolve()
    except Exception:
        return None
    if not p.exists() or not p.is_file():
        return None
    if p.suffix.lower() not in (".aiff", ".aif"):
        return None
    allowed_roots = [Path("/Volumes").resolve(), Path("/media"), Path("/mnt")]
    for root in allowed_roots:
        try:
            p.relative_to(root)
            return p
        except ValueError:
            continue
    return None


def _download_cd_cover(cover_url: Optional[str]) -> Optional[str]:
    if not cover_url or not cover_url.startswith(("http://", "https://")):
        return None
    try:
        content, ctype = safe_fetch_bytes(cover_url, max_bytes=10 * 1024 * 1024, timeout=10)
        if content:
            ext = "png" if "png" in ctype else "jpg"
            c_name = f"{uuid.uuid4().hex}.{ext}"
            c_path = COVERS_DIR / c_name
            with open(c_path, "wb") as f:
                f.write(content)
            return f"/api/covers/{c_name}"
    except Exception as e:
        print(f"Failed to download CD cover {cover_url}: {e}")
    return None


def run_cd_rip_batch(
    job_items: List[dict],
    album: str,
    default_artist: str,
    genre: str,
    target_format: str,
    cover_url: Optional[str],
    user_id: Optional[int],
):
    """Sequentially rip and import selected Audio-CD tracks in the background, upgrading only if quality is better."""
    saved_cover_path = _download_cd_cover(cover_url)
    fmt = target_format.lower().lstrip(".")
    if fmt not in ("m4a", "flac", "mp3", "wav"):
        fmt = "m4a"
    planned_q = estimate_target_format_quality(fmt)

    for item in job_items:
        job_id = item["job_id"]
        src_path = Path(item["source_path"])
        title = item["title"] or f"Track {item['track_number']:02d}"
        artist = item["artist"] or default_artist or "Unknown Artist"
        fallback_duration = float(item.get("duration") or 0.0)

        try:
            # Pre-check against library before spending time ripping from the optical drive
            existing_track_id = None
            existing_q = None
            with Session(engine) as check_session:
                existing_match = find_best_existing_track(check_session, title, artist)
                if existing_match:
                    existing_tr, existing_q = existing_match
                    existing_track_id = existing_tr.id
                    if not is_quality_better(planned_q, existing_q):
                        update_import_job(
                            job_id,
                            status="skipped",
                            progress=100,
                            title=title,
                            artist=artist,
                            track_id=existing_tr.id,
                            cover_path=existing_tr.cover_path or saved_cover_path,
                            error=f"Bereits vorhanden in {existing_q['label']} (Ziel: {planned_q['label']})",
                        )
                        continue

            update_import_job(
                job_id,
                status="downloading",
                progress=20,
                title=title,
                artist=artist,
                cover_path=saved_cover_path,
            )

            out_id = uuid.uuid4().hex
            output_path = AUDIO_DIR / f"{out_id}.{fmt}"

            actual_ext = convert_audio_file(src_path, output_path, fmt)

            update_import_job(
                job_id,
                status="processing",
                progress=85,
                title=title,
                artist=artist,
            )

            # Shazam fallback for unrecognized/homemade CDs with generic track names
            track_album = album
            track_cover_path = saved_cover_path
            is_generic_cd_track = (
                bool(re.match(r"^(track|titel)\s*\d+$", title.strip(), re.IGNORECASE))
                or artist.strip().lower() in ("unknown artist", "unbekannter künstler", "")
            )
            if is_generic_cd_track:
                try:
                    from app.services.recognizer import recognize_with_shazam
                    shazam_res = asyncio.run(recognize_with_shazam(str(output_path)))
                    if shazam_res and shazam_res.get("found"):
                        title = shazam_res["title"] or title
                        artist = shazam_res["artist"] or artist
                        if shazam_res.get("album"):
                            track_album = shazam_res["album"]
                        if not track_cover_path and shazam_res.get("cover_url"):
                            track_cover_path = _download_cd_cover(shazam_res["cover_url"])
                        # Re-check library for duplicate with newly identified title & artist
                        if existing_track_id is None:
                            with Session(engine) as recheck_session:
                                rematched = find_best_existing_track(recheck_session, title, artist)
                                if rematched:
                                    existing_track_id = rematched[0].id
                                    existing_q = rematched[1]
                except Exception as shazam_err:
                    print(f"Shazam CD fallback skipped for '{title}': {shazam_err}")

            duration = fallback_duration
            try:
                audio = mutagen.File(str(output_path))
                if audio and audio.info and getattr(audio.info, "length", 0):
                    duration = round(float(audio.info.length), 2)
            except Exception:
                pass

            sync_metadata_to_file(
                str(output_path),
                title=title,
                artist=artist,
                album=track_album,
                cover_path=track_cover_path,
            )

            actual_q = analyze_audio_quality(str(output_path), actual_ext)

            with Session(engine) as db_session:
                if existing_track_id is not None:
                    existing_tr = db_session.get(Track, existing_track_id)
                else:
                    existing_tr = None

                if existing_tr and existing_q:
                    if is_quality_better(actual_q, existing_q):
                        upgraded = upgrade_existing_track_in_place(
                            session=db_session,
                            existing_track=existing_tr,
                            new_file_path=str(output_path),
                            new_file_format=actual_ext,
                            new_duration=duration,
                            new_cover_path=track_cover_path,
                            new_album=track_album,
                            new_genre=genre,
                        )
                        update_import_job(
                            job_id,
                            status="completed",
                            progress=100,
                            title=f"⬆️ {title} ({existing_q['label']} → {actual_q['label']})",
                            artist=artist,
                            track_id=upgraded.id,
                            cover_path=upgraded.cover_path or track_cover_path,
                        )
                    else:
                        try:
                            output_path.unlink(missing_ok=True)
                        except Exception:
                            pass
                        update_import_job(
                            job_id,
                            status="skipped",
                            progress=100,
                            title=title,
                            artist=artist,
                            track_id=existing_tr.id,
                            error=f"Bereits vorhanden in {existing_q['label']} (neu: {actual_q['label']})",
                        )
                else:
                    track = Track(
                        title=title,
                        artist=artist,
                        album=track_album,
                        genre=genre or "Unbekannt",
                        duration=duration,
                        file_path=str(output_path),
                        cover_path=track_cover_path,
                        file_format=actual_ext,
                        uploader_id=user_id,
                    )
                    db_session.add(track)
                    db_session.commit()
                    db_session.refresh(track)

                    update_import_job(
                        job_id,
                        status="completed",
                        progress=100,
                        title=title,
                        artist=artist,
                        track_id=track.id,
                        cover_path=track_cover_path,
                    )
        except Exception as e:
            print(f"CD rip failed for track '{title}' ({src_path}): {e}")
            update_import_job(job_id, status="error", error=str(e))


@router.get("/cd/detect")
def detect_cd_drives(
    lookup_metadata: bool = True,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_feature("cd_batch_rip")),
):
    """Detect inserted Audio CDs, fetch metadata via MusicBrainz, and compare against library quality."""
    from app.auth import is_superadmin
    from app.services.tenant_service import get_family_id
    if not is_superadmin(current_user):
        return {"discs": [], "encoders": {}}
    fid = get_family_id(current_user)
    discs = detect_audio_cds(lookup_metadata=lookup_metadata)
    encoders = get_available_encoders()

    for disc in discs:
        for tr in disc.get("tracks", []):
            match = find_best_existing_track(session, tr.get("title", ""), tr.get("artist"), family_id=fid)
            if match:
                existing_tr, existing_q = match
                tr["library_match"] = {
                    "track_id": existing_tr.id,
                    "title": existing_tr.title,
                    "artist": existing_tr.artist,
                    "quality": existing_q,
                }
            else:
                tr["library_match"] = None

    format_qualities = {
        fmt["id"]: estimate_target_format_quality(fmt["id"])
        for fmt in encoders.get("formats", [])
    }

    return {
        "discs": discs,
        "encoders": encoders,
        "format_qualities": format_qualities,
        "is_docker": bool(os.getenv("DOCKER_ENV")),
    }


@router.post("/cd/rip")
def start_cd_rip(
    payload: CDRipRequest,
    background_tasks: BackgroundTasks,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_feature("cd_batch_rip")),
):
    """Queue and start ripping selected tracks from an inserted Audio CD."""
    from app.auth import is_superadmin
    if not is_superadmin(current_user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="CD-Import ist nur lokal für den Instanz-Admin verfügbar.")
    if not payload.tracks:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Bitte mindestens einen Titel zum Importieren auswählen.",
        )

    validated_items = []
    job_ids = []

    for tr in payload.tracks:
        valid_path = _is_valid_cd_source_path(tr.source_path)
        if not valid_path:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Ungültiger CD-Track-Pfad oder CD nicht mehr eingelegt: {tr.source_path}",
            )

        job_id = uuid.uuid4().hex
        title = tr.title.strip() or f"Track {tr.track_number:02d}"
        artist = (tr.artist or payload.artist or "Unknown Artist").strip()

        job = ImportJob(
            id=job_id,
            user_id=current_user.id,
            url=f"cd://{payload.album}/{tr.track_number}",
            status="pending",
            progress=5,
            title=title,
            artist=artist,
            error=None,
        )
        session.add(job)
        job_ids.append(job_id)
        validated_items.append({
            "job_id": job_id,
            "track_number": tr.track_number,
            "source_path": str(valid_path),
            "title": title,
            "artist": artist,
            "duration": tr.duration,
        })

    session.commit()

    background_tasks.add_task(
        run_cd_rip_batch,
        validated_items,
        payload.album.strip() or "Audio CD",
        payload.artist.strip() or "Unknown Artist",
        payload.genre.strip() or "Unbekannt",
        payload.format,
        payload.cover_url,
        current_user.id,
    )

    return {
        "status": "started",
        "job_ids": job_ids,
        "count": len(job_ids),
        "message": f"CD-Import für {len(job_ids)} Titel gestartet!",
    }


@router.post("/cd/eject")
def eject_cd_drive(
    payload: CDEjectRequest,
    current_user: User = Depends(get_current_user),
):
    """Eject the currently inserted Audio CD."""
    from app.auth import is_superadmin
    if not is_superadmin(current_user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="CD-Steuerung ist nur lokal für den Instanz-Admin verfügbar.")
    ok, msg = eject_cd(payload.mount_path)
    if not ok:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=msg)
    return {"status": "ok", "message": msg}


@router.get("/cd/stream")
def stream_cd_track(
    path: str,
    current_user: User = Depends(get_current_user),
):
    """Stream an Audio-CD track directly in the browser (CD-Player mode) by transcoding to a cached preview M4A."""
    from app.auth import is_superadmin
    if not is_superadmin(current_user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="CD-Vorschau ist nur lokal für den Instanz-Admin verfügbar.")
    valid_path = _is_valid_cd_source_path(path)
    if not valid_path:
        raise HTTPException(status_code=404, detail="CD-Track nicht gefunden oder CD ausgeworfen.")

    import hashlib
    preview_dir = Path(tempfile.gettempdir()) / "miamusica_cd_player"
    preview_dir.mkdir(parents=True, exist_ok=True)
    st = valid_path.stat()
    key = hashlib.sha1(f"{valid_path}:{st.st_size}:{st.st_mtime_ns}".encode("utf-8")).hexdigest()[:16]
    target_ext = "m4a" if (shutil.which("afconvert") or shutil.which("ffmpeg")) else "wav"
    cached_file = preview_dir / f"{key}.{target_ext}"

    if not cached_file.exists():
        # Evict oldest cached previews (keep max 20)
        try:
            existing_previews = sorted(preview_dir.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True)
            for old_p in existing_previews[20:]:
                old_p.unlink(missing_ok=True)
        except Exception:
            pass
        convert_audio_file(valid_path, cached_file, target_ext)

    media_type = "audio/mp4" if target_ext == "m4a" else "audio/wav"
    return FileResponse(str(cached_file), media_type=media_type)

