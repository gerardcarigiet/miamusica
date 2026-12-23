"""
Personalized Radio Recommendation Service
-----------------------------------------
Translates each user's unified taste profile (favorites, likes, play history,
moods, decades, radio bookmarks) into weighted radio-browser.info tags, scores
both saved family stations (including RadioHistory artist matches) and curated
external HTTPS stations, and returns a diverse, high-audio-quality selection.
"""

from __future__ import annotations

import math
import re
import time
from collections import Counter
from typing import Any, Callable, Dict, List, Optional, Sequence, Set, Tuple

import requests
from sqlmodel import Session, or_, select

from app.models import (
    RadioBookmark,
    RadioHistory,
    RadioStation,
    RecommendationFeedback,
    Track,
    User,
)
from app.services.taste_service import (
    UserTasteProfile,
    build_user_taste_profile,
    is_generic_artist,
    is_generic_genre,
    make_rotation_rng,
    normalize_meta,
)
from app.services.tenant_service import get_family_id

RADIO_BROWSER_MIRRORS = [
    "https://de1.api.radio-browser.info/json/stations/search",
    "https://at1.api.radio-browser.info/json/stations/search",
    "https://nl1.api.radio-browser.info/json/stations/search",
]

CACHE_TTL_SECONDS = 1200  # 20 minutes
CACHE_MAX_ENTRIES = 200
_STATION_CACHE: Dict[Tuple[str, str], Tuple[float, List[Dict[str, Any]]]] = {}

# Canonical display labels for radio tags
TAG_LABELS: Dict[str, str] = {
    "pop": "Pop",
    "rock": "Rock",
    "classic rock": "Classic Rock",
    "indie": "Indie",
    "alternative": "Alternative",
    "metal": "Metal",
    "punk": "Punk",
    "jazz": "Jazz",
    "blues": "Blues",
    "soul": "Soul",
    "funk": "Funk",
    "rnb": "R&B",
    "hiphop": "Hip-Hop",
    "electronic": "Electro",
    "house": "House",
    "techno": "Techno",
    "ambient": "Ambient",
    "chillout": "Chill",
    "lounge": "Lounge",
    "lofi": "Lo-Fi",
    "classical": "Klassik",
    "soundtrack": "Soundtrack",
    "folk": "Folk",
    "country": "Country",
    "reggae": "Reggae",
    "latin": "Latin",
    "schlager": "Schlager",
    "swiss": "Swiss",
    "acoustic": "Acoustic",
    "dance": "Dance",
    "disco": "Disco",
    "synthwave": "Synthwave",
    "kids": "Kinder",
    "world": "World",
    "oldies": "Oldies",
    "60s": "60s",
    "70s": "70s",
    "80s": "80s",
    "90s": "90s",
    "00s": "00s",
    "10s": "10s",
}

# Substring/normalized genre rules -> list of canonical radio-browser tags
GENRE_TAG_RULES: List[Tuple[Tuple[str, ...], List[str]]] = [
    (("classic rock", "arena rock", "southern rock", "hard rock"), ["classic rock", "rock"]),
    (("indie", "britpop", "shoegaze"), ["indie", "alternative"]),
    (("alternative", "grunge", "post punk"), ["alternative", "rock"]),
    (("metal", "heavy metal", "thrash", "death metal", "metalcore"), ["metal", "rock"]),
    (("punk", "skate punk", "pop punk"), ["punk", "rock"]),
    (("rock", "krautrock", "prog"), ["rock"]),
    (("smooth jazz", "acid jazz", "nu jazz", "swing", "bossa", "jazz"), ["jazz", "lounge"]),
    (("blues",), ["blues", "jazz"]),
    (("neo soul", "motown", "soul"), ["soul", "funk"]),
    (("funk", "groove"), ["funk", "soul"]),
    (("r b", "rnb", "rhythm and blues"), ["rnb", "soul"]),
    (("hip hop", "hiphop", "rap", "trap", "boom bap"), ["hiphop"]),
    (("lo fi", "lofi", "beats"), ["lofi", "chillout"]),
    (("chill", "downtempo", "trip hop", "lounge", "easy listening"), ["chillout", "lounge"]),
    (("ambient", "new age", "meditation", "sleep"), ["ambient", "chillout"]),
    (("deep house", "tech house", "house"), ["house", "electronic"]),
    (("techno", "minimal", "trance", "drum and bass", "dnb", "dubstep"), ["techno", "electronic"]),
    (("electro", "electronic", "edm", "synthpop", "idm"), ["electronic", "dance"]),
    (("synthwave", "retrowave", "vaporwave", "new wave"), ["synthwave", "80s"]),
    (("disco", "nu disco", "italo"), ["disco", "dance"]),
    (("dance", "club", "eurodance"), ["dance", "pop"]),
    (("klassik", "classical", "classic", "symphon", "barock", "opera", "orchestra", "piano"), ["classical"]),
    (("soundtrack", "filmmusik", "film", "score", "ost", "anime"), ["soundtrack"]),
    (("singer songwriter", "songwriter", "acoustic", "unplugged"), ["acoustic", "folk"]),
    (("folk", "celtic", "americana"), ["folk", "acoustic"]),
    (("country", "bluegrass"), ["country"]),
    (("reggae", "dub", "ska", "dancehall"), ["reggae"]),
    (("latin", "salsa", "bachata", "reggaeton", "samba", "flamenco"), ["latin"]),
    (("schlager", "volksmusik", "discofox", "apres ski"), ["schlager"]),
    (("mundart", "schweiz", "swiss", "romontsch", "rumantsch", "buendner", "bündner"), ["swiss", "pop"]),
    (("kinder", "kids", "children", "lullaby", "maerchen", "märchen"), ["kids"]),
    (("oldies", "golden oldies", "retro"), ["oldies"]),
    (("world", "afrobeat", "chanson", "french", "italian"), ["world"]),
    (("pop", "charts", "top 40", "mainstream", "adult contemporary"), ["pop"]),
]

MOOD_TAG_RULES: List[Tuple[Tuple[str, ...], List[str]]] = [
    (("chill", "calm", "relax", "soft", "peaceful", "mellow", "ruhig", "entspannt"), ["chillout", "lounge"]),
    (("focus", "study", "ambient", "dreamy", "atmospheric"), ["lofi", "ambient"]),
    (("energetic", "party", "upbeat", "workout", "driving", "power", "energie"), ["dance", "rock"]),
    (("happy", "bright", "feelgood", "sunny", "fröhlich"), ["pop"]),
    (("melancholic", "sad", "emotional", "introspective", "intimate"), ["acoustic", "indie"]),
    (("groove", "funky", "smooth", "warm"), ["jazz", "soul"]),
]

DECADE_TAG_MAP: Dict[int, str] = {
    1960: "60s",
    1970: "70s",
    1980: "80s",
    1990: "90s",
    2000: "00s",
    2010: "10s",
}

NON_MUSIC_TAGS: Set[str] = {
    "news",
    "talk",
    "sports",
    "sport",
    "politics",
    "religion",
    "christian talk",
    "islamic",
    "traffic",
    "weather",
    "scanner",
    "police",
    "atc",
}

DACH_COUNTRIES: Set[str] = {"CH", "DE", "AT"}
STARTER_TAGS: List[Tuple[str, str, float]] = [
    ("pop", "genre", 1.0),
    ("rock", "genre", 0.9),
    ("80s", "decade", 0.8),
    ("chillout", "mood", 0.75),
    ("jazz", "genre", 0.7),
]


def map_genre_to_radio_tags(genre: Optional[str]) -> List[str]:
    norm = normalize_meta(genre)
    if not norm or is_generic_genre(genre):
        return []
    matched: List[str] = []
    for keywords, tags in GENRE_TAG_RULES:
        if any(kw in norm for kw in keywords):
            for tag in tags:
                if tag not in matched:
                    matched.append(tag)
            # First specific rule wins, except keep up to 2 tags
            if len(matched) >= 2:
                break
    if not matched and len(norm) >= 3 and len(norm.split()) == 1:
        matched.append(norm)
    return matched[:2]


def map_mood_to_radio_tags(mood: Optional[str]) -> List[str]:
    norm = normalize_meta(mood)
    if not norm:
        return []
    for keywords, tags in MOOD_TAG_RULES:
        if any(kw in norm for kw in keywords):
            return list(tags[:2])
    return []


def _tag_label(tag: str) -> str:
    return TAG_LABELS.get(tag, tag.title())


def _normalize_station_name(name: str) -> str:
    s = re.sub(r"\([^)]*\)|\[[^\]]*\]", " ", (name or "").lower())
    s = re.sub(r"\b(fm|radio|stream|hd|hq|mp3|aac|128k|192k|320k|live|online)\b", " ", s)
    s = re.sub(r"[^a-z0-9äöüß]+", " ", s).strip()
    return s


def build_radio_taste_dna(
    session: Session,
    current_user: User,
    all_tracks: Sequence[Track],
    saved_stations: Sequence[RadioStation],
) -> Dict[str, Any]:
    """Compute the user's weighted Radio-DNA (tags, pills, top artists, personalization mode)."""
    profile: UserTasteProfile = build_user_taste_profile(session, current_user, all_tracks)

    tag_weights: Counter = Counter()
    tag_kinds: Dict[str, str] = {}

    def _add_tag(tag: str, weight: float, kind: str) -> None:
        if not tag or weight <= 0:
            return
        tag_weights[tag] += float(weight)
        if tag not in tag_kinds:
            tag_kinds[tag] = kind

    # 1. Genres from user's favorites, likes, plays & feedback
    for genre_norm, score in profile.genre_scores.most_common(12):
        mapped = map_genre_to_radio_tags(genre_norm)
        for idx, tag in enumerate(mapped):
            _add_tag(tag, score * (1.0 if idx == 0 else 0.55), "genre")

    # 2. Decades (only when meaningfully represented)
    if profile.decade_scores:
        max_dec = max(profile.decade_scores.values())
        for decade, score in profile.decade_scores.most_common(3):
            tag = DECADE_TAG_MAP.get(int(decade))
            if tag and score >= max(2.0, max_dec * 0.45):
                _add_tag(tag, min(score * 0.85, (profile.max_genre_score or 5.0) * 0.85), "decade")

    # 3. Moods
    for mood_norm, score in profile.mood_scores.most_common(4):
        for idx, tag in enumerate(map_mood_to_radio_tags(mood_norm)):
            _add_tag(tag, score * (0.7 if idx == 0 else 0.4), "mood")

    # 4. Radio bookmarks boost (stations the user actively bookmarked songs from)
    bookmarks = session.exec(
        select(RadioBookmark).where(RadioBookmark.user_id == current_user.id)
    ).all()
    if bookmarks and saved_stations:
        station_by_name = {
            normalize_meta(st.name): st for st in saved_stations if st.name
        }
        for bm in bookmarks[:30]:
            st = station_by_name.get(normalize_meta(bm.station_name))
            if st and st.genre:
                for tag in map_genre_to_radio_tags(st.genre):
                    _add_tag(tag, 2.0, "genre")

    personalized = bool(tag_weights)
    based_on = "personal"

    # Cold-start fallback 1: family favorites
    if not tag_weights and profile.other_fav_counts:
        fav_track_ids = set(profile.other_fav_counts.keys())
        for t in all_tracks:
            if t.id in fav_track_ids and not is_generic_genre(t.genre):
                w = float(profile.other_fav_counts.get(t.id, 1)) * 2.0
                for idx, tag in enumerate(map_genre_to_radio_tags(t.genre)):
                    _add_tag(tag, w * (1.0 if idx == 0 else 0.5), "genre")
        if tag_weights:
            based_on = "family"

    # Cold-start fallback 2: library genres
    if not tag_weights and all_tracks:
        lib_genres: Counter = Counter()
        for t in all_tracks:
            if not is_generic_genre(t.genre):
                lib_genres[normalize_meta(t.genre)] += 1
        for g_norm, cnt in lib_genres.most_common(6):
            for idx, tag in enumerate(map_genre_to_radio_tags(g_norm)):
                _add_tag(tag, float(cnt) * (1.0 if idx == 0 else 0.5), "genre")
        if tag_weights:
            based_on = "library"

    # Cold-start fallback 3: curated starter mix
    if not tag_weights:
        based_on = "starter"
        for tag, kind, w in STARTER_TAGS:
            _add_tag(tag, w, kind)

    max_w = max(tag_weights.values(), default=1.0)
    normalized_weights = {t: round(w / max_w, 4) for t, w in tag_weights.items()}

    # Build top 6 taste pills for the UI
    pills: List[Dict[str, Any]] = []
    for tag, w in tag_weights.most_common(6):
        pills.append(
            {
                "tag": tag,
                "label": _tag_label(tag),
                "kind": tag_kinds.get(tag, "genre"),
                "weight": round(w / max_w, 3),
            }
        )

    return {
        "profile": profile,
        "tag_weights": normalized_weights,
        "tag_kinds": tag_kinds,
        "pills": pills,
        "personalized": personalized,
        "based_on": based_on,
        "favorite_count": len(profile.user_fav_ids),
    }


def score_saved_stations(
    session: Session,
    saved_stations: Sequence[RadioStation],
    dna: Dict[str, Any],
) -> Dict[int, Dict[str, Any]]:
    """Score already-saved family stations against the user's taste profile & RadioHistory."""
    if not saved_stations:
        return {}

    profile: UserTasteProfile = dna["profile"]
    tag_weights: Dict[str, float] = dna["tag_weights"]
    if not dna["personalized"] and not profile.artist_scores:
        return {}

    station_names = [st.name for st in saved_stations if st.name]
    history_by_station: Dict[str, List[str]] = {}
    if station_names and profile.artist_scores:
        hist_rows = session.exec(
            select(RadioHistory)
            .where(RadioHistory.station_name.in_(station_names))
            .order_by(RadioHistory.played_at.desc())
            .limit(200)
        ).all()
        for row in hist_rows:
            history_by_station.setdefault(row.station_name, []).append(row.artist)

    matches: Dict[int, Dict[str, Any]] = {}
    for st in saved_stations:
        if st.id is None:
            continue
        score = 0.0
        matched_tags: List[str] = []
        matched_artists: List[str] = []

        # 1. Genre & name tag match
        station_tags = set(map_genre_to_radio_tags(st.genre))
        name_norm = normalize_meta(st.name)
        for tag, w in tag_weights.items():
            if tag in station_tags or (len(tag) >= 3 and tag in name_norm):
                score += w * 0.7
                if tag not in matched_tags:
                    matched_tags.append(tag)

        # 2. Recent RadioHistory artist match (highest-signal match!)
        seen_norm_artists: Set[str] = set()
        for hist_artist in history_by_station.get(st.name, []):
            na = normalize_meta(hist_artist)
            if not na or na in seen_norm_artists or is_generic_artist(hist_artist):
                continue
            artist_w = profile.artist_scores.get(na, 0.0)
            if artist_w > 0:
                seen_norm_artists.add(na)
                score += 0.55 + min(0.45, artist_w / max(profile.max_artist_score, 1.0) * 0.45)
                matched_artists.append(hist_artist.strip())

        if score >= 0.65:
            if matched_artists:
                shown = " & ".join(matched_artists[:2])
                reason = f"Spielte kürzlich {shown}"
            elif matched_tags:
                labels = " & ".join(_tag_label(t) for t in matched_tags[:2])
                reason = f"Passt zu deinen {labels}-Favoriten"
            else:
                reason = "Passt zu deinem Musikgeschmack"

            matches[st.id] = {
                "score": round(score, 3),
                "reason": reason,
                "matched_tags": matched_tags[:3],
                "matched_artists": matched_artists[:2],
            }

    return matches


def _fetch_radio_browser_candidates(
    tag: str,
    countrycode: Optional[str] = None,
    limit: int = 24,
) -> Optional[List[Dict[str, Any]]]:
    """Query radio-browser.info with a 20-minute in-memory TTL cache."""
    cc = (countrycode or "").strip().upper()[:2]
    cache_key = (tag.lower(), cc)
    now = time.time()

    cached = _STATION_CACHE.get(cache_key)
    if cached and (now - cached[0]) < CACHE_TTL_SECONDS:
        return cached[1]

    params: Dict[str, str] = {
        "hidebroken": "true",
        "order": "clickcount",
        "reverse": "true",
        "limit": str(max(10, min(limit, 50))),
    }
    if tag:
        params["tag"] = tag.lower()[:40]
    if cc:
        params["countrycode"] = cc

    raw_items: Optional[List[Dict[str, Any]]] = None
    for endpoint in RADIO_BROWSER_MIRRORS:
        try:
            r = requests.get(
                endpoint,
                params=params,
                headers={"User-Agent": "MiaMusica/1.0 (+https://github.com/gerardcarigiet/miamusica)"},
                timeout=5,
            )
            if r.status_code == 200:
                data = r.json()
                if isinstance(data, list):
                    raw_items = data
                    break
        except Exception:
            continue

    if raw_items is None:
        return None

    # Prune cache if too large
    if len(_STATION_CACHE) >= CACHE_MAX_ENTRIES:
        oldest_key = min(_STATION_CACHE.items(), key=lambda item: item[1][0])[0]
        _STATION_CACHE.pop(oldest_key, None)

    _STATION_CACHE[cache_key] = (now, raw_items)
    return raw_items


def _parse_station_tags(raw_tags: str) -> List[str]:
    if not raw_tags:
        return []
    out: List[str] = []
    for part in str(raw_tags).split(","):
        cleaned = part.strip().lower()
        if cleaned and cleaned not in out:
            out.append(cleaned)
    return out


def _is_non_music_station(station_tags: Sequence[str], allowed_tags: Set[str]) -> bool:
    if not station_tags:
        return False
    # If user explicitly listens to news/talk, don't filter
    if allowed_tags & NON_MUSIC_TAGS:
        return False
    tag_set = set(station_tags)
    bad_hits = tag_set & NON_MUSIC_TAGS
    if not bad_hits:
        return False
    # Filter out if station is primarily non-music (no clear music tag present)
    music_hits = tag_set & set(TAG_LABELS.keys())
    return len(music_hits) == 0


def _build_reason(
    matched_tags: List[str],
    countrycode: str,
    codec: str,
    bitrate: int,
    personalized: bool,
    based_on: str,
) -> str:
    labels = [_tag_label(t) for t in matched_tags[:2]]
    if personalized and labels:
        if len(labels) >= 2:
            return f"Passt zu deinen {labels[0]} & {labels[1]} Favoriten"
        tag0 = matched_tags[0]
        if tag0 in ("chillout", "lounge", "lofi", "ambient"):
            return f"Perfekt für deine {labels[0]}-Momente"
        if tag0 in ("60s", "70s", "80s", "90s", "00s", "10s"):
            return f"Kult-Sound aus deinen {labels[0]}-Favoriten"
        if countrycode == "CH":
            return f"Schweizer Tipp für {labels[0]}-Fans"
        if codec == "FLAC" or bitrate >= 256:
            return f"Hi-Fi {labels[0]}-Stream nach deinem Geschmack"
        return f"Passt zu deinen {labels[0]}-Favoriten"

    if based_on == "family" and labels:
        return f"Beliebt in eurer Familie ({' · '.join(labels)})"
    if labels:
        if countrycode == "CH":
            return f"Schweizer Kult-Sender ({labels[0]})"
        return f"Beliebter {labels[0]}-Sender zum Entdecken"
    return "Empfohlener Live-Sender"


def load_dismissed_radio_urls(session: Session, user_id: int) -> Set[str]:
    rows = session.exec(
        select(RecommendationFeedback).where(
            RecommendationFeedback.user_id == user_id,
            RecommendationFeedback.source == "radio",
            RecommendationFeedback.action == "dismiss",
        )
    ).all()
    return {
        (r.title or "").strip().lower()
        for r in rows
        if (r.title or "").strip()
    }


def recommend_radio_stations(
    session: Session,
    current_user: User,
    scope: str = "dach",
    focus_tag: Optional[str] = None,
    limit: int = 6,
    refresh_token: Optional[str] = None,
    fetcher: Optional[Callable[[str, Optional[str], int], Optional[List[Dict[str, Any]]]]] = None,
) -> Dict[str, Any]:
    """Return personalized external radio recommendations + saved station affinity."""
    safe_limit = max(3, min(limit, 12))
    safe_scope = "world" if (scope or "").strip().lower() == "world" else "dach"
    clean_focus = (focus_tag or "").strip().lower()[:40] or None

    fid = get_family_id(current_user)
    all_tracks = session.exec(select(Track).where(Track.family_id == fid)).all()
    saved_stations = session.exec(
        select(RadioStation)
        .where(or_(RadioStation.family_id == None, RadioStation.family_id == fid))  # noqa: E711
        .order_by(RadioStation.name.asc())
    ).all()

    dna = build_radio_taste_dna(session, current_user, all_tracks, saved_stations)
    saved_matches = score_saved_stations(session, saved_stations, dna)

    saved_urls = {(st.stream_url or "").strip().lower() for st in saved_stations if st.stream_url}
    dismissed_urls = load_dismissed_radio_urls(session, current_user.id or 0)
    excluded_urls = saved_urls | dismissed_urls

    tag_weights: Dict[str, float] = dict(dna["tag_weights"])
    if clean_focus:
        query_tags = [clean_focus]
        tag_weights[clean_focus] = max(tag_weights.get(clean_focus, 0.0), 1.0)
    else:
        query_tags = [p["tag"] for p in dna["pills"][:4]]

    fetch_fn = fetcher or _fetch_radio_browser_candidates
    raw_pool: List[Tuple[str, Dict[str, Any]]] = []
    any_fetch_succeeded = False

    # Query strategy: in DACH scope, fetch regional (CH/DE) + global per top tag so
    # users get crystal-clear local stations AND international cult gems.
    for idx, qtag in enumerate(query_tags):
        if safe_scope == "dach":
            if idx < 2:
                ch_items = fetch_fn(qtag, "CH", 14)
                if ch_items is not None:
                    any_fetch_succeeded = True
                    raw_pool.extend((qtag, item) for item in ch_items)
            global_items = fetch_fn(qtag, None, 22)
            if global_items is not None:
                any_fetch_succeeded = True
                raw_pool.extend((qtag, item) for item in global_items)
        else:
            global_items = fetch_fn(qtag, None, 28)
            if global_items is not None:
                any_fetch_succeeded = True
                raw_pool.extend((qtag, item) for item in global_items)

    rng = make_rotation_rng(
        user_id=current_user.id or 0,
        salt=f"radio_rec:{safe_scope}:{clean_focus or 'mix'}",
        slot_hours=4,
        refresh_token=refresh_token,
    )

    allowed_tags = set(tag_weights.keys())
    scored_candidates: List[Dict[str, Any]] = []
    seen_urls: Set[str] = set()
    seen_names: Set[str] = set()

    for query_tag, item in raw_pool:
        stream_url = (item.get("url_resolved") or item.get("url") or "").strip()
        if not stream_url or not stream_url.lower().startswith("https://"):
            continue
        url_l = stream_url.lower()
        if url_l in excluded_urls or url_l in seen_urls:
            continue
        if item.get("lastcheckok") == 0:
            continue

        name = (item.get("name") or "").strip()
        if not name:
            continue
        norm_name = _normalize_station_name(name)
        if norm_name and norm_name in seen_names:
            continue

        bitrate = int(item.get("bitrate") or 0)
        if 0 < bitrate < 48:
            continue

        station_tags = _parse_station_tags(item.get("tags") or "")
        if _is_non_music_station(station_tags, allowed_tags):
            continue

        seen_urls.add(url_l)
        if norm_name:
            seen_names.add(norm_name)

        # Compute tag overlap score
        matched_tags: List[str] = []
        tag_score = 0.0
        station_tag_set = set(station_tags)
        for t, w in tag_weights.items():
            if t in station_tag_set or any(t in st_t for st_t in station_tags):
                tag_score += w
                matched_tags.append(t)

        if not matched_tags:
            matched_tags.append(query_tag)
            tag_score += tag_weights.get(query_tag, 0.4) * 0.65

        # Multi-tag synergy bonus (e.g. Rock + 80s)
        if len(matched_tags) >= 2:
            tag_score += 0.35

        # Sort matched tags by user preference weight
        matched_tags.sort(key=lambda t: tag_weights.get(t, 0.0), reverse=True)
        primary_tag = matched_tags[0]

        countrycode = (item.get("countrycode") or "").strip().upper()
        region_bonus = 0.0
        if safe_scope == "dach":
            if countrycode == "CH":
                region_bonus = 0.40
            elif countrycode in ("DE", "AT"):
                region_bonus = 0.24

        codec = (item.get("codec") or "").strip().upper()
        quality_bonus = 0.0
        if codec == "FLAC":
            quality_bonus += 0.25
        elif bitrate >= 192:
            quality_bonus += 0.18
        elif bitrate >= 128:
            quality_bonus += 0.12
        elif 0 < bitrate < 96:
            quality_bonus -= 0.12

        votes = int(item.get("votes") or 0)
        clicks = int(item.get("clickcount") or 0)
        pop_bonus = min(0.26, math.log1p(max(0, votes) + max(0, clicks) / 10.0) * 0.038)

        jitter = rng.uniform(-0.08, 0.08)
        total_score = tag_score + region_bonus + quality_bonus + pop_bonus + jitter

        logo = (item.get("favicon") or "").strip()
        if logo and not logo.lower().startswith("https://"):
            logo = ""

        genre_label = (
            ", ".join(_tag_label(t) for t in matched_tags[:2])
            or ", ".join(t.title() for t in station_tags[:2])
            or "Web Radio"
        )

        reason = _build_reason(
            matched_tags=matched_tags,
            countrycode=countrycode,
            codec=codec,
            bitrate=bitrate,
            personalized=dna["personalized"],
            based_on=dna["based_on"],
        )

        scored_candidates.append(
            {
                "uuid": item.get("stationuuid") or stream_url,
                "name": name[:120],
                "stream_url": stream_url,
                "genre": genre_label[:60],
                "logo_url": logo or None,
                "country": (item.get("country") or "").strip(),
                "countrycode": countrycode,
                "bitrate": bitrate,
                "codec": codec,
                "votes": votes,
                "matched_tags": matched_tags[:3],
                "primary_tag": primary_tag,
                "reason": reason,
                "score": round(total_score, 4),
            }
        )

    scored_candidates.sort(key=lambda c: c["score"], reverse=True)

    # Diversity-aware selection: max 2 stations per primary tag when showing full mix
    selected: List[Dict[str, Any]] = []
    per_tag_counts: Counter = Counter()
    max_per_tag = safe_limit if clean_focus else 2

    for cand in scored_candidates:
        if len(selected) >= safe_limit:
            break
        ptag = cand["primary_tag"]
        if per_tag_counts[ptag] >= max_per_tag:
            continue
        per_tag_counts[ptag] += 1
        out = dict(cand)
        out.pop("primary_tag", None)
        selected.append(out)

    # Backfill if diversity cap left slots open
    if len(selected) < safe_limit:
        chosen_urls = {s["stream_url"] for s in selected}
        for cand in scored_candidates:
            if len(selected) >= safe_limit:
                break
            if cand["stream_url"] in chosen_urls:
                continue
            out = dict(cand)
            out.pop("primary_tag", None)
            selected.append(out)
            chosen_urls.add(cand["stream_url"])

    return {
        "stations": selected,
        "taste_pills": dna["pills"],
        "personalized": dna["personalized"],
        "based_on": dna["based_on"],
        "favorite_count": dna["favorite_count"],
        "scope": safe_scope,
        "focus_tag": clean_focus,
        "offline_fallback": not any_fetch_succeeded,
        "saved_matches": saved_matches,
    }
