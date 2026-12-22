import os
import sys
from pathlib import Path
from fastapi.testclient import TestClient
from sqlmodel import Session, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("DATABASE_URL", "sqlite:///./test_tv_devices.db")
os.environ.setdefault("SECRET_KEY", "test-secret-key-for-tv-devices-1234567890")
os.environ.setdefault("APP_MODE", "selfhost")

from app.main import app  # noqa: E402
from app.database import engine, init_db  # noqa: E402
from app.models import Family, User  # noqa: E402
from app.auth import get_password_hash  # noqa: E402


def _ensure_admin_client() -> TestClient:
    init_db()
    with Session(engine) as session:
        fam = session.exec(select(Family)).first()
        if not fam:
            fam = Family(name="TV Test Familie", slug="tv-test-familie")
            session.add(fam)
            session.commit()
            session.refresh(fam)
        user = session.exec(select(User).where(User.username == "tvadmin")).first()
        if not user:
            user = User(
                username="tvadmin",
                hashed_password=get_password_hash("testpassword123"),
                role="admin",
                family_id=fam.id,
            )
            session.add(user)
            session.commit()

    client = TestClient(app)
    res = client.post("/api/auth/login", json={"username": "tvadmin", "password": "testpassword123"})
    assert res.status_code == 200, res.text
    return client


def test_tv_pairing_and_remote_command_flow():
    client = _ensure_admin_client()

    # 1. TV registers and gets 6-char code + poll_secret
    reg = client.post("/api/tv/register")
    assert reg.status_code == 200, reg.text
    reg_data = reg.json()
    code = reg_data["code"]
    secret = reg_data["poll_secret"]
    assert len(code) == 6

    # 2. Poll before pairing -> pending
    poll1 = client.get("/api/tv/poll", params={"code": code, "secret": secret})
    assert poll1.status_code == 200
    assert poll1.json()["status"] == "pending"

    # 3. Authenticated user pairs the TV code
    pair = client.post("/api/tv/pair", json={"code": f"{code[:3]}-{code[3:]}", "name": "Firestick Wohnzimmer"})
    assert pair.status_code == 200, pair.text
    device_id = pair.json()["id"]

    # 4. TV polls -> receives device_token
    poll2 = client.get("/api/tv/poll", params={"code": code, "secret": secret})
    assert poll2.status_code == 200, poll2.text
    poll2_data = poll2.json()
    assert poll2_data["status"] == "paired"
    tv_token = poll2_data["device_token"]
    assert tv_token

    # 5. Controller sends visual switch command
    cmd_res = client.post(
        f"/api/tv/devices/{device_id}/command",
        json={"action": "set_visual", "visual": "fireplace"},
    )
    assert cmd_res.status_code == 200
    seq = cmd_res.json()["command_seq"]
    assert seq >= 1

    # 6. TV heartbeat picks up command and reports state
    hb = client.post(
        "/api/tv/heartbeat",
        headers={"X-TV-Token": tv_token},
        json={"last_command_seq": 0, "is_playing": False, "visual": "cover"},
    )
    assert hb.status_code == 200, hb.text
    hb_data = hb.json()
    assert hb_data["command"]["action"] == "set_visual"
    assert hb_data["command"]["visual"] == "fireplace"

    # 7. Device shows up as online in family list
    devices = client.get("/api/tv/devices")
    assert devices.status_code == 200
    assert any(d["id"] == device_id and d["online"] is True for d in devices.json())

    # 8. Revoke device -> heartbeat immediately gets 401
    rev = client.delete(f"/api/tv/devices/{device_id}")
    assert rev.status_code == 200
    hb_after = client.post(
        "/api/tv/heartbeat",
        headers={"X-TV-Token": tv_token},
        json={"last_command_seq": seq, "is_playing": False},
    )
    assert hb_after.status_code == 401
