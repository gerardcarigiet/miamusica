"""100% local, zero-cost (with optional Ollama/BYOK LLM fallback) Mia music & app assistant."""

from __future__ import annotations

from difflib import SequenceMatcher
import ipaddress
import json
import math
import os
import random
import re
from typing import Any, Dict, List, Optional, Set, Tuple
from urllib.parse import urlparse
import urllib.request

from pydantic import BaseModel
from sqlmodel import Session, or_, select

from app.models import (
    CustomRadioStation,
    Favorite,
    Playlist,
    PlaylistItem,
    RadioStation,
    Track,
    TrackDislike,
    TrackLike,
    User,
)
from app.services.tenant_service import get_family_id


class AssistantHistoryItem(BaseModel):
    role: str
    text: str


class AssistantLlmConfig(BaseModel):
    enabled: bool = False
    base_url: Optional[str] = None
    model: Optional[str] = None
    api_key: Optional[str] = None


class AssistantQueryRequest(BaseModel):
    message: str
    current_track_id: Optional[int] = None
    history: Optional[List[AssistantHistoryItem]] = None
    last_filters: Optional[Dict[str, Any]] = None
    llm_config: Optional[AssistantLlmConfig] = None


# All 25 skins from frontend/src/components/SkinSwitcher.tsx
SKIN_MAP: List[Tuple[List[str], str, str]] = [
    (["dystopic", "dystopie", "dystopia", "endzeit", "apokalypse", "blade runner", "cyberpunk", "ruinen"], "dystopic", "Dystopic World"),
    (["matrix", "code", "neo", "hacker", "regen"], "matrix", "Matrix Code"),
    (["antarctica", "antarktis", "eisberg", "südpol"], "antarctica", "Antarctica Eiswelt"),
    (["orbit", "erde", "earth", "weltraum", "space"], "earth_orbit", "Erde im Orbit"),
    (["iss", "raumstation", "astronaut", "holiday"], "iss", "ISS Holiday"),
    (["mond", "moon", "lunar", "apollo", "krater"], "moon", "Mond-Mission"),
    (["wurlitzer", "münze", "1956", "chrom"], "wurlitzer", "Wurlitzer 1956 Jukebox"),
    (["steampunk", "steam", "dampf", "zahnrad"], "steampunk", "Steampunk Manufaktur"),
    (["scrapbot", "schrott", "roboter", "bot"], "scrapbot", "Scrapbot World"),
    (["teendj", "teen dj", "dj booth", "pult"], "teendj", "Teen DJ Booth"),
    (["ocean", "ozean", "insel", "strand", "meer", "palmen", "tropisch"], "ocean", "Ocean Island"),
    (["wildwest", "wild west", "western", "cowboy", "saloon", "wüste"], "wildwest", "Wild West"),
    (["drift", "midnight drift", "tokyo", "rennen"], "drift", "Midnight Drift"),
    (["kpop", "k-pop", "idol", "bühne", "stage"], "kpop", "K-Pop Stage"),
    (["rollerdisco", "roller disco", "rollschuh", "rollschuhe", "roller", "skates", "disco", "discokugel"], "rollerdisco", "Neon Roller-Disco"),
    (["weihnacht", "xmas", "christmas", "advent"], "christmas", "Weihnachten"),
    (["winter", "schnee", "gletscher", "eis"], "winter", "Winter Gletscher"),
    (["elfen", "wald", "magie", "elven"], "elven", "Elfen Waldmagie"),
    (["cartoon", "comic", "scratch"], "cartoon", "Cartoon / Scratch"),
    (["walnut", "holz", "hi-fi", "hifi", "1978"], "walnut", "Hi-Fi Walnut 1978"),
    (["winamp", "99", "classic mp3"], "winamp", "Classic MP3 1999"),
    (["paper", "papier", "tageslicht", "hell"], "paper", "Tageslicht Paper"),
    (["cupertino", "ios", "apple", "iphone"], "cupertino", "Cupertino Glass"),
    (["starbridge", "lcars", "enterprise", "raumschiff", "trek"], "starbridge", "Starbridge LCARS"),
    (["blockworld", "minecraft", "block", "pixel", "8-bit"], "blockworld", "BlockWorld 8-Bit"),
    (["synthwave", "retro", "standard", "original", "neon"], "synthwave", "Synthwave Retro"),
]

# Exact band presets matching frontend/src/components/EqualizerModal.tsx
EQ_PRESET_MAP: List[Tuple[List[str], str, str, List[int]]] = [
    (["bass", "tiefton", "subwoofer", "wumms"], "bass", "Bass Boost", [7, 4, 0, 1, 2]),
    (["pop"], "pop", "Pop", [-1, 3, 4, 2, -1]),
    (["rock"], "rock", "Rock", [5, 2, -1, 3, 5]),
    (["klassik", "classic", "orchester"], "classic", "Klassik", [4, 2, 0, 2, 4]),
    (["vocal", "stimme", "gesang", "sprache", "podcast"], "vocal", "Vocal", [-2, 1, 5, 4, 1]),
    (["electronic", "elektro", "techno", "club", "dance"], "electronic", "Electronic", [6, 3, 0, 2, 5]),
    (["flat", "neutral", "normal", "aus", "zurücksetzen", "reset"], "flat", "Flat", [0, 0, 0, 0, 0]),
]

MOOD_RULES: List[Tuple[List[str], str, Optional[float], Optional[float]]] = [
    # (keywords, mood_label, min_bpm, max_bpm)
    (["entspannt", "chill", "ruhig", "relax", "schlafen", "abend", "gemütlich", "sanft", "chillen"], "Entspannt", None, 108.0),
    (["party", "feiern", "tanzen", "power", "stimmung", "abgehen"], "Party & Power", 118.0, None),
    (["gute laune", "fröhlich", "sommer", "happy", "sonne", "positiv"], "Gute Laune", None, None),
    (["melancholisch", "traurig", "nachdenklich", "ballade", "herzschmerz"], "Melancholisch", None, 105.0),
    (["groovig", "groove", "funk", "kochen", "smooth"], "Groovig", 95.0, 125.0),
    (["energie", "joggen", "sport", "workout", "schnell", "laufen", "training", "gas"], "Energiegeladen", 122.0, None),
]

STOPWORDS_RE = re.compile(
    r"\b(spiel|spiele|starte|mach|bitte|etwas|was|von|musik|songs?|titel|lieder?|mir|mal|an|ab|auf|ein|eine|einen|der|die|das|für|zum|zur|im|in|mit|play|some|music|by|the|a|me|mix|track|tracks)\b",
    re.IGNORECASE,
)

QUEUE_TRIGGERS = (
    "als nächstes",
    "als naechstes",
    "in die warteschlange",
    "zur warteschlange",
    "in die queue",
    "zur queue",
    "anhängen",
    "anhaengen",
    "danach spielen",
    "queue",
)


def _serialize_track(t: Track) -> Dict[str, Any]:
    return {
        "id": t.id,
        "title": t.title,
        "artist": t.artist,
        "album": t.album,
        "genre": t.genre,
        "duration": t.duration,
        "file_path": t.file_path,
        "cover_path": t.cover_path,
        "file_format": t.file_format,
        "bpm": t.bpm,
        "camelot_key": t.camelot_key,
        "mood_label": t.mood_label,
        "release_year": t.release_year,
        "play_count": t.play_count,
        "exclude_from_shuffle": t.exclude_from_shuffle,
        "created_at": t.created_at.isoformat() if t.created_at else None,
    }


def _normalize_text(text: str) -> str:
    s = (text or "").lower().strip()
    s = s.replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss")
    return re.sub(r"\s+", " ", s)


def _fuzzy_ratio(a: str, b: str) -> float:
    na, nb = _normalize_text(a), _normalize_text(b)
    if not na or not nb:
        return 0.0
    if na in nb or nb in na:
        return 0.95
    return SequenceMatcher(None, na, nb).ratio()


def _camelot_distance(k1: Optional[str], k2: Optional[str]) -> Optional[int]:
    if not k1 or not k2:
        return None
    m1 = re.match(r"^(\d{1,2})([AB])$", k1.strip().upper())
    m2 = re.match(r"^(\d{1,2})([AB])$", k2.strip().upper())
    if not m1 or not m2:
        return None
    n1, l1 = int(m1.group(1)), m1.group(2)
    n2, l2 = int(m2.group(1)), m2.group(2)
    ring_dist = min((n1 - n2) % 12, (n2 - n1) % 12)
    if ring_dist == 0 and l1 == l2:
        return 0
    if ring_dist == 0 and l1 != l2:
        return 1
    if ring_dist == 1 and l1 == l2:
        return 1
    return ring_dist + (0 if l1 == l2 else 1)


def _score_similar_track(seed: Track, cand: Track, liked_ids: Set[int]) -> float:
    score = 0.0
    # Harmonic Camelot match
    cdist = _camelot_distance(seed.camelot_key, cand.camelot_key)
    if cdist == 0:
        score += 3.2
    elif cdist == 1:
        score += 2.4
    elif cdist == 2:
        score += 0.8

    # BPM closeness (including half/double time)
    if seed.bpm and cand.bpm and seed.bpm > 0 and cand.bpm > 0:
        diffs = [
            abs(seed.bpm - cand.bpm),
            abs(seed.bpm - cand.bpm * 2),
            abs(seed.bpm * 2 - cand.bpm),
        ]
        bpm_diff = min(diffs)
        if bpm_diff <= 6:
            score += 2.6
        elif bpm_diff <= 14:
            score += 1.6
        elif bpm_diff <= 24:
            score += 0.5

    # Audio features (energy, valence, danceability)
    feat_diffs = []
    for attr in ("energy", "valence", "danceability"):
        v1 = getattr(seed, attr, None)
        v2 = getattr(cand, attr, None)
        if v1 is not None and v2 is not None:
            feat_diffs.append((float(v1) - float(v2)) ** 2)
    if feat_diffs:
        dist = math.sqrt(sum(feat_diffs) / len(feat_diffs))
        score += max(0.0, 2.5 * (1.0 - dist * 1.8))

    # Mood & Genre & Era
    if seed.mood_label and cand.mood_label and seed.mood_label == cand.mood_label:
        score += 2.0
    if seed.genre and cand.genre and seed.genre.lower() == cand.genre.lower():
        score += 1.8
    if seed.release_year and cand.release_year and abs(seed.release_year - cand.release_year) <= 8:
        score += 0.7

    # Same artist gets a modest boost, but not overwhelming so the mix stays diverse
    if seed.artist and cand.artist and seed.artist.lower() == cand.artist.lower():
        score += 1.0

    # Personal preference boost + light jitter for freshness
    if cand.id in liked_ids:
        score += 0.65
    score += random.uniform(0.0, 0.35)
    return score


def _rank_and_pick(
    tracks: List[Track],
    liked_ids: Set[int],
    disliked_ids: Set[int],
    limit: int = 25,
    allow_disliked: bool = False,
) -> List[Track]:
    pool = tracks if allow_disliked else [t for t in tracks if t.id not in disliked_ids]
    if not pool:
        pool = list(tracks)
    scored: List[Tuple[float, Track]] = []
    for t in pool:
        s = random.uniform(0.0, 1.0)
        if t.id in liked_ids:
            s += 0.55
        if (t.play_count or 0) > 0:
            s += min(0.25, math.log1p(t.play_count) * 0.06)
        scored.append((s, t))
    scored.sort(key=lambda pair: pair[0], reverse=True)
    return [t for _, t in scored[:limit]]


_LOCAL_OLLAMA_HOSTS = {"localhost", "127.0.0.1", "::1", "host.docker.internal"}
_MAX_LLM_RESPONSE_BYTES = 256 * 1024


def _is_safe_llm_base_url(url: str, allow_local_ollama: bool = False) -> bool:
    """SSRF guard for user-supplied BYOK / Ollama endpoints.

    Allows local Ollama over http/https ONLY when explicitly permitted (superadmin
    on single-node/self-hosted setups). For all other callers, enforces HTTPS and
    DNS-resolved public-IP validation via `validate_public_http_url`.
    """
    from app.security import validate_public_http_url

    try:
        parsed = urlparse(url.strip())
    except Exception:
        return False
    scheme = (parsed.scheme or "").lower()
    host = (parsed.hostname or "").lower().strip()
    if scheme not in ("http", "https") or not host:
        return False
    if host in _LOCAL_OLLAMA_HOSTS:
        return bool(allow_local_ollama)
    if scheme != "https":
        return False
    if host.endswith(".local") or host.endswith(".internal"):
        return False
    try:
        validate_public_http_url(url.strip())
        return True
    except ValueError:
        return False


def _extract_llm_fallback(
    raw_message: str,
    history: Optional[List[AssistantHistoryItem]],
    current_track: Optional[Track],
    genres: List[str],
    playlists: List[str],
    llm_config: Optional[AssistantLlmConfig] = None,
    allow_local_ollama: bool = False,
) -> Optional[Dict[str, Any]]:
    """Optional opt-in hybrid LLM fallback (Ollama local or OpenAI-compatible BYOK endpoint).

    Active when user enables BYOK/Ollama in Mia settings (validated against SSRF)
    or when MIA_LLM_BASE_URL is configured in the server environment.
    Defaults to completely disabled (100% local zero-cost rule engine).
    """
    import requests as _requests

    base_url = ""
    model = "llama3.2"
    api_key = ""

    if llm_config and llm_config.enabled and (llm_config.base_url or "").strip():
        candidate = (llm_config.base_url or "").strip().rstrip("/")
        if not _is_safe_llm_base_url(candidate, allow_local_ollama=allow_local_ollama):
            return None
        base_url = candidate
        model = (llm_config.model or "llama3.2").strip()
        api_key = (llm_config.api_key or "").strip()
    else:
        base_url = (os.getenv("MIA_LLM_BASE_URL") or "").strip().rstrip("/")
        if not base_url:
            return None
        model = (os.getenv("MIA_LLM_MODEL") or "llama3.2").strip()
        api_key = (os.getenv("MIA_LLM_API_KEY") or "").strip()

    timeout_sec = float(os.getenv("MIA_LLM_TIMEOUT_SEC") or "8")

    current_info = (
        f"{current_track.artist} – {current_track.title} ({current_track.genre or 'Unbekannt'}, "
        f"{current_track.release_year or '?'}, {int(current_track.bpm) if current_track.bpm else '?'} BPM)"
        if current_track
        else "Kein Song aktiv"
    )
    system_prompt = (
        "Du bist DJ Allegra, der freundliche deutschsprachige Musik-DJ von MiaMusica. "
        "Antworte AUSSCHLIESSLICH als kompaktes JSON-Objekt mit diesen Feldern: "
        '{"reply": "kurze freundliche Antwort auf Deutsch", '
        '"intent": "none"|"filter_tracks"|"similar_current"|"surprise", '
        '"mood": null|"Entspannt"|"Party & Power"|"Gute Laune"|"Melancholisch"|"Groovig"|"Energiegeladen", '
        '"decade": null|1960|1970|1980|1990|2000|2010|2020, '
        '"min_bpm": null|int, "max_bpm": null|int, "search_term": null|string, '
        '"exclude_term": null|string, "suggestions": [max 3 kurze Chips]}. '
        f"Aktueller Song: {current_info}. "
        f"Verfügbare Genres: {', '.join(genres[:15])}. "
        f"Verfügbare Playlists: {', '.join(playlists[:10])}."
    )

    messages: List[Dict[str, str]] = [{"role": "system", "content": system_prompt}]
    for item in (history or [])[-4:]:
        role = "assistant" if item.role == "mia" else "user"
        messages.append({"role": role, "content": (item.text or "")[:300]})
    messages.append({"role": "user", "content": raw_message[:500]})

    endpoint = f"{base_url}/chat/completions" if not base_url.endswith("/chat/completions") else base_url
    payload_body = {
        "model": model,
        "messages": messages,
        "temperature": 0.3,
        "response_format": {"type": "json_object"},
    }

    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    try:
        with _requests.post(
            endpoint,
            json=payload_body,
            headers=headers,
            timeout=timeout_sec,
            allow_redirects=False,
            stream=True,
        ) as resp:
            if resp.status_code < 200 or resp.status_code >= 300:
                return None
            chunks: List[bytes] = []
            total = 0
            for chunk in resp.iter_content(chunk_size=16384):
                if not chunk:
                    continue
                total += len(chunk)
                if total > _MAX_LLM_RESPONSE_BYTES:
                    return None
                chunks.append(chunk)
            raw_json = json.loads(b"".join(chunks).decode("utf-8"))
        content = raw_json["choices"][0]["message"]["content"]
        parsed = json.loads(content)
        if isinstance(parsed, dict) and isinstance(parsed.get("reply"), str):
            return parsed
    except Exception:
        return None
    return None


def _build_track_response(
    reply: str,
    tracks: List[Track],
    queue_mode: bool = False,
    suggestions: Optional[List[str]] = None,
    suggested_playlist_name: Optional[str] = None,
    llm_used: bool = False,
    active_filters: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    serialized = [_serialize_track(t) for t in tracks]
    return {
        "reply": reply,
        "action": "queue_tracks" if queue_mode else "play_tracks",
        "payload": {"tracks": serialized},
        "suggestions": suggestions or [],
        "can_save_playlist": len(serialized) >= 2 and bool(suggested_playlist_name),
        "suggested_playlist_name": suggested_playlist_name if len(serialized) >= 2 else None,
        "active_filters": active_filters,
        "llm_used": llm_used,
    }


def handle_mia_assistant_query(
    payload: AssistantQueryRequest,
    session: Session,
    current_user: User,
) -> Dict[str, Any]:
    raw = (payload.message or "").strip()
    if not raw:
        return {
            "reply": "Sag oder schreib mir einfach, was ich spielen oder öffnen soll!",
            "action": "none",
            "suggestions": ["Spiel etwas Entspanntes", "Spiel meine Favoriten", "Starte die Jukebox"],
        }

    fid = get_family_id(current_user)
    q = raw.lower()
    q_norm = _normalize_text(raw)

    # Load current track safely scoped to family
    current_track: Optional[Track] = None
    if payload.current_track_id:
        cand = session.get(Track, payload.current_track_id)
        if cand and int(getattr(cand, "family_id", 1) or 1) == fid:
            current_track = cand

    # Detect queue-vs-play intent early
    queue_mode = any(trig in q for trig in QUEUE_TRIGGERS)
    q_work = q
    if queue_mode:
        for trig in QUEUE_TRIGGERS:
            q_work = q_work.replace(trig, " ")
        q_work = re.sub(r"\s+", " ", q_work).strip()

    # --- 1. Skin switching (all 25 skins) ---
    if any(w in q for w in ("skin", "theme", "design", "look", "wechsle", "wechsel", "farbe", "optik")) or any(
        kw in q for kws, _, _ in SKIN_MAP for kw in kws if len(q.split()) <= 4
    ):
        for kws, skin_id, label in SKIN_MAP:
            if any(kw in q for kw in kws):
                return {
                    "reply": f"Skin auf «{label}» umgestellt! ✨",
                    "action": "set_skin",
                    "payload": {"skin": skin_id, "label": label},
                    "suggestions": ["Wechsle auf Synthwave", "Starte 3D-Visualizer"],
                }

    # --- 2. Direct player & EQ controls ---
    if any(w in q for w in ("pause", "stopp", "stop", "anhalten")):
        return {"reply": "Musik pausiert. ⏸️", "action": "player_pause", "suggestions": ["Weiter spielen"]}
    if any(w in q for w in ("weiter spielen", "weiterspielen", "fortsetzen", "resume")) or q in ("play", "abspielen"):
        return {"reply": "Musik läuft weiter! ▶️", "action": "player_resume"}
    if any(w in q for w in ("das mag ich nicht", "mag ich nicht", "gefällt mir nicht", "dislike", "nicht mehr spielen")):
        if current_track and current_track.id is not None:
            existing_dislike = session.exec(
                select(TrackDislike).where(
                    TrackDislike.user_id == current_user.id,
                    TrackDislike.track_id == current_track.id,
                )
            ).first()
            if not existing_dislike:
                session.add(TrackDislike(user_id=current_user.id, track_id=current_track.id))
                session.commit()
            return {
                "reply": f"Verstanden — «{current_track.title}» merke ich mir als nicht deinen Geschmack und springe weiter! ⏭️",
                "action": "player_next",
                "suggestions": ["Spiel etwas Entspanntes", "Spiel meine Favoriten"],
            }
        return {"reply": "Gerade läuft kein Song aus deiner Mediathek — ich springe zum nächsten! ⏭️", "action": "player_next"}

    if any(w in q for w in ("nächster", "nächstes", "weiter", "skip", "überspring", "next")) and "als nächstes" not in q:
        return {"reply": "Weiter zum nächsten Song! ⏭️", "action": "player_next"}
    if any(w in q for w in ("zurück", "vorheriger", "prev", "nochmal")):
        return {"reply": "Zurück zum vorherigen Song! ⏮️", "action": "player_prev"}
    if any(w in q for w in ("lauter", "volume up", "höher")):
        return {"reply": "Lautstärke erhöht. 🔊", "action": "volume_up"}
    if any(w in q for w in ("leiser", "volume down", "runter")):
        return {"reply": "Lautstärke gesenkt. 🔉", "action": "volume_down"}
    if any(w in q for w in ("stumm", "mute")):
        return {"reply": "Stummgeschaltet. 🔇", "action": "volume_mute"}
    if any(w in q for w in ("herzen", "gefällt mir", "als favorit", "lieblingssong speichern")):
        return {"reply": "Song zu deinen Favoriten hinzugefügt! ❤️", "action": "toggle_favorite"}
    if any(w in q for w in ("shuffle", "zufallswiedergabe", "mischen")):
        return {"reply": "Shuffle-Modus umgeschaltet! 🔀", "action": "toggle_shuffle"}
    if any(w in q for w in ("repeat", "wiederholen", "endlosschleife")):
        return {"reply": "Wiederholungs-Modus umgeschaltet! 🔁", "action": "toggle_repeat"}

    # Equalizer presets
    if any(w in q for w in ("equalizer", "eq", "bass", "klang", "sound")) and any(
        kw in q for kws, _, _, _ in EQ_PRESET_MAP for kw in kws
    ):
        for kws, preset_id, label, bands in EQ_PRESET_MAP:
            if any(kw in q for kw in kws):
                return {
                    "reply": f"Equalizer auf «{label}» eingestellt! 🎚️",
                    "action": "set_eq_preset",
                    "payload": {"preset": preset_id, "label": label, "bands": bands},
                    "suggestions": ["Equalizer Flat", "Mehr Bass"],
                }

    # --- 3. Current-Track Context Commands ---
    if any(w in q for w in ("was läuft", "welcher song", "wer singt", "wie heißt das lied", "wie heisst das lied", "aktueller song")):
        if current_track:
            details = [d for d in [current_track.album, str(current_track.release_year) if current_track.release_year else None, current_track.genre, f"{int(current_track.bpm)} BPM" if current_track.bpm else None] if d]
            detail_str = f" ({' · '.join(details)})" if details else ""
            return {
                "reply": f"Gerade läuft **{current_track.artist} – {current_track.title}**{detail_str}. 🎵",
                "action": "none",
                "current_track_card": _serialize_track(current_track),
                "suggestions": ["Ähnlicher Vibe", "Songtext zeigen", "Als Favorit speichern"],
            }
        return {
            "reply": "Gerade läuft noch kein Song aus deiner Mediathek. Soll ich dir einen Mix starten?",
            "action": "none",
            "suggestions": ["Überrasch mich", "Spiel meine Favoriten"],
        }

    if any(w in q for w in ("songtext", "lyrics", "liedtext", "text zeigen")):
        if current_track:
            return {
                "reply": f"Ich öffne den Songtext zu «{current_track.title}»! 🎤",
                "action": "open_lyrics",
                "suggestions": ["Ähnlicher Vibe", "Nächster Song"],
            }
        return {"reply": "Starte zuerst einen Song, dann zeige ich dir gerne den Songtext!", "action": "none"}

    # Add current track to a playlist: "Pack das in Playlist X" / "Füge zur Playlist X hinzu"
    add_pl_match = re.search(
        r"(?:in|zur|zu)\s+(?:die\s+|meiner?\s+)?playlist\s+[«\"']?([^»\"']+?)[»\"']?(?:\s+(?:hinzufügen|hinzufuegen|packen|speichern|tun|legen))?$",
        q,
    )
    if add_pl_match and any(w in q for w in ("pack", "füg", "fueg", "speicher", "hinzu", "in playlist", "zur playlist")):
        target_name = add_pl_match.group(1).strip()
        if not current_track or current_track.id is None:
            return {"reply": "Starte zuerst einen Song, den ich zur Playlist hinzufügen soll!", "action": "none"}
        accessible_pls = session.exec(
            select(Playlist).where(
                Playlist.family_id == fid,
                or_(Playlist.user_id == current_user.id, Playlist.is_shared == True),
            )
        ).all()
        best_pl = None
        best_score = 0.0
        for pl in accessible_pls:
            sc = _fuzzy_ratio(target_name, pl.name)
            if sc > best_score:
                best_score = sc
                best_pl = pl
        if best_pl and best_score >= 0.65:
            existing = session.exec(
                select(PlaylistItem).where(
                    PlaylistItem.playlist_id == best_pl.id,
                    PlaylistItem.track_id == current_track.id,
                )
            ).first()
            if existing:
                return {
                    "reply": f"«{current_track.title}» ist bereits in deiner Playlist «{best_pl.name}»! ✅",
                    "action": "none",
                }
            count = len(session.exec(select(PlaylistItem).where(PlaylistItem.playlist_id == best_pl.id)).all())
            session.add(PlaylistItem(playlist_id=best_pl.id, track_id=current_track.id, position=count))
            session.commit()
            return {
                "reply": f"«{current_track.artist} – {current_track.title}» wurde zur Playlist «{best_pl.name}» hinzugefügt! 🎶",
                "action": "playlist_updated",
                "payload": {"playlist_id": best_pl.id, "playlist_name": best_pl.name},
                "suggestions": [f"Spiel Playlist {best_pl.name}", "Ähnlicher Vibe"],
            }
        pl_chips = [f"Pack das in Playlist {p.name}" for p in accessible_pls[:3]]
        return {
            "reply": f"Ich habe keine Playlist namens «{target_name}» gefunden.",
            "action": "none",
            "suggestions": pl_chips or ["Zeig meine Playlists"],
        }

    # --- 4. Modes & Navigation ---
    if "jukebox" in q:
        return {"reply": "Starte die Retro-Jukebox! 🎰", "action": "open_jukebox"}
    if any(w in q for w in ("drive", "auto modus", "automodus", "autofahrt")):
        return {"reply": "Öffne den Auto / Drive Mode mit grossen Tasten! 🚗", "action": "open_drive"}
    if any(w in q for w in ("kiosk", "fernseher", "wohnzimmer", "tv")):
        return {"reply": "Öffne den Wohnzimmer TV-Kiosk! 📺", "action": "open_tv_kiosk"}
    if any(w in q for w in ("zen", "bildschirmschoner", "screensaver")):
        return {"reply": "Starte den Zen-Bildschirmschoner! 🌌", "action": "open_zen"}
    if any(w in q for w in ("visualizer", "3d", "visualisierung")):
        return {"reply": "Starte den 3D-Audio-Visualizer! 🌈", "action": "open_visualizer_3d"}
    if any(w in q for w in ("flugmodus", "flight mode", "offline modus")):
        return {"reply": "Flugmodus umgeschaltet! ✈️", "action": "toggle_flight_mode"}
    if "wrapped" in q:
        return {"reply": "Öffne euer MiaMusica Wrapped! 🏆", "action": "open_hub", "payload": {"tab": "wrapped"}}
    if any(w in q for w in ("trends", "badges", "abzeichen", "rangliste", "level")):
        return {"reply": "Öffne Trends, Level & Abzeichen! 🔥", "action": "open_hub", "payload": {"tab": "trends"}}
    if "party" in q and any(w in q for w in ("queue", "qr", "gast", "öffne", "zeig")):
        return {"reply": "Öffne die Familien-Party-Queue! 🎉", "action": "open_hub", "payload": {"tab": "party"}}
    if any(w in q for w in ("gesundheit", "status", "backup")):
        return {"reply": "Öffne den Mediathek-Status! 📊", "action": "open_hub", "payload": {"tab": "health"}}
    if any(w in q for w in ("zeig alben", "öffne alben", "meine alben")):
        return {"reply": "Hier sind deine Alben! 💿", "action": "navigate_library", "payload": {"tab": "albums"}}
    if any(w in q for w in ("zeig künstler", "öffne künstler", "meine künstler")):
        return {"reply": "Hier sind deine Künstler! 🎤", "action": "navigate_library", "payload": {"tab": "artists"}}
    if any(w in q for w in ("zeig playlist", "öffne playlist", "meine playlist")):
        return {"reply": "Hier sind deine Playlists! 🎶", "action": "navigate_library", "payload": {"tab": "playlists"}}
    if any(w in q for w in ("import", "cd rippen", "hochladen")):
        return {"reply": "Öffne CD & Import! 💿", "action": "navigate_route", "payload": {"route": "/import"}}

    # --- 5. Custom 24/7 Live Radios & Web Radio Stations (family-scoped) ---
    custom_radios = session.exec(
        select(CustomRadioStation).where(CustomRadioStation.family_id == fid)
    ).all()
    if "radio" in q or "sender" in q or any(cr.name.lower() in q for cr in custom_radios):
        for cr in custom_radios:
            if cr.name.lower() in q or _fuzzy_ratio(q_work, cr.name) >= 0.75:
                return {
                    "reply": f"Starte deinen 24/7-Sender «{cr.name}»! 📡",
                    "action": "play_custom_radio",
                    "payload": {
                        "id": cr.id,
                        "name": cr.name,
                        "description": cr.description,
                        "stream_path": f"/api/custom-radios/{cr.id}/stream.mp3?token={cr.stream_token}",
                    },
                }

    radios = session.exec(
        select(RadioStation).where(
            or_(RadioStation.family_id == None, RadioStation.family_id == fid)
        )
    ).all()
    if "radio" in q or any(r.name.lower() in q for r in radios):
        for r in radios:
            r_low = r.name.lower()
            words = [w for w in r_low.split() if len(w) >= 3]
            if r_low in q or (words and all(w in q for w in words[:2])):
                return {
                    "reply": f"Starte Webradio «{r.name}»! 📻",
                    "action": "play_radio",
                    "payload": {
                        "id": r.id,
                        "name": r.name,
                        "stream_url": r.stream_url,
                        "genre": r.genre,
                        "logo_url": r.logo_url,
                    },
                }
        if "radio" in q and not any(w in q for w in ("spiel", "suche")):
            return {"reply": "Öffne Webradio & Radio-Entdecker! 📻", "action": "navigate_section", "payload": {"section": "radio"}}

    # --- 6. Family-Scoped Library + User Preferences ---
    all_tracks = session.exec(select(Track).where(Track.family_id == fid)).all()
    if not all_tracks:
        return {
            "reply": "Deine Mediathek ist noch leer — importiere zuerst ein paar Songs oder CDs!",
            "action": "none",
            "suggestions": ["CD & Import öffnen"],
        }

    fav_ids = {
        f.track_id
        for f in session.exec(select(Favorite).where(Favorite.user_id == current_user.id)).all()
    }
    like_ids = fav_ids | {
        lk.track_id
        for lk in session.exec(select(TrackLike).where(TrackLike.user_id == current_user.id)).all()
    }
    dislike_ids = {
        dk.track_id
        for dk in session.exec(select(TrackDislike).where(TrackDislike.user_id == current_user.id)).all()
    }

    # --- 6a. Similar Vibe to Current Track (Camelot + BPM + Energy/Valence) ---
    if any(
        phrase in q
        for phrase in (
            "ähnlich",
            "aehnlich",
            "mehr davon",
            "mehr wie",
            "passend zum aktuellen",
            "gleicher vibe",
            "dieser vibe",
            "wie dieser song",
        )
    ):
        if current_track:
            candidates = [
                t for t in all_tracks
                if t.id != current_track.id and t.id not in dislike_ids and not t.exclude_from_shuffle
            ]
            if not candidates:
                candidates = [t for t in all_tracks if t.id != current_track.id]
            scored = [(_score_similar_track(current_track, c, like_ids), c) for c in candidates]
            scored.sort(key=lambda pair: pair[0], reverse=True)
            chosen = [c for _, c in scored[:20]]
            if chosen:
                verb = "In die Warteschlange gelegt" if queue_mode else "Harmonie-Mix gestartet"
                return _build_track_response(
                    reply=f"{verb}! {len(chosen)} Songs passend zu «{current_track.title}» — Start: {chosen[0].artist} – {chosen[0].title}. 🎚️",
                    tracks=chosen,
                    queue_mode=queue_mode,
                    suggestions=["Lieber etwas ruhiger", "Mehr Energie", "Starte 3D-Visualizer"],
                    suggested_playlist_name=f"Vibe wie {current_track.title}",
                )
        return {
            "reply": "Starte zuerst einen Song — dann mixe ich dir passende Tracks nach BPM, Tonart und Stimmung!",
            "action": "none",
            "suggestions": ["Spiel meine Favoriten", "Überrasch mich"],
        }

    # --- 6b. Playlist Playback ---
    accessible_playlists = session.exec(
        select(Playlist).where(
            Playlist.family_id == fid,
            or_(Playlist.user_id == current_user.id, Playlist.is_shared == True),
        )
    ).all()
    wants_playlist = "playlist" in q
    if accessible_playlists:
        pl_query = re.sub(r"\bplaylist\b", " ", q_work)
        pl_query = STOPWORDS_RE.sub(" ", pl_query)
        pl_query = re.sub(r"\s+", " ", pl_query).strip()
        best_pl = None
        best_pl_score = 0.0
        for pl in accessible_playlists:
            sc = _fuzzy_ratio(pl_query or q_work, pl.name)
            if pl.name.lower() in q_work:
                sc = max(sc, 0.96)
            if sc > best_pl_score:
                best_pl_score = sc
                best_pl = pl
        threshold = 0.62 if wants_playlist else 0.92
        if best_pl and best_pl_score >= threshold:
            pl_tracks = session.exec(
                select(Track)
                .join(PlaylistItem, PlaylistItem.track_id == Track.id)
                .where(PlaylistItem.playlist_id == best_pl.id, Track.family_id == fid)
                .order_by(PlaylistItem.position.asc())
            ).all()
            if pl_tracks:
                verb = "In die Warteschlange gelegt" if queue_mode else "Spiele Playlist"
                return _build_track_response(
                    reply=f"{verb} «{best_pl.name}» ({len(pl_tracks)} Songs) — Start: {pl_tracks[0].artist} – {pl_tracks[0].title}. 🎶",
                    tracks=pl_tracks[:40],
                    queue_mode=queue_mode,
                    suggestions=["Shuffle umschalten", "Ähnlicher Vibe"],
                )
            return {"reply": f"Die Playlist «{best_pl.name}» ist noch leer.", "action": "none"}

    # --- 6c. Favorites Playback ---
    if "favorit" in q or "lieblings" in q:
        fav_tracks = [t for t in all_tracks if t.id in fav_ids]
        if fav_tracks:
            chosen = _rank_and_pick(fav_tracks, like_ids, dislike_ids, limit=25, allow_disliked=True)
            verb = "Deine Favoriten in die Warteschlange gelegt" if queue_mode else f"Spiele {len(chosen)} deiner Favoriten"
            return _build_track_response(
                reply=f"{verb} — los geht’s mit {chosen[0].artist} – {chosen[0].title}! ❤️",
                tracks=chosen,
                queue_mode=queue_mode,
                suggestions=["Ähnlicher Vibe", "Shuffle umschalten"],
                suggested_playlist_name="Meine Favoriten Mix",
            )
        return {
            "reply": "Du hast noch keine Favoriten geherzt — tippe einfach auf ❤️ bei deinen Lieblingssongs!",
            "action": "none",
            "suggestions": ["Überrasch mich"],
        }

    # --- 6d. Compound Facet Filtering + Local Multi-Turn Refinement ---
    work = q_work
    prev = payload.last_filters if isinstance(payload.last_filters, dict) else {}

    # Detect local follow-up refinements ("Lieber etwas ruhiger", "Mehr Energie", "Lieber 90er", "Ohne ...")
    is_calmer_followup = any(
        p in q for p in ("lieber etwas ruhiger", "etwas ruhiger", "ruhiger", "langsamer", "entspannter", "chilliger")
    )
    is_energy_followup = any(
        p in q for p in ("mehr energie", "etwas schneller", "schneller", "fetziger", "tanzbarer", "mehr power", "aufgeweckter")
    )
    is_explicit_refinement = bool(prev) and (
        is_calmer_followup
        or is_energy_followup
        or q.startswith(("lieber ", "aber ", "ohne ", "noch "))
    )

    # Exclusion: "ohne <term>"
    exclude_term: Optional[str] = None
    excl_match = re.search(r"\bohne\s+([a-z0-9äöüß\-\s]{2,30})$", work)
    if excl_match:
        exclude_term = excl_match.group(1).strip()
        work = work[: excl_match.start()].strip()

    # Decade: 60er..2020er or 80s..2020s
    decade_start: Optional[int] = None
    decade_label: Optional[str] = None
    decade_match = re.search(r"\b(60|70|80|90|2000|2010|2020)(?:er|s)\b", work)
    if decade_match:
        dec = int(decade_match.group(1))
        decade_start = 1900 + dec if dec < 100 else dec
        decade_label = f"{decade_match.group(1)}er"
        work = (work[: decade_match.start()] + " " + work[decade_match.end() :]).strip()

    # Explicit BPM range: "über 120 bpm", "unter 100 bpm"
    min_bpm: Optional[float] = None
    max_bpm: Optional[float] = None
    bpm_over = re.search(r"(?:über|ueber|ab|mindestens|>)\s*(\d{2,3})\s*bpm", work)
    if bpm_over:
        min_bpm = float(bpm_over.group(1))
        work = (work[: bpm_over.start()] + " " + work[bpm_over.end() :]).strip()
    bpm_under = re.search(r"(?:unter|bis|maximal|<)\s*(\d{2,3})\s*bpm", work)
    if bpm_under:
        max_bpm = float(bpm_under.group(1))
        work = (work[: bpm_under.start()] + " " + work[bpm_under.end() :]).strip()

    # Mood detection
    mood_target: Optional[str] = None
    mood_min_bpm: Optional[float] = None
    mood_max_bpm: Optional[float] = None
    if is_calmer_followup:
        mood_target = "Entspannt"
        mood_max_bpm = 110.0
        for p in ("lieber etwas ruhiger", "etwas ruhiger", "ruhiger", "langsamer", "entspannter", "chilliger"):
            work = work.replace(p, " ")
    elif is_energy_followup:
        mood_target = "Energiegeladen"
        mood_min_bpm = 120.0
        for p in ("mehr energie", "etwas schneller", "schneller", "fetziger", "tanzbarer", "mehr power", "aufgeweckter"):
            work = work.replace(p, " ")
    else:
        for kws, m_label, m_min, m_max in MOOD_RULES:
            matched_kw = next((kw for kw in kws if kw in work), None)
            if matched_kw:
                mood_target = m_label
                mood_min_bpm = m_min
                mood_max_bpm = m_max
                work = work.replace(matched_kw, " ").strip()
                break

    # Remaining free-text search term (artist / title / album / genre / tags)
    work = re.sub(r"\b(lieber|aber|etwas|noch|mehr|aus|den)\b", " ", work) if is_explicit_refinement else work
    cleaned = STOPWORDS_RE.sub(" ", work)
    cleaned = re.sub(r"[^\w\säöüß\-&']", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()

    # Merge with previous turn's filters when refining locally
    if is_explicit_refinement:
        if decade_start is None and prev.get("decade"):
            decade_start = int(prev["decade"])
            decade_label = f"{decade_start % 100 if decade_start < 2000 else decade_start}er"
        if not cleaned and prev.get("search_term"):
            cleaned = str(prev["search_term"])
        if not exclude_term and prev.get("exclude_term"):
            exclude_term = str(prev["exclude_term"])
        if not mood_target and not is_calmer_followup and not is_energy_followup and prev.get("mood"):
            mood_target = str(prev["mood"])

    has_facets = any([decade_start, mood_target, min_bpm is not None, max_bpm is not None, bool(cleaned), bool(exclude_term and is_explicit_refinement)])

    if has_facets:
        filtered = list(all_tracks)

        if exclude_term:
            ex_norm = _normalize_text(exclude_term)
            filtered = [
                t for t in filtered
                if ex_norm not in _normalize_text(f"{t.artist} {t.title} {t.album} {t.genre or ''} {t.tags or ''}")
            ]

        if decade_start is not None:
            dec_matches = [t for t in filtered if t.release_year and decade_start <= t.release_year <= decade_start + 9]
            if dec_matches:
                filtered = dec_matches

        if min_bpm is not None:
            bpm_matches = [t for t in filtered if (t.bpm or 0) >= min_bpm]
            if bpm_matches:
                filtered = bpm_matches
        if max_bpm is not None:
            bpm_matches = [t for t in filtered if t.bpm and t.bpm <= max_bpm]
            if bpm_matches:
                filtered = bpm_matches

        if mood_target:
            mood_matches = [t for t in filtered if (t.mood_label or "") == mood_target]
            if not mood_matches and mood_min_bpm is not None:
                mood_matches = [t for t in filtered if (t.bpm or 0) >= mood_min_bpm]
            if not mood_matches and mood_max_bpm is not None:
                mood_matches = [t for t in filtered if t.bpm and t.bpm <= mood_max_bpm]
            if mood_matches:
                filtered = mood_matches
            elif not (decade_start or cleaned or min_bpm or max_bpm):
                filtered = []

        # Text / fuzzy search on remaining cleaned term
        disambig_chips: List[str] = []
        if cleaned:
            c_norm = _normalize_text(cleaned)
            exact_matches = [
                t
                for t in filtered
                if c_norm in _normalize_text(t.artist or "")
                or c_norm in _normalize_text(t.title or "")
                or c_norm in _normalize_text(t.album or "")
                or c_norm in _normalize_text(t.genre or "")
                or c_norm in _normalize_text(t.tags or "")
            ]
            if exact_matches:
                filtered = exact_matches
            else:
                # Fuzzy fallback (typo-tolerant)
                fuzzy_scored: List[Tuple[float, Track]] = []
                for t in filtered:
                    best = max(
                        _fuzzy_ratio(cleaned, t.artist or ""),
                        _fuzzy_ratio(cleaned, t.title or ""),
                        _fuzzy_ratio(cleaned, t.album or ""),
                        _fuzzy_ratio(cleaned, t.genre or ""),
                    )
                    if best >= 0.72:
                        fuzzy_scored.append((best, t))
                fuzzy_scored.sort(key=lambda pair: pair[0], reverse=True)
                filtered = [t for _, t in fuzzy_scored]

            # Build disambiguation chips if multiple artists matched
            distinct_artists = list(dict.fromkeys(t.artist for t in filtered if t.artist))
            if len(distinct_artists) >= 2:
                disambig_chips = [f"Spiel {a}" for a in distinct_artists[:2]]

        if filtered:
            chosen = _rank_and_pick(filtered, like_ids, dislike_ids, limit=25)
            label_parts = [p for p in [mood_target, decade_label, cleaned.title() if cleaned else None] if p]
            if min_bpm:
                label_parts.append(f">{int(min_bpm)} BPM")
            if max_bpm:
                label_parts.append(f"<{int(max_bpm)} BPM")
            mix_label = " · ".join(label_parts) or "DJ Allegra Mix"
            verb = "In die Warteschlange gelegt" if queue_mode else ("Mix verfeinert! Spiele" if is_explicit_refinement else "Perfekt! Spiele")
            followups = disambig_chips + (
                ["Mehr Energie", "Ähnlicher Vibe"]
                if mood_target == "Entspannt"
                else ["Lieber etwas ruhiger", "Ähnlicher Vibe"]
            )
            active_filters = {
                "decade": decade_start,
                "mood": mood_target,
                "min_bpm": min_bpm,
                "max_bpm": max_bpm,
                "search_term": cleaned or None,
                "exclude_term": exclude_term,
            }
            return _build_track_response(
                reply=f"{verb} {len(chosen)} Songs für «{mix_label}» — Start: {chosen[0].artist} – {chosen[0].title}. 🎧",
                tracks=chosen,
                queue_mode=queue_mode,
                suggestions=followups[:3],
                suggested_playlist_name=f"DJ Allegra: {mix_label}",
                active_filters=active_filters,
            )

    # --- 6e. Surprise Mix Fallback ---
    if any(w in q for w in ("spiel", "musik", "überrasch", "ueberrasch", "zufall", "irgendwas", "play")):
        pool = [t for t in all_tracks if not t.exclude_from_shuffle] or all_tracks
        chosen = _rank_and_pick(pool, like_ids, dislike_ids, limit=25)
        verb = "Überraschungs-Mix in die Warteschlange gelegt" if queue_mode else "Überraschungs-Mix gestartet"
        return _build_track_response(
            reply=f"{verb}! Erstes Lied: {chosen[0].artist} – {chosen[0].title}. 🎲",
            tracks=chosen,
            queue_mode=queue_mode,
            suggestions=["Ähnlicher Vibe", "Spiel etwas Entspanntes", "Starte die Jukebox"],
            suggested_playlist_name="DJ Allegra Überraschungs-Mix",
        )

    # --- 7. Optional Hybrid LLM Fallback (opt-in via Mia Settings or MIA_LLM_BASE_URL) ---
    from app.auth import is_superadmin

    genres = sorted({t.genre for t in all_tracks if t.genre})
    pl_names = [p.name for p in accessible_playlists]
    llm_plan = _extract_llm_fallback(
        raw,
        payload.history,
        current_track,
        genres,
        pl_names,
        llm_config=payload.llm_config,
        allow_local_ollama=is_superadmin(current_user),
    )
    if llm_plan:
        intent = llm_plan.get("intent") or "none"
        llm_reply = llm_plan.get("reply") or "Hier ist meine Auswahl für dich!"
        llm_suggestions = [str(s) for s in (llm_plan.get("suggestions") or [])[:3]]

        if intent == "similar_current" and current_track:
            candidates = [t for t in all_tracks if t.id != current_track.id and t.id not in dislike_ids]
            scored = [(_score_similar_track(current_track, c, like_ids), c) for c in candidates]
            scored.sort(key=lambda pair: pair[0], reverse=True)
            chosen = [c for _, c in scored[:20]]
            if chosen:
                return _build_track_response(
                    reply=llm_reply,
                    tracks=chosen,
                    queue_mode=queue_mode,
                    suggestions=llm_suggestions,
                    suggested_playlist_name=f"DJ Allegra KI: {current_track.title}",
                    llm_used=True,
                )

        if intent == "filter_tracks":
            pool = list(all_tracks)
            if llm_plan.get("mood"):
                m = [t for t in pool if (t.mood_label or "") == llm_plan["mood"]]
                if m:
                    pool = m
            if llm_plan.get("decade"):
                dec = int(llm_plan["decade"])
                d = [t for t in pool if t.release_year and dec <= t.release_year <= dec + 9]
                if d:
                    pool = d
            if llm_plan.get("min_bpm"):
                b = [t for t in pool if (t.bpm or 0) >= float(llm_plan["min_bpm"])]
                if b:
                    pool = b
            if llm_plan.get("max_bpm"):
                b = [t for t in pool if t.bpm and t.bpm <= float(llm_plan["max_bpm"])]
                if b:
                    pool = b
            if llm_plan.get("search_term"):
                st = _normalize_text(str(llm_plan["search_term"]))
                s = [t for t in pool if st in _normalize_text(f"{t.artist} {t.title} {t.album} {t.genre or ''}")]
                if s:
                    pool = s
            chosen = _rank_and_pick(pool, like_ids, dislike_ids, limit=25)
            if chosen:
                return _build_track_response(
                    reply=llm_reply,
                    tracks=chosen,
                    queue_mode=queue_mode,
                    suggestions=llm_suggestions,
                    suggested_playlist_name="DJ Allegra KI-Mix",
                    llm_used=True,
                )

        if intent == "surprise":
            chosen = _rank_and_pick(all_tracks, like_ids, dislike_ids, limit=25)
            if chosen:
                return _build_track_response(
                    reply=llm_reply,
                    tracks=chosen,
                    queue_mode=queue_mode,
                    suggestions=llm_suggestions,
                    suggested_playlist_name="DJ Allegra KI-Überraschung",
                    llm_used=True,
                )

        return {
            "reply": llm_reply,
            "action": "none",
            "suggestions": llm_suggestions,
            "llm_used": True,
        }

    return {
        "reply": f"Ich habe zu «{raw}» leider nichts Passendes gefunden. Probier z. B. «Entspannte 80er», «Ähnlicher Vibe», «Was läuft gerade?» oder «Wechsle auf Wurlitzer»!",
        "action": "none",
        "suggestions": ["Entspannte 80er", "Was läuft gerade?", "Überrasch mich"],
    }
