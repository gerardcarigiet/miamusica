import os
import re
from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from sqlmodel import Session, select
from urllib.parse import urlparse
from app.database import init_db, engine
from app.models import User, RadioStation, Track, Favorite
from app.auth import get_password_hash
from app.security import (
    get_real_client_ip,
    get_trusted_forwarded_host,
    get_trusted_forwarded_proto,
)
from app.routers import auth, tracks, stream, import_api, favorites, playlists, radios, recommendations, artists, subsonic, extras, listen_together, suggestions, custom_radios, jukebox_coins, entitlements, tv_devices

app = FastAPI(
    title="Private API",
    version="1.0.0",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)

BLOCKED_IPS: set[str] = set()

@app.middleware("http")
async def block_blacklisted_ips(request: Request, call_next):
    client_ip = get_real_client_ip(request)
    if client_ip in BLOCKED_IPS:
        return Response(content="Forbidden", status_code=403)

    return await call_next(request)


@app.middleware("http")
async def csrf_origin_protection(request: Request, call_next):
    """
    Defense-in-depth CSRF protection: for state-changing requests authenticated
    via cookies (without Bearer/Worker header), require Origin/Referer to match
    allowed origins or the request Host when present.
    """
    if request.method in ("POST", "PUT", "PATCH", "DELETE"):
        has_cookie = "access_token" in request.cookies
        has_header_auth = bool(request.headers.get("authorization"))
        if has_cookie and not has_header_auth and not request.url.path.startswith("/rest/"):
            origin = (request.headers.get("origin") or "").strip()
            referer = (request.headers.get("referer") or "").strip()
            sec_fetch_site = (request.headers.get("sec-fetch-site") or "").strip().lower()
            if sec_fetch_site == "cross-site":
                return Response(content="Forbidden: Cross-Site Request", status_code=403)
            source_url = origin or referer
            peer_host = request.client.host if request.client else ""
            if not source_url:
                if sec_fetch_site not in ("same-origin", "same-site") and peer_host != "testclient":
                    return Response(content="Forbidden: Missing Origin", status_code=403)
            else:
                parsed_src = urlparse(source_url)
                src_origin = f"{parsed_src.scheme}://{parsed_src.netloc}".lower()
                allowed_lower = {o.lower() for o in origins}
                req_host = get_trusted_forwarded_host(request)
                src_host = parsed_src.netloc.lower()
                base_domain = (os.getenv("APP_BASE_DOMAIN") or "").strip().lower().lstrip(".")
                is_wildcard_match = bool(
                    base_domain
                    and parsed_src.scheme == "https"
                    and (src_host == base_domain or src_host.endswith(f".{base_domain}"))
                )
                if src_origin not in allowed_lower and src_host != req_host and not is_wildcard_match:
                    return Response(content="Forbidden: Invalid Origin", status_code=403)
    return await call_next(request)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["X-XSS-Protection"] = "1; mode=block"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["X-Robots-Tag"] = "noindex, nofollow, noarchive"
    response.headers["Permissions-Policy"] = "geolocation=(), camera=(self), microphone=(self)"
    response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
    if get_trusted_forwarded_proto(request) == "https":
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains; preload"
    return response

# Configure strict CORS from environment (no personal domains hardcoded)
def _build_cors_origins() -> list[str]:
    base = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://frontend:3000",
    ]
    app_domain = (os.getenv("APP_DOMAIN") or "").strip()
    if app_domain:
        base.append(f"https://{app_domain}")
    extra = (os.getenv("CORS_ORIGINS") or "").strip()
    if extra:
        for item in extra.split(","):
            item = item.strip()
            if item and item not in base:
                base.append(item)
    return base

origins = _build_cors_origins()
_app_base_domain = (os.getenv("APP_BASE_DOMAIN") or "").strip().lower().lstrip(".")
_cors_origin_regex = (
    rf"^https://([a-z0-9-]+\.)?{re.escape(_app_base_domain)}$"
    if _app_base_domain
    else None
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_origin_regex=_cors_origin_regex,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Range"],
)
app.add_middleware(GZipMiddleware, minimum_size=1024)

DEFAULT_RADIOS = [
    {
        "name": "Radio SRF 3",
        "stream_url": "https://stream.srg-ssr.ch/m/srf3/mp3_128",
        "genre": "Pop / Rock",
        "logo_url": "https://www.srf.ch/static/cms/images/1280x720/5d4f13.jpg"
    },
    {
        "name": "Radio Swiss Pop",
        "stream_url": "http://stream.srg-ssr.ch/m/rsp/mp3_128",
        "genre": "Pop",
        "logo_url": "https://www.radioswisspop.ch/static/rsp/images/logo.png"
    },
    {
        "name": "Radio Swiss Jazz",
        "stream_url": "http://stream.srg-ssr.ch/m/rsj/mp3_128",
        "genre": "Jazz / Blues",
        "logo_url": "https://www.radioswissjazz.ch/static/rsj/images/logo.png"
    },
    {
        "name": "Radio Swiss Classic",
        "stream_url": "http://stream.srg-ssr.ch/m/rsc_de/mp3_128",
        "genre": "Classic",
        "logo_url": "https://www.radioswissclassic.ch/static/rsc/images/logo.png"
    },
    {
        "name": "Virgin Radio Rock Switzerland",
        "stream_url": "https://stream.streambase.ch/vrock/mp3-192/direct/",
        "genre": "Rock",
        "logo_url": "https://ch.az-cdn.ch/static/4.52.1/virginrock/device-icons/48x48.png"
    },
    {
        "name": "Vintage Radio Schweiz",
        "stream_url": "https://vintageradio.ice.infomaniak.ch/vintageradio-high.mp3",
        "genre": "Oldies / Classic Rock",
        "logo_url": "https://www.radio-vintage.com/wp-content/uploads/2020/12/cropped-logo-4.png"
    }
]

@app.on_event("startup")
def on_startup():
    init_db()

    # Optional headless admin bootstrap ONLY when DB has zero users and env vars are explicitly set.
    # Otherwise, the First-Run Setup Wizard lets the owner create the first admin interactively.
    init_user = (os.getenv("INITIAL_ADMIN_USER") or "").strip().lower()
    init_pass = (os.getenv("INITIAL_ADMIN_PASS") or "").strip()

    with Session(engine) as session:
        existing_any = session.exec(select(User).limit(1)).first()
        if not existing_any and init_user and init_pass:
            session.add(
                User(
                    username=init_user,
                    hashed_password=get_password_hash(init_pass),
                    role="admin",
                )
            )
            session.commit()
            print(f"Created initial admin user '{init_user}' from environment.")

        session.commit()

        scan_existing_storage_files()
        extras.ensure_daily_backup()
        try:
            from app.services.storage_service import storage_backend
            storage_backend.check_and_alert_storage_capacity()
        except Exception as e:
            print(f"Initial capacity check note: {e}")

        # Start 24h Autopilot Maintenance Loop (daily DB backup + early storage alert)
        try:
            import asyncio
            async def autopilot_loop():
                while True:
                    await asyncio.sleep(24 * 3600)
                    try:
                        await asyncio.to_thread(extras.ensure_daily_backup)
                        from app.services.storage_service import storage_backend
                        await asyncio.to_thread(storage_backend.check_and_alert_storage_capacity)
                    except Exception as e:
                        print(f"Autopilot maintenance note: {e}")
            asyncio.create_task(autopilot_loop())
        except RuntimeError:
            pass

def scan_existing_storage_files():
    try:
        from app.database import AUDIO_DIR, engine
        from app.routers.import_api import extract_metadata_and_cover
        from app.routers.radios import extract_clean_artist_and_title
        with Session(engine) as session:
            if AUDIO_DIR.exists():
                for file_path in AUDIO_DIR.glob("*"):
                    ext = file_path.suffix.lstrip('.').lower()
                    if ext in ["mp3", "flac", "m4a", "wav", "ogg", "webm", "mp4"]:
                        str_path = str(file_path)
                        from sqlmodel import or_
                        existing = session.exec(
                            select(Track).where(
                                or_(Track.file_path == str_path, Track.file_path.contains(file_path.name))
                            )
                        ).first()
                        if not existing:
                            title, artist, album, duration, cover_url = extract_metadata_and_cover(str_path, file_path.name)
                            c_art, c_tit = extract_clean_artist_and_title(artist, title)
                            if c_art != "Unknown Artist":
                                artist, title = c_art, c_tit
                            track = Track(
                                title=title,
                                artist=artist,
                                album=album,
                                duration=duration,
                                file_path=str_path,
                                cover_path=cover_url,
                                file_format=ext,
                                uploader_id=1
                            )
                            session.add(track)
                            print(f"Auto-indexed audio file: {file_path.name}")
                session.commit()
    except Exception as e:
        print(f"Auto-scan error: {e}")

    import asyncio
    async def radio_poller_loop():
        await asyncio.sleep(5)
        while True:
            try:
                def _poll_once():
                    with Session(engine) as poll_session:
                        from app.routers.radios import poll_and_update_radio_history
                        poll_and_update_radio_history(poll_session)
                await asyncio.to_thread(_poll_once)
            except Exception as e:
                print(f"Background radio poller error: {e}")
            await asyncio.sleep(60)

    asyncio.create_task(radio_poller_loop())

# Include API Routers
app.include_router(auth.router)
app.include_router(tracks.router)
app.include_router(stream.router)
app.include_router(import_api.router)
app.include_router(favorites.router)
app.include_router(playlists.router)
app.include_router(radios.router)
app.include_router(recommendations.router)
app.include_router(artists.router)
app.include_router(subsonic.router)
app.include_router(extras.router)
app.include_router(listen_together.router)
app.include_router(suggestions.router)
app.include_router(custom_radios.router)
app.include_router(jukebox_coins.router)
app.include_router(entitlements.router)
app.include_router(tv_devices.router)

@app.get("/api/health")
def health_check():
    return {"status": "ok", "app": "MiaMusica Backend"}


@app.get("/api/ready")
def readiness_check():
    """Readiness probe verifying live DB connectivity and local disk capacity (< 95%)."""
    from fastapi.responses import JSONResponse
    from sqlalchemy import text
    from app.database import engine
    from app.services.storage_service import storage_backend

    db_ok = False
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
            db_ok = True
    except Exception:
        db_ok = False

    disk = storage_backend.get_disk_capacity_status()
    disk_pct = float(disk.get("used_percent") or disk.get("used_pct") or 0.0)
    disk_ok = disk_pct < 95.0

    if not db_ok or not disk_ok:
        return JSONResponse(
            status_code=503,
            content={"status": "degraded", "db": db_ok, "disk_used_pct": round(disk_pct, 1)},
        )
    return {"status": "ready", "db": True, "disk_used_pct": round(disk_pct, 1)}
