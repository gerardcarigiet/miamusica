"""Party Queue & Guest Party QR Pass routes (mounted under /api/extras)."""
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
from app.security import SlidingWindowRateLimiter, get_real_client_ip

_PARTY_TOKEN_FAIL_LIMITER = SlidingWindowRateLimiter(max_attempts=20, window_seconds=300)
_PARTY_ACTION_LIMITER = SlidingWindowRateLimiter(max_attempts=30, window_seconds=60)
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

# --- 2. Family Party Queue ---

class PartyQueueAddRequest(BaseModel):
    track_id: int


@router.get("/party-queue")
def get_party_queue(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    fid = get_family_id(current_user)
    items = session.exec(
        select(PartyQueueItem)
        .where(PartyQueueItem.family_id == fid)
        .order_by(PartyQueueItem.created_at.asc())
    ).all()

    result = []
    for item in items:
        tr = session.get(Track, item.track_id)
        if not tr or int(getattr(tr, "family_id", 1) or 1) != fid:
            continue
        result.append({
            "id": item.id,
            "track_id": item.track_id,
            "added_by": item.added_by_username,
            "created_at": item.created_at,
            "track": tr,
        })
    return {"items": result}


@router.post("/party-queue")
def add_to_party_queue(
    payload: PartyQueueAddRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    fid = get_family_id(current_user)
    tr = session.get(Track, payload.track_id)
    if not tr or int(getattr(tr, "family_id", 1) or 1) != fid:
        raise HTTPException(status_code=404, detail="Track not found")

    item = PartyQueueItem(
        family_id=fid,
        track_id=tr.id,
        added_by_user_id=current_user.id,
        added_by_username=current_user.username,
    )
    session.add(item)
    session.commit()
    session.refresh(item)
    return {
        "id": item.id,
        "track_id": tr.id,
        "added_by": item.added_by_username,
        "track": tr,
    }


@router.delete("/party-queue/{item_id}")
def remove_from_party_queue(
    item_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    fid = get_family_id(current_user)
    item = session.get(PartyQueueItem, item_id)
    if item and int(getattr(item, "family_id", 1) or 1) == fid:
        session.delete(item)
        session.commit()
    return {"status": "ok"}


@router.delete("/party-queue")
def clear_party_queue(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    fid = get_family_id(current_user)
    items = session.exec(select(PartyQueueItem).where(PartyQueueItem.family_id == fid)).all()
    for item in items:
        session.delete(item)
    session.commit()
    return {"status": "ok"}



# --- Web-App Superpower #1: Guest Party QR Pass (Zero-Login) ---

class PartyPassCreateRequest(BaseModel):
    label: Optional[str] = "Familien-Party"
    hours: int = 12


class GuestSongRequest(BaseModel):
    track_id: int
    guest_name: Optional[str] = "Gast"


def _get_valid_party_pass(session: Session, token: str) -> GuestPartyPass:
    p = session.exec(select(GuestPartyPass).where(GuestPartyPass.token == token)).first()
    if not p or not p.active:
        raise HTTPException(status_code=404, detail="Party-Pass ungültig oder beendet.")
    exp = p.expires_at if p.expires_at.tzinfo else p.expires_at.replace(tzinfo=timezone.utc)
    if datetime.now(timezone.utc) > exp:
        raise HTTPException(status_code=410, detail="Party-Pass ist abgelaufen.")
    return p


@router.post("/party-pass")
def create_guest_party_pass(
    payload: PartyPassCreateRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    import secrets
    token = secrets.token_urlsafe(18)
    hours = max(1, min(int(payload.hours or 12), 72))
    expires_at = datetime.now(timezone.utc) + timedelta(hours=hours)
    p = GuestPartyPass(
        family_id=get_family_id(current_user),
        token=token,
        label=(payload.label or "Familien-Party").strip()[:80],
        created_by_user_id=current_user.id,
        expires_at=expires_at,
    )
    session.add(p)
    session.commit()
    return {
        "token": token,
        "label": p.label,
        "expires_at": expires_at.isoformat(),
    }


@router.get("/guest-party/{token}")
def get_guest_party_view(
    token: str,
    request: Request,
    q: Optional[str] = None,
    session: Session = Depends(get_session),
):
    client_ip = get_real_client_ip(request)
    if _PARTY_TOKEN_FAIL_LIMITER.is_limited(f"party_fail:{client_ip}"):
        raise HTTPException(status_code=429, detail="Zu viele Anfragen. Bitte später erneut versuchen.")
    try:
        p = _get_valid_party_pass(session, token)
    except HTTPException:
        _PARTY_TOKEN_FAIL_LIMITER.record(f"party_fail:{client_ip}")
        raise
    pfid = int(getattr(p, "family_id", 1) or 1)
    queue_rows = session.exec(
        select(PartyQueueItem)
        .where(PartyQueueItem.family_id == pfid)
        .order_by(PartyQueueItem.votes.desc(), PartyQueueItem.created_at.asc())
    ).all()
    queue = []
    for item in queue_rows:
        tr = session.get(Track, item.track_id)
        if not tr or int(getattr(tr, "family_id", 1) or 1) != pfid:
            continue
        queue.append({
            "id": item.id,
            "track_id": tr.id,
            "title": tr.title,
            "artist": tr.artist,
            "album": tr.album,
            "added_by": item.added_by_username,
            "votes": item.votes or 1,
        })

    # Searchable public track catalog (strictly title/artist/album only)
    all_tracks = session.exec(
        select(Track).where(Track.family_id == pfid).order_by(Track.play_count.desc())
    ).all()
    ql = (q or "").strip().lower()
    catalog = []
    for tr in all_tracks:
        if ql and ql not in (tr.title or "").lower() and ql not in (tr.artist or "").lower() and ql not in (tr.album or "").lower():
            continue
        catalog.append({
            "id": tr.id,
            "title": tr.title,
            "artist": tr.artist,
            "album": tr.album,
        })
        if len(catalog) >= 40:
            break

    return {
        "label": p.label,
        "expires_at": p.expires_at.isoformat(),
        "queue": queue,
        "catalog": catalog,
    }


@router.post("/guest-party/{token}/request")
def guest_request_song(
    token: str,
    payload: GuestSongRequest,
    request: Request,
    session: Session = Depends(get_session),
):
    client_ip = get_real_client_ip(request)
    if not _PARTY_ACTION_LIMITER.check_and_record(f"party_act:{client_ip}"):
        raise HTTPException(status_code=429, detail="Zu viele Musikwünsche in kurzer Zeit. Bitte kurz warten.")
    try:
        p = _get_valid_party_pass(session, token)
    except HTTPException:
        _PARTY_TOKEN_FAIL_LIMITER.record(f"party_fail:{client_ip}")
        raise
    pfid = int(getattr(p, "family_id", 1) or 1)
    tr = session.get(Track, payload.track_id)
    if not tr or int(getattr(tr, "family_id", 1) or 1) != pfid:
        raise HTTPException(status_code=404, detail="Song nicht gefunden.")
    existing = session.exec(
        select(PartyQueueItem).where(
            PartyQueueItem.track_id == tr.id,
            PartyQueueItem.family_id == pfid,
        )
    ).first()
    if existing:
        existing.votes = (existing.votes or 1) + 1
        session.add(existing)
        session.commit()
        return {"status": "upvoted", "votes": existing.votes}

    guest_label = (payload.guest_name or "Gast").strip()[:30] or "Gast"
    item = PartyQueueItem(
        family_id=pfid,
        track_id=tr.id,
        added_by_user_id=p.created_by_user_id,
        added_by_username=f"🎉 {guest_label}",
        votes=1,
    )
    session.add(item)
    session.commit()
    return {"status": "added", "id": item.id}


@router.post("/guest-party/{token}/vote/{item_id}")
def guest_vote_song(
    token: str,
    item_id: int,
    request: Request,
    session: Session = Depends(get_session),
):
    client_ip = get_real_client_ip(request)
    if not _PARTY_ACTION_LIMITER.check_and_record(f"party_act:{client_ip}"):
        raise HTTPException(status_code=429, detail="Zu viele Stimmen in kurzer Zeit. Bitte kurz warten.")
    try:
        p = _get_valid_party_pass(session, token)
    except HTTPException:
        _PARTY_TOKEN_FAIL_LIMITER.record(f"party_fail:{client_ip}")
        raise
    pfid = int(getattr(p, "family_id", 1) or 1)
    item = session.get(PartyQueueItem, item_id)
    if not item or int(getattr(item, "family_id", 1) or 1) != pfid:
        raise HTTPException(status_code=404, detail="Eintrag nicht gefunden.")
    item.votes = (item.votes or 1) + 1
    session.add(item)
    session.commit()
    return {"status": "ok", "votes": item.votes}


