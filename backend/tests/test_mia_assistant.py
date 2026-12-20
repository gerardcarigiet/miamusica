import os
import secrets
import sys
import tempfile
from pathlib import Path

_TEST_STORAGE = tempfile.mkdtemp(prefix="miamusica_mia_pytest_")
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
    Family,
    Playlist,
    PlaylistItem,
    Track,
    TrackDislike,
    User,
)

_USER_A = f"mia_a_{secrets.token_hex(4)}"
_USER_B = f"mia_b_{secrets.token_hex(4)}"


@pytest.fixture(scope="module")
def setup_clients():
    init_db()
    with Session(engine) as session:
        fam_a = Family(name="Mia Family A", slug=f"mia-a-{secrets.token_hex(3)}")
        fam_b = Family(name="Mia Family B", slug=f"mia-b-{secrets.token_hex(3)}")
        session.add(fam_a)
        session.add(fam_b)
        session.commit()
        session.refresh(fam_a)
        session.refresh(fam_b)

        user_a = User(
            username=_USER_A,
            hashed_password=get_password_hash("MiaPass123!"),
            role="admin",
            family_id=fam_a.id,
        )
        user_b = User(
            username=_USER_B,
            hashed_password=get_password_hash("MiaPass123!"),
            role="admin",
            family_id=fam_b.id,
        )
        session.add(user_a)
        session.add(user_b)
        session.commit()
        session.refresh(user_a)
        session.refresh(user_b)

        # Tracks for Family A
        t1 = Track(
            family_id=fam_a.id,
            title="Bohemian Rhapsody",
            artist="Queen",
            album="A Night at the Opera",
            genre="Rock",
            release_year=1975,
            bpm=144,
            camelot_key="6B",
            energy=0.72,
            valence=0.45,
            mood_label="Energiegeladen",
            file_path="t1.mp3",
        )
        t2 = Track(
            family_id=fam_a.id,
            title="Careless Whisper",
            artist="George Michael",
            album="Make It Big",
            genre="Pop",
            release_year=1984,
            bpm=92,
            camelot_key="7B",
            energy=0.35,
            valence=0.42,
            mood_label="Entspannt",
            file_path="t2.mp3",
        )
        t3 = Track(
            family_id=fam_a.id,
            title="Take On Me",
            artist="a-ha",
            album="Hunting High and Low",
            genre="Synthpop",
            release_year=1985,
            bpm=169,
            camelot_key="11A",
            energy=0.90,
            valence=0.88,
            mood_label="Party & Power",
            file_path="t3.mp3",
        )
        t4 = Track(
            family_id=fam_a.id,
            title="Dont Stop Me Now",
            artist="Queen",
            album="Jazz",
            genre="Rock",
            release_year=1978,
            bpm=156,
            camelot_key="6B",
            energy=0.88,
            valence=0.82,
            mood_label="Party & Power",
            file_path="t4.mp3",
        )
        t5 = Track(
            family_id=fam_a.id,
            title="How You Remind Me",
            artist="Nickelback",
            album="Silver Side Up",
            genre="Rock",
            release_year=2001,
            bpm=172,
            camelot_key="10A",
            energy=0.82,
            valence=0.50,
            mood_label="Energiegeladen",
            file_path="t5.mp3",
        )
        # Track for Family B (must NEVER leak to Family A)
        t_other = Track(
            family_id=fam_b.id,
            title="Secret Family B Song",
            artist="Queen",
            album="Secret Album",
            genre="Rock",
            release_year=1985,
            bpm=100,
            mood_label="Entspannt",
            file_path="secret.mp3",
        )
        session.add_all([t1, t2, t3, t4, t5, t_other])
        session.commit()
        for t in (t1, t2, t3, t4, t5, t_other):
            session.refresh(t)

        pl = Playlist(name="Abendessen", user_id=user_a.id, family_id=fam_a.id, is_shared=False)
        session.add(pl)
        session.commit()
        session.refresh(pl)
        session.add(PlaylistItem(playlist_id=pl.id, track_id=t2.id, position=0))
        session.commit()

        ids = {
            "t1": t1.id,
            "t2": t2.id,
            "t3": t3.id,
            "t4": t4.id,
            "t5": t5.id,
            "t_other": t_other.id,
            "pl": pl.id,
            "user_a": user_a.id,
        }

    token_a = create_access_token({"sub": _USER_A})
    token_b = create_access_token({"sub": _USER_B})
    with TestClient(app) as ca, TestClient(app) as cb:
        ca.cookies.set("access_token", token_a)
        cb.cookies.set("access_token", token_b)
        yield ca, cb, ids


def test_multitenant_isolation(setup_clients):
    ca, cb, ids = setup_clients
    res = ca.post("/api/extras/assistant", json={"message": "Spiel Queen"})
    assert res.status_code == 200
    data = res.json()
    assert data["action"] == "play_tracks"
    returned_ids = {t["id"] for t in data["payload"]["tracks"]}
    assert ids["t_other"] not in returned_ids
    assert ids["t1"] in returned_ids

    # Family B must not be able to save Family A's tracks into a playlist
    res_bad = cb.post(
        "/api/extras/assistant/save-playlist",
        json={"name": "Stolen", "track_ids": [ids["t1"]]},
    )
    assert res_bad.status_code == 404


def test_new_skins_eq_and_controls(setup_clients):
    ca, _, _ = setup_clients
    assert ca.post("/api/extras/assistant", json={"message": "Wechsle auf Wurlitzer"}).json()["payload"]["skin"] == "wurlitzer"
    assert ca.post("/api/extras/assistant", json={"message": "Wechsle auf K-Pop"}).json()["payload"]["skin"] == "kpop"
    assert ca.post("/api/extras/assistant", json={"message": "Wechsle auf Wild West"}).json()["payload"]["skin"] == "wildwest"

    eq_res = ca.post("/api/extras/assistant", json={"message": "Mehr Bass im Equalizer"}).json()
    assert eq_res["action"] == "set_eq_preset"
    assert eq_res["payload"]["preset"] == "bass"

    assert ca.post("/api/extras/assistant", json={"message": "Weiter spielen"}).json()["action"] == "player_resume"
    assert ca.post("/api/extras/assistant", json={"message": "Shuffle umschalten"}).json()["action"] == "toggle_shuffle"
    assert ca.post("/api/extras/assistant", json={"message": "Starte 3D-Visualizer"}).json()["action"] == "open_visualizer_3d"
    assert ca.post("/api/extras/assistant", json={"message": "Starte Zen Bildschirmschoner"}).json()["action"] == "open_zen"


def test_context_aware_current_track_and_similar_vibe(setup_clients):
    ca, _, ids = setup_clients
    info = ca.post(
        "/api/extras/assistant",
        json={"message": "Was läuft gerade?", "current_track_id": ids["t1"]},
    ).json()
    assert info["current_track_card"]["id"] == ids["t1"]
    assert "Bohemian Rhapsody" in info["reply"]

    lyrics = ca.post(
        "/api/extras/assistant",
        json={"message": "Songtext zeigen", "current_track_id": ids["t1"]},
    ).json()
    assert lyrics["action"] == "open_lyrics"

    similar = ca.post(
        "/api/extras/assistant",
        json={"message": "Ähnlicher Vibe", "current_track_id": ids["t1"]},
    ).json()
    assert similar["action"] == "play_tracks"
    assert similar["can_save_playlist"] is True
    # t4 shares Camelot 6B, Rock genre, high BPM & Queen artist so it should rank first
    assert similar["payload"]["tracks"][0]["id"] == ids["t4"]


def test_compound_filter_exclusion_and_fuzzy_match(setup_clients):
    ca, _, ids = setup_clients
    # Compound: Entspannte 80er -> matches t2 (1984, Entspannt), not t3 (1985, Party & Power)
    res = ca.post("/api/extras/assistant", json={"message": "Entspannte 80er"}).json()
    assert res["action"] == "play_tracks"
    found_ids = [t["id"] for t in res["payload"]["tracks"]]
    assert found_ids == [ids["t2"]]

    # Exclusion: Rock ohne Nickelback
    excl = ca.post("/api/extras/assistant", json={"message": "Rock ohne Nickelback"}).json()
    excl_ids = {t["id"] for t in excl["payload"]["tracks"]}
    assert ids["t5"] not in excl_ids
    assert ids["t1"] in excl_ids

    # Fuzzy typo tolerance: "Quen" -> Queen
    fuzzy = ca.post("/api/extras/assistant", json={"message": "Spiel Quen"}).json()
    assert fuzzy["action"] == "play_tracks"
    assert any(t["artist"] == "Queen" for t in fuzzy["payload"]["tracks"])


def test_queue_intent_playlist_playback_and_add_to_playlist(setup_clients):
    ca, _, ids = setup_clients
    q_res = ca.post("/api/extras/assistant", json={"message": "Spiel Queen als nächstes"}).json()
    assert q_res["action"] == "queue_tracks"
    assert len(q_res["payload"]["tracks"]) >= 1

    # Add current track to playlist
    add_res = ca.post(
        "/api/extras/assistant",
        json={"message": "Pack das in Playlist Abendessen", "current_track_id": ids["t1"]},
    ).json()
    assert add_res["action"] == "playlist_updated"

    # Play playlist
    pl_res = ca.post("/api/extras/assistant", json={"message": "Spiel Playlist Abendessen"}).json()
    assert pl_res["action"] == "play_tracks"
    pl_track_ids = [t["id"] for t in pl_res["payload"]["tracks"]]
    assert ids["t2"] in pl_track_ids
    assert ids["t1"] in pl_track_ids

    # Atomic save-playlist endpoint
    save_res = ca.post(
        "/api/extras/assistant/save-playlist",
        json={"name": "Mia Test Mix", "track_ids": [ids["t1"], ids["t2"]]},
    )
    assert save_res.status_code == 200
    assert save_res.json()["track_count"] == 2


def test_dislike_command_persists_and_excludes_from_mixes(setup_clients):
    ca, _, ids = setup_clients
    res = ca.post(
        "/api/extras/assistant",
        json={"message": "Das mag ich nicht", "current_track_id": ids["t5"]},
    ).json()
    assert res["action"] == "player_next"

    with Session(engine) as session:
        dk = session.exec(
            select(TrackDislike).where(
                TrackDislike.user_id == ids["user_a"],
                TrackDislike.track_id == ids["t5"],
            )
        ).first()
        assert dk is not None

    # Subsequent Rock query should exclude disliked t5
    rock_res = ca.post("/api/extras/assistant", json={"message": "Spiel Rock"}).json()
    rock_ids = {t["id"] for t in rock_res["payload"]["tracks"]}
    assert ids["t5"] not in rock_ids


def test_local_multiturn_refinement(setup_clients):
    ca, _, ids = setup_clients
    # Turn 1: broad 80s mix
    r1 = ca.post("/api/extras/assistant", json={"message": "Spiel 80er"}).json()
    assert r1["action"] == "play_tracks"
    assert r1["active_filters"]["decade"] == 1980
    r1_ids = {t["id"] for t in r1["payload"]["tracks"]}
    assert ids["t2"] in r1_ids and ids["t3"] in r1_ids

    # Turn 2: refine locally -> calmer 80s (keeps decade=1980, picks t2)
    r2 = ca.post(
        "/api/extras/assistant",
        json={"message": "Lieber etwas ruhiger", "last_filters": r1["active_filters"]},
    ).json()
    assert r2["action"] == "play_tracks"
    assert r2["active_filters"]["decade"] == 1980
    assert r2["active_filters"]["mood"] == "Entspannt"
    assert [t["id"] for t in r2["payload"]["tracks"]] == [ids["t2"]]

    # Turn 3: refine locally -> more energy 80s (keeps decade=1980, picks t3)
    r3 = ca.post(
        "/api/extras/assistant",
        json={"message": "Mehr Energie", "last_filters": r2["active_filters"]},
    ).json()
    assert r3["action"] == "play_tracks"
    assert r3["active_filters"]["decade"] == 1980
    assert [t["id"] for t in r3["payload"]["tracks"]] == [ids["t3"]]


def test_llm_base_url_ssrf_guard():
    from app.services.mia_assistant_service import _is_safe_llm_base_url

    # Non-superadmin callers (default) must NOT reach loopback/Ollama hosts
    assert _is_safe_llm_base_url("http://localhost:11434/v1") is False
    assert _is_safe_llm_base_url("http://127.0.0.1:11434/v1") is False
    # Superadmin callers may opt into local Ollama
    assert _is_safe_llm_base_url("http://localhost:11434/v1", allow_local_ollama=True) is True
    assert _is_safe_llm_base_url("http://127.0.0.1:11434/v1", allow_local_ollama=True) is True

    assert _is_safe_llm_base_url("http://169.254.169.254/latest/meta-data", allow_local_ollama=True) is False
    assert _is_safe_llm_base_url("https://192.168.1.50/v1", allow_local_ollama=True) is False
    assert _is_safe_llm_base_url("https://10.0.0.1/v1", allow_local_ollama=True) is False
    assert _is_safe_llm_base_url("http://api.openai.com/v1", allow_local_ollama=True) is False

