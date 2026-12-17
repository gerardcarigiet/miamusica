import os
import sys
import tempfile
from pathlib import Path

_TEST_STORAGE = tempfile.mkdtemp(prefix="miamusica_together_pytest_")
os.environ.setdefault("STORAGE_DIR", _TEST_STORAGE)
os.environ["INITIAL_ADMIN_USER"] = "togetherhost"
os.environ["INITIAL_ADMIN_PASS"] = "supersecret1234"

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from fastapi.testclient import TestClient
from sqlmodel import Session

from app.auth import get_password_hash
from app.database import engine
from app.main import app
from app.models import Track, User


def test_listen_together_websocket_clock_sync_and_broadcast():
    with TestClient(app) as host_client, TestClient(app) as listener_client:
        # Ensure listener user exists
        with Session(engine) as s:
            existing = s.query(User).filter(User.username == "togetherlistener").first()
            if not existing:
                s.add(
                    User(
                        username="togetherlistener",
                        hashed_password=get_password_hash("listenerpass123"),
                        role="family",
                    )
                )
            t = Track(
                title="Sync Song",
                artist="Sync Band",
                album="Sync Album",
                duration=240.0,
                file_path="/tmp/sync.mp3",
            )
            s.add(t)
            s.commit()
            s.refresh(t)
            track_id = t.id

        # Log in both clients
        r1 = host_client.post("/api/auth/login", json={"username": "togetherhost", "password": "supersecret1234"})
        assert r1.status_code == 200
        r2 = listener_client.post("/api/auth/login", json={"username": "togetherlistener", "password": "listenerpass123"})
        assert r2.status_code == 200

        # Host creates a session
        create_res = host_client.post(
            "/api/together/sessions",
            json={"name": "Wohnzimmer", "track_id": track_id, "is_playing": True, "position": 12.5},
        )
        assert create_res.status_code == 200
        code = create_res.json()["code"]

        # Both connect via WebSocket
        with host_client.websocket_connect(f"/api/together/ws/{code}") as host_ws:
            init_host = host_ws.receive_json()
            assert init_host["type"] == "state"
            assert init_host["code"] == code
            assert "server_time_ms" in init_host

            # NTP-style ping/pong clock sync
            host_ws.send_json({"type": "ping", "client_ts": 1700000000000})
            pong = host_ws.receive_json()
            assert pong["type"] == "pong"
            assert pong["client_ts"] == 1700000000000
            assert isinstance(pong["server_ts"], float)

            with listener_client.websocket_connect(f"/api/together/ws/{code}") as listener_ws:
                init_listener = listener_ws.receive_json()
                assert init_listener["type"] == "state"
                assert "togetherlistener" in init_listener["listeners"]

                # Consume roster update on host
                _roster_update = host_ws.receive_json()

                # Host pushes a new position -> listener receives it immediately via WS
                host_ws.send_json(
                    {
                        "type": "host_state",
                        "track_id": track_id,
                        "is_playing": True,
                        "position": 42.25,
                    }
                )
                pushed = listener_ws.receive_json()
                assert pushed["type"] == "state"
                assert pushed["position"] >= 42.25

                # Listener sends remote command -> host receives it immediately
                listener_ws.send_json({"type": "command", "action": "next"})
                cmd = host_ws.receive_json()
                assert cmd["type"] == "command"
                assert cmd["action"] == "next"
                assert cmd["by"] == "togetherlistener"
