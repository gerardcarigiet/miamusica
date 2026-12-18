"""
User-scoped personal library ranking service for MiaMusica (v2).

Core invariants:
1. 100% user-scoped: Every signal (likes, favorites, dislikes, plays, skips,
   playlists, taste affinity, audio centroid, session intent, circadian context,
   fatigue cooldown) is computed strictly for the active user_id. Other family
   members have ZERO positive or negative effect.
2. Favorite implies Like: Any favorited track always counts as liked in the
   background (even if a legacy row only exists in Favorite).
3. < 15s Skip Penalty: If a track was played for less than 15 seconds (or < 50%
   for very short tracks under 30s) and was neither liked nor favorited by this
   user, it receives negative points.

Best-practice ranking pillars (Stage 1 + Stage 2):
- Saturated implicit play scoring (logarithmic diminishing returns)
- Continuous listen-through rate + Empirical-Bayes completion confidence
- Exponential time decay (half-life 45 days) on implicit play/skip events
- Fatigue / recency cooldown (18h) + Rediscovery / nostalgia boost (21-180d)
- Cold-start / newness boost (14d) + UCB-inspired exploration for unplayed matches
- Content-based audio-feature taste vector (energy, valence, danceability,
  log-BPM, release year, mood_label)
- Dual-horizon short-term session intent (last 60 min: audio, genre, mood,
  harmonic Camelot key compatibility)
- Circadian time-of-day & weekday/weekend context (cyclic sin/cos hour matching)
- Sliding-window MMR diversity re-ranking (artist, album, genre, mood, audio)
- Per-track explainability reason tags
"""

import math
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional, Sequence, Set, Tuple

from sqlmodel import Session, select

from app.models import Favorite, PlayEvent, Playlist, PlaylistItem, Track, TrackDislike, TrackLike

ALGORITHM_VERSION = "v2-mmr-contextual"

# --- Core thresholds ---
SKIP_MIN_SECONDS = 15.0
SHORT_TRACK_THRESHOLD_SEC = 30.0
COMPLETION_RATIO = 0.75
HALF_LIFE_DAYS = 45.0
FATIGUE_WINDOW_HOURS = 18.0
NEWNESS_WINDOW_DAYS = 14.0
REPLAY_WINDOW_SECONDS = 15 * 60.0  # 15 minutes
SESSION_WINDOW_MINUTES = 60.0
SESSION_MAX_TRACKS = 5
REDISCOVERY_MIN_DAYS = 21.0
REDISCOVERY_PEAK_DAYS = 60.0
REDISCOVERY_MAX_DAYS = 180.0
CIRCADIAN_MIN_PLAYS = 3

# --- Explicit signal weights (no time decay) ---
WEIGHT_FAVORITE = 10.0          # Added on top of WEIGHT_LIKE -> +15 total
WEIGHT_LIKE = 5.0
WEIGHT_PLAYLIST = 3.0
WEIGHT_DISLIKE = -25.0

# --- Implicit signal weights (saturated + decayed) ---
PLAY_SATURATION_SCALE = 5.5
PLAY_SATURATION_KNEE = 2.0
WEIGHT_MANUAL_BONUS = 0.5
WEIGHT_REPLAY_BONUS = 2.0
WEIGHT_SKIP_SATURATION = 3.6    # 1 fresh skip -> -3.6 * ln(2) ~= -2.50
WEIGHT_COMPLETION_CONFIDENCE = 3.0
BAYES_PRIOR_ALPHA = 1.5
BAYES_PRIOR_BETA = 1.0
BAYES_PRIOR_MEAN = BAYES_PRIOR_ALPHA / (BAYES_PRIOR_ALPHA + BAYES_PRIOR_BETA)

# --- Dynamic & contextual weights ---
WEIGHT_FATIGUE_MAX = -4.5
WEIGHT_REDISCOVERY_MAX = 2.5
WEIGHT_NEWNESS_MAX = 3.0
WEIGHT_EXPLORATION_MAX = 1.2
WEIGHT_ARTIST_AFFINITY_MAX = 1.6
WEIGHT_GENRE_AFFINITY_MAX = 0.85
WEIGHT_AUDIO_MATCH_MAX = 2.0
WEIGHT_MOOD_AFFINITY_MAX = 0.6
WEIGHT_SESSION_INTENT_MAX = 2.4
WEIGHT_TIME_CONTEXT_MAX = 2.0

# --- Diversity (Sliding-window MMR) ---
MMR_WINDOW_LIMIT = 100
MMR_LAMBDA = 0.78
MMR_LOOKBACK = 6
MMR_MAX_CONSECUTIVE_ARTIST = 2

_GENERIC_ARTISTS = {
    "", "unknown", "unknown artist", "unbekannt", "various", "various artists",
    "diverse", "va", "v.a.", "sampler", "compilation", "soundtrack",
}
_GENERIC_ALBUMS = {
    "", "unknown", "unknown album", "unbekannt", "single", "singles",
    "various", "compilation",
}
_GENERIC_GENRES = {"", "unbekannt", "unknown", "other", "misc", "general", "none"}


def _to_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _to_local_dt(dt_utc: datetime, tz_offset_minutes: Optional[int]) -> datetime:
    """
    Convert a UTC datetime to user-local wall-clock time.
    `tz_offset_minutes` follows JS `Date.prototype.getTimezoneOffset()` convention
    (UTC - local in minutes, e.g. -60 for UTC+1, +300 for UTC-5).
    """
    if tz_offset_minutes is None:
        return dt_utc
    return dt_utc - timedelta(minutes=tz_offset_minutes)


def is_skip_playback(
    played_seconds: Optional[float],
    track_duration: Optional[float],
    completed: bool = False,
) -> bool:
    """Returns True if a playback session qualifies as an early skip (< 15s, or < 50% for < 30s tracks)."""
    if completed:
        return False
    if played_seconds is None:
        return False
    threshold = SKIP_MIN_SECONDS
    if track_duration is not None and 0 < track_duration < SHORT_TRACK_THRESHOLD_SEC:
        threshold = min(SKIP_MIN_SECONDS, track_duration * 0.5)
    return played_seconds < threshold


def is_completed_playback(
    played_seconds: Optional[float],
    track_duration: Optional[float],
    completed: bool = False,
) -> bool:
    if completed:
        return True
    if played_seconds is None or track_duration is None or track_duration <= 0:
        return False
    return (played_seconds / track_duration) >= COMPLETION_RATIO


def _listen_ratio(
    played_seconds: Optional[float],
    track_duration: Optional[float],
    completed: bool = False,
) -> float:
    """Continuous listen-through ratio in [0.0, 1.0] for qualified plays."""
    if completed:
        return 1.0
    if played_seconds is not None and track_duration is not None and track_duration > 0:
        return max(0.0, min(1.0, float(played_seconds) / float(track_duration)))
    return 0.65


def _norm_key(value: Optional[str], generic_set: Set[str]) -> str:
    cleaned = (value or "").strip().lower()
    return cleaned if cleaned and cleaned not in generic_set else ""


def _extract_audio_features(track: Track) -> Dict[str, float]:
    """Extract normalized [0, 1] content features from a Track where populated."""
    feats: Dict[str, float] = {}
    if track.energy is not None and 0.0 <= track.energy <= 1.0:
        feats["energy"] = float(track.energy)
    if track.valence is not None and 0.0 <= track.valence <= 1.0:
        feats["valence"] = float(track.valence)
    if track.danceability is not None and 0.0 <= track.danceability <= 1.0:
        feats["danceability"] = float(track.danceability)
    if track.bpm is not None and 30.0 <= track.bpm <= 260.0:
        # Perceptual log-BPM scale anchored around 60..180 BPM
        log_min = math.log2(60.0)
        log_max = math.log2(180.0)
        val = (math.log2(float(track.bpm)) - log_min) / (log_max - log_min)
        feats["bpm"] = max(0.0, min(1.0, val))
    if track.release_year is not None and 1920 <= track.release_year <= 2035:
        feats["year"] = max(0.0, min(1.0, (float(track.release_year) - 1960.0) / 70.0))
    return feats


def _audio_rbf_similarity(
    feats_a: Dict[str, float],
    feats_b: Dict[str, float],
    min_overlap: int = 2,
    sigma: float = 0.28,
) -> Optional[float]:
    """Gaussian RBF similarity in (0, 1] over shared normalized audio dimensions."""
    shared = [k for k in feats_a if k in feats_b]
    if len(shared) < min_overlap:
        return None
    mean_sq_dist = sum((feats_a[k] - feats_b[k]) ** 2 for k in shared) / len(shared)
    return math.exp(-mean_sq_dist / (2.0 * sigma * sigma))


def _parse_camelot(key: Optional[str]) -> Optional[Tuple[int, str]]:
    if not key:
        return None
    s = key.strip().upper()
    if len(s) < 2 or s[-1] not in ("A", "B"):
        return None
    try:
        num = int(s[:-1])
    except ValueError:
        return None
    if 1 <= num <= 12:
        return (num, s[-1])
    return None


def _camelot_compatibility(key_a: Optional[str], key_b: Optional[str]) -> float:
    """Harmonic compatibility in [0.0, 1.0] using the Camelot wheel."""
    pa = _parse_camelot(key_a)
    pb = _parse_camelot(key_b)
    if pa is None or pb is None:
        return 0.0
    num_a, mode_a = pa
    num_b, mode_b = pb
    if num_a == num_b and mode_a == mode_b:
        return 1.0
    if num_a == num_b and mode_a != mode_b:
        return 0.85  # Relative major/minor
    diff = min((num_a - num_b) % 12, (num_b - num_a) % 12)
    if diff == 1 and mode_a == mode_b:
        return 0.80  # Adjacent fifth/fourth
    return 0.0


def _cyclic_hour_similarity(hour_a: float, hour_b: float) -> float:
    """Smooth similarity in [0, 1] between two hours on a 24h clock."""
    angle = 2.0 * math.pi * (hour_a - hour_b) / 24.0
    return 0.5 * (1.0 + math.cos(angle))


def _rediscovery_boost(days_since_last_play: float) -> float:
    """
    Smooth bell/ramp boost for well-loved tracks not played for 21-180 days,
    peaking around 60 days so classics resurface naturally.
    """
    if days_since_last_play < REDISCOVERY_MIN_DAYS or days_since_last_play > REDISCOVERY_MAX_DAYS:
        return 0.0
    if days_since_last_play <= REDISCOVERY_PEAK_DAYS:
        progress = (days_since_last_play - REDISCOVERY_MIN_DAYS) / (REDISCOVERY_PEAK_DAYS - REDISCOVERY_MIN_DAYS)
        return WEIGHT_REDISCOVERY_MAX * progress
    progress = (REDISCOVERY_MAX_DAYS - days_since_last_play) / (REDISCOVERY_MAX_DAYS - REDISCOVERY_PEAK_DAYS)
    return WEIGHT_REDISCOVERY_MAX * max(0.25, progress)


def _track_pair_similarity(
    a: Track,
    b: Track,
    audio_cache: Dict[int, Dict[str, float]],
) -> float:
    """Pairwise similarity in [0, 1] used by sliding-window MMR diversity re-ranking."""
    sim = 0.0
    art_a = _norm_key(a.artist, _GENERIC_ARTISTS)
    art_b = _norm_key(b.artist, _GENERIC_ARTISTS)
    if art_a and art_a == art_b:
        sim += 0.55

    alb_a = _norm_key(a.album, _GENERIC_ALBUMS)
    alb_b = _norm_key(b.album, _GENERIC_ALBUMS)
    if alb_a and alb_a == alb_b:
        sim += 0.25

    gen_a = _norm_key(a.genre, _GENERIC_GENRES)
    gen_b = _norm_key(b.genre, _GENERIC_GENRES)
    if gen_a and gen_a == gen_b:
        sim += 0.12

    mood_a = (a.mood_label or "").strip().lower()
    mood_b = (b.mood_label or "").strip().lower()
    if mood_a and mood_a == mood_b:
        sim += 0.08

    if a.id is not None and b.id is not None:
        fa = audio_cache.get(a.id)
        fb = audio_cache.get(b.id)
        if fa and fb:
            a_sim = _audio_rbf_similarity(fa, fb, min_overlap=2, sigma=0.22)
            if a_sim is not None and a_sim > 0.7:
                sim += 0.15 * ((a_sim - 0.7) / 0.3)

    return min(1.0, sim)


def _apply_mmr_diversity(
    scored_tracks: List[Tuple[Track, float]],
    audio_cache: Dict[int, Dict[str, float]],
    window_limit: int = MMR_WINDOW_LIMIT,
    lambda_param: float = MMR_LAMBDA,
    lookback: int = MMR_LOOKBACK,
    max_consecutive_artist: int = MMR_MAX_CONSECUTIVE_ARTIST,
) -> List[Track]:
    """
    Sliding-window Maximal Marginal Relevance (MMR) re-ranking for the top
    `window_limit` tracks. Balances relevance against multi-factor redundancy
    (artist, album, genre, mood, audio vibe) with a hard cap on consecutive
    tracks from the same artist.
    """
    if len(scored_tracks) <= 2:
        return [t for t, _ in scored_tracks]

    head = list(scored_tracks[:window_limit])
    tail = [t for t, _ in scored_tracks[window_limit:]]

    raw_scores = [s for _, s in head]
    max_s = max(raw_scores)
    min_s = min(raw_scores)
    span = max_s - min_s

    # If all tracks in the head have identical scores (e.g., cold-start user),
    # keep the deterministic sort order intact.
    if span <= 1e-6:
        return [t for t, _ in head] + tail

    # Normalize scores to [0, 1] for MMR trade-off
    remaining: List[Tuple[Track, float, int]] = [
        (t, (s - min_s) / span, idx) for idx, (t, s) in enumerate(head)
    ]

    selected: List[Track] = []
    recent_artists: List[str] = []

    def artist_slot_key(t: Track) -> str:
        k = _norm_key(t.artist, _GENERIC_ARTISTS)
        return k if k else f"__id_{t.id}"

    while remaining:
        best_pos = 0
        best_mmr = -1e9
        best_tie = 10**9

        recent_window = selected[-lookback:] if lookback > 0 else []
        n_recent = len(recent_window)

        # Check if we have at least one candidate not violating max_consecutive_artist
        blocked_artist: Optional[str] = None
        if len(recent_artists) >= max_consecutive_artist and all(
            a == recent_artists[-1] for a in recent_artists[-max_consecutive_artist:]
        ):
            blocked_artist = recent_artists[-1]

        has_non_blocked = (
            any(artist_slot_key(t) != blocked_artist for t, _, _ in remaining)
            if blocked_artist is not None
            else True
        )

        for idx, (cand, norm_rel, orig_rank) in enumerate(remaining):
            if blocked_artist is not None and has_non_blocked and artist_slot_key(cand) == blocked_artist:
                continue

            max_sim = 0.0
            if n_recent > 0:
                for offset, prev_track in enumerate(recent_window):
                    # More recent selections weigh more heavily in redundancy penalty
                    distance = n_recent - offset  # 1 = immediately previous
                    pos_decay = 0.72 ** (distance - 1)
                    sim = _track_pair_similarity(cand, prev_track, audio_cache) * pos_decay
                    if sim > max_sim:
                        max_sim = sim

            mmr_score = lambda_param * norm_rel - (1.0 - lambda_param) * max_sim
            if mmr_score > best_mmr + 1e-9 or (abs(mmr_score - best_mmr) <= 1e-9 and orig_rank < best_tie):
                best_mmr = mmr_score
                best_pos = idx
                best_tie = orig_rank

        chosen_track, _, _ = remaining.pop(best_pos)
        selected.append(chosen_track)
        recent_artists.append(artist_slot_key(chosen_track))

    selected.extend(tail)
    return selected


def _pick_reason_label(components: Dict[str, float], is_fav: bool, is_liked: bool, is_disliked: bool) -> str:
    """Return a concise German UI-ready explanation for why a track is ranked here."""
    if is_disliked:
        return "Ausgeblendet (Dislike)"
    if is_fav:
        if components.get("rediscovery", 0.0) >= 1.2:
            return "Favorit · Lange nicht gehört"
        if components.get("session", 0.0) >= 1.0:
            return "Favorit · Passt zur Session"
        return "Dein Favorit"
    if components.get("session", 0.0) >= 1.2:
        return "Passt zu deiner Session"
    if components.get("time_context", 0.0) >= 1.0:
        return "Passt zu dieser Tageszeit"
    if components.get("rediscovery", 0.0) >= 1.0:
        return "Lange nicht gehört"
    if components.get("newness", 0.0) >= 1.5:
        if components.get("audio", 0.0) + components.get("taste", 0.0) >= 1.0:
            return "Neu & dein Geschmack"
        return "Neu in der Mediathek"
    if is_liked:
        return "Gefällt dir"
    if components.get("play", 0.0) >= 4.0:
        return "Dein Dauerbrenner"
    if components.get("audio", 0.0) >= 1.0:
        return "Klanglich dein Stil"
    if components.get("exploration", 0.0) >= 0.4:
        return "Unentdeckter Tipp"
    if components.get("taste", 0.0) >= 0.6:
        return "Passender Artist/Genre"
    return ""


def compute_user_library_ranking(
    session: Session,
    user_id: int,
    tracks: Optional[List[Track]] = None,
    now: Optional[datetime] = None,
    tz_offset_minutes: Optional[int] = None,
) -> Dict[str, object]:
    """
    Computes strictly user-scoped scores, play counts, explainability reasons,
    and MMR diversity-adjusted ordering for all given tracks (or the entire
    library if `tracks` is None).
    """
    now_utc = _to_utc(now) or datetime.now(timezone.utc)
    now_local = _to_local_dt(now_utc, tz_offset_minutes)
    now_hour = now_local.hour + now_local.minute / 60.0
    now_is_weekend = now_local.weekday() >= 5

    if tracks is None:
        from app.models import User
        u = session.get(User, user_id)
        fid = int(getattr(u, "family_id", 1) or 1) if u is not None else 1
        tracks = list(session.exec(select(Track).where(Track.family_id == fid)).all())

    if not tracks:
        return {
            "algorithm_version": ALGORITHM_VERSION,
            "ordered_ids": [],
            "scores": {},
            "reasons": {},
            "user_play_counts": {},
            "user_last_played_at": {},
            "liked_ids": [],
            "favorite_ids": [],
            "disliked_ids": [],
        }

    # 1. Fetch strictly user-scoped explicit interactions
    favorite_ids: Set[int] = set(
        session.exec(select(Favorite.track_id).where(Favorite.user_id == user_id)).all()
    )
    raw_liked_ids: Set[int] = set(
        session.exec(select(TrackLike.track_id).where(TrackLike.user_id == user_id)).all()
    )
    # Invariant: Favorited tracks always count as liked in the background
    effective_liked_ids: Set[int] = raw_liked_ids | favorite_ids

    disliked_ids: Set[int] = set(
        session.exec(select(TrackDislike.track_id).where(TrackDislike.user_id == user_id)).all()
    )

    # User's own playlists (strictly Playlist.user_id == user_id)
    user_playlist_ids = list(
        session.exec(select(Playlist.id).where(Playlist.user_id == user_id)).all()
    )
    playlist_track_ids: Set[int] = set()
    if user_playlist_ids:
        playlist_track_ids = set(
            session.exec(
                select(PlaylistItem.track_id).where(PlaylistItem.playlist_id.in_(user_playlist_ids))
            ).all()
        )

    # 2. Fetch strictly user-scoped playback events ordered chronologically
    events = list(
        session.exec(
            select(PlayEvent)
            .where(PlayEvent.user_id == user_id)
            .order_by(PlayEvent.played_at.asc())
        ).all()
    )

    track_by_id: Dict[int, Track] = {t.id: t for t in tracks if t.id is not None}
    audio_cache: Dict[int, Dict[str, float]] = {
        tid: _extract_audio_features(t) for tid, t in track_by_id.items()
    }

    raw_play_mass: Dict[int, float] = defaultdict(float)
    raw_skip_mass: Dict[int, float] = defaultdict(float)
    decayed_completion_sum: Dict[int, float] = defaultdict(float)
    decayed_exposure_sum: Dict[int, float] = defaultdict(float)
    user_play_counts: Counter = Counter()
    user_skip_counts: Counter = Counter()
    last_qualified_play_at: Dict[int, datetime] = {}

    # Short-term session plays (within last SESSION_WINDOW_MINUTES)
    session_events: List[Tuple[int, datetime, float]] = []

    # Circadian context accumulators (for qualified plays)
    total_qualified_plays = 0
    ctx_track_mass: Dict[int, float] = defaultdict(float)
    ctx_artist_mass: Counter = Counter()
    ctx_genre_mass: Counter = Counter()
    ctx_audio_sum: Dict[str, float] = defaultdict(float)
    ctx_audio_w: Dict[str, float] = defaultdict(float)

    for ev in events:
        tid = ev.track_id
        if tid not in track_by_id:
            continue
        track = track_by_id[tid]
        ev_time = _to_utc(ev.played_at) or now_utc
        age_sec = max(0.0, (now_utc - ev_time).total_seconds())
        age_days = age_sec / 86400.0
        decay = math.pow(0.5, age_days / HALF_LIFE_DAYS)

        duration = ev.track_duration if ev.track_duration is not None else track.duration
        is_skip = bool(ev.skipped) or is_skip_playback(ev.played_seconds, duration, completed=bool(ev.completed))

        decayed_exposure_sum[tid] += decay

        if is_skip:
            user_skip_counts[tid] += 1
            # Rule: Negative points ONLY if neither liked nor favorited
            if tid not in effective_liked_ids:
                raw_skip_mass[tid] += decay
        else:
            user_play_counts[tid] += 1
            total_qualified_plays += 1
            ratio = _listen_ratio(ev.played_seconds, duration, completed=bool(ev.completed))
            decayed_completion_sum[tid] += ratio * decay

            base = 1.0 + 2.0 * ratio
            if (ev.source or "manual") == "manual":
                base += WEIGHT_MANUAL_BONUS

            # Replay boost if re-played within 15 minutes
            prev_ts = last_qualified_play_at.get(tid)
            if prev_ts is not None and 0 < (ev_time - prev_ts).total_seconds() <= REPLAY_WINDOW_SECONDS:
                base += WEIGHT_REPLAY_BONUS

            raw_play_mass[tid] += base * decay
            if prev_ts is None or ev_time > prev_ts:
                last_qualified_play_at[tid] = ev_time

            # Short-term session intent
            if age_sec <= SESSION_WINDOW_MINUTES * 60.0 and tid not in disliked_ids:
                recency_w = 1.0 - 0.5 * (age_sec / (SESSION_WINDOW_MINUTES * 60.0))
                session_events.append((tid, ev_time, recency_w * max(0.5, ratio)))

            # Circadian / time-of-day context
            if tid not in disliked_ids:
                ev_local = _to_local_dt(ev_time, tz_offset_minutes)
                ev_hour = ev_local.hour + ev_local.minute / 60.0
                ev_is_weekend = ev_local.weekday() >= 5
                hour_sim = _cyclic_hour_similarity(now_hour, ev_hour)
                day_sim = 1.0 if ev_is_weekend == now_is_weekend else 0.45
                ctx_w = (hour_sim ** 2) * day_sim * decay * max(0.4, ratio)
                if ctx_w > 0.05:
                    ctx_track_mass[tid] += ctx_w
                    a_norm = _norm_key(track.artist, _GENERIC_ARTISTS)
                    g_norm = _norm_key(track.genre, _GENERIC_GENRES)
                    if a_norm:
                        ctx_artist_mass[a_norm] += ctx_w
                    if g_norm:
                        ctx_genre_mass[g_norm] += ctx_w
                    for fk, fv in audio_cache.get(tid, {}).items():
                        ctx_audio_sum[fk] += fv * ctx_w
                        ctx_audio_w[fk] += ctx_w

    # 3. Build strictly user-scoped long-term artist, genre, mood & audio taste profile
    artist_affinity: Counter = Counter()
    genre_affinity: Counter = Counter()
    mood_affinity: Counter = Counter()
    audio_sum: Dict[str, float] = defaultdict(float)
    audio_weight_sum: Dict[str, float] = defaultdict(float)

    for t in tracks:
        if t.id is None or t.id in disliked_ids:
            continue
        w = 0.0
        if t.id in favorite_ids:
            w += 5.0
        elif t.id in effective_liked_ids:
            w += 3.0
        if t.id in playlist_track_ids:
            w += 1.5
        if raw_play_mass.get(t.id, 0.0) > 0.0:
            w += min(4.5, math.log1p(raw_play_mass[t.id]) * 1.8)
        if w > 0.0:
            a_norm = _norm_key(t.artist, _GENERIC_ARTISTS)
            g_norm = _norm_key(t.genre, _GENERIC_GENRES)
            m_norm = (t.mood_label or "").strip().lower()
            if a_norm:
                artist_affinity[a_norm] += w
            if g_norm:
                genre_affinity[g_norm] += w
            if m_norm:
                mood_affinity[m_norm] += w
            for fk, fv in audio_cache.get(t.id, {}).items():
                audio_sum[fk] += fv * w
                audio_weight_sum[fk] += w

    max_artist_aff = max(artist_affinity.values(), default=0.0)
    max_genre_aff = max(genre_affinity.values(), default=0.0)
    max_mood_aff = max(mood_affinity.values(), default=0.0)
    user_audio_centroid: Dict[str, float] = {
        fk: audio_sum[fk] / audio_weight_sum[fk]
        for fk in audio_sum
        if audio_weight_sum[fk] > 0.0
    }

    # 4. Build short-term session intent profile (most recent unique tracks in last 60 min)
    session_track_weights: Dict[int, float] = {}
    for tid, _, w in reversed(session_events):
        if tid not in session_track_weights:
            session_track_weights[tid] = w
            if len(session_track_weights) >= SESSION_MAX_TRACKS:
                break

    session_audio_centroid: Dict[str, float] = {}
    session_genres: Counter = Counter()
    session_moods: Counter = Counter()
    session_artists: Counter = Counter()
    session_camelot_keys: List[Tuple[str, float]] = []

    if session_track_weights:
        s_audio_sum: Dict[str, float] = defaultdict(float)
        s_audio_w: Dict[str, float] = defaultdict(float)
        for stid, sw in session_track_weights.items():
            st = track_by_id[stid]
            a_norm = _norm_key(st.artist, _GENERIC_ARTISTS)
            g_norm = _norm_key(st.genre, _GENERIC_GENRES)
            m_norm = (st.mood_label or "").strip().lower()
            if a_norm:
                session_artists[a_norm] += sw
            if g_norm:
                session_genres[g_norm] += sw
            if m_norm:
                session_moods[m_norm] += sw
            if st.camelot_key:
                session_camelot_keys.append((st.camelot_key, sw))
            for fk, fv in audio_cache.get(stid, {}).items():
                s_audio_sum[fk] += fv * sw
                s_audio_w[fk] += sw
        session_audio_centroid = {
            fk: s_audio_sum[fk] / s_audio_w[fk]
            for fk in s_audio_sum
            if s_audio_w[fk] > 0.0
        }

    max_sess_genre = max(session_genres.values(), default=0.0)
    max_sess_mood = max(session_moods.values(), default=0.0)
    max_sess_artist = max(session_artists.values(), default=0.0)

    # 5. Circadian context normalization (only enabled with >= CIRCADIAN_MIN_PLAYS)
    circadian_active = total_qualified_plays >= CIRCADIAN_MIN_PLAYS
    max_ctx_track = max(ctx_track_mass.values(), default=0.0)
    max_ctx_artist = max(ctx_artist_mass.values(), default=0.0)
    max_ctx_genre = max(ctx_genre_mass.values(), default=0.0)
    ctx_audio_centroid: Dict[str, float] = (
        {
            fk: ctx_audio_sum[fk] / ctx_audio_w[fk]
            for fk in ctx_audio_sum
            if ctx_audio_w[fk] > 0.0
        }
        if circadian_active
        else {}
    )

    # 6. Compute final score per track for this user
    scores: Dict[int, float] = {}
    reasons: Dict[str, str] = {}
    scored_tracks: List[Tuple[Track, float]] = []

    for t in tracks:
        if t.id is None:
            continue
        tid = t.id
        is_disliked = tid in disliked_ids
        is_fav = tid in favorite_ids
        is_liked = tid in effective_liked_ids

        components: Dict[str, float] = {}
        score = 0.0

        # 6a. Explicit user signals (no time decay)
        if is_disliked:
            score += WEIGHT_DISLIKE
        else:
            if is_fav:
                score += WEIGHT_FAVORITE
            if is_liked:
                score += WEIGHT_LIKE
            if tid in playlist_track_ids:
                score += WEIGHT_PLAYLIST

        # 6b. Saturated implicit play & skip signals + Bayesian completion confidence
        play_component = 0.0
        if raw_play_mass.get(tid, 0.0) > 0.0:
            play_component += PLAY_SATURATION_SCALE * math.log1p(
                raw_play_mass[tid] / PLAY_SATURATION_KNEE
            )
        if raw_skip_mass.get(tid, 0.0) > 0.0 and not is_liked:
            play_component -= WEIGHT_SKIP_SATURATION * math.log1p(raw_skip_mass[tid])

        if decayed_exposure_sum.get(tid, 0.0) > 0.0:
            p_hat = (decayed_completion_sum.get(tid, 0.0) + BAYES_PRIOR_ALPHA) / (
                decayed_exposure_sum[tid] + BAYES_PRIOR_ALPHA + BAYES_PRIOR_BETA
            )
            conf_delta = WEIGHT_COMPLETION_CONFIDENCE * (p_hat - BAYES_PRIOR_MEAN)
            if is_liked and conf_delta < 0.0:
                conf_delta = 0.0
            play_component += conf_delta

        score += play_component
        components["play"] = play_component

        # 6c. Fatigue / recency cooldown (0-18h) & Rediscovery / nostalgia boost (21-180d)
        last_ts = last_qualified_play_at.get(tid)
        if last_ts is not None:
            hours_ago = max(0.0, (now_utc - last_ts).total_seconds() / 3600.0)
            if hours_ago < FATIGUE_WINDOW_HOURS:
                fatigue = WEIGHT_FATIGUE_MAX * (1.0 - (hours_ago / FATIGUE_WINDOW_HOURS))
                score += fatigue
                components["fatigue"] = fatigue
            elif not is_disliked and (is_fav or is_liked or user_play_counts[tid] >= 2):
                redisc = _rediscovery_boost(hours_ago / 24.0)
                if redisc > 0.0:
                    score += redisc
                    components["rediscovery"] = redisc

        # 6d. Cold-start / newness boost (unless user disliked or skipped it)
        created_utc = _to_utc(t.created_at)
        if created_utc is not None and not is_disliked and user_skip_counts[tid] == 0:
            days_old = max(0.0, (now_utc - created_utc).total_seconds() / 86400.0)
            if days_old < NEWNESS_WINDOW_DAYS:
                newness = WEIGHT_NEWNESS_MAX * (1.0 - (days_old / NEWNESS_WINDOW_DAYS))
                score += newness
                components["newness"] = newness

        # 6e. Taste affinity, Audio-feature similarity, Session intent, Circadian context & Exploration
        if not is_disliked and user_skip_counts[tid] == 0:
            a_norm = _norm_key(t.artist, _GENERIC_ARTISTS)
            g_norm = _norm_key(t.genre, _GENERIC_GENRES)
            m_norm = (t.mood_label or "").strip().lower()
            t_audio = audio_cache.get(tid, {})

            # Long-term metadata taste affinity
            taste_score = 0.0
            taste_norm_signals: List[float] = []
            if max_artist_aff > 0 and a_norm in artist_affinity:
                frac = artist_affinity[a_norm] / max_artist_aff
                taste_score += WEIGHT_ARTIST_AFFINITY_MAX * frac
                taste_norm_signals.append(frac)
            if max_genre_aff > 0 and g_norm in genre_affinity:
                frac = genre_affinity[g_norm] / max_genre_aff
                taste_score += WEIGHT_GENRE_AFFINITY_MAX * frac
                taste_norm_signals.append(frac)
            if max_mood_aff > 0 and m_norm in mood_affinity:
                frac = mood_affinity[m_norm] / max_mood_aff
                taste_score += WEIGHT_MOOD_AFFINITY_MAX * frac
                taste_norm_signals.append(frac)

            score += taste_score
            components["taste"] = taste_score

            # Content-based audio-feature taste centroid match
            audio_score = 0.0
            if user_audio_centroid and t_audio:
                sim = _audio_rbf_similarity(t_audio, user_audio_centroid, min_overlap=2, sigma=0.28)
                if sim is not None:
                    audio_score = WEIGHT_AUDIO_MATCH_MAX * sim
                    score += audio_score
                    components["audio"] = audio_score
                    taste_norm_signals.append(sim)

            # Controlled exploration (UCB-light) for unplayed tracks that fit user's taste
            if user_play_counts[tid] == 0 and taste_norm_signals:
                avg_fit = sum(taste_norm_signals) / len(taste_norm_signals)
                if avg_fit > 0.25:
                    expl = WEIGHT_EXPLORATION_MAX * ((avg_fit - 0.25) / 0.75)
                    score += expl
                    components["exploration"] = expl

            # Dual-horizon: Short-term session intent (for tracks not just played in this session)
            if session_track_weights and tid not in session_track_weights:
                sess_parts: List[Tuple[float, float]] = []  # (value_0_1, weight)
                if session_audio_centroid and t_audio:
                    s_sim = _audio_rbf_similarity(t_audio, session_audio_centroid, min_overlap=2, sigma=0.25)
                    if s_sim is not None:
                        sess_parts.append((s_sim, 0.50))
                if max_sess_genre > 0 and g_norm in session_genres:
                    sess_parts.append((session_genres[g_norm] / max_sess_genre, 0.25))
                if max_sess_mood > 0 and m_norm in session_moods:
                    sess_parts.append((session_moods[m_norm] / max_sess_mood, 0.20))
                if max_sess_artist > 0 and a_norm in session_artists:
                    sess_parts.append((session_artists[a_norm] / max_sess_artist, 0.15))
                if session_camelot_keys and t.camelot_key:
                    best_harm = max(
                        _camelot_compatibility(t.camelot_key, sk) for sk, _ in session_camelot_keys
                    )
                    if best_harm > 0.0:
                        sess_parts.append((best_harm, 0.20))

                if sess_parts:
                    w_sum = sum(w for _, w in sess_parts)
                    sess_match = sum(v * w for v, w in sess_parts) / max(w_sum, 1.0)
                    sess_score = WEIGHT_SESSION_INTENT_MAX * min(1.0, sess_match)
                    score += sess_score
                    components["session"] = sess_score

            # Circadian / time-of-day & day-of-week context
            if circadian_active:
                ctx_signals: List[Tuple[float, float]] = []
                if max_ctx_track > 0 and tid in ctx_track_mass:
                    ctx_signals.append((ctx_track_mass[tid] / max_ctx_track, 0.45))
                if max_ctx_artist > 0 and a_norm in ctx_artist_mass:
                    ctx_signals.append((ctx_artist_mass[a_norm] / max_ctx_artist, 0.25))
                if max_ctx_genre > 0 and g_norm in ctx_genre_mass:
                    ctx_signals.append((ctx_genre_mass[g_norm] / max_ctx_genre, 0.20))
                if ctx_audio_centroid and t_audio:
                    c_sim = _audio_rbf_similarity(t_audio, ctx_audio_centroid, min_overlap=2, sigma=0.28)
                    if c_sim is not None:
                        ctx_signals.append((c_sim, 0.30))

                if ctx_signals:
                    ctx_w_sum = sum(w for _, w in ctx_signals)
                    ctx_match = sum(v * w for v, w in ctx_signals) / max(ctx_w_sum, 1.0)
                    ctx_score = WEIGHT_TIME_CONTEXT_MAX * min(1.0, ctx_match)
                    score += ctx_score
                    components["time_context"] = ctx_score

        rounded = round(score, 4)
        scores[tid] = rounded
        scored_tracks.append((t, rounded))

        reason = _pick_reason_label(components, is_fav=is_fav, is_liked=is_liked, is_disliked=is_disliked)
        if reason:
            reasons[str(tid)] = reason

    # Sort descending by score, tie-break by created_at desc, id desc
    scored_tracks.sort(
        key=lambda item: (
            item[1],
            (_to_utc(item[0].created_at) or datetime.min.replace(tzinfo=timezone.utc)).timestamp(),
            item[0].id or 0,
        ),
        reverse=True,
    )

    ordered_tracks = _apply_mmr_diversity(
        scored_tracks,
        audio_cache=audio_cache,
        window_limit=MMR_WINDOW_LIMIT,
        lambda_param=MMR_LAMBDA,
        lookback=MMR_LOOKBACK,
        max_consecutive_artist=MMR_MAX_CONSECUTIVE_ARTIST,
    )

    return {
        "algorithm_version": ALGORITHM_VERSION,
        "ordered_ids": [t.id for t in ordered_tracks if t.id is not None],
        "scores": {str(k): v for k, v in scores.items()},
        "reasons": reasons,
        "user_play_counts": {str(k): int(v) for k, v in user_play_counts.items() if v > 0},
        "user_last_played_at": {str(k): v.isoformat() for k, v in last_qualified_play_at.items()},
        "liked_ids": sorted(effective_liked_ids),
        "favorite_ids": sorted(favorite_ids),
        "disliked_ids": sorted(disliked_ids),
    }
