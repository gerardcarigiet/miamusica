import os
import secrets
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import MagicMock, patch

# Isolate test database & storage BEFORE importing app modules
_TEST_STORAGE = tempfile.mkdtemp(prefix="miamusica_recs_pytest_")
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
    Favorite,
    PlayEvent,
    RecommendationImpression,
    Track,
    User,
)
from app.routers.recommendations import _norm_title

_REC_USER = f"recuser_{secrets.token_hex(4)}"


@pytest.fixture(scope="module")
def client():
    init_db()
    with Session(engine) as session:
        user = session.exec(select(User).where(User.username == _REC_USER)).first()
        if user is None:
            user = User(
                username=_REC_USER,
                hashed_password=get_password_hash("RecTestPass123!"),
                role="family",
            )
            session.add(user)
            session.commit()
    token = create_access_token({"sub": _REC_USER})
    with TestClient(app) as c:
        c.cookies.set("access_token", token)
        yield c


def _clear_recs_state():
    from app.models import (
        FamilyTip,
        PartyQueueItem,
        PlaylistItem,
        RecommendationFeedback,
        TrackDislike,
        TrackLike,
        TrackMemory,
    )
    with Session(engine) as session:
        for model in (
            RecommendationImpression,
            RecommendationFeedback,
            TrackDislike,
            TrackLike,
            PlayEvent,
            Favorite,
            PlaylistItem,
            PartyQueueItem,
            TrackMemory,
            FamilyTip,
            Track,
        ):
            for row in session.exec(select(model)).all():
                session.delete(row)
            session.flush()
        session.commit()


def _get_admin_id() -> int:
    with Session(engine) as session:
        user = session.exec(select(User).where(User.username == _REC_USER)).first()
        assert user is not None and user.id is not None
        return user.id


def test_norm_title_strips_edition_suffixes():
    assert _norm_title("Bohemian Rhapsody - Remastered 2011") == "bohemian rhapsody"
    assert _norm_title("Bohemian Rhapsody (2011 Remaster)") == "bohemian rhapsody"
    assert _norm_title("Yellow - Radio Edit") == "yellow"
    assert _norm_title("Fix You - Live in Buenos Aires") == "fix you"
    assert _norm_title("Clocks - Acoustic Version") == "clocks"


def test_library_play_cooldown_and_impression_cooldown(client: TestClient):
    _clear_recs_state()
    user_id = _get_admin_id()
    now = datetime.now(timezone.utc)

    with Session(engine) as session:
        # Create 25 distinct tracks
        tracks = []
        for i in range(25):
            t = Track(
                title=f"Song {i}",
                artist=f"Artist {i}",
                album=f"Album {i}",
                genre="Rock",
                file_path=f"/tmp/song_{i}.mp3",
            )
            session.add(t)
            tracks.append(t)
        session.commit()
        for t in tracks:
            session.refresh(t)

        # Mark first 5 tracks as recently played (3 days ago -> within 14d cooldown)
        recent_ids = {tracks[i].id for i in range(5)}
        for tid in recent_ids:
            session.add(
                PlayEvent(
                    user_id=user_id,
                    track_id=tid,
                    played_at=now - timedelta(days=3),
                    skipped=False,
                )
            )

        # Mark track 5 as played 20 days ago (outside 14d cooldown, inside 30d gem quiet window)
        mid_id = tracks[5].id
        session.add(
            PlayEvent(
                user_id=user_id,
                track_id=mid_id,
                played_at=now - timedelta(days=20),
                skipped=False,
            )
        )
        session.commit()

    # First call: 10 fresh tracks, none of them in recent_ids (played 3 days ago)
    r1 = client.get("/api/recommendations?mode=library")
    assert r1.status_code == 200
    items1 = r1.json()
    assert len(items1) == 10
    ids1 = {it["track_id"] for it in items1}
    assert ids1.isdisjoint(recent_ids), "Recently played tracks (<14d) must not be recommended when fresh tracks exist"

    # If mid_id (played 20 days ago) appeared, it must NOT be tagged as "Vergessener Schatz" (<30d quiet)
    for it in items1:
        if it["track_id"] == mid_id:
            assert "Vergessener Schatz" not in it["reason"]

    # Second call immediately after ("Neu mischen"): 10 completely different tracks due to 7d impression cooldown
    r2 = client.get("/api/recommendations?mode=library")
    assert r2.status_code == 200
    items2 = r2.json()
    assert len(items2) == 10
    ids2 = {it["track_id"] for it in items2}
    assert ids2.isdisjoint(recent_ids)
    assert ids2.isdisjoint(ids1), "Tracks shown just now must not repeat while fresh candidates remain"

    # Third call: all 20 non-recent tracks have now been shown -> graceful fallback to oldest-shown (ids1), still avoiding recent_ids
    # Age ids1 impressions slightly so ids1 are strictly older than ids2
    with Session(engine) as session:
        imps = session.exec(
            select(RecommendationImpression).where(
                RecommendationImpression.user_id == user_id,
                RecommendationImpression.source == "library",
            )
        ).all()
        for imp in imps:
            if imp.track_id in ids1:
                imp.shown_at = now - timedelta(days=2)
                session.add(imp)
        session.commit()

    r3 = client.get("/api/recommendations?mode=library")
    assert r3.status_code == 200
    items3 = r3.json()
    assert len(items3) == 10
    ids3 = {it["track_id"] for it in items3}
    assert ids3.isdisjoint(recent_ids), "Fallback A should still avoid recently played tracks"
    assert ids3 == ids1, "Fallback A should surface the oldest-shown tracks first"

    # DELETE /api/recommendations/feedback clears impressions too
    reset_res = client.delete("/api/recommendations/feedback")
    assert reset_res.status_code == 200
    with Session(engine) as session:
        remaining_imps = session.exec(
            select(RecommendationImpression).where(RecommendationImpression.user_id == user_id)
        ).all()
        assert len(remaining_imps) == 0


def test_library_recommendations_use_audio_taste_and_rotate_without_genres(client: TestClient):
    """Simulates a freshly bulk-imported library with 0 genres and analyzed BPM/energy/valence."""
    from app.models import TrackDislike
    _clear_recs_state()
    user_id = _get_admin_id()
    now = datetime.now(timezone.utc)

    with Session(engine) as session:
        # 5 chill favorites (low energy, low-mid valence, slow BPM)
        for i in range(5):
            fav_t = Track(
                title=f"Chill Fav {i}",
                artist=f"Chill Artist {i}",
                genre=None,
                energy=0.25,
                valence=0.35,
                bpm=82.0,
                file_path=f"/tmp/cf_{i}.mp3",
                created_at=now - timedelta(days=2),
            )
            session.add(fav_t)
            session.flush()
            session.add(Favorite(user_id=user_id, track_id=fav_t.id))

        # 5 aggressive disliked tracks
        for i in range(5):
            dis_t = Track(
                title=f"Hard Dislike {i}",
                artist=f"Metal Artist {i}",
                genre=None,
                energy=0.95,
                valence=0.90,
                bpm=175.0,
                file_path=f"/tmp/hd_{i}.mp3",
                created_at=now - timedelta(days=2),
            )
            session.add(dis_t)
            session.flush()
            session.add(TrackDislike(user_id=user_id, track_id=dis_t.id))

        # 20 unplayed chill candidates + 20 unplayed aggressive candidates (all imported 2 days ago!)
        chill_ids = set()
        for i in range(20):
            c = Track(
                title=f"Chill Cand {i}",
                artist=f"Soft Band {i}",
                genre=None,
                energy=0.28,
                valence=0.36,
                bpm=85.0,
                file_path=f"/tmp/cc_{i}.mp3",
                created_at=now - timedelta(days=3),
            )
            session.add(c)
            session.flush()
            chill_ids.add(c.id)

        for i in range(20):
            h = Track(
                title=f"Hard Cand {i}",
                artist=f"Loud Band {i}",
                genre=None,
                energy=0.94,
                valence=0.88,
                bpm=172.0,
                file_path=f"/tmp/hc_{i}.mp3",
                created_at=now - timedelta(days=3),
            )
            session.add(h)
        session.commit()

    import random
    rng_state = random.getstate()
    random.seed(42)
    try:
        r1 = client.get("/api/recommendations?mode=library")
        assert r1.status_code == 200
        items1 = r1.json()
        assert len(items1) == 10
        # Must NOT fall back to "⭐ Einer deiner Klassiker" for unplayed tracks
        assert all("Einer deiner Klassiker" not in it["reason"] for it in items1)
        # Majority of picks should align with the user's chill audio taste
        chill_hits = sum(1 for it in items1 if it["track_id"] in chill_ids)
        assert chill_hits >= 5, f"Expected audio-taste alignment (>=5/10 chill), got {chill_hits}/10"

        # Refresh rotates to 10 completely different tracks
        r2 = client.get("/api/recommendations?mode=library")
        assert r2.status_code == 200
        ids1 = {it["track_id"] for it in items1}
        ids2 = {it["track_id"] for it in r2.json()}
        assert ids1.isdisjoint(ids2)
    finally:
        random.setstate(rng_state)


def test_external_recommendations_edition_dedupe_and_impression_cooldown(client: TestClient):
    _clear_recs_state()
    user_id = _get_admin_id()

    with Session(engine) as session:
        owned = Track(
            title="Bohemian Rhapsody",
            artist="Queen",
            album="A Night at the Opera",
            genre="Rock",
            file_path="/tmp/bohemian.mp3",
        )
        session.add(owned)
        session.commit()
        session.refresh(owned)
        session.add(Favorite(user_id=user_id, track_id=owned.id))
        session.commit()

    fake_itunes_results = [
        {"trackName": "Bohemian Rhapsody - Remastered 2011", "artistName": "Queen", "collectionName": "Greatest Hits"},
        {"trackName": "Don't Stop Me Now", "artistName": "Queen", "collectionName": "Jazz"},
        {"trackName": "Somebody to Love", "artistName": "Queen", "collectionName": "A Day at the Races"},
        {"trackName": "Killer Queen", "artistName": "Queen", "collectionName": "Sheer Heart Attack"},
        {"trackName": "Radio Ga Ga", "artistName": "Queen", "collectionName": "The Works"},
        {"trackName": "Under Pressure", "artistName": "Queen", "collectionName": "Hot Space"},
        {"trackName": "I Want to Break Free", "artistName": "Queen", "collectionName": "The Works"},
    ]

    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {"results": fake_itunes_results}

    with patch("app.routers.recommendations.requests.get", return_value=mock_resp):
        r1 = client.get("/api/recommendations?mode=external")
        assert r1.status_code == 200
        titles1 = {it["title"] for it in r1.json()}
        assert len(titles1) == 3
        assert "Bohemian Rhapsody - Remastered 2011" not in titles1

        # Second call: should pick the OTHER 3 unshown songs (no repeats!)
        r2 = client.get("/api/recommendations?mode=external")
        assert r2.status_code == 200
        titles2 = {it["title"] for it in r2.json()}
        assert len(titles2) == 3
        assert "Bohemian Rhapsody - Remastered 2011" not in titles2
        assert titles2.isdisjoint(titles1), f"External recs repeated recently shown songs: {titles1} vs {titles2}"


def test_feedback_decay_two_dislike_threshold_undo_and_artist_clear(client: TestClient):
    from app.models import RecommendationFeedback, TrackDislike
    from app.services.taste_service import compute_feedback_decay

    # Verify 90-day half-life decay curve
    now = datetime.now(timezone.utc)
    assert abs(compute_feedback_decay(now, now) - 1.0) < 0.01
    assert abs(compute_feedback_decay(now - timedelta(days=90), now) - 0.5) < 0.02
    assert abs(compute_feedback_decay(now - timedelta(days=180), now) - 0.25) < 0.02

    # Clean slate for this user
    client.delete("/api/recommendations/feedback")

    # 1 single dislike must NOT mute the artist
    r1 = client.post(
        "/api/recommendations/feedback",
        json={"source": "external", "artist": "Coldplay", "title": "Song A", "action": "dislike"},
    )
    assert r1.status_code == 200
    fb_id_1 = r1.json()["id"]
    assert isinstance(fb_id_1, int)

    s1 = client.get("/api/recommendations/feedback/summary").json()
    assert [a["artist"] for a in s1["muted_artists"]] == []

    # 2nd dislike on same artist -> now muted!
    r2 = client.post(
        "/api/recommendations/feedback",
        json={"source": "external", "artist": "Coldplay", "title": "Song B", "action": "dislike"},
    )
    assert r2.status_code == 200
    fb_id_2 = r2.json()["id"]

    s2 = client.get("/api/recommendations/feedback/summary").json()
    assert [a["artist"] for a in s2["muted_artists"]] == ["Coldplay"]

    # Undo 2nd dislike -> artist is unmuted again!
    u2 = client.delete(f"/api/recommendations/feedback/{fb_id_2}")
    assert u2.status_code == 200
    s3 = client.get("/api/recommendations/feedback/summary").json()
    assert [a["artist"] for a in s3["muted_artists"]] == []

    # Boost another artist & then remove via artist clear endpoint
    r_like = client.post(
        "/api/recommendations/feedback",
        json={"source": "external", "artist": "Daft Punk", "title": "Get Lucky", "action": "like"},
    )
    assert r_like.status_code == 200
    s4 = client.get("/api/recommendations/feedback/summary").json()
    assert "Daft Punk" in [a["artist"] for a in s4["boosted_artists"]]

    clr = client.delete("/api/recommendations/feedback/artist/Daft%20Punk")
    assert clr.status_code == 200
    assert clr.json()["removed"] >= 1
    s5 = client.get("/api/recommendations/feedback/summary").json()
    assert "Daft Punk" not in [a["artist"] for a in s5["boosted_artists"]]

    # Verify undo_track_dislike removes TrackDislike too
    user_id = _get_admin_id()
    with Session(engine) as session:
        t = Track(title="Undo Song", artist="Test Band", album="A", file_path="u.mp3", duration=180.0)
        session.add(t)
        session.commit()
        session.refresh(t)
        tid = t.id
        session.add(TrackDislike(user_id=user_id, track_id=tid))
        session.commit()

    r_dis = client.post(
        "/api/recommendations/feedback",
        json={"source": "library", "track_id": tid, "artist": "Test Band", "title": "Undo Song", "action": "dislike"},
    )
    fb_dis_id = r_dis.json()["id"]
    client.delete(f"/api/recommendations/feedback/{fb_dis_id}?undo_track_dislike=true")

    with Session(engine) as session:
        remaining = session.exec(
            select(TrackDislike).where(TrackDislike.user_id == user_id, TrackDislike.track_id == tid)
        ).first()
        assert remaining is None

