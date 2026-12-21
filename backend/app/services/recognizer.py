import os
import uuid
import shutil
import asyncio
import tempfile
import subprocess
import requests
from pathlib import Path
from typing import Optional, Dict, Any

def _is_shazam_enabled() -> bool:
    return (os.getenv("ENABLE_SHAZAM_RECOGNITION", "true") or "true").strip().lower() not in ("0", "false", "no", "off")


async def recognize_with_shazam(file_path: str) -> Optional[Dict[str, Any]]:
    """Recognizes track audio using Shazam (shazamio) spectrogram engine."""
    if not _is_shazam_enabled():
        return None
    if not file_path or not os.path.exists(file_path):
        return None

    temp_wav: Optional[Path] = None
    target_path = file_path

    try:
        # On macOS without ffmpeg, shazamio cannot decode .m4a/.mp4 directly;
        # transcode a short/full WAV via native afconvert so Shazam works reliably.
        ext = os.path.splitext(file_path)[1].lower()
        if ext in (".m4a", ".mp4", ".aac", ".flac", ".aiff", ".aif") and not shutil.which("ffmpeg") and shutil.which("afconvert"):
            fd, tmp_name = tempfile.mkstemp(suffix=".wav")
            os.close(fd)
            temp_wav = Path(tmp_name)
            res_conv = subprocess.run(
                ["afconvert", "-f", "WAVE", "-d", "LEI16@44100", file_path, str(temp_wav)],
                capture_output=True,
                timeout=30,
            )
            if res_conv.returncode == 0 and temp_wav.exists() and temp_wav.stat().st_size > 1000:
                target_path = str(temp_wav)

        from shazamio import Shazam
        shazam = Shazam()
        res = await shazam.recognize(target_path)

        if not res or not isinstance(res, dict):
            return None

        track = res.get("track")
        if not track or not isinstance(track, dict):
            return None

        title = track.get("title")
        artist = track.get("subtitle")

        if not title or not artist:
            return None

        # Extract Album name if present in sections metadata
        album = "Single"
        sections = track.get("sections", [])
        if sections and isinstance(sections, list):
            for sec in sections:
                if sec.get("type") == "SONG":
                    metadata = sec.get("metadata", [])
                    for item in metadata:
                        if item.get("title", "").lower() == "album":
                            album = item.get("text", album)
                            break

        # Extract High-Res Cover Art URL
        images = track.get("images", {})
        cover_url = images.get("coverarthttp") or images.get("coverart") or images.get("background")

        return {
            "found": True,
            "title": title,
            "artist": artist,
            "album": album,
            "cover_url": cover_url,
            "source": "shazam",
            "confidence": "high"
        }

    except Exception as e:
        print(f"Shazam recognition warning for {file_path}: {e}")
        return None
    finally:
        if temp_wav and temp_wav.exists():
            try:
                temp_wav.unlink()
            except Exception:
                pass
