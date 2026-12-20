import hashlib
import os
import re
import threading
import time
import requests
from typing import Optional, List, Tuple, Dict
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import FileResponse
from sqlmodel import Session, select
from app.database import get_session, engine, COVERS_DIR
from app.models import ArtistStory, Track, User
from app.auth import get_current_user

router = APIRouter(prefix="/api/artists", tags=["artists"])

ARTISTS_COVERS_DIR = COVERS_DIR / "artists"
ARTISTS_COVERS_DIR.mkdir(parents=True, exist_ok=True)

_ARTIST_PHOTO_JOB: Dict[str, object] = {
    "running": False,
    "total": 0,
    "processed": 0,
    "updated": 0,
    "skipped": 0,
    "failed": 0,
    "current_artist": "",
}
_ARTIST_PHOTO_LOCK = threading.Lock()


def artist_photo_slug(artist_name: str) -> str:
    norm = re.sub(r"\s+", " ", (artist_name or "").strip().lower())
    return hashlib.md5(norm.encode("utf-8")).hexdigest()[:16]


def _artist_photo_path(slug: str):
    return ARTISTS_COVERS_DIR / f"{slug}.jpg"


def _fetch_deezer_artist_photo(artist_name: str) -> Optional[bytes]:
    try:
        res = requests.get(
            "https://api.deezer.com/search/artist",
            params={"q": artist_name, "limit": 5},
            headers={"User-Agent": "MiaMusicaApp/1.0"},
            timeout=6,
        )
        if res.status_code != 200:
            return None
        items = res.json().get("data") or []
        if not items:
            return None
        target = artist_name.strip().lower()
        chosen = items[0]
        for item in items:
            if (item.get("name") or "").strip().lower() == target:
                chosen = item
                break
        img_url = chosen.get("picture_big") or chosen.get("picture_medium") or chosen.get("picture")
        if not img_url or "images.deezer.com/images/artist//" in img_url:
            return None
        img_res = requests.get(img_url, headers={"User-Agent": "MiaMusicaApp/1.0"}, timeout=8)
        if img_res.status_code == 200 and len(img_res.content) > 2000:
            return img_res.content
    except Exception as e:
        print(f"[ArtistPhoto] Deezer error for '{artist_name}': {e}")
    return None


def _fetch_wikipedia_artist_photo(artist_name: str) -> Optional[bytes]:
    headers = {"User-Agent": "MiaMusicaApp/1.0 (selfhosted music library)"}
    for lang in ("de", "en"):
        try:
            url = f"https://{lang}.wikipedia.org/w/api.php"
            res = requests.get(
                url,
                params={
                    "action": "query",
                    "generator": "search",
                    "gsrsearch": f"{artist_name} musician OR band OR singer",
                    "gsrlimit": 2,
                    "prop": "pageimages",
                    "pithumbsize": 500,
                    "format": "json",
                },
                headers=headers,
                timeout=6,
            )
            if res.status_code != 200:
                continue
            pages = (res.json().get("query") or {}).get("pages") or {}
            for page in pages.values():
                thumb = (page.get("thumbnail") or {}).get("source")
                if thumb:
                    img_res = requests.get(thumb, headers=headers, timeout=8)
                    if img_res.status_code == 200 and len(img_res.content) > 2000:
                        return img_res.content
        except Exception as e:
            print(f"[ArtistPhoto] Wikipedia ({lang}) error for '{artist_name}': {e}")
    return None


def fetch_and_cache_artist_photo(artist_name: str, force: bool = False) -> Optional[str]:
    clean = (artist_name or "").strip()
    if not clean or clean.lower() in {"unknown", "unknown artist", "unbekannt", "unbekannter künstler", "various artists"}:
        return None
    slug = artist_photo_slug(clean)
    out_path = _artist_photo_path(slug)
    if out_path.exists() and out_path.stat().st_size > 2000 and not force:
        return slug

    # Primary artist if featuring/collaboration string
    primary = re.split(r"\s+(?:feat\.?|ft\.?|&|x)\s+|,", clean, maxsplit=1, flags=re.IGNORECASE)[0].strip() or clean

    img_bytes = _fetch_deezer_artist_photo(clean)
    if not img_bytes and primary.lower() != clean.lower():
        img_bytes = _fetch_deezer_artist_photo(primary)
    if not img_bytes:
        img_bytes = _fetch_wikipedia_artist_photo(primary)

    if img_bytes:
        ARTISTS_COVERS_DIR.mkdir(parents=True, exist_ok=True)
        out_path.write_bytes(img_bytes)
        return slug
    return None


def _run_artist_photo_batch(force: bool = False, family_id: Optional[int] = None):
    try:
        with Session(engine) as session:
            stmt = select(Track)
            if family_id is not None:
                stmt = stmt.where(Track.family_id == family_id)
            tracks = session.exec(stmt).all()
            unique_artists = sorted(
                {
                    (t.artist or "").strip()
                    for t in tracks
                    if (t.artist or "").strip()
                    and (t.artist or "").strip().lower()
                    not in {"unknown", "unknown artist", "unbekannt", "unbekannter künstler", "various artists"}
                }
            )

        with _ARTIST_PHOTO_LOCK:
            _ARTIST_PHOTO_JOB.update({
                "running": True,
                "total": len(unique_artists),
                "processed": 0,
                "updated": 0,
                "skipped": 0,
                "failed": 0,
                "current_artist": "",
            })

        for artist_name in unique_artists:
            with _ARTIST_PHOTO_LOCK:
                _ARTIST_PHOTO_JOB["current_artist"] = artist_name
            slug = artist_photo_slug(artist_name)
            existing = _artist_photo_path(slug)
            if existing.exists() and existing.stat().st_size > 2000 and not force:
                with _ARTIST_PHOTO_LOCK:
                    _ARTIST_PHOTO_JOB["skipped"] = int(_ARTIST_PHOTO_JOB["skipped"]) + 1
                    _ARTIST_PHOTO_JOB["processed"] = int(_ARTIST_PHOTO_JOB["processed"]) + 1
                continue

            fetched_slug = fetch_and_cache_artist_photo(artist_name, force=force)
            with _ARTIST_PHOTO_LOCK:
                if fetched_slug:
                    _ARTIST_PHOTO_JOB["updated"] = int(_ARTIST_PHOTO_JOB["updated"]) + 1
                else:
                    _ARTIST_PHOTO_JOB["failed"] = int(_ARTIST_PHOTO_JOB["failed"]) + 1
                _ARTIST_PHOTO_JOB["processed"] = int(_ARTIST_PHOTO_JOB["processed"]) + 1
            time.sleep(0.15)
    finally:
        with _ARTIST_PHOTO_LOCK:
            _ARTIST_PHOTO_JOB["running"] = False
            _ARTIST_PHOTO_JOB["current_artist"] = ""

KNOWN_CHANNELS = {
    "paste magazine", "npr music", "kexp", "colors", "tiny desk", 
    "audiotree", "vocaloid", "vevo", "unknown artist", "unknown"
}

def clean_artist_and_title(artist: str, title: Optional[str]) -> Tuple[str, str]:
    """Extract real artist and title if artist field contains a channel name or video title."""
    clean_art = (artist or "").strip()
    clean_tit = (title or "").strip()

    # If artist is a channel name or generic, check if title contains "Artist - Title" or "Artist: Title"
    if not clean_art or clean_art.lower() in KNOWN_CHANNELS or any(kw in clean_art.lower() for kw in ["magazine", "studio", "records"]):
        if clean_tit:
            # Common patterns: "Artist - Song Title", "Artist: Song Title", "Song Title | Artist"
            if " - " in clean_tit:
                parts = clean_tit.split(" - ", 1)
                clean_art = parts[0].strip()
                clean_tit = parts[1].strip()
            elif " | " in clean_tit:
                parts = clean_tit.split(" | ", 1)
                clean_art = parts[0].strip()
                clean_tit = parts[1].strip()

    # Clean title from trailing tags like "| Paste Studio NYC (2020)" or "(Official Video)"
    clean_tit = re.sub(r'\s*[\(\|\[].*?[\)\|\]]', '', clean_tit).strip()
    return clean_art or "Unbekannter Künstler", clean_tit or "Unbekannter Titel"

def fetch_itunes_song_metadata(artist_name: str, song_title: str) -> Optional[dict]:
    """Fetch song and album metadata from iTunes Search API."""
    try:
        url = "https://itunes.apple.com/search"
        query = f"{artist_name} {song_title}".strip()
        params = {"term": query, "entity": "song", "limit": 1}
        res = requests.get(url, params=params, headers={"User-Agent": "MiaMusicaApp/1.0"}, timeout=5)
        if res.status_code == 200:
            results = res.json().get("results", [])
            if results:
                match = results[0]
                release_year = ""
                if match.get("releaseDate"):
                    release_year = match["releaseDate"][:4]
                return {
                    "track_name": match.get("trackName"),
                    "artist_name": match.get("artistName"),
                    "album_name": match.get("collectionName"),
                    "genre": match.get("primaryGenreName"),
                    "release_year": release_year,
                    "preview_url": match.get("previewUrl")
                }
    except Exception as e:
        print(f"iTunes song fetch error for '{artist_name} - {song_title}': {e}")
    return None

def fetch_wikipedia_summary(query: str) -> Optional[str]:
    """Fetch introductory summary text from Wikipedia (German then English fallback)."""
    headers = {"User-Agent": "MiaMusicaApp/1.0 (family music app)"}
    
    for lang in ["de", "en"]:
        try:
            search_url = f"https://{lang}.wikipedia.org/w/api.php"
            search_params = {
                "action": "query",
                "list": "search",
                "srsearch": query,
                "format": "json"
            }
            res = requests.get(search_url, params=search_params, headers=headers, timeout=5)
            if res.status_code == 200:
                search_results = res.json().get("query", {}).get("search", [])
                if search_results:
                    page_title = search_results[0].get("title")
                    extract_params = {
                        "action": "query",
                        "prop": "extracts",
                        "exintro": True,
                        "explaintext": True,
                        "titles": page_title,
                        "format": "json"
                    }
                    res_ext = requests.get(search_url, params=extract_params, headers=headers, timeout=5)
                    if res_ext.status_code == 200:
                        pages = res_ext.json().get("query", {}).get("pages", {})
                        for page_id, page_data in pages.items():
                            extract = page_data.get("extract", "")
                            if extract and len(extract.strip()) > 40:
                                return extract.strip()
        except Exception as e:
            print(f"Error fetching {lang}.wikipedia extract for '{query}': {e}")

    return None

def fetch_musicbrainz_trivia(artist_name: str) -> Optional[dict]:
    """Fetch additional metadata from MusicBrainz API."""
    headers = {"User-Agent": "MiaMusicaApp/1.0 (family music app)"}
    try:
        url = "https://musicbrainz.org/ws/2/artist/"
        params = {"query": f'artist:"{artist_name}"', "fmt": "json"}
        res = requests.get(url, params=params, headers=headers, timeout=5)
        if res.status_code == 200:
            artists = res.json().get("artists", [])
            if artists:
                best_match = artists[0]
                return {
                    "type": best_match.get("type", "Musikkünstler"),
                    "country": best_match.get("country", ""),
                    "life_span": best_match.get("life-span", {}),
                    "tags": [t.get("name") for t in best_match.get("tags", [])[:5]]
                }
    except Exception as e:
        print(f"Error fetching MusicBrainz trivia for {artist_name}: {e}")
    return None

def generate_song_focused_stories(
    artist_name: str, 
    song_title: str, 
    album_name: Optional[str],
    song_wiki: Optional[str], 
    artist_wiki: Optional[str], 
    itunes_data: Optional[dict], 
    mb_data: Optional[dict]
) -> List[str]:
    """Synthesize 3 structured, song-focused story cards."""
    stories = []

    # Prepare sentences from song wiki if available
    song_sentences = []
    if song_wiki:
        clean_text = re.sub(r'\[\d+\]', '', song_wiki)
        song_sentences = [s.strip() for s in re.split(r'(?<=[.!?])\s+', clean_text) if len(s.strip()) > 20]

    # Prepare sentences from artist wiki
    artist_sentences = []
    if artist_wiki:
        clean_text = re.sub(r'\[\d+\]', '', artist_wiki)
        artist_sentences = [s.strip() for s in re.split(r'(?<=[.!?])\s+', clean_text) if len(s.strip()) > 20]

    # --- CARD 1: Die Geschichte hinter dem Song ---
    if song_sentences:
        s1 = song_sentences[0]
        if len(song_sentences) > 1 and len(s1) < 110:
            s1 += " " + song_sentences[1]
        stories.append(f"🎵 **Die Geschichte hinter dem Song ({song_title}):** {s1}")
    elif itunes_data and itunes_data.get("release_year"):
        yr = itunes_data.get("release_year")
        gnr = itunes_data.get("genre", "Musik")
        alb = itunes_data.get("album_name") or album_name
        alb_text = f" auf dem Album »{alb}«" if alb else ""
        stories.append(f"🎵 **Die Geschichte hinter dem Song ({song_title}):** Der Titel wurde {yr} veröffentlicht{alb_text} und begeistert im Genre {gnr} mit unverwechselbarer Dynamik.")
    else:
        stories.append(f"🎵 **Die Geschichte hinter dem Song ({song_title}):** Ein ausdrucksstarker Titel von {artist_name}, der durch seine Melodieführung und sein Arrangement heraussticht.")

    # --- CARD 2: Künstler & Musikstil ---
    if artist_sentences:
        s2 = artist_sentences[0]
        if len(artist_sentences) > 1 and len(s2) < 110:
            s2 += " " + artist_sentences[1]
        stories.append(f"🚀 **Künstler & Musikstil:** {s2}")
    elif mb_data and mb_data.get("country"):
        country = mb_data.get("country")
        art_type = mb_data.get("type", "Musiker")
        genres = ", ".join(mb_data.get("tags", []))
        genre_text = f" im Bereich {genres}" if genres else ""
        stories.append(f"🚀 **Künstler & Musikstil:** {artist_name} ist ein(e) {art_type} aus {country}{genre_text}, bekannt für mitreißende Live-Performances und klangliche Tiefe.")
    else:
        stories.append(f"🚀 **Künstler & Musikstil:** {artist_name} prägt die Musikwelt mit charakteristischen Kompositionen und einzigartigen Soundelementen.")

    # --- CARD 3: Album & Besonderheiten ---
    alb_display = (itunes_data and itunes_data.get("album_name")) or album_name
    if song_sentences and len(song_sentences) >= 2:
        s3 = song_sentences[1] if len(song_sentences) > 2 else song_sentences[-1]
        stories.append(f"⭐ **Album & Besonderheiten:** {s3}")
    elif artist_sentences and len(artist_sentences) >= 3:
        s3 = artist_sentences[2]
        stories.append(f"⭐ **Album & Besonderheiten:** {s3}")
    elif alb_display:
        stories.append(f"⭐ **Album & Besonderheiten:** Der Song ist Teil des Albums »{alb_display}« und zählt zu den besonders beliebten Werken im Repertoire von {artist_name}.")
    else:
        stories.append(f"⭐ **Album & Besonderheiten:** Spannendes Detail: Dieser Titel gehört zu den meistgehörten Favoriten in der MiaMusica Familiensammlung.")

    return stories[:3]

@router.get("/stories")
def get_artist_stories(
    artist: str, 
    title: Optional[str] = None, 
    album: Optional[str] = None,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    real_artist, real_title = clean_artist_and_title(artist, title)
    
    if not real_artist or real_artist.lower() in ["unbekannter künstler", "unknown artist"]:
        return {
            "artist_name": "Unbekannter Künstler",
            "track_title": real_title,
            "stories": [
                "🎵 **Die Geschichte hinter dem Song:** Zu diesem Titel wurden noch keine Metadaten gefunden.",
                "🚀 **Künstler & Musikstil:** Nutze die Erkennung (✨ Metadaten), um Titel und Künstler automatisch zu ergänzen.",
                "⭐ **Besonderheiten & Trivia:** Sobald der Künstler ergänzt ist, werden hier automatisch die Top 3 Hintergrundgeschichten geladen."
            ],
            "source": "MiaMusica System"
        }

    # Check cache in DB by artist + title
    statement = select(ArtistStory).where(
        ArtistStory.artist_name.ilike(real_artist),
        ArtistStory.track_title.ilike(real_title)
    )
    existing = session.exec(statement).first()
    if existing:
        return {
            "artist_name": existing.artist_name,
            "track_title": existing.track_title or real_title,
            "stories": [existing.story_1, existing.story_2, existing.story_3],
            "source": existing.source_info
        }

    # Online Scrape / Fetch
    song_query = f"{real_artist} {real_title}".strip()
    song_wiki = fetch_wikipedia_summary(song_query)
    artist_wiki = fetch_wikipedia_summary(real_artist)
    itunes_data = fetch_itunes_song_metadata(real_artist, real_title)
    mb_data = fetch_musicbrainz_trivia(real_artist)

    stories = generate_song_focused_stories(
        artist_name=real_artist,
        song_title=real_title,
        album_name=album,
        song_wiki=song_wiki,
        artist_wiki=artist_wiki,
        itunes_data=itunes_data,
        mb_data=mb_data
    )

    sources = []
    if song_wiki or artist_wiki:
        sources.append("Wikipedia")
    if itunes_data:
        sources.append("iTunes")
    if mb_data:
        sources.append("MusicBrainz")
    source_info = " & ".join(sources) if sources else "MiaMusica Auto Metadata"

    # Save cache to SQLite
    try:
        new_story = ArtistStory(
            artist_name=real_artist,
            track_title=real_title,
            story_1=stories[0],
            story_2=stories[1],
            story_3=stories[2],
            source_info=source_info
        )
        session.add(new_story)
        session.commit()
    except Exception as e:
        print(f"Error saving ArtistStory to DB: {e}")
        session.rollback()

    return {
        "artist_name": real_artist,
        "track_title": real_title,
        "stories": stories,
        "source": source_info
    }


@router.get("/photos")
def list_artist_photos(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    from app.services.tenant_service import get_family_id
    tracks = session.exec(select(Track).where(Track.family_id == get_family_id(current_user))).all()
    unique_artists = {(t.artist or "").strip() for t in tracks if (t.artist or "").strip()}
    photos: Dict[str, str] = {}
    for art in unique_artists:
        slug = artist_photo_slug(art)
        p = _artist_photo_path(slug)
        if p.exists() and p.stat().st_size > 2000:
            photos[art] = f"/api/artists/photo/{slug}"
    return {
        "photos": photos,
        "total_artists": len(unique_artists),
        "with_photos": len(photos),
    }


@router.get("/photo/{slug}")
def get_artist_photo(
    slug: str,
    current_user: User = Depends(get_current_user),
):
    clean_slug = re.sub(r"[^a-f0-9]", "", slug.lower())
    if not clean_slug:
        raise HTTPException(status_code=404, detail="Artist photo not found")
    photo_file = _artist_photo_path(clean_slug)
    if not photo_file.exists():
        raise HTTPException(status_code=404, detail="Artist photo not found")
    return FileResponse(
        path=photo_file,
        media_type="image/jpeg",
        headers={"Cache-Control": "private, max-age=604800"},
    )


@router.post("/fetch-photos")
def start_fetch_artist_photos(
    force: bool = False,
    current_user: User = Depends(get_current_user),
):
    from app.services.tenant_service import get_family_id
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Admin privileges required")
    fid = get_family_id(current_user)
    with _ARTIST_PHOTO_LOCK:
        if _ARTIST_PHOTO_JOB["running"]:
            if _ARTIST_PHOTO_JOB.get("family_id") == fid:
                return {"status": "already_running", **_ARTIST_PHOTO_JOB}
            return {
                "status": "busy",
                "running": False,
                "total": 0,
                "done": 0,
                "fetched": 0,
                "skipped": 0,
                "current_artist": "",
                "message": "Ein Foto-Scan läuft gerade. Bitte versuche es in einem Moment erneut.",
            }
        _ARTIST_PHOTO_JOB["running"] = True
        _ARTIST_PHOTO_JOB["family_id"] = fid

    thread = threading.Thread(target=_run_artist_photo_batch, args=(force, fid), daemon=True)
    thread.start()
    return {"status": "started", **_ARTIST_PHOTO_JOB}


@router.get("/fetch-photos/status")
def get_fetch_artist_photos_status(
    current_user: User = Depends(get_current_user),
):
    from app.services.tenant_service import get_family_id
    from app.auth import is_superadmin
    with _ARTIST_PHOTO_LOCK:
        st = dict(_ARTIST_PHOTO_JOB)
    if not is_superadmin(current_user) and st.get("family_id") not in (None, get_family_id(current_user)):
        return {"running": False, "total": 0, "done": 0, "fetched": 0, "skipped": 0, "current_artist": ""}
    return st
