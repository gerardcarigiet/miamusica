import asyncio
import json
import os
import secrets
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel
from sqlmodel import Session, select

from app.auth import get_current_user
from app.database import COVERS_DIR, get_session
from app.models import CustomRadioStation, Track, User
from app.services.live_radio_service import live_radio_manager
from app.services.tenant_service import get_family_id

router = APIRouter(prefix="/api/custom-radios", tags=["custom-radios"])


def _try_optional_user(request: Request, session: Session) -> Optional[User]:
    try:
        return get_current_user(request, session)
    except HTTPException:
        return None


class CreateCustomRadioPayload(BaseModel):
    name: str
    description: str = ""
    seed_track_ids: List[int]
    variety: float = 0.35
    blocked_track_ids: List[int] = []
    blocked_artists: List[str] = []
    theme_keywords: str = ""
    theme_strict: bool = False


class UpdateCustomRadioPayload(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    seed_track_ids: Optional[List[int]] = None
    variety: Optional[float] = None
    blocked_track_ids: Optional[List[int]] = None
    blocked_artists: Optional[List[str]] = None
    theme_keywords: Optional[str] = None
    theme_strict: Optional[bool] = None


class StationFeedbackPayload(BaseModel):
    action: str  # "block_track" | "unblock_track" | "block_artist" | "unblock_artist" | "promote_seed"
    track_id: Optional[int] = None
    artist: Optional[str] = None


def _parse_int_json(raw: Optional[str]) -> List[int]:
    try:
        parsed = json.loads(raw or "[]")
        if isinstance(parsed, list):
            return list(dict.fromkeys(int(x) for x in parsed if str(x).isdigit() and int(x) > 0))
    except Exception:
        pass
    return []


def _parse_str_json(raw: Optional[str]) -> List[str]:
    try:
        parsed = json.loads(raw or "[]")
        if isinstance(parsed, list):
            seen = set()
            out = []
            for x in parsed:
                s = str(x).strip()
                if s and s.lower() not in seen:
                    seen.add(s.lower())
                    out.append(s)
            return out
    except Exception:
        pass
    return []


def _serialize_station(station: CustomRadioStation, session: Session) -> dict:
    seed_ids = _parse_int_json(station.seed_track_ids_json)
    blocked_ids = _parse_int_json(getattr(station, "blocked_track_ids_json", "[]"))
    blocked_artists = _parse_str_json(getattr(station, "blocked_artists_json", "[]"))

    st_fid = int(getattr(station, "family_id", 1) or 1)
    lookup_ids = list(dict.fromkeys(seed_ids + blocked_ids))
    by_id = {}
    if lookup_ids:
        rows = session.exec(select(Track).where(Track.id.in_(lookup_ids), Track.family_id == st_fid)).all()
        by_id = {t.id: t for t in rows}

    seed_tracks = []
    for sid in seed_ids:
        t = by_id.get(sid)
        if t:
            seed_tracks.append(
                {
                    "id": t.id,
                    "title": t.title,
                    "artist": t.artist,
                    "cover_path": t.cover_path,
                }
            )

    blocked_tracks = []
    for bid in blocked_ids:
        t = by_id.get(bid)
        if t:
            blocked_tracks.append(
                {
                    "id": t.id,
                    "title": t.title,
                    "artist": t.artist,
                }
            )

    schedule = live_radio_manager.get_schedule(station.id or 0)
    now_playing = schedule.get_now_playing(station)
    listener_count = live_radio_manager.get_listener_count(station.id or 0)

    return {
        "id": station.id,
        "name": station.name,
        "description": station.description,
        "variety": station.variety,
        "seed_track_ids": seed_ids,
        "seed_tracks": seed_tracks,
        "blocked_track_ids": blocked_ids,
        "blocked_tracks": blocked_tracks,
        "blocked_artists": blocked_artists,
        "theme_keywords": getattr(station, "theme_keywords", "") or "",
        "theme_strict": bool(getattr(station, "theme_strict", False)),
        "stream_token": station.stream_token,
        "stream_path": f"/api/custom-radios/{station.id}/stream.mp3?token={station.stream_token}",
        "listener_count": listener_count,
        "now_playing": now_playing["current"],
        "upcoming": now_playing["upcoming"],
        "created_by_user_id": station.created_by_user_id,
        "created_by_username": station.created_by_username,
        "created_at": station.created_at.isoformat() if station.created_at else None,
    }


@router.get("")
def list_custom_radios(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    fid = get_family_id(current_user)
    stations = session.exec(
        select(CustomRadioStation)
        .where(CustomRadioStation.family_id == fid)
        .order_by(CustomRadioStation.created_at.desc())
    ).all()
    return [_serialize_station(st, session) for st in stations]


@router.post("")
def create_custom_radio(
    payload: CreateCustomRadioPayload,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    name = (payload.name or "").strip()
    if not name or len(name) < 2:
        raise HTTPException(status_code=400, detail="Bitte einen Sendernamen eingeben (mind. 2 Zeichen).")
    if len(name) > 80:
        raise HTTPException(status_code=400, detail="Sendername darf maximal 80 Zeichen lang sein.")

    clean_ids = list(dict.fromkeys(int(i) for i in (payload.seed_track_ids or []) if int(i) > 0))[:50]
    if len(clean_ids) < 1:
        raise HTTPException(status_code=400, detail="Bitte mindestens 1 Seed-Song (empfohlen: 5–10) auswählen.")

    fid = get_family_id(current_user)
    # Only allow seed tracks belonging to the user's family
    owned_tracks = session.exec(
        select(Track.id).where(Track.id.in_(clean_ids), Track.family_id == fid)
    ).all()
    if owned_tracks:
        owned_set = set(owned_tracks)
        clean_ids = [i for i in clean_ids if i in owned_set]
    elif clean_ids:
        # Check if any of the requested IDs belong to another family
        foreign = session.exec(select(Track.id).where(Track.id.in_(clean_ids))).first()
        if foreign is not None:
            raise HTTPException(status_code=404, detail="Seed-Songs nicht gefunden.")

    clean_blocked_ids = list(dict.fromkeys(int(i) for i in (payload.blocked_track_ids or []) if int(i) > 0))[:500]
    clean_blocked_artists = _parse_str_json(json.dumps(payload.blocked_artists or []))[:100]
    variety = max(0.0, min(1.0, float(payload.variety)))
    station = CustomRadioStation(
        family_id=fid,
        name=name,
        description=(payload.description or "").strip()[:240],
        seed_track_ids_json=json.dumps(clean_ids),
        blocked_track_ids_json=json.dumps(clean_blocked_ids),
        blocked_artists_json=json.dumps(clean_blocked_artists),
        theme_keywords=(payload.theme_keywords or "").strip()[:300],
        theme_strict=bool(payload.theme_strict),
        variety=variety,
        stream_token=secrets.token_urlsafe(18),
        created_by_user_id=current_user.id,
        created_by_username=current_user.username,
    )
    session.add(station)
    session.commit()
    session.refresh(station)

    return _serialize_station(station, session)


@router.patch("/{station_id}")
def update_custom_radio(
    station_id: int,
    payload: UpdateCustomRadioPayload,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    station = session.get(CustomRadioStation, station_id)
    if not station or int(getattr(station, "family_id", 1) or 1) != get_family_id(current_user):
        raise HTTPException(status_code=404, detail="Sender nicht gefunden.")
    if current_user.role != "admin" and station.created_by_user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Keine Berechtigung zum Bearbeiten.")

    if payload.name is not None:
        name = payload.name.strip()
        if not name or len(name) < 2:
            raise HTTPException(status_code=400, detail="Bitte einen Sendernamen eingeben (mind. 2 Zeichen).")
        if len(name) > 80:
            raise HTTPException(status_code=400, detail="Sendername darf maximal 80 Zeichen lang sein.")
        station.name = name

    if payload.description is not None:
        station.description = payload.description.strip()[:240]

    if payload.variety is not None:
        station.variety = max(0.0, min(1.0, float(payload.variety)))

    if payload.seed_track_ids is not None:
        raw_ids = list(dict.fromkeys(int(i) for i in payload.seed_track_ids if int(i) > 0))[:50]
        clean_ids = [
            tid for tid in session.exec(
                select(Track.id).where(Track.id.in_(raw_ids), Track.family_id == int(getattr(station, "family_id", 1) or 1))
            ).all()
        ] if raw_ids else []
        if len(clean_ids) < 1:
            raise HTTPException(status_code=400, detail="Bitte mindestens 1 Seed-Song behalten.")
        station.seed_track_ids_json = json.dumps(clean_ids)

    if payload.blocked_track_ids is not None:
        raw_blocked = list(dict.fromkeys(int(i) for i in payload.blocked_track_ids if int(i) > 0))[:500]
        clean_blocked = [
            tid for tid in session.exec(
                select(Track.id).where(Track.id.in_(raw_blocked), Track.family_id == int(getattr(station, "family_id", 1) or 1))
            ).all()
        ] if raw_blocked else []
        station.blocked_track_ids_json = json.dumps(clean_blocked)

    if payload.blocked_artists is not None:
        clean_artists = _parse_str_json(json.dumps(payload.blocked_artists))[:100]
        station.blocked_artists_json = json.dumps(clean_artists)

    if payload.theme_keywords is not None:
        station.theme_keywords = payload.theme_keywords.strip()[:300]

    if payload.theme_strict is not None:
        station.theme_strict = bool(payload.theme_strict)

    session.add(station)
    session.commit()
    session.refresh(station)

    live_radio_manager.refresh_station(station_id)
    return _serialize_station(station, session)


@router.post("/{station_id}/feedback")
def train_custom_radio(
    station_id: int,
    payload: StationFeedbackPayload,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Train a 24/7 station by blocking tracks/artists or promoting matching tracks as seeds."""
    fid = get_family_id(current_user)
    station = session.get(CustomRadioStation, station_id)
    if not station or int(getattr(station, "family_id", 1) or 1) != fid:
        raise HTTPException(status_code=404, detail="Sender nicht gefunden.")
    if current_user.role != "admin" and station.created_by_user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Keine Berechtigung zum Trainieren dieses Senders.")

    action = (payload.action or "").strip().lower()
    seed_ids = _parse_int_json(station.seed_track_ids_json)
    blocked_ids = _parse_int_json(getattr(station, "blocked_track_ids_json", "[]"))
    blocked_artists = _parse_str_json(getattr(station, "blocked_artists_json", "[]"))

    drop_track_ids = None
    drop_artists = None

    if action == "block_track":
        tid = int(payload.track_id or 0)
        if tid <= 0:
            raise HTTPException(status_code=400, detail="Ungültige Track-ID.")
        if tid not in blocked_ids:
            blocked_ids = ([tid] + blocked_ids)[:500]
        if tid in seed_ids and len(seed_ids) > 1:
            seed_ids = [s for s in seed_ids if s != tid]
        drop_track_ids = {tid}
    elif action == "unblock_track":
        tid = int(payload.track_id or 0)
        blocked_ids = [b for b in blocked_ids if b != tid]
    elif action == "block_artist":
        art = (payload.artist or "").strip()
        if not art:
            raise HTTPException(status_code=400, detail="Ungültiger Künstlername.")
        if art.lower() not in {a.lower() for a in blocked_artists}:
            blocked_artists = ([art] + blocked_artists)[:100]
        drop_artists = {art.lower()}
    elif action == "unblock_artist":
        art = (payload.artist or "").strip().lower()
        blocked_artists = [a for a in blocked_artists if a.lower() != art]
    elif action == "promote_seed":
        tid = int(payload.track_id or 0)
        if tid <= 0:
            raise HTTPException(status_code=400, detail="Ungültige Track-ID.")
        tr = session.get(Track, tid)
        if not tr or int(getattr(tr, "family_id", 1) or 1) != fid:
            raise HTTPException(status_code=404, detail="Track nicht gefunden.")
        if tid not in seed_ids:
            seed_ids = (seed_ids + [tid])[:50]
        blocked_ids = [b for b in blocked_ids if b != tid]
    else:
        raise HTTPException(status_code=400, detail="Unbekannte Trainings-Aktion.")

    station.seed_track_ids_json = json.dumps(seed_ids)
    station.blocked_track_ids_json = json.dumps(blocked_ids)
    station.blocked_artists_json = json.dumps(blocked_artists)
    session.add(station)
    session.commit()
    session.refresh(station)

    live_radio_manager.refresh_station(
        station_id,
        drop_track_ids=drop_track_ids,
        drop_artists=drop_artists,
    )
    return _serialize_station(station, session)


@router.delete("/{station_id}")
def delete_custom_radio(
    station_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    station = session.get(CustomRadioStation, station_id)
    if not station or int(getattr(station, "family_id", 1) or 1) != get_family_id(current_user):
        raise HTTPException(status_code=404, detail="Sender nicht gefunden.")
    if current_user.role != "admin" and station.created_by_user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Keine Berechtigung zum Löschen.")

    live_radio_manager.remove_station(station_id)
    session.delete(station)
    session.commit()
    return {"ok": True}


from app.security import SlidingWindowRateLimiter, get_real_client_ip

_RADIO_TOKEN_FAIL_LIMITER = SlidingWindowRateLimiter(max_attempts=25, window_seconds=300)


@router.get("/{station_id}/now-playing")
def get_station_now_playing(
    station_id: int,
    request: Request,
    token: Optional[str] = Query(default=None),
    session: Session = Depends(get_session),
):
    client_ip = get_real_client_ip(request)
    if _RADIO_TOKEN_FAIL_LIMITER.is_limited(f"radio_fail:{client_ip}"):
        raise HTTPException(status_code=429, detail="Zu viele Anfragen. Bitte später erneut versuchen.")
    station = session.get(CustomRadioStation, station_id)
    if not station:
        _RADIO_TOKEN_FAIL_LIMITER.record(f"radio_fail:{client_ip}")
        raise HTTPException(status_code=404, detail="Sender nicht gefunden.")

    token_ok = bool(token and secrets.compare_digest(token, station.stream_token))
    if not token_ok:
        opt_user = _try_optional_user(request, session)
        if not opt_user:
            _RADIO_TOKEN_FAIL_LIMITER.record(f"radio_fail:{client_ip}")
            raise HTTPException(status_code=401, detail="Nicht autorisiert.")
        if int(getattr(station, "family_id", 1) or 1) != get_family_id(opt_user):
            raise HTTPException(status_code=404, detail="Sender nicht gefunden.")

    schedule = live_radio_manager.get_schedule(station_id)
    np = schedule.get_now_playing(station)
    return {
        "station_id": station.id,
        "station_name": station.name,
        "listener_count": live_radio_manager.get_listener_count(station_id),
        "now_playing": np["current"],
        "upcoming": np["upcoming"],
    }


@router.get("/{station_id}/cover/{filename}")
def get_custom_radio_cover(
    station_id: int,
    filename: str,
    request: Request,
    token: Optional[str] = Query(default=None),
    session: Session = Depends(get_session),
):
    """
    Token-protected cover image endpoint for login-free 24/7 signage/kiosk displays.
    Requires either the station's valid stream_token or an authenticated user session.
    """
    station = session.get(CustomRadioStation, station_id)
    if not station:
        raise HTTPException(status_code=404, detail="Sender nicht gefunden.")

    token_ok = bool(token and secrets.compare_digest(token, station.stream_token))
    if not token_ok:
        opt_user = _try_optional_user(request, session)
        if not opt_user:
            raise HTTPException(status_code=401, detail="Ungültiger oder fehlender Stream-Token.")
        if int(getattr(station, "family_id", 1) or 1) != get_family_id(opt_user):
            raise HTTPException(status_code=404, detail="Sender nicht gefunden.")

    from app.security import is_within_directory
    clean_filename = os.path.basename(filename)
    cover_file = (COVERS_DIR / clean_filename).resolve()
    if not is_within_directory(cover_file, COVERS_DIR) or not cover_file.is_file():
        raise HTTPException(status_code=404, detail="Cover nicht gefunden.")

    st_fid = int(getattr(station, "family_id", 1) or 1)
    api_cover_path = f"/api/covers/{clean_filename}"
    raw_cover_path = f"/covers/{clean_filename}"
    owns_cover = session.exec(
        select(Track.id).where(
            Track.family_id == st_fid,
            (Track.cover_path == api_cover_path) | (Track.cover_path == raw_cover_path) | (Track.cover_path == clean_filename),
        ).limit(1)
    ).first()
    if not owns_cover:
        raise HTTPException(status_code=404, detail="Cover nicht gefunden.")

    return FileResponse(
        path=cover_file,
        headers={"Cache-Control": "private, max-age=86400"},
    )


@router.get("/{station_id}/stream.mp3")
async def stream_custom_radio_mp3(
    station_id: int,
    request: Request,
    token: Optional[str] = Query(default=None),
    session: Session = Depends(get_session),
):
    """
    Real 24/7 synchronized MP3 livestream (192 kbps).
    Works in MiaMusica Web/Mobile/Desktop AND external devices (Sonos, VLC, Internet Radios)
    using the private ?token=... query parameter.
    """
    station = session.get(CustomRadioStation, station_id)
    if not station:
        raise HTTPException(status_code=404, detail="Sender nicht gefunden.")

    token_ok = bool(token and secrets.compare_digest(token, station.stream_token))
    if not token_ok:
        opt_user = _try_optional_user(request, session)
        if not opt_user:
            raise HTTPException(status_code=401, detail="Ungültiger oder fehlender Stream-Token.")
        if int(getattr(station, "family_id", 1) or 1) != get_family_id(opt_user):
            raise HTTPException(status_code=404, detail="Sender nicht gefunden.")

    broadcaster = live_radio_manager.get_broadcaster(station_id)
    queue = broadcaster.subscribe()

    async def mp3_generator():
        try:
            while True:
                if await request.is_disconnected():
                    break
                try:
                    chunk = await asyncio.wait_for(queue.get(), timeout=15.0)
                except asyncio.TimeoutError:
                    continue
                if chunk is None:
                    break
                yield chunk
        except asyncio.CancelledError:
            pass
        finally:
            broadcaster.unsubscribe(queue)

    safe_icy_name = station.name.replace("\r", "").replace("\n", "")
    headers = {
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        "Pragma": "no-cache",
        "Connection": "keep-alive",
        "X-Accel-Buffering": "no",
        "icy-name": safe_icy_name,
        "icy-br": "192",
    }
    return StreamingResponse(mp3_generator(), media_type="audio/mpeg", headers=headers)
