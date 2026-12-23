import io
import os
import secrets
import sys
import tempfile
from pathlib import Path
from unittest.mock import patch

# Isolate test database & storage BEFORE importing app modules
_TEST_STORAGE = tempfile.mkdtemp(prefix="miamusica_cd_meta_pytest_")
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
from app.models import Family, User

_CD_USER = f"cdmeta_{secrets.token_hex(4)}"

# Minimal valid-header MP3 frame (MPEG1 Layer3 sync word + padding)
_FAKE_MP3 = b"ID3\x03\x00\x00\x00\x00\x00\x00" + b"\xff\xfb\x90\x00" + (b"\x00" * 512)
_FAKE_JPEG = b"\xff\xd8\xff\xe0" + (b"\x11" * 400) + b"\xff\xd9"


@pytest.fixture(scope="module")
def cd_token():
    init_db()
    with Session(engine) as session:
        fam = Family(name="CDMetaFam", slug=f"cdmeta-{secrets.token_hex(3)}")
        session.add(fam)
        session.commit()
        session.refresh(fam)

        u = User(
            username=_CD_USER,
            hashed_password=get_password_hash("CdMetaPass123!"),
            role="admin",
            family_id=fam.id,
        )
        session.add(u)
        session.commit()
    return create_access_token({"sub": _CD_USER})


def test_cd_import_file_applies_metadata_and_deduplicates_cover(cd_token):
    cover_url = "https://coverartarchive.org/release/12345678-aaaa-bbbb-cccc-1234567890ab/front-500"

    with TestClient(app) as client:
        client.cookies.set("access_token", cd_token)
        with patch(
            "app.routers.import_api.safe_fetch_bytes",
            return_value=(_FAKE_JPEG, "image/jpeg"),
        ) as mock_fetch:
            res1 = client.post(
                "/api/import/file",
                files={"file": ("01 - Track 1.mp3", io.BytesIO(_FAKE_MP3), "audio/mpeg")},
                data={
                    "title": "Bohemian Rhapsody",
                    "artist": "Queen",
                    "album": "A Night at the Opera",
                    "genre": "Classic Rock",
                    "release_year": "1975",
                    "cover_url": cover_url,
                    "force_metadata": "true",
                },
            )
            assert res1.status_code == 200, res1.text
            t1 = res1.json()
            assert t1["title"] == "Bohemian Rhapsody"
            assert t1["artist"] == "Queen"
            assert t1["album"] == "A Night at the Opera"
            assert t1["genre"] == "Classic Rock"
            assert t1["release_year"] == 1975
            assert t1["cover_path"] and t1["cover_path"].startswith("/api/covers/cd_")

            # Second track from same CD reuses cached cover (no second network download)
            res2 = client.post(
                "/api/import/file",
                files={"file": ("02 - Track 2.mp3", io.BytesIO(_FAKE_MP3), "audio/mpeg")},
                data={
                    "title": "Love of My Life",
                    "artist": "Queen",
                    "album": "A Night at the Opera",
                    "genre": "Classic Rock",
                    "release_year": "1975",
                    "cover_url": cover_url,
                    "force_metadata": "true",
                },
            )
            assert res2.status_code == 200, res2.text
            t2 = res2.json()
            assert t2["cover_path"] == t1["cover_path"]
            assert mock_fetch.call_count == 1

            # Re-uploading exact same track triggers 409 duplicate check on real title + artist
            res_dup = client.post(
                "/api/import/file",
                files={"file": ("01 - Track 1.mp3", io.BytesIO(_FAKE_MP3), "audio/mpeg")},
                data={
                    "title": "Bohemian Rhapsody",
                    "artist": "Queen",
                    "album": "A Night at the Opera",
                    "force_metadata": "true",
                },
            )
            assert res_dup.status_code == 409
