"""
MiaMusica 24/7 Live Radio Engine
--------------------------------
- Virtual 24/7 Clock per CustomRadioStation (0% CPU when nobody is listening).
- Seed-DNA Smart-DJ Engine: computes target BPM, energy, valence, genres & decades
  from 5-10 user-selected seed tracks and builds an endless, non-repetitive program.
- On-Demand Shared FFmpeg MP3 Broadcaster: starts a single 192 kbps MP3 stream when
  the first listener tunes in, fans out to all concurrent listeners (Webapp, Mobile,
  Sonos, VLC, Internet Radio), and cleanly shuts down 20s after the last listener leaves.
"""

import asyncio
import json
import os
import random
import shutil
import time
from collections import deque
from dataclasses import dataclass
from typing import Dict, List, Optional, Set

from sqlmodel import Session, select

from app.database import engine
from app.models import CustomRadioStation, Track
from app.services.radio_flow_service import (
    compute_daypart_profile,
    wave_target_energy,
)


@dataclass
class ScheduledSlot:
    track_id: int
    title: str
    artist: str
    album: str
    cover_path: Optional[str]
    file_path: str
    duration: float
    start_ts: float
    end_ts: float


def _parse_seed_ids(raw_json: str) -> List[int]:
    try:
        parsed = json.loads(raw_json or "[]")
        if isinstance(parsed, list):
            return [int(x) for x in parsed if str(x).isdigit()]
    except Exception:
        pass
    return []


def _parse_str_list(raw_json: str) -> List[str]:
    try:
        parsed = json.loads(raw_json or "[]")
        if isinstance(parsed, list):
            return [str(x).strip() for x in parsed if str(x).strip()]
    except Exception:
        pass
    return []


def _parse_theme_keywords(raw_keywords: Optional[str]) -> List[str]:
    if not raw_keywords:
        return []
    tokens: List[str] = []
    for part in str(raw_keywords).replace(";", ",").replace("\n", ",").split(","):
        cleaned = part.strip().lower()
        if cleaned and cleaned not in tokens:
            tokens.append(cleaned)
    return tokens[:30]


THEME_PRESETS: List[tuple[str, List[str], List[str]]] = [
    (
        "christmas",
        ["christmas", "xmas", "weihnacht", "noel", "noël", "advent", "nadal", "nadàl", "natale", "christkind", "santa"],
        [
            "christmas", "xmas", "weihnacht", "noel", "noël", "advent", "santa", "jingle",
            "silent night", "stille nacht", "heilige nacht", "christkind", "sleigh",
            "mistletoe", "reindeer", "rudolph", "feliz navidad", "nadal", "nadàl", "natale",
            "carol", "winter wonderland", "white christmas", "last christmas", "o tannenbaum",
            "kling glöckchen", "oh du fröhliche", "oh du froehliche", "frosty", "snowman",
            "holly", "bethlehem", "krippe", "holiday",
        ],
    ),
    (
        "romontsch",
        ["romontsch", "rumantsch", "rätoroman", "raetoroman", "sursilvan", "surselva", "engadin"],
        [
            "romontsch", "rumantsch", "rätoroman", "raetoroman", "sursilvan", "surselva",
            "engadin", "grischun", "graubünden", "bündner", "vallada", "sper il lag",
            "ils frars", "bibi vaplan", "pascal gamboni", "giganto", "gion stumper",
            "mattiu", "corin curschellas", "furbaz",
        ],
    ),
    (
        "kids",
        ["kinder", "kids", "märchen", "hörspiel", "schlaflied"],
        ["kinder", "kids", "märchen", "hörspiel", "schlaflied", "lullaby", "disney", "rolf zuckowski"],
    ),
    (
        "classic",
        ["klassik", "classic", "symphon", "orchester", "barock"],
        [
            "klassik", "classic", "classical", "symphon", "orchester", "orchestra",
            "mozart", "beethoven", "bach", "chopin", "vivaldi", "tchaikovsky", "debussy",
            "barock", "sonata", "concerto",
        ],
    ),
    (
        "schlager",
        ["schlager", "volksmusik", "après-ski", "apres-ski"],
        ["schlager", "volksmusik", "discofox", "helene fischer", "andrea berg", "roland kaiser", "dj ötzi"],
    ),
]


def _track_matches_keywords(track: Track, keywords: List[str]) -> bool:
    if not keywords:
        return False
    haystack = " ".join(
        [
            track.title or "",
            track.album or "",
            track.genre or "",
            track.artist or "",
            getattr(track, "tags", None) or "",
        ]
    ).lower()
    return any(kw in haystack for kw in keywords)


def _resolve_effective_theme(
    station: CustomRadioStation,
    all_tracks: List[Track],
    seed_ids: Set[int],
    explicit_keywords: List[str],
    explicit_strict: bool,
) -> tuple[List[str], bool]:
    """Infer thematic keywords & strictness from station name/description and seed tracks.

    Prevents themed stations like 'PR: Christmas' or 'PR: Romontsch' from leaking
    unrelated library tracks once seeds enter the anti-repeat cooldown.
    """
    keywords = list(explicit_keywords)
    strict = bool(explicit_strict)

    station_text = f"{getattr(station, 'name', '') or ''} {getattr(station, 'description', '') or ''}".lower()
    matched_preset = False
    for _, triggers, preset_kws in THEME_PRESETS:
        if any(tr in station_text for tr in triggers):
            matched_preset = True
            strict = True
            for kw in preset_kws:
                if kw not in keywords:
                    keywords.append(kw)

    # Also infer strong theme from seed tracks (>= 50% of seeds matching a preset)
    if not matched_preset and seed_ids:
        seeds = [t for t in all_tracks if t.id in seed_ids]
        if len(seeds) >= 3:
            for _, _, preset_kws in THEME_PRESETS:
                hits = sum(1 for s in seeds if _track_matches_keywords(s, preset_kws))
                if hits / len(seeds) >= 0.5:
                    strict = True
                    for kw in preset_kws:
                        if kw not in keywords:
                            keywords.append(kw)
                    break

    return keywords, strict


def _camelot_compatible(k1: Optional[str], k2: Optional[str]) -> bool:
    if not k1 or not k2:
        return False
    k1 = k1.strip().upper()
    k2 = k2.strip().upper()
    if k1 == k2:
        return True
    try:
        n1, m1 = int(k1[:-1]), k1[-1]
        n2, m2 = int(k2[:-1]), k2[-1]
        if m1 == m2 and (abs(n1 - n2) == 1 or {n1, n2} == {1, 12}):
            return True
        if n1 == n2 and m1 != m2:
            return True
    except Exception:
        pass
    return False


def _bpm_similarity(b1: Optional[float], b2: Optional[float]) -> float:
    if not b1 or not b2 or b1 <= 0 or b2 <= 0:
        return 0.5
    diffs = [abs(b1 - b2), abs(b1 - b2 * 2), abs(b1 * 2 - b2)]
    min_diff = min(diffs)
    return max(0.0, 1.0 - (min_diff / 40.0))


class StationSchedule:
    """Maintains a lightweight virtual 24/7 program schedule for one station."""

    def __init__(self, station_id: int):
        self.station_id = station_id
        self.slots: deque[ScheduledSlot] = deque()
        self.recent_track_ids: deque[int] = deque(maxlen=40)
        self.recent_artists: deque[str] = deque(maxlen=8)
        self.last_bpm: Optional[float] = None
        self.last_camelot: Optional[str] = None
        self.last_energy: Optional[float] = None
        self.last_lufs: Optional[float] = None
        self.slot_counter: int = 0

    def _load_playable_tracks(
        self,
        session: Session,
        seed_ids: Set[int],
        family_id: Optional[int] = None,
        blocked_track_ids: Optional[Set[int]] = None,
        blocked_artists: Optional[Set[str]] = None,
        theme_keywords: Optional[List[str]] = None,
        theme_strict: bool = False,
        station: Optional[CustomRadioStation] = None,
    ) -> tuple[List[Track], List[Track], List[str]]:
        stmt = select(Track)
        if family_id is not None:
            stmt = stmt.where(Track.family_id == family_id)
        all_tracks = list(session.exec(stmt).all())

        blocked_ids = blocked_track_ids or set()
        blocked_art = blocked_artists or set()
        keywords = list(theme_keywords or [])
        strict = bool(theme_strict)

        if station is not None:
            keywords, strict = _resolve_effective_theme(
                station=station,
                all_tracks=all_tracks,
                seed_ids=seed_ids,
                explicit_keywords=keywords,
                explicit_strict=strict,
            )

        base_playable: List[Track] = []
        for t in all_tracks:
            if not t.file_path or not os.path.exists(t.file_path):
                continue
            if t.id in blocked_ids:
                continue
            t_artist = (t.artist or "").strip().lower()
            if t_artist and t_artist in blocked_art and (t.id not in seed_ids):
                continue
            if t.exclude_from_shuffle and (t.id not in seed_ids):
                continue
            base_playable.append(t)

        if strict and keywords:
            strict_playable = [
                t for t in base_playable
                if (t.id in seed_ids) or _track_matches_keywords(t, keywords)
            ]
            if len(strict_playable) >= 3 or (theme_strict and strict_playable):
                return strict_playable, all_tracks, keywords

        return base_playable, all_tracks, keywords

    def _compute_negative_dna(self, all_tracks: List[Track], blocked_track_ids: Set[int]) -> dict:
        if not blocked_track_ids:
            return {
                "avg_energy": None,
                "avg_valence": None,
                "genres": set(),
                "artists": set(),
            }
        blocked = [t for t in all_tracks if t.id in blocked_track_ids]
        if not blocked:
            return {
                "avg_energy": None,
                "avg_valence": None,
                "genres": set(),
                "artists": set(),
            }
        energies = [t.energy for t in blocked if t.energy is not None]
        valences = [t.valence for t in blocked if t.valence is not None]
        genres = {
            (t.genre or "").strip().lower()
            for t in blocked
            if (t.genre or "").strip() and (t.genre or "").strip().lower() != "unbekannt"
        }
        artists = {(t.artist or "").strip().lower() for t in blocked if (t.artist or "").strip()}
        return {
            "avg_energy": sum(energies) / len(energies) if energies else None,
            "avg_valence": sum(valences) / len(valences) if valences else None,
            "genres": genres,
            "artists": artists,
        }

    def _compute_seed_dna(self, tracks: List[Track], seed_ids: Set[int]) -> dict:
        seeds = [t for t in tracks if t.id in seed_ids]
        if not seeds:
            seeds = tracks[:10]

        bpms = [t.bpm for t in seeds if t.bpm and t.bpm > 0]
        energies = [t.energy for t in seeds if t.energy is not None]
        valences = [t.valence for t in seeds if t.valence is not None]
        genres = {
            (t.genre or "").strip().lower()
            for t in seeds
            if (t.genre or "").strip() and (t.genre or "").strip().lower() != "unbekannt"
        }
        artists = {(t.artist or "").strip().lower() for t in seeds if (t.artist or "").strip()}
        decades = {(t.release_year // 10) * 10 for t in seeds if t.release_year and t.release_year > 1900}

        return {
            "avg_bpm": sum(bpms) / len(bpms) if bpms else None,
            "avg_energy": sum(energies) / len(energies) if energies else None,
            "avg_valence": sum(valences) / len(valences) if valences else None,
            "genres": genres,
            "artists": artists,
            "decades": decades,
        }

    def _pick_next_track(
        self,
        playable: List[Track],
        seed_ids: Set[int],
        dna: dict,
        variety: float,
        neg_dna: Optional[dict] = None,
        theme_keywords: Optional[List[str]] = None,
    ) -> Optional[Track]:
        if not playable:
            return None

        recent_limit = min(len(self.recent_track_ids), max(1, len(playable) // 2))
        blocked_ids = set(list(self.recent_track_ids)[-recent_limit:]) if len(playable) > 2 else set()
        recent_artist_set = set(list(self.recent_artists)[-3:])
        neg = neg_dna or {}
        neg_genres = neg.get("genres") or set()
        neg_artists = neg.get("artists") or set()
        keywords = theme_keywords or []

        # Dayparting + Wave-Pacing target energy (70% station seed DNA + 30% local time-of-day)
        lt = time.localtime()
        daypart = compute_daypart_profile(local_hour=lt.tm_hour, is_weekend=(lt.tm_wday >= 5))
        base_energy = (
            0.70 * dna["avg_energy"] + 0.30 * daypart["target_energy"]
            if dna["avg_energy"] is not None
            else daypart["target_energy"]
        )
        wave_energy = wave_target_energy(
            position=self.slot_counter,
            total=24,
            base_energy=base_energy,
            amplitude=0.11,
            pacing=daypart["pacing"],
        )
        target_valence = (
            0.75 * dna["avg_valence"] + 0.25 * daypart["target_valence"]
            if dna["avg_valence"] is not None
            else daypart["target_valence"]
        )

        scored: List[tuple[float, Track]] = []
        for t in playable:
            score = 1.0

            # Seed affinity
            if t.id in seed_ids:
                score += 1.6 * (1.0 - variety * 0.6)

            # Theme keyword boost / soft focus
            if keywords:
                if _track_matches_keywords(t, keywords):
                    score += 3.5
                elif t.id not in seed_ids:
                    score -= 1.2

            # Genre match
            t_genre = (t.genre or "").strip().lower()
            if t_genre and t_genre in dna["genres"]:
                score += 2.2
            elif t_genre and t_genre in neg_genres:
                # Negative DNA training: avoid genres of blocked tracks not in seed DNA
                score -= 1.8

            # Decade match
            if t.release_year and ((t.release_year // 10) * 10) in dna["decades"]:
                score += 0.9

            # Artist match (gentle boost, still respects cooldown)
            t_artist = (t.artist or "").strip().lower()
            if t_artist and t_artist in dna["artists"]:
                score += 0.7
            elif t_artist and t_artist in neg_artists:
                # Negative DNA training: downrank artists whose tracks were blocked
                score -= 2.2

            # Energy & Valence DNA + Daypart Wave match
            if t.energy is not None:
                score += max(0.0, 1.5 - abs(wave_energy - t.energy) * 2.4)
                # Smooth energy step protection from previous track
                if self.last_energy is not None:
                    e_jump = abs(self.last_energy - t.energy)
                    if e_jump > 0.32:
                        score -= min(1.2, (e_jump - 0.32) * 3.0)
            if t.valence is not None:
                score += max(0.0, 1.3 - abs(target_valence - t.valence) * 2.2)

            # Loudness jump protection
            if self.last_lufs is not None and t.loudness_lufs is not None:
                lufs_jump = abs(self.last_lufs - t.loudness_lufs)
                if lufs_jump > 6.5:
                    score -= min(0.8, (lufs_jump - 6.5) * 0.12)

            # Negative DNA acoustic repulsion (only if closer to blocked profile than seed profile)
            if neg.get("avg_energy") is not None and t.energy is not None:
                dist_neg_e = abs(neg["avg_energy"] - t.energy)
                dist_pos_e = abs(dna["avg_energy"] - t.energy) if dna["avg_energy"] is not None else 1.0
                if dist_neg_e < 0.15 and dist_neg_e + 0.08 < dist_pos_e:
                    score -= 1.0
            if neg.get("avg_valence") is not None and t.valence is not None:
                dist_neg_v = abs(neg["avg_valence"] - t.valence)
                dist_pos_v = abs(dna["avg_valence"] - t.valence) if dna["avg_valence"] is not None else 1.0
                if dist_neg_v < 0.15 and dist_neg_v + 0.08 < dist_pos_v:
                    score -= 1.0

            # Harmonic & BPM transition flow from previous track
            if self.last_bpm and t.bpm:
                score += _bpm_similarity(self.last_bpm, t.bpm) * 1.4
            elif dna["avg_bpm"] and t.bpm:
                score += _bpm_similarity(dna["avg_bpm"], t.bpm) * 1.0

            if _camelot_compatible(self.last_camelot, t.camelot_key):
                score += 1.0

            # Anti-repeat cooldowns
            if t.id in blocked_ids:
                score -= 8.0
            if t_artist and t_artist in recent_artist_set and len(playable) > 5:
                score -= 2.5

            # Organic jitter controlled by variety slider
            score += random.uniform(0.0, 0.8 + variety * 3.0)
            scored.append((score, t))

        scored.sort(key=lambda pair: pair[0], reverse=True)
        pool_size = max(1, min(len(scored), int(3 + variety * 10)))
        chosen = random.choice(scored[:pool_size])[1]

        if chosen.id is not None:
            self.recent_track_ids.append(chosen.id)
        if chosen.artist:
            self.recent_artists.append(chosen.artist.strip().lower())
        if chosen.bpm:
            self.last_bpm = chosen.bpm
        if chosen.camelot_key:
            self.last_camelot = chosen.camelot_key
        if chosen.energy is not None:
            self.last_energy = chosen.energy
        if chosen.loudness_lufs is not None:
            self.last_lufs = chosen.loudness_lufs
        self.slot_counter += 1
        return chosen

    def invalidate_upcoming(
        self,
        drop_track_ids: Optional[Set[int]] = None,
        drop_artists: Optional[Set[str]] = None,
    ) -> None:
        """Keep currently playing slot intact unless explicitly blocked, drop future slots so new DNA takes effect immediately."""
        now = time.time()
        while self.slots and self.slots[0].end_ts <= now:
            self.slots.popleft()
        while len(self.slots) > 1:
            self.slots.pop()
        if self.slots:
            cur = self.slots[0]
            if (drop_track_ids and cur.track_id in drop_track_ids) or (
                drop_artists and (cur.artist or "").strip().lower() in drop_artists
            ):
                self.slots.popleft()

    def ensure_scheduled(self, station: CustomRadioStation, min_ahead_sec: float = 1800.0) -> None:
        now = time.time()

        # Drop expired slots
        while self.slots and self.slots[0].end_ts <= now:
            self.slots.popleft()

        cursor = self.slots[-1].end_ts if self.slots else now
        if cursor >= now + min_ahead_sec and len(self.slots) >= 9:
            return

        seed_ids = set(_parse_seed_ids(station.seed_track_ids_json))
        blocked_track_ids = set(_parse_seed_ids(getattr(station, "blocked_track_ids_json", "[]") or "[]"))
        blocked_artists = {a.lower() for a in _parse_str_list(getattr(station, "blocked_artists_json", "[]") or "[]")}
        theme_keywords = _parse_theme_keywords(getattr(station, "theme_keywords", "") or "")
        theme_strict = bool(getattr(station, "theme_strict", False))
        variety = max(0.0, min(1.0, float(station.variety or 0.35)))
        family_id = getattr(station, "family_id", None)

        with Session(engine) as session:
            playable, all_tracks, effective_keywords = self._load_playable_tracks(
                session,
                seed_ids,
                family_id=family_id,
                blocked_track_ids=blocked_track_ids,
                blocked_artists=blocked_artists,
                theme_keywords=theme_keywords,
                theme_strict=theme_strict,
                station=station,
            )
            if not playable:
                return
            dna = self._compute_seed_dna(playable, seed_ids)
            neg_dna = self._compute_negative_dna(all_tracks, blocked_track_ids)

            safety = 0
            while (cursor < now + min_ahead_sec or len(self.slots) < 9) and safety < 35:
                safety += 1
                track = self._pick_next_track(
                    playable,
                    seed_ids,
                    dna,
                    variety,
                    neg_dna=neg_dna,
                    theme_keywords=effective_keywords,
                )
                if not track or track.id is None:
                    break
                dur = float(track.duration or 0.0)
                if dur < 10.0:
                    dur = 180.0
                slot = ScheduledSlot(
                    track_id=track.id,
                    title=track.title or "Unbekannter Titel",
                    artist=track.artist or "Unbekannter Künstler",
                    album=track.album or "",
                    cover_path=track.cover_path,
                    file_path=track.file_path,
                    duration=dur,
                    start_ts=cursor,
                    end_ts=cursor + dur,
                )
                self.slots.append(slot)
                cursor = slot.end_ts

    def get_now_playing(self, station: CustomRadioStation) -> dict:
        self.ensure_scheduled(station)
        now = time.time()
        if not self.slots:
            return {"current": None, "upcoming": []}

        cur = self.slots[0]
        elapsed = max(0.0, min(cur.duration, now - cur.start_ts))
        upcoming = [
            {
                "track_id": s.track_id,
                "title": s.title,
                "artist": s.artist,
                "cover_path": s.cover_path,
                "duration": round(s.duration, 1),
            }
            for s in list(self.slots)[1:9]
        ]
        return {
            "current": {
                "track_id": cur.track_id,
                "title": cur.title,
                "artist": cur.artist,
                "album": cur.album,
                "cover_path": cur.cover_path,
                "elapsed_sec": round(elapsed, 1),
                "duration": round(cur.duration, 1),
                "remaining_sec": round(max(0.0, cur.duration - elapsed), 1),
            },
            "upcoming": upcoming,
        }


class LiveStationBroadcaster:
    """
    On-demand shared FFmpeg MP3 broadcaster for one 24/7 station.
    Spawns FFmpeg only while at least one listener is connected; stops 20s after last disconnect.
    """

    def __init__(self, station_id: int, schedule: StationSchedule):
        self.station_id = station_id
        self.schedule = schedule
        self.subscribers: Set[asyncio.Queue] = set()
        self._task: Optional[asyncio.Task] = None
        self._proc: Optional[asyncio.subprocess.Process] = None
        self._stopped = False

    @property
    def listener_count(self) -> int:
        return len(self.subscribers)

    def subscribe(self) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(maxsize=48)
        self.subscribers.add(q)
        if self._task is None or self._task.done():
            self._stopped = False
            self._task = asyncio.create_task(self._broadcast_loop())
        return q

    def unsubscribe(self, q: asyncio.Queue) -> None:
        self.subscribers.discard(q)

    def stop(self) -> None:
        self._stopped = True
        if self._proc and self._proc.returncode is None:
            try:
                self._proc.terminate()
            except Exception:
                pass
        if self._task and not self._task.done():
            self._task.cancel()
        for q in list(self.subscribers):
            try:
                q.put_nowait(None)
            except Exception:
                pass
        self.subscribers.clear()

    def _fanout(self, chunk: bytes) -> None:
        for q in list(self.subscribers):
            if q.full():
                try:
                    q.get_nowait()
                except Exception:
                    pass
            try:
                q.put_nowait(chunk)
            except Exception:
                pass

    async def _broadcast_loop(self) -> None:
        ffmpeg_bin = shutil.which("ffmpeg") or "ffmpeg"
        idle_since: Optional[float] = None

        try:
            while not self._stopped:
                if not self.subscribers:
                    if idle_since is None:
                        idle_since = time.time()
                    if time.time() - idle_since >= 20.0:
                        break
                    await asyncio.sleep(1.0)
                    continue
                idle_since = None

                # Reload station config from DB in case it was deleted or updated
                with Session(engine) as session:
                    station = session.get(CustomRadioStation, self.station_id)
                if not station:
                    break

                self.schedule.ensure_scheduled(station)
                if not self.schedule.slots:
                    await asyncio.sleep(2.0)
                    continue

                slot = self.schedule.slots[0]
                if not os.path.exists(slot.file_path):
                    self.schedule.slots.popleft()
                    continue

                now = time.time()
                offset_sec = max(0.0, now - slot.start_ts)
                if offset_sec >= slot.duration - 1.5:
                    self.schedule.slots.popleft()
                    continue

                cmd = [
                    ffmpeg_bin,
                    "-hide_banner",
                    "-loglevel", "error",
                    "-re",
                    "-ss", f"{offset_sec:.2f}",
                    "-i", slot.file_path,
                    "-vn",
                    "-ac", "2",
                    "-ar", "44100",
                    "-af", "afade=t=in:st=0:d=1.0",
                    "-c:a", "libmp3lame",
                    "-b:a", "192k",
                    "-f", "mp3",
                    "pipe:1",
                ]

                self._proc = await asyncio.create_subprocess_exec(
                    *cmd,
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.DEVNULL,
                )

                try:
                    while not self._stopped:
                        if not self.subscribers:
                            if idle_since is None:
                                idle_since = time.time()
                            elif time.time() - idle_since >= 20.0:
                                break
                        else:
                            idle_since = None

                        assert self._proc.stdout is not None
                        try:
                            chunk = await asyncio.wait_for(self._proc.stdout.read(4096), timeout=5.0)
                        except asyncio.TimeoutError:
                            if self._proc.returncode is not None:
                                break
                            continue

                        if not chunk:
                            break
                        if self.subscribers:
                            self._fanout(chunk)
                finally:
                    if self._proc and self._proc.returncode is None:
                        try:
                            self._proc.terminate()
                            await asyncio.wait_for(self._proc.wait(), timeout=2.0)
                        except Exception:
                            try:
                                self._proc.kill()
                            except Exception:
                                pass
                    self._proc = None

                # Advance virtual clock if track finished slightly ahead of end_ts
                if self.schedule.slots and self.schedule.slots[0].track_id == slot.track_id:
                    finished = self.schedule.slots.popleft()
                    delta = time.time() - finished.end_ts
                    # Re-align subsequent slots smoothly to wall-clock so there is zero gap
                    if abs(delta) > 1.5:
                        cursor = time.time()
                        for s in self.schedule.slots:
                            s.start_ts = cursor
                            s.end_ts = cursor + s.duration
                            cursor = s.end_ts
        except asyncio.CancelledError:
            pass
        finally:
            if self._proc and self._proc.returncode is None:
                try:
                    self._proc.terminate()
                except Exception:
                    pass
            self._proc = None


class LiveRadioManager:
    """Singleton registry holding virtual schedules & active broadcasters."""

    def __init__(self):
        self._schedules: Dict[int, StationSchedule] = {}
        self._broadcasters: Dict[int, LiveStationBroadcaster] = {}

    def get_schedule(self, station_id: int) -> StationSchedule:
        if station_id not in self._schedules:
            self._schedules[station_id] = StationSchedule(station_id)
        return self._schedules[station_id]

    def get_broadcaster(self, station_id: int) -> LiveStationBroadcaster:
        if station_id not in self._broadcasters:
            self._broadcasters[station_id] = LiveStationBroadcaster(
                station_id, self.get_schedule(station_id)
            )
        return self._broadcasters[station_id]

    def get_listener_count(self, station_id: int) -> int:
        b = self._broadcasters.get(station_id)
        return b.listener_count if b else 0

    def refresh_station(
        self,
        station_id: int,
        drop_track_ids: Optional[Set[int]] = None,
        drop_artists: Optional[Set[str]] = None,
    ) -> None:
        sched = self._schedules.get(station_id)
        if sched:
            sched.invalidate_upcoming(
                drop_track_ids=drop_track_ids,
                drop_artists=drop_artists,
            )

    def remove_station(self, station_id: int) -> None:
        b = self._broadcasters.pop(station_id, None)
        if b:
            b.stop()
        self._schedules.pop(station_id, None)


live_radio_manager = LiveRadioManager()
