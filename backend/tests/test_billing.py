import hashlib
import hmac
import json
import os
import secrets
import sys
import tempfile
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

from app.auth import get_password_hash
from app.database import engine, init_db
from app.main import app
from app.models import User
from app.services.plan_service import CORE_FREE_FEATURES, ALL_FEATURES, get_user_plan_status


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


def test_lemonsqueezy_webhook_and_paid_gate(client: TestClient, monkeypatch):
    webhook_secret = f"whsec_{secrets.token_hex(12)}"
    monkeypatch.setenv("LEMONSQUEEZY_WEBHOOK_SECRET", webhook_secret)
    monkeypatch.setenv("LEMONSQUEEZY_PRODUCT_ID_FAMILY_CLOUD", "prod_family_cloud_test")
    monkeypatch.setenv("BILLING_MODE", "paid")
    monkeypatch.setenv("LEMONSQUEEZY_CHECKOUT_SINGLE_SKIN", "https://checkout.example.com/skin")

    pw = f"Family-{secrets.token_hex(6)}-Aa1!"
    uname = f"billing_user_{secrets.token_hex(4)}"
    with Session(engine) as session:
        user = User(
            username=uname,
            hashed_password=get_password_hash(pw),
            role="family",
        )
        session.add(user)
        session.commit()
        session.refresh(user)
        user_id = user.id

    # Login as family user -> unlocking skin in paid mode must return 402 with checkout URL
    login = client.post("/api/auth/login", json={"username": uname, "password": pw})
    assert login.status_code == 200
    res_402 = client.post("/api/entitlements/unlock-skin", json={"skin_id": "synthwave"})
    assert res_402.status_code == 402
    detail = res_402.json()["detail"]
    assert detail["code"] == "PAYMENT_REQUIRED"
    assert "checkout.example.com/skin" in detail["checkout_url"]

    # Invalid webhook signature -> 401
    payload = {
        "meta": {
            "event_name": "subscription_created",
            "custom_data": {"user_id": user_id, "product": "family_cloud"},
        },
        "data": {"attributes": {"status": "active", "product_id": "prod_family_cloud_test"}},
    }
    raw = json.dumps(payload).encode("utf-8")
    bad_sig = client.post(
        "/api/entitlements/webhooks/lemonsqueezy",
        content=raw,
        headers={"X-Signature": "deadbeef"},
    )
    assert bad_sig.status_code == 401

    # Valid webhook grants family_cloud
    sig = hmac.new(webhook_secret.encode("utf-8"), raw, hashlib.sha256).hexdigest()
    ok = client.post(
        "/api/entitlements/webhooks/lemonsqueezy",
        content=raw,
        headers={"X-Signature": sig},
    )
    assert ok.status_code == 200
    assert ok.json()["updated"] is True

    with Session(engine) as session:
        refreshed = session.exec(select(User).where(User.id == user_id)).first()
        assert refreshed is not None
        assert refreshed.family_cloud is True

    # Subscription expired revokes family_cloud
    exp_payload = {
        "meta": {
            "event_name": "subscription_expired",
            "custom_data": {"user_id": user_id, "product": "family_cloud"},
        },
        "data": {"attributes": {"status": "expired", "product_id": "prod_family_cloud_test"}},
    }
    exp_raw = json.dumps(exp_payload).encode("utf-8")
    exp_sig = hmac.new(webhook_secret.encode("utf-8"), exp_raw, hashlib.sha256).hexdigest()
    exp_res = client.post(
        "/api/entitlements/webhooks/lemonsqueezy",
        content=exp_raw,
        headers={"X-Signature": exp_sig},
    )
    assert exp_res.status_code == 200
    with Session(engine) as session:
        refreshed = session.exec(select(User).where(User.id == user_id)).first()
        assert refreshed is not None
        assert refreshed.family_cloud is False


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


def test_stripe_checkout_and_webhook_lifecycle(client: TestClient, monkeypatch):
    import time

    webhook_secret = f"whsec_{secrets.token_hex(12)}"
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_dummy_123")
    monkeypatch.setenv("STRIPE_WEBHOOK_SECRET", webhook_secret)
    monkeypatch.setenv("STRIPE_PRICE_ID_FAMILY_CLOUD", "price_family_cloud_test")
    monkeypatch.setenv("BILLING_MODE", "paid")

    pw = f"Stripe-{secrets.token_hex(6)}-Aa1!"
    uname = f"stripe_user_{secrets.token_hex(4)}"
    with Session(engine) as session:
        user = User(
            username=uname,
            hashed_password=get_password_hash(pw),
            role="family",
        )
        session.add(user)
        session.commit()
        session.refresh(user)
        user_id = user.id

    login = client.post("/api/auth/login", json={"username": uname, "password": pw})
    assert login.status_code == 200

    # Mock Stripe Checkout Session API call
    class _FakeResp:
        status_code = 200

        def json(self):
            return {"id": "cs_test_123", "url": "https://checkout.stripe.com/c/pay/cs_test_123"}

    called = {}

    def _fake_post(url, data=None, auth=None, timeout=15):
        called["url"] = url
        called["data"] = data
        return _FakeResp()

    monkeypatch.setattr("app.routers.entitlements.requests.post", _fake_post)
    checkout_res = client.post("/api/entitlements/checkout-url", json={"product": "family_cloud"})
    assert checkout_res.status_code == 200
    body = checkout_res.json()
    assert body["configured"] is True
    assert body["provider"] == "stripe"
    assert body["checkout_url"] == "https://checkout.stripe.com/c/pay/cs_test_123"
    assert called["data"]["line_items[0][price]"] == "price_family_cloud_test"
    assert called["data"]["mode"] == "subscription"

    def _sign_stripe(raw_bytes: bytes) -> str:
        ts = str(int(time.time()))
        sig = hmac.new(webhook_secret.encode("utf-8"), f"{ts}.".encode("utf-8") + raw_bytes, hashlib.sha256).hexdigest()
        return f"t={ts},v1={sig}"

    # Invalid signature -> 401
    sub_payload = {
        "type": "checkout.session.completed",
        "data": {
            "object": {
                "id": "cs_test_123",
                "mode": "subscription",
                "status": "complete",
                "payment_status": "paid",
                "client_reference_id": str(user_id),
                "metadata": {"user_id": str(user_id), "product": "family_cloud"},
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

    # Valid checkout.session.completed grants family_cloud
    ok = client.post(
        "/api/entitlements/webhooks/stripe",
        content=raw,
        headers={"Stripe-Signature": _sign_stripe(raw)},
    )
    assert ok.status_code == 200
    assert ok.json()["updated"] is True
    with Session(engine) as session:
        refreshed = session.exec(select(User).where(User.id == user_id)).first()
        assert refreshed is not None
        assert refreshed.family_cloud is True

    # Valid customer.subscription.deleted revokes family_cloud
    del_payload = {
        "type": "customer.subscription.deleted",
        "data": {
            "object": {
                "id": "sub_test_123",
                "status": "canceled",
                "metadata": {"user_id": str(user_id), "product": "family_cloud"},
                "items": {"data": [{"price": {"id": "price_family_cloud_test"}}]},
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
        refreshed = session.exec(select(User).where(User.id == user_id)).first()
        assert refreshed is not None
        assert refreshed.family_cloud is False


