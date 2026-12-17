import hashlib
import hmac
import json
import os
import secrets
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

_TEST_STORAGE = tempfile.mkdtemp(prefix="miamusica_saas_pytest_")
os.environ.setdefault("STORAGE_DIR", _TEST_STORAGE)

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.auth import get_password_hash
from app.database import AUDIO_DIR, engine, init_db
from app.main import app
from app.models import (
    FAMILY_CLOUD_STORAGE_QUOTA_BYTES,
    Family,
    PasswordResetToken,
    Track,
    User,
)
from app.services.storage_service import S3ObjectStorage


@pytest.fixture(scope="module")
def client():
    init_db()
    with TestClient(app) as c:
        yield c


def _register_family(client: TestClient, family_name: str, username: str, email: str):
    pwd = f"StrongPass-{secrets.token_hex(4)}!"
    res = client.post(
        "/api/auth/register-family",
        json={
            "family_name": family_name,
            "username": username,
            "email": email,
            "password": pwd,
        },
    )
    assert res.status_code == 200, res.text
    data = res.json()
    client.cookies.clear()
    return data, pwd


def test_family_signup_and_strict_tenant_isolation(client: TestClient):
    fam_a, _ = _register_family(client, "Familie Alpha", f"alpha_{secrets.token_hex(3)}", f"alpha_{secrets.token_hex(3)}@example.ch")
    fam_b, _ = _register_family(client, "Familie Beta", f"beta_{secrets.token_hex(3)}", f"beta_{secrets.token_hex(3)}@example.ch")

    assert fam_a["family_id"] != fam_b["family_id"]
    headers_a = {"Authorization": f"Bearer {fam_a['token']}"}
    headers_b = {"Authorization": f"Bearer {fam_b['token']}"}

    # Create a real dummy MP3 file in Family A
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    mp3_path = AUDIO_DIR / f"alpha_{secrets.token_hex(4)}.mp3"
    mp3_path.write_bytes(b"ID3" + b"\x00" * 512)

    with Session(engine) as s:
        track_a = Track(
            family_id=fam_a["family_id"],
            title="Alpha Secret Song",
            artist="Alpha Band",
            album="Alpha Album",
            duration=180.0,
            file_path=str(mp3_path),
            file_size_bytes=515,
            uploader_id=fam_a["id"],
        )
        s.add(track_a)
        s.commit()
        s.refresh(track_a)
        track_a_id = track_a.id

    # Family A sees and can stream its track
    res_a_list = client.get("/api/tracks", headers=headers_a)
    assert res_a_list.status_code == 200
    assert any(t["id"] == track_a_id for t in res_a_list.json())

    res_a_get = client.get(f"/api/tracks/{track_a_id}", headers=headers_a)
    assert res_a_get.status_code == 200

    res_a_stream = client.get(f"/api/stream/{track_a_id}", headers=headers_a)
    assert res_a_stream.status_code == 200

    # Family B MUST NOT see, fetch, or stream Family A's track
    res_b_list = client.get("/api/tracks", headers=headers_b)
    assert res_b_list.status_code == 200
    assert not any(t["id"] == track_a_id for t in res_b_list.json())

    assert client.get(f"/api/tracks/{track_a_id}", headers=headers_b).status_code == 404
    assert client.get(f"/api/stream/{track_a_id}", headers=headers_b).status_code == 404

    # Shared playlist in Family A MUST NOT leak into Family B
    pl_res = client.post(
        "/api/playlists",
        json={"name": "Alpha Shared Mix", "is_shared": True},
        headers=headers_a,
    )
    assert pl_res.status_code == 200
    pl_id = pl_res.json()["id"]

    b_playlists = client.get("/api/playlists", headers=headers_b).json()
    assert not any(p["id"] == pl_id for p in b_playlists)
    assert client.get(f"/api/playlists/{pl_id}/tracks", headers=headers_b).status_code == 404

    # Invite created in Family A attaches accepted member to Family A
    inv_res = client.post(
        "/api/auth/invites",
        json={"label": "Kind A", "role": "family", "max_uses": 1, "expires_in_days": 7},
        headers=headers_a,
    )
    assert inv_res.status_code == 200
    inv_token = inv_res.json()["token"]

    kid_name = f"kida_{secrets.token_hex(3)}"
    acc_res = client.post(
        f"/api/auth/invite/{inv_token}/accept",
        json={"username": kid_name, "password": f"KidPass-{secrets.token_hex(4)}!"},
    )
    assert acc_res.status_code == 200
    client.cookies.clear()
    kid_headers = {"Authorization": f"Bearer {acc_res.json()['token']}"}
    kid_me = client.get("/api/auth/me", headers=kid_headers).json()
    assert kid_me["family_id"] == fam_a["family_id"]

    # Family B admin cannot list or delete Family A users
    b_users = client.get("/api/auth/users", headers=headers_b).json()
    assert not any(u["id"] == fam_a["id"] for u in b_users)
    assert client.delete(f"/api/auth/users/{fam_a['id']}", headers=headers_b).status_code == 404


def test_storage_quota_and_family_cloud_webhook_upgrade(client: TestClient, monkeypatch):
    monkeypatch.setenv("ENFORCE_STORAGE_QUOTAS", "true")
    monkeypatch.setenv("LEMONSQUEEZY_WEBHOOK_SECRET", "saas_test_secret_123")

    fam_q, _ = _register_family(client, "Familie Quota", f"quota_{secrets.token_hex(3)}", f"quota_{secrets.token_hex(3)}@example.ch")
    headers = {"Authorization": f"Bearer {fam_q['token']}"}

    # Restrict quota to 100 bytes to test enforcement cleanly
    with Session(engine) as s:
        fam = s.get(Family, fam_q["family_id"])
        fam.storage_quota_bytes = 100
        s.add(fam)
        s.commit()

    # Uploading a 512-byte MP3 must be blocked with 402 STORAGE_QUOTA_EXCEEDED
    mp3_bytes = b"ID3\x03\x00\x00\x00\x00\x00\x00" + b"\x00" * 502
    up_res = client.post(
        "/api/import/file",
        files={"file": ("test_quota.mp3", mp3_bytes, "audio/mpeg")},
        headers=headers,
    )
    assert up_res.status_code == 402, up_res.text
    assert up_res.json()["detail"]["code"] == "STORAGE_QUOTA_EXCEEDED"

    # Trigger verified Lemon Squeezy webhook for family_cloud
    webhook_payload = json.dumps({
        "meta": {
            "event_name": "subscription_created",
            "custom_data": {
                "user_id": fam_q["id"],
                "username": fam_q["username"],
                "product": "family_cloud",
            },
        },
        "data": {"attributes": {"status": "active"}},
    }).encode("utf-8")
    sig = hmac.new(b"saas_test_secret_123", webhook_payload, hashlib.sha256).hexdigest()

    wh_res = client.post(
        "/api/entitlements/webhooks/lemonsqueezy",
        content=webhook_payload,
        headers={"X-Signature": sig, "Content-Type": "application/json"},
    )
    assert wh_res.status_code == 200, wh_res.text
    assert wh_res.json()["updated"] is True

    # Family quota is now upgraded to 100 GB and 8 members
    fam_info = client.get("/api/auth/family", headers=headers).json()
    assert fam_info["plan"] == "family_cloud"
    assert fam_info["storage_quota_bytes"] == FAMILY_CLOUD_STORAGE_QUOTA_BYTES
    assert fam_info["max_members"] == 8


def test_server_side_feature_gate_freemium_vs_open_beta(client: TestClient, monkeypatch):
    fam_g, _ = _register_family(client, "Familie Gate", f"gate_{secrets.token_hex(3)}", f"gate_{secrets.token_hex(3)}@example.ch")

    # Create an expired-trial non-admin member and a track in this family
    expired_uname = f"expired_{secrets.token_hex(3)}"
    expired_pwd = f"ExpPass-{secrets.token_hex(4)}!"
    with Session(engine) as s:
        u = User(
            family_id=fam_g["family_id"],
            username=expired_uname,
            hashed_password=get_password_hash(expired_pwd),
            role="family",
            created_at=datetime.now(timezone.utc) - timedelta(days=45),
        )
        t = Track(
            family_id=fam_g["family_id"],
            title="Gate Track",
            artist="Gate Artist",
            file_path="/tmp/gate.mp3",
            file_size_bytes=123,
        )
        s.add(u)
        s.add(t)
        s.commit()
        s.refresh(t)
        tid = t.id

    login_res = client.post("/api/auth/login", json={"username": expired_uname, "password": expired_pwd})
    assert login_res.status_code == 200
    client.cookies.clear()
    member_headers = {"Authorization": f"Bearer {login_res.json()['token']}"}

    # In freemium mode, expired free member is blocked from family_tips_memories with 402
    monkeypatch.setenv("APP_RELEASE_MODE", "freemium")
    blocked = client.post(
        "/api/extras/family-tips",
        json={"track_id": tid, "to_username": "all", "message": "Toller Song!"},
        headers=member_headers,
    )
    assert blocked.status_code == 402, blocked.text
    assert blocked.json()["detail"]["code"] == "FEATURE_UPGRADE_REQUIRED"

    # In open_beta mode, the exact same request succeeds
    monkeypatch.setenv("APP_RELEASE_MODE", "open_beta")
    allowed = client.post(
        "/api/extras/family-tips",
        json={"track_id": tid, "to_username": "all", "message": "Toller Song!"},
        headers=member_headers,
    )
    assert allowed.status_code == 200, allowed.text


def test_password_reset_token_lifecycle(client: TestClient):
    email = f"reset_{secrets.token_hex(3)}@example.ch"
    fam_r, old_pwd = _register_family(client, "Familie Reset", f"rst_{secrets.token_hex(3)}", email)

    raw_token = secrets.token_urlsafe(24)
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    with Session(engine) as s:
        s.add(
            PasswordResetToken(
                user_id=fam_r["id"],
                token_hash=token_hash,
                expires_at=datetime.now(timezone.utc) + timedelta(hours=1),
                used=False,
            )
        )
        s.commit()

    new_pwd = f"NewStrong-{secrets.token_hex(4)}!"
    res = client.post(
        "/api/auth/reset-password",
        json={"token": raw_token, "new_password": new_pwd},
    )
    assert res.status_code == 200, res.text

    # Reusing the same token must fail
    reuse = client.post(
        "/api/auth/reset-password",
        json={"token": raw_token, "new_password": f"Another-{secrets.token_hex(4)}!"},
    )
    assert reuse.status_code == 400

    # Login with new password succeeds
    login_ok = client.post("/api/auth/login", json={"username": fam_r["username"], "password": new_pwd})
    assert login_ok.status_code == 200


def test_s3_object_storage_adapter_with_mock_client(tmp_path: Path):
    uploaded = []
    deleted = []

    class FakeS3Client:
        def upload_file(self, local_path: str, bucket: str, key: str):
            uploaded.append((local_path, bucket, key))

        def generate_presigned_url(self, op: str, Params: dict, ExpiresIn: int) -> str:
            return f"https://s3.pub1.infomaniak.cloud/{Params['Bucket']}/{Params['Key']}?expires={ExpiresIn}"

        def delete_object(self, Bucket: str, Key: str):
            deleted.append((Bucket, Key))

    s3 = S3ObjectStorage(
        bucket="miamusica-ch",
        endpoint_url="https://s3.pub1.infomaniak.cloud",
        region="ch-dk-2",
        client=FakeS3Client(),
    )
    assert s3.is_s3_enabled is True

    sample = tmp_path / "song.mp3"
    sample.write_bytes(b"ID3test")
    uri = s3.store_audio_file(sample, family_id=42, filename="song.mp3")
    assert uri == "s3://miamusica-ch/families/42/audio/song.mp3"
    assert not sample.exists()  # local temp file cleaned up after upload
    assert uploaded == [(str(sample), "miamusica-ch", "families/42/audio/song.mp3")]

    url = s3.get_presigned_stream_url(uri, expires_in=1800)
    assert url == "https://s3.pub1.infomaniak.cloud/miamusica-ch/families/42/audio/song.mp3?expires=1800"

    s3.delete_stored_file(uri)
    assert deleted == [("miamusica-ch", "families/42/audio/song.mp3")]


def test_custom_family_subdomain_and_tenant_info(client: TestClient, monkeypatch):
    monkeypatch.setenv("APP_BASE_DOMAIN", "miamusica.io")

    # Reserved slug must be rejected
    bad = client.post(
        "/api/auth/register-family",
        json={
            "family_name": "Reserved Test",
            "slug": "www",
            "username": f"res_{secrets.token_hex(3)}",
            "password": f"Pass-{secrets.token_hex(5)}!",
        },
    )
    assert bad.status_code == 400

    # Custom slug succeeds and returns workspace_url
    slug = f"sonounitaliano-{secrets.token_hex(2)}"
    ok = client.post(
        "/api/auth/register-family",
        json={
            "family_name": "Sono un Italiano",
            "slug": slug,
            "username": f"ita_{secrets.token_hex(3)}",
            "password": f"Pass-{secrets.token_hex(5)}!",
        },
    )
    assert ok.status_code == 200, ok.text
    client.cookies.clear()
    data = ok.json()
    assert data["family_slug"] == slug
    assert data["workspace_url"] == f"https://{slug}.miamusica.io"

    # tenant-info resolves family name from X-Forwarded-Host subdomain
    info = client.get(
        "/api/auth/tenant-info",
        headers={"X-Forwarded-Host": f"{slug}.miamusica.io"},
    )
    assert info.status_code == 200
    assert info.json() == {"found": True, "slug": slug, "name": "Sono un Italiano"}
