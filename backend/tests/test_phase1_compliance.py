import asyncio
import os
import secrets
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

_TEST_STORAGE = tempfile.mkdtemp(prefix="miamusica_phase1_pytest_")
os.environ.setdefault("STORAGE_DIR", _TEST_STORAGE)

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.database import AUDIO_DIR, engine, init_db
from app.main import app
from app.models import Family, Track, User
from app.security import SETUP_RATE_LIMITER
from app.services.recognizer import recognize_with_shazam


@pytest.fixture(autouse=True)
def _reset_rate_limiter():
    with SETUP_RATE_LIMITER._lock:
        SETUP_RATE_LIMITER._hits.clear()


@pytest.fixture(scope="module")
def client():
    init_db()
    with TestClient(app) as c:
        yield c


def _signup(client: TestClient, **overrides):
    tag = secrets.token_hex(4)
    payload = {
        "family_name": f"Familie {tag}",
        "username": f"user_{tag}",
        "email": f"user_{tag}@example.ch",
        "password": f"StrongPass-{tag}!",
        "country_code": "CH",
        "accept_terms": True,
    }
    payload.update(overrides)
    res = client.post("/api/auth/register-family", json=payload)
    client.cookies.clear()
    return res, payload["password"]


def test_signup_ch_li_gate_and_legal_consent(client: TestClient, monkeypatch):
    monkeypatch.setenv("ALLOWED_SIGNUP_COUNTRIES", "CH,LI")
    monkeypatch.setenv("REQUIRE_SIGNUP_LEGAL_CONSENT", "true")

    # Blocked countries (US, DE, RU) must be rejected with 403
    for blocked in ("US", "DE", "GB", "RU"):
        res, _ = _signup(client, country_code=blocked)
        assert res.status_code == 403, f"Expected 403 for {blocked}, got {res.status_code}: {res.text}"

    # Missing or false terms consent must be rejected with 400
    res_no_terms, _ = _signup(client, accept_terms=False)
    assert res_no_terms.status_code == 400

    res_missing_country, _ = _signup(client, country_code="")
    assert res_missing_country.status_code == 400

    # CH and LI with consent succeed
    res_ch, _ = _signup(client, country_code="CH", accept_terms=True)
    assert res_ch.status_code == 200, res_ch.text

    res_li, _ = _signup(client, country_code="LI", accept_terms=True)
    assert res_li.status_code == 200, res_li.text


def test_share_link_max_7_days_list_and_revoke(client: TestClient, monkeypatch):
    monkeypatch.setenv("REQUIRE_SIGNUP_LEGAL_CONSENT", "false")
    res, _ = _signup(client)
    assert res.status_code == 200
    data = res.json()
    headers = {"Authorization": f"Bearer {data['token']}"}

    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    mp3_path = AUDIO_DIR / f"share_{secrets.token_hex(4)}.mp3"
    mp3_path.write_bytes(b"ID3" + b"\x00" * 256)

    with Session(engine) as s:
        tr = Track(
            family_id=data["family_id"],
            title="Share Song",
            artist="CH Artist",
            album="CH Album",
            duration=120.0,
            file_path=str(mp3_path),
            file_size_bytes=259,
            uploader_id=data["id"],
        )
        s.add(tr)
        s.commit()
        s.refresh(tr)
        track_id = tr.id

    # Requesting 30 days must be clamped to max 7 days
    create_res = client.post(
        "/api/extras/share-links",
        json={"kind": "track", "target_id": track_id, "days": 30},
        headers=headers,
    )
    assert create_res.status_code == 200, create_res.text
    link_data = create_res.json()
    exp = datetime.fromisoformat(link_data["expires_at"])
    assert exp <= datetime.now(timezone.utc) + timedelta(days=7, minutes=2)

    token = link_data["token"]
    assert client.get(f"/api/extras/share/{token}").status_code == 200

    # Appears in active list
    list_res = client.get("/api/extras/share-links", headers=headers)
    assert list_res.status_code == 200
    assert any(item["token"] == token for item in list_res.json())

    # Revoke immediately invalidates the public link
    del_res = client.delete(f"/api/extras/share-links/{token}", headers=headers)
    assert del_res.status_code == 200
    assert client.get(f"/api/extras/share/{token}").status_code == 404


def test_self_service_family_delete_removes_data_and_files(client: TestClient, monkeypatch):
    monkeypatch.setenv("REQUIRE_SIGNUP_LEGAL_CONSENT", "false")
    res, pwd = _signup(client)
    assert res.status_code == 200
    data = res.json()
    fid = data["family_id"]
    uid = data["id"]
    headers = {"Authorization": f"Bearer {data['token']}"}

    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    mp3_path = AUDIO_DIR / f"del_{secrets.token_hex(4)}.mp3"
    mp3_path.write_bytes(b"ID3" + b"\x00" * 128)

    with Session(engine) as s:
        tr = Track(
            family_id=fid,
            title="To Delete",
            artist="Artist",
            album="Album",
            duration=60.0,
            file_path=str(mp3_path),
            file_size_bytes=131,
            uploader_id=uid,
        )
        s.add(tr)
        s.commit()

    # Wrong password is rejected
    bad_res = client.request("DELETE", "/api/auth/family", json={"password": "WrongPassword!"}, headers=headers)
    assert bad_res.status_code == 403
    assert mp3_path.exists()

    # Correct password deletes family, user, track, and audio file
    ok_res = client.request("DELETE", "/api/auth/family", json={"password": pwd}, headers=headers)
    assert ok_res.status_code == 200, ok_res.text
    assert ok_res.json()["status"] == "deleted"
    assert not mp3_path.exists()

    with Session(engine) as s:
        assert s.get(Family, fid) is None
        assert s.get(User, uid) is None
        assert s.exec(select(Track).where(Track.family_id == fid)).first() is None


def test_external_lookup_disable_flags(client: TestClient, monkeypatch):
    monkeypatch.setenv("ENABLE_SHAZAM_RECOGNITION", "false")
    assert asyncio.run(recognize_with_shazam("/nonexistent/or/any.mp3")) is None

    monkeypatch.setenv("ENABLE_EXTERNAL_LYRICS", "false")
    monkeypatch.setenv("REQUIRE_SIGNUP_LEGAL_CONSENT", "false")
    res, _ = _signup(client)
    data = res.json()
    headers = {"Authorization": f"Bearer {data['token']}"}

    with Session(engine) as s:
        tr = Track(
            family_id=data["family_id"],
            title="Lyrics Disabled Song",
            artist="Artist",
            album="Album",
            duration=100.0,
            file_path="/tmp/dummy.mp3",
            file_size_bytes=10,
            uploader_id=data["id"],
        )
        s.add(tr)
        s.commit()
        s.refresh(tr)
        track_id = tr.id

    lyr_res = client.get(f"/api/tracks/{track_id}/lyrics", headers=headers)
    assert lyr_res.status_code == 200
    assert lyr_res.json() == {"lyrics": None, "source": "disabled"}


def test_export_my_data_and_stripe_cancel_on_family_delete(client: TestClient, monkeypatch):
    from app.database import COVERS_DIR

    monkeypatch.setenv("REQUIRE_SIGNUP_LEGAL_CONSENT", "false")
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_dummy")
    res, pwd = _signup(client)
    assert res.status_code == 200
    data = res.json()
    fid = data["family_id"]
    uid = data["id"]
    headers = {"Authorization": f"Bearer {data['token']}"}

    COVERS_DIR.mkdir(parents=True, exist_ok=True)
    cover_name = f"del_cov_{secrets.token_hex(4)}.jpg"
    cover_file = COVERS_DIR / cover_name
    cover_file.write_bytes(b"\xff\xd8\xff\xd9")

    with Session(engine) as s:
        from app.models import Playlist, TrackMemory, RadioBookmark

        fam = s.get(Family, fid)
        fam.stripe_customer_id = "cus_test_cancel_me"
        s.add(fam)
        tr = Track(
            family_id=fid,
            title="Export Track",
            artist="Export Artist",
            album="Export Album",
            duration=123.0,
            file_path="/tmp/nonexistent_export.mp3",
            cover_path=f"/api/covers/{cover_name}",
            file_size_bytes=42,
            uploader_id=uid,
        )
        s.add(tr)
        other_u = User(
            family_id=fid,
            username=f"other_{secrets.token_hex(4)}",
            hashed_password="x",
            role="member",
        )
        s.add(other_u)
        s.flush()
        s.add(Playlist(family_id=fid, user_id=uid, name="My Shared Mix", is_shared=True))
        s.add(Playlist(family_id=fid, user_id=other_u.id, name="Other Member Private", is_shared=False))
        s.add(TrackMemory(family_id=fid, track_id=tr.id, user_id=uid, username="tester", note="Sommer 1998"))
        s.add(RadioBookmark(user_id=uid, title="Alpine Song", artist="Bündner Band", station_name="Radio Grischa"))
        s.commit()

    # 1. Data portability export (revDSG Art. 28) — includes memories/bookmarks, excludes other member's private playlist
    exp = client.get("/api/auth/export-my-data", headers=headers)
    assert exp.status_code == 200, exp.text
    exp_body = exp.json()
    assert exp_body["user"]["id"] == uid
    assert exp_body["family"]["id"] == fid
    assert any(t["title"] == "Export Track" for t in exp_body["tracks"])
    pl_names = [p["name"] for p in exp_body["playlists"]]
    assert "My Shared Mix" in pl_names
    assert "Other Member Private" not in pl_names
    assert any(m["note"] == "Sommer 1998" and m["username"] == "tester" for m in exp_body["memories"])
    assert any(b["station_name"] == "Radio Grischa" for b in exp_body["radio_bookmarks"])

    # 2. Family deletion cancels active Stripe subscriptions AND removes local cover file
    cancelled_urls = []

    class _FakeResp:
        def __init__(self, status_code=200, payload=None):
            self.status_code = status_code
            self._payload = payload or {}

        def json(self):
            return self._payload

    def _fake_get(url, **kwargs):
        return _FakeResp(200, {"data": [{"id": "sub_active_123", "status": "trialing"}]})

    def _fake_delete(url, **kwargs):
        cancelled_urls.append(url)
        return _FakeResp(200, {"id": "sub_active_123", "status": "canceled"})

    import app.routers.entitlements as ent_mod
    monkeypatch.setattr(ent_mod.requests, "get", _fake_get)
    monkeypatch.setattr(ent_mod.requests, "delete", _fake_delete)

    del_res = client.request("DELETE", "/api/auth/family", json={"password": pwd}, headers=headers)
    assert del_res.status_code == 200, del_res.text
    assert del_res.json()["cancelled_stripe_subscriptions"] == 1
    assert any("sub_active_123" in u for u in cancelled_urls)
    assert not cover_file.exists()


def test_stripe_revocation_and_origin_allowlist(client: TestClient, monkeypatch):
    import hashlib
    import hmac
    import json
    import time
    from app.routers.entitlements import _is_trusted_redirect_origin, _get_allowed_billing_countries

    monkeypatch.setenv("APP_DOMAIN", "app.miamusica.io")
    assert _is_trusted_redirect_origin("https://app.miamusica.io") is True
    assert _is_trusted_redirect_origin("https://evil.phishing.example") is False

    monkeypatch.setenv("STRIPE_ALLOWED_COUNTRIES", "CH,LI")
    assert _get_allowed_billing_countries() == ["CH", "LI"]

    # Unpaid checkout.session.completed must NOT grant family_cloud; subscription.deleted must revoke all_worlds_pass
    monkeypatch.setenv("REQUIRE_SIGNUP_LEGAL_CONSENT", "false")
    monkeypatch.setenv("STRIPE_WEBHOOK_SECRET", "whsec_phase1_test")
    res, _ = _signup(client)
    uid = res.json()["id"]

    def _send_webhook(event_payload: dict):
        raw = json.dumps(event_payload).encode("utf-8")
        ts = str(int(time.time()))
        sig = hmac.new(b"whsec_phase1_test", f"{ts}.".encode("utf-8") + raw, hashlib.sha256).hexdigest()
        return client.post(
            "/api/entitlements/webhooks/stripe",
            content=raw,
            headers={"stripe-signature": f"t={ts},v1={sig}", "content-type": "application/json"},
        )

    # Unpaid session (e.g. async SEPA) stays free
    r_unpaid = _send_webhook({
        "id": f"evt_unpaid_{secrets.token_hex(4)}",
        "type": "checkout.session.completed",
        "data": {"object": {
            "mode": "subscription",
            "status": "complete",
            "payment_status": "unpaid",
            "client_reference_id": str(uid),
            "metadata": {"user_id": str(uid), "product": "family_cloud"},
        }},
    })
    assert r_unpaid.status_code == 200
    with Session(engine) as s:
        u = s.get(User, uid)
        assert not u.family_cloud

    # Active subscription grants family_cloud + all_worlds_pass, then deletion revokes BOTH
    r_active = _send_webhook({
        "id": f"evt_act_{secrets.token_hex(4)}",
        "type": "customer.subscription.created",
        "data": {"object": {
            "status": "trialing",
            "customer": "cus_rev_test",
            "metadata": {"user_id": str(uid), "product": "family_cloud"},
        }},
    })
    assert r_active.status_code == 200
    with Session(engine) as s:
        u = s.get(User, uid)
        assert u.family_cloud is True
        assert u.all_worlds_pass is True

    r_del = _send_webhook({
        "id": f"evt_del_{secrets.token_hex(4)}",
        "type": "customer.subscription.deleted",
        "data": {"object": {
            "status": "canceled",
            "customer": "cus_rev_test",
            "metadata": {"user_id": str(uid), "product": "family_cloud"},
        }},
    })
    assert r_del.status_code == 200
    with Session(engine) as s:
        u = s.get(User, uid)
        assert u.family_cloud is False
        assert u.all_worlds_pass is False
