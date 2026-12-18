"""Privacy-First Opt-In Global Trends Hub routes (mounted under /api/extras)."""
import os
import re
import json
import time
import uuid
import random
import sqlite3
import asyncio
import requests
from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import List, Optional, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks, Query, Request, status
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlmodel import Session, select
from app.database import get_session, engine, AUDIO_DIR, COVERS_DIR, BACKUPS_DIR, DB_PATH
from app.models import Track, User, PlayEvent, PartyQueueItem, ImportJob, TrackMemory, FamilyTip, FeatureEvent, AppSetting, GlobalTrendPulse, GuestPartyPass, ShareLink, Playlist, PlaylistItem, TrackDislike, TrackLike, Favorite
from app.auth import get_current_user
from app.services.cd_ripper import get_available_encoders
from app.services.storage_service import storage_backend
from app.services.plan_service import get_user_plan_status, ALLOWED_FEATURE_EVENT_KEYS, require_feature
from app.services.tenant_service import get_family_id, serialize_family_summary
from app.services.enrichment_service import (
    is_generic_meta as _is_generic_meta,
    track_has_valid_cover as _track_has_valid_cover,
    save_cover_from_url as _save_cover_from_url,
    lookup_deezer_cover as _lookup_deezer_cover,
    lookup_itunes_cover as _lookup_itunes_cover,
    populate_missing_release_years,
    populate_track_order_and_album_artist,
)
from app.utils.quality import LOSSLESS_FORMATS, resolve_track_file_path
from app.utils.metadata import sync_metadata_to_file
from app.services.taste_service import (
    build_recent_mix,
    build_top_played_mix,
    build_unplayed_gems_mix,
    build_user_taste_profile,
    make_rotation_rng,
    recency_cooldown_factor,
    taste_affinity_score,
    weighted_diverse_sample,
)


router = APIRouter(tags=["extras"])

# --- Stage 2: Privacy-First Opt-In Global Trends Hub ---

class GlobalTrendSettingsRequest(BaseModel):
    opt_in: bool


class AnonymousPulseItem(BaseModel):
    kind: str  # "track" | "skin" | "radio"
    label: str
    sublabel: Optional[str] = ""
    count: int = 1


class AnonymousPulseBatch(BaseModel):
    items: List[AnonymousPulseItem]


def _is_global_trends_opted_in(session: Session) -> bool:
    row = session.get(AppSetting, "global_trends_opt_in")
    return bool(row and row.value.strip().lower() == "true")


def _upsert_global_pulses(session: Session, items: List[AnonymousPulseItem]) -> int:
    day_bucket = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    accepted = 0
    for item in items[:50]:
        kind = (item.kind or "").strip().lower()
        if kind not in ("track", "skin", "radio"):
            continue
        label = (item.label or "").strip()[:120]
        sublabel = (item.sublabel or "").strip()[:120]
        if not label:
            continue
        cnt = max(1, min(int(item.count or 1), 500))
        existing = session.exec(
            select(GlobalTrendPulse).where(
                GlobalTrendPulse.kind == kind,
                GlobalTrendPulse.label == label,
                GlobalTrendPulse.day_bucket == day_bucket,
            )
        ).first()
        if existing:
            existing.count = max(existing.count, cnt)
            existing.sublabel = sublabel or existing.sublabel
            existing.updated_at = datetime.now(timezone.utc)
            session.add(existing)
        else:
            session.add(
                GlobalTrendPulse(
                    kind=kind,
                    label=label,
                    sublabel=sublabel,
                    count=cnt,
                    day_bucket=day_bucket,
                )
            )
        accepted += 1
    session.commit()
    return accepted


_TRENDS_INGEST_LIMITER = None


def _get_trends_ingest_limiter():
    global _TRENDS_INGEST_LIMITER
    if _TRENDS_INGEST_LIMITER is None:
        from app.security import SlidingWindowRateLimiter
        _TRENDS_INGEST_LIMITER = SlidingWindowRateLimiter(max_attempts=30, window_seconds=3600)
    return _TRENDS_INGEST_LIMITER


@router.post("/global-trends/ingest")
def ingest_anonymous_global_trends(
    payload: AnonymousPulseBatch,
    request: Request,
    session: Session = Depends(get_session),
):
    """Receive strictly anonymous aggregate trend counters (token-protected & rate-limited)."""
    import hmac as _hmac
    from app.security import get_real_client_ip
    expected_token = (os.getenv("GLOBAL_TRENDS_INGEST_TOKEN") or "").strip()
    if not expected_token:
        raise HTTPException(status_code=503, detail="Global trends ingest is not enabled on this instance.")
    provided = (request.headers.get("x-trends-token") or "").strip()
    if not provided:
        auth_h = (request.headers.get("authorization") or "").strip()
        if auth_h.startswith("Bearer "):
            provided = auth_h[7:].strip()
    if not provided or not _hmac.compare_digest(provided, expected_token):
        raise HTTPException(status_code=401, detail="Invalid trends ingest token.")

    ip = get_real_client_ip(request)
    limiter = _get_trends_ingest_limiter()
    if limiter.is_limited(ip):
        raise HTTPException(status_code=429, detail="Too many trend ingest requests.")
    limiter.record(ip)

    accepted = _upsert_global_pulses(session, payload.items)
    return {"status": "ok", "accepted": accepted}


@router.get("/global-trends")
def get_global_trends(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Return 7-day Global Trends (tracks, skins, radios) + current instance opt-in status."""
    opt_in = _is_global_trends_opted_in(session)
    hub_url = (os.getenv("GLOBAL_TRENDS_HUB_URL") or "").strip().rstrip("/")

    # If pointing to an external central MiaMusica Trends Hub, fetch aggregated trends from there
    if hub_url:
        try:
            r = requests.get(f"{hub_url}/api/extras/global-trends/public", timeout=4)
            if r.status_code == 200:
                data = r.json()
                data["opt_in"] = opt_in
                return data
        except Exception:
            pass

    data = _build_local_global_trends(session)
    data["opt_in"] = opt_in
    return data


@router.get("/global-trends/public")
def get_global_trends_public(session: Session = Depends(get_session)):
    """Public read-only anonymous aggregate trends for federated MiaMusica instances."""
    return _build_local_global_trends(session)


def _build_local_global_trends(session: Session) -> Dict[str, Any]:
    cutoff = (datetime.now(timezone.utc) - timedelta(days=7)).strftime("%Y-%m-%d")
    rows = session.exec(
        select(GlobalTrendPulse).where(GlobalTrendPulse.day_bucket >= cutoff)
    ).all()

    tracks_agg: Counter = Counter()
    track_sub: Dict[str, str] = {}
    skins_agg: Counter = Counter()
    radios_agg: Counter = Counter()

    for r in rows:
        if r.kind == "track":
            tracks_agg[r.label] += r.count
            if r.sublabel:
                track_sub[r.label] = r.sublabel
        elif r.kind == "skin":
            skins_agg[r.label] += r.count
        elif r.kind == "radio":
            radios_agg[r.label] += r.count

    return {
        "window_days": 7,
        "top_tracks": [
            {"title": k, "artist": track_sub.get(k, ""), "plays": v}
            for k, v in tracks_agg.most_common(10)
        ],
        "top_skins": [
            {"skin": k, "uses": v}
            for k, v in skins_agg.most_common(6)
        ],
        "top_radios": [
            {"name": k, "plays": v}
            for k, v in radios_agg.most_common(6)
        ],
    }


@router.post("/global-trends/settings")
def update_global_trends_settings(
    payload: GlobalTrendSettingsRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Toggle anonymous Global Trends opt-in (superadmin only) and immediately sync if enabled."""
    from app.auth import is_superadmin
    if not is_superadmin(current_user):
        raise HTTPException(status_code=403, detail="Superadmin access required.")

    row = session.get(AppSetting, "global_trends_opt_in")
    val = "true" if payload.opt_in else "false"
    if row:
        row.value = val
        row.updated_at = datetime.now(timezone.utc)
        session.add(row)
    else:
        session.add(AppSetting(key="global_trends_opt_in", value=val))
    session.commit()

    synced = 0
    if payload.opt_in:
        synced = _sync_local_anonymous_pulse(session)

    return {"status": "ok", "opt_in": payload.opt_in, "synced_items": synced}


@router.post("/global-trends/pulse-skin")
def pulse_anonymous_skin(
    payload: Dict[str, str],
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Record an anonymous skin choice if Global Trends opt-in is enabled."""
    if not _is_global_trends_opted_in(session):
        return {"status": "skipped"}
    skin = (payload.get("skin") or "").strip()[:40]
    if not skin:
        return {"status": "ignored"}
    _upsert_global_pulses(session, [AnonymousPulseItem(kind="skin", label=skin, count=1)])
    return {"status": "ok"}


def _sync_local_anonymous_pulse(session: Session) -> int:
    """Aggregate this instance's 7-day anonymous song/radio counts and publish to hub."""
    from app.models import RadioStation

    since_7d = datetime.now(timezone.utc) - timedelta(days=7)
    plays = session.exec(select(PlayEvent).where(PlayEvent.played_at >= since_7d)).all()
    tracks = {t.id: t for t in session.exec(select(Track)).all()}
    radios = session.exec(select(RadioStation)).all()

    track_counts: Counter = Counter()
    for p in plays:
        if p.track_id in tracks:
            track_counts[p.track_id] += 1

    items: List[AnonymousPulseItem] = []
    for tid, cnt in track_counts.most_common(15):
        tr = tracks[tid]
        items.append(AnonymousPulseItem(kind="track", label=tr.title, sublabel=tr.artist, count=cnt))
    for r in radios[:8]:
        items.append(AnonymousPulseItem(kind="radio", label=r.name, sublabel=r.genre or "", count=1))

    hub_url = (os.getenv("GLOBAL_TRENDS_HUB_URL") or "").strip().rstrip("/")
    if hub_url:
        try:
            requests.post(
                f"{hub_url}/api/extras/global-trends/ingest",
                json={"items": [i.model_dump() for i in items]},
                timeout=5,
            )
            return len(items)
        except Exception:
            pass

    return _upsert_global_pulses(session, items)


