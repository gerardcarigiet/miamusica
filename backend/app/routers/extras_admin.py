import os
import time
from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

import requests
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlmodel import Session, select

from app.auth import get_current_user, is_superadmin
from app.database import get_session
from app.models import Family, FeatureEvent, ImportJob, PlayEvent, Track, User
from app.services.plan_service import ALLOWED_FEATURE_EVENT_KEYS, get_user_plan_status
from app.services.storage_service import storage_backend
from app.services.tenant_service import get_family_id, serialize_family_summary

router = APIRouter()


class FeatureEventRequest(BaseModel):
    feature_key: str


@router.get("/plan")
def get_plan_status(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Return active release mode (open_beta / freemium + 30-day reverse trial), features, billing, and family quota."""
    from app.routers.entitlements import get_public_billing_products

    fid = get_family_id(current_user)
    fam = session.get(Family, fid)
    status_data = get_user_plan_status(current_user, family=fam)
    status_data["family"] = serialize_family_summary(session, fid)
    static_portal_url = (os.getenv("STRIPE_CUSTOMER_PORTAL_URL") or "").strip() or None
    has_stripe_key = bool((os.getenv("STRIPE_SECRET_KEY") or "").strip())
    has_customer_id = bool(
        (getattr(current_user, "stripe_customer_id", None) or "").strip()
        or (fam and (getattr(fam, "stripe_customer_id", None) or "").strip())
    )
    status_data["customer_portal_url"] = static_portal_url
    status_data["billing"] = {
        "provider": "stripe",
        "portal_available": bool((has_stripe_key and has_customer_id) or static_portal_url),
        "products": get_public_billing_products(),
    }
    return status_data


@router.post("/feature-event")
def record_feature_event(
    payload: FeatureEventRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Record a lightweight, local-only feature usage event to guide product improvements."""
    key = (payload.feature_key or "").strip().lower()
    if key not in ALLOWED_FEATURE_EVENT_KEYS:
        return {"status": "ignored"}
    session.add(FeatureEvent(user_id=current_user.id, feature_key=key))
    session.commit()
    return {"status": "ok"}


@router.get("/feature-stats")
def get_feature_stats(
    days: int = 30,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Return local feature usage ranking (superadmin only) to see which features users love most."""
    if not is_superadmin(current_user):
        raise HTTPException(status_code=403, detail="Superadmin access required.")
    since = datetime.now(timezone.utc) - timedelta(days=max(1, min(days, 365)))
    rows = session.exec(select(FeatureEvent).where(FeatureEvent.created_at >= since)).all()
    counts = Counter(r.feature_key for r in rows)
    return {
        "days": days,
        "total_events": len(rows),
        "top_features": [{"feature": k, "uses": v} for k, v in counts.most_common(15)],
    }


_GITHUB_KPI_CACHE: Dict[str, Any] = {"ts": 0.0, "data": None}


def _fetch_github_kpis() -> Dict[str, Any]:
    now = time.monotonic()
    if _GITHUB_KPI_CACHE["data"] is not None and (now - _GITHUB_KPI_CACHE["ts"]) < 600:
        return _GITHUB_KPI_CACHE["data"]

    repo = os.getenv("GITHUB_REPO", "gerardcarigiet/miamusica").strip()
    result: Dict[str, Any] = {
        "repo": repo,
        "repo_public": False,
        "stars": 0,
        "forks": 0,
        "open_issues": 0,
        "total_downloads": 0,
        "by_platform": {"mac": 0, "windows": 0, "linux": 0, "other": 0},
        "latest_tag": None,
    }
    try:
        headers = {"User-Agent": "MiaMusica-KPI/1.0"}
        r_repo = requests.get(f"https://api.github.com/repos/{repo}", headers=headers, timeout=5)
        if r_repo.status_code == 200:
            d = r_repo.json()
            result["repo_public"] = True
            result["stars"] = int(d.get("stargazers_count") or 0)
            result["forks"] = int(d.get("forks_count") or 0)
            result["open_issues"] = int(d.get("open_issues_count") or 0)

            r_rel = requests.get(f"https://api.github.com/repos/{repo}/releases", headers=headers, timeout=5)
            if r_rel.status_code == 200:
                rels = r_rel.json() or []
                if rels:
                    result["latest_tag"] = rels[0].get("tag_name")
                for rel in rels:
                    for asset in rel.get("assets") or []:
                        name = (asset.get("name") or "").lower()
                        cnt = int(asset.get("download_count") or 0)
                        result["total_downloads"] += cnt
                        if name.endswith(".dmg") or "-mac." in name or "arm64.zip" in name:
                            result["by_platform"]["mac"] += cnt
                        elif name.endswith(".exe") or name.endswith(".msi"):
                            result["by_platform"]["windows"] += cnt
                        elif name.endswith(".appimage") or name.endswith(".deb"):
                            result["by_platform"]["linux"] += cnt
                        else:
                            result["by_platform"]["other"] += cnt
    except Exception:
        pass

    _GITHUB_KPI_CACHE["ts"] = now
    _GITHUB_KPI_CACHE["data"] = result
    return result


@router.get("/admin-kpis")
def get_admin_kpis(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Comprehensive Developer / Founder KPI Dashboard (superadmin only)."""
    if not is_superadmin(current_user):
        raise HTTPException(status_code=403, detail="Superadmin access required.")

    from app.services.notify_service import is_push_configured
    from app.services.plan_service import get_release_mode

    now = datetime.now(timezone.utc)
    since_24h = now - timedelta(days=1)
    since_7d = now - timedelta(days=7)
    since_30d = now - timedelta(days=30)

    users = session.exec(select(User)).all()
    tracks = session.exec(select(Track)).all()
    play_events = session.exec(select(PlayEvent)).all()
    feature_events_30d = session.exec(
        select(FeatureEvent).where(FeatureEvent.created_at >= since_30d)
    ).all()
    failed_imports_24h = session.exec(
        select(ImportJob).where(
            ImportJob.status == "failed",
            ImportJob.created_at >= since_24h,
        )
    ).all()

    def _as_utc(dt: Optional[datetime]) -> datetime:
        if not dt:
            return datetime.min.replace(tzinfo=timezone.utc)
        return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)

    dau_set, wau_set, mau_set = set(), set(), set()
    plays_24h = plays_7d = plays_30d = 0
    track_plays_7d: Counter = Counter()

    for ev in play_events:
        ts = _as_utc(ev.played_at)
        if ts >= since_30d:
            plays_30d += 1
            if ev.user_id:
                mau_set.add(ev.user_id)
        if ts >= since_7d:
            plays_7d += 1
            if ev.user_id:
                wau_set.add(ev.user_id)
            if ev.track_id:
                track_plays_7d[ev.track_id] += 1
        if ts >= since_24h:
            plays_24h += 1
            if ev.user_id:
                dau_set.add(ev.user_id)

    track_map = {t.id: t for t in tracks}
    top_tracks_7d = []
    for tid, cnt in track_plays_7d.most_common(5):
        t = track_map.get(tid)
        if t:
            top_tracks_7d.append({"id": t.id, "title": t.title, "artist": t.artist, "plays": cnt})

    total_tracks = len(tracks)
    denom = max(1, total_tracks)
    with_cover = sum(1 for t in tracks if t.cover_path)
    with_year = sum(1 for t in tracks if t.release_year)
    with_analysis = sum(1 for t in tracks if t.bpm is not None)
    with_track_num = sum(1 for t in tracks if t.track_number is not None)

    feat_counts = Counter(f.feature_key for f in feature_events_30d)

    return {
        "release_mode": get_release_mode(),
        "users": {
            "total": len(users),
            "dau": len(dau_set),
            "wau": len(wau_set),
            "mau": len(mau_set),
        },
        "plays": {
            "last_24h": plays_24h,
            "last_7d": plays_7d,
            "last_30d": plays_30d,
            "total": len(play_events),
            "top_tracks_7d": top_tracks_7d,
        },
        "features": {
            "total_events_30d": len(feature_events_30d),
            "top_30d": [{"feature": k, "uses": v} for k, v in feat_counts.most_common(10)],
        },
        "library": {
            "total_tracks": total_tracks,
            "cover_pct": round((with_cover / denom) * 100),
            "year_pct": round((with_year / denom) * 100),
            "analysis_pct": round((with_analysis / denom) * 100),
            "track_num_pct": round((with_track_num / denom) * 100),
            "failed_imports_24h": len(failed_imports_24h),
            "audio_storage_mb": round(storage_backend.get_audio_storage_bytes() / (1024 * 1024), 1),
            "cover_storage_mb": round(storage_backend.get_cover_storage_bytes() / (1024 * 1024), 1),
            "capacity": storage_backend.check_and_alert_storage_capacity(),
        },
        "github": _fetch_github_kpis(),
        "push_configured": is_push_configured(),
    }


_ALLOWED_DOWNLOAD_PLATFORMS = {"macos", "windows", "linux", "ios", "android", "web", "unknown"}
_ALLOWED_DOWNLOAD_SOURCES = {"web", "login", "landing", "website", "desktop", "github", "unknown"}
_DOWNLOAD_EVENT_LIMITER = None


def _get_download_event_limiter():
    global _DOWNLOAD_EVENT_LIMITER
    if _DOWNLOAD_EVENT_LIMITER is None:
        from app.security import SlidingWindowRateLimiter
        _DOWNLOAD_EVENT_LIMITER = SlidingWindowRateLimiter(max_attempts=10, window_seconds=3600)
    return _DOWNLOAD_EVENT_LIMITER


class DownloadEventRequest(BaseModel):
    platform: str = "unknown"
    source: str = "web"


@router.post("/download-event")
def track_download_event(
    payload: DownloadEventRequest,
    request: Request,
    session: Session = Depends(get_session),
):
    """Lightweight public download click tracker + rate-limited admin push."""
    from app.security import get_real_client_ip
    ip = get_real_client_ip(request)
    limiter = _get_download_event_limiter()
    if limiter.is_limited(ip):
        return {"ok": True, "rate_limited": True}
    limiter.record(ip)

    raw_plat = (payload.platform or "unknown").strip().lower()
    raw_src = (payload.source or "web").strip().lower()
    plat = raw_plat if raw_plat in _ALLOWED_DOWNLOAD_PLATFORMS else "unknown"
    src = raw_src if raw_src in _ALLOWED_DOWNLOAD_SOURCES else "unknown"
    try:
        ev = FeatureEvent(feature_key=f"download_{plat}_{src}"[:64])
        session.add(ev)
        session.commit()
    except Exception:
        session.rollback()

    from app.services.notify_service import send_admin_push
    send_admin_push(
        title="MiaMusica Download",
        message=f"Neuer App-Download-Klick ({plat}) ueber {src}.",
        tags="package,tada",
        priority="default",
        dedupe_key=f"download_{plat}_{src}",
        cooldown_sec=300,
    )
    return {"ok": True}


@router.post("/admin-test-push")
def send_admin_test_push(
    current_user: User = Depends(get_current_user),
):
    """Send a test push notification with clickable Admin-KPIs Dashboard link (superadmin only)."""
    if not is_superadmin(current_user):
        raise HTTPException(status_code=403, detail="Superadmin access required.")
    from app.services.notify_service import is_push_configured, send_admin_push_sync
    if not is_push_configured():
        return {"ok": False, "configured": False, "message": "NTFY_TOPIC ist auf dem Server noch nicht gesetzt."}
    ok = send_admin_push_sync(
        title="MiaMusica Push aktiv",
        message="Handy-Benachrichtigungen funktionieren! Tippe hier fuer dein Admin-KPI-Dashboard.",
        tags="white_check_mark,headphones",
    )
    return {
        "ok": ok,
        "configured": True,
        "message": "Test-Push gesendet! Schau auf dein Handy." if ok else "Push konnte nicht zugestellt werden.",
    }
