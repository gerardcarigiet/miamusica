import os
import re
import unicodedata
from difflib import SequenceMatcher
from pathlib import Path
from typing import Optional, Dict, Any, Tuple
import mutagen
from sqlmodel import Session, select
from app.database import AUDIO_DIR
from app.models import Track

LOSSLESS_FORMATS = {"flac", "wav", "alac", "aiff", "aif"}

# Codec efficiency multiplier for lossy formats (relative to MP3 = 1.0)
CODEC_EFFICIENCY = {
    "opus": 1.35,
    "webm": 1.25,
    "m4a": 1.15,
    "mp4": 1.15,
    "aac": 1.15,
    "ogg": 1.15,
    "mp3": 1.0,
}

# Minimum score difference required to consider a new version strictly better
UPGRADE_THRESHOLD = 15.0


def normalize_text(text: Optional[str]) -> str:
    """Normalize title or artist for reliable duplicate comparison."""
    if not text:
        return ""
    s = unicodedata.normalize("NFKD", text)
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = s.lower().strip()
    # Remove common parenthetical/bracketed edition tags like (Remastered 2011), [Official Video]
    s = re.sub(r"[\(\[][^)\]]*(remaster|official|video|audio|lyric|hd|hq|radio edit|album version|explicit|clean)[^)\]]*[\)\]]", " ", s)
    # Normalize feat. / ft. / & / and
    s = re.sub(r"\b(feat\.?|ft\.?|featuring)\b", " ", s)
    s = s.replace("&", " and ")
    # Keep alphanumeric and spaces only
    s = re.sub(r"[^a-z0-9\s]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def _is_similar(a: str, b: str, threshold: float = 0.88) -> bool:
    if not a or not b:
        return False
    if a == b:
        return True
    return SequenceMatcher(None, a, b).ratio() >= threshold


def resolve_track_file_path(file_path: Optional[str]) -> Optional[Path]:
    if not file_path:
        return None
    p = Path(file_path)
    if p.exists():
        return p
    alt = AUDIO_DIR / os.path.basename(file_path)
    if alt.exists():
        return alt
    return None


def analyze_audio_quality(file_path: Optional[str], file_format: Optional[str] = None) -> Dict[str, Any]:
    """
    Inspect an audio file with mutagen and return a comparable quality profile.
    Lossless formats always score >= 1000.
    Lossy formats score by effective bitrate (kbps * codec efficiency), typically 64..400.
    """
    fmt = (file_format or "").lower().lstrip(".")
    resolved = resolve_track_file_path(file_path)
    if not fmt and resolved:
        fmt = resolved.suffix.lower().lstrip(".")
    if not fmt:
        fmt = "mp3"

    bitrate_kbps = 0
    sample_rate = 44100
    bits_per_sample = 16
    is_lossless = fmt in LOSSLESS_FORMATS

    if resolved and resolved.exists():
        try:
            audio = mutagen.File(str(resolved))
            if audio and audio.info:
                info = audio.info
                raw_bitrate = getattr(info, "bitrate", 0) or 0
                if raw_bitrate > 0:
                    bitrate_kbps = int(round(raw_bitrate / 1000.0))
                sr = getattr(info, "sample_rate", 0) or 0
                if sr > 0:
                    sample_rate = int(sr)
                bps = getattr(info, "bits_per_sample", 0) or 0
                if bps > 0:
                    bits_per_sample = int(bps)

                # Detect ALAC inside M4A container
                codec = str(getattr(info, "codec", "") or "").lower()
                if "alac" in codec or "flac" in codec:
                    is_lossless = True
        except Exception as e:
            print(f"Could not inspect audio quality for {resolved}: {e}")

    if is_lossless:
        # e.g. 16-bit 44.1kHz -> 1204.1; 24-bit 96kHz -> 1336.0
        score = 1000.0 + (bits_per_sample * 10.0) + (sample_rate / 1000.0)
        label_fmt = fmt.upper()
        if bitrate_kbps > 0:
            label = f"{label_fmt} (Verlustfrei, {bitrate_kbps} kbps)"
        else:
            label = f"{label_fmt} (Verlustfrei)"
    else:
        if bitrate_kbps <= 0:
            # Conservative default if bitrate header is missing
            bitrate_kbps = 192 if fmt in ("m4a", "mp3", "ogg", "opus") else 128
        efficiency = CODEC_EFFICIENCY.get(fmt, 1.0)
        score = round(bitrate_kbps * efficiency, 1)
        label = f"{fmt.upper()} ({bitrate_kbps} kbps)"

    return {
        "format": fmt,
        "is_lossless": is_lossless,
        "bitrate_kbps": bitrate_kbps,
        "sample_rate": sample_rate,
        "bits_per_sample": bits_per_sample,
        "score": round(score, 1),
        "label": label,
    }


def estimate_target_format_quality(target_format: str) -> Dict[str, Any]:
    """Return expected quality profile for a planned CD rip format."""
    fmt = target_format.lower().lstrip(".")
    if fmt == "flac":
        return {
            "format": "flac",
            "is_lossless": True,
            "bitrate_kbps": 900,
            "sample_rate": 44100,
            "bits_per_sample": 16,
            "score": 1204.1,
            "label": "FLAC (Verlustfrei)",
        }
    if fmt == "wav":
        return {
            "format": "wav",
            "is_lossless": True,
            "bitrate_kbps": 1411,
            "sample_rate": 44100,
            "bits_per_sample": 16,
            "score": 1204.1,
            "label": "WAV (Verlustfrei)",
        }
    if fmt == "mp3":
        return {
            "format": "mp3",
            "is_lossless": False,
            "bitrate_kbps": 320,
            "sample_rate": 44100,
            "bits_per_sample": 16,
            "score": 320.0,
            "label": "MP3 (320 kbps)",
        }
    # Default: M4A AAC 256 kbps
    return {
        "format": "m4a",
        "is_lossless": False,
        "bitrate_kbps": 256,
        "sample_rate": 44100,
        "bits_per_sample": 16,
        "score": round(256 * CODEC_EFFICIENCY["m4a"], 1),  # 294.4
        "label": "M4A (256 kbps)",
    }


def is_quality_better(new_quality: Dict[str, Any], existing_quality: Dict[str, Any]) -> bool:
    """Return True only if new_quality is meaningfully better than existing_quality."""
    if new_quality["is_lossless"] and not existing_quality["is_lossless"]:
        return True
    if not new_quality["is_lossless"] and existing_quality["is_lossless"]:
        return False
    return (new_quality["score"] - existing_quality["score"]) > UPGRADE_THRESHOLD


def find_best_existing_track(
    session: Session,
    title: str,
    artist: Optional[str],
    family_id: Optional[int] = None,
) -> Optional[Tuple[Track, Dict[str, Any]]]:
    """
    Search the library for a track matching title & artist (scoped to family_id when provided).
    If multiple duplicates exist, returns the one with the highest audio quality.
    """
    norm_title = normalize_text(title)
    norm_artist = normalize_text(artist)

    if not norm_title:
        return None

    # Ignore generic untitled CD track names like "Track 01" / "1 Audio Track"
    if re.match(r"^(track|titel)\s*\d+$", norm_title) or re.match(r"^\d+\s+audio\s+track$", norm_title):
        return None

    artist_known = bool(norm_artist) and norm_artist not in ("unknown artist", "unbekannter kunstler", "various artists")

    stmt = select(Track)
    if family_id is not None:
        stmt = stmt.where(Track.family_id == family_id)
    all_tracks = session.exec(stmt).all()
    best_match: Optional[Tuple[Track, Dict[str, Any]]] = None

    for tr in all_tracks:
        tr_title = normalize_text(tr.title)
        if not _is_similar(norm_title, tr_title):
            continue

        if artist_known:
            tr_artist = normalize_text(tr.artist)
            if not _is_similar(norm_artist, tr_artist):
                continue

        q = analyze_audio_quality(tr.file_path, tr.file_format)
        if best_match is None or q["score"] > best_match[1]["score"]:
            best_match = (tr, q)

    return best_match


def upgrade_existing_track_in_place(
    session: Session,
    existing_track: Track,
    new_file_path: str,
    new_file_format: str,
    new_duration: float,
    new_cover_path: Optional[str] = None,
    new_album: Optional[str] = None,
    new_genre: Optional[str] = None,
) -> Track:
    """
    Replace an existing track's audio file with a higher-quality version while preserving
    its ID, play_count, favorites, and playlist memberships.
    """
    old_path = resolve_track_file_path(existing_track.file_path)

    existing_track.file_path = new_file_path
    existing_track.file_format = new_file_format
    if new_duration and new_duration > 0:
        existing_track.duration = new_duration
    if new_cover_path and not existing_track.cover_path:
        existing_track.cover_path = new_cover_path
    if new_album and (not existing_track.album or existing_track.album in ("Unknown Album", "Web Download")):
        existing_track.album = new_album
    if new_genre and new_genre != "Unbekannt" and (not existing_track.genre or existing_track.genre == "Unbekannt"):
        existing_track.genre = new_genre

    session.add(existing_track)
    session.commit()
    session.refresh(existing_track)

    # Remove old lower-quality audio file from disk if different
    if old_path and old_path.exists() and str(old_path.resolve()) != str(Path(new_file_path).resolve()):
        try:
            old_path.unlink()
        except Exception as e:
            print(f"Could not delete superseded audio file {old_path}: {e}")

    return existing_track
