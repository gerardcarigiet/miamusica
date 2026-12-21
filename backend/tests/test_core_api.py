import os
import secrets
import sys
import tempfile
from pathlib import Path

# Isolate test database & storage BEFORE importing app modules
_TEST_STORAGE = tempfile.mkdtemp(prefix="miamusica_pytest_")
_TEST_ADMIN_PASS = f"Test-{secrets.token_hex(8)}-Aa1!"
_TEST_WRONG_PASS = f"Wrong-{secrets.token_hex(6)}"
os.environ["STORAGE_DIR"] = _TEST_STORAGE
os.environ["INITIAL_ADMIN_USER"] = "testadmin"
os.environ["INITIAL_ADMIN_PASS"] = _TEST_ADMIN_PASS

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.auth import get_password_hash
from app.database import engine, init_db
from app.main import app
from app.models import Track, User


@pytest.fixture(scope="module")
def client():
    init_db()
    with Session(engine) as session:
        existing = session.exec(select(User).where(User.username == "testadmin")).first()
        if existing is None:
            session.add(
                User(
                    family_id=1,
                    username="testadmin",
                    hashed_password=get_password_hash(_TEST_ADMIN_PASS),
                    role="admin",
                    early_adopter=True,
                )
            )
            session.commit()
    with TestClient(app) as c:
        yield c


def _login_admin(client: TestClient):
    res = client.post(
        "/api/auth/login",
        json={"username": "testadmin", "password": _TEST_ADMIN_PASS},
    )
    assert res.status_code == 200, res.text
    return res


def test_health_and_security_headers(client: TestClient):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"
    assert res.headers.get("x-content-type-options") == "nosniff"
    assert res.headers.get("x-frame-options") == "DENY"
    assert "microphone=(self)" in (res.headers.get("permissions-policy") or "")


def test_auth_protection_and_login(client: TestClient):
    # Unauthenticated requests must be rejected
    client.cookies.clear()
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/suggestions").status_code == 401
    assert client.get("/api/custom-radios").status_code == 401

    # Wrong password rejected
    bad = client.post(
        "/api/auth/login",
        json={"username": "testadmin", "password": _TEST_WRONG_PASS},
    )
    assert bad.status_code == 401

    # Valid admin login succeeds and sets cookie
    _login_admin(client)
    me = client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["username"] == "testadmin"
    assert me.json()["role"] == "admin"


def test_feature_suggestions_voice_voting_and_admin_update(client: TestClient):
    _login_admin(client)

    # Create suggestion with text + voice note
    create_res = client.post(
        "/api/suggestions",
        data={"category": "feature", "text": "Bitte Dark-Mode Timer", "audio_duration_sec": "4"},
        files={"audio": ("voice.webm", b"OggS-fake-voice-payload-12345", "audio/webm")},
    )
    assert create_res.status_code == 200, create_res.text
    created = create_res.json()
    sid = created["id"]
    assert created["has_audio"] is True
    assert created["votes_count"] == 1
    assert created["voted_by_me"] is True

    # Stream uploaded voice note
    audio_res = client.get(f"/api/suggestions/{sid}/audio")
    assert audio_res.status_code == 200
    assert b"OggS-fake-voice-payload-12345" in audio_res.content

    # Toggle vote off and back on
    v1 = client.post(f"/api/suggestions/{sid}/vote")
    assert v1.status_code == 200
    assert v1.json() == {"voted": False, "votes_count": 0}

    v2 = client.post(f"/api/suggestions/{sid}/vote")
    assert v2.status_code == 200
    assert v2.json() == {"voted": True, "votes_count": 1}

    # Admin status & reply update
    patch_res = client.patch(
        f"/api/suggestions/{sid}",
        json={"status": "planned", "admin_reply": "Kommt nächste Woche!"},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["status"] == "planned"
    assert patch_res.json()["admin_reply"] == "Kommt nächste Woche!"

    # Delete suggestion
    del_res = client.delete(f"/api/suggestions/{sid}")
    assert del_res.status_code == 200
    assert client.get(f"/api/suggestions/{sid}/audio").status_code == 404


def test_custom_live_radio_lifecycle_and_token_auth(client: TestClient):
    _login_admin(client)

    # Seed one dummy track in test storage
    dummy_audio = Path(_TEST_STORAGE) / "audio" / "dummy_seed.mp3"
    dummy_audio.parent.mkdir(parents=True, exist_ok=True)
    dummy_audio.write_bytes(b"ID3" + b"\x00" * 128)

    with Session(engine) as session:
        tr = Track(
            title="Test Chill Song",
            artist="Test Artist",
            album="Test Album",
            duration=180.0,
            file_path=str(dummy_audio),
            file_format="mp3",
            genre="Pop",
            bpm=105.0,
        )
        session.add(tr)
        session.commit()
        session.refresh(tr)
        track_id = tr.id

    # Create 24/7 station
    create_res = client.post(
        "/api/custom-radios",
        json={"name": "Test 24/7 Chill", "seed_track_ids": [track_id], "variety": 0.4},
    )
    assert create_res.status_code == 200, create_res.text
    st = create_res.json()
    station_id = st["id"]
    token = st["stream_token"]
    assert st["now_playing"]["title"] == "Test Chill Song"

    # Token-authenticated now-playing works without login cookie
    client.cookies.clear()
    np_ok = client.get(f"/api/custom-radios/{station_id}/now-playing?token={token}")
    assert np_ok.status_code == 200
    assert np_ok.json()["station_name"] == "Test 24/7 Chill"

    # Invalid token rejected without cookie
    np_bad = client.get(f"/api/custom-radios/{station_id}/now-playing?token=invalid_tok")
    assert np_bad.status_code == 401

    # Delete station as admin
    _login_admin(client)
    del_res = client.delete(f"/api/custom-radios/{station_id}")
    assert del_res.status_code == 200


def test_entitlements_skin_progression_and_instant_unlock(client):
    _login_admin(client)

    me_res = client.get("/api/entitlements/me")
    assert me_res.status_code == 200, me_res.text
    me = me_res.json()
    assert me["early_adopter"] is True
    assert me["billing_mode"] == "open_beta"
    assert isinstance(me["unlocked_skins"], list)
    assert set(me["catalog"].keys()) == {"family_cloud", "family_cloud_yearly", "pro_studio", "supporter_coin"}
    assert "single_skin" not in me["catalog"]
    assert "all_worlds_pass" not in me["catalog"]

    # Sync offline plays
    sync_res = client.post("/api/entitlements/sync-plays", json={"skin_plays": 12})
    assert sync_res.status_code == 200
    assert sync_res.json()["skin_plays"] >= 12

    # Instant-unlock a single skin in Open Beta
    unlock_res = client.post("/api/entitlements/unlock-skin", json={"skin_id": "iss"})
    assert unlock_res.status_code == 200, unlock_res.text
    assert "iss" in unlock_res.json()["entitlements"]["unlocked_skins"]

    # Invalid skin ID is rejected
    bad_res = client.post("/api/entitlements/unlock-skin", json={"skin_id": "does_not_exist"})
    assert bad_res.status_code == 400

    # Toggle All-Worlds Pass
    all_on = client.post("/api/entitlements/unlock-all-worlds", json={"enabled": True})
    assert all_on.status_code == 200
    assert all_on.json()["all_worlds_pass"] is True

    all_off = client.post("/api/entitlements/unlock-all-worlds", json={"enabled": False})
    assert all_off.status_code == 200
    assert all_off.json()["ok"] is True


def test_stripe_checkout_url_and_verified_webhook(client, monkeypatch):
    import hashlib
    import hmac
    import json
    import time

    _login_admin(client)
    me = client.get("/api/entitlements/me").json()
    user_id = me["user_id"]

    webhook_secret = "whsec_core_api_test_123"
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_core_api_123")
    monkeypatch.setenv("STRIPE_WEBHOOK_SECRET", webhook_secret)
    monkeypatch.setenv("STRIPE_PRICE_ID_FAMILY_CLOUD", "price_fc_core_123")
    monkeypatch.setenv("STRIPE_PRICE_ID_FAMILY_CLOUD_YEARLY", "price_fcy_core_123")
    monkeypatch.setenv("STRIPE_PRICE_ID_PRO_STUDIO", "price_pro_core_456")
    monkeypatch.setenv("STRIPE_PRICE_ID_SUPPORTER_COIN", "price_coin_core_789")

    # Legacy LemonSqueezy webhook route must be removed (404)
    legacy_wh = client.post(
        "/api/entitlements/webhooks/lemonsqueezy",
        content=b"{}",
        headers={"X-Signature": "deadbeef", "Content-Type": "application/json"},
    )
    assert legacy_wh.status_code == 404

    # Mock Stripe Checkout Sessions API
    captured = []

    class _FakeStripeResp:
        status_code = 200

        def json(self):
            return {"id": "cs_core_test_1", "url": "https://checkout.stripe.com/c/pay/cs_core_test_1"}

    def _fake_post(url, data=None, auth=None, timeout=15):
        captured.append({"url": url, "data": data})
        return _FakeStripeResp()

    monkeypatch.setattr("app.routers.entitlements.requests.post", _fake_post)

    # Checkout URL creates a Stripe Checkout Session for pro_studio
    co_res = client.post("/api/entitlements/checkout-url", json={"product": "pro_studio"})
    assert co_res.status_code == 200, co_res.text
    co_data = co_res.json()
    assert co_data["configured"] is True
    assert co_data["provider"] == "stripe"
    assert co_data["checkout_url"] == "https://checkout.stripe.com/c/pay/cs_core_test_1"
    assert captured[-1]["data"]["line_items[0][price]"] == "price_pro_core_456"
    assert captured[-1]["data"]["metadata[user_id]"] == str(user_id)

    # Invalid Stripe webhook signature is rejected
    bad_wh = client.post(
        "/api/entitlements/webhooks/stripe",
        content=b"{}",
        headers={"Stripe-Signature": "t=12345,v1=deadbeef", "Content-Type": "application/json"},
    )
    assert bad_wh.status_code == 401

    def _send_stripe_event(event_obj: dict):
        raw = json.dumps(event_obj).encode("utf-8")
        ts = str(int(time.time()))
        sig = hmac.new(webhook_secret.encode("utf-8"), f"{ts}.".encode("utf-8") + raw, hashlib.sha256).hexdigest()
        return client.post(
            "/api/entitlements/webhooks/stripe",
            content=raw,
            headers={"Stripe-Signature": f"t={ts},v1={sig}", "Content-Type": "application/json"},
        )

    wh_pro = _send_stripe_event({
        "id": f"evt_core_pro_{secrets.token_hex(6)}",
        "type": "checkout.session.completed",
        "data": {
            "object": {
                "id": "cs_core_pro",
                "customer": "cus_core_test_1",
                "mode": "payment",
                "status": "complete",
                "payment_status": "paid",
                "client_reference_id": str(user_id),
                "metadata": {"user_id": str(user_id), "product": "pro_studio"},
            }
        },
    })
    assert wh_pro.status_code == 200, wh_pro.text
    assert wh_pro.json()["updated"] is True

    wh_sub = _send_stripe_event({
        "id": f"evt_core_fc_{secrets.token_hex(6)}",
        "type": "checkout.session.completed",
        "data": {
            "object": {
                "id": "cs_core_fc",
                "customer": "cus_core_test_1",
                "mode": "subscription",
                "status": "complete",
                "payment_status": "paid",
                "client_reference_id": str(user_id),
                "metadata": {"user_id": str(user_id), "product": "family_cloud"},
            }
        },
    })
    assert wh_sub.status_code == 200, wh_sub.text
    assert wh_sub.json()["updated"] is True

    updated_me = client.get("/api/entitlements/me").json()
    assert updated_me["pro_studio"] is True
    assert updated_me["all_worlds_pass"] is True
    assert updated_me["family_cloud"] is True


def test_user_scoped_likes_favorites_and_playback_events(client: TestClient):
    _login_admin(client)

    with Session(engine) as s:
        t_fav = Track(title="Fav Song", artist="Artist X", album="Alb", genre="Rock", duration=180.0, file_path="/tmp/fav.mp3")
        t_skip = Track(title="Skip Song", artist="Artist Y", album="Alb", genre="Jazz", duration=180.0, file_path="/tmp/skip.mp3")
        s.add(t_fav)
        s.add(t_skip)
        s.commit()
        s.refresh(t_fav)
        s.refresh(t_skip)
        fav_id, skip_id = t_fav.id, t_skip.id

    # Favoriting must automatically set liked=True in the background
    res_fav = client.post(f"/api/favorites/{fav_id}")
    assert res_fav.status_code == 200
    assert res_fav.json()["is_favorite"] is True
    assert res_fav.json()["is_liked"] is True

    likes = client.get("/api/extras/likes").json()["liked_ids"]
    assert fav_id in likes

    # Unfavoriting keeps background like intact
    res_unfav = client.post(f"/api/favorites/{fav_id}")
    assert res_unfav.status_code == 200
    assert res_unfav.json()["is_favorite"] is False
    assert res_unfav.json()["is_liked"] is True

    # < 15s playback on unliked/unfavorited track counts as skip and does NOT increment play_count
    res_skip = client.post(
        f"/api/tracks/{skip_id}/playback-event",
        json={"played_seconds": 7.5, "track_duration": 180.0, "completed": False, "source": "manual"},
    )
    assert res_skip.status_code == 200
    assert res_skip.json()["skipped"] is True
    assert res_skip.json()["play_count"] == 0

    # Personalized ranking puts liked track ahead of skipped track, and skipped track has negative score
    ranking = client.get("/api/tracks/user-ranking").json()
    assert ranking["scores"][str(fav_id)] > 0
    assert ranking["scores"][str(skip_id)] < 0
    assert ranking["ordered_ids"].index(fav_id) < ranking["ordered_ids"].index(skip_id)


def test_per_user_audio_prefs_isolation(client: TestClient):
    from app.auth import get_password_hash
    from app.models import User

    _login_admin(client)

    # Admin saves Bass Boost + ReplayGain ON
    put_res = client.put(
        "/api/extras/audio-prefs",
        json={
            "eq_enabled": True,
            "eq_preset": "bass",
            "eq_bands": [7, 4, 0, 1, 2],
            "normalize_volume": True,
        },
    )
    assert put_res.status_code == 200
    assert put_res.json()["eq_preset"] == "bass"
    assert put_res.json()["normalize_volume"] is True

    # Create a second family member and log in as them
    with Session(engine) as s:
        fam = User(username="fam_eq_test", hashed_password=get_password_hash("secret12345"), role="family")
        s.add(fam)
        s.commit()

    login_fam = client.post("/api/auth/login", json={"username": "fam_eq_test", "password": "secret12345"})
    assert login_fam.status_code == 200

    # Family member must still get clean defaults (zero bleed from admin!)
    fam_prefs = client.get("/api/extras/audio-prefs").json()
    assert fam_prefs["eq_enabled"] is False
    assert fam_prefs["eq_preset"] == "flat"
    assert fam_prefs["eq_bands"] == [0.0, 0.0, 0.0, 0.0, 0.0]
    assert fam_prefs["normalize_volume"] is False

    # Re-login as admin: admin's prefs remain intact
    _login_admin(client)
    admin_prefs = client.get("/api/extras/audio-prefs").json()
    assert admin_prefs["eq_enabled"] is True
    assert admin_prefs["eq_preset"] == "bass"
    assert admin_prefs["eq_bands"] == [7.0, 4.0, 0.0, 1.0, 2.0]
    assert admin_prefs["normalize_volume"] is True


def test_suggestions_rejects_spoofed_audio_and_enforces_rate_limit(client: TestClient):
    from app.routers import suggestions as sug_mod

    _login_admin(client)
    sug_mod._SUGGESTION_TIMESTAMPS.clear()

    # 1. Disguised HTML/JS payload uploaded as voice.webm must be rejected (400)
    bad_res = client.post(
        "/api/suggestions",
        data={"category": "bug", "text": "Spoofed file"},
        files={"audio": ("voice.webm", b"<html><script>alert(1)</script></html>", "audio/webm")},
    )
    assert bad_res.status_code == 400

    # 2. Rate limit: allow up to SUGGESTION_RATE_MAX_PER_WINDOW, then reject with 429
    sug_mod._SUGGESTION_TIMESTAMPS.clear()
    for i in range(sug_mod.SUGGESTION_RATE_MAX_PER_WINDOW):
        ok = client.post("/api/suggestions", data={"category": "feature", "text": f"Idea {i}"})
        assert ok.status_code == 200
    blocked = client.post("/api/suggestions", data={"category": "feature", "text": "Spam burst"})
    assert blocked.status_code == 429
    sug_mod._SUGGESTION_TIMESTAMPS.clear()
