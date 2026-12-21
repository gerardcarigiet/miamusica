import hashlib
import hmac
import json
import os
import secrets
import sys
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

_TEST_STORAGE = tempfile.mkdtemp(prefix="miamusica_billing_pytest_")
os.environ.setdefault("STORAGE_DIR", _TEST_STORAGE)

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.auth import create_access_token, get_password_hash
from app.database import engine, init_db
from app.main import app
from app.models import (
    FAMILY_CLOUD_MAX_MEMBERS,
    FAMILY_CLOUD_STORAGE_QUOTA_BYTES,
    FREEMIUM_FREE_MAX_MEMBERS,
    FREEMIUM_FREE_STORAGE_QUOTA_BYTES,
    Family,
    Track,
    User,
)
from app.services.plan_service import ALL_FEATURES, CORE_FREE_FEATURES, get_user_plan_status


@pytest.fixture(scope="module")
def client():
    init_db()
    with TestClient(app) as c:
        yield c


def _make_user(
    username: str,
    role: str = "family",
    days_ago: int = 0,
    pro_studio: bool = False,
    family_cloud: bool = False,
) -> User:
    return User(
        username=username,
        hashed_password=get_password_hash(f"Pass-{secrets.token_hex(6)}"),
        role=role,
        pro_studio=pro_studio,
        family_cloud=family_cloud,
        created_at=datetime.now(timezone.utc) - timedelta(days=days_ago),
    )


def _auth_header_for(user: User) -> dict:
    token = create_access_token(
        data={
            "sub": user.username,
            "role": user.role,
            "family_id": user.family_id,
            "tv": int(getattr(user, "token_version", 0) or 0),
        }
    )
    return {"Authorization": f"Bearer {token}"}


def test_plan_service_open_beta_and_freemium_tiers(monkeypatch):
    # Open Beta unlocks everything
    monkeypatch.setenv("APP_RELEASE_MODE", "open_beta")
    expired_user = _make_user("beta_u", days_ago=90)
    status = get_user_plan_status(expired_user)
    assert status["mode"] == "open_beta"
    assert status["all_features_unlocked"] is True

    # Freemium: fresh user gets Reverse Trial
    monkeypatch.setenv("APP_RELEASE_MODE", "freemium")
    fresh_user = _make_user("fresh_u", days_ago=2)
    status = get_user_plan_status(fresh_user)
    assert status["plan"] == "reverse_trial"
    assert status["all_features_unlocked"] is True
    assert status["trial_days_remaining"] >= 27

    # Freemium: expired trial user falls back to free core
    old_user = _make_user("old_u", days_ago=45)
    status = get_user_plan_status(old_user)
    assert status["plan"] == "free"
    assert status["all_features_unlocked"] is False
    assert set(status["features"]) == CORE_FREE_FEATURES

    # Freemium: paid pro_studio user stays unlocked after trial
    pro_user = _make_user("pro_u", days_ago=45, pro_studio=True)
    status = get_user_plan_status(pro_user)
    assert status["plan"] == "pro"
    assert status["all_features_unlocked"] is True
    assert set(status["features"]) == ALL_FEATURES

    # Freemium: paid family_cloud user stays unlocked after trial
    cloud_user = _make_user("cloud_u", days_ago=45, family_cloud=True)
    status = get_user_plan_status(cloud_user)
    assert status["plan"] == "family_cloud"
    assert status["all_features_unlocked"] is True


def test_freemium_quotas_and_member_limits(client: TestClient, monkeypatch):
    monkeypatch.setenv("APP_RELEASE_MODE", "freemium")
    monkeypatch.delenv("ENFORCE_STORAGE_QUOTAS", raising=False)

    # Register a new family in freemium mode -> must get 3 GB and 1 max member
    uname = f"free_q_{secrets.token_hex(4)}"
    pwd = f"StrongPass-{secrets.token_hex(4)}!"
    reg = client.post(
        "/api/auth/register-family",
        json={
            "family_name": "Free Quota Fam",
            "username": uname,
            "password": pwd,
        },
    )
    assert reg.status_code == 200, reg.text
    client.cookies.clear()
    headers = {"Authorization": f"Bearer {reg.json()['token']}"}
    fam_id = reg.json()["family_id"]

    plan = client.get("/api/extras/plan", headers=headers).json()
    assert plan["mode"] == "freemium"
    assert plan["family"]["storage_quota_bytes"] == FREEMIUM_FREE_STORAGE_QUOTA_BYTES
    assert plan["family"]["max_members"] == FREEMIUM_FREE_MAX_MEMBERS
    assert plan["billing"]["provider"] == "stripe"
    assert set(plan["billing"]["products"].keys()) == {"family_cloud", "family_cloud_yearly", "pro_studio"}

    # Even during reverse trial, adding a 2nd family member above max_members=1 hits MEMBER_LIMIT_REACHED
    inv_res = client.post(
        "/api/auth/invites",
        json={"label": "Partner", "role": "family"},
        headers=headers,
    )
    assert inv_res.status_code == 402, inv_res.text
    assert inv_res.json()["detail"]["code"] == "MEMBER_LIMIT_REACHED"

    add_user_res = client.post(
        "/api/auth/users",
        json={"username": f"second_{secrets.token_hex(3)}", "password": f"Second-{secrets.token_hex(4)}!", "role": "family"},
        headers=headers,
    )
    assert add_user_res.status_code == 402, add_user_res.text
    assert add_user_res.json()["detail"]["code"] == "MEMBER_LIMIT_REACHED"

    # Lower quota to 100 bytes and verify STORAGE_QUOTA_EXCEEDED on upload
    with Session(engine) as s:
        fam = s.get(Family, fam_id)
        fam.storage_quota_bytes = 100
        s.add(fam)
        s.commit()

    mp3_bytes = b"ID3\x03\x00\x00\x00\x00\x00\x00" + b"\x00" * 502
    up_res = client.post(
        "/api/import/file",
        files={"file": ("quota_test.mp3", mp3_bytes, "audio/mpeg")},
        headers=headers,
    )
    assert up_res.status_code == 402, up_res.text
    assert up_res.json()["detail"]["code"] == "STORAGE_QUOTA_EXCEEDED"


def test_all_pro_family_feature_gates_in_freemium_mode(client: TestClient, monkeypatch):
    monkeypatch.setenv("APP_RELEASE_MODE", "freemium")

    pw = f"GatePass-{secrets.token_hex(4)}!"
    uname = f"expired_free_{secrets.token_hex(4)}"
    with Session(engine) as s:
        fam = Family(
            name="Expired Free Fam",
            slug=f"exp-free-{secrets.token_hex(4)}",
            plan="free",
            storage_quota_bytes=FREEMIUM_FREE_STORAGE_QUOTA_BYTES,
            max_members=1,
        )
        s.add(fam)
        s.flush()
        user = User(
            family_id=fam.id,
            username=uname,
            hashed_password=get_password_hash(pw),
            role="admin",
            created_at=datetime.now(timezone.utc) - timedelta(days=45),
        )
        s.add(user)
        s.flush()
        tr = Track(
            family_id=fam.id,
            title="Core Free Track",
            artist="Core Artist",
            album="Core Album",
            file_path="/tmp/core_free.mp3",
            file_size_bytes=123,
            uploader_id=user.id,
        )
        s.add(tr)
        s.commit()
        s.refresh(user)
        s.refresh(tr)
        user_id = user.id
        track_id = tr.id
        headers = _auth_header_for(user)

    # Core library endpoints remain 100% accessible
    assert client.get("/api/tracks", headers=headers).status_code == 200
    assert client.get("/api/playlists", headers=headers).status_code == 200

    # All 9 Pro/Family features must return 402 FEATURE_UPGRADE_REQUIRED for expired free user
    gated_checks = [
        ("album_bulk_edit", client.patch("/api/tracks/album-bulk", json={"album": "Core Album", "new_album": "New"}, headers=headers)),
        ("family_tips_memories", client.post("/api/extras/family-tips", json={"track_id": track_id, "to_username": "all", "message": "Hi"}, headers=headers)),
        ("listen_together", client.post("/api/together/sessions", json={"name": "Living Room"}, headers=headers)),
        ("carplay_subsonic", client.get(f"/rest/ping?u={uname}&p={pw}&f=json")),
        ("audio_analysis_mood_radar", client.get("/api/extras/mood-radar", headers=headers)),
        ("sweet_fades_auto_dj", client.get("/api/extras/harmonic-mix", headers=headers)),
        ("cd_batch_rip", client.post("/api/import/cd/rip", json={"album": "CD", "artist": "Art", "tracks": []}, headers=headers)),
        ("family_multi_user", client.post("/api/auth/invites", json={"label": "Kid"}, headers=headers)),
        ("offline_batch", client.get("/api/extras/sync-manifest", headers=headers)),
    ]
    for feature_key, resp in gated_checks:
        assert resp.status_code == 402, f"{feature_key} expected 402, got {resp.status_code}: {resp.text}"
        detail = resp.json()["detail"]
        assert detail["code"] == "FEATURE_UPGRADE_REQUIRED"
        assert detail["feature"] == feature_key

    # Free expired user has all_worlds_pass=False; unlocking pro_studio sets all_worlds_pass=True
    ent_free = client.get("/api/entitlements/me", headers=headers).json()
    assert ent_free["all_worlds_pass"] is False

    with Session(engine) as s:
        u = s.get(User, user_id)
        u.pro_studio = True
        s.add(u)
        s.commit()

    ent_pro = client.get("/api/entitlements/me", headers=headers).json()
    assert ent_pro["pro_studio"] is True
    assert ent_pro["all_worlds_pass"] is True
    assert client.get("/api/extras/mood-radar", headers=headers).status_code == 200
    assert client.get(f"/rest/ping?u={uname}&p={pw}&f=json").status_code == 200


def test_storage_capacity_early_alert_infomaniak(monkeypatch):
    from collections import namedtuple
    from app.services import notify_service
    from app.services.storage_service import storage_backend

    DiskUsage = namedtuple("DiskUsage", ["total", "used", "free"])
    pushed = []

    def fake_push(**kwargs):
        pushed.append(kwargs)

    monkeypatch.setattr(notify_service, "send_admin_push", fake_push)
    monkeypatch.setenv("STORAGE_WARN_PCT", "70")
    monkeypatch.setenv("STORAGE_CRIT_PCT", "85")
    monkeypatch.delenv("STORAGE_TARGET_PROVIDER", raising=False)

    # 50% used -> ok, no push
    monkeypatch.setattr("shutil.disk_usage", lambda _p: DiskUsage(100 * 1024**3, 50 * 1024**3, 50 * 1024**3))
    cap_ok = storage_backend.check_and_alert_storage_capacity()
    assert cap_ok["status"] == "ok"
    assert cap_ok["target_provider"] == "Infomaniak (CH Object Storage)"
    assert len(pushed) == 0

    # 75% used -> warning push mentioning Infomaniak
    monkeypatch.setattr("shutil.disk_usage", lambda _p: DiskUsage(100 * 1024**3, 75 * 1024**3, 25 * 1024**3))
    cap_warn = storage_backend.check_and_alert_storage_capacity()
    assert cap_warn["status"] == "warning"
    assert len(pushed) == 1
    assert "Infomaniak" in pushed[0]["message"]
    assert pushed[0]["priority"] == "high"
    assert pushed[0]["dedupe_key"] == "storage_capacity_warning"

    # 90% used -> critical push mentioning Infomaniak
    monkeypatch.setattr("shutil.disk_usage", lambda _p: DiskUsage(100 * 1024**3, 90 * 1024**3, 10 * 1024**3))
    cap_crit = storage_backend.check_and_alert_storage_capacity()
    assert cap_crit["status"] == "critical"
    assert len(pushed) == 2
    assert "Infomaniak" in pushed[1]["message"]
    assert pushed[1]["priority"] == "urgent"
    assert pushed[1]["dedupe_key"] == "storage_capacity_critical"


def test_stripe_2plus1_checkout_webhook_idempotency_and_portal(client: TestClient, monkeypatch):
    webhook_secret = f"whsec_{secrets.token_hex(12)}"
    monkeypatch.setenv("APP_RELEASE_MODE", "freemium")
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_dummy_123")
    monkeypatch.setenv("STRIPE_WEBHOOK_SECRET", webhook_secret)
    monkeypatch.setenv("STRIPE_PRICE_ID_FAMILY_CLOUD", "price_family_cloud_test")
    monkeypatch.setenv("STRIPE_PRICE_ID_FAMILY_CLOUD_YEARLY", "price_family_cloud_yearly_test")
    monkeypatch.setenv("STRIPE_PRICE_ID_PRO_STUDIO", "price_pro_studio_test")
    monkeypatch.setenv("STRIPE_PRICE_ID_SUPPORTER_COIN", "price_supporter_coin_test")
    monkeypatch.delenv("STRIPE_CUSTOMER_PORTAL_URL", raising=False)

    pw = f"Stripe-{secrets.token_hex(6)}-Aa1!"
    uname = f"stripe_user_{secrets.token_hex(4)}"
    with Session(engine) as session:
        fam = Family(
            name="Stripe Fam",
            slug=f"stripe-fam-{secrets.token_hex(4)}",
            plan="free",
            storage_quota_bytes=FREEMIUM_FREE_STORAGE_QUOTA_BYTES,
            max_members=1,
        )
        session.add(fam)
        session.flush()
        user = User(
            family_id=fam.id,
            username=uname,
            hashed_password=get_password_hash(pw),
            role="admin",
            created_at=datetime.now(timezone.utc) - timedelta(days=45),
        )
        session.add(user)
        session.flush()
        track = Track(
            family_id=fam.id,
            title="Never Delete Me",
            artist="My Library",
            file_path="/tmp/keep_me.mp3",
            file_size_bytes=512,
            uploader_id=user.id,
        )
        session.add(track)
        session.commit()
        session.refresh(user)
        session.refresh(track)
        user_id = user.id
        family_id = fam.id
        track_id = track.id
        headers = _auth_header_for(user)

    # Verify Stripe-only 2+1 catalog
    me = client.get("/api/entitlements/me", headers=headers).json()
    assert set(me["catalog"].keys()) == {"family_cloud", "family_cloud_yearly", "pro_studio", "supporter_coin"}
    assert me["catalog"]["family_cloud"]["price_chf"] == 6.90
    assert me["catalog"]["family_cloud_yearly"]["price_chf"] == 69.00
    assert me["catalog"]["pro_studio"]["price_chf"] == 19.90
    assert me["catalog"]["supporter_coin"]["price_chf"] == 2.00

    # Portal URL before customer ID exists returns clean unconfigured response
    no_portal = client.post("/api/entitlements/portal-url", headers=headers)
    assert no_portal.status_code == 200
    assert no_portal.json() == {"configured": False, "portal_url": None, "reason": "no_stripe_customer"}

    # Mock Stripe Checkout & Billing Portal API calls
    called = []

    class _FakeResp:
        def __init__(self, payload):
            self.status_code = 200
            self._payload = payload

        def json(self):
            return self._payload

    def _fake_post(url, data=None, auth=None, timeout=15):
        called.append({"url": url, "data": data})
        if "billing_portal/sessions" in url:
            return _FakeResp({"id": "bps_test_1", "url": "https://billing.stripe.com/p/session/bps_test_1"})
        return _FakeResp({"id": "cs_test_123", "url": "https://checkout.stripe.com/c/pay/cs_test_123"})

    monkeypatch.setattr("app.routers.entitlements.requests.post", _fake_post)

    checkout_res = client.post("/api/entitlements/checkout-url", json={"product": "family_cloud_yearly"}, headers=headers)
    assert checkout_res.status_code == 200
    body = checkout_res.json()
    assert body["configured"] is True
    assert body["provider"] == "stripe"
    assert body["checkout_url"] == "https://checkout.stripe.com/c/pay/cs_test_123"
    assert called[-1]["data"]["line_items[0][price]"] == "price_family_cloud_yearly_test"
    assert called[-1]["data"]["mode"] == "subscription"

    def _sign_stripe(raw_bytes: bytes) -> str:
        ts = str(int(time.time()))
        sig = hmac.new(webhook_secret.encode("utf-8"), f"{ts}.".encode("utf-8") + raw_bytes, hashlib.sha256).hexdigest()
        return f"t={ts},v1={sig}"

    # Invalid signature -> 401
    event_id = f"evt_{secrets.token_hex(8)}"
    sub_payload = {
        "id": event_id,
        "type": "checkout.session.completed",
        "data": {
            "object": {
                "id": "cs_test_123",
                "customer": "cus_stripe_fam_1",
                "mode": "subscription",
                "status": "complete",
                "payment_status": "paid",
                "client_reference_id": str(user_id),
                "metadata": {"user_id": str(user_id), "product": "family_cloud_yearly"},
            }
        },
    }
    raw = json.dumps(sub_payload).encode("utf-8")
    bad = client.post(
        "/api/entitlements/webhooks/stripe",
        content=raw,
        headers={"Stripe-Signature": "t=12345,v1=deadbeef"},
    )
    assert bad.status_code == 401

    # Valid checkout.session.completed grants family_cloud, 100 GB, 6 members, all_worlds_pass, and stores customer ID
    ok = client.post(
        "/api/entitlements/webhooks/stripe",
        content=raw,
        headers={"Stripe-Signature": _sign_stripe(raw)},
    )
    assert ok.status_code == 200
    assert ok.json()["updated"] is True

    # Duplicate delivery with same event_id is safely ignored
    dup = client.post(
        "/api/entitlements/webhooks/stripe",
        content=raw,
        headers={"Stripe-Signature": _sign_stripe(raw)},
    )
    assert dup.status_code == 200
    assert dup.json()["duplicate"] is True
    assert dup.json()["updated"] is False

    with Session(engine) as session:
        refreshed = session.get(User, user_id)
        fam_refreshed = session.get(Family, family_id)
        assert refreshed.family_cloud is True
        assert refreshed.stripe_customer_id == "cus_stripe_fam_1"
        assert fam_refreshed.plan == "family_cloud"
        assert fam_refreshed.storage_quota_bytes == FAMILY_CLOUD_STORAGE_QUOTA_BYTES
        assert fam_refreshed.max_members == FAMILY_CLOUD_MAX_MEMBERS
        assert fam_refreshed.stripe_customer_id == "cus_stripe_fam_1"

    # Billing Portal now succeeds and /api/extras/plan reports portal_available=True
    portal = client.post("/api/entitlements/portal-url", headers=headers)
    assert portal.status_code == 200
    assert portal.json() == {
        "configured": True,
        "provider": "stripe",
        "portal_url": "https://billing.stripe.com/p/session/bps_test_1",
    }
    plan_after = client.get("/api/extras/plan", headers=headers).json()
    assert plan_after["billing"]["portal_available"] is True

    # Valid customer.subscription.deleted downgrades family back to free without deleting user music
    del_payload = {
        "id": f"evt_{secrets.token_hex(8)}",
        "type": "customer.subscription.deleted",
        "data": {
            "object": {
                "id": "sub_test_123",
                "customer": "cus_stripe_fam_1",
                "status": "canceled",
                "items": {"data": [{"price": {"id": "price_family_cloud_yearly_test"}}]},
            }
        },
    }
    del_raw = json.dumps(del_payload).encode("utf-8")
    del_res = client.post(
        "/api/entitlements/webhooks/stripe",
        content=del_raw,
        headers={"Stripe-Signature": _sign_stripe(del_raw)},
    )
    assert del_res.status_code == 200
    assert del_res.json()["updated"] is True
    with Session(engine) as session:
        refreshed = session.get(User, user_id)
        fam_refreshed = session.get(Family, family_id)
        kept_track = session.get(Track, track_id)
        assert refreshed.family_cloud is False
        assert fam_refreshed.plan == "free"
        assert fam_refreshed.storage_quota_bytes == FREEMIUM_FREE_STORAGE_QUOTA_BYTES
        assert fam_refreshed.max_members == FREEMIUM_FREE_MAX_MEMBERS
        assert kept_track is not None  # User music is NEVER deleted on downgrade


def test_stripe_family_trial_once_per_family_and_configurable(client: TestClient, monkeypatch):
    monkeypatch.setenv("APP_RELEASE_MODE", "freemium")
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_dummy_trial")
    monkeypatch.setenv("STRIPE_PRICE_ID_FAMILY_CLOUD", "price_fam_monthly")
    monkeypatch.setenv("STRIPE_PRICE_ID_FAMILY_CLOUD_YEARLY", "price_fam_yearly")
    monkeypatch.setenv("STRIPE_PRICE_ID_PRO_STUDIO", "price_pro_once")
    monkeypatch.delenv("STRIPE_FAMILY_TRIAL_DAYS", raising=False)

    called = []

    class _FakeResp:
        status_code = 200

        def json(self):
            return {"id": "cs_trial_1", "url": "https://checkout.stripe.com/c/pay/cs_trial_1"}

    def _fake_post(url, data=None, auth=None, timeout=15):
        called.append({"url": url, "data": dict(data or {})})
        return _FakeResp()

    monkeypatch.setattr("app.routers.entitlements.requests.post", _fake_post)

    with Session(engine) as session:
        fam = Family(
            name="Trial Fam",
            slug=f"trial-fam-{secrets.token_hex(4)}",
            plan="free",
            storage_quota_bytes=FREEMIUM_FREE_STORAGE_QUOTA_BYTES,
            max_members=1,
        )
        session.add(fam)
        session.flush()
        user = User(
            family_id=fam.id,
            username=f"trial_u_{secrets.token_hex(4)}",
            hashed_password=get_password_hash("TrialPass-123!"),
            role="admin",
        )
        session.add(user)
        session.commit()
        session.refresh(user)
        fam_id = fam.id
        headers = _auth_header_for(user)

    # 0. Default (unset STRIPE_FAMILY_TRIAL_DAYS) disables conflicting Stripe trial (Option A: cardless Reverse Trial)
    res_default = client.post("/api/entitlements/checkout-url", json={"product": "family_cloud"}, headers=headers)
    assert res_default.status_code == 200
    assert res_default.json()["trial_days"] == 0
    assert "subscription_data[trial_period_days]" not in called[-1]["data"]
    assert called[-1]["data"]["billing_address_collection"] == "required"
    assert called[-1]["data"]["shipping_address_collection[allowed_countries][0]"] == "CH"
    assert called[-1]["data"]["shipping_address_collection[allowed_countries][1]"] == "LI"

    # 1. Explicit STRIPE_FAMILY_TRIAL_DAYS=30 grants 30-day trial + upfront credit card collection
    monkeypatch.setenv("STRIPE_FAMILY_TRIAL_DAYS", "30")
    res = client.post("/api/entitlements/checkout-url", json={"product": "family_cloud"}, headers=headers)
    assert res.status_code == 200
    assert res.json()["trial_days"] == 30
    assert called[-1]["data"]["subscription_data[trial_period_days]"] == "30"
    assert called[-1]["data"]["payment_method_collection"] == "always"

    # 2. One-time Pro Studio product never gets a trial
    res_pro = client.post("/api/entitlements/checkout-url", json={"product": "pro_studio"}, headers=headers)
    assert res_pro.status_code == 200
    assert res_pro.json()["trial_days"] == 0
    assert "subscription_data[trial_period_days]" not in called[-1]["data"]

    # 3. STRIPE_FAMILY_TRIAL_DAYS=0 disables the trial
    monkeypatch.setenv("STRIPE_FAMILY_TRIAL_DAYS", "0")
    res_disabled = client.post("/api/entitlements/checkout-url", json={"product": "family_cloud"}, headers=headers)
    assert res_disabled.status_code == 200
    assert res_disabled.json()["trial_days"] == 0
    assert "subscription_data[trial_period_days]" not in called[-1]["data"]

    # 4. Returning family (family.stripe_customer_id already set) does NOT get a second free trial
    monkeypatch.setenv("STRIPE_FAMILY_TRIAL_DAYS", "30")
    with Session(engine) as session:
        fam_db = session.get(Family, fam_id)
        fam_db.stripe_customer_id = "cus_existing_family_123"
        session.add(fam_db)
        session.commit()

    res_returning = client.post("/api/entitlements/checkout-url", json={"product": "family_cloud_yearly"}, headers=headers)
    assert res_returning.status_code == 200
    assert res_returning.json()["trial_days"] == 0
    assert "subscription_data[trial_period_days]" not in called[-1]["data"]


def test_stripe_checkout_locale_mapping():
    from app.routers.entitlements import _resolve_stripe_locale

    assert _resolve_stripe_locale("de") == "de"
    assert _resolve_stripe_locale("de-CH") == "de"
    assert _resolve_stripe_locale("fr") == "fr"
    assert _resolve_stripe_locale("fr-CH") == "fr"
    assert _resolve_stripe_locale("it") == "it"
    assert _resolve_stripe_locale("it-CH") == "it"
    assert _resolve_stripe_locale("rm") == "de"
    assert _resolve_stripe_locale("rm-CH") == "de"
    assert _resolve_stripe_locale(None) == "de"
