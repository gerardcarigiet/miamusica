import os
import secrets
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Optional

_TEST_STORAGE = tempfile.mkdtemp(prefix="miamusica_ranking_pytest_")
os.environ.setdefault("STORAGE_DIR", _TEST_STORAGE)

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

import pytest
from sqlmodel import Session, SQLModel, create_engine

from app.models import Favorite, PlayEvent, Track, TrackDislike, TrackLike, User
from app.services.ranking_service import (
    ALGORITHM_VERSION,
    compute_user_library_ranking,
    is_skip_playback,
)


@pytest.fixture
def db_session():
    eng = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    SQLModel.metadata.create_all(eng)
    with Session(eng) as session:
        yield session


def _make_user(session: Session, username: str) -> User:
    u = User(username=username, hashed_password=f"hash-{secrets.token_hex(4)}", role="family")
    session.add(u)
    session.commit()
    session.refresh(u)
    return u


def _make_track(
    session: Session,
    title: str,
    artist: str = "Artist A",
    album: str = "Album",
    genre: str = "Pop",
    duration: float = 200.0,
    days_old: int = 30,
    bpm: Optional[float] = None,
    energy: Optional[float] = None,
    valence: Optional[float] = None,
    danceability: Optional[float] = None,
    camelot_key: Optional[str] = None,
    mood_label: Optional[str] = None,
    release_year: Optional[int] = None,
) -> Track:
    t = Track(
        title=title,
        artist=artist,
        album=album,
        genre=genre,
        duration=duration,
        file_path=f"/tmp/{title}.mp3",
        bpm=bpm,
        energy=energy,
        valence=valence,
        danceability=danceability,
        camelot_key=camelot_key,
        mood_label=mood_label,
        release_year=release_year,
        created_at=datetime.now(timezone.utc) - timedelta(days=days_old),
    )
    session.add(t)
    session.commit()
    session.refresh(t)
    return t


def test_skip_under_15s_penalizes_only_unliked_unfavorited(db_session: Session):
    user = _make_user(db_session, "alice")
    t_unliked = _make_track(db_session, "Skipped Unliked", artist="Art 1")
    t_liked = _make_track(db_session, "Skipped Liked", artist="Art 2")
    t_fav = _make_track(db_session, "Skipped Fav", artist="Art 3")
    t_neutral = _make_track(db_session, "Neutral", artist="Art 4", genre="Classical")

    db_session.add(TrackLike(user_id=user.id, track_id=t_liked.id))
    db_session.add(Favorite(user_id=user.id, track_id=t_fav.id))
    # Simulate <15s skips on all three
    for t in (t_unliked, t_liked, t_fav):
        db_session.add(
            PlayEvent(
                user_id=user.id,
                track_id=t.id,
                played_seconds=6.0,
                track_duration=200.0,
                completed=False,
                skipped=True,
                source="manual",
            )
        )
    db_session.commit()

    ranking = compute_user_library_ranking(db_session, user.id)
    scores = ranking["scores"]

    assert ranking["algorithm_version"] == ALGORITHM_VERSION

    # Unliked skipped track must have strictly negative score (< neutral 0.0)
    assert scores[str(t_unliked.id)] < 0.0
    assert scores[str(t_neutral.id)] == 0.0

    # Liked track keeps full +5.0 (no skip penalty)
    assert scores[str(t_liked.id)] >= 5.0

    # Favorited track automatically counts as liked (+10 fav + 5 like = +15) and gets no skip penalty
    assert scores[str(t_fav.id)] >= 15.0
    assert t_fav.id in ranking["liked_ids"]


def test_strict_user_isolation_between_family_members(db_session: Session):
    alice = _make_user(db_session, "alice")
    bob = _make_user(db_session, "bob")

    t1 = _make_track(db_session, "Track One", artist="Band 1", genre="Rock")
    t2 = _make_track(db_session, "Track Two", artist="Band 2", genre="Jazz")
    t3 = _make_track(db_session, "Track Three", artist="Band 3", genre="Pop")

    # Alice strongly interacts with all three tracks
    db_session.add(Favorite(user_id=alice.id, track_id=t1.id))
    db_session.add(TrackLike(user_id=alice.id, track_id=t1.id))
    db_session.add(TrackDislike(user_id=alice.id, track_id=t2.id))
    db_session.add(
        PlayEvent(
            user_id=alice.id,
            track_id=t3.id,
            played_seconds=5.0,
            track_duration=200.0,
            skipped=True,
        )
    )
    db_session.add(
        PlayEvent(
            user_id=alice.id,
            track_id=t1.id,
            played_seconds=195.0,
            track_duration=200.0,
            completed=True,
            skipped=False,
        )
    )
    db_session.commit()

    # Bob has zero interactions -> all scores must be identical (0.0), zero likes/dislikes/plays
    bob_ranking = compute_user_library_ranking(db_session, bob.id)
    assert bob_ranking["scores"][str(t1.id)] == 0.0
    assert bob_ranking["scores"][str(t2.id)] == 0.0
    assert bob_ranking["scores"][str(t3.id)] == 0.0
    assert bob_ranking["liked_ids"] == []
    assert bob_ranking["favorite_ids"] == []
    assert bob_ranking["disliked_ids"] == []
    assert bob_ranking["user_play_counts"] == {}

    # Alice sees her own personalized scores
    alice_ranking = compute_user_library_ranking(db_session, alice.id)
    assert alice_ranking["scores"][str(t1.id)] > 10.0
    assert alice_ranking["scores"][str(t2.id)] <= -25.0
    assert alice_ranking["scores"][str(t3.id)] < 0.0
    assert alice_ranking["user_play_counts"].get(str(t1.id)) == 1


def test_short_track_skip_threshold():
    # Normal track (200s): < 15s is skip, >= 15s is not skip
    assert is_skip_playback(14.9, 200.0, completed=False) is True
    assert is_skip_playback(15.0, 200.0, completed=False) is False

    # Short track (20s): < 10s (50%) is skip, >= 10s is not skip
    assert is_skip_playback(8.0, 20.0, completed=False) is True
    assert is_skip_playback(11.0, 20.0, completed=False) is False

    # Completed track is never a skip
    assert is_skip_playback(10.0, 10.0, completed=True) is False


def test_completion_decay_and_newness_boost(db_session: Session):
    user = _make_user(db_session, "clara")
    t_recent_completed = _make_track(db_session, "Recent Hit", artist="Art A", days_old=60)
    t_old_completed = _make_track(db_session, "Old Hit", artist="Art B", days_old=60)
    t_brand_new = _make_track(db_session, "Brand New", artist="Art C", days_old=1)

    now = datetime.now(timezone.utc)
    # Played 2 days ago (past 18h fatigue cooldown)
    db_session.add(
        PlayEvent(
            user_id=user.id,
            track_id=t_recent_completed.id,
            played_seconds=190.0,
            track_duration=200.0,
            completed=True,
            skipped=False,
            played_at=now - timedelta(days=2),
        )
    )
    # Played 90 days ago (two half-lives -> ~25% weight)
    db_session.add(
        PlayEvent(
            user_id=user.id,
            track_id=t_old_completed.id,
            played_seconds=190.0,
            track_duration=200.0,
            completed=True,
            skipped=False,
            played_at=now - timedelta(days=90),
        )
    )
    db_session.commit()

    ranking = compute_user_library_ranking(db_session, user.id, now=now)
    scores = ranking["scores"]

    assert scores[str(t_recent_completed.id)] > scores[str(t_old_completed.id)]
    assert scores[str(t_brand_new.id)] > 2.0
    assert str(t_brand_new.id) in ranking["reasons"]


def test_logarithmic_play_saturation_prevents_runaway_dominance(db_session: Session):
    user = _make_user(db_session, "david")
    t_one_play = _make_track(db_session, "One Play", artist="Art 1", genre="Rock", days_old=60)
    t_twenty_plays = _make_track(db_session, "Twenty Plays", artist="Art 2", genre="Jazz", days_old=60)

    now = datetime.now(timezone.utc)
    db_session.add(
        PlayEvent(
            user_id=user.id,
            track_id=t_one_play.id,
            played_seconds=200.0,
            track_duration=200.0,
            completed=True,
            played_at=now - timedelta(days=3),
        )
    )
    for i in range(20):
        db_session.add(
            PlayEvent(
                user_id=user.id,
                track_id=t_twenty_plays.id,
                played_seconds=200.0,
                track_duration=200.0,
                completed=True,
                played_at=now - timedelta(days=3, hours=i + 1),
            )
        )
    db_session.commit()

    ranking = compute_user_library_ranking(db_session, user.id, now=now)
    s1 = ranking["scores"][str(t_one_play.id)]
    s20 = ranking["scores"][str(t_twenty_plays.id)]

    # 20 plays should still beat 1 play, but stay strongly sublinear (< 4x, not 20x)
    assert s20 > s1
    assert s20 < s1 * 4.0


def test_rediscovery_boost_surfaces_long_unheard_favorites(db_session: Session):
    user = _make_user(db_session, "elena")
    t_recent_fav = _make_track(db_session, "Played Last Week", artist="Art 1", genre="Pop", days_old=120)
    t_nostalgia_fav = _make_track(db_session, "Unheard Classic", artist="Art 2", genre="Rock", days_old=120)

    db_session.add(Favorite(user_id=user.id, track_id=t_recent_fav.id))
    db_session.add(Favorite(user_id=user.id, track_id=t_nostalgia_fav.id))

    now = datetime.now(timezone.utc)
    # Both played once, one 10 days ago (no rediscovery yet), one 60 days ago (peak rediscovery)
    db_session.add(
        PlayEvent(
            user_id=user.id,
            track_id=t_recent_fav.id,
            played_seconds=200.0,
            track_duration=200.0,
            completed=True,
            played_at=now - timedelta(days=10),
        )
    )
    db_session.add(
        PlayEvent(
            user_id=user.id,
            track_id=t_nostalgia_fav.id,
            played_seconds=200.0,
            track_duration=200.0,
            completed=True,
            played_at=now - timedelta(days=60),
        )
    )
    db_session.commit()

    ranking = compute_user_library_ranking(db_session, user.id, now=now)
    assert "Lange nicht gehört" in ranking["reasons"].get(str(t_nostalgia_fav.id), "")
    # Nostalgia favorite gets a meaningful comeback boost even though its play decayed
    assert ranking["scores"][str(t_nostalgia_fav.id)] > 18.0


def test_audio_feature_taste_vector_ranks_sonically_similar_unplayed_tracks(db_session: Session):
    user = _make_user(db_session, "felix")
    # User loves upbeat, energetic dance tracks
    seed = _make_track(
        db_session,
        "Seed Dance",
        artist="Known DJ",
        genre="Electronic",
        bpm=126.0,
        energy=0.88,
        valence=0.82,
        danceability=0.90,
        release_year=2022,
        days_old=60,
    )
    # Two unplayed tracks with unknown artists & different genres
    t_match = _make_track(
        db_session,
        "Sonic Match",
        artist="Unknown New Artist 1",
        genre="Indie",
        bpm=124.0,
        energy=0.85,
        valence=0.80,
        danceability=0.86,
        release_year=2021,
        days_old=60,
    )
    t_mismatch = _make_track(
        db_session,
        "Slow Ballad",
        artist="Unknown New Artist 2",
        genre="Classical",
        bpm=65.0,
        energy=0.12,
        valence=0.18,
        danceability=0.20,
        release_year=1972,
        days_old=60,
    )

    db_session.add(Favorite(user_id=user.id, track_id=seed.id))
    db_session.commit()

    ranking = compute_user_library_ranking(db_session, user.id)
    scores = ranking["scores"]

    assert scores[str(t_match.id)] > scores[str(t_mismatch.id)] + 1.0


def test_short_term_session_intent_and_camelot_harmony(db_session: Session):
    user = _make_user(db_session, "greta")
    now = datetime.now(timezone.utc)

    t_just_played = _make_track(
        db_session,
        "Just Played Chill",
        artist="Chill Artist",
        genre="Lo-Fi",
        mood_label="Chill",
        bpm=82.0,
        energy=0.25,
        valence=0.40,
        danceability=0.45,
        camelot_key="8A",
        days_old=60,
    )
    t_session_fit = _make_track(
        db_session,
        "Harmonic Chill Next",
        artist="Other Chill Artist",
        genre="Lo-Fi",
        mood_label="Chill",
        bpm=84.0,
        energy=0.28,
        valence=0.42,
        danceability=0.48,
        camelot_key="8B",  # Relative major -> compatible on Camelot wheel
        days_old=60,
    )
    t_session_clash = _make_track(
        db_session,
        "Hard Metal Clash",
        artist="Metal Band",
        genre="Metal",
        mood_label="Aggressive",
        bpm=172.0,
        energy=0.96,
        valence=0.15,
        danceability=0.20,
        camelot_key="2B",
        days_old=60,
    )

    db_session.add(
        PlayEvent(
            user_id=user.id,
            track_id=t_just_played.id,
            played_seconds=195.0,
            track_duration=200.0,
            completed=True,
            played_at=now - timedelta(minutes=8),
        )
    )
    db_session.commit()

    ranking = compute_user_library_ranking(db_session, user.id, now=now)
    scores = ranking["scores"]

    assert scores[str(t_session_fit.id)] > scores[str(t_session_clash.id)] + 2.0
    assert ranking["reasons"].get(str(t_session_fit.id)) == "Passt zu deiner Session"


def test_circadian_time_of_day_context_adapts_ranking(db_session: Session):
    user = _make_user(db_session, "hanna")
    t_morning = _make_track(
        db_session,
        "Morning Acoustic",
        artist="Sunrise Trio",
        genre="Acoustic",
        bpm=92.0,
        energy=0.35,
        valence=0.72,
        days_old=90,
    )
    t_evening = _make_track(
        db_session,
        "Midnight Synth",
        artist="Neon Drive",
        genre="Synthwave",
        bpm=118.0,
        energy=0.82,
        valence=0.45,
        days_old=90,
    )

    # Record 4 morning plays (08:00 UTC) and 4 evening plays (21:00 UTC) over the last 2 weeks
    base_day = datetime(2026, 12, 1, 0, 0, tzinfo=timezone.utc)
    for d in (2, 4, 6, 8):
        db_session.add(
            PlayEvent(
                user_id=user.id,
                track_id=t_morning.id,
                played_seconds=200.0,
                track_duration=200.0,
                completed=True,
                played_at=base_day + timedelta(days=d, hours=8),
            )
        )
        db_session.add(
            PlayEvent(
                user_id=user.id,
                track_id=t_evening.id,
                played_seconds=200.0,
                track_duration=200.0,
                completed=True,
                played_at=base_day + timedelta(days=d, hours=21),
            )
        )
    db_session.commit()

    morning_now = datetime(2026, 12, 13, 8, 15, tzinfo=timezone.utc)
    evening_now = datetime(2026, 12, 13, 21, 15, tzinfo=timezone.utc)

    morning_rank = compute_user_library_ranking(db_session, user.id, now=morning_now, tz_offset_minutes=0)
    evening_rank = compute_user_library_ranking(db_session, user.id, now=evening_now, tz_offset_minutes=0)

    assert morning_rank["scores"][str(t_morning.id)] > morning_rank["scores"][str(t_evening.id)]
    assert evening_rank["scores"][str(t_evening.id)] > evening_rank["scores"][str(t_morning.id)]


def test_mmr_diversity_prevents_artist_monopolization(db_session: Session):
    user = _make_user(db_session, "ivan")
    same_artist_tracks = [
        _make_track(
            db_session,
            f"Same Artist {i}",
            artist="Dominant Band",
            album="Same Album",
            genre="Rock",
            days_old=60,
        )
        for i in range(5)
    ]
    other_tracks = [
        _make_track(
            db_session,
            f"Diverse Track {i}",
            artist=f"Other Band {i}",
            album=f"Other Album {i}",
            genre="Jazz" if i % 2 == 0 else "Indie",
            days_old=60,
        )
        for i in range(3)
    ]

    for t in same_artist_tracks:
        db_session.add(Favorite(user_id=user.id, track_id=t.id))
    for t in other_tracks:
        db_session.add(TrackLike(user_id=user.id, track_id=t.id))
    db_session.commit()

    ranking = compute_user_library_ranking(db_session, user.id)
    ordered_ids = ranking["ordered_ids"]
    same_ids = {t.id for t in same_artist_tracks}

    # Hard cap: never more than 2 consecutive tracks from the same artist while others exist
    consecutive = 0
    for tid in ordered_ids[:6]:
        if tid in same_ids:
            consecutive += 1
            assert consecutive <= 2
        else:
            consecutive = 0
