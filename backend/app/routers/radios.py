import os
import re
import uuid
from typing import List, Optional, Tuple
from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks
from pydantic import BaseModel
from sqlmodel import Session, select, or_
from app.database import get_session, engine
from app.models import RadioStation, User, RadioBookmark, ImportJob, RadioHistory, RecommendationFeedback
from app.auth import get_current_user, require_admin
from app.security import validate_public_http_url
from app.services.tenant_service import get_family_id
from app.services.radio_recommendation_service import recommend_radio_stations

router = APIRouter(prefix="/api/radios", tags=["radios"])

class RadioCreate(BaseModel):
    name: str
    stream_url: str
    genre: Optional[str] = "Pop"
    logo_url: Optional[str] = None

class BookmarkCreate(BaseModel):
    title: str
    artist: Optional[str] = "Unknown Artist"
    station_name: Optional[str] = "Radio Stream"


class RadioDismissCreate(BaseModel):
    stream_url: str
    name: Optional[str] = ""

def fetch_radio_stream_title(stream_url: str) -> Optional[Tuple[str, str]]:
    """Reads ICY StreamTitle metadata from live radio stream or station API."""
    import requests

    # Direct API checks for Swiss Radio stations (match host/path, not arbitrary substrings)
    from urllib.parse import urlparse, urljoin
    parsed_stream = urlparse(stream_url or "")
    host_l = (parsed_stream.hostname or "").lower()
    path_segs = {seg.lower() for seg in (parsed_stream.path or "").split("/") if seg}

    if "radioswisspop.ch" in host_l or "rsp" in path_segs or host_l.startswith("rsp."):
        try:
            r = requests.get("https://www.radioswisspop.ch/live/playlist.json", timeout=4)
            if r.status_code == 200:
                data = r.json()
                current = data.get("current_song", {})
                t = current.get("title")
                a = current.get("artist")
                if t and a:
                    return a.strip(), t.strip()
        except Exception:
            pass

    if "radioswissjazz.ch" in host_l or "rsj" in path_segs or host_l.startswith("rsj."):
        try:
            r = requests.get("https://www.radioswissjazz.ch/live/playlist.json", timeout=4)
            if r.status_code == 200:
                data = r.json()
                current = data.get("current_song", {})
                t = current.get("title")
                a = current.get("artist")
                if t and a:
                    return a.strip(), t.strip()
        except Exception:
            pass

    # Generic ICY metadata header check (SSRF-validated per redirect hop + bounded read)
    try:
        current_url = validate_public_http_url(stream_url)
        headers = {"Icy-MetaData": "1", "User-Agent": "MiaMusicaRadio/1.0"}
        r = None
        for _ in range(4):
            resp = requests.get(current_url, headers=headers, stream=True, timeout=5, allow_redirects=False)
            if resp.is_redirect or resp.status_code in (301, 302, 303, 307, 308):
                loc = (resp.headers.get("location") or "").strip()
                resp.close()
                if not loc:
                    return None
                current_url = validate_public_http_url(urljoin(current_url, loc))
                continue
            r = resp
            break
        if r is None:
            return None
        with r:
            if r.status_code == 200:
                metaint_header = r.headers.get("icy-metaint")
                if metaint_header:
                    metaint = int(metaint_header)
                    if 0 < metaint <= 1048576:
                        stream = r.raw
                        stream.read(metaint)
                        meta_len_byte = stream.read(1)
                        if meta_len_byte:
                            meta_length = ord(meta_len_byte) * 16
                            if 0 < meta_length <= 4096:
                                meta_bytes = stream.read(meta_length)
                                meta_str = meta_bytes.decode("utf-8", errors="ignore")
                                match = re.search(r"StreamTitle='([^']+)';", meta_str)
                                if match:
                                    raw_title = match.group(1).strip()
                                    parts = re.split(r'\s+[\-\u2010\u2011\u2012\u2013\u2014\u2015\u02d7:]\s+', raw_title, 1)
                                    if len(parts) == 2:
                                        return parts[0].strip(), parts[1].strip()
                                    else:
                                        return "Radio Stream", raw_title
    except Exception as e:
        print(f"ICY metadata fetch error for {stream_url}: {e}")

    return None

def extract_clean_artist_and_title(artist: str, title: str) -> Tuple[str, str]:
    art = (artist or "").strip()
    tit = (title or "").strip()

    split_pattern = r'\s+[\-\u2010\u2011\u2012\u2013\u2014\u2015\u02d7:]\s+'

    if not art or art.lower() in ["radio stream", "unknown artist", "radio", "live stream"]:
        parts = re.split(split_pattern, tit, 1)
        if len(parts) == 2:
            art, tit = parts[0].strip(), parts[1].strip()

    art = re.sub(r'^(Radio Stream|Vintage Radio|Radio SRF|Radio Swiss Pop)\s*[\-\u02d7:\s]*', '', art, flags=re.I).strip()
    tit = re.sub(r'^(Radio Stream|Vintage Radio|Radio SRF|Radio Swiss Pop)\s*[\-\u02d7:\s]*', '', tit, flags=re.I).strip()

    return art or "Unknown Artist", tit or "Unknown Title"

def poll_and_update_radio_history(session: Session):
    stations = session.exec(select(RadioStation)).all()
    for st in stations:
        try:
            res = fetch_radio_stream_title(st.stream_url)
            if not res:
                continue

            artist, title = res
            artist, title = extract_clean_artist_and_title(artist, title)

            if not title or title in ["Radio Stream", "Live Stream", "Unknown Title"]:
                continue

            # Check latest entry for this station
            latest = session.exec(
                select(RadioHistory)
                .where(RadioHistory.station_name == st.name)
                .order_by(RadioHistory.played_at.desc())
            ).first()

            # If title changed, add new entry
            if not latest or latest.title != title or latest.artist != artist:
                new_entry = RadioHistory(
                    station_name=st.name,
                    title=title,
                    artist=artist
                )
                session.add(new_entry)
                session.commit()
                print(f"Radio history recorded for '{st.name}': '{artist} - {title}'")

                # Keep only last 10 entries per station
                history_entries = session.exec(
                    select(RadioHistory)
                    .where(RadioHistory.station_name == st.name)
                    .order_by(RadioHistory.played_at.desc())
                ).all()

                if len(history_entries) > 10:
                    for old_item in history_entries[10:]:
                        session.delete(old_item)
                    session.commit()
        except Exception as e:
            print(f"Error polling radio station '{st.name}': {e}")

@router.get("", response_model=List[RadioStation])
def get_radio_stations(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    fid = get_family_id(current_user)
    radios = session.exec(
        select(RadioStation)
        .where(or_(RadioStation.family_id == None, RadioStation.family_id == fid))
        .order_by(RadioStation.name.asc())
    ).all()
    return radios

@router.get("/discover")
def discover_radio_stations(
    country: Optional[str] = "CH",
    tag: Optional[str] = None,
    q: Optional[str] = None,
    limit: int = 24,
    current_user: User = Depends(get_current_user),
):
    """Search 40,000+ worldwide radio stations via open-source radio-browser.info."""
    import requests

    safe_limit = max(6, min(limit, 50))
    params = {
        "hidebroken": "true",
        "order": "clickcount",
        "reverse": "true",
        "limit": str(safe_limit * 2),
    }
    if country and country.strip().upper() != "ALL":
        params["countrycode"] = country.strip().upper()[:2]
    if tag and tag.strip().lower() not in ("", "alle", "all"):
        params["tag"] = tag.strip().lower()[:40]
    if q and q.strip():
        params["name"] = q.strip()[:80]

    mirrors = [
        "https://de1.api.radio-browser.info/json/stations/search",
        "https://at1.api.radio-browser.info/json/stations/search",
        "https://nl1.api.radio-browser.info/json/stations/search",
    ]
    raw_items = None
    for endpoint in mirrors:
        try:
            r = requests.get(
                endpoint,
                params=params,
                headers={"User-Agent": "MiaMusica/1.0 (+https://github.com/gerardcarigiet/miamusica)"},
                timeout=6,
            )
            if r.status_code == 200:
                raw_items = r.json()
                break
        except Exception:
            continue

    if raw_items is None:
        raise HTTPException(status_code=502, detail="Radio-Verzeichnis aktuell nicht erreichbar.")

    stations = []
    seen_urls = set()
    for item in raw_items:
        stream_url = (item.get("url_resolved") or item.get("url") or "").strip()
        if not stream_url or stream_url in seen_urls:
            continue
        # Prefer HTTPS streams so browsers don't block mixed content
        if not stream_url.lower().startswith("https://"):
            continue
        name = (item.get("name") or "").strip()
        if not name:
            continue
        seen_urls.add(stream_url)
        tags_raw = (item.get("tags") or "").strip()
        genre_label = ", ".join([t.strip().title() for t in tags_raw.split(",") if t.strip()][:2]) or "Web Radio"
        logo = (item.get("favicon") or "").strip()
        if logo and not logo.lower().startswith("https://"):
            logo = ""
        stations.append({
            "uuid": item.get("stationuuid") or stream_url,
            "name": name[:120],
            "stream_url": stream_url,
            "genre": genre_label[:60],
            "logo_url": logo or None,
            "country": (item.get("country") or "").strip(),
            "countrycode": (item.get("countrycode") or "").strip().upper(),
            "bitrate": int(item.get("bitrate") or 0),
            "codec": (item.get("codec") or "").strip().upper(),
            "votes": int(item.get("votes") or 0),
        })
        if len(stations) >= safe_limit:
            break

    return {"stations": stations}


@router.get("/recommended")
def get_recommended_radio_stations(
    scope: str = "dach",
    tag: Optional[str] = None,
    limit: int = 6,
    refresh_token: Optional[str] = None,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Personalized radio station recommendations based on the user's music favorites & taste DNA."""
    return recommend_radio_stations(
        session=session,
        current_user=current_user,
        scope=scope,
        focus_tag=tag,
        limit=limit,
        refresh_token=refresh_token,
    )


@router.post("/recommended/dismiss")
def dismiss_recommended_radio_station(
    payload: RadioDismissCreate,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Hide a recommended radio station permanently for the current user."""
    from urllib.parse import urlparse

    raw_url = (payload.stream_url or "").strip()
    parsed = urlparse(raw_url)
    if not raw_url or parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise HTTPException(status_code=400, detail="Ungültige Stream-URL.")
    safe_url = raw_url[:500]

    norm_key = f"radio::{safe_url.lower()}"
    existing = session.exec(
        select(RecommendationFeedback).where(
            RecommendationFeedback.user_id == current_user.id,
            RecommendationFeedback.source == "radio",
            RecommendationFeedback.norm_key == norm_key,
            RecommendationFeedback.action == "dismiss",
        )
    ).first()
    if not existing:
        fb = RecommendationFeedback(
            user_id=current_user.id,
            source="radio",
            track_id=None,
            artist=(payload.name or "Web Radio").strip()[:120],
            title=safe_url[:500],
            norm_key=norm_key[:500],
            action="dismiss",
        )
        session.add(fb)
        session.commit()
    return {"status": "ok"}


@router.post("", response_model=RadioStation)
def create_radio_station(
    payload: RadioCreate,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    try:
        safe_stream_url = validate_public_http_url(payload.stream_url)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=f"Ungültige Stream-URL: {e}")

    fid = get_family_id(current_user)
    existing = session.exec(
        select(RadioStation).where(
            RadioStation.stream_url == safe_stream_url,
            or_(RadioStation.family_id == None, RadioStation.family_id == fid),
        )
    ).first()
    if existing:
        return existing

    safe_logo_url = None
    if payload.logo_url and payload.logo_url.strip():
        try:
            safe_logo_url = validate_public_http_url(payload.logo_url)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=f"Ungültige Logo-URL: {e}")

    radio = RadioStation(
        family_id=fid,
        name=payload.name.strip()[:120],
        stream_url=safe_stream_url,
        genre=(payload.genre or "General").strip()[:60],
        logo_url=safe_logo_url
    )
    session.add(radio)
    session.commit()
    session.refresh(radio)
    return radio

def _allowed_radio_station_names(session: Session, user: User) -> set[str]:
    from app.services.tenant_service import get_family_id
    fid = get_family_id(user)
    rows = session.exec(
        select(RadioStation.name).where(
            (RadioStation.family_id == None) | (RadioStation.family_id == fid)  # noqa: E711
        )
    ).all()
    return {str(n) for n in rows if n}


@router.get("/history")
def get_radio_history(
    station: Optional[str] = None,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    allowed_names = _allowed_radio_station_names(session, current_user)
    if not allowed_names:
        return []
    statement = select(RadioHistory).where(RadioHistory.station_name.in_(allowed_names))
    if station and station.strip():
        statement = statement.where(RadioHistory.station_name.ilike(f"%{station.strip()}%"))

    history = session.exec(statement.order_by(RadioHistory.played_at.desc()).limit(30)).all()
    if station and not history:
        # Fallback if no specific history for this station yet
        history = session.exec(
            select(RadioHistory)
            .where(RadioHistory.station_name.in_(allowed_names))
            .order_by(RadioHistory.played_at.desc())
            .limit(30)
        ).all()
    return history

@router.post("/history/{history_id}/bookmark", response_model=RadioBookmark)
def bookmark_from_history(
    history_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    hist_entry = session.get(RadioHistory, history_id)
    if not hist_entry or hist_entry.station_name not in _allowed_radio_station_names(session, current_user):
        raise HTTPException(status_code=404, detail="Historien-Eintrag nicht gefunden")

    clean_art, clean_tit = extract_clean_artist_and_title(hist_entry.artist, hist_entry.title)

    bookmark = RadioBookmark(
        user_id=current_user.id,
        title=clean_tit,
        artist=clean_art,
        station_name=hist_entry.station_name
    )
    session.add(bookmark)
    session.commit()
    session.refresh(bookmark)
    return bookmark

@router.get("/bookmarks", response_model=List[RadioBookmark])
def get_radio_bookmarks(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    bookmarks = session.exec(
        select(RadioBookmark)
        .where(RadioBookmark.user_id == current_user.id)
        .order_by(RadioBookmark.created_at.desc())
    ).all()
    
    # Auto-clean any legacy bookmarks with "Radio Stream" artist
    updated = False
    for bm in bookmarks:
        c_art, c_tit = extract_clean_artist_and_title(bm.artist, bm.title)
        if bm.artist != c_art or bm.title != c_tit:
            bm.artist = c_art
            bm.title = c_tit
            session.add(bm)
            updated = True
    if updated:
        session.commit()

    return bookmarks

@router.post("/bookmarks", response_model=RadioBookmark)
def create_radio_bookmark(
    payload: BookmarkCreate,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    clean_art, clean_tit = extract_clean_artist_and_title(payload.artist or "Unknown Artist", payload.title)
    bookmark = RadioBookmark(
        user_id=current_user.id,
        title=clean_tit,
        artist=clean_art,
        station_name=(payload.station_name or "Radio Stream").strip()
    )
    session.add(bookmark)
    session.commit()
    session.refresh(bookmark)
    return bookmark

@router.delete("/bookmarks/{bookmark_id}")
def delete_radio_bookmark(
    bookmark_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    bookmark = session.get(RadioBookmark, bookmark_id)
    if not bookmark or bookmark.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Bookmark nicht gefunden")
    session.delete(bookmark)
    session.commit()
    return {"status": "ok"}
