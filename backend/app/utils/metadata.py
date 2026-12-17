import os
import re
import mimetypes
from typing import Dict, List, Optional, Tuple
from pathlib import Path
from app.database import COVERS_DIR, AUDIO_DIR
from app.security import is_within_directory
import mutagen
from mutagen.mp3 import MP3
from mutagen.id3 import ID3, TIT2, TPE1, TALB, APIC, ID3NoHeaderError
from mutagen.flac import FLAC, Picture
from mutagen.mp4 import MP4, MP4Cover
from mutagen.oggvorbis import OggVorbis



def resolve_cover_bytes(cover_path: Optional[str]) -> Tuple[Optional[bytes], Optional[str]]:
    """Resolves local cover image file strictly inside COVERS_DIR and returns (bytes, mime_type)."""
    if not cover_path:
        return None, None

    clean_path = cover_path.strip()
    if clean_path.startswith("/api/covers/"):
        filename = os.path.basename(clean_path.replace("/api/covers/", "", 1))
        disk_path = COVERS_DIR / filename
    elif clean_path.startswith("/covers/"):
        filename = os.path.basename(clean_path.replace("/covers/", "", 1))
        disk_path = COVERS_DIR / filename
    else:
        disk_path = Path(clean_path)

    # Strictly prevent arbitrary file reads outside COVERS_DIR
    if not is_within_directory(disk_path, COVERS_DIR):
        return None, None

    if not disk_path.exists() or not disk_path.is_file():
        return None, None

    try:
        mime, _ = mimetypes.guess_type(str(disk_path))
        if not mime or not mime.startswith("image/"):
            ext = disk_path.suffix.lower()
            mime = "image/png" if ext == ".png" else "image/jpeg"

        with open(disk_path, "rb") as f:
            data = f.read()

        return data, mime
    except Exception as e:
        print(f"Error reading cover image file {disk_path}: {e}")
        return None, None

def sync_metadata_to_file(
    file_path: str,
    title: Optional[str] = None,
    artist: Optional[str] = None,
    album: Optional[str] = None,
    cover_path: Optional[str] = None
) -> bool:
    """
    Writes title, artist, album, and cover art directly into physical audio file tags (.mp3, .flac, .m4a, .ogg) using mutagen.
    """
    if not file_path or not os.path.exists(file_path):
        return False

    ext = os.path.splitext(file_path)[1].lower()
    cover_bytes, cover_mime = resolve_cover_bytes(cover_path)

    try:
        # MP3 Format
        if ext == ".mp3":
            try:
                tags = ID3(file_path)
            except ID3NoHeaderError:
                tags = ID3()

            if title is not None:
                tags.add(TIT2(encoding=3, text=title))
            if artist is not None:
                tags.add(TPE1(encoding=3, text=artist))
            if album is not None:
                tags.add(TALB(encoding=3, text=album))

            if cover_bytes and cover_mime:
                tags.add(
                    APIC(
                        encoding=3,
                        mime=cover_mime,
                        type=3,  # 3 is front cover
                        desc="Cover",
                        data=cover_bytes
                    )
                )

            tags.save(file_path)
            print(f"Successfully synced ID3 tags to MP3 file: '{file_path}'")
            return True

        # FLAC Format
        elif ext == ".flac":
            audio = FLAC(file_path)
            if title is not None:
                audio["title"] = [title]
            if artist is not None:
                audio["artist"] = [artist]
            if album is not None:
                audio["album"] = [album]

            if cover_bytes and cover_mime:
                pic = Picture()
                pic.type = 3
                pic.mime = cover_mime
                pic.desc = "Cover"
                pic.data = cover_bytes
                audio.clear_pictures()
                audio.add_picture(pic)

            audio.save()
            print(f"Successfully synced tags to FLAC file: '{file_path}'")
            return True

        # M4A / MP4 Format
        elif ext in [".m4a", ".mp4"]:
            audio = MP4(file_path)
            if audio.tags is None:
                audio.add_tags()

            if title is not None:
                audio.tags["©nam"] = [title]
            if artist is not None:
                audio.tags["©ART"] = [artist]
            if album is not None:
                audio.tags["©alb"] = [album]

            if cover_bytes and cover_mime:
                covr_format = MP4Cover.FORMAT_PNG if "png" in cover_mime else MP4Cover.FORMAT_JPEG
                audio.tags["covr"] = [MP4Cover(cover_bytes, imageformat=covr_format)]

            audio.save()
            print(f"Successfully synced tags to M4A file: '{file_path}'")
            return True

        # OGG / Vorbis Format
        elif ext == ".ogg":
            audio = OggVorbis(file_path)
            if title is not None:
                audio["title"] = [title]
            if artist is not None:
                audio["artist"] = [artist]
            if album is not None:
                audio["album"] = [album]

            audio.save()
            print(f"Successfully synced tags to OGG file: '{file_path}'")
            return True

        # Generic Mutagen Fallback
        else:
            audio = mutagen.File(file_path)
            if audio is not None and hasattr(audio, "tags") and audio.tags is not None:
                if title is not None and hasattr(audio.tags, "__setitem__"):
                    audio.tags["title"] = [title]
                if artist is not None and hasattr(audio.tags, "__setitem__"):
                    audio.tags["artist"] = [artist]
                if album is not None and hasattr(audio.tags, "__setitem__"):
                    audio.tags["album"] = [album]
                audio.save()
                print(f"Successfully synced generic tags to file: '{file_path}'")
                return True

    except Exception as e:
        print(f"Error syncing metadata to audio file '{file_path}': {e}")
        return False

    return False
