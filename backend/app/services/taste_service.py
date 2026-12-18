import hashlib
import math
import random
import re
import time
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, Iterable, List, Optional, Sequence, Set, Tuple

from sqlmodel import Session, select

from app.models import Favorite, PlayEvent, RecommendationFeedback, Track, TrackDislike, TrackLike, User

GENERIC_ARTISTS: Set[str] = {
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

GENERIC_ALBUMS: Set[str] = {
    "",
    "unknown",
    "unknown album",
    "unbekannt",
    "single",
    "singles",
    "various",
    "compilation",
}

GENERIC_GENRES: Set[str] = {
    "",
    "unbekannt",
    "unknown",
    "other",
    "misc",
    "general",
    "none",
}


def normalize_meta(text: Optional[str]) -> str:
    if not text:
        return ""
    s = re.sub(r"\([^)]*\)|\[[^\]]*\]", " ", text.lower())
    s = re.sub(r"[^a-z0-9äöüß]+", " ", s).strip()
    return s


def is_generic_artist(artist: Optional[str]) -> bool:
    return normalize_meta(artist) in GENERIC_ARTISTS


def is_generic_album(album: Optional[str]) -> bool:
    return normalize_meta(album) in GENERIC_ALBUMS


def is_generic_genre(genre: Optional[str]) -> bool:
    return normalize_meta(genre) in GENERIC_GENRES


def _ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


FEEDBACK_HALF_LIFE_DAYS = 90.0


def compute_feedback_decay(created_at: Optional[datetime], now: Optional[datetime] = None) -> float:
    """Exponential time-decay weight in [0.15, 1.0] with 90-day half-life."""
    ts = _ensure_utc(created_at)
    if ts is None:
        return 1.0
    ref = now or datetime.now(timezone.utc)
    age_days = max(0.0, (ref - ts).total_seconds() / 86400.0)
    return max(0.15, math.pow(0.5, age_days / FEEDBACK_HALF_LIFE_DAYS))


def aggregate_artist_feedback(
    rows: Sequence[RecommendationFeedback],
    now: Optional[datetime] = None,
) -> Tuple[Dict[str, Tuple[str, float]], Set[str], Dict[str, Dict[str, Any]]]:
    """Aggregate per-artist recommendation feedback using decayed net scores.

    Rules:
    - A single dislike only excludes that specific track (never mutes the whole artist).
    - An artist is muted only when dislike_count >= 2 AND net_score <= -1.0.
    - An artist is boosted when net_score > 0.25 (weighted by time decay).
    """
    ref = now or datetime.now(timezone.utc)
    stats: Dict[str, Dict[str, Any]] = {}

    for row in rows:
        if row.action not in ("like", "dislike"):
            continue
        na = normalize_meta(row.artist)
        if not na or is_generic_artist(row.artist):
            continue
        entry = stats.setdefault(
            na,
            {
                "artist": row.artist.strip(),
                "norm_artist": na,
                "likes": 0,
                "dislikes": 0,
                "like_score": 0.0,
                "dislike_score": 0.0,
            },
        )
        if row.artist and row.artist.strip():
            entry["artist"] = row.artist.strip()
        w = compute_feedback_decay(row.created_at, ref)
        if row.action == "like":
            entry["likes"] += 1
            entry["like_score"] += w
        elif row.action == "dislike":
            entry["dislikes"] += 1
            entry["dislike_score"] += w

    boosted: Dict[str, Tuple[str, float]] = {}
    muted: Set[str] = set()
    summary: Dict[str, Dict[str, Any]] = {}

    for na, entry in stats.items():
        net = round(float(entry["like_score"]) - float(entry["dislike_score"]), 3)
        entry["net_score"] = net
        summary[na] = entry
        if entry["dislikes"] >= 2 and net <= -1.0:
            muted.add(na)
        elif net > 0.25:
            boosted[na] = (entry["artist"], net)

    return boosted, muted, summary


@dataclass
class UserTasteProfile:
    user_id: int
    user_fav_ids: Set[int] = field(default_factory=set)
    user_liked_ids: Set[int] = field(default_factory=set)
    other_fav_counts: Counter = field(default_factory=Counter)
    disliked_ids: Set[int] = field(default_factory=set)
    muted_artists_norm: Set[str] = field(default_factory=set)
    artist_scores: Counter = field(default_factory=Counter)      # normalized artist -> weight
    raw_artist_scores: Counter = field(default_factory=Counter)  # display artist -> weight
    genre_scores: Counter = field(default_factory=Counter)       # normalized genre -> weight
    raw_genre_scores: Counter = field(default_factory=Counter)   # display genre -> weight
    mood_scores: Counter = field(default_factory=Counter)        # normalized mood -> weight
    decade_scores: Counter = field(default_factory=Counter)      # decade (1980..) -> weight
    last_played_at: Dict[int, datetime] = field(default_factory=dict)
    recent_skip_counts: Counter = field(default_factory=Counter)
    user_play_counts: Counter = field(default_factory=Counter)
    max_artist_score: float = 1.0
    max_genre_score: float = 1.0
    max_mood_score: float = 1.0
    max_decade_score: float = 1.0


def build_user_taste_profile(
    session: Session,
    current_user: User,
    all_tracks: Sequence[Track],
    boost_artists: Optional[Sequence[str]] = None,
    mute_artists: Optional[Sequence[str]] = None,
) -> UserTasteProfile:
    """Build a unified per-user taste & recency profile shared by Smart Mixes and Recommendations."""
    now = datetime.now(timezone.utc)
    muted_norm: Set[str] = {normalize_meta(a) for a in (mute_artists or []) if normalize_meta(a)}

    disliked_ids: Set[int] = set(
        session.exec(
            select(TrackDislike.track_id).where(TrackDislike.user_id == current_user.id)
        ).all()
    )
    from app.services.tenant_service import get_family_id
    fid = get_family_id(current_user)
    fam_user_ids = {
        u_id for u_id in session.exec(select(User.id).where(User.family_id == fid)).all()
    }
    all_favs = session.exec(
        select(Favorite).where(Favorite.user_id.in_(fam_user_ids))
    ).all() if fam_user_ids else []
    user_fav_ids: Set[int] = {f.track_id for f in all_favs if f.user_id == current_user.id}
    other_fav_counts: Counter = Counter(f.track_id for f in all_favs if f.user_id != current_user.id)
    user_liked_ids: Set[int] = (
        set(
            session.exec(
                select(TrackLike.track_id).where(TrackLike.user_id == current_user.id)
            ).all()
        )
        | user_fav_ids
    )

    # Incorporate RecommendationFeedback with 90-day time decay & >=2-dislike artist mute threshold
    rec_rows = session.exec(
        select(RecommendationFeedback)
        .where(RecommendationFeedback.user_id == current_user.id)
        .order_by(RecommendationFeedback.created_at)
    ).all()
    rec_liked_track_weights: Dict[int, float] = {}
    for row in rec_rows:
        if row.action == "dislike" and row.track_id is not None:
            disliked_ids.add(row.track_id)
        elif row.action == "like" and row.track_id is not None:
            rec_liked_track_weights[row.track_id] = max(
                rec_liked_track_weights.get(row.track_id, 0.0),
                compute_feedback_decay(row.created_at, now),
            )

    rec_boosted_artists, rec_muted_artists, _ = aggregate_artist_feedback(rec_rows, now)
    muted_norm |= rec_muted_artists

    # Recent PlayEvents for this user (last 90 days) for recency cooldown & skip dampening
    cutoff_90d = now - timedelta(days=90)
    cutoff_30d = now - timedelta(days=30)
    play_events = session.exec(
        select(PlayEvent).where(
            PlayEvent.user_id == current_user.id,
            PlayEvent.played_at >= cutoff_90d,
        )
    ).all()

    last_played_at: Dict[int, datetime] = {}
    recent_skip_counts: Counter = Counter()
    user_play_counts: Counter = Counter()

    for ev in play_events:
        tid = ev.track_id
        if tid is None:
            continue
        played_ts = _ensure_utc(ev.played_at)
        if played_ts is not None:
            prev = last_played_at.get(tid)
            if prev is None or played_ts > prev:
                last_played_at[tid] = played_ts
        if ev.skipped:
            if played_ts is None or played_ts >= cutoff_30d:
                recent_skip_counts[tid] += 1
        else:
            user_play_counts[tid] += 1

    artist_scores: Counter = Counter()
    raw_artist_scores: Counter = Counter()
    genre_scores: Counter = Counter()
    raw_genre_scores: Counter = Counter()
    mood_scores: Counter = Counter()
    decade_scores: Counter = Counter()

    for t in all_tracks:
        if t.id is None:
            continue
        a_norm = normalize_meta(t.artist)
        g_norm = normalize_meta(t.genre)
        m_norm = normalize_meta(getattr(t, "mood_label", None))
        decade_key = (int(t.release_year) // 10) * 10 if getattr(t, "release_year", None) else None

        if t.id in disliked_ids:
            # Gently dampen disliked track's artist, genre & mood (clamped >= 0 below)
            if not is_generic_artist(t.artist):
                artist_scores[a_norm] -= 1.5
                raw_artist_scores[t.artist] -= 1.5
            if not is_generic_genre(t.genre):
                genre_scores[g_norm] -= 1.0
                raw_genre_scores[t.genre] -= 1.0
            if m_norm:
                mood_scores[m_norm] -= 0.5
            continue

        weight = 0.0
        if t.id in user_fav_ids:
            weight += 5.0
        if t.id in user_liked_ids:
            weight += 3.0
        if t.id in rec_liked_track_weights:
            weight += 3.0 * rec_liked_track_weights[t.id]
        if (t.play_count or 0) > 0:
            weight += min(4.0, float(t.play_count or 0))
        if user_play_counts.get(t.id, 0) > 0:
            weight += min(3.0, float(user_play_counts[t.id]))

        if weight > 0:
            if not is_generic_artist(t.artist) and a_norm not in muted_norm:
                artist_scores[a_norm] += weight
                raw_artist_scores[t.artist] += weight
            if not is_generic_genre(t.genre):
                genre_scores[g_norm] += weight
                raw_genre_scores[t.genre] += weight
            if m_norm:
                mood_scores[m_norm] += weight * 0.6
            if decade_key:
                decade_scores[decade_key] += weight * 0.4

    for na, (display_name, net_score) in rec_boosted_artists.items():
        if na not in muted_norm:
            boost = min(10.0, 4.0 * net_score)
            artist_scores[na] += boost
            raw_artist_scores[display_name] += boost

    for artist in (boost_artists or []):
        clean = artist.strip()
        a_norm = normalize_meta(clean)
        if clean and a_norm and a_norm not in muted_norm:
            artist_scores[a_norm] += 8.0
            raw_artist_scores[clean] += 8.0

    # Clamp negative counters to 0 so dislikes only dampen, never invert weights
    artist_scores = Counter({k: v for k, v in artist_scores.items() if v > 0})
    raw_artist_scores = Counter({k: v for k, v in raw_artist_scores.items() if v > 0})
    genre_scores = Counter({k: v for k, v in genre_scores.items() if v > 0})
    raw_genre_scores = Counter({k: v for k, v in raw_genre_scores.items() if v > 0})
    mood_scores = Counter({k: v for k, v in mood_scores.items() if v > 0})
    decade_scores = Counter({k: v for k, v in decade_scores.items() if v > 0})

    max_artist = float(max(artist_scores.values(), default=1.0))
    max_genre = float(max(genre_scores.values(), default=1.0))
    max_mood = float(max(mood_scores.values(), default=1.0))
    max_decade = float(max(decade_scores.values(), default=1.0))

    return UserTasteProfile(
        user_id=current_user.id or 0,
        user_fav_ids=user_fav_ids,
        user_liked_ids=user_liked_ids,
        other_fav_counts=other_fav_counts,
        disliked_ids=disliked_ids,
        muted_artists_norm=muted_norm,
        artist_scores=artist_scores,
        raw_artist_scores=raw_artist_scores,
        genre_scores=genre_scores,
        raw_genre_scores=raw_genre_scores,
        mood_scores=mood_scores,
        decade_scores=decade_scores,
        last_played_at=last_played_at,
        recent_skip_counts=recent_skip_counts,
        user_play_counts=user_play_counts,
        max_artist_score=max_artist,
        max_genre_score=max_genre,
        max_mood_score=max_mood,
        max_decade_score=max_decade,
    )


def make_rotation_rng(
    user_id: int,
    salt: str,
    slot_hours: int = 4,
    refresh_token: Optional[str] = None,
) -> random.Random:
    """Create a deterministic RNG per user + time slot (rotates every `slot_hours`, or immediately on refresh)."""
    slot = int(time.time() // max(1, slot_hours * 3600))
    raw_seed = f"miamusica:{user_id}:{salt}:{slot}:{refresh_token or ''}"
    digest = hashlib.sha256(raw_seed.encode("utf-8")).digest()
    return random.Random(int.from_bytes(digest[:8], "big"))


def recency_cooldown_factor(
    track_id: Optional[int],
    profile: UserTasteProfile,
    now: Optional[datetime] = None,
) -> float:
    """Dampen tracks that the user already played very recently so mixes stay fresh."""
    if track_id is None:
        return 1.0
    last_ts = profile.last_played_at.get(track_id)
    if last_ts is None:
        return 1.0
    now_utc = now or datetime.now(timezone.utc)
    hours_ago = max(0.0, (now_utc - last_ts).total_seconds() / 3600.0)
    if hours_ago < 6.0:
        return 0.20
    if hours_ago < 24.0:
        return 0.38
    if hours_ago < 72.0:
        return 0.65
    return 1.0


def taste_affinity_score(track: Track, profile: UserTasteProfile) -> float:
    """Normalized taste match in [0.0, 1.0] based on artist, genre, favorites & family likes."""
    score = 0.0
    a_norm = normalize_meta(track.artist)
    g_norm = normalize_meta(track.genre)

    if a_norm and not is_generic_artist(track.artist):
        a_val = profile.artist_scores.get(a_norm, 0)
        if a_val > 0:
            score += 0.50 * min(1.0, a_val / profile.max_artist_score)

    if g_norm and not is_generic_genre(track.genre):
        g_val = profile.genre_scores.get(g_norm, 0)
        if g_val > 0:
            score += 0.30 * min(1.0, g_val / profile.max_genre_score)

    m_norm = normalize_meta(getattr(track, "mood_label", None))
    if m_norm:
        m_val = profile.mood_scores.get(m_norm, 0)
        if m_val > 0:
            score += 0.12 * min(1.0, m_val / profile.max_mood_score)

    decade_key = (int(track.release_year) // 10) * 10 if getattr(track, "release_year", None) else None
    if decade_key:
        d_val = profile.decade_scores.get(decade_key, 0)
        if d_val > 0:
            score += 0.08 * min(1.0, d_val / profile.max_decade_score)

    if track.id in profile.user_fav_ids:
        score += 0.25
    elif track.id in profile.user_liked_ids:
        score += 0.20
    elif track.id is not None and profile.other_fav_counts.get(track.id, 0) > 0:
        score += 0.15

    if a_norm and a_norm in profile.muted_artists_norm:
        return 0.0

    return min(1.0, score)


def weighted_diverse_sample(
    candidates: Iterable[Track],
    score_fn: Callable[[Track], float],
    limit: int,
    rng: random.Random,
    max_per_artist: int = 2,
    max_per_album: int = 2,
) -> List[Track]:
    """
    Weighted random sampling without replacement (Efraimidis-Spirakis) with artist/album diversity caps.
    Falls back to a relaxed second pass if strict caps yield fewer than `limit` tracks.
    """
    scored: List[tuple[float, Track]] = []
    for t in candidates:
        weight = max(0.01, float(score_fn(t)))
        # Higher weight -> higher expected key in (0, 1]
        u = max(1e-9, rng.random())
        key = u ** (1.0 / weight)
        scored.append((key, t))

    scored.sort(key=lambda x: x[0], reverse=True)

    selected: List[Track] = []
    selected_ids: Set[int] = set()
    artist_counts: Counter = Counter()
    album_counts: Counter = Counter()
    overflow: List[Track] = []

    for _, t in scored:
        if len(selected) >= limit:
            break
        if t.id is not None and t.id in selected_ids:
            continue

        a_norm = normalize_meta(t.artist)
        alb_norm = normalize_meta(t.album)
        artist_capped = bool(a_norm and not is_generic_artist(t.artist) and artist_counts[a_norm] >= max_per_artist)
        album_capped = bool(alb_norm and not is_generic_album(t.album) and album_counts[alb_norm] >= max_per_album)

        if artist_capped or album_capped:
            overflow.append(t)
            continue

        selected.append(t)
        if t.id is not None:
            selected_ids.add(t.id)
        if a_norm and not is_generic_artist(t.artist):
            artist_counts[a_norm] += 1
        if alb_norm and not is_generic_album(t.album):
            album_counts[alb_norm] += 1

    # Second pass if library is small and diversity caps left empty slots
    if len(selected) < limit and overflow:
        for t in overflow:
            if len(selected) >= limit:
                break
            if t.id is not None and t.id in selected_ids:
                continue
            selected.append(t)
            if t.id is not None:
                selected_ids.add(t.id)

    return selected


def build_recent_mix(
    all_tracks: Sequence[Track],
    profile: UserTasteProfile,
    rng: random.Random,
    limit: int = 30,
) -> List[Track]:
    """
    Rotating 'Zuletzt hinzugefügt': samples from the newest 150 tracks weighted by
    recency decay, user taste match, unplayed novelty, and PlayEvent cooldown.
    """
    now = datetime.now(timezone.utc)
    eligible = [
        t for t in all_tracks
        if t.id not in profile.disliked_ids and not t.exclude_from_shuffle
    ]
    if not eligible:
        eligible = [t for t in all_tracks if t.id not in profile.disliked_ids]

    newest_pool = sorted(
        eligible,
        key=lambda t: _ensure_utc(t.created_at) or datetime.min.replace(tzinfo=timezone.utc),
        reverse=True,
    )[:150]

    def score(t: Track) -> float:
        created = _ensure_utc(t.created_at)
        age_days = max(0.0, (now - created).total_seconds() / 86400.0) if created else 90.0
        recency = 4.0 / (1.0 + age_days / 21.0)
        affinity = 2.5 * taste_affinity_score(t, profile)
        plays = int(t.play_count or 0)
        novelty = 1.8 if plays == 0 else (0.7 if plays <= 2 else 0.0)
        skip_penalty = 0.6 if profile.recent_skip_counts.get(t.id, 0) > 0 else 1.0
        mute_penalty = 0.2 if normalize_meta(t.artist) in profile.muted_artists_norm else 1.0
        cooldown = recency_cooldown_factor(t.id, profile, now)
        return (recency + affinity + novelty) * cooldown * skip_penalty * mute_penalty

    return weighted_diverse_sample(newest_pool, score, limit=limit, rng=rng, max_per_artist=2, max_per_album=2)


def build_top_played_mix(
    all_tracks: Sequence[Track],
    profile: UserTasteProfile,
    rng: random.Random,
    limit: int = 30,
) -> List[Track]:
    """
    Rotating 'Dauerbrenner': samples from top 120 played/favorited tracks using
    logarithmic play_count scaling + comeback boost for classics not heard recently.
    """
    now = datetime.now(timezone.utc)
    played_or_fav = [
        t for t in all_tracks
        if t.id not in profile.disliked_ids
        and ((t.play_count or 0) > 0 or t.id in profile.user_fav_ids or t.id in profile.user_liked_ids)
    ]
    pool = sorted(
        played_or_fav,
        key=lambda t: (
            (t.play_count or 0)
            + (5 if t.id in profile.user_fav_ids else 0)
            + (3 if t.id in profile.user_liked_ids else 0)
        ),
        reverse=True,
    )[:120]

    def score(t: Track) -> float:
        base = 1.0 + math.log1p(max(0, int(t.play_count or 0))) * 1.6
        fav_bonus = 2.2 if t.id in profile.user_fav_ids else (1.4 if t.id in profile.user_liked_ids else 0.0)
        affinity = 1.2 * taste_affinity_score(t, profile)

        # Comeback boost for favorites / hits not played in > 7–14 days
        last_ts = profile.last_played_at.get(t.id) if t.id is not None else None
        if last_ts is None:
            recency_mult = 1.25
        else:
            days_ago = max(0.0, (now - last_ts).total_seconds() / 86400.0)
            if days_ago >= 14.0:
                recency_mult = 1.45
            elif days_ago >= 7.0:
                recency_mult = 1.20
            else:
                recency_mult = recency_cooldown_factor(t.id, profile, now)

        skip_penalty = 0.55 if profile.recent_skip_counts.get(t.id, 0) > 0 else 1.0
        mute_penalty = 0.2 if normalize_meta(t.artist) in profile.muted_artists_norm else 1.0
        return (base + fav_bonus + affinity) * recency_mult * skip_penalty * mute_penalty

    return weighted_diverse_sample(pool, score, limit=limit, rng=rng, max_per_artist=2, max_per_album=2)


def build_unplayed_gems_mix(
    all_tracks: Sequence[Track],
    profile: UserTasteProfile,
    rng: random.Random,
    limit: int = 30,
) -> List[Track]:
    """
    Rotating 'Unentdeckte Schätze': 70% taste-aligned unplayed/rarely-played gems
    (favorite artists, genres, family favorites) + 30% serendipity wildcards.
    """
    now = datetime.now(timezone.utc)
    base_pool = [
        t for t in all_tracks
        if t.id not in profile.disliked_ids
        and not t.exclude_from_shuffle
        and (t.play_count or 0) <= 1
        and normalize_meta(t.artist) not in profile.muted_artists_norm
    ]
    if not base_pool:
        return []

    # Separate taste-matched candidates vs. pure exploration wildcards
    taste_candidates: List[Track] = []
    wildcard_candidates: List[Track] = []
    for t in base_pool:
        if taste_affinity_score(t, profile) > 0.05:
            taste_candidates.append(t)
        else:
            wildcard_candidates.append(t)

    taste_target = int(round(limit * 0.7)) if (taste_candidates and wildcard_candidates) else (limit if taste_candidates else 0)

    def taste_score(t: Track) -> float:
        affinity = taste_affinity_score(t, profile)
        never_played_bonus = 1.2 if (t.play_count or 0) == 0 else 0.45
        fam_bonus = 1.3 if (t.id is not None and profile.other_fav_counts.get(t.id, 0) > 0) else 0.0
        cooldown = recency_cooldown_factor(t.id, profile, now)
        skip_penalty = 0.5 if profile.recent_skip_counts.get(t.id, 0) > 0 else 1.0
        return (0.6 + 4.2 * affinity + never_played_bonus + fam_bonus) * cooldown * skip_penalty

    def wildcard_score(t: Track) -> float:
        never_played_bonus = 1.5 if (t.play_count or 0) == 0 else 0.5
        cooldown = recency_cooldown_factor(t.id, profile, now)
        skip_penalty = 0.5 if profile.recent_skip_counts.get(t.id, 0) > 0 else 1.0
        return never_played_bonus * cooldown * skip_penalty

    picked_taste = (
        weighted_diverse_sample(taste_candidates, taste_score, limit=taste_target, rng=rng, max_per_artist=2, max_per_album=2)
        if taste_target > 0
        else []
    )
    picked_ids = {t.id for t in picked_taste if t.id is not None}

    remaining_slots = max(0, limit - len(picked_taste))
    wildcard_pool = [t for t in wildcard_candidates if t.id not in picked_ids]
    picked_wild = (
        weighted_diverse_sample(wildcard_pool, wildcard_score, limit=remaining_slots, rng=rng, max_per_artist=1, max_per_album=1)
        if remaining_slots > 0 and wildcard_pool
        else []
    )

    # Top up from whichever pool still has tracks if one side was smaller than its quota
    combined = list(picked_taste) + list(picked_wild)
    if len(combined) < limit:
        used_ids = {t.id for t in combined if t.id is not None}
        leftovers = [t for t in base_pool if t.id not in used_ids]
        extra = weighted_diverse_sample(leftovers, wildcard_score, limit=limit - len(combined), rng=rng, max_per_artist=2, max_per_album=2)
        combined.extend(extra)

    # Lightly interleave taste gems and wildcards so surprises are spread across the playlist
    rng.shuffle(combined)
    return combined[:limit]
