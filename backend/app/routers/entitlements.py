import hashlib
import hmac
import json
import os
import time
from typing import List, Optional
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

import requests
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import func
from sqlmodel import Session, select

from app.auth import get_current_user
from app.database import get_session
from app.models import PlayEvent, User
from app.services.tenant_service import apply_family_cloud_entitlement

router = APIRouter(prefix="/api/entitlements", tags=["entitlements"])

VALID_SKIN_IDS = {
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
    "single_skin": {
        "product_id": "miamusica_single_skin",
        "label": "Wunsch-Welt sofort freischalten",
        "price_chf": 1.90,
        "type": "non_consumable",
        "env_checkout_key": "LEMONSQUEEZY_CHECKOUT_SINGLE_SKIN",
        "env_stripe_price_key": "STRIPE_PRICE_ID_SINGLE_SKIN",
    },
    "all_worlds_pass": {
        "product_id": "miamusica_all_worlds_pass",
        "label": "All-Worlds Pass (alle 25+ Welten)",
        "price_chf": 7.90,
        "type": "non_consumable",
        "env_checkout_key": "LEMONSQUEEZY_CHECKOUT_ALL_WORLDS",
        "env_stripe_price_key": "STRIPE_PRICE_ID_ALL_WORLDS",
    },
    "pro_studio": {
        "product_id": "miamusica_pro_studio",
        "label": "MiaMusica Digitizer Studio Pro",
        "price_chf": 19.90,
        "type": "non_consumable",
        "env_checkout_key": "LEMONSQUEEZY_CHECKOUT_PRO_STUDIO",
        "env_stripe_price_key": "STRIPE_PRICE_ID_PRO_STUDIO",
    },
    "family_cloud": {
        "product_id": "miamusica_family_cloud",
        "label": "MiaMusica Family Cloud (100 GB CH/EU)",
        "price_chf": 6.90,
        "type": "subscription",
        "env_checkout_key": "LEMONSQUEEZY_CHECKOUT_FAMILY_CLOUD",
        "env_stripe_price_key": "STRIPE_PRICE_ID_FAMILY_CLOUD",
    },
    "supporter_coin": {
        "product_id": "miamusica_supporter_coin",
        "label": "Goldene Jukebox-Münze (Supporter)",
        "price_chf": 2.00,
        "type": "consumable",
        "env_checkout_key": "LEMONSQUEEZY_CHECKOUT_SUPPORTER_COIN",
        "env_stripe_price_key": "STRIPE_PRICE_ID_SUPPORTER_COIN",
    },
}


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


def _resolve_request_origin(request: Request) -> str:
    origin = (request.headers.get("origin") or "").strip().rstrip("/")
    if origin.startswith("https://") or origin.startswith("http://"):
        return origin
    proto = (request.headers.get("x-forwarded-proto") or request.url.scheme or "https").split(",")[0].strip()
    host = (request.headers.get("x-forwarded-host") or request.headers.get("host") or "").split(",")[0].strip()
    if host:
        return f"{proto}://{host}"
    app_domain = (os.getenv("APP_DOMAIN") or "").strip()
    return f"https://{app_domain}" if app_domain else "http://localhost:3000"


def _create_stripe_checkout_session(
    request: Request,
    user: User,
    product_key: str,
    skin_id: Optional[str] = None,
) -> str:
    secret_key = (os.getenv("STRIPE_SECRET_KEY") or "").strip()
    price_id = _get_stripe_price_id(product_key)
    if not secret_key or not price_id:
        raise HTTPException(status_code=503, detail="Stripe Checkout ist nicht konfiguriert.")

    is_sub = IAP_CATALOG[product_key]["type"] == "subscription"
    origin = _resolve_request_origin(request)
    fid = str(getattr(user, "family_id", 1) or 1)

    form_data = {
        "mode": "subscription" if is_sub else "payment",
        "line_items[0][price]": price_id,
        "line_items[0][quantity]": "1",
        "client_reference_id": str(user.id),
        "success_url": f"{origin}/?billing=success",
        "cancel_url": f"{origin}/?billing=cancelled",
        "allow_promotion_codes": "true",
        "metadata[user_id]": str(user.id),
        "metadata[username]": user.username,
        "metadata[family_id]": fid,
        "metadata[product]": product_key,
    }
    if skin_id:
        form_data["metadata[skin_id]"] = skin_id
    if getattr(user, "email", None):
        form_data["customer_email"] = user.email
    if is_sub:
        form_data["subscription_data[metadata][user_id]"] = str(user.id)
        form_data["subscription_data[metadata][username]"] = user.username
        form_data["subscription_data[metadata][family_id]"] = fid
        form_data["subscription_data[metadata][product]"] = product_key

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
    return url


def _public_catalog() -> dict:
    out = {}
    for key, info in IAP_CATALOG.items():
        checkout_base = (os.getenv(info["env_checkout_key"]) or "").strip()
        out[key] = {
            "product_id": info["product_id"],
            "label": info["label"],
            "price_chf": info["price_chf"],
            "type": info["type"],
            "checkout_configured": bool(checkout_base) or _is_stripe_configured(key),
        }
    return out


def _build_lemonsqueezy_checkout_url(
    base_url: str,
    user: User,
    product_key: str,
    skin_id: Optional[str] = None,
) -> str:
    parsed = urlparse(base_url)
    params = dict(parse_qsl(parsed.query, keep_blank_values=True))
    params["checkout[custom][user_id]"] = str(user.id)
    params["checkout[custom][username]"] = user.username
    params["checkout[custom][product]"] = product_key
    if skin_id:
        params["checkout[custom][skin_id]"] = skin_id
    return urlunparse(parsed._replace(query=urlencode(params)))


def _get_family_world_entitlements(user: User, session: Session) -> tuple[List[str], bool]:
    """Aggregate unlocked skins and All-Worlds Pass across all members of the user's family."""
    fid = int(getattr(user, "family_id", 1) or 1)
    family_users = session.exec(select(User).where(User.family_id == fid)).all()
    if not family_users:
        family_users = [user]

    unlocked_union: List[str] = []
    seen = set()
    all_worlds = False
    for member in family_users:
        if bool(member.all_worlds_pass):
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

    family_unlocked_skins, family_all_worlds = _get_family_world_entitlements(user, session)

    return {
        "user_id": user.id,
        "username": user.username,
        "skin_plays": effective_plays,
        "unlocked_skins": family_unlocked_skins,
        "all_worlds_pass": family_all_worlds,
        "early_adopter": bool(user.early_adopter),
        "pro_studio": bool(user.pro_studio),
        "family_cloud": bool(user.family_cloud),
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
    current_user: User = Depends(get_current_user),
):
    product_key = (payload.product or "").strip().lower()
    if product_key not in IAP_CATALOG:
        raise HTTPException(status_code=400, detail="Unbekanntes Produkt.")

    skin_id: Optional[str] = None
    if product_key == "single_skin":
        skin_id = (payload.skin_id or "").strip().lower()
        if skin_id not in VALID_SKIN_IDS:
            raise HTTPException(status_code=400, detail="Ungültige Themenwelt für Checkout.")

    if _is_stripe_configured(product_key):
        checkout_url = _create_stripe_checkout_session(request, current_user, product_key, skin_id)
        return {
            "configured": True,
            "provider": "stripe",
            "product": product_key,
            "checkout_url": checkout_url,
        }

    base_url = (os.getenv(IAP_CATALOG[product_key]["env_checkout_key"]) or "").strip()
    if not base_url:
        return {
            "configured": False,
            "provider": "stripe" if (os.getenv("STRIPE_SECRET_KEY") or "").strip() else "lemonsqueezy",
            "product": product_key,
            "checkout_url": None,
        }

    return {
        "configured": True,
        "provider": "lemonsqueezy",
        "product": product_key,
        "checkout_url": _build_lemonsqueezy_checkout_url(base_url, current_user, product_key, skin_id),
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

    if skin_id in family_unlocked or family_all_worlds:
        return {
            "ok": True,
            "already_unlocked": True,
            "entitlements": _serialize_entitlements(current_user, session),
        }

    from app.auth import is_superadmin
    if billing_mode != "open_beta" and not is_superadmin(current_user):
        base_url = (os.getenv(IAP_CATALOG["single_skin"]["env_checkout_key"]) or "").strip()
        checkout_url = (
            _build_lemonsqueezy_checkout_url(base_url, current_user, "single_skin", skin_id)
            if base_url
            else None
        )
        raise HTTPException(
            status_code=402,
            detail={
                "code": "PAYMENT_REQUIRED",
                "product_id": IAP_CATALOG["single_skin"]["product_id"],
                "skin_id": skin_id,
                "price_chf": IAP_CATALOG["single_skin"]["price_chf"],
                "checkout_url": checkout_url,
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

    from app.auth import is_superadmin
    if payload.enabled and billing_mode != "open_beta" and not family_all_worlds and not is_superadmin(current_user):
        base_url = (os.getenv(IAP_CATALOG["all_worlds_pass"]["env_checkout_key"]) or "").strip()
        checkout_url = (
            _build_lemonsqueezy_checkout_url(base_url, current_user, "all_worlds_pass")
            if base_url
            else None
        )
        raise HTTPException(
            status_code=402,
            detail={
                "code": "PAYMENT_REQUIRED",
                "product_id": IAP_CATALOG["all_worlds_pass"]["product_id"],
                "price_chf": IAP_CATALOG["all_worlds_pass"]["price_chf"],
                "checkout_url": checkout_url,
            },
        )

    if not payload.enabled and current_user.role == "admin":
        fid = int(getattr(current_user, "family_id", 1) or 1)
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


def _resolve_verified_webhook_product(attributes: dict) -> tuple[Optional[str], bool]:
    """Map verified Lemon Squeezy product_id/variant_id to an internal catalog key.

    Never trust client-controllable `custom_data.product` from checkout query params.
    Returns (product_key_or_none, has_any_configured_mapping).
    """
    mapping_specs = [
        ("single_skin", "LEMONSQUEEZY_PRODUCT_ID_SINGLE_SKIN", "LEMONSQUEEZY_VARIANT_ID_SINGLE_SKIN"),
        ("all_worlds_pass", "LEMONSQUEEZY_PRODUCT_ID_ALL_WORLDS", "LEMONSQUEEZY_VARIANT_ID_ALL_WORLDS"),
        ("pro_studio", "LEMONSQUEEZY_PRODUCT_ID_PRO_STUDIO", "LEMONSQUEEZY_VARIANT_ID_PRO_STUDIO"),
        ("family_cloud", "LEMONSQUEEZY_PRODUCT_ID_FAMILY_CLOUD", "LEMONSQUEEZY_VARIANT_ID_FAMILY_CLOUD"),
    ]
    product_map: dict[str, str] = {}
    variant_map: dict[str, str] = {}
    for key, p_env, v_env in mapping_specs:
        pv = (os.getenv(p_env) or "").strip()
        vv = (os.getenv(v_env) or "").strip()
        if pv:
            product_map[pv] = key
        if vv:
            variant_map[vv] = key

    if not product_map and not variant_map:
        return None, False

    first_item = attributes.get("first_order_item") or {}
    if not isinstance(first_item, dict):
        first_item = {}

    candidate_variants = [
        str(first_item.get("variant_id") or "").strip(),
        str(attributes.get("variant_id") or "").strip(),
    ]
    for cv in candidate_variants:
        if cv and cv in variant_map:
            return variant_map[cv], True

    candidate_products = [
        str(first_item.get("product_id") or "").strip(),
        str(attributes.get("product_id") or "").strip(),
    ]
    for cp in candidate_products:
        if cp and cp in product_map:
            return product_map[cp], True

    return None, True


@router.post("/webhooks/lemonsqueezy")
async def lemonsqueezy_webhook(
    request: Request,
    session: Session = Depends(get_session),
):
    """
    Verified Lemon Squeezy webhook handler (HMAC-SHA256 via X-Signature).
    Grants or revokes user entitlements strictly from verified product_id/variant_id.
    """
    secret = (os.getenv("LEMONSQUEEZY_WEBHOOK_SECRET") or "").strip()
    if not secret:
        raise HTTPException(status_code=503, detail="Lemon Squeezy webhook secret not configured.")

    raw_body = await request.body()
    provided_sig = (request.headers.get("x-signature") or "").strip()
    expected_sig = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    if not provided_sig or not hmac.compare_digest(provided_sig, expected_sig):
        raise HTTPException(status_code=401, detail="Invalid webhook signature.")

    try:
        payload = json.loads(raw_body.decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON payload.")

    meta = payload.get("meta") or {}
    allow_test_mode = (os.getenv("LEMONSQUEEZY_ALLOW_TEST_MODE") or "").strip().lower() in ("1", "true", "yes")
    if bool(meta.get("test_mode")) and not allow_test_mode:
        raise HTTPException(status_code=400, detail="Test mode webhooks are rejected.")

    event_name = (meta.get("event_name") or "").strip().lower()
    custom_data = meta.get("custom_data") or {}
    attributes = (payload.get("data") or {}).get("attributes") or {}
    status_val = (attributes.get("status") or "").strip().lower()

    verified_product, has_mapping = _resolve_verified_webhook_product(attributes)
    if not has_mapping:
        raise HTTPException(status_code=503, detail="Lemon Squeezy product/variant IDs not configured.")

    user: Optional[User] = None
    raw_user_id = custom_data.get("user_id")
    if raw_user_id is not None and str(raw_user_id).isdigit():
        user = session.get(User, int(raw_user_id))
    if user is None and custom_data.get("username"):
        uname = str(custom_data["username"]).strip().lower()
        user = session.exec(select(User).where(User.username == uname)).first()

    if user is None:
        return {"ok": True, "ignored": True, "reason": "user_not_found"}

    product = verified_product or ""
    if not product:
        return {"ok": True, "ignored": True, "reason": "unknown_product_id"}

    skin_id = str(custom_data.get("skin_id") or "").strip().lower()
    changed = False

    if event_name == "order_created" and status_val == "paid":
        if product == "all_worlds_pass":
            user.all_worlds_pass = True
            changed = True
        elif product == "single_skin" and skin_id in VALID_SKIN_IDS:
            unlocked = _parse_unlocked_skins(user.unlocked_skins_json)
            if skin_id not in unlocked:
                unlocked.append(skin_id)
                user.unlocked_skins_json = json.dumps(unlocked)
                changed = True
        elif product == "pro_studio":
            user.pro_studio = True
            changed = True
        elif product == "family_cloud":
            user.family_cloud = True
            apply_family_cloud_entitlement(session, user, True)
            changed = True
    elif event_name == "order_refunded":
        if product == "all_worlds_pass":
            user.all_worlds_pass = False
            changed = True
        elif product == "single_skin" and skin_id in VALID_SKIN_IDS:
            unlocked = [s for s in _parse_unlocked_skins(user.unlocked_skins_json) if s != skin_id]
            user.unlocked_skins_json = json.dumps(unlocked)
            changed = True
        elif product == "pro_studio":
            user.pro_studio = False
            changed = True
        elif product == "family_cloud":
            user.family_cloud = False
            apply_family_cloud_entitlement(session, user, False)
            changed = True
    elif event_name in ("subscription_created", "subscription_updated", "subscription_resumed") and product == "family_cloud":
        if status_val in ("active", "on_trial"):
            user.family_cloud = True
            apply_family_cloud_entitlement(session, user, True)
            changed = True
        elif status_val in ("expired", "unpaid"):
            user.family_cloud = False
            apply_family_cloud_entitlement(session, user, False)
            changed = True
    elif event_name == "subscription_expired" and product == "family_cloud":
        user.family_cloud = False
        apply_family_cloud_entitlement(session, user, False)
        changed = True

    if changed:
        session.add(user)
        session.commit()

    return {
        "ok": True,
        "event": event_name,
        "user_id": user.id,
        "product": product,
        "updated": changed,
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
    Grants or revokes user & family entitlements from Checkout and Subscription events.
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

    event_type = (event.get("type") or "").strip().lower()
    obj = ((event.get("data") or {}).get("object") or {})
    metadata = obj.get("metadata") or {}

    user: Optional[User] = None
    raw_user_id = metadata.get("user_id") or obj.get("client_reference_id")
    if raw_user_id is not None and str(raw_user_id).isdigit():
        user = session.get(User, int(raw_user_id))
    if user is None and metadata.get("username"):
        uname = str(metadata["username"]).strip().lower()
        user = session.exec(select(User).where(User.username == uname)).first()
    if user is None:
        cust_email = (obj.get("customer_email") or (obj.get("customer_details") or {}).get("email") or "").strip().lower()
        if cust_email:
            user = session.exec(select(User).where(User.email == cust_email)).first()

    if user is None:
        return {"ok": True, "ignored": True, "reason": "user_not_found"}

    product = ""
    # Prefer verified Stripe Price ID from subscription items when present
    items_data = ((obj.get("items") or {}).get("data") or [])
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
        return {"ok": True, "ignored": True, "reason": "unknown_product"}

    skin_id = str(metadata.get("skin_id") or "").strip().lower()
    changed = False

    if event_type == "checkout.session.completed":
        payment_status = (obj.get("payment_status") or "").strip().lower()
        session_status = (obj.get("status") or "").strip().lower()
        if payment_status in ("paid", "no_payment_required") or session_status == "complete":
            if product == "all_worlds_pass":
                user.all_worlds_pass = True
                changed = True
            elif product == "single_skin" and skin_id in VALID_SKIN_IDS:
                unlocked = _parse_unlocked_skins(user.unlocked_skins_json)
                if skin_id not in unlocked:
                    unlocked.append(skin_id)
                    user.unlocked_skins_json = json.dumps(unlocked)
                    changed = True
            elif product == "pro_studio":
                user.pro_studio = True
                changed = True
            elif product == "family_cloud":
                user.family_cloud = True
                apply_family_cloud_entitlement(session, user, True)
                changed = True
    elif event_type in ("customer.subscription.created", "customer.subscription.updated") and product == "family_cloud":
        sub_status = (obj.get("status") or "").strip().lower()
        if sub_status in ("active", "trialing"):
            user.family_cloud = True
            apply_family_cloud_entitlement(session, user, True)
            changed = True
        elif sub_status in ("canceled", "unpaid", "incomplete_expired"):
            user.family_cloud = False
            apply_family_cloud_entitlement(session, user, False)
            changed = True
    elif event_type == "customer.subscription.deleted" and product == "family_cloud":
        user.family_cloud = False
        apply_family_cloud_entitlement(session, user, False)
        changed = True

    if changed:
        session.add(user)
        session.commit()

    return {
        "ok": True,
        "provider": "stripe",
        "event": event_type,
        "user_id": user.id,
        "product": product,
        "updated": changed,
    }
