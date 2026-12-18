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
from sqlmodel import Session

from app.database import engine, init_db
from app.main import app
from app.models import Track


@pytest.fixture(scope="module")
def client():
    init_db()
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
    assert "single_skin" in me["catalog"]
    assert "all_worlds_pass" in me["catalog"]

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
    assert all_off.json()["all_worlds_pass"] is False


def test_lemonsqueezy_checkout_url_and_verified_webhook(client, monkeypatch):
    import hashlib
    import hmac
    import json

    _login_admin(client)
    me = client.get("/api/entitlements/me").json()
    user_id = me["user_id"]

    monkeypatch.setenv("LEMONSQUEEZY_WEBHOOK_SECRET", "test-ls-secret-123")
    monkeypatch.setenv("LEMONSQUEEZY_CHECKOUT_SINGLE_SKIN", "https://miamusica.lemonsqueezy.com/buy/skin123")
    monkeypatch.setenv("LEMONSQUEEZY_CHECKOUT_ALL_WORLDS", "https://miamusica.lemonsqueezy.com/buy/all456")
    monkeypatch.setenv("LEMONSQUEEZY_PRODUCT_ID_SINGLE_SKIN", "prod_skin_123")
    monkeypatch.setenv("LEMONSQUEEZY_PRODUCT_ID_ALL_WORLDS", "prod_all_456")
    monkeypatch.setenv("LEMONSQUEEZY_PRODUCT_ID_FAMILY_CLOUD", "prod_fc_789")

    # Checkout URL appends custom user_id, product & skin_id
    co_res = client.post("/api/entitlements/checkout-url", json={"product": "single_skin", "skin_id": "kpop"})
    assert co_res.status_code == 200
    co_data = co_res.json()
    assert co_data["configured"] is True
    assert "checkout%5Bcustom%5D%5Bskin_id%5D=kpop" in co_data["checkout_url"]
    assert f"checkout%5Bcustom%5D%5Buser_id%5D={user_id}" in co_data["checkout_url"]

    # Invalid webhook signature is rejected
    bad_wh = client.post(
        "/api/entitlements/webhooks/lemonsqueezy",
        content=b"{}",
        headers={"X-Signature": "deadbeef", "Content-Type": "application/json"},
    )
    assert bad_wh.status_code == 401

    # Valid signed order_created webhook unlocks single skin + all_worlds_pass
    def _send_ls_event(event_obj: dict):
        raw = json.dumps(event_obj).encode("utf-8")
        sig = hmac.new(b"test-ls-secret-123", raw, hashlib.sha256).hexdigest()
        return client.post(
            "/api/entitlements/webhooks/lemonsqueezy",
            content=raw,
            headers={"X-Signature": sig, "Content-Type": "application/json"},
        )

    wh_skin = _send_ls_event({
        "meta": {
            "event_name": "order_created",
            "custom_data": {"user_id": str(user_id), "product": "single_skin", "skin_id": "kpop"},
        },
        "data": {"attributes": {"status": "paid", "first_order_item": {"product_id": "prod_skin_123"}}},
    })
    assert wh_skin.status_code == 200, wh_skin.text
    assert wh_skin.json()["updated"] is True

    wh_all = _send_ls_event({
        "meta": {
            "event_name": "order_created",
            "custom_data": {"user_id": str(user_id), "product": "all_worlds_pass"},
        },
        "data": {"attributes": {"status": "paid", "first_order_item": {"product_id": "prod_all_456"}}},
    })
    assert wh_all.status_code == 200

    wh_sub = _send_ls_event({
        "meta": {
            "event_name": "subscription_created",
            "custom_data": {"user_id": str(user_id), "product": "family_cloud"},
        },
        "data": {"attributes": {"status": "active", "product_id": "prod_fc_789"}},
    })
    assert wh_sub.status_code == 200

    updated_me = client.get("/api/entitlements/me").json()
    assert "kpop" in updated_me["unlocked_skins"]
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
