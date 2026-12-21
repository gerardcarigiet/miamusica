import json
import re
import time
from typing import Any, Dict, List, Optional, Set

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlmodel import Session, select

from app.auth import get_current_user
from app.database import get_session
from app.models import Track, User
from app.services.tenant_service import get_family_id

router = APIRouter()

_ALLOWED_EQ_PRESETS = {"flat", "bass", "pop", "rock", "classic", "vocal", "electronic", "custom"}
_ALLOWED_LIBRARY_PLAY_MODES = {"favorites_random", "all_random", "similar", "list"}


class UserAudioPrefsPayload(BaseModel):
    eq_enabled: Optional[bool] = None
    eq_preset: Optional[str] = None
    eq_bands: Optional[List[float]] = None
    normalize_volume: Optional[bool] = None
    library_play_mode: Optional[str] = None
    crossfade_duration: Optional[int] = None
    is_dj_enabled: Optional[bool] = None
    dj_frequency: Optional[int] = None
    skin: Optional[str] = None
    discover_view: Optional[str] = None


class PlaybackHandoffPayload(BaseModel):
    track_id: int
    position: float = 0.0
    queue_ids: List[int] = []
    queue_index: int = 0
    is_playing: bool = False
    device_id: str
    device_label: str = "Gerät"


def _sanitize_ident(val: Any, max_len: int = 32) -> Optional[str]:
    if not isinstance(val, str):
        return None
    clean = re.sub(r"[^a-zA-Z0-9_-]", "", val.strip())[:max_len]
    return clean or None


def _sanitize_audio_prefs(raw: dict, existing: Optional[dict] = None) -> dict:
    base = existing if isinstance(existing, dict) else {}
    merged = {**base, **{k: v for k, v in raw.items() if v is not None}}

    preset = str(merged.get("eq_preset") or "flat").strip().lower()
    if preset not in _ALLOWED_EQ_PRESETS:
        preset = "flat"
    raw_bands = merged.get("eq_bands")
    bands: List[float] = []
    if isinstance(raw_bands, list) and len(raw_bands) == 5:
        for v in raw_bands:
            try:
                bands.append(round(max(-12.0, min(12.0, float(v))), 1))
            except (TypeError, ValueError):
                bands.append(0.0)
    else:
        bands = [0.0, 0.0, 0.0, 0.0, 0.0]

    play_mode = str(merged.get("library_play_mode") or "favorites_random").strip().lower()
    if play_mode not in _ALLOWED_LIBRARY_PLAY_MODES:
        play_mode = "favorites_random"

    try:
        crossfade = max(0, min(12, int(merged.get("crossfade_duration", 4))))
    except (TypeError, ValueError):
        crossfade = 4

    try:
        dj_freq = max(1, min(10, int(merged.get("dj_frequency", 3))))
    except (TypeError, ValueError):
        dj_freq = 3

    result: Dict[str, Any] = {
        "eq_enabled": bool(merged.get("eq_enabled", False)),
        "eq_preset": preset,
        "eq_bands": bands,
        "normalize_volume": bool(merged.get("normalize_volume", False)),
        "library_play_mode": play_mode,
        "crossfade_duration": crossfade,
        "is_dj_enabled": bool(merged.get("is_dj_enabled", True)),
        "dj_frequency": dj_freq,
        "skin": _sanitize_ident(merged.get("skin")),
        "discover_view": _sanitize_ident(merged.get("discover_view")),
    }
    if isinstance(base.get("handoff"), dict):
        result["handoff"] = base["handoff"]
    return result


def _public_audio_prefs(sanitized: dict) -> dict:
    return {k: v for k, v in sanitized.items() if k != "handoff"}


@router.get("/audio-prefs")
def get_user_audio_prefs(
    current_user: User = Depends(get_current_user),
):
    """Returns strictly per-user Equalizer, ReplayGain & Cloud UI/Player preferences."""
    try:
        parsed = json.loads(current_user.audio_prefs_json or "{}")
        if not isinstance(parsed, dict):
            parsed = {}
    except Exception:
        parsed = {}
    return _public_audio_prefs(_sanitize_audio_prefs(parsed))


@router.put("/audio-prefs")
def update_user_audio_prefs(
    payload: UserAudioPrefsPayload,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Saves Equalizer, ReplayGain & Cloud UI/Player preferences strictly for the authenticated user."""
    user = session.get(User, current_user.id)
    if not user:
        raise HTTPException(status_code=404, detail="Benutzer nicht gefunden.")
    try:
        existing = json.loads(user.audio_prefs_json or "{}")
        if not isinstance(existing, dict):
            existing = {}
    except Exception:
        existing = {}
    clean = _sanitize_audio_prefs(payload.model_dump(exclude_none=True), existing=existing)
    user.audio_prefs_json = json.dumps(clean)
    session.add(user)
    session.commit()
    return _public_audio_prefs(clean)


@router.get("/handoff")
def get_playback_handoff(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Returns the latest cross-device playback checkpoint (iCloud-style Continue Listening)."""
    try:
        parsed = json.loads(current_user.audio_prefs_json or "{}")
        handoff = parsed.get("handoff") if isinstance(parsed, dict) else None
    except Exception:
        handoff = None
    if not isinstance(handoff, dict):
        return {"handoff": None}

    updated_at = int(handoff.get("updated_at") or 0)
    now_ms = int(time.time() * 1000)
    # Expire stale handoff checkpoints after 24 hours
    if updated_at <= 0 or (now_ms - updated_at) > 24 * 60 * 60 * 1000:
        return {"handoff": None}

    fid = get_family_id(current_user)
    track_id = handoff.get("track_id")
    if not isinstance(track_id, int):
        return {"handoff": None}
    track = session.get(Track, track_id)
    if not track or int(getattr(track, "family_id", 1) or 1) != fid:
        return {"handoff": None}

    raw_q_ids = handoff.get("queue_ids") if isinstance(handoff.get("queue_ids"), list) else []
    q_ids = [int(i) for i in raw_q_ids if isinstance(i, int)][:50]
    if track_id not in q_ids:
        q_ids = [track_id] + q_ids[:49]

    queue_rows = session.exec(
        select(Track).where(Track.family_id == fid, Track.id.in_(q_ids))
    ).all()
    by_id = {t.id: t for t in queue_rows if t.id is not None}
    ordered_queue = [by_id[tid] for tid in q_ids if tid in by_id]
    if not ordered_queue:
        ordered_queue = [track]

    return {
        "handoff": {
            "track": track,
            "queue": ordered_queue,
            "position": max(0.0, float(handoff.get("position") or 0.0)),
            "is_playing": bool(handoff.get("is_playing", False)),
            "device_id": str(handoff.get("device_id") or "")[:64],
            "device_label": str(handoff.get("device_label") or "Anderes Gerät")[:40],
            "updated_at": updated_at,
        }
    }


@router.put("/handoff")
def update_playback_handoff(
    payload: PlaybackHandoffPayload,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Stores a lightweight cross-device playback checkpoint for the authenticated user."""
    fid = get_family_id(current_user)
    track = session.get(Track, payload.track_id)
    if not track or int(getattr(track, "family_id", 1) or 1) != fid:
        raise HTTPException(status_code=404, detail="Titel nicht gefunden.")

    user = session.get(User, current_user.id)
    if not user:
        raise HTTPException(status_code=404, detail="Benutzer nicht gefunden.")

    try:
        existing = json.loads(user.audio_prefs_json or "{}")
        if not isinstance(existing, dict):
            existing = {}
    except Exception:
        existing = {}

    clean_q_ids: List[int] = []
    seen: Set[int] = set()
    for tid in payload.queue_ids[:50]:
        if isinstance(tid, int) and tid > 0 and tid < 998000 and tid not in seen:
            seen.add(tid)
            clean_q_ids.append(tid)
    if payload.track_id not in seen:
        clean_q_ids.insert(0, payload.track_id)

    snapshot = {
        "track_id": payload.track_id,
        "position": round(max(0.0, float(payload.position or 0.0)), 1),
        "queue_ids": clean_q_ids[:50],
        "queue_index": max(0, int(payload.queue_index or 0)),
        "is_playing": bool(payload.is_playing),
        "device_id": str(payload.device_id or "").strip()[:64],
        "device_label": str(payload.device_label or "Gerät").strip()[:40] or "Gerät",
        "updated_at": int(time.time() * 1000),
    }

    existing["handoff"] = snapshot
    user.audio_prefs_json = json.dumps(existing)
    session.add(user)
    session.commit()
    return {"ok": True, "updated_at": snapshot["updated_at"]}
