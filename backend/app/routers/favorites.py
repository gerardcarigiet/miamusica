from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlmodel import Session, select
from app.database import get_session
from app.models import Favorite, Track, TrackDislike, TrackLike, User
from app.auth import get_current_user
from app.services.tenant_service import get_family_id

router = APIRouter(prefix="/api/favorites", tags=["favorites"])

@router.get("", response_model=List[Track])
def get_user_favorites(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    fid = get_family_id(current_user)
    statement = (
        select(Track)
        .join(Favorite, Favorite.track_id == Track.id)
        .where(Favorite.user_id == current_user.id, Track.family_id == fid)
        .order_by(Favorite.created_at.desc())
    )
    tracks = session.exec(statement).all()
    return tracks

@router.get("/ids", response_model=List[int])
def get_favorite_track_ids(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    statement = select(Favorite.track_id).where(Favorite.user_id == current_user.id)
    favorite_ids = session.exec(statement).all()
    return favorite_ids

@router.post("/{track_id}")
def toggle_favorite(
    track_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    track = session.get(Track, track_id)
    if not track or int(getattr(track, "family_id", 1) or 1) != get_family_id(current_user):
        raise HTTPException(status_code=404, detail="Track not found")

    statement = select(Favorite).where(
        Favorite.user_id == current_user.id,
        Favorite.track_id == track_id
    )
    existing_fav = session.exec(statement).first()

    existing_like = session.exec(
        select(TrackLike).where(
            TrackLike.user_id == current_user.id,
            TrackLike.track_id == track_id,
        )
    ).first()

    if existing_fav:
        # Remove favorite only; background like intentionally stays intact
        session.delete(existing_fav)
        session.commit()
        return {
            "is_favorite": False,
            "is_liked": existing_like is not None,
            "is_disliked": False,
            "track_id": track_id,
        }
    else:
        fav = Favorite(user_id=current_user.id, track_id=track_id)
        session.add(fav)
        # Invariant: a favorited track always also counts as liked in the background
        if not existing_like:
            session.add(TrackLike(user_id=current_user.id, track_id=track_id))
        # Clear any personal dislike for this track
        existing_dislike = session.exec(
            select(TrackDislike).where(
                TrackDislike.user_id == current_user.id,
                TrackDislike.track_id == track_id,
            )
        ).first()
        if existing_dislike:
            session.delete(existing_dislike)
        session.commit()
        return {
            "is_favorite": True,
            "is_liked": True,
            "is_disliked": False,
            "track_id": track_id,
        }
