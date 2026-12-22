import os
import re
import hmac
import math
import hashlib
from typing import Optional, List, Dict, Any
from pathlib import Path
from contextvars import ContextVar
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from sqlmodel import Session, select, or_
from app.database import get_session, engine, AUDIO_DIR, COVERS_DIR
from app.models import Track, User, Playlist, PlaylistItem, Favorite
from app.auth import DUMMY_PASSWORD_HASH, verify_password
from app.security import SUBSONIC_AUTH_LIMITER, get_real_client_ip, sanitize_header_filename
from app.routers.stream import resolve_file_path
from app.services.tenant_service import get_family_id
from app.services.plan_service import user_has_feature, raise_upgrade_required
from app.utils.metadata import resolve_cover_bytes

_CURRENT_SUBSONIC_REQUEST: ContextVar[Optional[Request]] = ContextVar("_CURRENT_SUBSONIC_REQUEST", default=None)


async def _bind_subsonic_request(request: Request):
    token = _CURRENT_SUBSONIC_REQUEST.set(request)
    try:
        yield
    finally:
        _CURRENT_SUBSONIC_REQUEST.reset(token)


router = APIRouter(prefix="/rest", tags=["subsonic"], dependencies=[Depends(_bind_subsonic_request)])


def _get_fam_track(session: Session, track_id: int, user: User) -> Optional[Track]:
    tr = session.get(Track, track_id)
    if tr and int(getattr(tr, "family_id", 1) or 1) == get_family_id(user):
        return tr
    return None


def _get_fam_playlist(session: Session, playlist_id: int, user: User) -> Optional[Playlist]:
    pl = session.get(Playlist, playlist_id)
    if pl and int(getattr(pl, "family_id", 1) or 1) == get_family_id(user):
        return pl
    return None

def authenticate_subsonic(
    u: Optional[str] = None,
    p: Optional[str] = None,
    t: Optional[str] = None,
    s: Optional[str] = None,
    session: Session = None,
    request: Optional[Request] = None,
) -> Optional[User]:
    if not u or session is None:
        return None

    effective_req = request or _CURRENT_SUBSONIC_REQUEST.get()
    rate_key = f"subsonic:{get_real_client_ip(effective_req) if effective_req else u.strip().lower()}"
    if SUBSONIC_AUTH_LIMITER.is_limited(rate_key):
        return None

    clean_u = u.strip().lower()
    user = session.exec(select(User).where(User.username == clean_u)).first()
    if not user:
        verify_password(p or "", DUMMY_PASSWORD_HASH)
        SUBSONIC_AUTH_LIMITER.record(rate_key)
        return None

    # Password auth (plain or hex-encoded 'enc:...', encrypted in transit over HTTPS)
    if p:
        clean_p = p
        if clean_p.startswith("enc:"):
            try:
                clean_p = bytes.fromhex(clean_p[4:]).decode("utf-8", errors="ignore")
            except Exception:
                SUBSONIC_AUTH_LIMITER.record(rate_key)
                return None
        if verify_password(clean_p, user.hashed_password):
            SUBSONIC_AUTH_LIMITER.reset(rate_key)
            allowed, plan_status = user_has_feature(session, user, "carplay_subsonic")
            if not allowed:
                raise_upgrade_required(
                    code="FEATURE_UPGRADE_REQUIRED",
                    feature="carplay_subsonic",
                    plan=plan_status["plan"],
                    message="CarPlay & Subsonic API erfordern nach der 30-Tage-Testphase MiaMusica Pro Studio oder Family Cloud.",
                )
            return user
        SUBSONIC_AUTH_LIMITER.record(rate_key)
        return None

    # Salted MD5 token auth (t = md5(password + s)) — checked strictly against user's real bcrypt hash
    if t and s:
        raw_candidates = os.getenv("SUBSONIC_LEGACY_PASSWORDS", "")
        candidates = [c.strip() for c in raw_candidates.split(",") if c.strip()]
        for candidate in candidates:
            expected_md5 = hashlib.md5((candidate + s).encode("utf-8")).hexdigest().lower()
            if (
                verify_password(candidate, user.hashed_password)
                and hmac.compare_digest(expected_md5, t.lower())
            ):
                SUBSONIC_AUTH_LIMITER.reset(rate_key)
                allowed, plan_status = user_has_feature(session, user, "carplay_subsonic")
                if not allowed:
                    raise_upgrade_required(
                        code="FEATURE_UPGRADE_REQUIRED",
                        feature="carplay_subsonic",
                        plan=plan_status["plan"],
                        message="CarPlay & Subsonic API erfordern nach der 30-Tage-Testphase MiaMusica Pro Studio oder Family Cloud.",
                    )
                return user
        SUBSONIC_AUTH_LIMITER.record(rate_key)
        return None

    return None


async def _extract_auth_params(
    request: Request,
    u: Optional[str] = None,
    p: Optional[str] = None,
    t: Optional[str] = None,
    s: Optional[str] = None,
    f: Optional[str] = None,
):
    """Support both GET query params and POST form-urlencoded body (used by Amperfy)."""
    if request.method == "POST":
        try:
            form = await request.form()
            u = u or form.get("u")
            p = p or form.get("p")
            t = t or form.get("t")
            s = s or form.get("s")
            f = f or form.get("f")
        except Exception:
            pass
    return u, p, t, s, (f or "xml")

from xml.sax.saxutils import quoteattr, escape as xml_escape


def _xml_val(v: Any) -> str:
    if isinstance(v, bool):
        return "true" if v else "false"
    return str(v)


def _render_xml_node(tag: str, value: Any, indent: str = "  ") -> List[str]:
    if isinstance(value, list):
        lines: List[str] = []
        for item in value:
            lines.extend(_render_xml_node(tag, item, indent))
        return lines
    if isinstance(value, dict):
        attrs = []
        children: List[str] = []
        for k, v in value.items():
            if v is None:
                continue
            if isinstance(v, (dict, list)):
                children.extend(_render_xml_node(k, v, indent + "  "))
            else:
                attrs.append(f"{k}={quoteattr(_xml_val(v))}")
        attr_str = (" " + " ".join(attrs)) if attrs else ""
        if children:
            return [f"{indent}<{tag}{attr_str}>", *children, f"{indent}</{tag}>"]
        return [f"{indent}<{tag}{attr_str}/>"]
    return [f"{indent}<{tag}>{xml_escape(_xml_val(value))}</{tag}>"]


def build_subsonic_response(data: dict, status_str: str = "ok", format_str: str = "xml", error_code: Optional[int] = None, error_msg: Optional[str] = None):
    if status_str == "failed" or error_code is not None:
        resp_data = {
            "status": "failed",
            "version": "1.16.1",
            "type": "MiaMusica",
            "serverVersion": "1.0.0",
            "error": {
                "code": error_code or 10,
                "message": error_msg or "Required parameter missing or invalid credentials"
            }
        }
    else:
        resp_data = {
            "status": "ok",
            "version": "1.16.1",
            "type": "MiaMusica",
            "serverVersion": "1.0.0",
            **data
        }

    if (format_str or "xml").lower() in ["json", "jsonp"]:
        return JSONResponse(content={"subsonic-response": resp_data})
    else:
        xml_lines = [
            '<?xml version="1.0" encoding="UTF-8"?>',
            f'<subsonic-response xmlns="http://subsonic.org/restapi" status={quoteattr(resp_data["status"])} version="1.16.1" type="MiaMusica" serverVersion="1.0.0">',
        ]
        if "error" in resp_data:
            xml_lines.extend(_render_xml_node("error", resp_data["error"]))
        else:
            for k, v in data.items():
                if k == "ping":
                    continue
                xml_lines.extend(_render_xml_node(k, v))
        xml_lines.append('</subsonic-response>')
        return Response(content="\n".join(xml_lines), media_type="application/xml; charset=utf-8")

def format_subsonic_song(track: Track) -> dict:
    ext = track.file_format or "mp3"
    mime_type = "audio/mpeg" if ext == "mp3" else f"audio/{ext}"
    size_bytes = 5000000
    if track.file_path and os.path.exists(track.file_path):
        try:
            size_bytes = os.path.getsize(track.file_path)
        except Exception:
            pass

    album_id = f"alb_{hashlib.md5((track.album or 'Unknown Album').encode('utf-8')).hexdigest()[:8]}"
    artist_id = f"art_{hashlib.md5((track.artist or 'Unknown Artist').encode('utf-8')).hexdigest()[:8]}"

    return {
        "id": str(track.id),
        "parent": album_id,
        "isDir": False,
        "title": track.title or "Unknown Title",
        "album": track.album or "Unknown Album",
        "artist": track.artist or "Unknown Artist",
        "track": int(track.track_number or 1),
        "discNumber": int(track.disc_number or 1),
        "year": int(track.release_year or 2024),
        "genre": track.genre or "Music",
        "coverArt": str(track.id),
        "size": size_bytes,
        "contentType": mime_type,
        "suffix": ext,
        "duration": int(track.duration or 180),
        "bitRate": 192,
        "path": os.path.basename(track.file_path) if track.file_path else "",
        "isVideo": False,
        "albumId": album_id,
        "artistId": artist_id,
        "type": "music"
    }

# 1. Ping & License
@router.api_route("/ping", methods=["GET", "POST"])
@router.api_route("/ping.view", methods=["GET", "POST"])
async def ping(request: Request, u: Optional[str] = None, p: Optional[str] = None, t: Optional[str] = None, s: Optional[str] = None, f: Optional[str] = None, session: Session = Depends(get_session)):
    u, p, t, s, fmt = await _extract_auth_params(request, u, p, t, s, f)
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=fmt, error_code=40, error_msg="Wrong username or password")
    return build_subsonic_response({"ping": {}}, format_str=fmt)

@router.api_route("/getLicense", methods=["GET", "POST"])
@router.api_route("/getLicense.view", methods=["GET", "POST"])
async def get_license(request: Request, u: Optional[str] = None, p: Optional[str] = None, t: Optional[str] = None, s: Optional[str] = None, f: Optional[str] = None, session: Session = Depends(get_session)):
    u, p, t, s, fmt = await _extract_auth_params(request, u, p, t, s, f)
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=fmt, error_code=40, error_msg="Wrong username or password")
    return build_subsonic_response({"license": {"valid": True, "email": "family@miamusica.home", "licenseExpires": "2038-01-01T00:00:00Z"}}, format_str=fmt)

# 2. Music Folders & Indexes
@router.api_route("/getMusicFolders", methods=["GET", "POST"])
@router.api_route("/getMusicFolders.view", methods=["GET", "POST"])
def get_music_folders(u: Optional[str] = None, p: Optional[str] = None, t: Optional[str] = None, s: Optional[str] = None, f: str = "xml", session: Session = Depends(get_session)):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=40, error_msg="Wrong username or password")
    return build_subsonic_response({"musicFolders": {"musicFolder": [{"id": 1, "name": "Familie Musik"}]}}, format_str=f)

@router.api_route("/getIndexes", methods=["GET", "POST"])
@router.api_route("/getIndexes.view", methods=["GET", "POST"])
def get_indexes(u: Optional[str] = None, p: Optional[str] = None, t: Optional[str] = None, s: Optional[str] = None, f: str = "xml", session: Session = Depends(get_session)):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=40, error_msg="Wrong username or password")

    tracks = session.exec(select(Track).where(Track.family_id == get_family_id(user))).all()
    artists_set = sorted(list(set(t.artist for t in tracks if t.artist)))

    grouped: Dict[str, list] = {}
    for art in artists_set:
        letter = art[0].upper() if art and art[0].isalpha() else "#"
        if letter not in grouped:
            grouped[letter] = []
        art_id = f"art_{hashlib.md5(art.encode('utf-8')).hexdigest()[:8]}"
        grouped[letter].append({"id": art_id, "name": art})

    index_list = []
    for letter in sorted(grouped.keys()):
        index_list.append({
            "name": letter,
            "artist": grouped[letter]
        })

    return build_subsonic_response({
        "indexes": {
            "lastModified": 1700000000000,
            "ignoredArticles": "The El La Los Las Das Der Die",
            "index": index_list
        }
    }, format_str=f)

@router.api_route("/getArtists", methods=["GET", "POST"])
@router.api_route("/getArtists.view", methods=["GET", "POST"])
def get_artists(u: Optional[str] = None, p: Optional[str] = None, t: Optional[str] = None, s: Optional[str] = None, f: str = "xml", session: Session = Depends(get_session)):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=40, error_msg="Wrong username or password")

    tracks = session.exec(select(Track).where(Track.family_id == get_family_id(user))).all()
    artists_map: Dict[str, List[Track]] = {}
    for tr in tracks:
        art = tr.artist or "Unknown Artist"
        if art not in artists_map:
            artists_map[art] = []
        artists_map[art].append(tr)

    artist_list = []
    for art_name, art_tracks in artists_map.items():
        art_id = f"art_{hashlib.md5(art_name.encode('utf-8')).hexdigest()[:8]}"
        albums_count = len(set(t.album for t in art_tracks if t.album))
        artist_list.append({
            "id": art_id,
            "name": art_name,
            "albumCount": max(1, albums_count),
            "coverArt": str(art_tracks[0].id) if art_tracks else "1"
        })

    return build_subsonic_response({
        "artists": {
            "ignoredArticles": "The El La Los Las",
            "index": [
                {
                    "name": "Künstler",
                    "artist": artist_list
                }
            ]
        }
    }, format_str=f)

# 3. Artist & Album Details
@router.api_route("/getArtist", methods=["GET", "POST"])
@router.api_route("/getArtist.view", methods=["GET", "POST"])
def get_artist(id: str = Query(...), u: Optional[str] = None, p: Optional[str] = None, t: Optional[str] = None, s: Optional[str] = None, f: str = "xml", session: Session = Depends(get_session)):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=40, error_msg="Wrong username or password")

    tracks = session.exec(select(Track).where(Track.family_id == get_family_id(user))).all()
    target_tracks = []
    artist_name = "Unknown Artist"

    for tr in tracks:
        art_id = f"art_{hashlib.md5((tr.artist or '').encode('utf-8')).hexdigest()[:8]}"
        if art_id == id or tr.artist == id:
            target_tracks.append(tr)
            artist_name = tr.artist

    if not target_tracks:
        target_tracks = tracks[:10]

    albums_map: Dict[str, List[Track]] = {}
    for tr in target_tracks:
        alb = tr.album or "Unknown Album"
        if alb not in albums_map:
            albums_map[alb] = []
        albums_map[alb].append(tr)

    album_list = []
    for alb_name, alb_tracks in albums_map.items():
        alb_id = f"alb_{hashlib.md5(alb_name.encode('utf-8')).hexdigest()[:8]}"
        album_list.append({
            "id": alb_id,
            "name": alb_name,
            "artist": artist_name,
            "artistId": id,
            "songCount": len(alb_tracks),
            "duration": sum(int(t.duration or 0) for t in alb_tracks),
            "coverArt": str(alb_tracks[0].id) if alb_tracks else "1"
        })

    return build_subsonic_response({
        "artist": {
            "id": id,
            "name": artist_name,
            "albumCount": len(album_list),
            "album": album_list
        }
    }, format_str=f)

@router.api_route("/getAlbum", methods=["GET", "POST"])
@router.api_route("/getAlbum.view", methods=["GET", "POST"])
def get_album(id: str = Query(...), u: Optional[str] = None, p: Optional[str] = None, t: Optional[str] = None, s: Optional[str] = None, f: str = "xml", session: Session = Depends(get_session)):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=40, error_msg="Wrong username or password")

    tracks = session.exec(select(Track).where(Track.family_id == get_family_id(user))).all()
    matching_tracks = []
    album_name = "Unknown Album"
    artist_name = "Unknown Artist"

    for tr in tracks:
        alb_id = f"alb_{hashlib.md5((tr.album or '').encode('utf-8')).hexdigest()[:8]}"
        if alb_id == id or tr.album == id:
            matching_tracks.append(tr)
            album_name = tr.album or album_name
            artist_name = tr.artist or artist_name

    if not matching_tracks:
        matching_tracks = tracks[:20]

    song_list = [format_subsonic_song(tr) for tr in matching_tracks]

    return build_subsonic_response({
        "album": {
            "id": id,
            "name": album_name,
            "artist": artist_name,
            "songCount": len(song_list),
            "duration": sum(s["duration"] for s in song_list),
            "song": song_list
        }
    }, format_str=f)

@router.api_route("/getMusicDirectory", methods=["GET", "POST"])
@router.api_route("/getMusicDirectory.view", methods=["GET", "POST"])
def get_music_directory(id: str = Query(...), u: Optional[str] = None, p: Optional[str] = None, t: Optional[str] = None, s: Optional[str] = None, f: str = "xml", session: Session = Depends(get_session)):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=40, error_msg="Wrong username or password")

    tracks = session.exec(select(Track).where(Track.family_id == get_family_id(user))).all()
    song_list = [format_subsonic_song(tr) for tr in tracks[:50]]

    return build_subsonic_response({
        "directory": {
            "id": id,
            "name": "Musik Bibliothek",
            "child": song_list
        }
    }, format_str=f)

# 4. Search & Random Songs
@router.api_route("/search3", methods=["GET", "POST"])
@router.api_route("/search3.view", methods=["GET", "POST"])
def search3(query: str = Query(""), u: Optional[str] = None, p: Optional[str] = None, t: Optional[str] = None, s: Optional[str] = None, f: str = "xml", session: Session = Depends(get_session)):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=40, error_msg="Wrong username or password")

    pattern = f"%{query}%"
    matching_tracks = session.exec(
        select(Track).where(
            Track.family_id == get_family_id(user),
            or_(
                Track.title.ilike(pattern),
                Track.artist.ilike(pattern),
                Track.album.ilike(pattern)
            )
        ).limit(30)
    ).all()

    songs = [format_subsonic_song(tr) for tr in matching_tracks]
    artists_set = list(set(tr.artist for tr in matching_tracks if tr.artist))
    artists = [{"id": f"art_{hashlib.md5(a.encode('utf-8')).hexdigest()[:8]}", "name": a} for a in artists_set]

    albums_set = list(set(tr.album for tr in matching_tracks if tr.album))
    albums = [{"id": f"alb_{hashlib.md5(a.encode('utf-8')).hexdigest()[:8]}", "name": a} for a in albums_set]

    return build_subsonic_response({
        "searchResult3": {
            "song": songs,
            "artist": artists,
            "album": albums
        }
    }, format_str=f)

@router.api_route("/getRandomSongs", methods=["GET", "POST"])
@router.api_route("/getRandomSongs.view", methods=["GET", "POST"])
def get_random_songs(size: int = Query(20), u: Optional[str] = None, p: Optional[str] = None, t: Optional[str] = None, s: Optional[str] = None, f: str = "xml", session: Session = Depends(get_session)):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=40, error_msg="Wrong username or password")

    tracks = session.exec(select(Track).where(Track.family_id == get_family_id(user)).limit(min(size, 100))).all()
    songs = [format_subsonic_song(tr) for tr in tracks]
    return build_subsonic_response({"randomSongs": {"song": songs}}, format_str=f)

# 5. Media Streaming & Cover Art
@router.api_route("/getCoverArt", methods=["GET", "POST"])
@router.api_route("/getCoverArt.view", methods=["GET", "POST"])
def get_cover_art(id: str = Query(...), u: Optional[str] = None, p: Optional[str] = None, t: Optional[str] = None, s: Optional[str] = None, session: Session = Depends(get_session)):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        raise HTTPException(status_code=401, detail="Unauthorized")

    track = None
    try:
        track = _get_fam_track(session, int(id), user)
    except Exception:
        pass

    if track and track.cover_path:
        cover_bytes, cover_mime = resolve_cover_bytes(track.cover_path)
        if cover_bytes and cover_mime:
            return Response(content=cover_bytes, media_type=cover_mime)

    # Return default SVG cover if no cover image
    default_svg = '''<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300">
      <rect width="300" height="300" fill="#0a0512"/>
      <circle cx="150" cy="150" r="100" stroke="#ff007f" stroke-width="8" fill="none"/>
      <circle cx="150" cy="150" r="40" fill="#00f0ff"/>
    </svg>'''
    return Response(content=default_svg, media_type="image/svg+xml")

@router.api_route("/stream", methods=["GET", "POST"])
@router.api_route("/stream.view", methods=["GET", "POST"])
def stream_audio(id: str = Query(...), u: Optional[str] = None, p: Optional[str] = None, t: Optional[str] = None, s: Optional[str] = None, session: Session = Depends(get_session)):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        raise HTTPException(status_code=401, detail="Unauthorized")

    try:
        track = _get_fam_track(session, int(id), user)
    except Exception:
        track = None

    if not track:
        raise HTTPException(status_code=404, detail="Audio file not found")

    if track.file_path and track.file_path.startswith("s3://"):
        from fastapi.responses import RedirectResponse
        from app.services.storage_service import storage_backend
        presigned = storage_backend.get_presigned_stream_url(track.file_path, expires_in=3600)
        if not presigned:
            raise HTTPException(status_code=404, detail="Audio file not found in object storage")
        return RedirectResponse(url=presigned, status_code=307)

    file_path = resolve_file_path(track.file_path)
    if not file_path or not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="Audio file not found")

    ext = (track.file_format or "mp3").lower()
    mime_type = "audio/mpeg" if ext == "mp3" else f"audio/{ext}"
    return FileResponse(path=file_path, media_type=mime_type, filename=os.path.basename(file_path))


@router.api_route("/download", methods=["GET", "POST"])
@router.api_route("/download.view", methods=["GET", "POST"])
def download_audio(id: str = Query(...), u: Optional[str] = None, p: Optional[str] = None, t: Optional[str] = None, s: Optional[str] = None, session: Session = Depends(get_session)):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        raise HTTPException(status_code=401, detail="Unauthorized")

    try:
        track = _get_fam_track(session, int(id), user)
    except Exception:
        track = None

    if not track:
        raise HTTPException(status_code=404, detail="Audio file not found")

    if track.file_path and track.file_path.startswith("s3://"):
        from fastapi.responses import RedirectResponse
        from app.services.storage_service import storage_backend
        presigned = storage_backend.get_presigned_stream_url(track.file_path, expires_in=3600)
        if not presigned:
            raise HTTPException(status_code=404, detail="Audio file not found in object storage")
        return RedirectResponse(url=presigned, status_code=307)

    file_path = resolve_file_path(track.file_path)
    if not file_path or not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="Audio file not found")

    ext = (track.file_format or "mp3").lower()
    mime_type = "audio/mpeg" if ext == "mp3" else f"audio/{ext}"
    safe_name = sanitize_header_filename(
        f"{track.artist or 'Unknown'} - {track.title or 'Track'}.{ext}",
        fallback=f"track.{ext}",
    )
    return FileResponse(
        path=file_path,
        media_type=mime_type,
        filename=safe_name,
        headers={"Content-Disposition": f'attachment; filename="{safe_name}"'},
    )


def _format_subsonic_playlist(pl: Playlist, session: Session, include_entries: bool = False) -> dict:
    items = session.exec(
        select(PlaylistItem)
        .where(PlaylistItem.playlist_id == pl.id)
        .order_by(PlaylistItem.position.asc(), PlaylistItem.id.asc())
    ).all()
    owner = session.get(User, pl.user_id)
    pl_fid = int(getattr(pl, "family_id", 1) or 1)
    tracks: List[Track] = []
    for item in items:
        tr = session.get(Track, item.track_id)
        if tr and int(getattr(tr, "family_id", 1) or 1) == pl_fid:
            tracks.append(tr)
    total_duration = sum(int(tr.duration or 0) for tr in tracks)
    data: Dict[str, Any] = {
        "id": str(pl.id),
        "name": pl.name,
        "comment": getattr(pl, "description", None) or "",
        "owner": owner.username if owner else "family",
        "public": bool(getattr(pl, "is_shared", False)),
        "songCount": len(tracks),
        "duration": total_duration,
        "created": pl.created_at.isoformat() if pl.created_at else "2024-01-01T00:00:00Z",
    }
    if tracks:
        data["coverArt"] = str(tracks[0].id)
    if include_entries:
        data["entry"] = [format_subsonic_song(tr) for tr in tracks]
    return data


# 6. Playlists (Own + Shared Family Playlists, full CRUD for mobile apps)
@router.api_route("/getPlaylists", methods=["GET", "POST"])
@router.api_route("/getPlaylists.view", methods=["GET", "POST"])
def get_playlists(u: Optional[str] = None, p: Optional[str] = None, t: Optional[str] = None, s: Optional[str] = None, f: str = "xml", session: Session = Depends(get_session)):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=40, error_msg="Wrong username or password")

    playlists = session.exec(
        select(Playlist).where(
            Playlist.family_id == get_family_id(user),
            or_(Playlist.user_id == user.id, Playlist.is_shared == True)
        )
    ).all()
    plist = [_format_subsonic_playlist(pl, session, include_entries=False) for pl in playlists]
    return build_subsonic_response({"playlists": {"playlist": plist}}, format_str=f)


@router.api_route("/getPlaylist", methods=["GET", "POST"])
@router.api_route("/getPlaylist.view", methods=["GET", "POST"])
def get_playlist(id: str = Query(...), u: Optional[str] = None, p: Optional[str] = None, t: Optional[str] = None, s: Optional[str] = None, f: str = "xml", session: Session = Depends(get_session)):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=40, error_msg="Wrong username or password")

    try:
        pl = _get_fam_playlist(session, int(id), user)
    except Exception:
        pl = None

    if not pl or (pl.user_id != user.id and not getattr(pl, "is_shared", False)):
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=70, error_msg="Playlist not found")

    return build_subsonic_response({"playlist": _format_subsonic_playlist(pl, session, include_entries=True)}, format_str=f)


@router.api_route("/createPlaylist", methods=["GET", "POST"])
@router.api_route("/createPlaylist.view", methods=["GET", "POST"])
def create_playlist(
    playlistId: Optional[str] = None,
    name: Optional[str] = None,
    songId: Optional[List[str]] = Query(default=None),
    u: Optional[str] = None,
    p: Optional[str] = None,
    t: Optional[str] = None,
    s: Optional[str] = None,
    f: str = "xml",
    session: Session = Depends(get_session),
):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=40, error_msg="Wrong username or password")

    pl: Optional[Playlist] = None
    if playlistId:
        try:
            pl = _get_fam_playlist(session, int(playlistId), user)
        except Exception:
            pl = None
        if not pl or (pl.user_id != user.id and user.role != "admin"):
            return build_subsonic_response({}, status_str="failed", format_str=f, error_code=50, error_msg="Not authorized to modify playlist")
        if name:
            pl.name = name.strip()
            session.add(pl)
        existing_items = session.exec(select(PlaylistItem).where(PlaylistItem.playlist_id == pl.id)).all()
        for item in existing_items:
            session.delete(item)
        session.commit()
    else:
        if not name or not name.strip():
            return build_subsonic_response({}, status_str="failed", format_str=f, error_code=10, error_msg="Playlist name required")
        pl = Playlist(family_id=get_family_id(user), name=name.strip(), user_id=user.id, is_shared=False)
        session.add(pl)
        session.commit()
        session.refresh(pl)

    if songId:
        for idx, sid in enumerate(songId):
            try:
                tid = int(sid)
                if _get_fam_track(session, tid, user):
                    session.add(PlaylistItem(playlist_id=pl.id, track_id=tid, position=idx))
            except Exception:
                continue
        session.commit()

    return build_subsonic_response({"playlist": _format_subsonic_playlist(pl, session, include_entries=True)}, format_str=f)


@router.api_route("/updatePlaylist", methods=["GET", "POST"])
@router.api_route("/updatePlaylist.view", methods=["GET", "POST"])
def update_playlist(
    playlistId: str = Query(...),
    name: Optional[str] = None,
    comment: Optional[str] = None,
    public: Optional[bool] = None,
    songIdToAdd: Optional[List[str]] = Query(default=None),
    songIndexToRemove: Optional[List[int]] = Query(default=None),
    u: Optional[str] = None,
    p: Optional[str] = None,
    t: Optional[str] = None,
    s: Optional[str] = None,
    f: str = "xml",
    session: Session = Depends(get_session),
):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=40, error_msg="Wrong username or password")

    try:
        pl = _get_fam_playlist(session, int(playlistId), user)
    except Exception:
        pl = None

    if not pl or (pl.user_id != user.id and not getattr(pl, "is_shared", False) and user.role != "admin"):
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=50, error_msg="Not authorized to modify playlist")

    if name is not None and name.strip():
        pl.name = name.strip()
    if public is not None and (pl.user_id == user.id or user.role == "admin"):
        pl.is_shared = bool(public)
    session.add(pl)

    items = session.exec(
        select(PlaylistItem)
        .where(PlaylistItem.playlist_id == pl.id)
        .order_by(PlaylistItem.position.asc(), PlaylistItem.id.asc())
    ).all()

    if songIndexToRemove:
        for idx in sorted(set(songIndexToRemove), reverse=True):
            if 0 <= idx < len(items):
                session.delete(items[idx])
                items.pop(idx)

    next_pos = len(items)
    if songIdToAdd:
        for sid in songIdToAdd:
            try:
                tid = int(sid)
                if _get_fam_track(session, tid, user):
                    session.add(PlaylistItem(playlist_id=pl.id, track_id=tid, position=next_pos))
                    next_pos += 1
            except Exception:
                continue

    session.commit()
    return build_subsonic_response({}, format_str=f)


@router.api_route("/deletePlaylist", methods=["GET", "POST"])
@router.api_route("/deletePlaylist.view", methods=["GET", "POST"])
def delete_playlist(
    id: str = Query(...),
    u: Optional[str] = None,
    p: Optional[str] = None,
    t: Optional[str] = None,
    s: Optional[str] = None,
    f: str = "xml",
    session: Session = Depends(get_session),
):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=40, error_msg="Wrong username or password")

    try:
        pl = _get_fam_playlist(session, int(id), user)
    except Exception:
        pl = None

    if not pl or (pl.user_id != user.id and user.role != "admin"):
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=50, error_msg="Not authorized to delete playlist")

    items = session.exec(select(PlaylistItem).where(PlaylistItem.playlist_id == pl.id)).all()
    for item in items:
        session.delete(item)
    session.flush()
    session.delete(pl)
    session.commit()
    return build_subsonic_response({}, format_str=f)


# 7. Favorites / Starred (bidirectional sync with mobile apps)
@router.api_route("/star", methods=["GET", "POST"])
@router.api_route("/star.view", methods=["GET", "POST"])
def star_song(
    id: Optional[List[str]] = Query(default=None),
    u: Optional[str] = None,
    p: Optional[str] = None,
    t: Optional[str] = None,
    s: Optional[str] = None,
    f: str = "xml",
    session: Session = Depends(get_session),
):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=40, error_msg="Wrong username or password")

    for sid in id or []:
        try:
            tid = int(sid)
            exists = session.exec(
                select(Favorite).where(Favorite.user_id == user.id, Favorite.track_id == tid)
            ).first()
            if not exists and _get_fam_track(session, tid, user):
                session.add(Favorite(user_id=user.id, track_id=tid))
        except Exception:
            continue
    session.commit()
    return build_subsonic_response({}, format_str=f)


@router.api_route("/unstar", methods=["GET", "POST"])
@router.api_route("/unstar.view", methods=["GET", "POST"])
def unstar_song(
    id: Optional[List[str]] = Query(default=None),
    u: Optional[str] = None,
    p: Optional[str] = None,
    t: Optional[str] = None,
    s: Optional[str] = None,
    f: str = "xml",
    session: Session = Depends(get_session),
):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=40, error_msg="Wrong username or password")

    for sid in id or []:
        try:
            tid = int(sid)
            fav = session.exec(
                select(Favorite).where(Favorite.user_id == user.id, Favorite.track_id == tid)
            ).first()
            if fav:
                session.delete(fav)
        except Exception:
            continue
    session.commit()
    return build_subsonic_response({}, format_str=f)


@router.api_route("/getStarred2", methods=["GET", "POST"])
@router.api_route("/getStarred2.view", methods=["GET", "POST"])
def get_starred2(
    u: Optional[str] = None,
    p: Optional[str] = None,
    t: Optional[str] = None,
    s: Optional[str] = None,
    f: str = "xml",
    session: Session = Depends(get_session),
):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=40, error_msg="Wrong username or password")

    favs = session.exec(select(Favorite).where(Favorite.user_id == user.id)).all()
    fid = get_family_id(user)
    songs = []
    for fav in favs:
        tr = session.get(Track, fav.track_id)
        if tr and int(getattr(tr, "family_id", 1) or 1) == fid:
            songs.append(format_subsonic_song(tr))
    return build_subsonic_response({"starred2": {"song": songs, "artist": [], "album": []}}, format_str=f)


# 8. Genres, AlbumList2, SongsByGenre, Podcasts, Radio, User & Scrobble (Full Amperfy Sync!)
@router.api_route("/getGenres", methods=["GET", "POST"])
@router.api_route("/getGenres.view", methods=["GET", "POST"])
def get_genres(u: Optional[str] = None, p: Optional[str] = None, t: Optional[str] = None, s: Optional[str] = None, f: str = "xml", session: Session = Depends(get_session)):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=40, error_msg="Wrong username or password")

    tracks = session.exec(select(Track).where(Track.family_id == get_family_id(user))).all()
    genre_songs: Dict[str, int] = {}
    genre_albums: Dict[str, set] = {}
    for tr in tracks:
        g = (tr.genre or "Unbekannt").strip() or "Unbekannt"
        genre_songs[g] = genre_songs.get(g, 0) + 1
        genre_albums.setdefault(g, set()).add(tr.album or "Unknown Album")

    if (f or "xml").lower() in ["json", "jsonp"]:
        genres_list = [
            {"value": g, "songCount": cnt, "albumCount": len(genre_albums.get(g, set()))}
            for g, cnt in sorted(genre_songs.items())
        ]
        return build_subsonic_response({"genres": {"genre": genres_list}}, format_str=f)

    # XML: <genre songCount="..." albumCount="...">Genre Name</genre>
    xml_lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<subsonic-response xmlns="http://subsonic.org/restapi" status="ok" version="1.16.1" type="MiaMusica" serverVersion="1.0.0">',
        '  <genres>',
    ]
    for g, cnt in sorted(genre_songs.items()):
        safe_g = g.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
        xml_lines.append(f'    <genre songCount="{cnt}" albumCount="{len(genre_albums.get(g, set()))}">{safe_g}</genre>')
    xml_lines.append('  </genres>')
    xml_lines.append('</subsonic-response>')
    return Response(content="\n".join(xml_lines), media_type="application/xml; charset=utf-8")


@router.api_route("/getAlbumList2", methods=["GET", "POST"])
@router.api_route("/getAlbumList2.view", methods=["GET", "POST"])
@router.api_route("/getAlbumList", methods=["GET", "POST"])
@router.api_route("/getAlbumList.view", methods=["GET", "POST"])
def get_album_list2(
    type: str = Query("newest"),
    size: int = Query(50),
    offset: int = Query(0),
    u: Optional[str] = None,
    p: Optional[str] = None,
    t: Optional[str] = None,
    s: Optional[str] = None,
    f: str = "xml",
    session: Session = Depends(get_session),
):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=40, error_msg="Wrong username or password")

    tracks = session.exec(select(Track).where(Track.family_id == get_family_id(user))).all()
    albums_map: Dict[str, List[Track]] = {}
    for tr in tracks:
        alb_key = (tr.album or "Unknown Album").strip() or "Unknown Album"
        albums_map.setdefault(alb_key, []).append(tr)

    albums = []
    for alb_name, alb_tracks in albums_map.items():
        first = alb_tracks[0]
        art_name = first.artist or "Unknown Artist"
        alb_id = f"alb_{hashlib.md5(alb_name.encode('utf-8')).hexdigest()[:8]}"
        art_id = f"art_{hashlib.md5(art_name.encode('utf-8')).hexdigest()[:8]}"
        latest_created = max((tr.created_at.isoformat() if tr.created_at else "2024-01-01T00:00:00Z") for tr in alb_tracks)
        total_plays = sum(int(tr.play_count or 0) for tr in alb_tracks)
        albums.append({
            "id": alb_id,
            "name": alb_name,
            "artist": art_name,
            "artistId": art_id,
            "coverArt": str(first.id),
            "songCount": len(alb_tracks),
            "duration": sum(int(tr.duration or 180) for tr in alb_tracks),
            "playCount": total_plays,
            "created": latest_created,
            "year": 2024,
            "genre": first.genre or "Music",
        })

    t_low = (type or "newest").lower()
    if t_low in ("newest", "recent"):
        albums.sort(key=lambda a: a["created"], reverse=True)
    elif t_low == "frequent":
        albums.sort(key=lambda a: a["playCount"], reverse=True)
    elif t_low == "alphabeticalbyartist":
        albums.sort(key=lambda a: a["artist"].lower())
    else:
        albums.sort(key=lambda a: a["name"].lower())

    sliced = albums[max(0, offset) : max(0, offset) + max(1, min(size, 500))]
    return build_subsonic_response({"albumList2": {"album": sliced}}, format_str=f)


@router.api_route("/getSongsByGenre", methods=["GET", "POST"])
@router.api_route("/getSongsByGenre.view", methods=["GET", "POST"])
def get_songs_by_genre(
    genre: str = Query(""),
    count: int = Query(50),
    offset: int = Query(0),
    u: Optional[str] = None,
    p: Optional[str] = None,
    t: Optional[str] = None,
    s: Optional[str] = None,
    f: str = "xml",
    session: Session = Depends(get_session),
):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=40, error_msg="Wrong username or password")

    tracks = session.exec(select(Track).where(Track.family_id == get_family_id(user), Track.genre == genre).offset(max(0, offset)).limit(max(1, min(count, 500)))).all()
    return build_subsonic_response({"songsByGenre": {"song": [format_subsonic_song(tr) for tr in tracks]}}, format_str=f)


@router.api_route("/getSong", methods=["GET", "POST"])
@router.api_route("/getSong.view", methods=["GET", "POST"])
def get_song(id: str = Query(...), u: Optional[str] = None, p: Optional[str] = None, t: Optional[str] = None, s: Optional[str] = None, f: str = "xml", session: Session = Depends(get_session)):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=40, error_msg="Wrong username or password")
    try:
        tr = _get_fam_track(session, int(id), user)
    except Exception:
        tr = None
    if not tr:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=70, error_msg="Song not found")
    return build_subsonic_response({"song": format_subsonic_song(tr)}, format_str=f)


@router.api_route("/getPodcasts", methods=["GET", "POST"])
@router.api_route("/getPodcasts.view", methods=["GET", "POST"])
def get_podcasts(u: Optional[str] = None, p: Optional[str] = None, t: Optional[str] = None, s: Optional[str] = None, f: str = "xml", session: Session = Depends(get_session)):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=40, error_msg="Wrong username or password")
    return build_subsonic_response({"podcasts": {}}, format_str=f)


@router.api_route("/getInternetRadioStations", methods=["GET", "POST"])
@router.api_route("/getInternetRadioStations.view", methods=["GET", "POST"])
def get_internet_radio_stations(u: Optional[str] = None, p: Optional[str] = None, t: Optional[str] = None, s: Optional[str] = None, f: str = "xml", session: Session = Depends(get_session)):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=40, error_msg="Wrong username or password")
    from app.models import RadioStation
    fid = get_family_id(user)
    stations = session.exec(
        select(RadioStation).where(or_(RadioStation.family_id == None, RadioStation.family_id == fid))
    ).all()
    items = [
        {"id": str(st.id), "name": st.name, "streamUrl": st.stream_url}
        for st in stations
    ]
    return build_subsonic_response({"internetRadioStations": {"internetRadioStation": items}}, format_str=f)


@router.api_route("/getUser", methods=["GET", "POST"])
@router.api_route("/getUser.view", methods=["GET", "POST"])
def get_subsonic_user(username: Optional[str] = None, u: Optional[str] = None, p: Optional[str] = None, t: Optional[str] = None, s: Optional[str] = None, f: str = "xml", session: Session = Depends(get_session)):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=40, error_msg="Wrong username or password")
    return build_subsonic_response({
        "user": {
            "username": user.username,
            "scrobblingEnabled": True,
            "adminRole": user.role == "admin",
            "settingsRole": True,
            "downloadRole": True,
            "uploadRole": True,
            "playlistRole": True,
            "coverArtRole": True,
            "commentRole": True,
            "podcastRole": False,
            "streamRole": True,
            "jukeboxRole": False,
            "shareRole": True,
        }
    }, format_str=f)


@router.api_route("/scrobble", methods=["GET", "POST"])
@router.api_route("/scrobble.view", methods=["GET", "POST"])
def scrobble_song(id: str = Query(...), submission: bool = True, u: Optional[str] = None, p: Optional[str] = None, t: Optional[str] = None, s: Optional[str] = None, f: str = "xml", session: Session = Depends(get_session)):
    user = authenticate_subsonic(u, p, t, s, session)
    if not user:
        return build_subsonic_response({}, status_str="failed", format_str=f, error_code=40, error_msg="Wrong username or password")
    if submission:
        try:
            tr = _get_fam_track(session, int(id), user)
            if tr:
                tr.play_count = (tr.play_count or 0) + 1
                session.add(tr)
                session.commit()
        except Exception:
            pass
    return build_subsonic_response({}, format_str=f)
