"""Family Memories, Tips, Members & Release-Year routes (mounted under /api/extras)."""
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
from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks, Query, status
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

# --- 7. Family Organization: Memories, Family Tips ("Empfehlen an...") & Auto Release Years ---

class MemoryCreateRequest(BaseModel):
    note: str


class FamilyTipCreateRequest(BaseModel):
    track_id: int
    to_username: str = "all"
    message: str = ""


@router.get("/memories/{track_id}")
def get_track_memories(
    track_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    fid = get_family_id(current_user)
    rows = session.exec(
        select(TrackMemory)
        .where(TrackMemory.track_id == track_id, TrackMemory.family_id == fid)
        .order_by(TrackMemory.created_at.desc())
    ).all()
    return [
        {
            "id": r.id,
            "track_id": r.track_id,
            "username": r.username,
            "note": r.note,
            "can_delete": r.user_id == current_user.id or current_user.role == "admin",
            "created_at": r.created_at.isoformat() if r.created_at else "",
        }
        for r in rows
    ]


@router.post("/memories/{track_id}")
def add_track_memory(
    track_id: int,
    payload: MemoryCreateRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_feature("family_tips_memories")),
):
    fid = get_family_id(current_user)
    tr = session.get(Track, track_id)
    if not tr or int(getattr(tr, "family_id", 1) or 1) != fid:
        raise HTTPException(status_code=404, detail="Track not found")
    note = payload.note.strip()[:280]
    if not note:
        raise HTTPException(status_code=400, detail="Erinnerung darf nicht leer sein.")
    mem = TrackMemory(
        family_id=fid,
        track_id=track_id,
        user_id=current_user.id,
        username=current_user.username,
        note=note,
    )
    session.add(mem)
    session.commit()
    session.refresh(mem)
    return {
        "id": mem.id,
        "track_id": mem.track_id,
        "username": mem.username,
        "note": mem.note,
        "can_delete": True,
        "created_at": mem.created_at.isoformat() if mem.created_at else "",
    }


@router.delete("/memories/{memory_id}")
def delete_track_memory(
    memory_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    fid = get_family_id(current_user)
    mem = session.get(TrackMemory, memory_id)
    if not mem or int(getattr(mem, "family_id", 1) or 1) != fid:
        raise HTTPException(status_code=404, detail="Erinnerung nicht gefunden.")
    if mem.user_id != current_user.id and current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Keine Berechtigung.")
    session.delete(mem)
    session.commit()
    return {"status": "ok"}


@router.get("/family-members")
def list_family_member_names(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    fid = get_family_id(current_user)
    users = session.exec(select(User).where(User.family_id == fid).order_by(User.username.asc())).all()
    return [u.username for u in users if u.username != current_user.username]


@router.get("/family-tips")
def get_family_tips(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    fid = get_family_id(current_user)
    rows = session.exec(
        select(FamilyTip)
        .where(
            FamilyTip.family_id == fid,
            (
                (FamilyTip.to_username == "all")
                | (FamilyTip.to_username == current_user.username)
                | (FamilyTip.from_user_id == current_user.id)
            ),
        )
        .order_by(FamilyTip.created_at.desc())
        .limit(20)
    ).all()
    result = []
    for r in rows:
        tr = session.get(Track, r.track_id)
        if not tr or int(getattr(tr, "family_id", 1) or 1) != fid:
            continue
        result.append({
            "id": r.id,
            "from_username": r.from_username,
            "to_username": r.to_username,
            "message": r.message,
            "can_delete": r.from_user_id == current_user.id or current_user.role == "admin",
            "created_at": r.created_at.isoformat() if r.created_at else "",
            "track": tr,
        })
    return result


@router.post("/family-tips")
def create_family_tip(
    payload: FamilyTipCreateRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_feature("family_tips_memories")),
):
    fid = get_family_id(current_user)
    tr = session.get(Track, payload.track_id)
    if not tr or int(getattr(tr, "family_id", 1) or 1) != fid:
        raise HTTPException(status_code=404, detail="Track not found")
    tip = FamilyTip(
        family_id=fid,
        track_id=payload.track_id,
        from_user_id=current_user.id,
        from_username=current_user.username,
        to_username=(payload.to_username or "all").strip().lower(),
        message=(payload.message or "").strip()[:200],
    )
    session.add(tip)
    session.commit()
    session.refresh(tip)
    return {"id": tip.id, "status": "ok"}


@router.delete("/family-tips/{tip_id}")
def delete_family_tip(
    tip_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    fid = get_family_id(current_user)
    tip = session.get(FamilyTip, tip_id)
    if not tip or int(getattr(tip, "family_id", 1) or 1) != fid:
        raise HTTPException(status_code=404, detail="Tipp nicht gefunden.")
    if tip.from_user_id != current_user.id and current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Keine Berechtigung.")
    session.delete(tip)
    session.commit()
    return {"status": "ok"}


_fetch_years_running: set = set()


@router.post("/fetch-years")
async def trigger_fetch_years(
    current_user: User = Depends(get_current_user),
):
    from app.auth import is_superadmin
    if not is_superadmin(current_user) and current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Admin privileges required")
    fid = get_family_id(current_user)
    if fid in _fetch_years_running:
        return {"status": "already_running", "message": "Erscheinungsjahre werden bereits geladen..."}

    async def _run() -> None:
        _fetch_years_running.add(fid)
        try:
            await asyncio.to_thread(populate_missing_release_years, fid)
        finally:
            _fetch_years_running.discard(fid)

    asyncio.create_task(_run())
    return {"status": "started", "message": "Erscheinungsjahre werden im Hintergrund geladen..."}


