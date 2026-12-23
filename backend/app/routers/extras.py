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
from typing import List, Optional, Dict, Any, Set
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
from app.services.radio_flow_service import (
    build_personal_radio_batch,
    compute_daypart_profile,
    detect_taste_clusters,
    get_genre_family,
    pick_active_cluster,
    sequence_tracks_for_radio,
)

router = APIRouter(prefix="/api/extras", tags=["extras"])


def _parse_int_csv(raw: Optional[str], max_items: int = 120) -> List[int]:
    if not raw:
        return []
    out: List[int] = []
    for part in str(raw).split(","):
        part = part.strip()
        if part.isdigit():
            val = int(part)
            if val > 0:
                out.append(val)
        if len(out) >= max_items:
            break
    return out


# --- 0. 1:1 Personal Radio ("Mein Radio" Hot Clock + Live Skip-Steering) ---

@router.get("/personal-radio")
def get_personal_radio(
    limit: int = Query(default=20, ge=6, le=40),
    discovery: float = Query(default=0.30, ge=0.0, le=1.0),
    tz_offset_minutes: int = Query(default=0, ge=-840, le=840),
    cluster_id: Optional[str] = Query(default=None, max_length=64),
    steer: Optional[str] = Query(default=None, max_length=32),
    current_track_id: Optional[int] = Query(default=None),
    played_ids: Optional[str] = Query(default=None, max_length=1000),
    skipped_ids: Optional[str] = Query(default=None, max_length=500),
    refresh: Optional[str] = Query(default=None, max_length=64),
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """
    1:1 Personal Radio ('Mein Radio'):
    Builds a radio-sequenced endless batch using a personal Hot Clock
    (Anker / Comeback / Entdeckung + Sandwich Rule), Multi-Cluster taste
    coherence, learned circadian dayparting, and reactive skip-steering.
    """
    return build_personal_radio_batch(
        session=session,
        current_user=current_user,
        limit=limit,
        discovery_level=discovery,
        tz_offset_minutes=tz_offset_minutes,
        cluster_id=cluster_id,
        steer=steer,
        current_track_id=current_track_id,
        played_track_ids=_parse_int_csv(played_ids, max_items=150),
        skipped_track_ids=_parse_int_csv(skipped_ids, max_items=40),
        refresh_token=refresh,
    )


# --- 1. Smart Playlists & Similar-Track Mix ---

@router.get("/smart-playlists")
def get_smart_playlists(
    refresh: Optional[str] = Query(default=None, max_length=64),
    tz_offset_minutes: int = Query(default=0, ge=-840, le=840),
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Build dynamic, Discovery-First rotating smart playlists & curated discover feed."""
    fid = get_family_id(current_user)
    all_tracks = session.exec(select(Track).where(Track.family_id == fid)).all()
    profile = build_user_taste_profile(session, current_user, all_tracks)
    uid = current_user.id or 0
    now = datetime.now(timezone.utc)
    local_now = now - timedelta(minutes=tz_offset_minutes)
    local_hour = local_now.hour

    discover_rng = make_rotation_rng(uid, "discover", slot_hours=2, refresh_token=refresh)
    recent_rng = make_rotation_rng(uid, "recent", slot_hours=4, refresh_token=refresh)
    top_rng = make_rotation_rng(uid, "top", slot_hours=4, refresh_token=refresh)
    unplayed_rng = make_rotation_rng(uid, "unplayed", slot_hours=4, refresh_token=refresh)
    other_rng = make_rotation_rng(uid, "other", slot_hours=4, refresh_token=refresh)

    eligible_pool = [
        t for t in all_tracks
        if t.id is not None
        and t.id not in profile.disliked_ids
        and not bool(getattr(t, "exclude_from_shuffle", False))
        and (t.artist or "").strip().lower() not in profile.muted_artists_norm
    ]
    non_fav_pool = [t for t in eligible_pool if t.id not in profile.user_fav_ids]
    discovery_base = non_fav_pool if len(non_fav_pool) >= 6 else eligible_pool

    # Identify top-5 most-played/favored artists so "Out of Bubble" truly surprises
    top_artists_norm = {a for a, _ in profile.artist_scores.most_common(5)}

    # 1. Dynamic Time-of-Day Vibe Mix (uses real BPM, Energy, Valence, Mood + Genre fallback)
    if 5 <= local_hour < 11:
        vibe_name, vibe_emoji, vibe_accent = "Guten-Morgen-Flow", "🌅", "amber"
        vibe_desc = "Frischer, positiver Start in den Tag — groovig & aufbauend"
        def _vibe_match(t: Track) -> bool:
            mood = (t.mood_label or "").lower()
            genre = (t.genre or "").lower()
            if mood in ("gute laune", "groovig", "entspannt"):
                return True
            if t.valence is not None and t.valence >= 0.52 and (t.energy is None or 0.35 <= t.energy <= 0.82):
                return True
            return any(k in genre for k in ("pop", "acoustic", "folk", "country", "indie", "soul"))
    elif 11 <= local_hour < 18:
        vibe_name, vibe_emoji, vibe_accent = "Tages-Boost", "☀️", "cyan"
        vibe_desc = "Treibender Groove & gute Energie für den Nachmittag"
        def _vibe_match(t: Track) -> bool:
            mood = (t.mood_label or "").lower()
            genre = (t.genre or "").lower()
            if mood in ("groovig", "gute laune", "energiegeladen"):
                return True
            if (t.bpm is not None and t.bpm >= 105) or (t.energy is not None and t.energy >= 0.55):
                return True
            return any(k in genre for k in ("rock", "pop", "electronic", "funk", "disco", "indie"))
    elif 18 <= local_hour < 22:
        vibe_name, vibe_emoji, vibe_accent = "Feierabend-Vibe", "🌇", "pink"
        vibe_desc = "Warmer, stimmungsvoller Mix für den Abend"
        def _vibe_match(t: Track) -> bool:
            mood = (t.mood_label or "").lower()
            genre = (t.genre or "").lower()
            if mood in ("groovig", "entspannt", "melancholisch"):
                return True
            if t.energy is not None and 0.25 <= t.energy <= 0.72:
                return True
            return any(k in genre for k in ("jazz", "soul", "acoustic", "rock", "pop", "blues", "folk"))
    else:
        vibe_name, vibe_emoji, vibe_accent = "Late-Night-Lounge", "🌙", "purple"
        vibe_desc = "Ruhige, atmosphärische Klänge für späte Stunden"
        def _vibe_match(t: Track) -> bool:
            mood = (t.mood_label or "").lower()
            genre = (t.genre or "").lower()
            if mood in ("entspannt", "melancholisch"):
                return True
            if (t.energy is not None and t.energy <= 0.52) or (t.bpm is not None and t.bpm <= 105):
                return True
            return any(k in genre for k in ("ambient", "jazz", "klassik", "classical", "acoustic", "chill", "folk"))

    vibe_candidates = [t for t in discovery_base if _vibe_match(t)] or discovery_base
    vibe_tracks = weighted_diverse_sample(
        vibe_candidates,
        lambda t: (1.2 + 1.1 * taste_affinity_score(t, profile)) * recency_cooldown_factor(t.id, profile, now),
        limit=25,
        rng=discover_rng,
        max_per_artist=1,
        max_per_album=2,
    )

    # 2. Deep Cuts & Forgotten Gems (unplayed or >21 days unheard, non-favorites prioritized)
    def _days_since_played(t_id: Optional[int]) -> Optional[float]:
        if t_id is None or t_id not in profile.last_played_at:
            return None
        lp = profile.last_played_at[t_id]
        if lp.tzinfo is None:
            lp = lp.replace(tzinfo=timezone.utc)
        return max(0.0, (now - lp).total_seconds() / 86400.0)

    forgotten_pool = [
        t for t in discovery_base
        if (profile.user_play_counts.get(t.id, 0) <= 1)
        or ((_days_since_played(t.id) or 0.0) >= 21.0)
    ]
    unplayed = weighted_diverse_sample(
        forgotten_pool if len(forgotten_pool) >= 4 else discovery_base,
        lambda t: (2.0 if profile.user_play_counts.get(t.id, 0) == 0 else 1.5)
        * (1.0 + 0.8 * taste_affinity_score(t, profile))
        * recency_cooldown_factor(t.id, profile, now),
        limit=30,
        rng=unplayed_rng,
        max_per_artist=1,
        max_per_album=1,
    ) if (forgotten_pool or discovery_base) else build_unplayed_gems_mix(all_tracks, profile, unplayed_rng, limit=30)

    # 3. Out of Bubble (Anti-Echo-Chamber: excludes top-5 artists & favorites)
    bubble_pool = [
        t for t in discovery_base
        if (t.artist or "").strip().lower() not in top_artists_norm
    ]
    out_of_bubble = weighted_diverse_sample(
        bubble_pool if len(bubble_pool) >= 4 else discovery_base,
        lambda t: (1.5 if profile.user_play_counts.get(t.id, 0) <= 1 else 1.0)
        * recency_cooldown_factor(t.id, profile, now),
        limit=25,
        rng=other_rng,
        max_per_artist=1,
        max_per_album=1,
    )

    # 4. Decade Time-Machine (rotating decade with >= 4 tracks)
    decade_buckets: Dict[int, List[Track]] = {}
    for t in discovery_base:
        if t.release_year and 1950 <= t.release_year <= 2029:
            dec = (t.release_year // 10) * 10
            decade_buckets.setdefault(dec, []).append(t)
    rich_decades = sorted([d for d, items in decade_buckets.items() if len(items) >= 4])
    chosen_decade = discover_rng.choice(rich_decades) if rich_decades else None
    decade_tracks: List[Track] = []
    if chosen_decade is not None:
        decade_tracks = weighted_diverse_sample(
            decade_buckets[chosen_decade],
            lambda t: (1.2 + taste_affinity_score(t, profile)) * recency_cooldown_factor(t.id, profile, now),
            limit=25,
            rng=discover_rng,
            max_per_artist=2,
            max_per_album=2,
        )

    # 5. Real Audio-Feature Energy & Chill Mixes
    energy_pool = [
        t for t in discovery_base
        if (t.bpm is not None and t.bpm >= 116)
        or (t.energy is not None and t.energy >= 0.62)
        or (t.mood_label or "").lower() in ("energiegeladen", "party & power", "groovig")
        or any(k in (t.genre or "").lower() for k in ("rock", "pop", "electronic", "disco", "metal", "hip-hop", "dance"))
    ]
    energy_tracks = weighted_diverse_sample(
        energy_pool,
        lambda t: (1.2 + taste_affinity_score(t, profile)) * recency_cooldown_factor(t.id, profile, now),
        limit=25,
        rng=other_rng,
        max_per_artist=2,
        max_per_album=2,
    ) if len(energy_pool) >= 2 else []

    chill_pool = [
        t for t in discovery_base
        if (t.energy is not None and t.energy <= 0.48)
        or (t.bpm is not None and t.bpm <= 98)
        or (t.mood_label or "").lower() in ("entspannt", "melancholisch")
        or any(k in (t.genre or "").lower() for k in ("acoustic", "klassik", "classical", "jazz", "folk", "ambient", "chill"))
    ]
    chill_tracks = weighted_diverse_sample(
        chill_pool,
        lambda t: (1.2 + taste_affinity_score(t, profile)) * recency_cooldown_factor(t.id, profile, now),
        limit=25,
        rng=other_rng,
        max_per_artist=2,
        max_per_album=2,
    ) if len(chill_pool) >= 2 else []

    recent = build_recent_mix(all_tracks, profile, recent_rng, limit=30)
    top_played = build_top_played_mix(all_tracks, profile, top_rng, limit=30)

    # Sequence every smart playlist with radio wave-pacing & pairwise flow transitions
    vibe_pacing = "build" if 5 <= local_hour < 11 else ("wind_down" if local_hour >= 18 or local_hour < 5 else "wave")
    vibe_tracks = sequence_tracks_for_radio(vibe_tracks, pacing=vibe_pacing, artist_gap=4, album_gap=3, rng=discover_rng)
    unplayed = sequence_tracks_for_radio(unplayed, pacing="wave", artist_gap=4, album_gap=3, rng=unplayed_rng)
    out_of_bubble = sequence_tracks_for_radio(out_of_bubble, pacing="wave", artist_gap=4, album_gap=3, rng=other_rng)
    if decade_tracks:
        decade_tracks = sequence_tracks_for_radio(decade_tracks, pacing="wave", artist_gap=3, album_gap=2, rng=discover_rng)
    if energy_tracks:
        energy_tracks = sequence_tracks_for_radio(energy_tracks, pacing="wave", base_energy=0.74, artist_gap=4, album_gap=2, rng=other_rng)
    if chill_tracks:
        chill_tracks = sequence_tracks_for_radio(chill_tracks, pacing="wind_down", base_energy=0.35, artist_gap=4, album_gap=2, rng=other_rng)
    recent = sequence_tracks_for_radio(recent, pacing="wave", artist_gap=3, album_gap=2, rng=recent_rng)
    top_played = sequence_tracks_for_radio(top_played, pacing="wave", artist_gap=4, album_gap=2, rng=top_rng)

    playlists: List[Dict[str, Any]] = []
    if vibe_tracks:
        playlists.append({
            "id": "vibe-now",
            "name": vibe_name,
            "description": vibe_desc,
            "emoji": vibe_emoji,
            "accent": vibe_accent,
            "tracks": vibe_tracks,
        })
    if unplayed:
        playlists.append({
            "id": "unplayed",
            "name": "Deep Cuts & Schätze",
            "description": "Ungespielte & lange vergessene Perlen aus eurer Sammlung",
            "emoji": "💎",
            "accent": "purple",
            "tracks": unplayed,
        })
    if out_of_bubble:
        playlists.append({
            "id": "out-of-bubble",
            "name": "Ausserhalb deiner Bubble",
            "description": "Überraschungen abseits deiner meistgehörten Künstler",
            "emoji": "🧭",
            "accent": "cyan",
            "tracks": out_of_bubble,
        })
    if chosen_decade is not None and decade_tracks:
        dec_label = f"{str(chosen_decade)[2:]}er" if chosen_decade < 2000 else f"{chosen_decade}er"
        playlists.append({
            "id": f"decade-{chosen_decade}",
            "name": f"{dec_label} Zeitreise",
            "description": f"Handverlesener Rückblick in die {dec_label} aus deiner Mediathek",
            "emoji": "🕰️",
            "accent": "amber",
            "tracks": decade_tracks,
        })
    if energy_tracks:
        playlists.append({
            "id": "mood-energy",
            "name": "Energie & Groove",
            "description": "Treibende BPM & mitreissende Energie für gute Laune",
            "emoji": "⚡",
            "accent": "pink",
            "tracks": energy_tracks,
        })
    if chill_tracks:
        playlists.append({
            "id": "mood-chill",
            "name": "Ruhig & Atmosphärisch",
            "description": "Entspannte Akustik, Jazz & warme Melodien zum Abschalten",
            "emoji": "🌙",
            "accent": "purple",
            "tracks": chill_tracks,
        })

    # Keep classic mixes available (used in PlaylistsView & fallback)
    if recent:
        playlists.append({
            "id": "recent",
            "name": "Zuletzt hinzugefügt",
            "description": "Frisch rotierende Auswahl deiner neuesten Imports & CD-Rips",
            "emoji": "🆕",
            "accent": "cyan",
            "tracks": recent,
        })
    if top_played:
        playlists.append({
            "id": "top",
            "name": "Dauerbrenner",
            "description": "Deine meistgespielten Hits & Comeback-Favoriten im Wechsel",
            "emoji": "🔥",
            "accent": "pink",
            "tracks": top_played,
        })

    # Build the curated "Discovery-First" Spotlight Feed (10-12 diverse non-favorite picks with reason badges)
    discover_feed: List[Dict[str, Any]] = []
    used_ids: Set[int] = set()
    used_artists: Set[str] = set()

    def _add_feed_picks(source_tracks: List[Track], count: int, badge_fn) -> None:
        added = 0
        for tr in source_tracks:
            if added >= count:
                break
            if tr.id is None or tr.id in used_ids:
                continue
            art_key = (tr.artist or "").strip().lower()
            if art_key and art_key in used_artists:
                continue
            used_ids.add(tr.id)
            if art_key:
                used_artists.add(art_key)
            discover_feed.append({
                "track": tr,
                "badge": badge_fn(tr),
            })
            added += 1

    def _gem_badge(tr: Track) -> str:
        plays = profile.user_play_counts.get(tr.id, 0)
        days = _days_since_played(tr.id)
        if plays == 0:
            return "💎 Noch nie gehört"
        if days is not None and days >= 30:
            return f"⏳ Vor {int(days // 30)} Mon. gehört"
        return "💎 Versteckter Schatz"

    _add_feed_picks(unplayed, 4, _gem_badge)
    _add_feed_picks(out_of_bubble, 3, lambda _tr: "🧭 Ausserhalb deiner Bubble")
    if chosen_decade is not None and decade_tracks:
        _add_feed_picks(
            decade_tracks,
            2,
            lambda tr: f"🕰️ {tr.release_year} · Zeitreise" if tr.release_year else "🕰️ Zeitreise",
        )
    _add_feed_picks(vibe_tracks, 3, lambda _tr: f"{vibe_emoji} {vibe_name}")

    # Fill up to 10 if library is small
    if len(discover_feed) < 10:
        _add_feed_picks(discovery_base, 10 - len(discover_feed), lambda _tr: "✨ Für dich entdeckt")
    discover_rng.shuffle(discover_feed)

    return {"playlists": playlists, "discover_feed": discover_feed[:12]}


@router.get("/similar/{track_id}")
def get_similar_tracks_mix(
    track_id: int,
    limit: int = 20,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Build a 'Similar Tracks' radio mix starting from the given track."""
    fid = get_family_id(current_user)
    seed = session.get(Track, track_id)
    if not seed or int(getattr(seed, "family_id", 1) or 1) != fid:
        raise HTTPException(status_code=404, detail="Track not found")

    all_tracks = session.exec(select(Track).where(Track.family_id == fid)).all()
    seed_genre = (seed.genre or "").strip().lower()
    seed_artist = (seed.artist or "").strip().lower()

    scored = []
    for t in all_tracks:
        if t.id == seed.id:
            continue
        score = random.uniform(0.0, 1.5)
        t_genre = (t.genre or "").strip().lower()
        t_artist = (t.artist or "").strip().lower()

        if seed_genre and seed_genre not in ("unbekannt", "unknown") and t_genre == seed_genre:
            score += 5.0
        elif seed_genre and t_genre and (seed_genre in t_genre or t_genre in seed_genre):
            score += 3.0
        if seed_artist and t_artist == seed_artist:
            score += 2.5
        scored.append((score, t))

    scored.sort(key=lambda x: x[0], reverse=True)
    mix = [seed] + [t for _, t in scored[: max(1, limit - 1)]]
    return {"seed": seed, "tracks": mix}


# --- 3. MiaMusica Wrapped (Personal & Family Listening Stats) ---

@router.get("/wrapped")
def get_wrapped_stats(
    period: str = "all",
    scope: str = "family",
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Return top tracks, top artists, top genres, and listening time."""
    fid = get_family_id(current_user)
    all_tracks = session.exec(select(Track).where(Track.family_id == fid)).all()
    track_by_id = {t.id: t for t in all_tracks}

    now = datetime.now(timezone.utc)
    cutoff = None
    if period == "month":
        cutoff = now - timedelta(days=30)
    elif period == "year":
        cutoff = now - timedelta(days=365)

    stmt = select(PlayEvent)
    if scope == "me":
        stmt = stmt.where(PlayEvent.user_id == current_user.id)
    else:
        fam_user_ids = {u_id for u_id in session.exec(select(User.id).where(User.family_id == fid)).all()}
        if not fam_user_ids:
            return {"period": period, "scope": scope, "total_plays": 0, "total_seconds": 0, "top_tracks": [], "top_artists": [], "top_genres": []}
        stmt = stmt.where(PlayEvent.user_id.in_(fam_user_ids))
    if cutoff is not None:
        stmt = stmt.where(PlayEvent.played_at >= cutoff)
    events = session.exec(stmt).all()

    track_counts: Counter = Counter()
    if events:
        for ev in events:
            if ev.track_id in track_by_id:
                track_counts[ev.track_id] += 1
    elif period == "all" or scope == "family":
        # Fallback to Track.play_count so existing libraries immediately show rich stats
        for t in all_tracks:
            if (t.play_count or 0) > 0:
                track_counts[t.id] = int(t.play_count)

    total_plays = sum(track_counts.values())
    total_seconds = 0.0
    artist_counts: Counter = Counter()
    genre_counts: Counter = Counter()
    format_counts: Counter = Counter()

    for tid, cnt in track_counts.items():
        t = track_by_id.get(tid)
        if not t:
            continue
        dur = t.duration if (t.duration and t.duration > 0) else 210.0
        total_seconds += dur * cnt
        artist_counts[t.artist or "Unknown Artist"] += cnt
        g = (t.genre or "Unbekannt").strip()
        if g and g.lower() != "unbekannt":
            genre_counts[g] += cnt
        format_counts[(t.file_format or "mp3").upper()] += cnt

    top_tracks = [
        {
            "id": track_by_id[tid].id,
            "title": track_by_id[tid].title,
            "artist": track_by_id[tid].artist,
            "album": track_by_id[tid].album,
            "cover_path": track_by_id[tid].cover_path,
            "plays": cnt,
        }
        for tid, cnt in track_counts.most_common(5)
        if tid in track_by_id
    ]

    top_artists = [{"artist": a, "plays": c} for a, c in artist_counts.most_common(5)]
    top_genres = [{"genre": g, "plays": c} for g, c in genre_counts.most_common(5)]
    top_format = format_counts.most_common(1)[0][0] if format_counts else "M4A"

    return {
        "period": period,
        "scope": scope,
        "username": current_user.username,
        "total_plays": total_plays,
        "total_minutes": round(total_seconds / 60.0),
        "unique_tracks_played": len(track_counts),
        "library_total_tracks": len(all_tracks),
        "top_format": top_format,
        "top_tracks": top_tracks,
        "top_artists": top_artists,
        "top_genres": top_genres,
    }


# --- 4. Library Health & Status Dashboard ---


@router.get("/health")
def get_library_health(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Return library health metrics, storage stats, quality breakdown, and worker status."""
    fid = get_family_id(current_user)
    all_tracks = session.exec(select(Track).where(Track.family_id == fid)).all()
    format_counts: Counter = Counter()
    lossless_count = 0
    missing_cover_count = 0
    missing_genre_count = 0
    missing_file_count = 0

    for t in all_tracks:
        fmt = (t.file_format or "unknown").lower().lstrip(".")
        format_counts[fmt.upper()] += 1
        if fmt in LOSSLESS_FORMATS:
            lossless_count += 1
        if not t.cover_path:
            missing_cover_count += 1
        if not t.genre or t.genre.strip().lower() in ("unbekannt", "unknown", ""):
            missing_genre_count += 1
        if t.file_path and str(t.file_path).startswith("s3://"):
            continue
        resolved = resolve_track_file_path(t.file_path)
        if not resolved or not resolved.exists():
            missing_file_count += 1

    from app.auth import is_superadmin
    from app.services.tenant_service import get_family_storage_usage_bytes

    superadmin = is_superadmin(current_user)
    if superadmin:
        audio_bytes = storage_backend.get_audio_storage_bytes()
        cover_bytes = storage_backend.get_cover_storage_bytes()
    else:
        audio_bytes = get_family_storage_usage_bytes(session, fid)
        cover_bytes = 0

    return {
        "total_tracks": len(all_tracks),
        "lossless_tracks": lossless_count,
        "lossy_tracks": max(0, len(all_tracks) - lossless_count),
        "formats": dict(format_counts.most_common()),
        "missing_covers": missing_cover_count,
        "missing_genres": missing_genre_count,
        "missing_files": missing_file_count,
        "audio_storage_mb": round(audio_bytes / (1024 * 1024), 1),
        "cover_storage_mb": round(cover_bytes / (1024 * 1024), 1),
        "encoders": get_available_encoders() if superadmin else [],
        "is_docker": bool(os.getenv("DOCKER_ENV")) if superadmin else False,
        "backups": list_db_backups()[:5] if superadmin else [],
    }


def list_db_backups() -> List[Dict[str, Any]]:
    return storage_backend.list_backups()


def create_db_backup(max_keep: int = 10) -> Dict[str, Any]:
    return storage_backend.create_db_backup(max_keep=max_keep)


def ensure_daily_backup():
    return storage_backend.ensure_daily_backup()


@router.get("/backups")
def get_backups(current_user: User = Depends(get_current_user)):
    from app.auth import is_superadmin
    if not is_superadmin(current_user):
        raise HTTPException(status_code=403, detail="Superadmin access required.")
    return {"backups": list_db_backups()}


@router.post("/backup")
def trigger_backup(current_user: User = Depends(get_current_user)):
    from app.auth import is_superadmin
    if not is_superadmin(current_user):
        raise HTTPException(status_code=403, detail="Superadmin access required.")
    info = create_db_backup()
    return {"status": "ok", "backup": info, "message": f"Backup erstellt: {info['filename']} ({info['size_kb']} KB)"}


# Background jobs (cover fetch & audio analysis) extracted to extras_jobs.py



@router.get("/harmonic-mix")
def get_auto_harmonic_dj_mix(
    seed_track_id: Optional[int] = None,
    limit: int = 20,
    reshuffle: bool = False,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_feature("sweet_fades_auto_dj")),
):
    """Build a harmonic Auto-DJ mix for the user — using seed_track_id or automatically picking a great seed."""
    from app.services.audio_analyzer import camelot_distance

    fid = get_family_id(current_user)
    all_tracks = session.exec(select(Track).where(Track.family_id == fid)).all()
    disliked_ids = {
        d.track_id
        for d in session.exec(select(TrackDislike).where(TrackDislike.user_id == current_user.id)).all()
    }
    playable = [
        t for t in all_tracks
        if t.id not in disliked_ids and not getattr(t, "exclude_from_shuffle", False)
    ]
    if not playable:
        return {"seed": None, "tracks": [], "info": "Noch keine Titel in der Mediathek."}

    seed: Optional[Track] = None
    if seed_track_id is not None:
        seed = next((t for t in playable if t.id == seed_track_id), None)

    if seed is None:
        analyzed_playable = [t for t in playable if t.bpm is not None]
        pool = analyzed_playable if analyzed_playable else playable
        tracks_by_id = {t.id: t for t in pool if t.id is not None}
        user_events = session.exec(select(PlayEvent).where(PlayEvent.user_id == current_user.id)).all()
        user_favs = session.exec(select(Favorite).where(Favorite.user_id == current_user.id)).all()
        user_likes = session.exec(select(TrackLike).where(TrackLike.user_id == current_user.id)).all()
        weights = _collect_user_track_weights(
            current_user.id, tracks_by_id, user_events, user_favs, user_likes, []
        )
        if weights:
            ranked_seeds = sorted(weights.keys(), key=lambda tid: weights[tid], reverse=True)
            top_pool = [tracks_by_id[tid] for tid in ranked_seeds[:12] if tid in tracks_by_id]
            seed = random.choice(top_pool) if (reshuffle and len(top_pool) > 1) else top_pool[0]
        else:
            seed = random.choice(pool) if (reshuffle and len(pool) > 1) else pool[0]

    candidates = [t for t in playable if t.id != seed.id]
    seed_bpm = seed.bpm or 115.0
    seed_energy = seed.energy if seed.energy is not None else 0.5
    seed_val = seed.valence if seed.valence is not None else 0.5

    def _score(tr: Track) -> float:
        cam_d = camelot_distance(seed.camelot_key, tr.camelot_key)
        bpm_diff = abs((tr.bpm or seed_bpm) - seed_bpm)
        bpm_diff = min(bpm_diff, abs((tr.bpm or seed_bpm) * 2 - seed_bpm), abs((tr.bpm or seed_bpm) / 2 - seed_bpm))
        energy_diff = abs((tr.energy if tr.energy is not None else 0.5) - seed_energy)
        val_diff = abs((tr.valence if tr.valence is not None else 0.5) - seed_val)
        genre_bonus = -0.8 if (seed.genre and tr.genre and seed.genre.lower() == tr.genre.lower()) else 0.0
        unanalyzed_penalty = 3.0 if tr.bpm is None else 0.0
        jitter = random.uniform(0.0, 0.9) if reshuffle else 0.0
        return cam_d * 2.2 + (bpm_diff / 8.0) + energy_diff * 4.0 + val_diff * 2.0 + genre_bonus + unanalyzed_penalty + jitter

    candidates.sort(key=_score)
    pool_limit = max(1, min(limit - 1, 40))
    # Select a slightly wider harmonic pool, then chain song-to-song (A -> B -> C) instead of seed-distance sorting
    harmonic_pool = [seed] + candidates[: min(len(candidates), max(pool_limit, int(pool_limit * 1.4)))]
    chained = sequence_tracks_for_radio(
        harmonic_pool,
        seed_track=seed,
        pacing="steady",
        base_energy=seed_energy,
        artist_gap=3,
        album_gap=2,
    )
    chosen = chained[: pool_limit + 1]
    bpm_label = f"{round(seed.bpm)} BPM" if seed.bpm else "? BPM"
    key_label = seed.musical_key or "?"
    cam_label = f" ({seed.camelot_key})" if seed.camelot_key else ""
    return {
        "seed": seed,
        "tracks": chosen,
        "info": f"Harmonischer DJ-Mix ab {bpm_label} · {key_label}{cam_label}",
    }


@router.get("/dna-mix")
def get_user_dna_mix(
    limit: int = 25,
    reshuffle: bool = False,
    cluster_id: Optional[str] = Query(default=None, max_length=64),
    tz_offset_minutes: int = Query(default=0, ge=-840, le=840),
    session: Session = Depends(get_session),
    current_user: User = Depends(require_feature("audio_analysis_mood_radar")),
):
    """Return per-user Smart DNA Mix (cluster-aware + radio-sequenced, unlocked after >= 10 signal points)."""
    required_signals = 10
    min_unique_tracks = 3

    fid = get_family_id(current_user)
    all_tracks = session.exec(select(Track).where(Track.family_id == fid)).all()
    tracks_by_id = {t.id: t for t in all_tracks if t.id is not None}

    user_events = session.exec(select(PlayEvent).where(PlayEvent.user_id == current_user.id)).all()
    user_favs = session.exec(select(Favorite).where(Favorite.user_id == current_user.id)).all()
    user_likes = session.exec(select(TrackLike).where(TrackLike.user_id == current_user.id)).all()
    user_dislikes = session.exec(select(TrackDislike).where(TrackDislike.user_id == current_user.id)).all()

    valid_plays = [ev for ev in user_events if not ev.skipped and ev.track_id in tracks_by_id]
    plays_count = len(valid_plays)
    likes_count = len(user_likes)
    dislikes_count = len(user_dislikes)
    favorites_count = len(user_favs)

    signal_score = plays_count + (likes_count + dislikes_count) * 2 + favorites_count * 3

    weights = _collect_user_track_weights(
        current_user.id, tracks_by_id, user_events, user_favs, user_likes, user_dislikes
    )
    weighted_tracks = [(tracks_by_id[tid], w) for tid, w in weights.items() if tid in tracks_by_id]
    u_dna = _compute_weighted_dna(weighted_tracks)
    unique_tracks = u_dna["personal_tracks_count"]

    unlocked = signal_score >= required_signals and unique_tracks >= min_unique_tracks

    profile = build_user_taste_profile(session, current_user, all_tracks)
    local_now = datetime.now(timezone.utc) - timedelta(minutes=tz_offset_minutes)
    daypart = compute_daypart_profile(local_now.hour, is_weekend=local_now.weekday() >= 5)
    clusters = detect_taste_clusters(all_tracks, profile, max_clusters=4)
    active_cluster = pick_active_cluster(clusters, daypart["target_energy"], preferred_cluster_id=cluster_id)

    mix_tracks: List[Track] = []
    if unlocked:
        disliked_ids = {d.track_id for d in user_dislikes}
        # Use coherent cluster center instead of a lukewarm global average when available
        target_e = active_cluster.avg_energy if active_cluster else (u_dna["avg_energy"] / 100.0)
        target_v = active_cluster.avg_valence if active_cluster else (u_dna["avg_valence"] / 100.0)
        target_bpm = (active_cluster.avg_bpm if (active_cluster and active_cluster.avg_bpm) else u_dna["avg_bpm"]) or 115.0
        max_w = max(weights.values()) if weights else 1.0

        candidates = [
            t for t in all_tracks
            if t.id not in disliked_ids
            and not getattr(t, "exclude_from_shuffle", False)
            and t.energy is not None
            and t.valence is not None
        ]
        if not candidates:
            candidates = [
                t for t in all_tracks
                if t.id not in disliked_ids and not getattr(t, "exclude_from_shuffle", False)
            ]

        def _dna_score(tr: Track) -> float:
            e = tr.energy if tr.energy is not None else 0.5
            v = tr.valence if tr.valence is not None else 0.5
            mood_dist = ((e - target_e) ** 2 + (v - target_v) ** 2) * 3.0
            bpm_diff = abs((tr.bpm or target_bpm) - target_bpm) / 40.0
            affinity = min(1.0, weights.get(tr.id, 0.0) / max_w) if tr.id in weights else 0.0
            cluster_bonus = (
                -0.32
                if (active_cluster is not None and get_genre_family(tr.genre) == active_cluster.family)
                else 0.0
            )
            key_bonus = -0.15 if (u_dna["top_key"] and tr.musical_key == u_dna["top_key"]) else 0.0
            jitter = random.uniform(0.0, 0.35) if reshuffle else random.uniform(0.0, 0.08)
            return mood_dist + bpm_diff - (0.35 * affinity) + cluster_bonus + key_bonus + jitter

        candidates.sort(key=_dna_score)
        safe_lim = max(1, min(limit, 50))
        pool = candidates[: min(len(candidates), max(safe_lim, int(safe_lim * 1.4)))]
        mix_tracks = sequence_tracks_for_radio(
            pool,
            pacing=daypart["pacing"],
            base_energy=target_e,
            artist_gap=4,
            album_gap=2,
        )[:safe_lim]

    return {
        "unlocked": unlocked,
        "username": current_user.username,
        "signal_score": signal_score,
        "required_signals": required_signals,
        "unique_tracks": unique_tracks,
        "min_unique_tracks": min_unique_tracks,
        "plays_count": plays_count,
        "likes_count": likes_count,
        "dislikes_count": dislikes_count,
        "favorites_count": favorites_count,
        "dna": {
            "avg_bpm": u_dna["avg_bpm"],
            "avg_energy": u_dna["avg_energy"],
            "avg_valence": u_dna["avg_valence"],
            "top_key": u_dna["top_key"],
            "top_mood": u_dna["top_mood"],
        },
        "active_cluster": active_cluster.to_dict() if active_cluster else None,
        "clusters": [c.to_dict() for c in clusters],
        "tracks": mix_tracks,
    }


@router.get("/harmonic-mix/{track_id}")
def get_harmonic_auto_dj_mix(
    track_id: int,
    limit: int = 20,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_feature("sweet_fades_auto_dj")),
):
    """Build a harmonic Auto-DJ mix chained by Camelot Wheel compatibility, BPM & energy."""
    from app.services.audio_analyzer import camelot_distance

    fid = get_family_id(current_user)
    seed = session.get(Track, track_id)
    if not seed or int(getattr(seed, "family_id", 1) or 1) != fid:
        raise HTTPException(status_code=404, detail="Track not found")

    all_tracks = session.exec(select(Track).where(Track.family_id == fid)).all()
    candidates = [t for t in all_tracks if t.id != seed.id and not getattr(t, "exclude_from_shuffle", False)]

    seed_bpm = seed.bpm or 115.0
    seed_energy = seed.energy if seed.energy is not None else 0.5
    seed_val = seed.valence if seed.valence is not None else 0.5

    def _score(tr: Track) -> float:
        cam_d = camelot_distance(seed.camelot_key, tr.camelot_key)
        bpm_diff = abs((tr.bpm or seed_bpm) - seed_bpm)
        # Allow half/double time harmony
        bpm_diff = min(bpm_diff, abs((tr.bpm or seed_bpm) * 2 - seed_bpm), abs((tr.bpm or seed_bpm) / 2 - seed_bpm))
        energy_diff = abs((tr.energy if tr.energy is not None else 0.5) - seed_energy)
        val_diff = abs((tr.valence if tr.valence is not None else 0.5) - seed_val)
        genre_bonus = -0.8 if (seed.genre and tr.genre and seed.genre.lower() == tr.genre.lower()) else 0.0
        unanalyzed_penalty = 3.0 if tr.bpm is None else 0.0
        return cam_d * 2.2 + (bpm_diff / 8.0) + energy_diff * 4.0 + val_diff * 2.0 + genre_bonus + unanalyzed_penalty

    candidates.sort(key=_score)
    pool_limit = max(1, min(limit - 1, 40))
    harmonic_pool = [seed] + candidates[: min(len(candidates), max(pool_limit, int(pool_limit * 1.4)))]
    chosen = sequence_tracks_for_radio(
        harmonic_pool,
        seed_track=seed,
        pacing="steady",
        base_energy=seed_energy,
        artist_gap=3,
        album_gap=2,
    )[: pool_limit + 1]
    return {
        "seed": seed,
        "tracks": chosen,
        "info": f"Harmonischer DJ-Mix ab {seed.bpm or '?'} BPM · {seed.musical_key or '?'} ({seed.camelot_key or '-'})",
    }


def _compute_weighted_dna(weighted_tracks: List[tuple]) -> dict:
    """Compute weighted Music DNA statistics (BPM, energy, valence, loudness, key, moods)."""
    valid = [(t, w) for t, w in weighted_tracks if t is not None and t.bpm is not None and w > 0]
    if not valid:
        return {
            "has_personal_data": False,
            "personal_tracks_count": 0,
            "avg_bpm": 0,
            "avg_energy": 0,
            "avg_valence": 50,
            "avg_loudness_lufs": 0,
            "top_key": None,
            "top_mood": None,
            "moods": [],
        }

    total_w = sum(w for _, w in valid)
    avg_bpm = round(sum((t.bpm or 0.0) * w for t, w in valid) / total_w, 1)
    avg_energy = round(sum((t.energy if t.energy is not None else 0.5) * w for t, w in valid) / total_w * 100)
    avg_valence = round(sum((t.valence if t.valence is not None else 0.5) * w for t, w in valid) / total_w * 100)

    lufs_items = [(t.loudness_lufs, w) for t, w in valid if t.loudness_lufs is not None]
    if lufs_items:
        lufs_w = sum(w for _, w in lufs_items)
        avg_lufs = round(sum(val * w for val, w in lufs_items) / lufs_w, 1)
    else:
        avg_lufs = -14.0

    key_weights: Dict[str, float] = {}
    mood_weights: Dict[str, float] = {}
    mood_track_counts: Counter = Counter()
    for t, w in valid:
        if t.musical_key:
            key_weights[t.musical_key] = key_weights.get(t.musical_key, 0.0) + w
        if t.mood_label:
            mood_weights[t.mood_label] = mood_weights.get(t.mood_label, 0.0) + w
            mood_track_counts[t.mood_label] += 1

    top_key = max(key_weights.items(), key=lambda kv: kv[1])[0] if key_weights else None
    sorted_moods = sorted(mood_weights.items(), key=lambda kv: kv[1], reverse=True)
    top_mood = sorted_moods[0][0] if sorted_moods else None
    mood_total_w = sum(mood_weights.values()) or 1.0
    moods = [
        {
            "label": label,
            "count": mood_track_counts[label],
            "percent": round((w / mood_total_w) * 100),
        }
        for label, w in sorted_moods
    ]

    return {
        "has_personal_data": True,
        "personal_tracks_count": len(valid),
        "avg_bpm": avg_bpm,
        "avg_energy": avg_energy,
        "avg_valence": avg_valence,
        "avg_loudness_lufs": avg_lufs,
        "top_key": top_key,
        "top_mood": top_mood,
        "moods": moods,
    }


def _collect_user_track_weights(
    user_id: int,
    tracks_by_id: Dict[int, Track],
    play_events: List[PlayEvent],
    favorites: List[Favorite],
    likes: List[TrackLike],
    dislikes: List[TrackDislike],
) -> Dict[int, float]:
    """Aggregate per-user affinity weights from listening history, favorites, and likes."""
    disliked_ids = {d.track_id for d in dislikes if d.user_id == user_id}
    weights: Dict[int, float] = {}

    for ev in play_events:
        if ev.user_id != user_id or ev.skipped or ev.track_id in disliked_ids:
            continue
        if ev.track_id not in tracks_by_id:
            continue
        w = 1.5 if ev.completed else 1.0
        weights[ev.track_id] = weights.get(ev.track_id, 0.0) + w

    for fav in favorites:
        if fav.user_id != user_id or fav.track_id in disliked_ids or fav.track_id not in tracks_by_id:
            continue
        weights[fav.track_id] = weights.get(fav.track_id, 0.0) + 3.0

    for lk in likes:
        if lk.user_id != user_id or lk.track_id in disliked_ids or lk.track_id not in tracks_by_id:
            continue
        weights[lk.track_id] = weights.get(lk.track_id, 0.0) + 2.0

    return weights


@router.get("/mood-radar")
def get_mood_radar_mix(
    energy: float = 0.5,
    valence: float = 0.5,
    limit: int = 25,
    user_id: Optional[int] = None,
    scope: str = "user",
    session: Session = Depends(get_session),
    current_user: User = Depends(require_feature("audio_analysis_mood_radar")),
):
    """Return tracks closest to the selected (energy, valence) point on the 2D Mood Radar.
    Defaults to user-personalized ranking (scope='user'); pass scope='family' for the whole library.
    """
    fid = get_family_id(current_user)
    e_target = max(0.0, min(1.0, energy))
    v_target = max(0.0, min(1.0, valence))
    target_scope = "family" if scope == "family" else "user"
    target_user_id = current_user.id
    if target_scope == "user" and user_id is not None:
        cand_user = session.get(User, user_id)
        if cand_user and int(getattr(cand_user, "family_id", 1) or 1) == fid:
            target_user_id = cand_user.id

    analyzed = [
        t for t in session.exec(select(Track).where(Track.family_id == fid, Track.energy != None, Track.valence != None)).all()  # noqa: E711
        if not getattr(t, "exclude_from_shuffle", False)
    ]
    if not analyzed:
        return {"tracks": [], "analyzed_count": 0, "scope": target_scope, "user_id": target_user_id}

    if target_scope == "user":
        disliked_ids = {
            d.track_id
            for d in session.exec(select(TrackDislike).where(TrackDislike.user_id == target_user_id)).all()
        }
        filtered = [t for t in analyzed if t.id not in disliked_ids]
        if filtered:
            analyzed = filtered

        tracks_by_id = {t.id: t for t in analyzed if t.id is not None}
        user_events = session.exec(select(PlayEvent).where(PlayEvent.user_id == target_user_id)).all()
        user_favs = session.exec(select(Favorite).where(Favorite.user_id == target_user_id)).all()
        user_likes = session.exec(select(TrackLike).where(TrackLike.user_id == target_user_id)).all()
        weights = _collect_user_track_weights(
            target_user_id, tracks_by_id, user_events, user_favs, user_likes, []
        )
        max_w = max(weights.values()) if weights else 0.0

        def _personal_mood_score(t: Track) -> float:
            dist_sq = (t.energy - e_target) ** 2 + (t.valence - v_target) ** 2
            if max_w > 0 and t.id in weights:
                # Subtle personal affinity pull so user's preferred songs surface first in the chosen mood zone
                affinity = min(1.0, weights[t.id] / max_w)
                return dist_sq - (0.045 * affinity)
            return dist_sq

        analyzed.sort(key=_personal_mood_score)
    else:
        analyzed.sort(
            key=lambda t: ((t.energy - e_target) ** 2 + (t.valence - v_target) ** 2)
        )

    return {
        "energy": e_target,
        "valence": v_target,
        "scope": target_scope,
        "user_id": target_user_id if target_scope == "user" else None,
        "analyzed_count": len(analyzed),
        "tracks": analyzed[: max(1, min(limit, 50))],
    }


@router.get("/music-dna")
def get_music_dna(
    user_id: Optional[int] = None,
    scope: str = "user",
    session: Session = Depends(get_session),
    current_user: User = Depends(require_feature("audio_analysis_mood_radar")),
):
    """Return musical DNA profile — personalized per user by default, plus all family members' DNA."""
    fid = get_family_id(current_user)
    all_tracks = session.exec(select(Track).where(Track.family_id == fid)).all()
    analyzed = [t for t in all_tracks if t.bpm is not None]
    tracks_by_id = {t.id: t for t in all_tracks if t.id is not None}

    users = session.exec(select(User).where(User.family_id == fid)).all()
    users_by_id = {u.id: u for u in users if u.id is not None}
    fam_user_ids = list(users_by_id.keys())

    target_scope = "family" if scope == "family" else "user"
    target_user_id = (
        user_id
        if (target_scope == "user" and user_id is not None and user_id in users_by_id)
        else current_user.id
    )

    all_events = session.exec(select(PlayEvent).where(PlayEvent.user_id.in_(fam_user_ids))).all() if fam_user_ids else []
    all_favs = session.exec(select(Favorite).where(Favorite.user_id.in_(fam_user_ids))).all() if fam_user_ids else []
    all_likes = session.exec(select(TrackLike).where(TrackLike.user_id.in_(fam_user_ids))).all() if fam_user_ids else []
    all_dislikes = session.exec(select(TrackDislike).where(TrackDislike.user_id.in_(fam_user_ids))).all() if fam_user_ids else []

    # Build DNA summary for every family member (current user first)
    ordered_users = sorted(
        users,
        key=lambda u: (0 if u.id == current_user.id else 1, (u.username or "").lower()),
    )
    family_members = []
    member_dna_map: Dict[int, dict] = {}
    for u in ordered_users:
        if u.id is None:
            continue
        u_weights = _collect_user_track_weights(
            u.id, tracks_by_id, all_events, all_favs, all_likes, all_dislikes
        )
        u_weighted_tracks = [(tracks_by_id[tid], w) for tid, w in u_weights.items() if tid in tracks_by_id]
        u_dna = _compute_weighted_dna(u_weighted_tracks)
        member_dna_map[u.id] = u_dna
        family_members.append({
            "user_id": u.id,
            "username": u.username,
            "is_current_user": u.id == current_user.id,
            "has_personal_data": u_dna["has_personal_data"],
            "personal_tracks_count": u_dna["personal_tracks_count"],
            "avg_bpm": u_dna["avg_bpm"],
            "avg_energy": u_dna["avg_energy"],
            "avg_valence": u_dna["avg_valence"],
            "avg_loudness_lufs": u_dna["avg_loudness_lufs"],
            "top_key": u_dna["top_key"],
            "top_mood": u_dna["top_mood"],
        })

    if target_scope == "family":
        active_dna = _compute_weighted_dna([(t, 1.0) for t in analyzed])
        selected_username = "Familie"
    else:
        active_dna = member_dna_map.get(target_user_id) or _compute_weighted_dna([])
        selected_username = users_by_id[target_user_id].username if target_user_id in users_by_id else current_user.username

    return {
        "scope": target_scope,
        "selected_user_id": target_user_id if target_scope == "user" else None,
        "selected_username": selected_username,
        "has_personal_data": active_dna["has_personal_data"],
        "personal_tracks_count": active_dna["personal_tracks_count"],
        "total_tracks": len(all_tracks),
        "analyzed_tracks": len(analyzed),
        "avg_bpm": active_dna["avg_bpm"],
        "avg_energy": active_dna["avg_energy"],
        "avg_valence": active_dna["avg_valence"],
        "avg_loudness_lufs": active_dna["avg_loudness_lufs"],
        "top_key": active_dna["top_key"],
        "top_mood": active_dna["top_mood"],
        "moods": active_dna["moods"],
        "family_members": family_members,
    }


@router.get("/sync-manifest")
def get_https_sync_manifest(
    session: Session = Depends(get_session),
    current_user: User = Depends(require_feature("offline_batch")),
):
    """Lightweight HTTPS Delta-Sync manifest for the cross-platform Desktop App (macOS/Win/Linux)."""
    fid = get_family_id(current_user)
    tracks = session.exec(select(Track).where(Track.family_id == fid)).all()
    items = []
    for t in tracks:
        items.append({
            "id": t.id,
            "title": t.title,
            "artist": t.artist,
            "album": t.album,
            "file_format": t.file_format,
            "filename": os.path.basename(t.file_path) if t.file_path else "",
            "created_at": t.created_at.isoformat() if t.created_at else "",
        })
    return {
        "count": len(items),
        "tracks": items,
    }


# Plan status, feature stats, admin KPIs, download events & push test extracted to extras_admin.py


@router.get("/gamification")
def get_family_gamification(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Family Trends (7d), personal XP/Level, Listening Streak, Badges, and friendly Leaderboard."""
    from app.models import Favorite, Playlist

    now = datetime.now(timezone.utc)
    since_7d = now - timedelta(days=7)

    fid = get_family_id(current_user)
    users = session.exec(select(User).where(User.family_id == fid)).all()
    fam_user_ids = [u.id for u in users if u.id is not None]
    tracks = session.exec(select(Track).where(Track.family_id == fid)).all()
    all_plays = session.exec(select(PlayEvent).where(PlayEvent.user_id.in_(fam_user_ids))).all() if fam_user_ids else []
    user_favs = session.exec(select(Favorite).where(Favorite.user_id == current_user.id)).all()
    user_tips = session.exec(select(FamilyTip).where(FamilyTip.from_user_id == current_user.id)).all()
    user_playlists = session.exec(select(Playlist).where(Playlist.user_id == current_user.id)).all()

    track_map = {t.id: t for t in tracks}
    user_map = {u.id: u.username for u in users}

    def _as_utc(dt: Optional[datetime]) -> datetime:
        if not dt:
            return datetime.min.replace(tzinfo=timezone.utc)
        return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)

    # Personal stats & streak
    my_plays = [p for p in all_plays if p.user_id == current_user.id]
    my_days = sorted({_as_utc(p.played_at).date() for p in my_plays}, reverse=True)
    streak_days = 0
    today = now.date()
    if my_days:
        cursor = today if my_days[0] == today else (today - timedelta(days=1) if my_days[0] == today - timedelta(days=1) else None)
        day_set = set(my_days)
        while cursor and cursor in day_set:
            streak_days += 1
            cursor = cursor - timedelta(days=1)

    my_genres = set()
    night_owl = False
    for p in my_plays:
        tr = track_map.get(p.track_id)
        if tr and tr.genre and tr.genre.lower() not in ("unbekannt", "unknown"):
            my_genres.add(tr.genre.strip().lower())
        if _as_utc(p.played_at).hour >= 22 or _as_utc(p.played_at).hour < 4:
            night_owl = True

    my_uploads = sum(1 for t in tracks if t.uploader_id == current_user.id)

    # XP & Level calculation
    xp = (
        len(my_plays) * 5
        + len(user_favs) * 10
        + len(user_tips) * 25
        + len(user_playlists) * 20
        + len(my_genres) * 15
        + streak_days * 15
    )
    levels = [
        (0, "Neuling"),
        (50, "Musikfan"),
        (200, "Platten-Sammler"),
        (500, "Vinyl-Kenner"),
        (1200, "Hi-Fi-Legende"),
    ]
    level_idx = 0
    for idx, (req_xp, _name) in enumerate(levels):
        if xp >= req_xp:
            level_idx = idx
    cur_floor, level_name = levels[level_idx]
    next_xp = levels[level_idx + 1][0] if level_idx + 1 < len(levels) else cur_floor
    progress_pct = 100 if level_idx + 1 >= len(levels) else min(100, round(((xp - cur_floor) / max(1, next_xp - cur_floor)) * 100))

    badges = [
        {
            "id": "archivar",
            "emoji": "💿",
            "title": "Musik-Archivar",
            "desc": "Eigene Musik importiert oder Mediathek ≥ 50 Titel",
            "unlocked": my_uploads >= 1 or len(tracks) >= 50,
        },
        {
            "id": "hearts",
            "emoji": "❤️",
            "title": "Herzens-Sammler",
            "desc": f"{len(user_favs)}/5 Favoriten gespeichert",
            "unlocked": len(user_favs) >= 5,
        },
        {
            "id": "dj",
            "emoji": "💡",
            "title": "Familien-DJ",
            "desc": f"{len(user_tips)} Familien-Tipps geteilt",
            "unlocked": len(user_tips) >= 1,
        },
        {
            "id": "streak",
            "emoji": "🔥",
            "title": "Hör-Serie",
            "desc": f"{streak_days}/3 Tage in Folge gehört",
            "unlocked": streak_days >= 3,
        },
        {
            "id": "explorer",
            "emoji": "🌍",
            "title": "Genre-Entdecker",
            "desc": f"{len(my_genres)}/5 Genres entdeckt",
            "unlocked": len(my_genres) >= 5,
        },
        {
            "id": "nightowl",
            "emoji": "🌙",
            "title": "Nacht-Eule",
            "desc": "Musik nach 22:00 Uhr gehört",
            "unlocked": night_owl,
        },
    ]

    # Family Trends (last 7 days)
    track_counts_7d: Counter = Counter()
    artist_counts_7d: Counter = Counter()
    mood_counts_7d: Counter = Counter()
    user_plays_7d: Counter = Counter()
    user_seconds_7d: Counter = Counter()

    for p in all_plays:
        if _as_utc(p.played_at) < since_7d:
            continue
        if p.user_id:
            user_plays_7d[p.user_id] += 1
        tr = track_map.get(p.track_id)
        if tr:
            track_counts_7d[tr.id] += 1
            if tr.artist:
                artist_counts_7d[tr.artist] += 1
            if tr.mood_label:
                mood_counts_7d[tr.mood_label] += 1
            if p.user_id:
                user_seconds_7d[p.user_id] += int(tr.duration or 180)

    trending_tracks = []
    for tid, cnt in track_counts_7d.most_common(5):
        tr = track_map.get(tid)
        if tr:
            trending_tracks.append({"plays": cnt, "track": tr})

    leaderboard = []
    for uid, cnt in user_plays_7d.most_common(8):
        leaderboard.append({
            "username": user_map.get(uid, "Familie"),
            "plays_7d": cnt,
            "minutes_7d": round(user_seconds_7d[uid] / 60),
            "is_me": uid == current_user.id,
        })

    return {
        "me": {
            "username": current_user.username,
            "xp": xp,
            "level_number": level_idx + 1,
            "level_name": level_name,
            "next_level_xp": next_xp,
            "progress_pct": progress_pct,
            "streak_days": streak_days,
            "total_plays": len(my_plays),
            "badges": badges,
        },
        "trends": {
            "tracks": trending_tracks,
            "artists": [{"artist": a, "plays": c} for a, c in artist_counts_7d.most_common(5)],
            "top_mood": mood_counts_7d.most_common(1)[0][0] if mood_counts_7d else None,
        },
        "leaderboard": leaderboard,
    }


@router.get("/legal")
def get_legal_imprint():
    """Public legal/imprint metadata loaded strictly from environment variables (no hardcoded PII)."""
    return {
        "name": (os.getenv("IMPRINT_NAME") or "MiaMusica Betreiber (bitte in .env konfigurieren)").strip(),
        "address": (os.getenv("IMPRINT_ADDRESS") or "Adresse nicht konfiguriert (IMPRINT_ADDRESS in .env)").strip(),
        "email": (os.getenv("IMPRINT_EMAIL") or "kontakt@example.com").strip(),
        "country": (os.getenv("IMPRINT_COUNTRY") or "Schweiz").strip(),
        "domain": (os.getenv("APP_DOMAIN") or "").strip(),
    }


# --- Local Zero-Cost Chat & Voice DJ Assistant ("Mia") ---

from app.services.mia_assistant_service import (
    AssistantQueryRequest,
    handle_mia_assistant_query,
)


class AssistantSavePlaylistRequest(BaseModel):
    name: str
    track_ids: List[int]
    is_shared: bool = False


@router.post("/assistant")
def mia_local_assistant(
    payload: AssistantQueryRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """100% local, zero-cost (with optional opt-in LLM fallback) German/English music & navigation assistant."""
    return handle_mia_assistant_query(payload=payload, session=session, current_user=current_user)


@router.post("/assistant/save-playlist")
def mia_save_mix_as_playlist(
    payload: AssistantSavePlaylistRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Atomically saves a Mia-curated track list as a user playlist (strictly family-scoped)."""
    from app.models import Playlist, PlaylistItem

    fid = get_family_id(current_user)
    clean_name = (payload.name or "").strip()[:120] or "DJ Allegra Mix"
    unique_ids: List[int] = []
    seen: set[int] = set()
    for tid in payload.track_ids[:100]:
        if isinstance(tid, int) and tid not in seen:
            seen.add(tid)
            unique_ids.append(tid)
    if not unique_ids:
        raise HTTPException(status_code=400, detail="Keine gültigen Songs für die Playlist angegeben.")

    valid_tracks = session.exec(
        select(Track).where(Track.family_id == fid, Track.id.in_(unique_ids))
    ).all()
    valid_id_set = {t.id for t in valid_tracks if t.id is not None}
    ordered_valid = [tid for tid in unique_ids if tid in valid_id_set]
    if not ordered_valid:
        raise HTTPException(status_code=404, detail="Keine passenden Songs in deiner Mediathek gefunden.")

    playlist = Playlist(
        name=clean_name,
        user_id=current_user.id,
        family_id=fid,
        is_shared=bool(payload.is_shared),
    )
    session.add(playlist)
    session.commit()
    session.refresh(playlist)

    for pos, tid in enumerate(ordered_valid):
        session.add(PlaylistItem(playlist_id=playlist.id, track_id=tid, position=pos))
    session.commit()

    return {
        "id": playlist.id,
        "name": playlist.name,
        "track_count": len(ordered_valid),
    }


# Mount focused sub-routers (preserving exact /api/extras/* paths)
from app.routers import (
    extras_admin,
    extras_audio_prefs,
    extras_family,
    extras_jobs,
    extras_party,
    extras_sharing,
    extras_trends,
)
router.include_router(extras_party.router)
router.include_router(extras_family.router)
router.include_router(extras_trends.router)
router.include_router(extras_sharing.router)
router.include_router(extras_jobs.router)
router.include_router(extras_admin.router)
router.include_router(extras_audio_prefs.router)
