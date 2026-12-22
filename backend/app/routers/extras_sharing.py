"""Public 7-Day Share Links & Per-User Likes/Dislikes routes (mounted under /api/extras)."""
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

_SHARE_TOKEN_FAIL_LIMITER = SlidingWindowRateLimiter(max_attempts=20, window_seconds=300)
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

# --- Web-App Superpower #3: 1-Click 7-Day Share Links (Zero-Login) ---

class ShareLinkCreateRequest(BaseModel):
    kind: str = "track"  # "track" | "playlist"
    target_id: int
    days: int = 7


def _get_valid_share_link(session: Session, token: str) -> ShareLink:
    link = session.exec(select(ShareLink).where(ShareLink.token == token)).first()
    if not link:
        raise HTTPException(status_code=404, detail="Hörlink nicht gefunden.")
    exp = link.expires_at if link.expires_at.tzinfo else link.expires_at.replace(tzinfo=timezone.utc)
    if datetime.now(timezone.utc) > exp:
        raise HTTPException(status_code=410, detail="Dieser Hörlink ist abgelaufen.")
    return link


def _get_shared_tracks(session: Session, link: ShareLink) -> tuple[str, List[Track]]:
    link_fid = int(getattr(link, "family_id", 1) or 1)
    if link.kind == "playlist":
        pl = session.get(Playlist, link.target_id)
        if not pl or int(getattr(pl, "family_id", 1) or 1) != link_fid:
            raise HTTPException(status_code=404, detail="Playlist nicht gefunden.")
        items = session.exec(
            select(PlaylistItem).where(PlaylistItem.playlist_id == pl.id).order_by(PlaylistItem.position.asc())
        ).all()
        tracks = [session.get(Track, it.track_id) for it in items]
        return pl.name, [t for t in tracks if t is not None and int(getattr(t, "family_id", 1) or 1) == link_fid]
    tr = session.get(Track, link.target_id)
    if not tr or int(getattr(tr, "family_id", 1) or 1) != link_fid:
        raise HTTPException(status_code=404, detail="Song nicht gefunden.")
    return f"{tr.artist} – {tr.title}", [tr]


@router.post("/share-links")
def create_share_link(
    payload: ShareLinkCreateRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    import secrets
    fid = get_family_id(current_user)
    kind = "playlist" if payload.kind == "playlist" else "track"
    if kind == "track":
        tr = session.get(Track, payload.target_id)
        if not tr or int(getattr(tr, "family_id", 1) or 1) != fid:
            raise HTTPException(status_code=404, detail="Song nicht gefunden.")
    if kind == "playlist":
        pl = session.get(Playlist, payload.target_id)
        if not pl or int(getattr(pl, "family_id", 1) or 1) != fid:
            raise HTTPException(status_code=404, detail="Playlist nicht gefunden.")
        if pl.user_id != current_user.id and not bool(getattr(pl, "is_shared", False)) and current_user.role != "admin":
            raise HTTPException(status_code=403, detail="Keine Berechtigung zum Teilen dieser Playlist.")
    token = secrets.token_urlsafe(18)
    # In commercial SaaS mode, cap anonymous share links to 24h (URG Art. 19 private circle hardening)
    public_signup = (os.getenv("ALLOW_PUBLIC_SIGNUP", "true") or "true").strip().lower() not in ("0", "false", "no")
    allow_extended = (os.getenv("ALLOW_EXTENDED_SHARE_LINKS", "false") or "false").strip().lower() in ("1", "true", "yes")
    max_days = 1 if (public_signup and not allow_extended) else 7
    days = max(1, min(int(payload.days or 1), max_days))
    expires_at = datetime.now(timezone.utc) + timedelta(days=days)
    link = ShareLink(
        family_id=fid,
        token=token,
        kind=kind,
        target_id=payload.target_id,
        created_by_user_id=current_user.id,
        created_by_username=current_user.username,
        expires_at=expires_at,
    )
    session.add(link)
    session.commit()
    return {
        "token": token,
        "kind": kind,
        "expires_at": expires_at.isoformat(),
    }


@router.get("/share-links")
def list_share_links(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """List active share links for the current family (admins see all, members see own)."""
    fid = get_family_id(current_user)
    now = datetime.now(timezone.utc)
    stmt = select(ShareLink).where(ShareLink.family_id == fid)
    if current_user.role != "admin":
        stmt = stmt.where(ShareLink.created_by_user_id == current_user.id)
    rows = session.exec(stmt.order_by(ShareLink.created_at.desc())).all()
    active = []
    for row in rows:
        exp = row.expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp > now:
            active.append({
                "token": row.token,
                "kind": row.kind,
                "target_id": row.target_id,
                "created_by_username": row.created_by_username,
                "expires_at": exp.isoformat(),
            })
    return active


@router.delete("/share-links/{token}")
def revoke_share_link(
    token: str,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Immediately revoke a previously created share link."""
    fid = get_family_id(current_user)
    link = session.exec(
        select(ShareLink).where(ShareLink.token == token, ShareLink.family_id == fid)
    ).first()
    if not link:
        raise HTTPException(status_code=404, detail="Hörlink nicht gefunden.")
    if link.created_by_user_id != current_user.id and current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Keine Berechtigung zum Widerrufen dieses Hörlinks.")
    session.delete(link)
    session.commit()
    return {"status": "revoked", "token": token}


@router.get("/share/{token}")
def get_public_share_info(token: str, request: Request, session: Session = Depends(get_session)):
    client_ip = get_real_client_ip(request)
    if _SHARE_TOKEN_FAIL_LIMITER.is_limited(f"share_fail:{client_ip}"):
        raise HTTPException(status_code=429, detail="Zu viele Anfragen. Bitte später erneut versuchen.")
    try:
        link = _get_valid_share_link(session, token)
    except HTTPException:
        _SHARE_TOKEN_FAIL_LIMITER.record(f"share_fail:{client_ip}")
        raise
    title, tracks = _get_shared_tracks(session, link)
    return {
        "kind": link.kind,
        "title": title,
        "shared_by": link.created_by_username,
        "expires_at": link.expires_at.isoformat(),
        "tracks": [
            {
                "id": t.id,
                "title": t.title,
                "artist": t.artist,
                "album": t.album,
                "duration": t.duration,
                "stream_url": f"/api/extras/share/{token}/stream/{t.id}",
                "cover_url": f"/api/extras/share/{token}/cover/{t.id}" if t.cover_path else None,
            }
            for t in tracks
        ],
    }


@router.get("/share/{token}/stream/{track_id}")
def stream_public_shared_track(
    token: str,
    track_id: int,
    session: Session = Depends(get_session),
):
    import mimetypes
    link = _get_valid_share_link(session, token)
    _title, tracks = _get_shared_tracks(session, link)
    target = next((t for t in tracks if t.id == track_id), None)
    if not target:
        raise HTTPException(status_code=403, detail="Titel ist nicht Teil dieses Hörlinks.")
    if target.file_path and target.file_path.startswith("s3://"):
        from fastapi.responses import RedirectResponse
        from app.services.storage_service import storage_backend
        presigned = storage_backend.get_presigned_stream_url(target.file_path, expires_in=900)
        if not presigned:
            raise HTTPException(status_code=404, detail="Audiodatei nicht im Object Storage gefunden.")
        return RedirectResponse(url=presigned, status_code=307)
    resolved = resolve_track_file_path(target.file_path)
    if not resolved or not resolved.exists():
        raise HTTPException(status_code=404, detail="Audiodatei nicht gefunden.")
    mime, _ = mimetypes.guess_type(str(resolved))
    return FileResponse(
        path=str(resolved),
        media_type=mime or "audio/mpeg",
        headers={"Accept-Ranges": "bytes", "Cache-Control": "private, max-age=3600"},
    )


@router.get("/share/{token}/cover/{track_id}")
def cover_public_shared_track(
    token: str,
    track_id: int,
    session: Session = Depends(get_session),
):
    link = _get_valid_share_link(session, token)
    _title, tracks = _get_shared_tracks(session, link)
    target = next((t for t in tracks if t.id == track_id), None)
    if not target or not target.cover_path:
        raise HTTPException(status_code=404, detail="Cover nicht gefunden.")
    from app.security import is_within_directory
    fname = os.path.basename(target.cover_path.replace("/api/covers/", ""))
    cover_file = (COVERS_DIR / fname).resolve()
    if not is_within_directory(cover_file, COVERS_DIR) or not cover_file.is_file():
        raise HTTPException(status_code=404, detail="Cover nicht gefunden.")
    return FileResponse(path=str(cover_file), headers={"Cache-Control": "public, max-age=86400"})


# --- User-Scoped Track Likes & Dislikes (Strictly Per-User, Zero Family Cross-Influence) ---

@router.get("/likes")
def get_user_likes(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Return current user's liked track IDs (favorites always count as liked in the background)."""
    liked = set(
        session.exec(select(TrackLike.track_id).where(TrackLike.user_id == current_user.id)).all()
    )
    favs = set(
        session.exec(select(Favorite.track_id).where(Favorite.user_id == current_user.id)).all()
    )
    return {"liked_ids": sorted(liked | favs)}


@router.post("/likes/{track_id}")
def toggle_track_like(
    track_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Toggle current user's like on a track (strictly per-user)."""
    tr = session.get(Track, track_id)
    if not tr or int(getattr(tr, "family_id", 1) or 1) != get_family_id(current_user):
        raise HTTPException(status_code=404, detail="Track nicht gefunden.")

    existing_like = session.exec(
        select(TrackLike).where(
            TrackLike.user_id == current_user.id,
            TrackLike.track_id == track_id,
        )
    ).first()
    existing_fav = session.exec(
        select(Favorite).where(
            Favorite.user_id == current_user.id,
            Favorite.track_id == track_id,
        )
    ).first()

    if existing_like or existing_fav:
        # Unliking also removes favorite so the invariant (favorite => liked) stays consistent
        if existing_like:
            session.delete(existing_like)
        if existing_fav:
            session.delete(existing_fav)
        session.commit()
        return {
            "liked": False,
            "is_favorite": False,
            "is_disliked": False,
            "track_id": track_id,
        }
    else:
        session.add(TrackLike(user_id=current_user.id, track_id=track_id))
        # Clear any personal dislike for this track
        existing_dislike = session.exec(
            select(TrackDislike).where(
                TrackDislike.user_id == current_user.id,
                TrackDislike.track_id == track_id,
            )
        ).first()
        if existing_dislike:
            session.delete(existing_dislike)
        session.commit()
        return {
            "liked": True,
            "is_favorite": False,
            "is_disliked": False,
            "track_id": track_id,
        }


class DislikeThresholdRequest(BaseModel):
    threshold: int


def _get_dislike_threshold(session: Session) -> int:
    row = session.get(AppSetting, "dislike_hide_threshold")
    if row:
        try:
            return max(1, min(int(row.value), 10))
        except Exception:
            pass
    return 1


@router.get("/dislikes")
def get_user_dislikes(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Return strictly current user's dislikes (zero cross-user influence)."""
    my_ids = list(
        session.exec(
            select(TrackDislike.track_id).where(TrackDislike.user_id == current_user.id)
        ).all()
    )
    return {
        "threshold": 1,
        "my_disliked_ids": my_ids,
        "counts": {str(tid): 1 for tid in my_ids},
        "hidden_track_ids": my_ids,
    }


@router.post("/dislikes/{track_id}")
def toggle_track_dislike(
    track_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Toggle current user's personal dislike on a track (affects only this user)."""
    tr = session.get(Track, track_id)
    if not tr or int(getattr(tr, "family_id", 1) or 1) != get_family_id(current_user):
        raise HTTPException(status_code=404, detail="Track nicht gefunden.")
    existing = session.exec(
        select(TrackDislike).where(
            TrackDislike.user_id == current_user.id,
            TrackDislike.track_id == track_id,
        )
    ).first()
    if existing:
        session.delete(existing)
        session.commit()
        disliked = False
    else:
        session.add(TrackDislike(user_id=current_user.id, track_id=track_id))
        # Disliking clears personal like & favorite for this user only
        existing_like = session.exec(
            select(TrackLike).where(
                TrackLike.user_id == current_user.id,
                TrackLike.track_id == track_id,
            )
        ).first()
        if existing_like:
            session.delete(existing_like)
        existing_fav = session.exec(
            select(Favorite).where(
                Favorite.user_id == current_user.id,
                Favorite.track_id == track_id,
            )
        ).first()
        if existing_fav:
            session.delete(existing_fav)
        session.commit()
        disliked = True

    return {
        "disliked": disliked,
        "count": 1 if disliked else 0,
        "threshold": 1,
        "is_hidden": disliked,
        "is_liked": False,
        "is_favorite": False,
        "track_id": track_id,
    }


@router.post("/dislikes-threshold")
def set_dislike_threshold(
    payload: DislikeThresholdRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Configure how many family dislikes auto-hide a track (superadmin only)."""
    from app.auth import is_superadmin
    if not is_superadmin(current_user):
        raise HTTPException(status_code=403, detail="Superadmin access required.")
    val = max(1, min(int(payload.threshold or 2), 10))
    row = session.get(AppSetting, "dislike_hide_threshold")
    if row:
        row.value = str(val)
        row.updated_at = datetime.now(timezone.utc)
        session.add(row)
    else:
        session.add(AppSetting(key="dislike_hide_threshold", value=str(val)))
    session.commit()
    return {"status": "ok", "threshold": val}


