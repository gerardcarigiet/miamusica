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
