import os
import random
import secrets
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

_TEST_STORAGE = tempfile.mkdtemp(prefix="miamusica_radio_flow_pytest_")
os.environ.setdefault("STORAGE_DIR", _TEST_STORAGE)

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session

from app.auth import create_access_token, get_password_hash
from app.database import engine, init_db
from app.main import app
from app.models import Family, Favorite, PlayEvent, Track, TrackLike, User
from app.services.radio_flow_service import (
    analyze_session_skips,
    bpm_compatibility,
    build_personal_radio_batch,
    camelot_compatibility,
    compute_daypart_profile,
    detect_taste_clusters,
    sequence_tracks_for_radio,
    transition_score,
)
from app.services.taste_service import build_user_taste_profile


def _make_track(
    tid: int,
    title: str,
    artist: str,
    genre: str,
    bpm: float,
    energy: float,
    valence: float = 0.55,
    camelot: str = "8A",
    lufs: float = -12.0,
    album: str = "Album",
) -> Track:
    return Track(
        id=tid,
        family_id=1,
        title=title,
        artist=artist,
        album=album,
        genre=genre,
        duration=210.0,
        file_path=f"/tmp/track_{tid}.mp3",
        bpm=bpm,
        energy=energy,
        valence=valence,
        camelot_key=camelot,
        loudness_lufs=lufs,
    )


def test_transition_score_rewards_harmony_and_penalizes_clash():
    rock_a = _make_track(1, "A", "Band A", "Classic Rock", bpm=122, energy=0.78, camelot="8A", lufs=-10.0)
    rock_b = _make_track(2, "B", "Band B", "Rock", bpm=124, energy=0.74, camelot="9A", lufs=-10.5)
    classical_quiet = _make_track(3, "C", "Orchester", "Classical", bpm=72, energy=0.18, camelot="2B", lufs=-22.0)

    smooth = transition_score(rock_a, rock_b)
    jarring = transition_score(rock_a, classical_quiet)
    assert smooth > jarring + 2.0
    assert bpm_compatibility(120, 122) == 1.0
    assert bpm_compatibility(120, 60) == 1.0  # half-time match
    assert camelot_compatibility("8A", "8B") == 0.85


def test_sequencer_enforces_sandwich_rule_and_artist_gap():
    tracks = [
        _make_track(1, "Fav 1", "Queen", "Rock", 120, 0.72, camelot="8A", album="A1"),
        _make_track(2, "Fav 2", "Queen", "Rock", 122, 0.75, camelot="8A", album="A2"),
        _make_track(3, "Fav 3", "U2", "Rock", 118, 0.68, camelot="9A", album="A3"),
        _make_track(4, "Fav 4", "Coldplay", "Pop", 115, 0.62, camelot="9A", album="A4"),
        _make_track(5, "Fav 5", "Dire Straits", "Classic Rock", 116, 0.65, camelot="8A", album="A5"),
        _make_track(6, "Fav 6", "Fleetwood Mac", "Classic Rock", 119, 0.64, camelot="8B", album="A6"),
        _make_track(7, "Disc 1", "New Band 1", "Rock", 121, 0.70, camelot="8A", album="D1"),
        _make_track(8, "Disc 2", "New Band 2", "Rock", 120, 0.71, camelot="8A", album="D2"),
        _make_track(9, "Disc 3", "New Band 3", "Rock", 118, 0.66, camelot="9A", album="D3"),
    ]
    discovery_ids = {7, 8, 9}
    ordered = sequence_tracks_for_radio(
        tracks=tracks,
        pacing="wave",
        artist_gap=4,
        discovery_ids=discovery_ids,
        enforce_sandwich=True,
        rng=random.Random(42),
    )

    assert len(ordered) == len(tracks)
    # Opener must be a familiar track, never a discovery
    assert ordered[0].id not in discovery_ids
    # Sandwich rule: never two discovery tracks back-to-back
    for i in range(len(ordered) - 1):
        assert not (ordered[i].id in discovery_ids and ordered[i + 1].id in discovery_ids)
    # Same artist ("Queen") should not sit back-to-back
    queen_positions = [i for i, t in enumerate(ordered) if t.artist == "Queen"]
    assert abs(queen_positions[1] - queen_positions[0]) >= 3


def test_reactive_skip_steering_detects_calm_skips_and_genre_skips():
    calm1 = _make_track(10, "Slow 1", "Artist X", "Jazz", 75, 0.28)
    calm2 = _make_track(11, "Slow 2", "Artist Y", "Jazz", 80, 0.34)
    res = analyze_session_skips([calm1, calm2])
    assert res["energy_delta"] > 0.10
    assert "jazz_soul" in res["damped_families"]
    assert res["note"] is not None

    explicit = analyze_session_skips([], explicit_steer="calmer")
    assert explicit["energy_delta"] < -0.15
    assert "Ruhiger" in (explicit["note"] or "")


def test_daypart_blends_personal_history():
    default_dp = compute_daypart_profile(local_hour=23, is_weekend=False)
    assert default_dp["id"] == "late_night"
    assert default_dp["target_energy"] < 0.45
    assert default_dp["learned_from_user"] is False

    learned_dp = compute_daypart_profile(local_hour=23, is_weekend=False, personal_hour_energy=0.75)
    assert learned_dp["learned_from_user"] is True
    assert learned_dp["target_energy"] > default_dp["target_energy"] + 0.15


def test_multi_cluster_and_personal_radio_hot_clock():
    init_db()
    with Session(engine) as session:
        fam = Family(name="FlowTestFam", slug=f"flowtest-{secrets.token_hex(3)}")
        session.add(fam)
        session.commit()
        session.refresh(fam)

        user = User(
            username=f"flowuser_{secrets.token_hex(4)}",
            hashed_password=get_password_hash("FlowPass123!"),
            role="family",
            family_id=fam.id,
        )
        session.add(user)
        session.commit()
        session.refresh(user)

        # Dual taste: Calm Jazz + Driving Rock, plus Comebacks and Discoveries
        specs = [
            # Calm Jazz favorites
            ("Blue in Green", "Miles Davis", "Jazz", 76, 0.26, "5A"),
            ("Autumn Leaves", "Bill Evans", "Jazz", 82, 0.30, "5A"),
            ("Take Five", "Dave Brubeck", "Jazz", 90, 0.36, "6A"),
            # Driving Rock favorites
            ("Highway to Hell", "AC/DC", "Classic Rock", 128, 0.86, "8A"),
            ("Start Me Up", "Rolling Stones", "Classic Rock", 124, 0.82, "8A"),
            ("Born to Run", "Bruce Springsteen", "Rock", 132, 0.84, "9A"),
            # Comeback tracks (loved, played 45 days ago)
            ("Sultans of Swing", "Dire Straits", "Classic Rock", 120, 0.72, "8A"),
            ("Hotel California", "Eagles", "Classic Rock", 114, 0.65, "9A"),
            ("Moondance", "Van Morrison", "Jazz", 108, 0.45, "6A"),
            # Discoveries (never played)
            ("Hidden Gem 1", "Indie Band 1", "Rock", 122, 0.74, "8A"),
            ("Hidden Gem 2", "Indie Band 2", "Classic Rock", 125, 0.76, "9A"),
            ("Hidden Gem 3", "Indie Band 3", "Jazz", 84, 0.32, "5A"),
            ("Hidden Gem 4", "Indie Band 4", "Pop", 116, 0.60, "8B"),
            ("Hidden Gem 5", "Indie Band 5", "Rock", 126, 0.78, "8A"),
        ]
        created: list[Track] = []
        for idx, (title, artist, genre, bpm, energy, cam) in enumerate(specs):
            t = Track(
                family_id=fam.id,
                title=title,
                artist=artist,
                album=f"Album {idx}",
                genre=genre,
                duration=210.0,
                file_path=f"/tmp/flow_{idx}.mp3",
                bpm=bpm,
                energy=energy,
                valence=0.58,
                camelot_key=cam,
            )
            session.add(t)
            created.append(t)
        session.commit()
        for t in created:
            session.refresh(t)

        # Favorites on first 6 tracks
        for t in created[:6]:
            session.add(Favorite(user_id=user.id, track_id=t.id))
            session.add(TrackLike(user_id=user.id, track_id=t.id))

        # Comeback plays 45 days ago on tracks 6..8
        old_ts = datetime.now(timezone.utc) - timedelta(days=45)
        for t in created[6:9]:
            session.add(TrackLike(user_id=user.id, track_id=t.id))
            session.add(PlayEvent(user_id=user.id, track_id=t.id, played_at=old_ts, skipped=False, completed=True))
        session.commit()

        profile = build_user_taste_profile(session, user, created)
        clusters = detect_taste_clusters(created, profile, max_clusters=4)
        # Must split into at least 2 distinct clusters (Jazz calm vs Rock drive)
        assert len(clusters) >= 2
        fams = {c.family for c in clusters}
        assert "jazz_soul" in fams
        assert "rock" in fams

        batch = build_personal_radio_batch(
            session=session,
            current_user=user,
            limit=12,
            discovery_level=0.35,
            tz_offset_minutes=-60,
        )
        assert len(batch["tracks"]) == 12
        assert batch["clock_ratio"]["anchor"] >= 1
        assert batch["clock_ratio"]["comeback"] >= 1
        assert batch["clock_ratio"]["discovery"] >= 1

        # Verify sandwich rule on returned items
        roles = [it["role"] for it in batch["items"]]
        assert roles[0] != "discovery"
        for i in range(len(roles) - 1):
            assert not (roles[i] == "discovery" and roles[i + 1] == "discovery")

        # Verify API endpoint with live skip-steering
        client = TestClient(app)
        token = create_access_token({"sub": user.username})
        headers = {"Authorization": f"Bearer {token}"}
        calm_ids = f"{created[0].id},{created[1].id}"
        resp = client.get(
            f"/api/extras/personal-radio?limit=10&discovery=0.3&skipped_ids={calm_ids}",
            headers=headers,
        )
        assert resp.status_code == 200
        data = resp.json()
        assert len(data["tracks"]) == 10
        assert data["steer_note"] is not None
        assert "Drive" in data["steer_note"]
        assert len(data["clusters"]) >= 2
        assert data["daypart"]["id"] in ("morning", "daytime", "evening", "late_night")
