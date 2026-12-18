import random
import threading
import time
from collections import deque
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlmodel import Session, select

from app.auth import get_current_user
from app.database import get_session
from app.models import Track, User
from app.services.tenant_service import get_family_id

router = APIRouter(prefix="/api/jukebox", tags=["jukebox"])

_EVENTS_LOCK = threading.Lock()
_COIN_EVENTS: dict[int, deque] = {}
_NEXT_EVENT_ID = 1

MAX_COIN_IMAGE_CHARS = 90_000  # ~65 KB base64 circular thumbnail


class CoinDropPayload(BaseModel):
    coin_image_data_url: Optional[str] = None
    track_id: Optional[int] = None


def _sanitize_coin_data_url(raw: Optional[str]) -> Optional[str]:
    if not raw or not isinstance(raw, str):
        return None
    clean = raw.strip()
    if len(clean) > MAX_COIN_IMAGE_CHARS:
        return None
    if clean.startswith(("data:image/jpeg;base64,", "data:image/png;base64,", "data:image/webp;base64,")):
        return clean
    return None


@router.post("/coin-drop")
def drop_jukebox_coin(
    payload: CoinDropPayload,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Receives a real coin photo (or virtual coin) from Mobile/Web and queues a song for the Desktop Wurlitzer."""
    global _NEXT_EVENT_ID
    fid = get_family_id(current_user)

    chosen_track: Optional[Track] = None
    if payload.track_id is not None:
        cand = session.get(Track, payload.track_id)
        if cand and int(getattr(cand, "family_id", 1) or 1) == fid:
            chosen_track = cand

    if chosen_track is None:
        candidates = session.exec(select(Track).where(Track.family_id == fid)).all()
        eligible = [t for t in candidates if not t.exclude_from_shuffle] or candidates
        if eligible:
            chosen_track = random.choice(eligible)

    if chosen_track is None:
        raise HTTPException(status_code=400, detail="Keine Titel in der Mediathek vorhanden.")

    coin_img = _sanitize_coin_data_url(payload.coin_image_data_url)

    with _EVENTS_LOCK:
        ev_id = _NEXT_EVENT_ID
        _NEXT_EVENT_ID += 1
        event = {
            "id": ev_id,
            "username": current_user.username,
            "coin_image_data_url": coin_img,
            "track": {
                "id": chosen_track.id,
                "title": chosen_track.title,
                "artist": chosen_track.artist,
                "album": chosen_track.album,
                "duration": chosen_track.duration,
                "file_path": chosen_track.file_path,
                "cover_path": chosen_track.cover_path,
                "file_format": chosen_track.file_format,
                "created_at": chosen_track.created_at.isoformat() if chosen_track.created_at else "",
            },
            "created_at": time.time(),
        }
        _COIN_EVENTS.setdefault(fid, deque(maxlen=40)).append(event)

    return {"ok": True, "event": event}


@router.get("/coin-events")
def poll_coin_events(
    since_id: int = Query(default=0, ge=0),
    init: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
):
    """Polled by the Desktop Wurlitzer Jukebox to animate incoming coins & queue songs live."""
    fid = get_family_id(current_user)
    with _EVENTS_LOCK:
        latest_id = _NEXT_EVENT_ID - 1
        if init:
            # First poll: establish baseline so old coins don't replay on page load
            return {"latest_id": latest_id, "events": []}
        fresh = [ev for ev in _COIN_EVENTS.get(fid, ()) if ev["id"] > since_id]
        return {"latest_id": latest_id, "events": fresh}
