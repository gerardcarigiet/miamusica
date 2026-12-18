import math
import os
import random
import re
from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional, Set, Tuple
import requests
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlmodel import Session, select
from app.database import get_session
from app.models import (
    Favorite,
    PlayEvent,
    RecommendationFeedback,
    RecommendationImpression,
    Track,
    TrackDislike,
    TrackLike,
    User,
    utcnow,
)
from app.auth import get_current_user
from app.services.taste_service import aggregate_artist_feedback, normalize_meta

router = APIRouter(prefix="/api/recommendations", tags=["recommendations"])

PLAY_COOLDOWN_DAYS = 14
GEM_MIN_QUIET_DAYS = 30
IMPRESSION_COOLDOWN_DAYS = 3
IMPRESSION_RETENTION_DAYS = 30

_GENERIC_ARTISTS = {
    "",
    "unknown",
    "unknown artist",
    "unbekannt",
    "various",
    "various artists",
    "diverse",
    "va",
    "v.a.",
    "sampler",
    "compilation",
    "soundtrack",
}

_GENERIC_GENRES = {"", "unbekannt", "unknown", "other", "misc", "general", "none"}
_SPAM_TITLE_PATTERNS = ("karaoke", "in the style of", "tribute to", "made famous by")
_TITLE_EDITION_SUFFIX_RE = re.compile(
    r"\s*[-–—]\s*(?:\d{4}\s+)?(?:"
    r"remaster(?:ed)?(?:\s+\d{4})?|"
    r"radio\s+edit|"
    r"single\s+(?:version|edit|mix)|"
    r"album\s+version|"
    r"live(?:\s+.*)?|"
    r"acoustic(?:\s+.*)?|"
    r"deluxe(?:\s+.*)?|"
    r"bonus\s+track|"
    r"official\s+(?:audio|video|music\s+video)|"
    r"extended(?:\s+.*)?|"
    r"edit|mono|stereo|"
    r"anniversary(?:\s+.*)?|"
    r"remix(?:\s+.*)?"
    r")(?:\s+\d{4})?$",
    flags=re.IGNORECASE,
)


class RecommendationItem(BaseModel):
    title: str
    artist: str
    album: str
    cover_url: str
    youtube_query: str
    preview_url: Optional[str] = None
    can_download: bool = False
    source: str = "library"  # "library" | "external"
    track_id: Optional[int] = None
    reason: str = ""


class RecommendationFeedbackCreate(BaseModel):
    source: str = "library"  # "library" | "external"
    track_id: Optional[int] = None
    artist: str = ""
    title: str = ""
    action: str  # "like" | "dislike" | "dismiss"


def _norm(text: Optional[str]) -> str:
    if not text:
        return ""
    s = re.sub(r"\([^)]*\)|\[[^\]]*\]", " ", text.lower())
    s = re.sub(r"[^a-z0-9äöüß]+", " ", s).strip()
    return s


def _norm_title(text: Optional[str]) -> str:
    if not text:
        return ""
    s = re.sub(r"\([^)]*\)|\[[^\]]*\]", " ", text.strip())
    # Strip trailing edition suffixes like "- Remastered 2011" or "- Radio Edit"
    prev = None
    while prev != s:
        prev = s
        s = _TITLE_EDITION_SUFFIX_RE.sub("", s).strip()
    return _norm(s)


def _ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _is_generic_artist(artist: Optional[str]) -> bool:
    return _norm(artist) in _GENERIC_ARTISTS


def _is_generic_genre(genre: Optional[str]) -> bool:
    return _norm(genre) in _GENERIC_GENRES


def _track_to_rec(track: Track, reason: str) -> RecommendationItem:
    return RecommendationItem(
        title=track.title,
        artist=track.artist or "Unbekannt",
        album=track.album or "Single",
        cover_url=track.cover_path or "",
        youtube_query=f"{track.artist} - {track.title}",
        preview_url=None,
        can_download=False,
        source="library",
        track_id=track.id,
        reason=reason,
    )


def _parse_artist_csv(raw: Optional[str]) -> List[str]:
    if not raw:
        return []
    return [part.strip() for part in raw.split(",") if part.strip()][:25]


def _load_user_rec_feedback(
    session: Session, user_id: int
) -> Tuple[Set[int], Set[Tuple[str, str]], List[str], List[str]]:
    """
    Loads persisted per-user recommendation feedback from the DB so likes/dislikes
    hide already-rated recommendations and sync taste across all devices/players.
    Uses 90-day time-decayed net scores so a single dislike never mutes an entire artist
    (artist mute requires >= 2 dislikes and net_score <= -1.0).
    """
    rows = session.exec(
        select(RecommendationFeedback)
        .where(RecommendationFeedback.user_id == user_id)
        .order_by(RecommendationFeedback.created_at)
    ).all()

    excluded_track_ids: Set[int] = set()
    excluded_keys: Set[Tuple[str, str]] = set()

    for row in rows:
        if row.track_id is not None:
            excluded_track_ids.add(row.track_id)
        na = _norm(row.artist)
        nt = _norm_title(row.title)
        if na and nt:
            excluded_keys.add((na, nt))

    boosted, muted, summary = aggregate_artist_feedback(rows)
    db_boost = [
        name
        for _, (name, _) in sorted(boosted.items(), key=lambda item: item[1][1], reverse=True)
    ]
    db_mute = [summary[na]["artist"] for na in muted if na in summary]
    return excluded_track_ids, excluded_keys, db_boost, db_mute


def _load_recent_impressions(
    session: Session,
    user_id: int,
    source: str,
    now: datetime,
) -> Tuple[Set[int], Set[Tuple[str, str]], Dict[int, datetime], Dict[Tuple[str, str], datetime]]:
    """
    Loads recently shown recommendations for this user + source to enforce a cooldown window,
    and prunes stale impression records older than IMPRESSION_RETENTION_DAYS.
    """
    retention_cutoff = now - timedelta(days=IMPRESSION_RETENTION_DAYS)
    cooldown_cutoff = now - timedelta(days=IMPRESSION_COOLDOWN_DAYS)

    rows = session.exec(
        select(RecommendationImpression).where(
            RecommendationImpression.user_id == user_id,
            RecommendationImpression.source == source,
        )
    ).all()

    recent_track_ids: Set[int] = set()
    recent_keys: Set[Tuple[str, str]] = set()
    track_last_shown: Dict[int, datetime] = {}
    key_last_shown: Dict[Tuple[str, str], datetime] = {}
    pruned = False

    for row in rows:
        shown_ts = _ensure_utc(row.shown_at)
        if shown_ts is None or shown_ts < retention_cutoff:
            session.delete(row)
            pruned = True
            continue

        if row.track_id is not None:
            prev = track_last_shown.get(row.track_id)
            if prev is None or shown_ts > prev:
                track_last_shown[row.track_id] = shown_ts
            if shown_ts >= cooldown_cutoff:
                recent_track_ids.add(row.track_id)

        if row.norm_key and "::" in row.norm_key:
            parts = row.norm_key.split("::", 1)
            key = (parts[0], parts[1])
            if key[0] and key[1]:
                prev_k = key_last_shown.get(key)
                if prev_k is None or shown_ts > prev_k:
                    key_last_shown[key] = shown_ts
                if shown_ts >= cooldown_cutoff:
                    recent_keys.add(key)

    if pruned:
        session.commit()

    return recent_track_ids, recent_keys, track_last_shown, key_last_shown


def _record_impressions(
    session: Session,
    user_id: int,
    source: str,
    items: List[RecommendationItem],
    now: datetime,
) -> None:
    """Upsert impression timestamps for the recommendations just served to the user."""
    if not items:
        return

    existing_rows = session.exec(
        select(RecommendationImpression).where(
            RecommendationImpression.user_id == user_id,
            RecommendationImpression.source == source,
        )
    ).all()
    by_track_id: Dict[int, RecommendationImpression] = {}
    by_norm_key: Dict[str, RecommendationImpression] = {}
    for row in existing_rows:
        if row.track_id is not None:
            by_track_id[row.track_id] = row
        if row.norm_key:
            by_norm_key[row.norm_key] = row

    for item in items:
        na = _norm(item.artist)
        nt = _norm_title(item.title)
        norm_key = f"{na}::{nt}" if (na and nt) else ""

        existing = None
        if item.track_id is not None and item.track_id in by_track_id:
            existing = by_track_id[item.track_id]
        elif norm_key and norm_key in by_norm_key:
            existing = by_norm_key[norm_key]

        if existing is not None:
            existing.shown_at = now
            if item.track_id is not None:
                existing.track_id = item.track_id
            if norm_key:
                existing.norm_key = norm_key
            session.add(existing)
        else:
            new_row = RecommendationImpression(
                user_id=user_id,
                source=source,
                track_id=item.track_id,
                norm_key=norm_key,
                shown_at=now,
            )
            session.add(new_row)
            if item.track_id is not None:
                by_track_id[item.track_id] = new_row
            if norm_key:
                by_norm_key[norm_key] = new_row

    session.commit()


def _weighted_sample_artists(
    ranked: List[Tuple[str, float]],
    k: int,
) -> List[str]:
    """Weighted random sampling without replacement (Efraimidis-Spirakis) so top artists stay favored while deeper artists rotate in."""
    if len(ranked) <= k:
        items = [a for a, _ in ranked]
        random.shuffle(items)
        return items
    scored: List[Tuple[float, str]] = []
    for artist, weight in ranked:
        w = max(0.5, float(weight))
        u = max(1e-9, random.random())
        scored.append((u ** (1.0 / w), artist))
    scored.sort(key=lambda x: x[0], reverse=True)
    return [a for _, a in scored[:k]]


def _build_library_recommendations(
    session: Session,
    current_user: User,
    limit: int = 10,
    boost_artists: Optional[List[str]] = None,
    mute_artists: Optional[List[str]] = None,
    excluded_track_ids: Optional[Set[int]] = None,
    excluded_keys: Optional[Set[Tuple[str, str]]] = None,
    recent_impression_ids: Optional[Set[int]] = None,
    recent_impression_keys: Optional[Set[Tuple[str, str]]] = None,
    track_last_shown: Optional[Dict[int, datetime]] = None,
    now: Optional[datetime] = None,
) -> List[RecommendationItem]:
    from app.services.tenant_service import get_family_id
    all_tracks = session.exec(select(Track).where(Track.family_id == get_family_id(current_user))).all()
    if not all_tracks:
        return []

    now_utc = now or utcnow()
    play_cooldown_cutoff = now_utc - timedelta(days=PLAY_COOLDOWN_DAYS)
    gem_quiet_cutoff = now_utc - timedelta(days=GEM_MIN_QUIET_DAYS)
    min_utc = datetime.min.replace(tzinfo=timezone.utc)

    muted_norm: Set[str] = {_norm(a) for a in (mute_artists or []) if _norm(a)}
    boosted_list = [a for a in (boost_artists or []) if a.strip()]
    boosted_norm: Set[str] = {_norm(a) for a in boosted_list if _norm(a) and _norm(a) not in muted_norm}
    feedback_excluded_ids: Set[int] = set(excluded_track_ids or set())
    feedback_excluded_keys: Set[Tuple[str, str]] = set(excluded_keys or set())
    impression_ids: Set[int] = set(recent_impression_ids or set())
    impression_keys: Set[Tuple[str, str]] = set(recent_impression_keys or set())
    last_shown_map: Dict[int, datetime] = track_last_shown or {}

    disliked_ids: Set[int] = set(
        session.exec(
            select(TrackDislike.track_id).where(TrackDislike.user_id == current_user.id)
        ).all()
    )
    blocked_ids: Set[int] = disliked_ids | feedback_excluded_ids

    def is_hard_excluded(track: Track) -> bool:
        if not track.id or track.id in blocked_ids:
            return True
        na, nt = _norm(track.artist), _norm_title(track.title)
        if na and nt and (na, nt) in feedback_excluded_keys:
            return True
        return False

    def is_recently_shown(track: Track) -> bool:
        if track.id and track.id in impression_ids:
            return True
        na, nt = _norm(track.artist), _norm_title(track.title)
        if na and nt and (na, nt) in impression_keys:
            return True
        return False

    user_fav_ids: Set[int] = set(
        session.exec(
            select(Favorite.track_id).where(Favorite.user_id == current_user.id)
        ).all()
    )
    user_liked_ids: Set[int] = (
        set(
            session.exec(
                select(TrackLike.track_id).where(TrackLike.user_id == current_user.id)
            ).all()
        )
        | user_fav_ids
    )
    user_events = session.exec(
        select(PlayEvent).where(PlayEvent.user_id == current_user.id)
    ).all()
    user_play_counts: Counter = Counter(
        ev.track_id for ev in user_events if not ev.skipped
    )
    user_last_played_at: Dict[int, datetime] = {}
    for ev in user_events:
        if ev.track_id is None:
            continue
        ts = _ensure_utc(ev.played_at)
        if ts is not None:
            prev = user_last_played_at.get(ev.track_id)
            if prev is None or ts > prev:
                user_last_played_at[ev.track_id] = ts

    recently_played_ids: Set[int] = {
        tid for tid, ts in user_last_played_at.items() if ts >= play_cooldown_cutoff
    }
    # Only hide the very newest top-15 imports (when the library is large enough) so a bulk
    # import of hundreds of songs never locks out the entire recommendation pool.
    recently_added_ids: Set[int] = set()
    if len(all_tracks) > limit + 30:
        newest_by_created = sorted(
            [t for t in all_tracks if t.id is not None],
            key=lambda t: _ensure_utc(t.created_at) or min_utc,
            reverse=True,
        )
        for t in newest_by_created[:15]:
            if t.id is not None:
                recently_added_ids.add(t.id)

    user_skipped_ids: Set[int] = {
        ev.track_id
        for ev in user_events
        if ev.skipped and ev.track_id not in user_liked_ids
    }

    # --- Build normalized per-user taste profile (artists, genres, Camelot keys, audio centroid) ---
    artist_scores_norm: Dict[str, float] = {}
    genre_scores_norm: Dict[str, float] = {}
    camelot_scores: Counter = Counter()

    pos_e = pos_v = pos_b = pos_w = 0.0
    neg_e = neg_v = neg_b = neg_w = 0.0
    anchor_tracks: List[Tuple[float, float, float, str]] = []  # (e, v, b_norm, artist)

    def _norm_bpm(bpm: Optional[float]) -> Optional[float]:
        if bpm is None or bpm <= 0:
            return None
        return max(0.0, min(1.0, (float(bpm) - 60.0) / 140.0))

    for t in all_tracks:
        a_key = _norm(t.artist) if not _is_generic_artist(t.artist) else ""
        g_key = _norm(t.genre) if not _is_generic_genre(t.genre) else ""
        e = float(t.energy) if t.energy is not None else None
        v = float(t.valence) if t.valence is not None else None
        b = _norm_bpm(t.bpm)

        if t.id in disliked_ids:
            if a_key:
                artist_scores_norm[a_key] = artist_scores_norm.get(a_key, 0.0) - 4.0
            if g_key:
                genre_scores_norm[g_key] = genre_scores_norm.get(g_key, 0.0) - 1.5
            if e is not None and v is not None:
                neg_e += e * 3.0
                neg_v += v * 3.0
                neg_b += (b if b is not None else 0.4) * 3.0
                neg_w += 3.0
            continue

        weight = 0.0
        if t.id in user_fav_ids:
            weight += 6.0
        elif t.id in user_liked_ids:
            weight += 3.5
        own_plays = user_play_counts.get(t.id, 0)
        if own_plays > 0:
            weight += min(4.0, float(own_plays))
        if t.id in user_skipped_ids:
            weight -= 1.5

        if weight > 0:
            if a_key:
                artist_scores_norm[a_key] = artist_scores_norm.get(a_key, 0.0) + weight
            if g_key:
                genre_scores_norm[g_key] = genre_scores_norm.get(g_key, 0.0) + weight
            if getattr(t, "camelot_key", None):
                camelot_scores[str(t.camelot_key).strip().upper()] += weight
            if e is not None and v is not None:
                pos_e += e * weight
                pos_v += v * weight
                pos_b += (b if b is not None else 0.4) * weight
                pos_w += weight
                if t.id in user_liked_ids and a_key and len(anchor_tracks) < 60:
                    anchor_tracks.append((e, v, b if b is not None else 0.4, (t.artist or "").strip()))
        elif weight < 0 and e is not None and v is not None:
            neg_e += e * 1.0
            neg_v += v * 1.0
            neg_b += (b if b is not None else 0.4) * 1.0
            neg_w += 1.0

    for a_key in boosted_norm:
        artist_scores_norm[a_key] = artist_scores_norm.get(a_key, 0.0) + 8.0

    has_pos_centroid = pos_w >= 2.0
    pos_centroid = (pos_e / pos_w, pos_v / pos_w, pos_b / pos_w) if has_pos_centroid else None
    has_neg_centroid = neg_w >= 2.0
    neg_centroid = (neg_e / neg_w, neg_v / neg_w, neg_b / neg_w) if has_neg_centroid else None
    top_camelot_keys = {k for k, _ in camelot_scores.most_common(4)}

    def _audio_sim(track: Track) -> Optional[float]:
        if not pos_centroid or track.energy is None or track.valence is None:
            return None
        te = float(track.energy)
        tv = float(track.valence)
        tb = _norm_bpm(track.bpm)
        tb_val = tb if tb is not None else pos_centroid[2]
        # Normalized L2 distance in [0, 1]
        d_pos = math.sqrt(
            (te - pos_centroid[0]) ** 2
            + (tv - pos_centroid[1]) ** 2
            + 0.65 * (tb_val - pos_centroid[2]) ** 2
        ) / math.sqrt(2.65)
        sim = 1.0 - d_pos
        if neg_centroid:
            d_neg = math.sqrt(
                (te - neg_centroid[0]) ** 2
                + (tv - neg_centroid[1]) ** 2
                + 0.65 * (tb_val - neg_centroid[2]) ** 2
            ) / math.sqrt(2.65)
            if d_neg < d_pos:
                sim -= 0.55 * (d_pos - d_neg)
        return max(-0.5, min(1.0, sim))

    def _closest_anchor_artist(track: Track) -> Optional[str]:
        if not anchor_tracks or track.energy is None or track.valence is None:
            return None
        te, tv = float(track.energy), float(track.valence)
        tb = _norm_bpm(track.bpm)
        tb_val = tb if tb is not None else 0.4
        own_a = _norm(track.artist)
        best_d = 999.0
        best_art = None
        for ae, av, ab, a_name in anchor_tracks:
            if _norm(a_name) == own_a:
                continue
            d = math.sqrt((te - ae) ** 2 + (tv - av) ** 2 + 0.65 * (tb_val - ab) ** 2)
            if d < best_d:
                best_d = d
                best_art = a_name
        return best_art if (best_art and best_d <= 0.24) else None

    def _taste_score(track: Track, sim: Optional[float]) -> float:
        a_key = _norm(track.artist) if not _is_generic_artist(track.artist) else ""
        g_key = _norm(track.genre) if not _is_generic_genre(track.genre) else ""
        score = 0.0
        a_raw = artist_scores_norm.get(a_key, 0.0) if a_key else 0.0
        if a_raw > 0:
            score += 2.6 * math.log1p(a_raw)
        elif a_raw < 0:
            score += 0.9 * a_raw
        if a_key and a_key in boosted_norm:
            score += 2.2
        g_raw = genre_scores_norm.get(g_key, 0.0) if g_key else 0.0
        if g_raw > 0:
            score += 1.5 * math.log1p(g_raw)
        if sim is not None:
            score += 4.2 * sim
        ck = str(getattr(track, "camelot_key", "") or "").strip().upper()
        if ck and ck in top_camelot_keys:
            score += 0.5
        if track.id in user_liked_ids and track.id not in user_fav_ids:
            score += 2.0
        if track.id in user_skipped_ids:
            score -= 2.2
        return score

    def _reason_for(track: Track, sim: Optional[float], is_discovery: bool = False) -> str:
        if track.id in user_liked_ids and track.id not in user_fav_ids:
            return "👍 Von dir geliked"
        a_key = _norm(track.artist) if not _is_generic_artist(track.artist) else ""
        if a_key and (a_key in boosted_norm or artist_scores_norm.get(a_key, 0.0) >= 6.0):
            return f"🎯 Mehr von {track.artist}"
        g_key = _norm(track.genre) if not _is_generic_genre(track.genre) else ""
        if g_key and genre_scores_norm.get(g_key, 0.0) > 0:
            lp = user_last_played_at.get(track.id)
            if user_play_counts.get(track.id, 0) <= 2 and (lp is None or lp <= gem_quiet_cutoff):
                return f"💎 Vergessener Schatz · {track.genre}"
            return f"🎵 Passt zu dir · {track.genre}"
        if not is_discovery and sim is not None and sim >= 0.72:
            anchor = _closest_anchor_artist(track)
            if anchor:
                return f"✨ Ähnlicher Vibe wie {anchor}"
            if track.bpm:
                return f"✨ Passt zu deinem Vibe · {int(round(track.bpm))} BPM"
            return "✨ Passt zu deinen Favoriten"
        if track.id in user_fav_ids:
            return "❤️ Lieblings-Klassiker"
        if not _is_generic_genre(track.genre):
            return f"🎵 Aus der Sammlung · {track.genre}"
        if not is_discovery and sim is not None and sim >= 0.55:
            return "✨ Passt zu deinen Favoriten"
        return "🎲 Neu entdecken"

    def _weighted_order(cands: List[Tuple[Track, float, Optional[float]]], temp: float = 2.4) -> List[Tuple[Track, float, Optional[float]]]:
        """Efraimidis-Spirakis weighted random ordering so high-scoring tracks dominate while rotating on every refresh."""
        if len(cands) <= 1:
            return list(cands)
        keyed = []
        for item in cands:
            _, sc, _ = item
            # Clamp exponent to avoid overflow
            w = math.exp(max(-4.0, min(5.0, sc / temp)))
            u = max(1e-9, random.random())
            keyed.append((u ** (1.0 / w), item))
        keyed.sort(key=lambda x: x[0], reverse=True)
        return [it for _, it in keyed]

    # Precompute similarity & taste score for all eligible tracks
    scored_all: Dict[int, Tuple[float, Optional[float]]] = {}
    for t in all_tracks:
        if t.id is None:
            continue
        s_val = _audio_sim(t)
        scored_all[t.id] = (_taste_score(t, s_val), s_val)

    picked: List[RecommendationItem] = []
    picked_ids: Set[int] = set()
    picked_keys: Set[Tuple[str, str]] = set()
    artist_pick_count: Counter = Counter()

    def try_add(
        track: Track,
        reason: str,
        max_per_artist: int = 1,
        allow_recent_impression: bool = False,
        allow_recent_play: bool = False,
        allow_recent_added: bool = False,
    ) -> bool:
        if not track.id or track.id in picked_ids or is_hard_excluded(track):
            return False
        if not allow_recent_added and track.id in recently_added_ids:
            return False
        if not allow_recent_play and track.id in recently_played_ids:
            return False
        if not allow_recent_impression and is_recently_shown(track):
            return False
        a_key = _norm(track.artist) or f"id-{track.id}"
        if a_key in muted_norm:
            return False
        if artist_pick_count[a_key] >= max_per_artist:
            return False
        t_key = _norm_title(track.title)
        if a_key and t_key and (a_key, t_key) in picked_keys:
            return False
        picked_ids.add(track.id)
        if a_key and t_key:
            picked_keys.add((a_key, t_key))
        artist_pick_count[a_key] += 1
        picked.append(_track_to_rec(track, reason))
        return True

    # 1. Fresh pool: not hard-excluded, not recently played (<14d), not recently shown (<3d), not top-15 newest
    fresh_pool = [
        (t, scored_all[t.id][0], scored_all[t.id][1])
        for t in all_tracks
        if t.id is not None
        and not is_hard_excluded(t)
        and t.id not in recently_played_ids
        and not is_recently_shown(t)
        and t.id not in recently_added_ids
        and t.id not in user_fav_ids
    ]

    # Pick up to (limit - 2) personalized tracks using weighted sampling so favorites/likes/vibe
    # strongly steer the picks while rotating cleanly on every refresh.
    discovery_slots = 2 if limit >= 6 else 0
    taste_target = limit - discovery_slots
    for t, sc, sim in _weighted_order(fresh_pool, temp=2.0):
        if len(picked) >= taste_target:
            break
        try_add(t, _reason_for(t, sim), max_per_artist=1)

    # Reserve up to 2 discovery slots (less-known artists, still avoiding disliked/muted/recent)
    if discovery_slots > 0 and len(picked) < limit:
        discovery_pool = [
            item for item in fresh_pool
            if item[0].id not in picked_ids
            and item[0].id not in user_skipped_ids
            and artist_scores_norm.get(_norm(item[0].artist), 0.0) < 6.0
        ]
        for t, sc, sim in _weighted_order(discovery_pool, temp=4.5):
            if len(picked) >= limit:
                break
            try_add(t, _reason_for(t, sim, is_discovery=True), max_per_artist=1)

    # Fill any remaining fresh slots (still respecting impression/play cooldowns)
    if len(picked) < limit:
        for t, sc, sim in _weighted_order(fresh_pool, temp=2.6):
            if len(picked) >= limit:
                break
            try_add(t, _reason_for(t, sim), max_per_artist=2)

    # 2. Fallback A: Relax impression cooldown & recently_added (still avoiding recently played 14d).
    # Group by coarse 6-hour freshness buckets so strictly older-shown tracks surface first,
    # and apply taste-weighted rotation WITHIN each bucket (instead of blind min_utc ordering).
    if len(picked) < limit:
        buckets: Dict[int, List[Tuple[Track, float, Optional[float]]]] = {}
        for t in all_tracks:
            if t.id is None or t.id in picked_ids or t.id in recently_played_ids or is_hard_excluded(t):
                continue
            shown_ts = last_shown_map.get(t.id)
            if shown_ts is None:
                bucket_key = -10**9  # Never shown -> highest freshness
            else:
                age_hours = max(0.0, (now_utc - shown_ts).total_seconds() / 3600.0)
                bucket_key = -int(age_hours // 6)
            buckets.setdefault(bucket_key, []).append((t, scored_all[t.id][0], scored_all[t.id][1]))
        for b_key in sorted(buckets.keys()):
            for t, sc, sim in _weighted_order(buckets[b_key], temp=2.2):
                if len(picked) >= limit:
                    break
                try_add(t, _reason_for(t, sim), max_per_artist=1, allow_recent_impression=True, allow_recent_added=True)
            if len(picked) >= limit:
                break
        if len(picked) < limit:
            for b_key in sorted(buckets.keys()):
                for t, sc, sim in _weighted_order(buckets[b_key], temp=2.2):
                    if len(picked) >= limit:
                        break
                    try_add(t, _reason_for(t, sim), max_per_artist=2, allow_recent_impression=True, allow_recent_added=True)

    # 3. Fallback B: Very small library — relax play cooldown too (still excludes disliked/rated)
    if len(picked) < limit:
        fallback_b = [
            (t, scored_all[t.id][0], scored_all[t.id][1])
            for t in all_tracks
            if t.id is not None and t.id not in picked_ids and not is_hard_excluded(t)
        ]
        fallback_b.sort(
            key=lambda item: (
                int(((user_last_played_at.get(item[0].id, min_utc)) - min_utc).total_seconds() // 21600),
                int(((last_shown_map.get(item[0].id, min_utc)) - min_utc).total_seconds() // 21600),
                -item[1] + random.uniform(0, 1.5),
            )
        )
        for t, sc, sim in fallback_b:
            if len(picked) >= limit:
                break
            try_add(
                t,
                _reason_for(t, sim),
                max_per_artist=2,
                allow_recent_impression=True,
                allow_recent_play=True,
                allow_recent_added=True,
            )

    random.shuffle(picked)
    return picked[:limit]


def _build_external_recommendations(
    session: Session,
    current_user: User,
    limit: int = 10,
    boost_artists: Optional[List[str]] = None,
    mute_artists: Optional[List[str]] = None,
    excluded_keys: Optional[Set[Tuple[str, str]]] = None,
    recent_impression_keys: Optional[Set[Tuple[str, str]]] = None,
    key_last_shown: Optional[Dict[Tuple[str, str], datetime]] = None,
) -> List[RecommendationItem]:
    min_utc = datetime.min.replace(tzinfo=timezone.utc)
    muted_norm: Set[str] = {_norm(a) for a in (mute_artists or []) if _norm(a)}
    boosted_list = [a for a in (boost_artists or []) if a.strip() and _norm(a) not in muted_norm]
    feedback_excluded_keys: Set[Tuple[str, str]] = set(excluded_keys or set())
    impression_keys: Set[Tuple[str, str]] = set(recent_impression_keys or set())
    last_shown_keys: Dict[Tuple[str, str], datetime] = key_last_shown or {}
    from app.services.tenant_service import get_family_id
    all_tracks = session.exec(select(Track).where(Track.family_id == get_family_id(current_user))).all()
    user_fav_ids: Set[int] = set(
        session.exec(select(Favorite.track_id).where(Favorite.user_id == current_user.id)).all()
    )
    user_liked_ids: Set[int] = (
        set(
            session.exec(select(TrackLike.track_id).where(TrackLike.user_id == current_user.id)).all()
        )
        | user_fav_ids
    )
    user_disliked_ids: Set[int] = set(
        session.exec(select(TrackDislike.track_id).where(TrackDislike.user_id == current_user.id)).all()
    )
    user_play_counts: Counter = Counter(
        ev.track_id
        for ev in session.exec(select(PlayEvent).where(PlayEvent.user_id == current_user.id)).all()
        if not ev.skipped
    )

    # Index owned tracks so we NEVER recommend songs already in the library (including Remaster/Edit variants)
    owned_pairs: Set[Tuple[str, str]] = set()
    owned_titles_by_artist: Dict[str, Set[str]] = {}
    artist_scores: Counter = Counter()

    for t in all_tracks:
        na = _norm(t.artist)
        nt = _norm_title(t.title)
        if na and nt:
            owned_pairs.add((na, nt))
            owned_titles_by_artist.setdefault(na, set()).add(nt)

        if t.id in user_disliked_ids:
            continue
        if not _is_generic_artist(t.artist):
            score = 0
            if t.id in user_fav_ids:
                score += 6
            if t.id in user_liked_ids:
                score += 3
            own_plays = user_play_counts.get(t.id, 0)
            if own_plays > 0:
                score += min(5, own_plays)
            if score > 0:
                artist_scores[t.artist] += score

    for artist in boosted_list:
        artist_scores[artist] += 12

    ranked_artists: List[Tuple[str, float]] = [
        (a, float(s)) for a, s in artist_scores.most_common(20) if _norm(a) not in muted_norm
    ]
    if not ranked_artists:
        ranked_artists = [
            (a, 1.0)
            for a in ["Coldplay", "Queen", "Pink Floyd", "Dua Lipa", "Daft Punk", "Fleetwood Mac"]
            if _norm(a) not in muted_norm
        ]

    # Weighted sample of up to 5 seed artists from top 20 for broader rotation
    seed_artists = _weighted_sample_artists(ranked_artists, k=5)

    recommendations: List[RecommendationItem] = []
    cooldown_fallback: List[Tuple[datetime, str, RecommendationItem]] = []
    artist_counts: Counter = Counter()
    seen_keys: Set[Tuple[str, str]] = set()
    can_download = False

    for artist in seed_artists:
        norm_seed = _norm(artist)
        try:
            url = (
                f"https://itunes.apple.com/search?term={requests.utils.quote(artist)}"
                f"&entity=song&attribute=artistTerm&country=CH&limit=25"
            )
            res = requests.get(url, timeout=5)
            if res.status_code != 200:
                continue
            results = res.json().get("results", [])
            fresh_for_artist: List[RecommendationItem] = []
            cooldown_for_artist: List[Tuple[datetime, str, RecommendationItem]] = []

            for item in results:
                track_name = (item.get("trackName") or "").strip()
                artist_name = (item.get("artistName") or "").strip()
                album_name = (item.get("collectionName") or "Single").strip()
                cover = (item.get("artworkUrl100") or "").replace("100x100bb", "600x600bb")

                if not track_name or not artist_name:
                    continue

                lower_title = track_name.lower()
                lower_artist = artist_name.lower()
                if any(bad in lower_title or bad in lower_artist for bad in _SPAM_TITLE_PATTERNS):
                    continue

                norm_res_artist = _norm(artist_name)
                norm_res_title = _norm_title(track_name)
                if not norm_res_title or norm_res_artist in muted_norm:
                    continue

                # Strict artist match so iTunes doesn't leak unrelated artists
                if norm_seed not in norm_res_artist and norm_res_artist not in norm_seed:
                    continue

                # Skip songs already owned in the library
                if (norm_res_artist, norm_res_title) in owned_pairs:
                    continue
                if norm_res_title in owned_titles_by_artist.get(norm_seed, set()):
                    continue

                dedupe_key = (norm_res_artist, norm_res_title)
                if dedupe_key in seen_keys or dedupe_key in feedback_excluded_keys:
                    continue
                seen_keys.add(dedupe_key)

                rec_item = RecommendationItem(
                    title=track_name,
                    artist=artist_name,
                    album=album_name,
                    cover_url=cover,
                    youtube_query=f"{artist_name} - {track_name}",
                    preview_url=item.get("previewUrl"),
                    can_download=can_download,
                    source="external",
                    track_id=None,
                    reason=f"✨ Weil du {artist} magst",
                )

                if dedupe_key in impression_keys:
                    cooldown_for_artist.append((last_shown_keys.get(dedupe_key, min_utc), norm_seed, rec_item))
                else:
                    fresh_for_artist.append(rec_item)

            random.shuffle(fresh_for_artist)
            picked_fresh = fresh_for_artist[:3]
            recommendations.extend(picked_fresh)
            artist_counts[norm_seed] += len(picked_fresh)
            cooldown_fallback.extend(cooldown_for_artist)
        except Exception as e:
            print(f"Error fetching iTunes recommendations for {artist}: {e}")

    random.shuffle(recommendations)
    result = recommendations[:limit]

    # Top up with oldest-shown external items only for artists under their per-artist cap (3)
    if len(result) < limit and cooldown_fallback:
        cooldown_fallback.sort(key=lambda entry: (entry[0], random.random()))
        for _, norm_seed, item in cooldown_fallback:
            if len(result) >= limit:
                break
            if artist_counts[norm_seed] >= 3:
                continue
            result.append(item)
            artist_counts[norm_seed] += 1

    return result[:limit]


@router.post("/feedback")
def record_recommendation_feedback(
    payload: RecommendationFeedbackCreate,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Persist per-user like/dislike/dismiss feedback so rated recommendations never reappear on any device."""
    action = (payload.action or "").strip().lower()
    if action not in ("like", "dislike", "dismiss"):
        raise HTTPException(status_code=400, detail="Invalid action")
    source = (payload.source or "library").strip().lower()
    if source not in ("library", "external"):
        source = "library"

    artist = (payload.artist or "").strip()[:200]
    title = (payload.title or "").strip()[:200]
    norm_key = f"{_norm(artist)}::{_norm_title(title)}"

    existing = None
    if payload.track_id is not None:
        existing = session.exec(
            select(RecommendationFeedback).where(
                RecommendationFeedback.user_id == current_user.id,
                RecommendationFeedback.track_id == payload.track_id,
            )
        ).first()
    if existing is None and norm_key != "::":
        existing = session.exec(
            select(RecommendationFeedback).where(
                RecommendationFeedback.user_id == current_user.id,
                RecommendationFeedback.norm_key == norm_key,
            )
        ).first()

    if existing:
        existing.action = action
        existing.source = source
        if payload.track_id is not None:
            existing.track_id = payload.track_id
        if artist:
            existing.artist = artist
        if title:
            existing.title = title
        existing.created_at = utcnow()
        session.add(existing)
        saved = existing
    else:
        saved = RecommendationFeedback(
            user_id=current_user.id,
            source=source,
            track_id=payload.track_id,
            artist=artist,
            title=title,
            norm_key=norm_key,
            action=action,
        )
        session.add(saved)
    session.commit()
    session.refresh(saved)
    return {"ok": True, "id": saved.id, "action": action}


@router.get("/feedback/summary")
def get_recommendation_feedback_summary(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Returns per-user taste control panel data: boosted artists, muted artists, and recent ratings."""
    rows = session.exec(
        select(RecommendationFeedback)
        .where(RecommendationFeedback.user_id == current_user.id)
        .order_by(RecommendationFeedback.created_at.desc())
    ).all()

    boosted, muted, summary = aggregate_artist_feedback(list(reversed(rows)))

    boosted_list = [
        {
            "artist": summary[na]["artist"],
            "norm_artist": na,
            "likes": summary[na]["likes"],
            "dislikes": summary[na]["dislikes"],
            "net_score": summary[na]["net_score"],
        }
        for na, _ in sorted(boosted.items(), key=lambda item: item[1][1], reverse=True)
        if na in summary
    ]
    muted_list = [
        {
            "artist": summary[na]["artist"],
            "norm_artist": na,
            "likes": summary[na]["likes"],
            "dislikes": summary[na]["dislikes"],
            "net_score": summary[na]["net_score"],
        }
        for na in sorted(muted, key=lambda k: summary[k]["net_score"])
        if na in summary
    ]
    recent_items = [
        {
            "id": r.id,
            "source": r.source,
            "track_id": r.track_id,
            "artist": r.artist,
            "title": r.title,
            "action": r.action,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows[:25]
    ]
    return {
        "total_count": len(rows),
        "boosted_artists": boosted_list,
        "muted_artists": muted_list,
        "recent_items": recent_items,
    }


@router.delete("/feedback/artist/{artist_name}")
def clear_artist_recommendation_feedback(
    artist_name: str,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Remove all recommendation feedback rows for a specific artist (strictly per-user)."""
    target_norm = normalize_meta(artist_name)
    if not target_norm:
        raise HTTPException(status_code=400, detail="Ungültiger Künstlername.")

    rows = session.exec(
        select(RecommendationFeedback).where(RecommendationFeedback.user_id == current_user.id)
    ).all()
    removed = 0
    for r in rows:
        if normalize_meta(r.artist) == target_norm:
            session.delete(r)
            removed += 1
    session.commit()
    return {"ok": True, "removed": removed, "artist": artist_name}


@router.delete("/feedback/{feedback_id}")
def delete_single_recommendation_feedback(
    feedback_id: int,
    undo_track_dislike: bool = Query(default=False),
    undo_track_like: bool = Query(default=False),
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Undo/delete a single recommendation feedback item (strictly scoped to current user)."""
    row = session.get(RecommendationFeedback, feedback_id)
    if not row or row.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Bewertung nicht gefunden.")

    if undo_track_dislike and row.action == "dislike" and row.track_id is not None:
        dk = session.exec(
            select(TrackDislike).where(
                TrackDislike.user_id == current_user.id,
                TrackDislike.track_id == row.track_id,
            )
        ).first()
        if dk:
            session.delete(dk)

    if undo_track_like and row.action == "like" and row.track_id is not None:
        lk = session.exec(
            select(TrackLike).where(
                TrackLike.user_id == current_user.id,
                TrackLike.track_id == row.track_id,
            )
        ).first()
        if lk:
            session.delete(lk)

    session.delete(row)
    session.commit()
    return {"ok": True, "deleted_id": feedback_id}


@router.delete("/feedback")
def reset_recommendation_feedback(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Reset the current user's dismissed/rated recommendation history and recent impression cooldowns."""
    rows = session.exec(
        select(RecommendationFeedback).where(RecommendationFeedback.user_id == current_user.id)
    ).all()
    count = len(rows)
    for row in rows:
        session.delete(row)

    impressions = session.exec(
        select(RecommendationImpression).where(RecommendationImpression.user_id == current_user.id)
    ).all()
    for imp in impressions:
        session.delete(imp)

    session.commit()
    return {"ok": True, "cleared": count}


@router.get("", response_model=List[RecommendationItem])
def get_user_recommendations(
    mode: str = Query("library", pattern="^(library|external)$"),
    boost_artists: Optional[str] = Query(None, max_length=500),
    mute_artists: Optional[str] = Query(None, max_length=500),
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """
    Generates meaningful music recommendations:
    - mode='library' (default): Smart picks from the library with 14-day play cooldown, 30-day quiet window for forgotten gems, and 7-day impression cooldown.
    - mode='external': Diversified iTunes discovery across top 20 artists with 7-day impression cooldown and edition-aware deduplication.
    - Combines persisted per-user RecommendationFeedback (synced across all devices) with optional boost_artists / mute_artists params.
    """
    now = utcnow()
    excluded_track_ids, excluded_keys, db_boost, db_mute = _load_user_rec_feedback(
        session, current_user.id
    )
    (
        recent_impression_ids,
        recent_impression_keys,
        track_last_shown,
        key_last_shown,
    ) = _load_recent_impressions(session, current_user.id, mode, now)

    boosted = list(dict.fromkeys(db_boost + _parse_artist_csv(boost_artists)))
    muted = list(dict.fromkeys(db_mute + _parse_artist_csv(mute_artists)))

    if mode == "external":
        items = _build_external_recommendations(
            session,
            current_user,
            limit=10,
            boost_artists=boosted,
            mute_artists=muted,
            excluded_keys=excluded_keys,
            recent_impression_keys=recent_impression_keys,
            key_last_shown=key_last_shown,
        )
    else:
        items = _build_library_recommendations(
            session,
            current_user,
            limit=10,
            boost_artists=boosted,
            mute_artists=muted,
            excluded_track_ids=excluded_track_ids,
            excluded_keys=excluded_keys,
            recent_impression_ids=recent_impression_ids,
            recent_impression_keys=recent_impression_keys,
            track_last_shown=track_last_shown,
            now=now,
        )

    _record_impressions(session, current_user.id, mode, items, now)
    return items
