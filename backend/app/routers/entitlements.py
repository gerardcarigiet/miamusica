import hashlib
import hmac
import json
import os
import re
import secrets
import threading
import time
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional

from urllib.parse import urlparse

import requests
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import func
from sqlmodel import Session, select

from app.auth import get_current_user, is_superadmin
from app.database import get_session
from app.models import Family, PlayEvent, StripeWebhookEvent, User, VoucherCode, utcnow
from app.security import get_trusted_forwarded_host
from app.services.plan_service import get_user_plan_status
from app.services.tenant_service import apply_family_cloud_entitlement, get_app_base_domain, get_family_id

router = APIRouter(prefix="/api/entitlements", tags=["entitlements"])

VALID_SKIN_IDS = {
    "studio",
    "studio_light",
    "synthwave",
    "cupertino",
    "starbridge",
    "blockworld",
    "walnut",
    "winamp",
    "paper",
    "cartoon",
    "elven",
    "christmas",
    "winter",
    "steampunk",
    "antarctica",
    "earth_orbit",
    "moon",
    "matrix",
    "dystopic",
    "wurlitzer",
    "scrapbot",
    "teendj",
    "ocean",
    "wildwest",
    "iss",
    "drift",
    "rollerdisco",
    "kpop",
}

IAP_CATALOG = {
    "family_cloud": {
        "product_id": "miamusica_family_cloud",
        "label": "MiaMusica Family Cloud (100 GB · 6 Mitglieder)",
        "price_chf": 6.90,
        "interval": "month",
        "type": "subscription",
        "env_stripe_price_key": "STRIPE_PRICE_ID_FAMILY_CLOUD",
    },
    "family_cloud_yearly": {
        "product_id": "miamusica_family_cloud_yearly",
        "label": "MiaMusica Family Cloud Jahresabo (100 GB · 6 Mitglieder)",
        "price_chf": 69.00,
        "interval": "year",
        "type": "subscription",
        "env_stripe_price_key": "STRIPE_PRICE_ID_FAMILY_CLOUD_YEARLY",
    },
    "pro_studio": {
        "product_id": "miamusica_pro_studio",
        "label": "MiaMusica Pro Studio (Einmalig)",
        "price_chf": 19.90,
        "interval": "one_time",
        "type": "non_consumable",
        "env_stripe_price_key": "STRIPE_PRICE_ID_PRO_STUDIO",
    },
    "supporter_coin": {
        "product_id": "miamusica_supporter_coin",
        "label": "Goldene Jukebox-Münze (Supporter)",
        "price_chf": 2.00,
        "interval": "one_time",
        "type": "consumable",
        "env_stripe_price_key": "STRIPE_PRICE_ID_SUPPORTER_COIN",
    },
}

_FAMILY_CLOUD_PRODUCTS = {"family_cloud", "family_cloud_yearly"}

def _is_duplicate_stripe_event(session: Session, event_id: str) -> bool:
    """Durable DB-backed idempotency check for Stripe webhook events (survives restarts/deploys)."""
    if not event_id:
        return False
    return session.get(StripeWebhookEvent, event_id) is not None


def _mark_stripe_event_processed(session: Session, event_id: str, event_type: str = "") -> None:
    if not event_id:
        return
    try:
        if session.get(StripeWebhookEvent, event_id) is None:
            session.add(StripeWebhookEvent(event_id=event_id, event_type=(event_type or "")[:80]))
            session.commit()
    except Exception:
        session.rollback()


def cancel_stripe_subscriptions_for_customers(customer_ids: List[str]) -> int:
    """Cancel all active/trialing/past_due Stripe subscriptions for the given customer IDs.
    Fail-closed: raises HTTP 502 if Stripe cannot be reached or refuses cancellation,
    so a workspace is never deleted while an active subscription keeps billing.
    """
    secret_key = (os.getenv("STRIPE_SECRET_KEY") or "").strip()
    clean_ids = [cid.strip() for cid in customer_ids if cid and cid.strip()]
    if not secret_key or not clean_ids:
        return 0
    cancelled = 0
    for cid in dict.fromkeys(clean_ids):
        try:
            resp = requests.get(
                "https://api.stripe.com/v1/subscriptions",
                params={"customer": cid, "status": "all", "limit": "20"},
                auth=(secret_key, ""),
                timeout=15,
            )
        except Exception as e:
            raise HTTPException(
                status_code=502,
                detail=f"Stripe-Abo konnte vor der Kontolöschung nicht geprüft werden: {e}",
            )
        if resp.status_code >= 400:
            raise HTTPException(
                status_code=502,
                detail="Stripe-Abo konnte vor der Kontolöschung nicht abgerufen werden. Bitte zuerst im Stripe-Portal kündigen.",
            )
        subs = (resp.json() or {}).get("data") or []
        for sub in subs:
            sub_id = str((sub or {}).get("id") or "").strip()
            sub_status = str((sub or {}).get("status") or "").strip().lower()
            if not sub_id or sub_status in ("canceled", "incomplete_expired"):
                continue
            try:
                del_resp = requests.delete(
                    f"https://api.stripe.com/v1/subscriptions/{sub_id}",
                    auth=(secret_key, ""),
                    timeout=15,
                )
            except Exception as e:
                raise HTTPException(
                    status_code=502,
                    detail=f"Stripe-Abo {sub_id} konnte nicht gekündigt werden: {e}",
                )
            if del_resp.status_code >= 400:
                raise HTTPException(
                    status_code=502,
                    detail="Aktives Stripe-Abo konnte nicht automatisch gekündigt werden. Bitte zuerst im Stripe-Portal kündigen.",
                )
            cancelled += 1
    return cancelled


def _get_billing_mode() -> str:
    raw = (os.getenv("BILLING_MODE") or "").strip().lower()
    if raw in ("open_beta", "paid", "store"):
        return raw
    release_mode = (os.getenv("APP_RELEASE_MODE") or "open_beta").strip().lower()
    if release_mode == "freemium":
        return "paid"
    return "open_beta"


def _parse_unlocked_skins(raw: Optional[str]) -> List[str]:
    if not raw:
        return []
    try:
        data = json.loads(raw)
        if not isinstance(data, list):
            return []
        seen = set()
        result: List[str] = []
        for item in data:
            if isinstance(item, str) and item in VALID_SKIN_IDS and item not in seen:
                seen.add(item)
                result.append(item)
        return result
    except Exception:
        return []


def _get_stripe_price_id(product_key: str) -> str:
    info = IAP_CATALOG.get(product_key) or {}
    env_key = info.get("env_stripe_price_key") or ""
    return (os.getenv(env_key) or "").strip() if env_key else ""


def _is_stripe_configured(product_key: str) -> bool:
    return bool((os.getenv("STRIPE_SECRET_KEY") or "").strip() and _get_stripe_price_id(product_key))


def _get_stripe_family_trial_days() -> int:
    raw = (os.getenv("STRIPE_FAMILY_TRIAL_DAYS") or "0").strip()
    try:
        days = int(raw)
    except ValueError:
        return 0
    return max(0, min(days, 365))


def _resolve_checkout_trial_days(user: User, product_key: str, session: Optional[Session] = None) -> int:
    """Grant the configured Stripe trial once per user/family on Family Cloud subscriptions."""
    if product_key not in _FAMILY_CLOUD_PRODUCTS:
        return 0
    trial_days = _get_stripe_family_trial_days()
    if trial_days <= 0:
        return 0
    if (getattr(user, "stripe_customer_id", None) or "").strip():
        return 0
    if session is not None:
        fam = session.get(Family, get_family_id(user))
        if fam and (getattr(fam, "stripe_customer_id", None) or "").strip():
            return 0
    return trial_days


def _is_trusted_redirect_origin(candidate: str) -> bool:
    """Validate candidate origin against configured domains/CORS allowlist to prevent open redirects."""
    if not candidate:
        return False
    try:
        parsed = urlparse(candidate)
    except Exception:
        return False
    if parsed.scheme not in ("https", "http") or not parsed.hostname:
        return False
    host = parsed.hostname.lower()
    if host in ("localhost", "127.0.0.1", "testserver"):
        return True
    app_domain = (os.getenv("APP_DOMAIN") or "").strip().lower().split(":")[0]
    if app_domain and host == app_domain:
        return True
    base_domain = (get_app_base_domain() or "").strip().lower()
    if base_domain and (host == base_domain or host.endswith(f".{base_domain}")):
        return True
    for raw in (os.getenv("CORS_ORIGINS") or "").split(","):
        raw = raw.strip().rstrip("/")
        if not raw:
            continue
        try:
            allowed_host = (urlparse(raw).hostname or "").lower()
            if allowed_host and host == allowed_host:
                return True
        except Exception:
            continue
    return False


def _resolve_request_origin(request: Request) -> str:
    origin = (request.headers.get("origin") or "").strip().rstrip("/")
    if _is_trusted_redirect_origin(origin):
        return origin
    proto = (request.headers.get("x-forwarded-proto") or request.url.scheme or "https").split(",")[0].strip()
    if proto not in ("https", "http"):
        proto = "https"
    host = (get_trusted_forwarded_host(request) or "").split(",")[0].strip()
    if host:
        candidate = f"{proto}://{host}"
        if _is_trusted_redirect_origin(candidate):
            return candidate
    app_domain = (os.getenv("APP_DOMAIN") or "").strip()
    return f"https://{app_domain}" if app_domain else "http://localhost:3000"


def _get_allowed_billing_countries() -> List[str]:
    raw = (
        os.getenv("STRIPE_ALLOWED_COUNTRIES")
        or os.getenv("ALLOWED_BILLING_COUNTRIES")
        or os.getenv("ALLOWED_SIGNUP_COUNTRIES")
        or "CH,LI"
    ).strip().upper()
    if not raw or raw in ("*", "ALL"):
        return []
    return [c.strip() for c in raw.split(",") if len(c.strip()) == 2 and c.strip().isalpha()]


def _resolve_stripe_locale(raw_locale: Optional[str]) -> str:
    """Map MiaMusica UI language (de, fr, it, rm) to a supported Stripe Checkout/Portal locale."""
    code = (raw_locale or "").strip().lower().split("-")[0].split("_")[0]
    if code in ("de", "fr", "it"):
        return code
    # Rumantsch (Sursilvan) is not supported natively by Stripe -> use German (CH)
    return "de"


def _create_stripe_checkout_session(
    request: Request,
    user: User,
    product_key: str,
    session: Optional[Session] = None,
    locale: Optional[str] = None,
) -> tuple[str, int]:
    secret_key = (os.getenv("STRIPE_SECRET_KEY") or "").strip()
    price_id = _get_stripe_price_id(product_key)
    if not secret_key or not price_id:
        raise HTTPException(status_code=503, detail="Stripe Checkout ist nicht konfiguriert.")

    is_sub = IAP_CATALOG[product_key]["type"] == "subscription"
    trial_days = _resolve_checkout_trial_days(user, product_key, session)
    origin = _resolve_request_origin(request)
    fid = str(get_family_id(user))

    form_data = {
        "mode": "subscription" if is_sub else "payment",
        "locale": _resolve_stripe_locale(locale),
        "line_items[0][price]": price_id,
        "line_items[0][quantity]": "1",
        "client_reference_id": str(user.id),
        "success_url": f"{origin}/?billing=success",
        "cancel_url": f"{origin}/?billing=cancelled",
        "allow_promotion_codes": "true",
        "billing_address_collection": "required",
        "metadata[user_id]": str(user.id),
        "metadata[username]": user.username,
        "metadata[family_id]": fid,
        "metadata[product]": product_key,
    }
    allowed_countries = _get_allowed_billing_countries()
    for idx, code in enumerate(allowed_countries):
        form_data[f"shipping_address_collection[allowed_countries][{idx}]"] = code

    existing_customer_id = (getattr(user, "stripe_customer_id", None) or "").strip()
    if existing_customer_id:
        form_data["customer"] = existing_customer_id
    elif getattr(user, "email", None):
        form_data["customer_email"] = user.email

    if is_sub:
        form_data["subscription_data[metadata][user_id]"] = str(user.id)
        form_data["subscription_data[metadata][username]"] = user.username
        form_data["subscription_data[metadata][family_id]"] = fid
        form_data["subscription_data[metadata][product]"] = product_key
        if trial_days > 0:
            form_data["subscription_data[trial_period_days]"] = str(trial_days)
            form_data["subscription_data[metadata][trial_days]"] = str(trial_days)
            form_data["payment_method_collection"] = "always"

    try:
        resp = requests.post(
            "https://api.stripe.com/v1/checkout/sessions",
            data=form_data,
            auth=(secret_key, ""),
            timeout=15,
        )
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Stripe-Verbindung fehlgeschlagen: {e}")

    if resp.status_code >= 400:
        err_msg = "Stripe Checkout konnte nicht erstellt werden."
        try:
            err_msg = (resp.json().get("error") or {}).get("message") or err_msg
        except Exception:
            pass
        raise HTTPException(status_code=502, detail=err_msg)

    url = (resp.json() or {}).get("url")
    if not url:
        raise HTTPException(status_code=502, detail="Stripe hat keine Checkout-URL zurückgegeben.")
    return url, trial_days


def _public_catalog() -> dict:
    out = {}
    for key, info in IAP_CATALOG.items():
        out[key] = {
            "product_id": info["product_id"],
            "label": info["label"],
            "price_chf": info["price_chf"],
            "interval": info["interval"],
            "type": info["type"],
            "checkout_configured": _is_stripe_configured(key),
        }
    return out


def get_public_billing_products() -> dict:
    """Return the core 2+1 plan products for /api/extras/plan."""
    catalog = _public_catalog()
    return {
        k: catalog[k]
        for k in ("family_cloud", "family_cloud_yearly", "pro_studio")
        if k in catalog
    }


def _get_family_world_entitlements(user: User, session: Session) -> tuple[List[str], bool]:
    """Aggregate unlocked skins and All-Worlds Pass across all members of the user's family."""
    fid = get_family_id(user)
    family_users = session.exec(select(User).where(User.family_id == fid)).all()
    if not family_users:
        family_users = [user]

    unlocked_union: List[str] = []
    seen = set()
    all_worlds = False
    for member in family_users:
        if bool(member.all_worlds_pass) or bool(member.family_cloud) or bool(member.pro_studio):
            all_worlds = True
        for sid in _parse_unlocked_skins(member.unlocked_skins_json):
            if sid not in seen:
                seen.add(sid)
                unlocked_union.append(sid)
    return unlocked_union, all_worlds


def _serialize_entitlements(user: User, session: Session) -> dict:
    # Ensure existing listening history counts towards skin progression (per member)
    play_events_count = session.exec(
        select(func.count()).select_from(PlayEvent).where(PlayEvent.user_id == user.id)
    ).one()
    effective_plays = max(int(user.skin_plays or 0), int(play_events_count or 0))
    if effective_plays != int(user.skin_plays or 0):
        user.skin_plays = effective_plays
        session.add(user)
        session.commit()
        session.refresh(user)

    fid = get_family_id(user)
    fam = session.get(Family, fid)
    plan_status = get_user_plan_status(user, family=fam)
    family_unlocked_skins, family_all_worlds = _get_family_world_entitlements(user, session)
    effective_family_cloud = bool(user.family_cloud) or bool(fam and fam.plan == "family_cloud")
    effective_pro_studio = bool(user.pro_studio)
    effective_all_worlds = bool(
        family_all_worlds
        or effective_family_cloud
        or effective_pro_studio
        or plan_status.get("all_features_unlocked", False)
    )

    return {
        "user_id": user.id,
        "username": user.username,
        "skin_plays": effective_plays,
        "unlocked_skins": family_unlocked_skins,
        "all_worlds_pass": effective_all_worlds,
        "early_adopter": bool(user.early_adopter),
        "pro_studio": effective_pro_studio,
        "family_cloud": effective_family_cloud,
        "billing_mode": _get_billing_mode(),
        "catalog": _public_catalog(),
    }


class SyncPlaysRequest(BaseModel):
    skin_plays: int


class UnlockSkinRequest(BaseModel):
    skin_id: str


class UnlockAllWorldsRequest(BaseModel):
    enabled: bool = True


class CheckoutUrlRequest(BaseModel):
    product: str
    skin_id: Optional[str] = None
    locale: Optional[str] = None


class PortalUrlRequest(BaseModel):
    locale: Optional[str] = None


@router.get("/me")
def get_my_entitlements(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    return _serialize_entitlements(current_user, session)


@router.post("/sync-plays")
def sync_skin_plays(
    payload: SyncPlaysRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    requested = max(0, int(payload.skin_plays))
    current = int(current_user.skin_plays or 0)
    if requested > current:
        # Cap offline sync jump per request to avoid trivial manipulation once paid billing is enabled
        capped = min(requested, current + 50)
        current_user.skin_plays = capped
        session.add(current_user)
        session.commit()
        session.refresh(current_user)
    return _serialize_entitlements(current_user, session)


@router.post("/checkout-url")
def get_checkout_url(
    payload: CheckoutUrlRequest,
    request: Request,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    product_key = (payload.product or "").strip().lower()
    if product_key not in IAP_CATALOG:
        raise HTTPException(status_code=400, detail="Unbekanntes Produkt.")

    if _is_stripe_configured(product_key):
        checkout_url, trial_days = _create_stripe_checkout_session(
            request, current_user, product_key, session=session, locale=payload.locale
        )
        return {
            "configured": True,
            "provider": "stripe",
            "product": product_key,
            "checkout_url": checkout_url,
            "trial_days": trial_days,
        }

    return {
        "configured": False,
        "provider": "stripe",
        "product": product_key,
        "checkout_url": None,
        "trial_days": 0,
    }


@router.post("/portal-url")
def create_billing_portal_url(
    request: Request,
    payload: Optional[PortalUrlRequest] = None,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Create a Stripe Billing Portal session for managing subscriptions/invoices."""
    secret_key = (os.getenv("STRIPE_SECRET_KEY") or "").strip()
    fid = get_family_id(current_user)
    fam = session.get(Family, fid)
    customer_id = (
        (getattr(current_user, "stripe_customer_id", None) or "").strip()
        or (getattr(fam, "stripe_customer_id", None) or "").strip()
    )
    static_portal_url = (os.getenv("STRIPE_CUSTOMER_PORTAL_URL") or "").strip() or None

    if not secret_key:
        if static_portal_url:
            return {
                "configured": True,
                "provider": "stripe",
                "portal_url": static_portal_url,
            }
        return {
            "configured": False,
            "portal_url": None,
            "reason": "stripe_not_configured",
        }

    if not customer_id:
        if static_portal_url:
            return {
                "configured": True,
                "provider": "stripe",
                "portal_url": static_portal_url,
            }
        return {
            "configured": False,
            "portal_url": None,
            "reason": "no_stripe_customer",
        }

    origin = _resolve_request_origin(request)
    try:
        resp = requests.post(
            "https://api.stripe.com/v1/billing_portal/sessions",
            data={
                "customer": customer_id,
                "return_url": f"{origin}/",
                "locale": _resolve_stripe_locale(payload.locale if payload else None),
            },
            auth=(secret_key, ""),
            timeout=15,
        )
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Stripe Billing Portal fehlgeschlagen: {e}")

    if resp.status_code >= 400:
        err_msg = "Stripe Billing Portal konnte nicht erstellt werden."
        try:
            err_msg = (resp.json().get("error") or {}).get("message") or err_msg
        except Exception:
            pass
        raise HTTPException(status_code=502, detail=err_msg)

    url = (resp.json() or {}).get("url")
    if not url:
        raise HTTPException(status_code=502, detail="Stripe hat keine Portal-URL zurückgegeben.")
    return {
        "configured": True,
        "provider": "stripe",
        "portal_url": url,
    }


@router.post("/unlock-skin")
def unlock_single_skin(
    payload: UnlockSkinRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    skin_id = (payload.skin_id or "").strip().lower()
    if skin_id not in VALID_SKIN_IDS:
        raise HTTPException(status_code=400, detail="Unbekannte Themenwelt.")

    billing_mode = _get_billing_mode()
    unlocked = _parse_unlocked_skins(current_user.unlocked_skins_json)
    family_unlocked, family_all_worlds = _get_family_world_entitlements(current_user, session)
    fam = session.get(Family, get_family_id(current_user))
    plan_status = get_user_plan_status(current_user, family=fam)

    if skin_id in family_unlocked or family_all_worlds:
        return {
            "ok": True,
            "already_unlocked": True,
            "entitlements": _serialize_entitlements(current_user, session),
        }

    if billing_mode != "open_beta" and not is_superadmin(current_user):
        raise HTTPException(
            status_code=402,
            detail={
                "code": "PAYMENT_REQUIRED",
                "product_id": IAP_CATALOG["family_cloud"]["product_id"],
                "skin_id": skin_id,
                "price_chf": IAP_CATALOG["family_cloud"]["price_chf"],
                "upgrade_product": "family_cloud",
                "message": "Alle 25+ Themenwelten sind in MiaMusica Family Cloud (30 Tage gratis testen) oder beim kostenlosen Self-Hosting enthalten.",
            },
        )

    unlocked.append(skin_id)
    current_user.unlocked_skins_json = json.dumps(unlocked)
    session.add(current_user)
    session.commit()
    session.refresh(current_user)

    return {
        "ok": True,
        "unlocked_skin": skin_id,
        "billing_mode": billing_mode,
        "entitlements": _serialize_entitlements(current_user, session),
    }


@router.post("/unlock-all-worlds")
def unlock_all_worlds(
    payload: UnlockAllWorldsRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    billing_mode = _get_billing_mode()
    _, family_all_worlds = _get_family_world_entitlements(current_user, session)
    fam = session.get(Family, get_family_id(current_user))
    plan_status = get_user_plan_status(current_user, family=fam)

    if (
        payload.enabled
        and billing_mode != "open_beta"
        and not family_all_worlds
        and not is_superadmin(current_user)
    ):
        raise HTTPException(
            status_code=402,
            detail={
                "code": "PAYMENT_REQUIRED",
                "product_id": IAP_CATALOG["family_cloud"]["product_id"],
                "price_chf": IAP_CATALOG["family_cloud"]["price_chf"],
                "upgrade_product": "family_cloud",
                "message": "Alle 25+ Themenwelten sind in MiaMusica Family Cloud (30 Tage gratis testen) oder beim kostenlosen Self-Hosting enthalten.",
            },
        )

    if not payload.enabled and current_user.role == "admin":
        fid = get_family_id(current_user)
        for member in session.exec(select(User).where(User.family_id == fid)).all():
            member.all_worlds_pass = False
            session.add(member)
    else:
        current_user.all_worlds_pass = bool(payload.enabled)
        session.add(current_user)
    session.commit()
    session.refresh(current_user)

    entitlements = _serialize_entitlements(current_user, session)
    return {
        "ok": True,
        "all_worlds_pass": bool(entitlements["all_worlds_pass"]),
        "billing_mode": billing_mode,
        "entitlements": entitlements,
    }


def _verify_stripe_signature(raw_body: bytes, sig_header: str, secret: str, tolerance_seconds: int = 300) -> bool:
    if not sig_header or not secret:
        return False
    timestamp: Optional[str] = None
    signatures: List[str] = []
    for part in sig_header.split(","):
        part = part.strip()
        if part.startswith("t="):
            timestamp = part[2:].strip()
        elif part.startswith("v1="):
            signatures.append(part[3:].strip())
    if not timestamp or not timestamp.isdigit() or not signatures:
        return False
    if abs(int(time.time()) - int(timestamp)) > tolerance_seconds:
        return False
    signed_payload = f"{timestamp}.".encode("utf-8") + raw_body
    expected = hmac.new(secret.encode("utf-8"), signed_payload, hashlib.sha256).hexdigest()
    return any(hmac.compare_digest(sig, expected) for sig in signatures)


def _resolve_stripe_product_from_price(price_id: str) -> Optional[str]:
    pid = (price_id or "").strip()
    if not pid:
        return None
    for key, info in IAP_CATALOG.items():
        env_key = info.get("env_stripe_price_key") or ""
        if env_key and (os.getenv(env_key) or "").strip() == pid:
            return key
    return None


@router.post("/webhooks/stripe")
async def stripe_webhook(
    request: Request,
    session: Session = Depends(get_session),
):
    """
    Verified Stripe webhook handler (HMAC-SHA256 via Stripe-Signature).
    Idempotent by Stripe event.id; grants or revokes user & family entitlements
    from Checkout and Subscription events without ever deleting user music.
    """
    secret = (os.getenv("STRIPE_WEBHOOK_SECRET") or "").strip()
    if not secret:
        raise HTTPException(status_code=503, detail="Stripe webhook secret not configured.")

    raw_body = await request.body()
    sig_header = (request.headers.get("stripe-signature") or "").strip()
    if not _verify_stripe_signature(raw_body, sig_header, secret):
        raise HTTPException(status_code=401, detail="Invalid Stripe webhook signature.")

    try:
        event = json.loads(raw_body.decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON payload.")

    event_id = str(event.get("id") or "").strip()
    if event_id and _is_duplicate_stripe_event(session, event_id):
        return {
            "ok": True,
            "provider": "stripe",
            "event_id": event_id,
            "duplicate": True,
            "updated": False,
        }

    event_type = (event.get("type") or "").strip().lower()
    obj = (event.get("data") or {}).get("object") or {}
    metadata = obj.get("metadata") or {}
    customer_id = str(obj.get("customer") or "").strip()

    user: Optional[User] = None
    raw_user_id = metadata.get("user_id") or obj.get("client_reference_id")
    if raw_user_id is not None and str(raw_user_id).isdigit():
        user = session.get(User, int(raw_user_id))
    if user is None and metadata.get("username"):
        uname = str(metadata["username"]).strip().lower()
        user = session.exec(select(User).where(User.username == uname)).first()
    if user is None and customer_id:
        user = session.exec(select(User).where(User.stripe_customer_id == customer_id)).first()
    if user is None and customer_id:
        fam_by_cust = session.exec(select(Family).where(Family.stripe_customer_id == customer_id)).first()
        if fam_by_cust:
            user = session.exec(
                select(User).where(User.family_id == fam_by_cust.id).order_by(User.id.asc())
            ).first()
    if user is None:
        cust_email = (
            obj.get("customer_email")
            or (obj.get("customer_details") or {}).get("email")
            or ""
        ).strip().lower()
        if cust_email:
            user = session.exec(select(User).where(User.email == cust_email)).first()

    if user is None:
        if event_id:
            _mark_stripe_event_processed(session, event_id, event_type)
        return {"ok": True, "ignored": True, "reason": "user_not_found"}

    product = ""
    # Prefer verified Stripe Price ID from subscription items when present
    items_data = (obj.get("items") or {}).get("data") or []
    if isinstance(items_data, list):
        for item in items_data:
            price_obj = (item or {}).get("price") or {}
            resolved = _resolve_stripe_product_from_price(str(price_obj.get("id") or ""))
            if resolved:
                product = resolved
                break
    if not product:
        meta_prod = str(metadata.get("product") or "").strip().lower()
        if meta_prod in IAP_CATALOG:
            product = meta_prod
        elif obj.get("mode") == "subscription" or event_type.startswith("customer.subscription."):
            product = "family_cloud"

    if not product:
        if event_id:
            _mark_stripe_event_processed(session, event_id, event_type)
        return {"ok": True, "ignored": True, "reason": "unknown_product"}

    changed = False

    # Persist Stripe Customer ID on User (and Family for Family Cloud) for Billing Portal
    if customer_id and user.stripe_customer_id != customer_id:
        user.stripe_customer_id = customer_id
        changed = True
    if customer_id and product in _FAMILY_CLOUD_PRODUCTS:
        fam = session.get(Family, get_family_id(user))
        if fam and fam.stripe_customer_id != customer_id:
            fam.stripe_customer_id = customer_id
            session.add(fam)

    if event_type in ("checkout.session.completed", "checkout.session.async_payment_succeeded"):
        payment_status = (obj.get("payment_status") or "").strip().lower()
        if event_type == "checkout.session.async_payment_succeeded" or payment_status in ("paid", "no_payment_required"):
            if product == "pro_studio":
                user.pro_studio = True
                user.all_worlds_pass = True
                changed = True
            elif product in _FAMILY_CLOUD_PRODUCTS:
                user.family_cloud = True
                user.all_worlds_pass = True
                apply_family_cloud_entitlement(session, user, True)
                changed = True
    elif (
        event_type in ("customer.subscription.created", "customer.subscription.updated")
        and product in _FAMILY_CLOUD_PRODUCTS
    ):
        sub_status = (obj.get("status") or "").strip().lower()
        if sub_status in ("active", "trialing"):
            user.family_cloud = True
            user.all_worlds_pass = True
            apply_family_cloud_entitlement(session, user, True)
            changed = True
        elif sub_status in ("canceled", "unpaid", "incomplete_expired"):
            user.family_cloud = False
            user.all_worlds_pass = bool(user.pro_studio)
            apply_family_cloud_entitlement(session, user, False)
            changed = True
    elif event_type == "customer.subscription.deleted" and product in _FAMILY_CLOUD_PRODUCTS:
        user.family_cloud = False
        user.all_worlds_pass = bool(user.pro_studio)
        apply_family_cloud_entitlement(session, user, False)
        changed = True

    if changed:
        session.add(user)
        session.commit()

    if event_id:
        _mark_stripe_event_processed(session, event_id, event_type)

    return {
        "ok": True,
        "provider": "stripe",
        "event": event_type,
        "event_id": event_id or None,
        "user_id": user.id,
        "product": product,
        "updated": changed,
    }


# ---------------------------------------------------------------------------
# CD-Retter & Partner Voucher Codes
# ---------------------------------------------------------------------------

_VOUCHER_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def _normalize_voucher_code(raw: str) -> str:
    cleaned = re.sub(r"\s+", "", (raw or "").strip().upper())
    return cleaned[:64]


def _ensure_utc_dt(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


class VoucherRedeemRequest(BaseModel):
    code: str


class VoucherGenerateRequest(BaseModel):
    count: int = 10
    months: int = 12
    prefix: str = "CDRETTER"
    partner_slug: Optional[str] = None
    label: Optional[str] = None
    expires_in_days: Optional[int] = None


@router.get("/voucher-preview/{code}")
def preview_voucher_code(
    code: str,
    session: Session = Depends(get_session),
):
    """Public preview of a voucher code for /signup?voucher=... (does not expose PII)."""
    norm_code = _normalize_voucher_code(code)
    if not norm_code or len(norm_code) < 5:
        return {
            "valid": False,
            "status": "not_found",
            "months": 0,
            "label": "",
            "partner_slug": None,
        }

    voucher = session.exec(select(VoucherCode).where(VoucherCode.code == norm_code)).first()
    if not voucher:
        return {
            "valid": False,
            "status": "not_found",
            "months": 0,
            "label": "",
            "partner_slug": None,
        }

    now = datetime.now(timezone.utc)
    if voucher.redeemed_at is not None:
        return {
            "valid": False,
            "status": "redeemed",
            "months": voucher.months,
            "label": voucher.label,
            "partner_slug": voucher.partner_slug,
        }

    exp = _ensure_utc_dt(voucher.expires_at)
    if exp is not None and exp < now:
        return {
            "valid": False,
            "status": "expired",
            "months": voucher.months,
            "label": voucher.label,
            "partner_slug": voucher.partner_slug,
        }

    return {
        "valid": True,
        "status": "valid",
        "months": voucher.months,
        "label": voucher.label,
        "partner_slug": voucher.partner_slug,
    }


@router.post("/redeem-voucher")
def redeem_voucher_code(
    payload: VoucherRedeemRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Redeem a single-use CD-Retter / partner voucher code and activate Family Cloud."""
    norm_code = _normalize_voucher_code(payload.code)
    if not norm_code or len(norm_code) < 5:
        raise HTTPException(status_code=400, detail="Bitte einen gültigen Gutschein-Code eingeben.")

    voucher = session.exec(select(VoucherCode).where(VoucherCode.code == norm_code)).first()
    if not voucher:
        raise HTTPException(status_code=404, detail="Gutschein-Code nicht gefunden. Bitte Schreibweise prüfen.")

    if voucher.redeemed_at is not None:
        raise HTTPException(status_code=400, detail="Dieser Gutschein-Code wurde bereits eingelöst.")

    now = datetime.now(timezone.utc)
    exp = _ensure_utc_dt(voucher.expires_at)
    if exp is not None and exp < now:
        raise HTTPException(status_code=400, detail="Dieser Gutschein-Code ist leider abgelaufen.")

    fid = get_family_id(current_user)
    valid_until = now + timedelta(days=max(30, round(voucher.months * 30.4375)))

    current_user.family_cloud = True
    current_user.all_worlds_pass = True
    session.add(current_user)
    apply_family_cloud_entitlement(session, current_user, True)

    voucher.redeemed_by_user_id = current_user.id
    voucher.redeemed_by_family_id = fid
    voucher.redeemed_at = now
    voucher.valid_until = valid_until
    session.add(voucher)
    session.commit()
    session.refresh(voucher)

    plan_status = get_user_plan_status(session, current_user)
    return {
        "status": "ok",
        "message": f"Allegra! Dein Gutschein ({voucher.months} Monate Family Cloud) ist jetzt aktiv.",
        "code": voucher.code,
        "months": voucher.months,
        "label": voucher.label,
        "partner_slug": voucher.partner_slug,
        "valid_until": valid_until.isoformat(),
        "plan": plan_status,
    }


@router.post("/admin/vouchers/generate")
def generate_voucher_codes(
    payload: VoucherGenerateRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Superadmin: generate a batch of CD-Retter / partner voucher codes with QR signup URLs."""
    if not is_superadmin(current_user):
        raise HTTPException(status_code=403, detail="Nur für Superadmins erlaubt.")

    safe_count = max(1, min(int(payload.count or 1), 100))
    safe_months = max(1, min(int(payload.months or 12), 60))
    raw_prefix = re.sub(r"[^A-Z0-9]+", "", (payload.prefix or "CDRETTER").upper())[:12] or "CDRETTER"
    partner_slug = (
        re.sub(r"[^a-z0-9_-]+", "-", (payload.partner_slug or "").strip().lower()).strip("-")[:48]
        or None
    )
    label = (payload.label or f"CD-Retter · {safe_months} Monate Family Cloud").strip()[:120]

    expires_at: Optional[datetime] = None
    if payload.expires_in_days is not None and payload.expires_in_days > 0:
        expires_at = datetime.now(timezone.utc) + timedelta(days=min(int(payload.expires_in_days), 1825))

    base_domain = (get_app_base_domain() or os.getenv("APP_DOMAIN") or "app.miamusica.io").strip()
    if not base_domain.startswith("http"):
        signup_base = f"https://{base_domain}/signup"
    else:
        signup_base = f"{base_domain.rstrip('/')}/signup"

    created: List[Dict[str, object]] = []
    attempts = 0
    while len(created) < safe_count and attempts < safe_count * 5:
        attempts += 1
        part1 = "".join(secrets.choice(_VOUCHER_ALPHABET) for _ in range(4))
        part2 = "".join(secrets.choice(_VOUCHER_ALPHABET) for _ in range(4))
        code = f"{raw_prefix}-{part1}-{part2}"
        exists = session.exec(select(VoucherCode.id).where(VoucherCode.code == code)).first()
        if exists is not None:
            continue
        row = VoucherCode(
            code=code,
            product="family_cloud",
            months=safe_months,
            partner_slug=partner_slug,
            label=label,
            created_by_user_id=current_user.id,
            expires_at=expires_at,
        )
        session.add(row)
        created.append(
            {
                "code": code,
                "months": safe_months,
                "partner_slug": partner_slug,
                "label": label,
                "expires_at": expires_at.isoformat() if expires_at else None,
                "redeem_url": f"{signup_base}?voucher={code}",
            }
        )

    session.commit()
    return {"count": len(created), "vouchers": created}


@router.get("/admin/vouchers")
def list_voucher_codes(
    partner_slug: Optional[str] = None,
    redeemed: str = "all",
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Superadmin: list voucher codes and per-partner redemption stats for commission accounting."""
    if not is_superadmin(current_user):
        raise HTTPException(status_code=403, detail="Nur für Superadmins erlaubt.")

    stmt = select(VoucherCode).order_by(VoucherCode.created_at.desc())
    if partner_slug and partner_slug.strip():
        stmt = stmt.where(VoucherCode.partner_slug == partner_slug.strip().lower())
    rows = session.exec(stmt).all()

    by_partner: Dict[str, Dict[str, int]] = {}
    for r in rows:
        key = r.partner_slug or "direkt"
        stat = by_partner.setdefault(key, {"total": 0, "redeemed": 0, "open": 0})
        stat["total"] += 1
        if r.redeemed_at is not None:
            stat["redeemed"] += 1
        else:
            stat["open"] += 1

    filtered = rows
    if redeemed == "yes":
        filtered = [r for r in rows if r.redeemed_at is not None]
    elif redeemed == "no":
        filtered = [r for r in rows if r.redeemed_at is None]

    return {
        "total": len(rows),
        "redeemed_count": sum(1 for r in rows if r.redeemed_at is not None),
        "open_count": sum(1 for r in rows if r.redeemed_at is None),
        "by_partner": [
            {"partner_slug": k, **v} for k, v in sorted(by_partner.items())
        ],
        "vouchers": [
            {
                "id": r.id,
                "code": r.code,
                "months": r.months,
                "partner_slug": r.partner_slug,
                "label": r.label,
                "created_at": r.created_at.isoformat() if r.created_at else None,
                "expires_at": r.expires_at.isoformat() if r.expires_at else None,
                "redeemed_at": r.redeemed_at.isoformat() if r.redeemed_at else None,
                "redeemed_by_family_id": r.redeemed_by_family_id,
                "valid_until": r.valid_until.isoformat() if r.valid_until else None,
            }
            for r in filtered[:200]
        ],
    }
