"""Plan & Feature-Flag Service for MiaMusica.

Phase 1 (default): APP_RELEASE_MODE=open_beta
  - Every user gets 100% of features unlocked for free during Open Beta.
Phase 2 (future): APP_RELEASE_MODE=freemium
  - New users automatically receive a 30-day Reverse Trial with all Pro/Family features
    unlocked (no credit card required), then gracefully fall back to the free core tier
    while keeping full access to their own music library forever.
"""

import os
from datetime import datetime, timedelta, timezone
from typing import Dict, Any, Optional, Set
from fastapi import Depends, HTTPException
from sqlmodel import Session
from app.auth import get_current_user
from app.database import get_session
from app.models import Family, User

REVERSE_TRIAL_DAYS = int(os.getenv("REVERSE_TRIAL_DAYS", "30"))

CORE_FREE_FEATURES: Set[str] = {
    "local_playback",
    "basic_import",
    "playlists",
    "favorites",
    "offline_single",
}

PRO_FAMILY_FEATURES: Set[str] = {
    "family_multi_user",
    "cd_batch_rip",
    "audio_analysis_mood_radar",
    "sweet_fades_auto_dj",
    "listen_together",
    "carplay_subsonic",
    "album_bulk_edit",
    "offline_batch",
    "family_tips_memories",
}

ALL_FEATURES: Set[str] = CORE_FREE_FEATURES | PRO_FAMILY_FEATURES

ALLOWED_FEATURE_EVENT_KEYS: Set[str] = {
    "jukebox",
    "mood_radar",
    "listen_together",
    "cd_rip",
    "offline_download",
    "family_tip",
    "smart_playlist",
    "album_bulk_edit",
    "sleep_timer",
    "harmonic_dj",
    "carplay_subsonic",
    "focus_filter",
}


def get_release_mode() -> str:
    mode = os.getenv("APP_RELEASE_MODE", "open_beta").strip().lower()
    return mode if mode in ("open_beta", "freemium") else "open_beta"


def get_user_plan_status(user: User, family: Optional[Family] = None) -> Dict[str, Any]:
    """Return active plan, trial remaining days, and unlocked features for a user."""
    mode = get_release_mode()

    if mode == "open_beta":
        return {
            "mode": "open_beta",
            "plan": "open_beta",
            "badge": "Open Beta · Alle Funktionen kostenlos",
            "notice": "Während der Open Beta sind alle Pro- & Familien-Funktionen komplett kostenfrei.",
            "all_features_unlocked": True,
            "trial_days_remaining": None,
            "features": sorted(ALL_FEATURES),
        }

    # Phase 2: Freemium + 30-Day Reverse Trial
    now = datetime.now(timezone.utc)
    created = getattr(user, "created_at", None)
    if created and created.tzinfo is None:
        created = created.replace(tzinfo=timezone.utc)
    trial_end = (created or now) + timedelta(days=REVERSE_TRIAL_DAYS)
    days_left = max(0, (trial_end - now).days)

    family_has_cloud = bool(family and family.plan == "family_cloud")
    has_family_cloud = bool(getattr(user, "family_cloud", False)) or family_has_cloud
    has_pro_studio = bool(getattr(user, "pro_studio", False))

    from app.auth import is_superadmin
    if has_family_cloud or has_pro_studio or is_superadmin(user):
        badge = "MiaMusica Family Cloud" if has_family_cloud else "MiaMusica Pro"
        return {
            "mode": "freemium",
            "plan": "family_cloud" if has_family_cloud else "pro",
            "badge": badge,
            "notice": "Alle Pro- & Familien-Funktionen freigeschaltet.",
            "all_features_unlocked": True,
            "trial_days_remaining": None,
            "features": sorted(ALL_FEATURES),
        }

    if days_left > 0:
        return {
            "mode": "freemium",
            "plan": "reverse_trial",
            "badge": f"Pro-Testphase · noch {days_left} Tage",
            "notice": "Alle Pro- & Familien-Funktionen freigeschaltet.",
            "all_features_unlocked": True,
            "trial_days_remaining": days_left,
            "features": sorted(ALL_FEATURES),
        }

    return {
        "mode": "freemium",
        "plan": "free",
        "badge": "MiaMusica Free",
        "notice": "Deine Musik bleibt immer kostenlos abspielbar. Upgrade für Familie, Mood-Radar & CarPlay.",
        "all_features_unlocked": False,
        "trial_days_remaining": 0,
        "features": sorted(CORE_FREE_FEATURES),
    }


def build_upgrade_required_detail(
    code: str,
    message: str,
    *,
    feature: Optional[str] = None,
    plan: Optional[str] = None,
    extra: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    detail: Dict[str, Any] = {
        "code": code,
        "feature": feature,
        "plan": plan,
        "message": message,
    }
    if extra:
        detail.update(extra)
    return detail


def raise_upgrade_required(
    code: str,
    message: str,
    *,
    feature: Optional[str] = None,
    plan: Optional[str] = None,
    extra: Optional[Dict[str, Any]] = None,
) -> None:
    raise HTTPException(
        status_code=402,
        detail=build_upgrade_required_detail(
            code=code,
            message=message,
            feature=feature,
            plan=plan,
            extra=extra,
        ),
    )


def user_has_feature(session: Session, user: User, feature_key: str) -> tuple[bool, Dict[str, Any]]:
    fam_id = int(getattr(user, "family_id", 1) or 1)
    fam = session.get(Family, fam_id)
    status = get_user_plan_status(user, family=fam)
    return (feature_key in status["features"]), status


def require_feature(feature_key: str):
    """FastAPI dependency that enforces Pro/Family feature access in freemium mode."""
    def _checker(
        session: Session = Depends(get_session),
        current_user: User = Depends(get_current_user),
    ) -> User:
        allowed, status = user_has_feature(session, current_user, feature_key)
        if not allowed:
            raise_upgrade_required(
                code="FEATURE_UPGRADE_REQUIRED",
                feature=feature_key,
                plan=status["plan"],
                message=(
                    "Diese Pro-Funktion erfordert nach Ablauf der 30-Tage-Testphase "
                    "MiaMusica Pro Studio oder Family Cloud."
                ),
            )
        return current_user

    return _checker
