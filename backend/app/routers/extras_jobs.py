import asyncio
from datetime import datetime, timezone
from typing import Any, Dict, List

from fastapi import APIRouter, Depends, HTTPException
from sqlmodel import Session, select

from app.auth import get_current_user, is_superadmin
from app.database import engine, get_session
from app.models import Track, User
from app.services.enrichment_service import (
    is_generic_meta as _is_generic_meta,
    lookup_deezer_cover as _lookup_deezer_cover,
    lookup_itunes_cover as _lookup_itunes_cover,
    save_cover_from_url as _save_cover_from_url,
    track_has_valid_cover as _track_has_valid_cover,
)
from app.services.plan_service import require_feature
from app.services.tenant_service import get_family_id
from app.utils.metadata import sync_metadata_to_file
from app.utils.quality import resolve_track_file_path

router = APIRouter()


# --- Cover Fetch Background Job ---

def _default_cover_fetch_state() -> Dict[str, Any]:
    return {
        "running": False,
        "cancel_requested": False,
        "total": 0,
        "processed": 0,
        "updated": 0,
        "failed": 0,
        "current_title": "",
        "current_track": "",
        "message": "",
        "error": None,
        "started_at": None,
        "finished_at": None,
    }


_cover_fetch_tasks: Dict[int, asyncio.Task] = {}
_cover_fetch_states: Dict[int, Dict[str, Any]] = {}


def _get_cover_fetch_state(family_id: int) -> Dict[str, Any]:
    if family_id not in _cover_fetch_states:
        _cover_fetch_states[family_id] = _default_cover_fetch_state()
    return _cover_fetch_states[family_id]


async def _run_cover_fetch_job(family_id: int, track_ids: List[int]) -> None:
    state = _get_cover_fetch_state(family_id)
    total = len(track_ids)
    try:
        for track_id in track_ids:
            if state["cancel_requested"]:
                state["message"] = (
                    f"Abgebrochen nach {state['processed']}/{total} Titeln "
                    f"({state['updated']} Cover geladen)."
                )
                return

            with Session(engine) as session:
                tr = session.get(Track, track_id)
                if not tr or int(getattr(tr, "family_id", 1) or 1) != family_id or _track_has_valid_cover(tr):
                    state["processed"] += 1
                    continue

                label = f"{tr.artist or 'Unbekannt'} – {tr.title or 'Unbekannt'}"
                state["current_title"] = label
                state["current_track"] = label
                cover_url = None
                saved_cover = None
                resolved_audio = resolve_track_file_path(tr.file_path)

                # 0. Fast local embedded cover extraction (0ms network)
                if resolved_audio and resolved_audio.exists():
                    try:
                        from app.routers.import_api import extract_metadata_and_cover
                        _, _, _, _, embedded_cover = await asyncio.to_thread(
                            extract_metadata_and_cover, str(resolved_audio), resolved_audio.name
                        )
                        if embedded_cover:
                            saved_cover = embedded_cover
                    except Exception:
                        pass

                # 1. If metadata is generic/missing, identify via Shazam first
                if not saved_cover and _is_generic_meta(tr.title, tr.artist) and resolved_audio and resolved_audio.exists():
                    try:
                        from app.services.recognizer import recognize_with_shazam
                        shazam_res = await recognize_with_shazam(str(resolved_audio))
                        if shazam_res and shazam_res.get("found"):
                            tr.title = shazam_res["title"] or tr.title
                            tr.artist = shazam_res["artist"] or tr.artist
                            if shazam_res.get("album"):
                                tr.album = shazam_res["album"]
                            cover_url = shazam_res.get("cover_url")
                    except Exception as e:
                        print(f"Shazam lookup error for track {tr.id}: {e}")

                # 2. Fast Deezer Album/Track Cover lookup (no strict rate limits)
                if not saved_cover and not cover_url and not _is_generic_meta(tr.title, tr.artist):
                    cover_url = await asyncio.to_thread(_lookup_deezer_cover, tr.artist, tr.title, tr.album)
                    await asyncio.sleep(0.12)

                # 3. Fallback to iTunes Search API if Deezer had no match
                if not saved_cover and not cover_url and not _is_generic_meta(tr.title, tr.artist):
                    cover_url, rate_limited = await asyncio.to_thread(_lookup_itunes_cover, tr.artist, tr.title)
                    if rate_limited and not state["cancel_requested"]:
                        state["message"] = "iTunes Rate-Limit erreicht – kurze Pause (5s)..."
                        await asyncio.sleep(5.0)
                        cover_url, _ = await asyncio.to_thread(_lookup_itunes_cover, tr.artist, tr.title)
                    await asyncio.sleep(0.35)

                if not saved_cover and cover_url:
                    saved_cover = await asyncio.to_thread(_save_cover_from_url, cover_url)
                if saved_cover:
                    tr.cover_path = saved_cover
                    session.add(tr)
                    session.commit()
                    if resolved_audio and resolved_audio.exists():
                        await asyncio.to_thread(
                            sync_metadata_to_file,
                            str(resolved_audio),
                            tr.title,
                            tr.artist,
                            tr.album,
                            saved_cover,
                        )
                    state["updated"] += 1
                else:
                    state["failed"] += 1

                state["processed"] += 1
                state["message"] = (
                    f"{state['processed']}/{total} geprüft · "
                    f"{state['updated']} Cover geladen"
                )

        updated = state["updated"]
        failed = state["failed"]
        state["message"] = (
            f"{updated} Cover erfolgreich geladen"
            + (f" ({failed} nicht gefunden)" if failed else "!")
        )
    except Exception as e:
        print(f"Background cover fetch job failed (family {family_id}): {e}")
        state["error"] = "Cover-Suche konnte nicht abgeschlossen werden."
        state["message"] = "Fehler bei der Cover-Suche."
    finally:
        state["running"] = False
        state["current_title"] = ""
        state["current_track"] = ""
        state["finished_at"] = datetime.now(timezone.utc).isoformat()


@router.post("/fetch-missing-covers")
async def fetch_missing_covers(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """
    Start a non-blocking background job to fetch missing cover art via Shazam / iTunes Search API
    and embed it into the audio files (strictly per-family isolated).
    """
    if not is_superadmin(current_user) and current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Admin privileges required")
    fid = get_family_id(current_user)
    state = _get_cover_fetch_state(fid)
    existing_task = _cover_fetch_tasks.get(fid)
    if state["running"] and existing_task and not existing_task.done():
        return {"status": "running", **state}

    all_tracks = session.exec(select(Track).where(Track.family_id == fid)).all()
    missing_ids = [tr.id for tr in all_tracks if tr.id is not None and not _track_has_valid_cover(tr)]

    if not missing_ids:
        state.update({
            "running": False,
            "cancel_requested": False,
            "total": 0,
            "processed": 0,
            "updated": 0,
            "failed": 0,
            "current_title": "",
            "current_track": "",
            "message": "Alle Titel haben bereits ein Cover!",
            "error": None,
            "finished_at": datetime.now(timezone.utc).isoformat(),
        })
        return {"status": "done", **state}

    state.update({
        "running": True,
        "cancel_requested": False,
        "total": len(missing_ids),
        "processed": 0,
        "updated": 0,
        "failed": 0,
        "current_title": "",
        "current_track": "",
        "message": f"Starte Cover-Suche für {len(missing_ids)} Titel...",
        "error": None,
        "started_at": datetime.now(timezone.utc).isoformat(),
        "finished_at": None,
    })
    _cover_fetch_tasks[fid] = asyncio.create_task(_run_cover_fetch_job(fid, missing_ids))
    return {"status": "started", **state}


@router.get("/fetch-missing-covers/status")
async def get_cover_fetch_status(
    current_user: User = Depends(get_current_user),
):
    fid = get_family_id(current_user)
    return {**_get_cover_fetch_state(fid)}


@router.post("/fetch-missing-covers/cancel")
async def cancel_cover_fetch(
    current_user: User = Depends(get_current_user),
):
    if not is_superadmin(current_user) and current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Admin privileges required")
    fid = get_family_id(current_user)
    state = _get_cover_fetch_state(fid)
    if state["running"]:
        state["cancel_requested"] = True
        state["message"] = "Breche Cover-Suche nach aktuellem Titel ab..."
    return {**state}


# --- Local Audio Analysis (BPM, Key/Camelot, Energy, Mood, LUFS, Waveform) ---

def _default_analysis_state() -> Dict[str, Any]:
    return {
        "running": False,
        "cancel_requested": False,
        "total": 0,
        "processed": 0,
        "analyzed": 0,
        "identified": 0,
        "failed": 0,
        "current_track": "",
        "message": "",
    }


_analysis_tasks: Dict[int, asyncio.Task] = {}
_analysis_states: Dict[int, Dict[str, Any]] = {}


def _get_analysis_state(family_id: int) -> Dict[str, Any]:
    if family_id not in _analysis_states:
        _analysis_states[family_id] = _default_analysis_state()
    return _analysis_states[family_id]


async def _run_audio_analysis_job(family_id: int, track_ids: List[int]) -> None:
    from app.services.audio_analyzer import analyze_audio_file
    from app.services.recognizer import recognize_with_shazam

    state = _get_analysis_state(family_id)
    total = len(track_ids)
    try:
        for tid in track_ids:
            if state["cancel_requested"]:
                state["message"] = f"Abgebrochen nach {state['processed']}/{total} Titeln."
                return
            with Session(engine) as session:
                tr = session.get(Track, tid)
                if not tr or int(getattr(tr, "family_id", 1) or 1) != family_id:
                    state["processed"] += 1
                    continue
                state["current_track"] = f"{tr.artist or 'Unbekannt'} – {tr.title or 'Unbekannt'}"
                resolved = resolve_track_file_path(tr.file_path)
                if not resolved or not resolved.exists():
                    state["failed"] += 1
                    state["processed"] += 1
                    continue

                # 1. If title or artist is missing/generic, auto-identify via Shazam first!
                meta_updated = False
                if _is_generic_meta(tr.title, tr.artist):
                    try:
                        shazam_res = await recognize_with_shazam(str(resolved))
                        if shazam_res and shazam_res.get("found"):
                            if shazam_res.get("title"):
                                tr.title = shazam_res["title"]
                                meta_updated = True
                            if shazam_res.get("artist"):
                                tr.artist = shazam_res["artist"]
                                meta_updated = True
                            if shazam_res.get("album") and (
                                not tr.album or tr.album.strip().lower() in ("unknown album", "unbekanntes album", "")
                            ):
                                tr.album = shazam_res["album"]
                                meta_updated = True
                            if not _track_has_valid_cover(tr) and shazam_res.get("cover_url"):
                                saved_cov = await asyncio.to_thread(_save_cover_from_url, shazam_res["cover_url"])
                                if saved_cov:
                                    tr.cover_path = saved_cov
                                    meta_updated = True
                            if meta_updated:
                                state["identified"] += 1
                                await asyncio.to_thread(
                                    sync_metadata_to_file,
                                    str(resolved),
                                    tr.title,
                                    tr.artist,
                                    tr.album,
                                    tr.cover_path,
                                )
                    except Exception as e:
                        print(f"[AudioAnalysis] Shazam auto-identify error for track {tr.id}: {e}")

                # 2. Local DSP musical analysis (BPM, Key/Camelot, Energy, Mood, LUFS, Waveform)
                features = await asyncio.to_thread(analyze_audio_file, str(resolved))
                if features:
                    tr.bpm = features["bpm"]
                    tr.musical_key = features["musical_key"]
                    tr.camelot_key = features["camelot_key"]
                    tr.energy = features["energy"]
                    tr.danceability = features["danceability"]
                    tr.valence = features["valence"]
                    tr.mood_label = features["mood_label"]
                    tr.loudness_lufs = features["loudness_lufs"]
                    tr.replay_gain_db = features["replay_gain_db"]
                    tr.waveform_json = features["waveform_json"]
                    tr.intro_start_sec = features.get("intro_start_sec")
                    tr.outro_start_sec = features.get("outro_start_sec")
                    session.add(tr)
                    session.commit()
                    state["analyzed"] += 1
                elif meta_updated:
                    session.add(tr)
                    session.commit()
                    state["analyzed"] += 1
                else:
                    state["failed"] += 1
                state["processed"] += 1
                id_part = f" · {state['identified']} erkannt" if state["identified"] else ""
                state["message"] = (
                    f"{state['processed']}/{total} analysiert · {state['analyzed']} OK{id_part}"
                )
        id_done = f", {state['identified']} per Shazam erkannt" if state["identified"] else ""
        state["message"] = (
            f"Fertig: {state['analyzed']} Titel analysiert{id_done}"
            + (f" ({state['failed']} übersprungen)" if state["failed"] else "!")
        )
    except Exception as e:
        print(f"[AudioAnalysis] Job failed (family {family_id}): {e}")
        state["message"] = "Analyse konnte nicht abgeschlossen werden."
    finally:
        state["running"] = False
        state["current_track"] = ""


@router.post("/analyze-library")
async def start_library_analysis(
    force: bool = False,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_feature("audio_analysis_mood_radar")),
):
    if not is_superadmin(current_user) and current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Admin privileges required")
    fid = get_family_id(current_user)
    state = _get_analysis_state(fid)
    existing_task = _analysis_tasks.get(fid)
    if state["running"] and existing_task and not existing_task.done():
        return {"status": "already_running", **state}

    all_tracks = session.exec(select(Track).where(Track.family_id == fid)).all()
    target_ids = [
        t.id for t in all_tracks
        if t.id is not None and (force or t.bpm is None or not t.waveform_json or _is_generic_meta(t.title, t.artist))
    ]
    if not target_ids:
        state.update({
            "running": False,
            "total": 0,
            "processed": 0,
            "analyzed": 0,
            "identified": 0,
            "failed": 0,
            "current_track": "",
            "message": "Alle Titel sind bereits vollständig analysiert!",
        })
        return {"status": "done", **state}

    state.update({
        "running": True,
        "cancel_requested": False,
        "total": len(target_ids),
        "processed": 0,
        "analyzed": 0,
        "identified": 0,
        "failed": 0,
        "current_track": "",
        "message": f"Starte Song-Analyse & Erkennung für {len(target_ids)} Titel...",
    })
    _analysis_tasks[fid] = asyncio.create_task(_run_audio_analysis_job(fid, target_ids))
    return {"status": "started", **state}


@router.get("/analyze-library/status")
async def get_library_analysis_status(
    current_user: User = Depends(get_current_user),
):
    fid = get_family_id(current_user)
    return {**_get_analysis_state(fid)}
