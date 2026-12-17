import os
import re
import uuid
import base64
import hashlib
import shutil
import platform
import subprocess
from pathlib import Path
from typing import List, Optional, Dict, Any, Tuple
import requests
import mutagen
from mutagen.aiff import AIFF

MUSICBRAINZ_USER_AGENT = f"MiaMusica/1.0 ({os.getenv('APP_DOMAIN') or 'selfhosted'})"


def get_available_encoders() -> Dict[str, Any]:
    """Return available audio encoders and supported output formats."""
    has_afconvert = shutil.which("afconvert") is not None
    has_ffmpeg = shutil.which("ffmpeg") is not None

    formats = []
    if has_afconvert or has_ffmpeg:
        formats.append({
            "id": "m4a",
            "label": "M4A (AAC 256 kbps)",
            "description": "Beste Kompatibilität & kleine Dateigrösse",
        })
        formats.append({
            "id": "flac",
            "label": "FLAC (Verlustfrei)",
            "description": "Original-CD-Qualität ohne Qualitätsverlust",
        })
    if has_ffmpeg:
        formats.append({
            "id": "mp3",
            "label": "MP3 (320 kbps)",
            "description": "Universelles MP3-Format (höchste Qualität)",
        })
    if not formats:
        formats.append({
            "id": "wav",
            "label": "WAV (Unkomprimiert)",
            "description": "Fallback ohne Encoder",
        })

    return {
        "has_afconvert": has_afconvert,
        "has_ffmpeg": has_ffmpeg,
        "formats": formats,
    }


def compute_musicbrainz_discid(first_track: int, last_track: int, leadout_sector: int, track_offsets: List[int]) -> str:
    """
    Compute standard MusicBrainz DiscID from CD TOC offsets.
    All offsets must include the standard 150-frame (2-second) lead-in offset.
    """
    sha = hashlib.sha1()
    sha.update(f"{first_track:02X}".encode("ascii"))
    sha.update(f"{last_track:02X}".encode("ascii"))
    sha.update(f"{leadout_sector:08X}".encode("ascii"))

    for i in range(99):
        offset = track_offsets[i] if i < len(track_offsets) else 0
        sha.update(f"{offset:08X}".encode("ascii"))

    digest = sha.digest()
    b64 = base64.b64encode(digest).decode("ascii")
    # MusicBrainz replaces +, /, = with ., _, -
    return b64.replace("+", ".").replace("/", "_").replace("=", "-")


def parse_drutil_toc(toc_output: str) -> Optional[Tuple[int, int, int, List[int]]]:
    """
    Parse macOS `drutil toc` output to extract (first_track, last_track, leadout_sector, track_offsets).
    """
    if not toc_output:
        return None

    tracks: List[Tuple[int, int]] = []
    leadout_sector: Optional[int] = None

    # Typical `drutil toc` lines:
    #   1:  00:02.00  LBA:        0  ...
    #   2:  04:15.32  LBA:    19007  ...
    # Lead-out: 45:12.10  LBA:   203260
    # Or MSF without LBA:
    #   Track  1:  00:02.00
    for line in toc_output.splitlines():
        line_stripped = line.strip()
        if not line_stripped:
            continue

        # Check lead-out line
        if re.search(r"lead[\s-]*out", line_stripped, re.IGNORECASE):
            lba_match = re.search(r"LBA[:\s]+(\d+)", line_stripped, re.IGNORECASE)
            if lba_match:
                leadout_sector = int(lba_match.group(1)) + 150
                continue
            msf_match = re.search(r"(\d{2}):(\d{2})[.:](\d{2})", line_stripped)
            if msf_match:
                m, s, f = map(int, msf_match.groups())
                leadout_sector = (m * 60 + s) * 75 + f
                continue

        # Check track lines
        track_match = re.match(r"^(?:Track\s+)?(\d+)\s*[:.]", line_stripped, re.IGNORECASE)
        if track_match:
            track_num = int(track_match.group(1))
            if 1 <= track_num <= 99:
                lba_match = re.search(r"LBA[:\s]+(\d+)", line_stripped, re.IGNORECASE)
                if lba_match:
                    tracks.append((track_num, int(lba_match.group(1)) + 150))
                    continue
                msf_match = re.search(r"(\d{2}):(\d{2})[.:](\d{2})", line_stripped)
                if msf_match:
                    m, s, f = map(int, msf_match.groups())
                    tracks.append((track_num, (m * 60 + s) * 75 + f))
                    continue

    if not tracks or leadout_sector is None:
        return None

    tracks.sort(key=lambda x: x[0])
    first_track = tracks[0][0]
    last_track = tracks[-1][0]
    offsets = [t[1] for t in tracks]
    return first_track, last_track, leadout_sector, offsets


def read_macos_cd_discid() -> Optional[str]:
    """Try to read the CD TOC via `drutil toc` on macOS and compute its MusicBrainz DiscID."""
    if platform.system() != "Darwin" or not shutil.which("drutil"):
        return None
    try:
        res = subprocess.run(
            ["drutil", "toc"],
            capture_output=True,
            text=True,
            timeout=6,
        )
        if res.returncode != 0:
            return None
        parsed = parse_drutil_toc(res.stdout)
        if not parsed:
            return None
        first_track, last_track, leadout_sector, offsets = parsed
        return compute_musicbrainz_discid(first_track, last_track, leadout_sector, offsets)
    except Exception as e:
        print(f"Could not read CD TOC via drutil: {e}")
        return None


def lookup_musicbrainz_by_discid(discid: str) -> Optional[Dict[str, Any]]:
    """Query MusicBrainz API for album & track metadata by DiscID, plus Cover Art Archive URL."""
    if not discid:
        return None
    try:
        url = f"https://musicbrainz.org/ws/2/discid/{discid}?inc=recordings+artist-credits&fmt=json"
        res = requests.get(
            url,
            headers={"User-Agent": MUSICBRAINZ_USER_AGENT},
            timeout=8,
        )
        if res.status_code != 200:
            return None

        data = res.json()
        releases = data.get("releases", [])
        if not releases:
            return None

        release = releases[0]
        release_id = release.get("id")
        album_title = release.get("title", "Audio CD")
        date_str = release.get("date", "")
        year = date_str[:4] if date_str else ""

        artist_credits = release.get("artist-credit", [])
        album_artist = "".join(
            (ac.get("name") or ac.get("artist", {}).get("name", "")) + ac.get("joinphrase", "")
            for ac in artist_credits
        ).strip() or "Unknown Artist"

        track_map: Dict[int, Dict[str, Any]] = {}
        media_list = release.get("media", [])
        selected_media = None
        for m in media_list:
            discs = m.get("discs", [])
            if any(d.get("id") == discid for d in discs):
                selected_media = m
                break
        if not selected_media and media_list:
            selected_media = media_list[0]

        if selected_media:
            for idx, tr in enumerate(selected_media.get("tracks", []), start=1):
                pos = int(tr.get("position") or idx)
                rec = tr.get("recording", {})
                t_title = tr.get("title") or rec.get("title") or f"Track {pos}"
                t_credits = tr.get("artist-credit") or rec.get("artist-credit") or []
                t_artist = "".join(
                    (ac.get("name") or ac.get("artist", {}).get("name", "")) + ac.get("joinphrase", "")
                    for ac in t_credits
                ).strip() or album_artist
                t_len_ms = tr.get("length") or rec.get("length") or 0
                track_map[pos] = {
                    "title": t_title,
                    "artist": t_artist,
                    "duration": round(t_len_ms / 1000.0, 2) if t_len_ms else 0.0,
                }

        cover_url = None
        if release_id:
            try:
                caa_url = f"https://coverartarchive.org/release/{release_id}/front-500"
                head_res = requests.head(caa_url, allow_redirects=True, timeout=5)
                if head_res.status_code == 200:
                    cover_url = caa_url
            except Exception:
                pass

        return {
            "discid": discid,
            "release_id": release_id,
            "album": album_title,
            "artist": album_artist,
            "year": year,
            "cover_url": cover_url,
            "tracks": track_map,
        }
    except Exception as e:
        print(f"MusicBrainz DiscID lookup failed for {discid}: {e}")
        return None


def _extract_track_number(filename: str, fallback: int) -> int:
    match = re.match(r"^(\d+)", filename.strip())
    if match:
        return int(match.group(1))
    return fallback


def _get_aiff_duration(file_path: Path) -> float:
    """Read duration of an AIFF file without loading the full audio payload."""
    try:
        audio = AIFF(str(file_path))
        if audio and audio.info:
            return round(float(audio.info.length), 2)
    except Exception:
        pass
    try:
        audio = mutagen.File(str(file_path))
        if audio and audio.info:
            return round(float(audio.info.length), 2)
    except Exception:
        pass
    return 0.0


def _list_audio_files_in_volume(vol_path: Path) -> List[Path]:
    """Return sorted list of .aiff / .aif / .wav files in a mounted CD volume."""
    try:
        entries = list(vol_path.iterdir())
    except PermissionError:
        return []
    except Exception:
        return []

    audio_files = [
        p for p in entries
        if p.is_file()
        and not p.name.startswith("._")
        and p.suffix.lower() in (".aiff", ".aif")
    ]
    audio_files.sort(key=lambda p: (_extract_track_number(p.name, 9999), p.name.lower()))
    return audio_files


def detect_audio_cds(lookup_metadata: bool = True) -> List[Dict[str, Any]]:
    """
    Detect mounted Audio CDs on macOS (/Volumes/*) or Linux (/run/user/*/gvfs/cdda* or /media/*).
    Returns a list of detected discs with their tracks and optional MusicBrainz metadata.
    """
    candidate_dirs: List[Path] = []
    system = platform.system()

    if system == "Darwin":
        volumes_root = Path("/Volumes")
        try:
            if volumes_root.exists():
                for entry in volumes_root.iterdir():
                    if entry.is_dir() and not entry.is_symlink():
                        candidate_dirs.append(entry)
        except Exception as e:
            print(f"Cannot scan /Volumes: {e}")
    else:
        for base in [Path("/media"), Path("/mnt")]:
            try:
                if base.exists():
                    for entry in base.iterdir():
                        if entry.is_dir():
                            candidate_dirs.append(entry)
            except Exception:
                pass

    discs: List[Dict[str, Any]] = []
    discid = read_macos_cd_discid() if (lookup_metadata and system == "Darwin") else None
    mb_info = lookup_musicbrainz_by_discid(discid) if discid else None

    for vol in candidate_dirs:
        audio_files = _list_audio_files_in_volume(vol)
        if not audio_files:
            continue

        album_name = vol.name
        album_artist = "Unknown Artist"
        cover_url = None
        year = ""
        mb_tracks: Dict[int, Dict[str, Any]] = {}

        if mb_info and len(discs) == 0:
            album_name = mb_info.get("album") or album_name
            album_artist = mb_info.get("artist") or album_artist
            cover_url = mb_info.get("cover_url")
            year = mb_info.get("year", "")
            mb_tracks = mb_info.get("tracks", {})

        tracks_data = []
        for idx, fpath in enumerate(audio_files, start=1):
            track_num = _extract_track_number(fpath.name, idx)
            default_title = os.path.splitext(fpath.name)[0]
            # Clean default macOS names like "1 Audio Track"
            if re.match(r"^\d+\s+Audio\s+Track$", default_title, re.IGNORECASE):
                default_title = f"Track {track_num:02d}"

            mb_track = mb_tracks.get(track_num, {})
            duration = _get_aiff_duration(fpath) or mb_track.get("duration", 0.0)

            tracks_data.append({
                "track_number": track_num,
                "filename": fpath.name,
                "source_path": str(fpath),
                "title": mb_track.get("title") or default_title,
                "artist": mb_track.get("artist") or album_artist,
                "duration": duration,
            })

        discs.append({
            "volume_name": vol.name,
            "mount_path": str(vol),
            "discid": discid if len(discs) == 0 else None,
            "metadata_matched": bool(mb_info and len(discs) == 0),
            "album": album_name,
            "artist": album_artist,
            "year": year,
            "genre": "Unbekannt",
            "cover_url": cover_url,
            "track_count": len(tracks_data),
            "tracks": tracks_data,
        })

    return discs


def convert_audio_file(input_path: Path, output_path: Path, target_format: str) -> str:
    """
    Convert an audio file (e.g. .aiff from Audio CD) into target_format ('m4a', 'flac', 'mp3', 'wav').
    Uses macOS native `afconvert` or `ffmpeg`.
    Returns the actual file extension written.
    """
    fmt = target_format.lower().lstrip(".")
    has_afconvert = shutil.which("afconvert") is not None
    has_ffmpeg = shutil.which("ffmpeg") is not None

    if fmt == "m4a":
        if has_afconvert:
            cmd = [
                "afconvert",
                "-f", "m4af",
                "-d", "aac",
                "-b", "256000",
                "-q", "127",
                str(input_path),
                str(output_path),
            ]
        elif has_ffmpeg:
            cmd = [
                "ffmpeg", "-y", "-i", str(input_path),
                "-c:a", "aac", "-b:a", "256k",
                str(output_path),
            ]
        else:
            raise RuntimeError("Weder afconvert noch ffmpeg ist verfügbar, um nach M4A zu konvertieren.")
    elif fmt == "flac":
        if has_afconvert:
            cmd = [
                "afconvert",
                "-f", "flac",
                "-d", "flac",
                str(input_path),
                str(output_path),
            ]
        elif has_ffmpeg:
            cmd = [
                "ffmpeg", "-y", "-i", str(input_path),
                "-c:a", "flac",
                str(output_path),
            ]
        else:
            raise RuntimeError("Weder afconvert noch ffmpeg ist verfügbar, um nach FLAC zu konvertieren.")
    elif fmt == "mp3":
        if has_ffmpeg:
            cmd = [
                "ffmpeg", "-y", "-i", str(input_path),
                "-c:a", "libmp3lame", "-b:a", "320k",
                str(output_path),
            ]
        else:
            raise RuntimeError("ffmpeg wird benötigt, um nach MP3 zu konvertieren. Bitte M4A oder FLAC wählen.")
    elif fmt == "wav":
        if has_afconvert:
            cmd = ["afconvert", "-f", "WAVE", "-d", "LEI16", str(input_path), str(output_path)]
        elif has_ffmpeg:
            cmd = ["ffmpeg", "-y", "-i", str(input_path), str(output_path)]
        else:
            shutil.copy2(input_path, output_path)
            return "wav"
    else:
        raise ValueError(f"Nicht unterstütztes Zielformat: {fmt}")

    res = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
    if res.returncode != 0 or not output_path.exists():
        err = (res.stderr or res.stdout or "Unbekannter Konvertierungsfehler").strip()
        raise RuntimeError(f"Audio-Konvertierung fehlgeschlagen ({fmt}): {err}")

    return fmt


def eject_cd(mount_path: Optional[str] = None) -> Tuple[bool, str]:
    """Eject the Audio CD on macOS or Linux (strictly validated against /Volumes/)."""
    system = platform.system()
    try:
        if system == "Darwin":
            if mount_path and shutil.which("diskutil"):
                # Strictly validate mount_path is a direct child under /Volumes and not a flag
                try:
                    resolved = Path(mount_path).resolve()
                    volumes_root = Path("/Volumes").resolve()
                    if (
                        not str(mount_path).startswith("-")
                        and resolved.is_relative_to(volumes_root)
                        and resolved != volumes_root
                        and resolved.parent == volumes_root
                    ):
                        res = subprocess.run(["diskutil", "eject", "--", str(resolved)], capture_output=True, text=True, timeout=15)
                        if res.returncode == 0:
                            return True, "CD wurde ausgeworfen."
                except Exception:
                    pass
            if shutil.which("drutil"):
                res = subprocess.run(["drutil", "tray", "eject"], capture_output=True, text=True, timeout=15)
                if res.returncode == 0:
                    return True, "CD wurde ausgeworfen."
            return False, "CD konnte nicht ausgeworfen werden."
        else:
            if shutil.which("eject"):
                res = subprocess.run(["eject"], capture_output=True, text=True, timeout=15)
                if res.returncode == 0:
                    return True, "CD wurde ausgeworfen."
            return False, "Kein Auswurf-Werkzeug gefunden."
    except Exception as e:
        return False, f"Fehler beim Auswerfen: {e}"
