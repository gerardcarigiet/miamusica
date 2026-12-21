import secrets
import time
from typing import Any, Dict, List, Optional, Tuple
import jwt
from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel
from sqlmodel import Session, select
from app.database import get_session, engine
from app.models import Track, User
from app.auth import get_current_user, SECRET_KEY, ALGORITHM
from app.services.tenant_service import get_family_id
from app.services.plan_service import require_feature, user_has_feature

router = APIRouter(prefix="/api/together", tags=["together"])

# Active Listen-Together sessions in memory (auto-expires after 2h of inactivity)
_SESSIONS: Dict[str, Dict[str, Any]] = {}
_WS_CLIENTS: Dict[str, List[Tuple[WebSocket, str, str]]] = {}  # code -> [(ws, username, role)]
_SESSION_TTL_SEC = 7200
_LISTENER_TTL_SEC = 30


class CreateSessionRequest(BaseModel):
    name: str = "Wohnzimmer"
    track_id: Optional[int] = None
    is_playing: bool = False
    position: float = 0.0


class UpdateStateRequest(BaseModel):
    track_id: Optional[int] = None
    is_playing: bool = False
    position: float = 0.0


class RemoteCommandRequest(BaseModel):
    action: str  # "play" | "pause" | "toggle" | "next" | "prev"
    value: Optional[float] = None


def _cleanup_sessions() -> None:
    now = time.time()
    stale_codes = [
        code for code, s in _SESSIONS.items()
        if now - s.get("last_activity", 0) > _SESSION_TTL_SEC
    ]
    for code in stale_codes:
        _SESSIONS.pop(code, None)
        _WS_CLIENTS.pop(code, None)

    for s in _SESSIONS.values():
        listeners: Dict[str, float] = s.get("listeners", {})
        s["listeners"] = {
            uname: ts for uname, ts in listeners.items()
            if now - ts <= _LISTENER_TTL_SEC
        }


def _serialize_session(s: Dict[str, Any], db: Session) -> Dict[str, Any]:
    now = time.time()
    pos = float(s.get("position", 0.0))
    if s.get("is_playing") and s.get("state_updated_at"):
        pos += max(0.0, now - float(s["state_updated_at"]))

    track_obj = None
    tid = s.get("track_id")
    sfid = int(s.get("family_id", 1) or 1)
    if tid:
        tr = db.get(Track, tid)
        if tr and int(getattr(tr, "family_id", 1) or 1) == sfid:
            track_obj = {
                "id": tr.id,
                "title": tr.title,
                "artist": tr.artist,
                "album": tr.album,
                "duration": tr.duration,
                "file_path": tr.file_path,
                "cover_path": tr.cover_path,
                "file_format": tr.file_format,
                "bpm": tr.bpm,
                "musical_key": tr.musical_key,
                "camelot_key": tr.camelot_key,
                "mood_label": tr.mood_label,
                "waveform_json": tr.waveform_json,
                "created_at": tr.created_at.isoformat() if tr.created_at else "",
            }
            if tr.duration and pos > tr.duration:
                pos = float(tr.duration)

    listeners = sorted(set([s["host_username"], *s.get("listeners", {}).keys()]))
    return {
        "code": s["code"],
        "name": s["name"],
        "host_username": s["host_username"],
        "track_id": tid,
        "track": track_obj,
        "is_playing": bool(s.get("is_playing", False)),
        "position": round(pos, 3),
        "listeners": listeners,
        "listener_count": len(listeners),
        "server_time": now,
        "server_time_ms": round(now * 1000.0, 2),
    }


async def _broadcast_ws(
    code: str,
    payload: Dict[str, Any],
    *,
    target_role: Optional[str] = None,
    exclude_ws: Optional[WebSocket] = None,
) -> int:
    """Broadcast JSON payload to connected WebSocket clients in session `code`. Returns delivered count."""
    clients = list(_WS_CLIENTS.get(code, []))
    if not clients:
        return 0
    dead: List[WebSocket] = []
    sent = 0
    for ws, _uname, role in clients:
        if exclude_ws is not None and ws is exclude_ws:
            continue
        if target_role is not None and role != target_role:
            continue
        try:
            await ws.send_json(payload)
            sent += 1
        except Exception:
            dead.append(ws)
    if dead and code in _WS_CLIENTS:
        _WS_CLIENTS[code] = [entry for entry in _WS_CLIENTS[code] if entry[0] not in dead]
    return sent


def _authenticate_websocket(websocket: WebSocket, db: Session) -> Optional[User]:
    token = websocket.cookies.get("access_token")
    if not token:
        auth_header = websocket.headers.get("authorization") or websocket.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            token = auth_header.split(" ", 1)[1].strip()
    if not token:
        return None
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        username = payload.get("sub")
        if not username:
            return None
    except jwt.PyJWTError:
        return None
    user = db.exec(select(User).where(User.username == username)).first()
    if not user:
        return None
    if payload.get("tv", 0) != int(getattr(user, "token_version", 0) or 0):
        return None
    return user


@router.websocket("/ws/{code}")
async def together_websocket(websocket: WebSocket, code: str):
    """
    Low-latency WebSocket channel for Listen Together (Stage A):
    - `ping` -> immediate `pong` with high-res `server_ts` (ms) for NTP-style clock sync
    - `host_state` -> updates session state and immediately broadcasts to all listeners
    - `command` -> forwards Connect remote commands (toggle/next/prev/play/pause) straight to host
    """
    c = code.upper()
    with Session(engine) as db:
        user = _authenticate_websocket(websocket, db)
        allowed = user_has_feature(db, user, "listen_together")[0] if user is not None else False
    if user is None:
        await websocket.close(code=4401)
        return
    if not allowed:
        await websocket.close(code=4402)
        return

    _cleanup_sessions()
    s = _SESSIONS.get(c)
    if not s or int(s.get("family_id", 1) or 1) != get_family_id(user):
        await websocket.close(code=4404)
        return

    await websocket.accept()
    role = "host" if s["host_username"] == user.username else "listener"
    now = time.time()
    s["listeners"][user.username] = now
    s["last_activity"] = now
    _WS_CLIENTS.setdefault(c, []).append((websocket, user.username, role))

    try:
        # Send immediate initial state snapshot
        with Session(engine) as db:
            init_payload = {"type": "state", **_serialize_session(s, db)}
        await websocket.send_json(init_payload)

        # Notify others about updated listener roster
        await _broadcast_ws(c, init_payload, exclude_ws=websocket)

        while True:
            msg = await websocket.receive_json()
            if not isinstance(msg, dict):
                continue
            msg_type = msg.get("type")
            now = time.time()

            if msg_type == "ping":
                await websocket.send_json(
                    {
                        "type": "pong",
                        "client_ts": msg.get("client_ts"),
                        "server_ts": now * 1000.0,
                    }
                )
                if c in _SESSIONS:
                    _SESSIONS[c]["listeners"][user.username] = now
                continue

            s = _SESSIONS.get(c)
            if not s:
                await websocket.send_json({"type": "closed"})
                break

            if msg_type == "host_state" and role == "host":
                s["track_id"] = msg.get("track_id")
                s["is_playing"] = bool(msg.get("is_playing", False))
                s["position"] = float(msg.get("position") or 0.0)
                s["state_updated_at"] = now
                s["last_activity"] = now
                s["listeners"][user.username] = now
                with Session(engine) as db:
                    state_payload = {"type": "state", **_serialize_session(s, db)}
                await _broadcast_ws(c, state_payload, exclude_ws=websocket)
            elif msg_type == "command":
                action = msg.get("action")
                if action in ("play", "pause", "toggle", "next", "prev"):
                    cmd_obj = {
                        "type": "command",
                        "action": action,
                        "value": msg.get("value"),
                        "by": user.username,
                        "ts": now,
                    }
                    delivered = await _broadcast_ws(c, cmd_obj, target_role="host")
                    if delivered == 0:
                        s.setdefault("commands", []).append(cmd_obj)
                    s["last_activity"] = now
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        if c in _WS_CLIENTS:
            _WS_CLIENTS[c] = [entry for entry in _WS_CLIENTS[c] if entry[0] is not websocket]
            if not _WS_CLIENTS[c]:
                _WS_CLIENTS.pop(c, None)


@router.get("/sessions")
def list_sessions(
    db: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    _cleanup_sessions()
    fid = get_family_id(current_user)
    return [_serialize_session(s, db) for s in _SESSIONS.values() if int(s.get("family_id", 1) or 1) == fid]


@router.post("/sessions")
def create_session(
    payload: CreateSessionRequest,
    db: Session = Depends(get_session),
    current_user: User = Depends(require_feature("listen_together")),
):
    _cleanup_sessions()
    # Close any existing session hosted by the same user
    for existing_code in list(_SESSIONS.keys()):
        if _SESSIONS[existing_code]["host_username"] == current_user.username:
            _SESSIONS.pop(existing_code, None)
            _WS_CLIENTS.pop(existing_code, None)

    code = secrets.token_hex(3).upper()
    now = time.time()
    session_data = {
        "code": code,
        "family_id": get_family_id(current_user),
        "name": (payload.name or "Wohnzimmer").strip()[:40] or "Wohnzimmer",
        "host_username": current_user.username,
        "track_id": payload.track_id,
        "is_playing": bool(payload.is_playing),
        "position": float(payload.position or 0.0),
        "state_updated_at": now,
        "last_activity": now,
        "listeners": {current_user.username: now},
        "commands": [],
    }
    _SESSIONS[code] = session_data
    return _serialize_session(session_data, db)


@router.post("/sessions/{code}/join")
def join_session(
    code: str,
    db: Session = Depends(get_session),
    current_user: User = Depends(require_feature("listen_together")),
):
    _cleanup_sessions()
    s = _SESSIONS.get(code.upper())
    if not s or int(s.get("family_id", 1) or 1) != get_family_id(current_user):
        raise HTTPException(status_code=404, detail="Session nicht gefunden oder beendet.")
    now = time.time()
    s["listeners"][current_user.username] = now
    s["last_activity"] = now
    return _serialize_session(s, db)


@router.post("/sessions/{code}/leave")
async def leave_session(
    code: str,
    current_user: User = Depends(get_current_user),
):
    _cleanup_sessions()
    c = code.upper()
    s = _SESSIONS.get(c)
    if not s or int(s.get("family_id", 1) or 1) != get_family_id(current_user):
        return {"status": "ok"}
    if s["host_username"] == current_user.username:
        _SESSIONS.pop(c, None)
        await _broadcast_ws(c, {"type": "closed"})
        _WS_CLIENTS.pop(c, None)
    else:
        s["listeners"].pop(current_user.username, None)
    return {"status": "ok"}


@router.post("/sessions/{code}/state")
async def update_session_state(
    code: str,
    payload: UpdateStateRequest,
    db: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    _cleanup_sessions()
    c = code.upper()
    s = _SESSIONS.get(c)
    if not s or int(s.get("family_id", 1) or 1) != get_family_id(current_user):
        raise HTTPException(status_code=404, detail="Session nicht gefunden.")
    if s["host_username"] != current_user.username:
        raise HTTPException(status_code=403, detail="Nur der Host kann die Wiedergabe steuern.")

    now = time.time()
    s["track_id"] = payload.track_id
    s["is_playing"] = bool(payload.is_playing)
    s["position"] = float(payload.position or 0.0)
    s["state_updated_at"] = now
    s["last_activity"] = now
    s["listeners"][current_user.username] = now
    pending_cmds = list(s.get("commands") or [])
    s["commands"] = []
    data = _serialize_session(s, db)
    await _broadcast_ws(c, {"type": "state", **data}, target_role="listener")
    data["pending_commands"] = pending_cmds
    return data


@router.post("/sessions/{code}/command")
async def send_remote_command(
    code: str,
    payload: RemoteCommandRequest,
    current_user: User = Depends(get_current_user),
):
    """MiaMusica Connect: allow family listeners to remotely control the host player (Wohnzimmer/Mac)."""
    _cleanup_sessions()
    c = code.upper()
    s = _SESSIONS.get(c)
    if not s or int(s.get("family_id", 1) or 1) != get_family_id(current_user):
        raise HTTPException(status_code=404, detail="Session nicht gefunden.")
    if payload.action not in ("play", "pause", "toggle", "next", "prev"):
        raise HTTPException(status_code=400, detail="Unbekannter Befehl.")
    cmd_obj = {
        "type": "command",
        "action": payload.action,
        "value": payload.value,
        "by": current_user.username,
        "ts": time.time(),
    }
    delivered = await _broadcast_ws(c, cmd_obj, target_role="host")
    if delivered == 0:
        s.setdefault("commands", []).append(cmd_obj)
    s["last_activity"] = time.time()
    return {"status": "queued"}


@router.get("/sessions/{code}/state")
def get_session_state(
    code: str,
    db: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    _cleanup_sessions()
    s = _SESSIONS.get(code.upper())
    if not s or int(s.get("family_id", 1) or 1) != get_family_id(current_user):
        raise HTTPException(status_code=404, detail="Session beendet.")
    now = time.time()
    s["listeners"][current_user.username] = now
    return _serialize_session(s, db)
