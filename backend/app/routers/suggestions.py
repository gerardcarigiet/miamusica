import time
import uuid
from collections import defaultdict
from typing import Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlmodel import Session, select

from app.database import get_session, FEEDBACK_DIR
from app.models import User, FeatureSuggestion, FeatureSuggestionVote
from app.auth import get_current_user, require_admin
from app.security import is_within_directory

router = APIRouter(prefix="/api/suggestions", tags=["suggestions"])

ALLOWED_CATEGORIES = {"feature", "design", "bug", "other"}
ALLOWED_STATUSES = {"new", "planned", "done", "declined"}
MAX_AUDIO_BYTES = 5 * 1024 * 1024  # 5 MB (~90s voice note)
SUGGESTION_RATE_WINDOW_SEC = 600   # 10 minutes
SUGGESTION_RATE_MAX_PER_WINDOW = 5
_SUGGESTION_TIMESTAMPS: Dict[int, List[float]] = defaultdict(list)


def _check_suggestion_rate_limit(user_id: int) -> None:
    now = time.monotonic()
    cutoff = now - SUGGESTION_RATE_WINDOW_SEC
    recent = [ts for ts in _SUGGESTION_TIMESTAMPS[user_id] if ts >= cutoff]
    if len(recent) >= SUGGESTION_RATE_MAX_PER_WINDOW:
        _SUGGESTION_TIMESTAMPS[user_id] = recent
        raise HTTPException(
            status_code=429,
            detail="Zu viele Einsendungen in kurzer Zeit. Bitte warte ein paar Minuten.",
        )
    recent.append(now)
    _SUGGESTION_TIMESTAMPS[user_id] = recent


def _verify_voice_magic_bytes(header: bytes) -> bool:
    """Reject disguised HTML/JS/executable uploads; allow genuine audio container headers only."""
    if len(header) < 4:
        return False
    if header.startswith(b"\x1a\x45\xdf\xa3"):  # WebM / Matroska
        return True
    if header.startswith(b"OggS"):
        return True
    if header.startswith(b"ID3") or (header[0] == 0xFF and (header[1] & 0xE0) == 0xE0):  # MP3 / AAC ADTS
        return True
    if len(header) >= 12 and header.startswith(b"RIFF") and header[8:12] in (b"WAVE", b"fmt "):
        return True
    if b"ftyp" in header[:64] or b"moov" in header[:64]:  # MP4 / M4A
        return True
    return False

MIME_TO_EXT = {
    "audio/webm": ".webm",
    "audio/mp4": ".m4a",
    "audio/x-m4a": ".m4a",
    "audio/m4a": ".m4a",
    "audio/aac": ".m4a",
    "audio/ogg": ".ogg",
    "audio/mpeg": ".mp3",
    "audio/wav": ".wav",
    "video/webm": ".webm",
    "video/mp4": ".m4a",
}


class AdminUpdatePayload(BaseModel):
    status: Optional[str] = None
    admin_reply: Optional[str] = None


def _serialize_suggestion(
    item: FeatureSuggestion,
    votes_map: dict[int, int],
    my_votes: set[int],
) -> dict:
    return {
        "id": item.id,
        "user_id": item.user_id,
        "username": item.username,
        "category": item.category,
        "text": item.text,
        "has_audio": bool(item.audio_filename),
        "audio_url": f"/api/suggestions/{item.id}/audio" if item.audio_filename else None,
        "audio_duration_sec": item.audio_duration_sec,
        "status": item.status,
        "admin_reply": item.admin_reply,
        "votes_count": votes_map.get(item.id or 0, 0),
        "voted_by_me": (item.id or 0) in my_votes,
        "created_at": item.created_at.isoformat() if item.created_at else None,
    }


def _can_access_suggestion(session: Session, item: FeatureSuggestion, user: User) -> bool:
    from app.auth import is_superadmin
    from app.services.tenant_service import get_family_id
    if is_superadmin(user) or item.user_id == user.id:
        return True
    author = session.get(User, item.user_id) if item.user_id else None
    if not author:
        return False
    return int(getattr(author, "family_id", 1) or 1) == get_family_id(user)


@router.get("")
def list_suggestions(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    from app.auth import is_superadmin
    from app.services.tenant_service import get_family_id
    items = session.exec(select(FeatureSuggestion)).all()
    if not is_superadmin(current_user):
        fid = get_family_id(current_user)
        fam_user_ids = {
            u.id for u in session.exec(select(User).where(User.family_id == fid)).all()
        }
        items = [it for it in items if it.user_id in fam_user_ids]
    votes = session.exec(select(FeatureSuggestionVote)).all()

    votes_map: dict[int, int] = {}
    my_votes: set[int] = set()
    for v in votes:
        votes_map[v.suggestion_id] = votes_map.get(v.suggestion_id, 0) + 1
        if v.user_id == current_user.id:
            my_votes.add(v.suggestion_id)

    status_rank = {"new": 0, "planned": 1, "done": 2, "declined": 3}
    items.sort(
        key=lambda x: (
            status_rank.get(x.status, 9),
            -votes_map.get(x.id or 0, 0),
            -(x.created_at.timestamp() if x.created_at else 0),
        )
    )
    return [_serialize_suggestion(it, votes_map, my_votes) for it in items]


@router.post("")
async def create_suggestion(
    category: str = Form("feature"),
    text: str = Form(""),
    audio_duration_sec: Optional[int] = Form(None),
    audio: Optional[UploadFile] = File(None),
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    clean_text = (text or "").strip()
    clean_cat = (category or "feature").strip().lower()
    if clean_cat not in ALLOWED_CATEGORIES:
        clean_cat = "feature"

    if not clean_text and not audio:
        raise HTTPException(
            status_code=400,
            detail="Bitte gib einen Kommentar ein oder nimm eine Sprachnachricht auf.",
        )

    if len(clean_text) > 1500:
        raise HTTPException(
            status_code=400,
            detail="Der Kommentar darf maximal 1500 Zeichen lang sein.",
        )

    _check_suggestion_rate_limit(current_user.id or 0)

    audio_filename = None
    audio_mime = None

    if audio is not None:
        raw_mime = (audio.content_type or "audio/webm").split(";")[0].strip().lower()
        ext = MIME_TO_EXT.get(raw_mime)
        if not ext:
            orig_name = (audio.filename or "").lower()
            for candidate in (".webm", ".m4a", ".mp4", ".ogg", ".mp3", ".wav"):
                if orig_name.endswith(candidate):
                    ext = ".m4a" if candidate == ".mp4" else candidate
                    break
        if not ext:
            raise HTTPException(
                status_code=400,
                detail="Nicht unterstütztes Audioformat für Sprachnachricht.",
            )

        data = await audio.read(MAX_AUDIO_BYTES + 1)
        if len(data) == 0:
            raise HTTPException(status_code=400, detail="Leere Sprachnachricht.")
        if len(data) > MAX_AUDIO_BYTES:
            raise HTTPException(
                status_code=413,
                detail="Sprachnachricht ist zu gross (maximal 5 MB / ca. 90 Sekunden).",
            )
        if not _verify_voice_magic_bytes(data[:64]):
            raise HTTPException(
                status_code=400,
                detail="Ungültiger Dateiinhalt — bitte nur echte Audiodateien senden.",
            )

        FEEDBACK_DIR.mkdir(parents=True, exist_ok=True)
        audio_filename = f"voice_{uuid.uuid4().hex}{ext}"
        audio_mime = raw_mime if raw_mime.startswith("audio/") else "audio/mp4"
        dest_path = FEEDBACK_DIR / audio_filename
        with open(dest_path, "wb") as f:
            f.write(data)

    item = FeatureSuggestion(
        user_id=current_user.id,
        username=current_user.username,
        category=clean_cat,
        text=clean_text,
        audio_filename=audio_filename,
        audio_mime=audio_mime,
        audio_duration_sec=audio_duration_sec if (audio_duration_sec and audio_duration_sec > 0) else None,
        status="new",
    )
    session.add(item)
    session.commit()
    session.refresh(item)

    # Creator automatically gives the first upvote
    if item.id is not None:
        session.add(FeatureSuggestionVote(suggestion_id=item.id, user_id=current_user.id))
        session.commit()

    return _serialize_suggestion(item, {item.id or 0: 1}, {item.id or 0})


@router.get("/{suggestion_id}/audio")
def get_suggestion_audio(
    suggestion_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    item = session.get(FeatureSuggestion, suggestion_id)
    if not item or not item.audio_filename or not _can_access_suggestion(session, item, current_user):
        raise HTTPException(status_code=404, detail="Sprachnachricht nicht gefunden.")

    safe_name = item.audio_filename.replace("/", "").replace("\\", "")
    file_path = FEEDBACK_DIR / safe_name
    if not is_within_directory(file_path, FEEDBACK_DIR) or not file_path.exists():
        raise HTTPException(status_code=404, detail="Audiodatei nicht mehr vorhanden.")

    return FileResponse(
        path=str(file_path),
        media_type=item.audio_mime or "audio/webm",
        filename=safe_name,
        headers={"X-Content-Type-Options": "nosniff"},
    )


@router.post("/{suggestion_id}/vote")
def toggle_vote(
    suggestion_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    item = session.get(FeatureSuggestion, suggestion_id)
    if not item or not _can_access_suggestion(session, item, current_user):
        raise HTTPException(status_code=404, detail="Vorschlag nicht gefunden.")

    existing = session.exec(
        select(FeatureSuggestionVote).where(
            FeatureSuggestionVote.suggestion_id == suggestion_id,
            FeatureSuggestionVote.user_id == current_user.id,
        )
    ).first()

    if existing:
        session.delete(existing)
        voted = False
    else:
        session.add(FeatureSuggestionVote(suggestion_id=suggestion_id, user_id=current_user.id))
        voted = True
    session.commit()

    all_votes = session.exec(
        select(FeatureSuggestionVote).where(FeatureSuggestionVote.suggestion_id == suggestion_id)
    ).all()
    return {"voted": voted, "votes_count": len(all_votes)}


@router.patch("/{suggestion_id}")
def admin_update_suggestion(
    suggestion_id: int,
    payload: AdminUpdatePayload,
    session: Session = Depends(get_session),
    admin_user: User = Depends(require_admin),
):
    from app.auth import is_superadmin
    if not is_superadmin(admin_user):
        raise HTTPException(status_code=403, detail="Superadmin privileges required")
    item = session.get(FeatureSuggestion, suggestion_id)
    if not item or not _can_access_suggestion(session, item, admin_user):
        raise HTTPException(status_code=404, detail="Vorschlag nicht gefunden.")

    if payload.status is not None:
        st = payload.status.strip().lower()
        if st not in ALLOWED_STATUSES:
            raise HTTPException(status_code=400, detail="Ungültiger Status.")
        item.status = st

    if payload.admin_reply is not None:
        item.admin_reply = payload.admin_reply.strip()[:800] or None

    session.add(item)
    session.commit()
    session.refresh(item)

    all_votes = session.exec(
        select(FeatureSuggestionVote).where(FeatureSuggestionVote.suggestion_id == suggestion_id)
    ).all()
    my_votes = {v.suggestion_id for v in all_votes if v.user_id == admin_user.id}
    return _serialize_suggestion(item, {suggestion_id: len(all_votes)}, my_votes)


@router.delete("/{suggestion_id}")
def delete_suggestion(
    suggestion_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    item = session.get(FeatureSuggestion, suggestion_id)
    if not item or not _can_access_suggestion(session, item, current_user):
        raise HTTPException(status_code=404, detail="Vorschlag nicht gefunden.")

    from app.auth import is_superadmin
    if not is_superadmin(current_user) and current_user.role != "admin" and item.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Keine Berechtigung zum Löschen.")

    # Delete associated votes and flush BEFORE deleting parent (required for FK enforcement on Postgres/SQLite)
    votes = session.exec(
        select(FeatureSuggestionVote).where(FeatureSuggestionVote.suggestion_id == suggestion_id)
    ).all()
    for v in votes:
        session.delete(v)
    session.flush()

    # Remove audio file if present
    if item.audio_filename:
        safe_name = item.audio_filename.replace("/", "").replace("\\", "")
        file_path = FEEDBACK_DIR / safe_name
        try:
            if is_within_directory(file_path, FEEDBACK_DIR) and file_path.exists():
                file_path.unlink()
        except Exception:
            pass

    session.delete(item)
    session.commit()
    return {"ok": True}
