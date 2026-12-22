import json
import mimetypes
import os
import secrets
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, List, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from fastapi.responses import FileResponse, RedirectResponse
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from app.auth import get_current_user
from app.database import AUDIO_DIR, COVERS_DIR, get_session
from app.models import Playlist, PlaylistItem, Track, TvDevice, User
from app.security import is_within_directory
from app.services.storage_service import storage_backend
from app.services.tenant_service import get_family_id

router = APIRouter(prefix="/api/tv", tags=["tv-devices"])

PAIRING_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
PAIRING_TTL_MINUTES = 15
ONLINE_WINDOW_SECONDS = 25


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _generate_pairing_code(session: Session) -> str:
    for _ in range(25):
        raw = "".join(secrets.choice(PAIRING_ALPHABET) for _ in range(6))
        existing = session.exec(select(TvDevice).where(TvDevice.pairing_code == raw)).first()
        if not existing:
            return raw
    raise HTTPException(status_code=503, detail="Konnte keinen eindeutigen Koppelungscode erzeugen.")


def _normalize_code(code: str) -> str:
    return "".join(ch for ch in (code or "").upper() if ch.isalnum())


def _resolve_tv_device(
    session: Session,
    tv_token: Optional[str],
    x_tv_token: Optional[str] = None,
) -> TvDevice:
    token = (x_tv_token or tv_token or "").strip()
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="TV-Token fehlt.")
    device = session.exec(
        select(TvDevice).where(
            TvDevice.device_token == token,
            TvDevice.status == "paired",
        )
    ).first()
    if not device or not device.family_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="TV-Gerät nicht gekoppelt oder widerrufen.")
    return device


def _serialize_track_for_tv(track: Track) -> dict[str, Any]:
    cover_name: Optional[str] = None
    if track.cover_path:
        clean = track.cover_path.split("?")[0].strip()
        cover_name = clean.split("/")[-1] if clean else None
    return {
        "id": track.id,
        "title": track.title or "Unbekannter Titel",
        "artist": track.artist or "Unbekannter Interpret",
        "album": track.album or "",
        "duration": track.duration or 0,
        "cover_filename": cover_name,
    }


# ---------------------------------------------------------------------------
# 1. Unauthenticated TV Receiver Pairing Flow (OptiSigns-style)
# ---------------------------------------------------------------------------

@router.post("/register")
def register_tv_pairing(session: Session = Depends(get_session)):
    """Create a fresh 6-char pairing code + secret for an unpaired Fire TV / Smart TV screen."""
    # Purge expired pending pairing sessions
    cutoff = _utcnow() - timedelta(minutes=PAIRING_TTL_MINUTES)
    stale_rows = session.exec(select(TvDevice).where(TvDevice.status == "pending")).all()
    for row in stale_rows:
        created = _as_utc(row.created_at)
        if created and created < cutoff:
            session.delete(row)

    code = _generate_pairing_code(session)
    poll_secret = secrets.token_urlsafe(24)
    device = TvDevice(
        pairing_code=code,
        poll_secret=poll_secret,
        status="pending",
        created_at=_utcnow(),
    )
    session.add(device)
    session.commit()
    session.refresh(device)

    return {
        "code": device.pairing_code,
        "display_code": f"{device.pairing_code[:3]}-{device.pairing_code[3:]}",
        "poll_secret": poll_secret,
        "expires_in_seconds": PAIRING_TTL_MINUTES * 60,
    }


@router.get("/poll")
def poll_tv_pairing(
    code: str = Query(...),
    secret: str = Query(...),
    session: Session = Depends(get_session),
):
    """TV polls with its pairing code + secret until a family member pairs it."""
    norm_code = _normalize_code(code)
    device = session.exec(select(TvDevice).where(TvDevice.pairing_code == norm_code)).first()
    if not device or not secrets.compare_digest(device.poll_secret or "", secret or ""):
        raise HTTPException(status_code=404, detail="Koppelungscode ungültig oder abgelaufen.")

    if device.status == "pending":
        created = _as_utc(device.created_at)
        if created and created < _utcnow() - timedelta(minutes=PAIRING_TTL_MINUTES):
            session.delete(device)
            session.commit()
            raise HTTPException(status_code=410, detail="Koppelungscode abgelaufen. Bitte neu laden.")
        return {"status": "pending"}

    if device.status == "paired" and device.device_token:
        # Clear poll_secret once claimed so it cannot be re-polled later
        token = device.device_token
        device.poll_secret = ""
        device.last_seen_at = _utcnow()
        session.add(device)
        session.commit()
        return {
            "status": "paired",
            "device_id": device.id,
            "name": device.name,
            "device_token": token,
        }

    raise HTTPException(status_code=410, detail="Koppelung widerrufen.")


# ---------------------------------------------------------------------------
# 2. Authenticated Controller Endpoints (Phone / Desktop)
# ---------------------------------------------------------------------------

class PairTvRequest(BaseModel):
    code: str = Field(..., min_length=4, max_length=16)
    name: str = Field(default="Wohnzimmer TV", max_length=60)


@router.post("/pair")
def pair_tv_device(
    payload: PairTvRequest,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
):
    """Pair a pending TV code to the current user's family."""
    norm_code = _normalize_code(payload.code)
    device = session.exec(
        select(TvDevice).where(
            TvDevice.pairing_code == norm_code,
            TvDevice.status == "pending",
        )
    ).first()
    if not device:
        raise HTTPException(status_code=404, detail="Koppelungscode nicht gefunden oder bereits verwendet.")

    created = _as_utc(device.created_at)
    if created and created < _utcnow() - timedelta(minutes=PAIRING_TTL_MINUTES):
        session.delete(device)
        session.commit()
        raise HTTPException(status_code=410, detail="Koppelungscode ist abgelaufen. Bitte Code am TV erneuern.")

    family_id = get_family_id(current_user)
    clean_name = (payload.name or "Wohnzimmer TV").strip()[:60] or "Wohnzimmer TV"
    device.family_id = family_id
    device.paired_by_user_id = current_user.id
    device.name = clean_name
    device.device_token = secrets.token_urlsafe(32)
    device.status = "paired"
    device.paired_at = _utcnow()
    device.last_seen_at = _utcnow()
    session.add(device)
    session.commit()
    session.refresh(device)

    return {
        "id": device.id,
        "name": device.name,
        "status": device.status,
        "paired_at": device.paired_at.isoformat() if device.paired_at else None,
    }


@router.get("/devices")
def list_tv_devices(
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
):
    """List all paired TV / Fire TV screens belonging to the current family."""
    family_id = get_family_id(current_user)
    rows = session.exec(
        select(TvDevice).where(
            TvDevice.family_id == family_id,
            TvDevice.status == "paired",
        )
    ).all()

    now = _utcnow()
    result = []
    for d in rows:
        last_seen = _as_utc(d.last_seen_at)
        online = bool(last_seen and (now - last_seen).total_seconds() <= ONLINE_WINDOW_SECONDS)
        try:
            state = json.loads(d.current_state_json or "{}")
        except Exception:
            state = {}
        result.append(
            {
                "id": d.id,
                "name": d.name,
                "online": online,
                "last_seen_at": last_seen.isoformat() if last_seen else None,
                "paired_at": d.paired_at.isoformat() if d.paired_at else None,
                "state": state,
            }
        )
    return result


@router.delete("/devices/{device_id}")
def revoke_tv_device(
    device_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
):
    """Unpair and revoke a TV device token immediately."""
    family_id = get_family_id(current_user)
    device = session.exec(
        select(TvDevice).where(
            TvDevice.id == device_id,
            TvDevice.family_id == family_id,
        )
    ).first()
    if not device:
        raise HTTPException(status_code=404, detail="TV-Gerät nicht gefunden.")
    session.delete(device)
    session.commit()
    return {"ok": True}


class TvCommandRequest(BaseModel):
    action: str  # play_playlist | play_tracks | toggle_play | play | pause | next | prev | set_volume | set_visual
    playlist_id: Optional[int] = None
    track_ids: Optional[List[int]] = None
    start_index: int = 0
    volume: Optional[float] = None
    visual: Optional[str] = None  # world id or 'cover'


@router.post("/devices/{device_id}/command")
def send_tv_command(
    device_id: int,
    payload: TvCommandRequest,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
):
    """Send a remote playback or visual command from phone/desktop to a paired TV."""
    family_id = get_family_id(current_user)
    device = session.exec(
        select(TvDevice).where(
            TvDevice.id == device_id,
            TvDevice.family_id == family_id,
            TvDevice.status == "paired",
        )
    ).first()
    if not device:
        raise HTTPException(status_code=404, detail="TV-Gerät nicht gefunden.")

    allowed_actions = {
        "play_playlist",
        "play_tracks",
        "toggle_play",
        "play",
        "pause",
        "next",
        "prev",
        "set_volume",
        "set_visual",
    }
    if payload.action not in allowed_actions:
        raise HTTPException(status_code=400, detail="Unbekannter TV-Befehl.")

    cmd: dict[str, Any] = {
        "action": payload.action,
        "issued_at": _utcnow().isoformat(),
    }

    if payload.action == "play_playlist":
        if not payload.playlist_id:
            raise HTTPException(status_code=400, detail="playlist_id erforderlich.")
        playlist = session.exec(
            select(Playlist).where(
                Playlist.id == payload.playlist_id,
                Playlist.family_id == family_id,
            )
        ).first()
        if not playlist:
            raise HTTPException(status_code=404, detail="Playlist nicht gefunden.")
        pt_rows = session.exec(
            select(PlaylistItem)
            .where(PlaylistItem.playlist_id == playlist.id)
            .order_by(PlaylistItem.position, PlaylistItem.id)
        ).all()
        track_ids = [pt.track_id for pt in pt_rows]
        if not track_ids:
            raise HTTPException(status_code=400, detail="Playlist enthält keine Songs.")
        tracks = session.exec(
            select(Track).where(Track.id.in_(track_ids), Track.family_id == family_id)
        ).all()
        by_id = {t.id: t for t in tracks}
        ordered = [_serialize_track_for_tv(by_id[tid]) for tid in track_ids if tid in by_id]
        if not ordered:
            raise HTTPException(status_code=400, detail="Keine abspielbaren Songs gefunden.")
        cmd["playlist_name"] = playlist.name
        cmd["tracks"] = ordered[:200]
        cmd["start_index"] = max(0, min(payload.start_index, len(cmd["tracks"]) - 1))

    elif payload.action == "play_tracks":
        ids = (payload.track_ids or [])[:200]
        if not ids:
            raise HTTPException(status_code=400, detail="track_ids erforderlich.")
        tracks = session.exec(
            select(Track).where(Track.id.in_(ids), Track.family_id == family_id)
        ).all()
        by_id = {t.id: t for t in tracks}
        ordered = [_serialize_track_for_tv(by_id[tid]) for tid in ids if tid in by_id]
        if not ordered:
            raise HTTPException(status_code=404, detail="Keine gültigen Songs gefunden.")
        cmd["tracks"] = ordered
        cmd["start_index"] = max(0, min(payload.start_index, len(ordered) - 1))

    elif payload.action == "set_volume":
        vol = 0.8 if payload.volume is None else max(0.0, min(1.0, float(payload.volume)))
        cmd["volume"] = round(vol, 2)

    elif payload.action == "set_visual":
        cmd["visual"] = (payload.visual or "cover").strip()[:40]

    device.command_seq = (device.command_seq or 0) + 1
    cmd["seq"] = device.command_seq
    device.pending_command_json = json.dumps(cmd, ensure_ascii=False)
    session.add(device)
    session.commit()

    return {"ok": True, "command_seq": device.command_seq}


# ---------------------------------------------------------------------------
# 3. TV Receiver Heartbeat & Family-Scoped Media Streaming
# ---------------------------------------------------------------------------

class TvHeartbeatRequest(BaseModel):
    last_command_seq: int = 0
    is_playing: bool = False
    track_id: Optional[int] = None
    title: Optional[str] = None
    artist: Optional[str] = None
    visual: Optional[str] = None
    volume: Optional[float] = None


@router.post("/heartbeat")
def tv_heartbeat(
    payload: TvHeartbeatRequest,
    x_tv_token: Optional[str] = Header(default=None, alias="X-TV-Token"),
    session: Session = Depends(get_session),
):
    """TV receiver polls every ~2s to report state and pick up new remote commands."""
    device = _resolve_tv_device(session, None, x_tv_token)
    device.last_seen_at = _utcnow()
    device.current_state_json = json.dumps(
        {
            "is_playing": payload.is_playing,
            "track_id": payload.track_id,
            "title": payload.title,
            "artist": payload.artist,
            "visual": payload.visual,
            "volume": payload.volume,
        },
        ensure_ascii=False,
    )
    session.add(device)
    session.commit()

    command = None
    if (device.command_seq or 0) > payload.last_command_seq and device.pending_command_json:
        try:
            command = json.loads(device.pending_command_json)
        except Exception:
            command = None

    return {
        "ok": True,
        "device_id": device.id,
        "name": device.name,
        "command_seq": device.command_seq or 0,
        "command": command,
    }


@router.get("/stream/{track_id}")
def tv_stream_track(
    track_id: int,
    tv_token: Optional[str] = Query(default=None),
    x_tv_token: Optional[str] = Header(default=None, alias="X-TV-Token"),
    session: Session = Depends(get_session),
):
    """Stream a family-owned audio track directly to a paired TV receiver."""
    device = _resolve_tv_device(session, tv_token, x_tv_token)
    track = session.exec(
        select(Track).where(
            Track.id == track_id,
            Track.family_id == device.family_id,
        )
    ).first()
    if not track:
        raise HTTPException(status_code=404, detail="Track nicht gefunden.")

    if storage_backend.is_s3_uri(track.file_path):
        presigned = storage_backend.presigned_download_url(track.file_path, expires_in=3600)
        if not presigned:
            raise HTTPException(status_code=404, detail="Audio-Datei nicht verfügbar.")
        return RedirectResponse(url=presigned, status_code=307)

    file_path = Path(track.file_path)
    if not file_path.is_file() or not is_within_directory(file_path, AUDIO_DIR):
        raise HTTPException(status_code=404, detail="Audio-Datei nicht gefunden.")

    media_type, _ = mimetypes.guess_type(str(file_path))
    return FileResponse(
        path=str(file_path),
        media_type=media_type or "audio/mpeg",
        headers={"Accept-Ranges": "bytes", "Cache-Control": "private, max-age=300"},
    )


@router.get("/cover/{filename}")
def tv_get_cover(
    filename: str,
    tv_token: Optional[str] = Query(default=None),
    x_tv_token: Optional[str] = Header(default=None, alias="X-TV-Token"),
    session: Session = Depends(get_session),
):
    """Serve a cover image to a paired TV receiver (path-traversal safe)."""
    _resolve_tv_device(session, tv_token, x_tv_token)
    safe_name = os.path.basename(filename or "")
    if not safe_name or safe_name != filename:
        raise HTTPException(status_code=400, detail="Ungültiger Dateiname.")

    target = (COVERS_DIR / safe_name).resolve()
    if not is_within_directory(target, COVERS_DIR) or not target.is_file():
        raise HTTPException(status_code=404, detail="Cover nicht gefunden.")

    media_type, _ = mimetypes.guess_type(str(target))
    return FileResponse(
        path=str(target),
        media_type=media_type or "image/jpeg",
        headers={"Cache-Control": "private, max-age=3600"},
    )
