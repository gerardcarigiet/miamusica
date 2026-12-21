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

_TEST_STORAGE = tempfile.mkdtemp(prefix="miamusica_freemium_lifecycle_pytest_")
os.environ.setdefault("STORAGE_DIR", _TEST_STORAGE)

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session

from app.auth import create_access_token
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


@pytest.fixture(scope="module")
def client():
    init_db()
    with TestClient(app) as c:
        yield c


def _register_family(client: TestClient, label: str):
    suffix = secrets.token_hex(4)
    username = f"lc_{label}_{suffix}"
    password = f"LifePass-{secrets.token_hex(4)}-Aa1!"
    res = client.post(
        "/api/auth/register-family",
        json={
            "family_name": f"Lifecycle {label} {suffix}",
            "username": username,
            "password": password,
            "email": f"{username}@example.ch",
        },
    )
    assert res.status_code == 200, res.text
    client.cookies.clear()
    data = res.json()
    headers = {"Authorization": f"Bearer {data['token']}"}
    return data, password, headers


def _seed_track(family_id: int, uploader_id: int, title: str = "Lifecycle Track") -> int:
    with Session(engine) as session:
        track = Track(
            family_id=family_id,
            title=title,
            artist="Lifecycle Artist",
            album="Lifecycle Album",
            genre="Pop",
            duration=210.0,
            file_path=f"/tmp/lc_{secrets.token_hex(4)}.mp3",
            file_size_bytes=2048,
            uploader_id=uploader_id,
        )
        session.add(track)
        session.commit()
        session.refresh(track)
        return track.id


def _sign_stripe_payload(raw_bytes: bytes, webhook_secret: str) -> str:
    ts = str(int(time.time()))
    sig = hmac.new(
        webhook_secret.encode("utf-8"),
        f"{ts}.".encode("utf-8") + raw_bytes,
        hashlib.sha256,
    ).hexdigest()
    return f"t={ts},v1={sig}"


def _send_stripe_webhook(client: TestClient, webhook_secret: str, payload: dict):
    raw = json.dumps(payload).encode("utf-8")
    return client.post(
        "/api/entitlements/webhooks/stripe",
        content=raw,
        headers={
            "Stripe-Signature": _sign_stripe_payload(raw, webhook_secret),
            "Content-Type": "application/json",
        },
    )


def test_open_beta_mode_unlocks_all_features(client: TestClient, monkeypatch):
    monkeypatch.setenv("APP_RELEASE_MODE", "open_beta")
    fam, pwd, headers = _register_family(client, "beta")
    track_id = _seed_track(fam["family_id"], fam["id"], "Beta Song")

    # Even if user is 60 days old, open_beta keeps all_features_unlocked=True
    with Session(engine) as session:
        user = session.get(User, fam["id"])
        user.created_at = datetime.now(timezone.utc) - timedelta(days=60)
        session.add(user)
        session.commit()

    plan_res = client.get("/api/extras/plan", headers=headers)
    assert plan_res.status_code == 200, plan_res.text
    plan = plan_res.json()
    assert plan["mode"] == "open_beta"
    assert plan["all_features_unlocked"] is True

    # All Pro endpoints are allowed in open_beta
    assert client.get("/api/extras/mood-radar", headers=headers).status_code == 200
    assert client.get("/api/extras/sync-manifest", headers=headers).status_code == 200
    assert client.post("/api/together/sessions", json={"name": "Beta Room"}, headers=headers).status_code == 200
    assert client.post(
        "/api/extras/family-tips",
        json={"track_id": track_id, "to_username": "all", "message": "Great track!"},
        headers=headers,
    ).status_code == 200
    assert client.get(f"/rest/ping?u={fam['username']}&p={pwd}&f=json").status_code == 200


def test_freemium_full_lifecycle_day1_day31_upgrade_idempotency_portal_downgrade(
    client: TestClient, monkeypatch
):
    webhook_secret = f"whsec_lc_{secrets.token_hex(8)}"
    monkeypatch.setenv("APP_RELEASE_MODE", "freemium")
    monkeypatch.setenv("STRIPE_WEBHOOK_SECRET", webhook_secret)
    monkeypatch.setenv("STRIPE_PRICE_ID_FAMILY_CLOUD", "price_lc_fc_monthly")
    monkeypatch.setenv("STRIPE_PRICE_ID_FAMILY_CLOUD_YEARLY", "price_lc_fc_yearly")
    monkeypatch.setenv("STRIPE_PRICE_ID_PRO_STUDIO", "price_lc_pro_studio")
    monkeypatch.delenv("STRIPE_SECRET_KEY", raising=False)
    monkeypatch.delenv("STRIPE_CUSTOMER_PORTAL_URL", raising=False)

    # ── DAY 1: Reverse Trial ─────────────────────────────────────────────────
    fam, pwd, headers = _register_family(client, "day1")
    user_id = fam["id"]
    family_id = fam["family_id"]
    track_id = _seed_track(family_id, user_id, "Day 1 Anthem")

    plan_day1 = client.get("/api/extras/plan", headers=headers)
    assert plan_day1.status_code == 200, plan_day1.text
    p1 = plan_day1.json()
    assert p1["mode"] == "freemium"
    assert p1["plan"] == "reverse_trial"
    assert p1["trial_days_remaining"] > 0
    assert p1["all_features_unlocked"] is True
    assert p1["family"]["storage_quota_bytes"] == 3 * 1024**3
    assert p1["family"]["max_members"] == 1
    assert p1["billing"]["provider"] == "stripe"
    assert set(p1["billing"]["products"].keys()) == {
        "family_cloud",
        "family_cloud_yearly",
        "pro_studio",
    }

    # Pro features succeed during Reverse Trial
    assert client.get("/api/extras/mood-radar", headers=headers).status_code == 200
    assert client.get("/api/extras/sync-manifest", headers=headers).status_code == 200
    assert client.post("/api/together/sessions", json={"name": "Trial Room"}, headers=headers).status_code == 200
    assert client.get(f"/rest/ping?u={fam['username']}&p={pwd}&f=json").status_code == 200

    # Even during Reverse Trial, max_members=1 enforces MEMBER_LIMIT_REACHED
    inv_trial = client.post("/api/auth/invites", json={"label": "Partner", "role": "family"}, headers=headers)
    assert inv_trial.status_code == 402, inv_trial.text
    assert inv_trial.json()["detail"]["code"] == "MEMBER_LIMIT_REACHED"

    # Billing Portal returns {configured: False} when STRIPE_SECRET_KEY is not set
    portal_unconf = client.post("/api/entitlements/portal-url", headers=headers)
    assert portal_unconf.status_code == 200
    assert portal_unconf.json()["configured"] is False
    assert portal_unconf.json()["portal_url"] is None

    # ── DAY 31: Free Fallback (shift created_at to 35 days ago) ─────────────
    with Session(engine) as session:
        user = session.get(User, user_id)
        user.created_at = datetime.now(timezone.utc) - timedelta(days=35)
        session.add(user)
        session.commit()

    plan_day31 = client.get("/api/extras/plan", headers=headers)
    assert plan_day31.status_code == 200
    p31 = plan_day31.json()
    assert p31["plan"] == "free"
    assert p31["all_features_unlocked"] is False
    assert p31["family"]["storage_quota_bytes"] == 3 * 1024**3
    assert p31["family"]["max_members"] == 1

    # Core playback / track listing / playlists / favorites still work (200 OK)
    tracks_res = client.get("/api/tracks", headers=headers)
    assert tracks_res.status_code == 200
    assert any(t["id"] == track_id for t in tracks_res.json())
    assert client.get("/api/playlists", headers=headers).status_code == 200
    fav_res = client.post(f"/api/favorites/{track_id}", headers=headers)
    assert fav_res.status_code == 200
    assert fav_res.json()["is_favorite"] is True

    # Pro features return HTTP 402 with detail.code == "FEATURE_UPGRADE_REQUIRED"
    pro_checks = [
        ("listen_together", client.post("/api/together/sessions", json={"name": "Blocked"}, headers=headers)),
        ("audio_analysis_mood_radar", client.get("/api/extras/mood-radar", headers=headers)),
        ("album_bulk_edit", client.patch("/api/tracks/album-bulk", json={"album": "Lifecycle Album", "new_album": "Renamed"}, headers=headers)),
        ("family_tips_memories", client.post("/api/extras/family-tips", json={"track_id": track_id, "to_username": "all", "message": "Hi"}, headers=headers)),
        ("family_multi_user", client.post("/api/auth/invites", json={"label": "Kid", "role": "family"}, headers=headers)),
        ("carplay_subsonic", client.get(f"/rest/ping?u={fam['username']}&p={pwd}&f=json")),
        ("offline_batch", client.get("/api/extras/sync-manifest", headers=headers)),
    ]
    for expected_feature, resp in pro_checks:
        assert resp.status_code == 402, f"{expected_feature} returned {resp.status_code}: {resp.text}"
        detail = resp.json()["detail"]
        assert detail["code"] == "FEATURE_UPGRADE_REQUIRED"
        assert detail["feature"] == expected_feature

    # Adding a user directly also returns 402 (FEATURE_UPGRADE_REQUIRED or MEMBER_LIMIT_REACHED)
    add_member_res = client.post(
        "/api/auth/users",
        json={"username": f"kid_{secrets.token_hex(3)}", "password": f"KidPass-{secrets.token_hex(4)}!", "role": "family"},
        headers=headers,
    )
    assert add_member_res.status_code == 402
    assert add_member_res.json()["detail"]["code"] in ("MEMBER_LIMIT_REACHED", "FEATURE_UPGRADE_REQUIRED")

    # ── STRIPE UPGRADE (family_cloud) ────────────────────────────────────────
    upgrade_event_id = f"evt_lc_fc_{secrets.token_hex(8)}"
    upgrade_payload = {
        "id": upgrade_event_id,
        "type": "checkout.session.completed",
        "data": {
            "object": {
                "id": "cs_lc_fc_1",
                "customer": "cus_lc_family_1",
                "mode": "subscription",
                "status": "complete",
                "payment_status": "paid",
                "client_reference_id": str(user_id),
                "metadata": {"user_id": str(user_id), "product": "family_cloud"},
            }
        },
    }
    wh_up = _send_stripe_webhook(client, webhook_secret, upgrade_payload)
    assert wh_up.status_code == 200, wh_up.text
    assert wh_up.json()["updated"] is True

    # Verify upgraded plan, entitlements, quota & member limit
    plan_up = client.get("/api/extras/plan", headers=headers).json()
    assert plan_up["plan"] == "family_cloud"
    assert plan_up["all_features_unlocked"] is True
    assert plan_up["family"]["max_members"] == FAMILY_CLOUD_MAX_MEMBERS == 6
    assert plan_up["family"]["storage_quota_bytes"] == FAMILY_CLOUD_STORAGE_QUOTA_BYTES == 100 * 1024**3

    ent_up = client.get("/api/entitlements/me", headers=headers).json()
    assert ent_up["family_cloud"] is True
    assert ent_up["all_worlds_pass"] is True

    # Pro features immediately return 200 OK
    assert client.get("/api/extras/mood-radar", headers=headers).status_code == 200
    assert client.get("/api/extras/sync-manifest", headers=headers).status_code == 200
    assert client.post("/api/together/sessions", json={"name": "Family Room"}, headers=headers).status_code == 200
    assert client.post("/api/auth/invites", json={"label": "Partner", "role": "family"}, headers=headers).status_code == 200
    assert client.get(f"/rest/ping?u={fam['username']}&p={pwd}&f=json").status_code == 200

    # ── WEBHOOK IDEMPOTENCY ──────────────────────────────────────────────────
    wh_dup = _send_stripe_webhook(client, webhook_secret, upgrade_payload)
    assert wh_dup.status_code == 200, wh_dup.text
    assert wh_dup.json()["duplicate"] is True
    assert wh_dup.json()["updated"] is False

    # ── STRIPE BILLING PORTAL (mocked) ───────────────────────────────────────
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_lc_portal_123")

    class _FakePortalResp:
        status_code = 200

        def json(self):
            return {"id": "bps_lc_1", "url": "https://billing.stripe.com/p/session/bps_lc_1"}

    monkeypatch.setattr(
        "app.routers.entitlements.requests.post",
        lambda url, data=None, auth=None, timeout=15: _FakePortalResp(),
    )
    portal_ok = client.post("/api/entitlements/portal-url", headers=headers)
    assert portal_ok.status_code == 200, portal_ok.text
    assert portal_ok.json() == {
        "configured": True,
        "provider": "stripe",
        "portal_url": "https://billing.stripe.com/p/session/bps_lc_1",
    }

    # ── GRACEFUL DOWNGRADE (customer.subscription.deleted) ──────────────────
    downgrade_payload = {
        "id": f"evt_lc_del_{secrets.token_hex(8)}",
        "type": "customer.subscription.deleted",
        "data": {
            "object": {
                "id": "sub_lc_1",
                "customer": "cus_lc_family_1",
                "status": "canceled",
                "items": {"data": [{"price": {"id": "price_lc_fc_monthly"}}]},
            }
        },
    }
    wh_down = _send_stripe_webhook(client, webhook_secret, downgrade_payload)
    assert wh_down.status_code == 200, wh_down.text
    assert wh_down.json()["updated"] is True

    # Family is back to free, user tracks are NEVER deleted
    plan_down = client.get("/api/extras/plan", headers=headers).json()
    assert plan_down["plan"] == "free"
    assert plan_down["all_features_unlocked"] is False
    assert plan_down["family"]["storage_quota_bytes"] == FREEMIUM_FREE_STORAGE_QUOTA_BYTES == 3 * 1024**3
    assert plan_down["family"]["max_members"] == FREEMIUM_FREE_MAX_MEMBERS == 1

    # Core track listing still returns 200 OK with the track intact
    tracks_after = client.get("/api/tracks", headers=headers)
    assert tracks_after.status_code == 200
    assert any(t["id"] == track_id for t in tracks_after.json())

    # Pro features return 402 again
    assert client.get("/api/extras/mood-radar", headers=headers).status_code == 402
    assert client.post("/api/together/sessions", json={"name": "After Cancel"}, headers=headers).status_code == 402
    assert client.get("/api/extras/sync-manifest", headers=headers).status_code == 402
    assert client.get(f"/rest/ping?u={fam['username']}&p={pwd}&f=json").status_code == 402


def test_stripe_upgrades_for_family_cloud_yearly_and_pro_studio(client: TestClient, monkeypatch):
    webhook_secret = f"whsec_tiers_{secrets.token_hex(8)}"
    monkeypatch.setenv("APP_RELEASE_MODE", "freemium")
    monkeypatch.setenv("STRIPE_WEBHOOK_SECRET", webhook_secret)
    monkeypatch.setenv("STRIPE_PRICE_ID_FAMILY_CLOUD_YEARLY", "price_tiers_fcy")
    monkeypatch.setenv("STRIPE_PRICE_ID_PRO_STUDIO", "price_tiers_pro")

    # 1. family_cloud_yearly activates 100 GB, 6 members, all_worlds_pass, all_features_unlocked
    fam_y, _, headers_y = _register_family(client, "yearly")
    with Session(engine) as session:
        uy = session.get(User, fam_y["id"])
        uy.created_at = datetime.now(timezone.utc) - timedelta(days=40)
        session.add(uy)
        session.commit()

    assert client.get("/api/extras/mood-radar", headers=headers_y).status_code == 402
    wh_y = _send_stripe_webhook(
        client,
        webhook_secret,
        {
            "id": f"evt_fcy_{secrets.token_hex(8)}",
            "type": "checkout.session.completed",
            "data": {
                "object": {
                    "id": "cs_fcy_1",
                    "customer": "cus_fcy_1",
                    "mode": "subscription",
                    "status": "complete",
                    "payment_status": "paid",
                    "client_reference_id": str(fam_y["id"]),
                    "metadata": {"user_id": str(fam_y["id"]), "product": "family_cloud_yearly"},
                }
            },
        },
    )
    assert wh_y.status_code == 200 and wh_y.json()["updated"] is True
    py = client.get("/api/extras/plan", headers=headers_y).json()
    assert py["plan"] == "family_cloud"
    assert py["all_features_unlocked"] is True
    assert py["family"]["max_members"] == 6
    assert py["family"]["storage_quota_bytes"] == 100 * 1024**3
    assert client.get("/api/entitlements/me", headers=headers_y).json()["all_worlds_pass"] is True
    assert client.get("/api/extras/mood-radar", headers=headers_y).status_code == 200

    # 2. pro_studio one-time purchase unlocks all Pro features & all_worlds_pass (keeps free cloud quota)
    fam_p, _, headers_p = _register_family(client, "pro")
    with Session(engine) as session:
        up = session.get(User, fam_p["id"])
        up.created_at = datetime.now(timezone.utc) - timedelta(days=40)
        session.add(up)
        session.commit()

    assert client.get("/api/extras/mood-radar", headers=headers_p).status_code == 402
    wh_p = _send_stripe_webhook(
        client,
        webhook_secret,
        {
            "id": f"evt_pro_{secrets.token_hex(8)}",
            "type": "checkout.session.completed",
            "data": {
                "object": {
                    "id": "cs_pro_1",
                    "customer": "cus_pro_1",
                    "mode": "payment",
                    "status": "complete",
                    "payment_status": "paid",
                    "client_reference_id": str(fam_p["id"]),
                    "metadata": {"user_id": str(fam_p["id"]), "product": "pro_studio"},
                }
            },
        },
    )
    assert wh_p.status_code == 200 and wh_p.json()["updated"] is True
    pp = client.get("/api/extras/plan", headers=headers_p).json()
    assert pp["plan"] == "pro"
    assert pp["all_features_unlocked"] is True
    assert pp["family"]["storage_quota_bytes"] == 3 * 1024**3
    ent_p = client.get("/api/entitlements/me", headers=headers_p).json()
    assert ent_p["pro_studio"] is True
    assert ent_p["all_worlds_pass"] is True
    assert client.get("/api/extras/mood-radar", headers=headers_p).status_code == 200
