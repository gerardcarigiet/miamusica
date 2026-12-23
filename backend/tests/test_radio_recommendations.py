import os
import secrets
import sys
import tempfile
from pathlib import Path
from unittest.mock import patch

# Isolate test database & storage BEFORE importing app modules
_TEST_STORAGE = tempfile.mkdtemp(prefix="miamusica_radio_rec_pytest_")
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
    Favorite,
    RadioHistory,
    RadioStation,
    RecommendationFeedback,
    Track,
    User,
)
from app.services.radio_recommendation_service import (
    _STATION_CACHE,
    map_genre_to_radio_tags,
    map_mood_to_radio_tags,
)

_RADIO_USER = f"radiorec_{secrets.token_hex(4)}"
_COLD_USER = f"radiocold_{secrets.token_hex(4)}"


@pytest.fixture(scope="module")
def setup_users():
    init_db()
    with Session(engine) as session:
        fam_main = Family(name="RadioTestFam", slug=f"radiotest-{secrets.token_hex(3)}")
        fam_cold = Family(name="ColdTestFam", slug=f"coldtest-{secrets.token_hex(3)}")
        session.add(fam_main)
        session.add(fam_cold)
        session.commit()
        session.refresh(fam_main)
        session.refresh(fam_cold)

        u1 = User(
            username=_RADIO_USER,
            hashed_password=get_password_hash("RadioPass123!"),
            role="family",
            family_id=fam_main.id,
        )
        u2 = User(
            username=_COLD_USER,
            hashed_password=get_password_hash("ColdPass123!"),
            role="family",
            family_id=fam_cold.id,
        )
        session.add(u1)
        session.add(u2)
        session.commit()
        session.refresh(u1)
        session.refresh(u2)

        # Add tracks & favorites for u1 (Rock + 80s + Chill)
        t1 = Track(
            family_id=fam_main.id,
            title="Bohemian Rhapsody",
            artist="Queen",
            album="A Night at the Opera",
            genre="Classic Rock",
            release_year=1982,
            mood_label="Energetic",
            file_path="/tmp/fake1.mp3",
            duration=354.0,
        )
        t2 = Track(
            family_id=fam_main.id,
            title="Another Brick",
            artist="Pink Floyd",
            album="The Wall",
            genre="Classic Rock",
            release_year=1980,
            mood_label="Chill",
            file_path="/tmp/fake2.mp3",
            duration=240.0,
        )
        t3 = Track(
            family_id=fam_main.id,
            title="Take Five",
            artist="Dave Brubeck",
            album="Time Out",
            genre="Smooth Jazz",
            release_year=1985,
            mood_label="Chill",
            file_path="/tmp/fake3.mp3",
            duration=324.0,
        )
        session.add_all([t1, t2, t3])
        session.commit()
        for t in (t1, t2, t3):
            session.refresh(t)
            session.add(Favorite(user_id=u1.id, track_id=t.id))

        # Saved family radio stations
        st_saved = RadioStation(
            family_id=fam_main.id,
            name="SRF 3 Rock",
            stream_url="https://stream.srg-ssr.ch/m/drs3/mp3_128",
            genre="Rock, Pop",
        )
        st_unrelated = RadioStation(
            family_id=fam_main.id,
            name="Volksmusik Pur",
            stream_url="https://stream.example.ch/volksmusik",
            genre="Schlager",
        )
        session.add_all([st_saved, st_unrelated])
        session.commit()
        session.refresh(st_saved)
        session.refresh(st_unrelated)

        # RadioHistory showing Queen played recently on st_saved
        session.add(
            RadioHistory(
                station_name=st_saved.name,
                artist="Queen",
                title="Don't Stop Me Now",
            )
        )
        session.commit()

        return {
            "u1": u1.username,
            "u2": u2.username,
            "saved_id": st_saved.id,
            "unrelated_id": st_unrelated.id,
        }


def _mock_fetcher(tag: str, countrycode=None, limit: int = 24):
    return [
        # Already saved station -> must be excluded
        {
            "stationuuid": "saved-1",
            "name": "SRF 3 Rock",
            "url_resolved": "https://stream.srg-ssr.ch/m/drs3/mp3_128",
            "tags": "rock,80s,pop",
            "country": "Switzerland",
            "countrycode": "CH",
            "bitrate": 128,
            "codec": "MP3",
            "votes": 500,
            "clickcount": 2000,
            "lastcheckok": 1,
        },
        # Strong CH multi-tag match (rock + 80s + high bitrate)
        {
            "stationuuid": "ch-rock-80s",
            "name": "Swiss Classic Rock 80s",
            "url_resolved": "https://stream.swissrock80s.ch/live.aac",
            "tags": "classic rock,rock,80s",
            "country": "Switzerland",
            "countrycode": "CH",
            "bitrate": 192,
            "codec": "AAC",
            "votes": 420,
            "clickcount": 1500,
            "lastcheckok": 1,
            "favicon": "https://stream.swissrock80s.ch/logo.png",
        },
        # Jazz/Chill match
        {
            "stationuuid": "ch-jazz-chill",
            "name": "SwissGroove Lounge",
            "url_resolved": "https://stream.swissgroove.ch/live.mp3",
            "tags": "jazz,chillout,lounge",
            "country": "Switzerland",
            "countrycode": "CH",
            "bitrate": 192,
            "codec": "MP3",
            "votes": 380,
            "clickcount": 1200,
            "lastcheckok": 1,
        },
        # HTTP-only -> must be filtered out
        {
            "stationuuid": "http-bad",
            "name": "Insecure Rock",
            "url_resolved": "http://insecure.example.com/rock",
            "tags": "rock,80s",
            "countrycode": "CH",
            "bitrate": 128,
            "codec": "MP3",
            "votes": 999,
            "lastcheckok": 1,
        },
        # Broken stream -> must be filtered out
        {
            "stationuuid": "broken-1",
            "name": "Broken Rock",
            "url_resolved": "https://broken.example.com/rock",
            "tags": "rock,80s",
            "countrycode": "CH",
            "bitrate": 128,
            "codec": "MP3",
            "votes": 999,
            "lastcheckok": 0,
        },
        # Non-music news/talk -> must be filtered out
        {
            "stationuuid": "news-only",
            "name": "24h News Talk",
            "url_resolved": "https://news.example.com/live",
            "tags": "news,talk,politics",
            "countrycode": "CH",
            "bitrate": 128,
            "codec": "MP3",
            "votes": 800,
            "lastcheckok": 1,
        },
        # Low bitrate -> must be filtered out
        {
            "stationuuid": "low-br",
            "name": "Tiny Bitrate Rock",
            "url_resolved": "https://tiny.example.com/live",
            "tags": "rock",
            "countrycode": "DE",
            "bitrate": 32,
            "codec": "MP3",
            "votes": 200,
            "lastcheckok": 1,
        },
    ]


def test_genre_and_mood_mapping():
    assert "classic rock" in map_genre_to_radio_tags("Classic Rock")
    assert "classical" in map_genre_to_radio_tags("Klassik")
    assert "swiss" in map_genre_to_radio_tags("Mundart / Schweizer Pop")
    assert "chillout" in map_mood_to_radio_tags("Chill & Relaxed")


def test_personalized_recommendations_and_saved_matches(setup_users):
    _STATION_CACHE.clear()
    token = create_access_token({"sub": setup_users["u1"]})
    with TestClient(app) as client:
        client.cookies.set("access_token", token)
        with patch(
            "app.services.radio_recommendation_service._fetch_radio_browser_candidates",
            side_effect=_mock_fetcher,
        ):
            res = client.get("/api/radios/recommended?scope=dach&limit=6")
    assert res.status_code == 200
    data = res.json()
    assert data["personalized"] is True
    assert data["based_on"] == "personal"
    assert data["offline_fallback"] is False
    assert len(data["taste_pills"]) >= 2

    urls = [s["stream_url"] for s in data["stations"]]
    assert "https://stream.swissrock80s.ch/live.aac" in urls
    assert "https://stream.swissgroove.ch/live.mp3" in urls
    # Excluded: saved, HTTP, broken, news-only, low-bitrate
    assert "https://stream.srg-ssr.ch/m/drs3/mp3_128" not in urls
    assert "http://insecure.example.com/rock" not in urls
    assert "https://broken.example.com/rock" not in urls
    assert "https://news.example.com/live" not in urls
    assert "https://tiny.example.com/live" not in urls

    # Top station should be the CH multi-tag match
    assert data["stations"][0]["stream_url"] == "https://stream.swissrock80s.ch/live.aac"
    assert data["stations"][0]["reason"]

    # Saved station with RadioHistory match ("Queen") gets a saved_match
    saved_matches = data["saved_matches"]
    saved_key = str(setup_users["saved_id"])
    assert saved_key in saved_matches
    assert "Queen" in saved_matches[saved_key]["reason"]


def test_dismiss_persists_and_hides_station(setup_users):
    token = create_access_token({"sub": setup_users["u1"]})
    dismiss_url = "https://stream.swissgroove.ch/live.mp3"
    with TestClient(app) as client:
        client.cookies.set("access_token", token)
        res_d = client.post(
            "/api/radios/recommended/dismiss",
            json={"stream_url": dismiss_url, "name": "SwissGroove Lounge"},
        )
        assert res_d.status_code == 200

        with patch(
            "app.services.radio_recommendation_service._fetch_radio_browser_candidates",
            side_effect=_mock_fetcher,
        ):
            res = client.get("/api/radios/recommended?scope=dach&limit=6")
    assert res.status_code == 200
    urls = [s["stream_url"] for s in res.json()["stations"]]
    assert dismiss_url not in urls


def test_cold_start_and_offline_fallback(setup_users):
    token = create_access_token({"sub": setup_users["u2"]})
    with TestClient(app) as client:
        client.cookies.set("access_token", token)
        with patch(
            "app.services.radio_recommendation_service._fetch_radio_browser_candidates",
            side_effect=_mock_fetcher,
        ):
            res = client.get("/api/radios/recommended?scope=dach&limit=6")
        assert res.status_code == 200
        data = res.json()
        assert data["personalized"] is False
        assert data["based_on"] == "starter"
        assert len(data["taste_pills"]) >= 3

        # Offline fallback returns 200 cleanly
        with patch(
            "app.services.radio_recommendation_service._fetch_radio_browser_candidates",
            return_value=None,
        ):
            res_off = client.get("/api/radios/recommended?scope=dach&limit=6")
        assert res_off.status_code == 200
        assert res_off.json()["offline_fallback"] is True
        assert res_off.json()["stations"] == []
