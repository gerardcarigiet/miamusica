"""
MiaMusica 1:1 Personal Radio Flow & Hot Clock Service
-----------------------------------------------------
Brings professional radio music programming (sequencing, wave pacing, hot-clock
rotation, sandwich rule, multi-cluster taste, circadian dayparting, and reactive
skip-steering) to a 1:1 personal music library.
"""

from __future__ import annotations

import math
import random
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Iterable, List, Optional, Sequence, Set, Tuple

from sqlmodel import Session, select

from app.models import PlayEvent, Track, User
from app.services.taste_service import (
    UserTasteProfile,
    build_user_taste_profile,
    is_generic_album,
    is_generic_artist,
    is_generic_genre,
    make_rotation_rng,
    normalize_meta,
    recency_cooldown_factor,
    taste_affinity_score,
)


# ---------------------------------------------------------------------------
# Genre family mapping for musical bridge & clash detection
# ---------------------------------------------------------------------------
GENRE_FAMILIES: List[Tuple[str, str, str, Tuple[str, ...]]] = [
    ("rock", "Rock & Gitarren", "🎸", ("rock", "classic rock", "hard rock", "alternative", "grunge", "punk", "britpop", "krautrock", "prog")),
    ("metal", "Metal & Heavy", "🤘", ("metal", "heavy metal", "thrash", "death metal", "metalcore", "doom")),
    ("pop", "Pop & Charts", "✨", ("pop", "charts", "top 40", "synthpop", "mainstream", "adult contemporary", "disco", "nu disco")),
    ("indie_folk", "Indie, Folk & Akustik", "🌿", ("indie", "folk", "acoustic", "singer songwriter", "songwriter", "unplugged", "country", "americana", "celtic")),
    ("jazz_soul", "Jazz, Soul & Groove", "🎷", ("jazz", "soul", "funk", "blues", "r b", "rnb", "motown", "swing", "bossa", "lounge", "groove")),
    ("electronic", "Electronic & Beats", "⚡", ("electronic", "electro", "house", "techno", "dance", "edm", "trance", "synthwave", "dnb", "dubstep", "club")),
    ("chill", "Chill & Ambient", "🌙", ("chill", "ambient", "lofi", "lo fi", "downtempo", "trip hop", "new age", "meditation", "sleep", "easy listening")),
    ("hiphop", "Hip-Hop & Rap", "🎤", ("hip hop", "hiphop", "rap", "trap", "boom bap")),
    ("classical", "Klassik & Score", "🎻", ("klassik", "classical", "symphon", "barock", "opera", "orchestra", "piano", "soundtrack", "filmmusik", "score")),
    ("regional", "Mundart, Schlager & Chanson", "🏔️", ("mundart", "schweiz", "swiss", "romontsch", "rumantsch", "schlager", "volksmusik", "chanson", "french", "italian")),
    ("latin_reggae", "Latin, Reggae & World", "🌴", ("latin", "salsa", "reggae", "reggaeton", "dub", "ska", "world", "afrobeat", "samba", "flamenco")),
    ("kids", "Kinder & Familie", "🧸", ("kinder", "kids", "children", "lullaby", "märchen", "maerchen", "hörspiel")),
]

# Compatible neighboring genre families (symmetric)
ADJACENT_FAMILIES: Set[Tuple[str, str]] = {
    ("rock", "indie_folk"),
    ("rock", "pop"),
    ("rock", "metal"),
    ("rock", "jazz_soul"),
    ("pop", "indie_folk"),
    ("pop", "electronic"),
    ("pop", "jazz_soul"),
    ("pop", "regional"),
    ("pop", "latin_reggae"),
    ("indie_folk", "jazz_soul"),
    ("indie_folk", "chill"),
    ("indie_folk", "regional"),
    ("jazz_soul", "chill"),
    ("jazz_soul", "hiphop"),
    ("jazz_soul", "latin_reggae"),
    ("electronic", "chill"),
    ("electronic", "hiphop"),
    ("chill", "classical"),
    ("classical", "indie_folk"),
}

# Hard stylistic clashes that should be separated by a bridge track
CLASHING_FAMILIES: Set[Tuple[str, str]] = {
    ("metal", "classical"),
    ("metal", "chill"),
    ("metal", "kids"),
    ("metal", "regional"),
    ("classical", "hiphop"),
    ("classical", "electronic"),
    ("kids", "hiphop"),
    ("kids", "electronic"),
}


def get_genre_family(genre: Optional[str]) -> str:
    norm = normalize_meta(genre)
    if not norm or is_generic_genre(genre):
        return "other"
    for fam_id, _, _, keywords in GENRE_FAMILIES:
        if any(kw in norm for kw in keywords):
            return fam_id
    return "other"


def _genre_family_meta(fam_id: str) -> Tuple[str, str]:
    for fid, label, emoji, _ in GENRE_FAMILIES:
        if fid == fam_id:
            return label, emoji
    return ("Dein Mix", "🎵")


def _genre_relation(fam_a: str, fam_b: str) -> float:
    """Return stylistic compatibility bonus/penalty between two genre families."""
    if fam_a == "other" or fam_b == "other":
        return 0.0
    if fam_a == fam_b:
        return 0.55
    pair = (fam_a, fam_b)
    rev = (fam_b, fam_a)
    if pair in ADJACENT_FAMILIES or rev in ADJACENT_FAMILIES:
        return 0.25
    if pair in CLASHING_FAMILIES or rev in CLASHING_FAMILIES:
        return -0.90
    return -0.15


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


def camelot_compatibility(key_a: Optional[str], key_b: Optional[str]) -> float:
    """Harmonic compatibility in [0.0, 1.0] using the Camelot wheel."""
    pa = _parse_camelot(key_a)
    pb = _parse_camelot(key_b)
    if pa is None or pb is None:
        return 0.0
    na, ma = pa
    nb, mb = pb
    if na == nb and ma == mb:
        return 1.0
    if na == nb and ma != mb:
        return 0.85
    diff = min((na - nb) % 12, (nb - na) % 12)
    if diff == 1 and ma == mb:
        return 0.80
    if diff == 2 and ma == mb:
        return 0.35
    return 0.0


def bpm_compatibility(bpm_a: Optional[float], bpm_b: Optional[float]) -> float:
    """Smooth BPM transition score in [0.0, 1.0], allowing half/double-time matches."""
    if not bpm_a or not bpm_b or bpm_a <= 0 or bpm_b <= 0:
        return 0.5
    diff = min(
        abs(bpm_a - bpm_b),
        abs(bpm_a - bpm_b * 2.0),
        abs(bpm_a * 2.0 - bpm_b),
    )
    if diff <= 6.0:
        return 1.0
    if diff >= 36.0:
        return 0.0
    return max(0.0, 1.0 - (diff - 6.0) / 30.0)


def transition_score(prev_track: Track, cand_track: Track) -> float:
    """
    Compute musical transition smoothness between two consecutive tracks.
    Higher is smoother (range roughly [-2.0, +3.6]).
    """
    score = 0.0

    # 1. BPM continuity
    score += bpm_compatibility(prev_track.bpm, cand_track.bpm) * 1.15

    # 2. Camelot harmonic match
    score += camelot_compatibility(prev_track.camelot_key, cand_track.camelot_key) * 0.90

    # 3. Energy step smoothness (avoid jarring jumps > 0.32)
    if prev_track.energy is not None and cand_track.energy is not None:
        e_diff = abs(float(prev_track.energy) - float(cand_track.energy))
        if e_diff <= 0.16:
            score += 0.70
        elif e_diff <= 0.28:
            score += 0.30
        else:
            score -= min(1.1, (e_diff - 0.28) * 3.0)

    # 4. Valence continuity
    if prev_track.valence is not None and cand_track.valence is not None:
        v_diff = abs(float(prev_track.valence) - float(cand_track.valence))
        if v_diff <= 0.22:
            score += 0.35
        elif v_diff > 0.45:
            score -= 0.35

    # 5. Genre family compatibility / clash avoidance
    fam_a = get_genre_family(prev_track.genre)
    fam_b = get_genre_family(cand_track.genre)
    score += _genre_relation(fam_a, fam_b)

    # 6. Loudness jump protection (avoid extreme quiet -> brickwall jumps)
    if prev_track.loudness_lufs is not None and cand_track.loudness_lufs is not None:
        lufs_diff = abs(float(prev_track.loudness_lufs) - float(cand_track.loudness_lufs))
        if lufs_diff > 6.0:
            score -= min(0.7, (lufs_diff - 6.0) * 0.12)

    return score


# ---------------------------------------------------------------------------
# Wave / Sawtooth Pacing
# ---------------------------------------------------------------------------
def wave_target_energy(
    position: int,
    total: int,
    base_energy: float = 0.55,
    amplitude: float = 0.14,
    pacing: str = "wave",
) -> float:
    """
    Compute the dramaturgic target energy for slot `position` in a radio set.
    Prevents flat monotony by creating organic radio wave curves.
    """
    base = max(0.15, min(0.88, float(base_energy)))
    progress = position / max(1, total - 1) if total > 1 else 0.0

    # Period ~6 tracks: opener slightly inviting, peaks around pos 2, breathes around pos 4-5
    wave = math.sin((position * 2.0 * math.pi / 6.0) + 0.35) * amplitude

    if pacing == "build":
        slope = (progress - 0.5) * 0.22
        return max(0.12, min(0.95, base + slope + wave * 0.75))
    if pacing == "wind_down":
        slope = (0.5 - progress) * 0.22
        return max(0.10, min(0.90, base + slope + wave * 0.75))
    if pacing == "steady":
        return max(0.12, min(0.92, base + wave * 0.45))

    # Default "wave": slightly strong opener at pos 0, then organic breathing wave
    opener_boost = 0.05 if position == 0 else 0.0
    return max(0.12, min(0.94, base + wave + opener_boost))


# ---------------------------------------------------------------------------
# Core Radio Flow Sequencer
# ---------------------------------------------------------------------------
def sequence_tracks_for_radio(
    tracks: Sequence[Track],
    seed_track: Optional[Track] = None,
    pacing: str = "wave",
    base_energy: Optional[float] = None,
    artist_gap: int = 4,
    album_gap: int = 3,
    discovery_ids: Optional[Set[int]] = None,
    enforce_sandwich: bool = True,
    rng: Optional[random.Random] = None,
) -> List[Track]:
    """
    Order a pool of tracks into a smooth, dramaturgic radio sequence using:
    - Pairwise transition chaining (BPM, Camelot, Energy, Valence, Genre, LUFS)
    - Wave pacing (prevents consecutive ballads or relentless high-energy fatigue)
    - Artist & album separation windows
    - Sandwich rule (never two unfamiliar discovery tracks back-to-back)
    """
    items = [t for t in tracks if t is not None]
    if len(items) <= 2:
        return list(items)

    disc_set = set(discovery_ids or set())
    energies = [float(t.energy) for t in items if t.energy is not None]
    eff_base_energy = (
        float(base_energy)
        if base_energy is not None
        else (sum(energies) / len(energies) if energies else 0.55)
    )

    remaining = list(items)
    ordered: List[Track] = []
    recent_artists: List[str] = []
    recent_albums: List[str] = []

    def _art_key(t: Track) -> str:
        return "" if is_generic_artist(t.artist) else normalize_meta(t.artist)

    def _alb_key(t: Track) -> str:
        return "" if is_generic_album(t.album) else normalize_meta(t.album)

    # Choose opener: explicit seed_track, or best familiar opener close to slot-0 target energy
    opener: Track
    if seed_track is not None and any(t.id == seed_track.id for t in remaining):
        opener = next(t for t in remaining if t.id == seed_track.id)
        remaining.remove(opener)
    else:
        target0 = wave_target_energy(0, len(items), eff_base_energy, pacing=pacing)
        familiar_pool = [t for t in remaining if t.id not in disc_set] if (enforce_sandwich and disc_set) else remaining
        opener_pool = familiar_pool if familiar_pool else remaining

        def _opener_score(idx_t: Tuple[int, Track]) -> float:
            idx, t = idx_t
            # Favor tracks near the top of the incoming ranking while matching opener energy
            rank_bonus = max(0.0, 1.0 - (idx / max(1, len(opener_pool)))) * 0.8
            e_pen = abs(float(t.energy) - target0) * 1.4 if t.energy is not None else 0.25
            jitter = rng.uniform(0.0, 0.12) if rng else 0.0
            return rank_bonus - e_pen + jitter

        opener = max(enumerate(opener_pool), key=_opener_score)[1]
        remaining.remove(opener)

    ordered.append(opener)
    recent_artists.append(_art_key(opener))
    recent_albums.append(_alb_key(opener))

    total = len(items)
    while remaining:
        pos = len(ordered)
        prev = ordered[-1]
        prev_is_discovery = (prev.id in disc_set) if disc_set else False
        target_e = wave_target_energy(pos, total, eff_base_energy, pacing=pacing)

        blocked_artists = {a for a in recent_artists[-artist_gap:] if a}
        blocked_albums = {a for a in recent_albums[-album_gap:] if a}

        # Check whether familiar candidates remain for the sandwich rule
        has_familiar = bool(
            enforce_sandwich
            and prev_is_discovery
            and any(t.id not in disc_set for t in remaining)
        )

        best_idx = 0
        best_score = -1e9

        for idx, cand in enumerate(remaining):
            is_disc = (cand.id in disc_set) if disc_set else False
            sc = transition_score(prev, cand)

            # Sandwich rule: strongly avoid back-to-back unknown/discovery tracks
            if has_familiar and is_disc:
                sc -= 4.5

            # Wave target energy alignment
            if cand.energy is not None:
                sc -= abs(float(cand.energy) - target_e) * 1.65

            # Artist & album separation
            ak = _art_key(cand)
            if ak and ak in blocked_artists:
                # Stronger penalty the closer the repeat is
                dist = 1
                for back in range(1, min(artist_gap, len(recent_artists)) + 1):
                    if recent_artists[-back] == ak:
                        dist = back
                        break
                sc -= 3.8 / dist

            albk = _alb_key(cand)
            if albk and albk in blocked_albums:
                sc -= 1.4

            # Anti-monotony: avoid 3 tracks in a row with identical mood_label if alternatives exist
            if (
                len(ordered) >= 2
                and cand.mood_label
                and ordered[-1].mood_label == cand.mood_label
                and ordered[-2].mood_label == cand.mood_label
            ):
                sc -= 0.45

            if rng is not None:
                sc += rng.uniform(0.0, 0.14)

            if sc > best_score:
                best_score = sc
                best_idx = idx

        chosen = remaining.pop(best_idx)
        ordered.append(chosen)
        recent_artists.append(_art_key(chosen))
        recent_albums.append(_alb_key(chosen))

    return ordered


# ---------------------------------------------------------------------------
# Dayparting (Circadian Radio Guardrails)
# ---------------------------------------------------------------------------
def compute_daypart_profile(
    local_hour: int,
    is_weekend: bool = False,
    personal_hour_energy: Optional[float] = None,
    personal_hour_valence: Optional[float] = None,
) -> Dict[str, Any]:
    """
    Compute the current daypart's target energy, valence, pacing mode and label,
    blending personal circadian listening history (60%) with radio guardrails (40%).
    """
    h = int(local_hour) % 24
    if 5 <= h < 11:
        dp_id = "morning"
        label = "Wochenend-Morgen" if is_weekend else "Guten-Morgen-Flow"
        emoji = "🌅"
        guard_e = 0.50 if is_weekend else 0.58
        guard_v = 0.64
        pacing = "build"
    elif 11 <= h < 17:
        dp_id = "daytime"
        label = "Tages-Drive"
        emoji = "☀️"
        guard_e = 0.64
        guard_v = 0.60
        pacing = "wave"
    elif 17 <= h < 22:
        dp_id = "evening"
        label = "Feierabend-Vibe"
        emoji = "🌇"
        guard_e = 0.52
        guard_v = 0.54
        pacing = "wind_down"
    else:
        dp_id = "late_night"
        label = "Late-Night-Lounge"
        emoji = "🌙"
        guard_e = 0.36
        guard_v = 0.44
        pacing = "wind_down"

    if personal_hour_energy is not None:
        target_e = round(0.60 * float(personal_hour_energy) + 0.40 * guard_e, 3)
        learned = True
    else:
        target_e = guard_e
        learned = False

    if personal_hour_valence is not None:
        target_v = round(0.60 * float(personal_hour_valence) + 0.40 * guard_v, 3)
    else:
        target_v = guard_v

    return {
        "id": dp_id,
        "label": label,
        "emoji": emoji,
        "target_energy": max(0.15, min(0.90, target_e)),
        "target_valence": max(0.15, min(0.90, target_v)),
        "pacing": pacing,
        "learned_from_user": learned,
    }


def _compute_personal_hour_vibe(
    session: Session,
    user_id: int,
    tracks_by_id: Dict[int, Track],
    local_hour: int,
    tz_offset_minutes: int = 0,
) -> Tuple[Optional[float], Optional[float]]:
    """Learn the user's preferred energy & valence around `local_hour` from non-skipped PlayEvents."""
    cutoff = datetime.now(timezone.utc) - timedelta(days=90)
    events = session.exec(
        select(PlayEvent).where(
            PlayEvent.user_id == user_id,
            PlayEvent.skipped == False,  # noqa: E712
            PlayEvent.played_at >= cutoff,
        )
    ).all()

    e_sum = 0.0
    e_w = 0.0
    v_sum = 0.0
    v_w = 0.0
    matches = 0

    for ev in events:
        if ev.track_id not in tracks_by_id or ev.played_at is None:
            continue
        ts = ev.played_at
        if ts.tzinfo is None:
            ts = ts.replace(tzinfo=timezone.utc)
        ev_local = ts - timedelta(minutes=tz_offset_minutes)
        ev_hour = ev_local.hour + ev_local.minute / 60.0
        angle = 2.0 * math.pi * (ev_hour - float(local_hour)) / 24.0
        hour_sim = 0.5 * (1.0 + math.cos(angle))
        if hour_sim < 0.72:
            continue
        tr = tracks_by_id[ev.track_id]
        matches += 1
        w = hour_sim * (1.4 if ev.completed else 1.0)
        if tr.energy is not None:
            e_sum += float(tr.energy) * w
            e_w += w
        if tr.valence is not None:
            v_sum += float(tr.valence) * w
            v_w += w

    if matches < 3:
        return None, None
    return (e_sum / e_w if e_w > 0 else None), (v_sum / v_w if v_w > 0 else None)


# ---------------------------------------------------------------------------
# Multi-Cluster Taste Detection (solves the "lukewarm average" problem)
# ---------------------------------------------------------------------------
@dataclass
class TasteCluster:
    id: str
    family: str
    energy_band: str  # "calm" | "mid" | "drive"
    label: str
    emoji: str
    avg_energy: float
    avg_valence: float
    avg_bpm: Optional[float]
    top_genres: List[str] = field(default_factory=list)
    track_count: int = 0
    weight: float = 0.0
    share: float = 0.0

    def to_dict(self) -> Dict[str, Any]:
        return {
            "id": self.id,
            "family": self.family,
            "energy_band": self.energy_band,
            "label": self.label,
            "emoji": self.emoji,
            "avg_energy": round(self.avg_energy, 3),
            "avg_valence": round(self.avg_valence, 3),
            "avg_bpm": round(self.avg_bpm, 1) if self.avg_bpm is not None else None,
            "top_genres": self.top_genres,
            "track_count": self.track_count,
            "share": round(self.share, 3),
        }


def _energy_band(energy: Optional[float]) -> str:
    if energy is None:
        return "mid"
    if energy < 0.44:
        return "calm"
    if energy >= 0.66:
        return "drive"
    return "mid"


def _band_prefix(band: str) -> str:
    if band == "calm":
        return "Entspannt: "
    if band == "drive":
        return "Energie: "
    return ""


def detect_taste_clusters(
    all_tracks: Sequence[Track],
    profile: UserTasteProfile,
    max_clusters: int = 4,
) -> List[TasteCluster]:
    """
    Split a user's taste into 1–4 coherent listening clusters ("Sendestrecken")
    instead of collapsing disparate genres/energies into a lukewarm average.
    """
    buckets: Dict[Tuple[str, str], List[Tuple[Track, float]]] = {}

    for t in all_tracks:
        if t.id is None or t.id in profile.disliked_ids:
            continue
        w = 0.0
        if t.id in profile.user_fav_ids:
            w += 5.0
        if t.id in profile.user_liked_ids:
            w += 3.0
        plays = int(profile.user_play_counts.get(t.id, 0))
        if plays > 0:
            w += min(4.0, float(plays))
        if w <= 0:
            continue

        fam = get_genre_family(t.genre)
        band = _energy_band(t.energy)
        buckets.setdefault((fam, band), []).append((t, w))

    # Cold-start fallback: cluster library itself if user has no personal signals yet
    if not buckets:
        for t in all_tracks:
            if t.id is None or t.id in profile.disliked_ids:
                continue
            fam = get_genre_family(t.genre)
            band = _energy_band(t.energy)
            buckets.setdefault((fam, band), []).append((t, 1.0))

    if not buckets:
        return []

    raw_clusters: List[TasteCluster] = []
    for (fam, band), entries in buckets.items():
        total_w = sum(w for _, w in entries)
        e_vals = [(float(t.energy), w) for t, w in entries if t.energy is not None]
        v_vals = [(float(t.valence), w) for t, w in entries if t.valence is not None]
        b_vals = [(float(t.bpm), w) for t, w in entries if t.bpm and t.bpm > 0]

        avg_e = (
            sum(x * w for x, w in e_vals) / sum(w for _, w in e_vals)
            if e_vals
            else (0.34 if band == "calm" else (0.76 if band == "drive" else 0.55))
        )
        avg_v = (
            sum(x * w for x, w in v_vals) / sum(w for _, w in v_vals)
            if v_vals
            else 0.52
        )
        avg_b = (
            sum(x * w for x, w in b_vals) / sum(w for _, w in b_vals)
            if b_vals
            else None
        )

        genre_counts: Counter = Counter()
        for t, w in entries:
            if not is_generic_genre(t.genre):
                genre_counts[(t.genre or "").strip()] += w
        top_genres = [g for g, _ in genre_counts.most_common(3)]

        base_label, emoji = _genre_family_meta(fam)
        label = f"{_band_prefix(band)}{base_label}"
        raw_clusters.append(
            TasteCluster(
                id=f"{fam}:{band}",
                family=fam,
                energy_band=band,
                label=label,
                emoji=emoji,
                avg_energy=avg_e,
                avg_valence=avg_v,
                avg_bpm=avg_b,
                top_genres=top_genres,
                track_count=len(entries),
                weight=total_w,
            )
        )

    raw_clusters.sort(key=lambda c: c.weight, reverse=True)
    selected = raw_clusters[:max_clusters]
    sum_w = sum(c.weight for c in selected) or 1.0
    for c in selected:
        c.share = c.weight / sum_w
    return selected


def pick_active_cluster(
    clusters: Sequence[TasteCluster],
    target_energy: float,
    preferred_cluster_id: Optional[str] = None,
) -> Optional[TasteCluster]:
    """Select the taste cluster matching `preferred_cluster_id` or best aligned with `target_energy`."""
    if not clusters:
        return None
    if preferred_cluster_id:
        for c in clusters:
            if c.id == preferred_cluster_id:
                return c

    # Balance cluster importance (share) with daypart energy alignment
    def _score(c: TasteCluster) -> float:
        e_fit = max(0.0, 1.0 - abs(c.avg_energy - target_energy) * 1.8)
        return c.share * 0.55 + e_fit * 0.45

    return max(clusters, key=_score)


# ---------------------------------------------------------------------------
# Reactive Skip-Steering Analyzer
# ---------------------------------------------------------------------------
def analyze_session_skips(
    skipped_tracks: Sequence[Track],
    explicit_steer: Optional[str] = None,
    seed_track: Optional[Track] = None,
) -> Dict[str, Any]:
    """
    Translate explicit mood-steering buttons AND recent session skips into live
    adjustments for target energy, damped genres, and a user-facing German note.
    """
    energy_delta = 0.0
    valence_delta = 0.0
    damped_families: Set[str] = set()
    damped_artists: Set[str] = set()
    boosted_family: Optional[str] = None
    note: Optional[str] = None

    clean_steer = (explicit_steer or "").strip().lower()
    if clean_steer == "calmer":
        energy_delta -= 0.22
        note = "Ruhiger gesteuert — sanftere Energie & entspannter Flow"
    elif clean_steer == "more_drive":
        energy_delta += 0.22
        valence_delta += 0.06
        note = "Mehr Drive — treibendere BPM & höhere Energie"
    elif clean_steer == "more_like_this" and seed_track is not None:
        fam = get_genre_family(seed_track.genre)
        if fam != "other":
            boosted_family = fam
        note = f"Mehr in Richtung «{seed_track.title}»"

    # Reactive skip intelligence when >= 2 skips happened in the current session
    valid_skips = [t for t in skipped_tracks if t is not None]
    for t in valid_skips:
        if not is_generic_artist(t.artist):
            damped_artists.add(normalize_meta(t.artist))

    if len(valid_skips) >= 2:
        skip_energies = [float(t.energy) for t in valid_skips if t.energy is not None]
        if len(skip_energies) >= 2 and not clean_steer:
            avg_skip_e = sum(skip_energies) / len(skip_energies)
            if avg_skip_e <= 0.45:
                energy_delta += 0.18
                note = "Ruhigere Titel übersprungen — ich gebe etwas mehr Drive"
            elif avg_skip_e >= 0.68:
                energy_delta -= 0.18
                note = "Intensivere Titel übersprungen — ich schalte etwas runter"

        fam_counts = Counter(
            get_genre_family(t.genre)
            for t in valid_skips
            if get_genre_family(t.genre) != "other"
        )
        for fam, cnt in fam_counts.items():
            if cnt >= 2 and fam != boosted_family:
                damped_families.add(fam)
                if note is None:
                    fam_label, _ = _genre_family_meta(fam)
                    note = f"Du überspringst gerade {fam_label} — ich wechsle die Farbe"

    return {
        "energy_delta": max(-0.35, min(0.35, energy_delta)),
        "valence_delta": max(-0.20, min(0.20, valence_delta)),
        "damped_families": damped_families,
        "damped_artists": damped_artists,
        "boosted_family": boosted_family,
        "note": note,
    }


# ---------------------------------------------------------------------------
# 1:1 Personal Radio ("Mein Radio") Hot-Clock Generator
# ---------------------------------------------------------------------------
def build_personal_radio_batch(
    session: Session,
    current_user: User,
    limit: int = 20,
    discovery_level: float = 0.30,
    tz_offset_minutes: int = 0,
    cluster_id: Optional[str] = None,
    steer: Optional[str] = None,
    current_track_id: Optional[int] = None,
    played_track_ids: Optional[Sequence[int]] = None,
    skipped_track_ids: Optional[Sequence[int]] = None,
    refresh_token: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Build a sequenced 1:1 Personal Radio batch using:
    - Multi-cluster taste coherence
    - Learned circadian dayparting
    - Hot Clock rotation (Anker / Comeback / Entdeckung) controlled by `discovery_level`
    - Strict Sandwich Rule (never two discoveries back-to-back)
    - Reactive skip-steering & explicit mood steering
    """
    from app.services.tenant_service import get_family_id

    safe_limit = max(6, min(int(limit), 40))
    disc_lvl = max(0.0, min(1.0, float(discovery_level)))
    fid = get_family_id(current_user)
    all_tracks = list(session.exec(select(Track).where(Track.family_id == fid)).all())
    tracks_by_id = {t.id: t for t in all_tracks if t.id is not None}

    profile = build_user_taste_profile(session, current_user, all_tracks)
    now = datetime.now(timezone.utc)
    local_now = now - timedelta(minutes=tz_offset_minutes)
    local_hour = local_now.hour
    is_weekend = local_now.weekday() >= 5

    personal_e, personal_v = _compute_personal_hour_vibe(
        session=session,
        user_id=current_user.id or 0,
        tracks_by_id=tracks_by_id,
        local_hour=local_hour,
        tz_offset_minutes=tz_offset_minutes,
    )
    daypart = compute_daypart_profile(
        local_hour=local_hour,
        is_weekend=is_weekend,
        personal_hour_energy=personal_e,
        personal_hour_valence=personal_v,
    )

    clusters = detect_taste_clusters(all_tracks, profile, max_clusters=4)
    active_cluster = pick_active_cluster(
        clusters=clusters,
        target_energy=daypart["target_energy"],
        preferred_cluster_id=cluster_id,
    )

    current_track = tracks_by_id.get(current_track_id) if current_track_id else None
    skipped_tracks = [tracks_by_id[tid] for tid in (skipped_track_ids or []) if tid in tracks_by_id]
    steer_info = analyze_session_skips(
        skipped_tracks=skipped_tracks,
        explicit_steer=steer,
        seed_track=current_track,
    )

    # Compute effective target energy & valence for this radio batch
    base_e = active_cluster.avg_energy if (active_cluster and cluster_id) else (
        0.55 * daypart["target_energy"] + 0.45 * active_cluster.avg_energy
        if active_cluster
        else daypart["target_energy"]
    )
    target_energy = max(0.12, min(0.92, base_e + steer_info["energy_delta"]))
    target_valence = max(0.15, min(0.92, daypart["target_valence"] + steer_info["valence_delta"]))

    excluded_session_ids = set(played_track_ids or []) | set(skipped_track_ids or [])
    if current_track_id:
        excluded_session_ids.add(current_track_id)

    eligible = [
        t for t in all_tracks
        if t.id is not None
        and t.id not in profile.disliked_ids
        and t.id not in excluded_session_ids
        and not bool(getattr(t, "exclude_from_shuffle", False))
        and normalize_meta(t.artist) not in profile.muted_artists_norm
    ]
    # Fallback if session already heard everything
    if len(eligible) < 4:
        eligible = [
            t for t in all_tracks
            if t.id is not None
            and t.id not in profile.disliked_ids
            and not bool(getattr(t, "exclude_from_shuffle", False))
            and normalize_meta(t.artist) not in profile.muted_artists_norm
        ]

    if not eligible:
        return {
            "tracks": [],
            "items": [],
            "daypart": daypart,
            "active_cluster": active_cluster.to_dict() if active_cluster else None,
            "clusters": [c.to_dict() for c in clusters],
            "discovery_level": round(disc_lvl, 2),
            "clock_ratio": {"anchor": 0, "comeback": 0, "discovery": 0},
            "steer_note": steer_info["note"],
        }

    def _days_since_played(tid: int) -> Optional[float]:
        lp = profile.last_played_at.get(tid)
        if lp is None:
            return None
        if lp.tzinfo is None:
            lp = lp.replace(tzinfo=timezone.utc)
        return max(0.0, (now - lp).total_seconds() / 86400.0)

    # Partition eligible tracks into Hot-Clock buckets: Anchor / Comeback / Discovery
    anchors: List[Track] = []
    comebacks: List[Track] = []
    discoveries: List[Track] = []

    for t in eligible:
        tid = t.id or 0
        is_loved = (tid in profile.user_fav_ids) or (tid in profile.user_liked_ids)
        plays = int(profile.user_play_counts.get(tid, 0))
        days = _days_since_played(tid)

        if (is_loved or plays >= 2) and (days is not None and days >= 21.0):
            comebacks.append(t)
        elif is_loved or plays >= 2:
            anchors.append(t)
        else:
            discoveries.append(t)

    # Hot-Clock ratios driven smoothly by discovery_level in [0.0, 1.0]
    # 0.0 -> 78% anchor / 17% comeback / 5% discovery
    # 0.3 -> 60% anchor / 23% comeback / 17% discovery
    # 1.0 -> 30% anchor / 25% comeback / 45% discovery
    disc_share = 0.05 + disc_lvl * 0.40
    comeback_share = 0.17 + min(0.08, disc_lvl * 0.12)
    anchor_share = max(0.25, 1.0 - disc_share - comeback_share)

    n_disc = min(len(discoveries), max(0, int(round(safe_limit * disc_share))))
    # Enforce sandwich feasibility: at most floor((limit - 1) / 2) discoveries when anchors/comebacks exist
    familiar_available = len(anchors) + len(comebacks)
    if familiar_available > 0:
        n_disc = min(n_disc, max(1 if disc_lvl >= 0.15 else 0, (safe_limit - 1) // 2))

    n_comeback = min(len(comebacks), max(0, int(round(safe_limit * comeback_share))))
    n_anchor = min(len(anchors), max(0, safe_limit - n_disc - n_comeback))

    rng = make_rotation_rng(
        user_id=current_user.id or 0,
        salt=f"personal_radio:{cluster_id or 'auto'}:{steer or 'none'}:{int(round(disc_lvl * 10))}",
        slot_hours=2,
        refresh_token=refresh_token,
    )

    def _slot_score(t: Track, role: str) -> float:
        affinity = taste_affinity_score(t, profile)
        cooldown = recency_cooldown_factor(t.id, profile, now)
        skip_pen = 0.45 if profile.recent_skip_counts.get(t.id, 0) > 0 else 1.0

        # Energy & valence fit to daypart + cluster + steering
        e_fit = 1.0 - abs(float(t.energy) - target_energy) if t.energy is not None else 0.65
        v_fit = 1.0 - abs(float(t.valence) - target_valence) if t.valence is not None else 0.65

        fam = get_genre_family(t.genre)
        cluster_bonus = 0.0
        if active_cluster is not None:
            if fam == active_cluster.family:
                cluster_bonus = 1.15 if cluster_id else 0.65
            elif _genre_relation(fam, active_cluster.family) > 0:
                cluster_bonus = 0.30
            elif _genre_relation(fam, active_cluster.family) < -0.5:
                cluster_bonus = -0.65

        steer_mult = 1.0
        if fam in steer_info["damped_families"]:
            steer_mult *= 0.28
        if normalize_meta(t.artist) in steer_info["damped_artists"]:
            steer_mult *= 0.25
        if steer_info["boosted_family"] and fam == steer_info["boosted_family"]:
            steer_mult *= 1.65

        role_base = 1.2 + 2.2 * affinity if role != "discovery" else 1.0 + 1.5 * affinity
        if role == "comeback":
            days = _days_since_played(t.id or 0) or 30.0
            role_base += min(1.5, days / 60.0)

        return max(0.02, (role_base + 1.3 * e_fit + 0.5 * v_fit + cluster_bonus) * cooldown * skip_pen * steer_mult)

    def _sample_bucket(bucket: List[Track], k: int, role: str, used_ids: Set[int]) -> List[Track]:
        if k <= 0 or not bucket:
            return []
        pool = [t for t in bucket if t.id not in used_ids]
        scored: List[Tuple[float, Track]] = []
        for t in pool:
            w = _slot_score(t, role)
            u = max(1e-9, rng.random())
            scored.append((u ** (1.0 / w), t))
        scored.sort(key=lambda x: x[0], reverse=True)
        out: List[Track] = []
        artist_cnt: Counter = Counter()
        for _, t in scored:
            if len(out) >= k:
                break
            ak = "" if is_generic_artist(t.artist) else normalize_meta(t.artist)
            if ak and artist_cnt[ak] >= 2:
                continue
            out.append(t)
            if t.id is not None:
                used_ids.add(t.id)
            if ak:
                artist_cnt[ak] += 1
        return out

    used_ids: Set[int] = set()
    picked_anchors = _sample_bucket(anchors, n_anchor, "anchor", used_ids)
    picked_comebacks = _sample_bucket(comebacks, n_comeback, "comeback", used_ids)
    picked_discoveries = _sample_bucket(discoveries, n_disc, "discovery", used_ids)

    role_by_id: Dict[int, str] = {}
    for t in picked_anchors:
        if t.id is not None:
            role_by_id[t.id] = "anchor"
    for t in picked_comebacks:
        if t.id is not None:
            role_by_id[t.id] = "comeback"
    for t in picked_discoveries:
        if t.id is not None:
            role_by_id[t.id] = "discovery"

    combined = picked_anchors + picked_comebacks + picked_discoveries

    # Top up from remaining eligible tracks if any bucket was smaller than its quota
    if len(combined) < safe_limit:
        leftover = [t for t in eligible if t.id not in used_ids]
        extra = _sample_bucket(leftover, safe_limit - len(combined), "anchor", used_ids)
        for t in extra:
            if t.id is not None:
                role_by_id[t.id] = "discovery" if (t.id not in profile.user_liked_ids and profile.user_play_counts.get(t.id, 0) <= 1) else "anchor"
        combined.extend(extra)

    discovery_id_set = {tid for tid, r in role_by_id.items() if r == "discovery"}
    sequenced = sequence_tracks_for_radio(
        tracks=combined,
        seed_track=None,
        pacing=daypart["pacing"],
        base_energy=target_energy,
        artist_gap=4,
        album_gap=3,
        discovery_ids=discovery_id_set,
        enforce_sandwich=True,
        rng=rng,
    )

    items: List[Dict[str, Any]] = []
    actual_counts = Counter()
    for idx, t in enumerate(sequenced):
        tid = t.id or 0
        role = role_by_id.get(tid, "anchor")
        # Mark stylistic bridge tracks when genre family changes cleanly between neighbors
        if (
            0 < idx < len(sequenced) - 1
            and role == "anchor"
            and get_genre_family(sequenced[idx - 1].genre) != get_genre_family(sequenced[idx + 1].genre)
            and get_genre_family(t.genre) in (
                get_genre_family(sequenced[idx - 1].genre),
                get_genre_family(sequenced[idx + 1].genre),
            )
        ):
            pass  # keep role clean; we only tag bridge when distinct

        actual_counts[role] += 1
        days = _days_since_played(tid)
        if role == "comeback":
            months = int((days or 30) // 30)
            badge = f"⏳ Comeback · {months} Mon." if months >= 2 else f"⏳ Comeback · {int(days or 21)} Tage"
            dj_note = (
                f"Den hast du seit {months} Monaten nicht mehr gehört"
                if months >= 2
                else f"Ein Wiedersehen nach {int(days or 21)} Tagen"
            )
        elif role == "discovery":
            plays = int(profile.user_play_counts.get(tid, 0))
            badge = "✨ Neu entdeckt" if plays == 0 else "🧭 Entdeckung"
            dj_note = "Eine frische Entdeckung, die perfekt in deinen Flow passt"
        else:
            badge = "❤️ Favorit" if tid in profile.user_fav_ids else "🎯 Dein Sound"
            dj_note = f"Passend zu deinem {daypart['label']}"

        items.append(
            {
                "track": t,
                "role": role,
                "badge": badge,
                "days_since_played": round(days, 1) if days is not None else None,
                "dj_note": dj_note,
            }
        )

    return {
        "tracks": sequenced,
        "items": items,
        "daypart": daypart,
        "active_cluster": active_cluster.to_dict() if active_cluster else None,
        "clusters": [c.to_dict() for c in clusters],
        "discovery_level": round(disc_lvl, 2),
        "target_energy": round(target_energy, 3),
        "clock_ratio": {
            "anchor": actual_counts["anchor"],
            "comeback": actual_counts["comeback"],
            "discovery": actual_counts["discovery"],
        },
        "steer_note": steer_info["note"],
    }
