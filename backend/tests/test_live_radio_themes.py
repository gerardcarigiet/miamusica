import json
import os
import secrets
import sys
import tempfile
from pathlib import Path

_TEST_STORAGE = tempfile.mkdtemp(prefix="miamusica_radio_theme_pytest_")
os.environ.setdefault("STORAGE_DIR", _TEST_STORAGE)

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from sqlmodel import Session

from app.database import engine, init_db
from app.models import CustomRadioStation, Family, Track
from app.services.live_radio_service import StationSchedule


def _make_dummy_audio(name: str) -> str:
    p = Path(_TEST_STORAGE) / f"{name}.mp3"
    p.write_bytes(b"ID3dummy")
    return str(p)


def test_christmas_station_never_leaks_unrelated_tracks():
    init_db()
    with Session(engine) as session:
        fam = Family(name="Xmas Family", slug=f"xmas-{secrets.token_hex(3)}")
        session.add(fam)
        session.commit()
        session.refresh(fam)

        xmas_seeds = [
            Track(family_id=fam.id, title="Silent Night", artist="Choir", album="Christmas Classics", genre="Pop", bpm=90, energy=0.4, valence=0.6, duration=180, file_path=_make_dummy_audio("x1")),
            Track(family_id=fam.id, title="Last Christmas", artist="Wham!", album="Music from the Edge", genre="Pop", bpm=108, energy=0.6, valence=0.7, duration=200, file_path=_make_dummy_audio("x2")),
            Track(family_id=fam.id, title="Stille Nacht", artist="Sänger", album="Weihnachten", genre="Pop", bpm=85, energy=0.3, valence=0.5, duration=190, file_path=_make_dummy_audio("x3")),
            Track(family_id=fam.id, title="Christmas Truce", artist="Vanaze", album="Joyeux Noel", genre="Pop", bpm=100, energy=0.5, valence=0.5, duration=210, file_path=_make_dummy_audio("x4")),
        ]
        extra_xmas = Track(family_id=fam.id, title="Jingle Bell Rock", artist="Bobby Helms", album="Holiday Hits", genre="Pop", bpm=115, energy=0.7, valence=0.8, duration=150, file_path=_make_dummy_audio("x5"))
        non_xmas = [
            Track(family_id=fam.id, title="With A Little Help From My Friends", artist="Joe Cocker", album="Woodstock", genre="Pop", bpm=100, energy=0.5, valence=0.6, duration=200, file_path=_make_dummy_audio("n1")),
            Track(family_id=fam.id, title="Hotel California", artist="Eagles", album="Hotel California", genre="Pop", bpm=95, energy=0.5, valence=0.5, duration=220, file_path=_make_dummy_audio("n2")),
            Track(family_id=fam.id, title="Wonderwall", artist="Oasis", album="Morning Glory", genre="Pop", bpm=90, energy=0.5, valence=0.5, duration=210, file_path=_make_dummy_audio("n3")),
        ]
        session.add_all(xmas_seeds + [extra_xmas] + non_xmas)
        session.commit()
        for t in xmas_seeds + [extra_xmas] + non_xmas:
            session.refresh(t)

        from app.models import User
        owner = User(family_id=fam.id, username=f"xmas_u_{secrets.token_hex(3)}", hashed_password="x", role="admin")
        session.add(owner)
        session.commit()
        session.refresh(owner)

        station = CustomRadioStation(
            family_id=fam.id,
            name="PR: Christmas",
            description="",
            seed_track_ids_json=json.dumps([t.id for t in xmas_seeds]),
            theme_keywords="",
            theme_strict=False,  # Even with strict=False, Christmas station must stay on-theme!
            variety=0.5,
            stream_token=secrets.token_hex(8),
            created_by_user_id=owner.id,
        )
        session.add(station)
        session.commit()
        session.refresh(station)

        non_xmas_ids = {t.id for t in non_xmas}
        sched = StationSchedule(station.id)
        sched.ensure_scheduled(station, min_ahead_sec=3600.0)

        scheduled_ids = [s.track_id for s in sched.slots]
        assert len(scheduled_ids) >= 10
        assert all(tid not in non_xmas_ids for tid in scheduled_ids), (
            f"Non-Christmas tracks leaked into PR: Christmas: {[s.title for s in sched.slots]}"
        )


def test_romontsch_station_stays_on_theme():
    init_db()
    with Session(engine) as session:
        fam = Family(name="Romontsch Family", slug=f"rm-{secrets.token_hex(3)}")
        session.add(fam)
        session.commit()
        session.refresh(fam)

        rm_seeds = [
            Track(family_id=fam.id, title="La sera sper il lag", artist="ma8rch", album="Surselva", genre="Folk", bpm=92, duration=180, file_path=_make_dummy_audio("r1")),
            Track(family_id=fam.id, title="Vallada Live", artist="Pascal Gamboni", album="Grischun", genre="Folk", bpm=96, duration=190, file_path=_make_dummy_audio("r2")),
            Track(family_id=fam.id, title="Canzun Rumantscha", artist="Bibi Vaplan", album="Engadin", genre="Folk", bpm=94, duration=175, file_path=_make_dummy_audio("r3")),
        ]
        unrelated = Track(family_id=fam.id, title="Random Pop Hit", artist="Generic Star", album="Charts", genre="Folk", bpm=94, duration=180, file_path=_make_dummy_audio("u1"))
        session.add_all(rm_seeds + [unrelated])
        session.commit()
        for t in rm_seeds + [unrelated]:
            session.refresh(t)

        from app.models import User
        owner = User(family_id=fam.id, username=f"rm_u_{secrets.token_hex(3)}", hashed_password="x", role="admin")
        session.add(owner)
        session.commit()
        session.refresh(owner)

        station = CustomRadioStation(
            family_id=fam.id,
            name="PR: Romontsch",
            seed_track_ids_json=json.dumps([t.id for t in rm_seeds]),
            theme_keywords="",
            theme_strict=False,
            variety=0.5,
            stream_token=secrets.token_hex(8),
            created_by_user_id=owner.id,
        )
        session.add(station)
        session.commit()
        session.refresh(station)

        sched = StationSchedule(station.id)
        sched.ensure_scheduled(station, min_ahead_sec=2400.0)
        assert all(s.track_id != unrelated.id for s in sched.slots)
