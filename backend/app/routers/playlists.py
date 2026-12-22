from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import func
from sqlmodel import Session, select, or_
from app.database import get_session
from app.models import Playlist, PlaylistItem, Track, User
from app.auth import get_current_user
from app.services.tenant_service import get_family_id

router = APIRouter(prefix="/api/playlists", tags=["playlists"])

class PlaylistCreate(BaseModel):
    name: str
    is_shared: bool = False

class PlaylistUpdate(BaseModel):
    name: str

class PlaylistResponse(BaseModel):
    id: int
    name: str
    user_id: int
    track_count: int
    is_shared: bool = False
    owner_username: str = "Familie"

@router.get("", response_model=List[PlaylistResponse])
def get_playlists(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    fid = get_family_id(current_user)
    playlists = session.exec(
        select(Playlist).where(
            Playlist.family_id == fid,
            or_(Playlist.user_id == current_user.id, Playlist.is_shared == True)
        )
    ).all()
    users = {u.id: u.username for u in session.exec(select(User).where(User.family_id == fid)).all()}
    pl_ids = [p.id for p in playlists if p.id is not None]
    counts_by_pl = {}
    if pl_ids:
        rows = session.exec(
            select(PlaylistItem.playlist_id, func.count(PlaylistItem.id))
            .where(PlaylistItem.playlist_id.in_(pl_ids))
            .group_by(PlaylistItem.playlist_id)
        ).all()
        counts_by_pl = {int(pid): int(cnt) for pid, cnt in rows}
    res = []
    for p in playlists:
        res.append(PlaylistResponse(
            id=p.id,
            name=p.name,
            user_id=p.user_id,
            track_count=counts_by_pl.get(p.id, 0),
            is_shared=bool(getattr(p, "is_shared", False)),
            owner_username=users.get(p.user_id, "Familie"),
        ))
    return res

@router.post("", response_model=Playlist)
def create_playlist(
    payload: PlaylistCreate,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    playlist = Playlist(
        name=payload.name,
        user_id=current_user.id,
        family_id=get_family_id(current_user),
        is_shared=payload.is_shared,
    )
    session.add(playlist)
    session.commit()
    session.refresh(playlist)
    return playlist

@router.patch("/{playlist_id}")
def rename_playlist(
    playlist_id: int,
    payload: PlaylistUpdate,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    playlist = session.get(Playlist, playlist_id)
    if not playlist or int(getattr(playlist, "family_id", 1) or 1) != get_family_id(current_user):
        raise HTTPException(status_code=404, detail="Playlist not found")
    if playlist.user_id != current_user.id and current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Nur der Ersteller oder Admin darf die Playlist umbenennen.")
    clean_name = (payload.name or "").strip()[:120]
    if not clean_name:
        raise HTTPException(status_code=400, detail="Der Playlist-Titel darf nicht leer sein.")
    playlist.name = clean_name
    session.add(playlist)
    session.commit()
    session.refresh(playlist)
    return {"id": playlist.id, "name": playlist.name}

@router.patch("/{playlist_id}/share")
def toggle_playlist_share(
    playlist_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    playlist = session.get(Playlist, playlist_id)
    if not playlist or int(getattr(playlist, "family_id", 1) or 1) != get_family_id(current_user):
        raise HTTPException(status_code=404, detail="Playlist not found")
    if playlist.user_id != current_user.id and current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Nur der Ersteller oder Admin darf die Freigabe ändern.")
    playlist.is_shared = not bool(playlist.is_shared)
    session.add(playlist)
    session.commit()
    session.refresh(playlist)
    return {"id": playlist.id, "is_shared": playlist.is_shared}

@router.get("/{playlist_id}/tracks", response_model=List[Track])
def get_playlist_tracks(
    playlist_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    fid = get_family_id(current_user)
    playlist = session.get(Playlist, playlist_id)
    if not playlist or int(getattr(playlist, "family_id", 1) or 1) != fid:
        raise HTTPException(status_code=404, detail="Playlist not found")
    if playlist.user_id != current_user.id and not bool(getattr(playlist, "is_shared", False)) and current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Keine Berechtigung für diese Playlist.")

    statement = (
        select(Track)
        .join(PlaylistItem, PlaylistItem.track_id == Track.id)
        .where(PlaylistItem.playlist_id == playlist_id)
        .where(Track.family_id == fid)
        .order_by(PlaylistItem.position.asc())
    )
    tracks = session.exec(statement).all()
    return tracks

@router.post("/{playlist_id}/tracks/{track_id}")
def add_track_to_playlist(
    playlist_id: int,
    track_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    playlist = session.get(Playlist, playlist_id)
    if not playlist or int(getattr(playlist, "family_id", 1) or 1) != get_family_id(current_user):
        raise HTTPException(status_code=404, detail="Playlist not found")
    if playlist.user_id != current_user.id and not bool(getattr(playlist, "is_shared", False)) and current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Keine Berechtigung zum Bearbeiten dieser Playlist.")

    track = session.get(Track, track_id)
    if not track or int(getattr(track, "family_id", 1) or 1) != get_family_id(current_user):
        raise HTTPException(status_code=404, detail="Track not found")

    # Check if item already exists
    existing = session.exec(
        select(PlaylistItem).where(
            PlaylistItem.playlist_id == playlist_id,
            PlaylistItem.track_id == track_id
        )
    ).first()

    if existing:
        return {"message": "Track already in playlist"}

    # Get max position
    items = session.exec(select(PlaylistItem).where(PlaylistItem.playlist_id == playlist_id)).all()
    next_pos = len(items)

    item = PlaylistItem(playlist_id=playlist_id, track_id=track_id, position=next_pos)
    session.add(item)
    session.commit()
    return {"message": "Track added to playlist", "playlist_id": playlist_id, "track_id": track_id}

@router.delete("/{playlist_id}/tracks/{track_id}")
def remove_track_from_playlist(
    playlist_id: int,
    track_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    playlist = session.get(Playlist, playlist_id)
    if not playlist or int(getattr(playlist, "family_id", 1) or 1) != get_family_id(current_user):
        raise HTTPException(status_code=404, detail="Playlist not found")
    if playlist.user_id != current_user.id and not bool(getattr(playlist, "is_shared", False)) and current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Keine Berechtigung zum Bearbeiten dieser Playlist.")

    item = session.exec(
        select(PlaylistItem).where(
            PlaylistItem.playlist_id == playlist_id,
            PlaylistItem.track_id == track_id
        )
    ).first()

    if not item:
        raise HTTPException(status_code=404, detail="Track not found in playlist")

    session.delete(item)
    session.commit()
    return {"message": "Track removed from playlist"}
