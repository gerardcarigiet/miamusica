import hashlib
import os
import re
import secrets
import threading
from datetime import datetime, timedelta, timezone
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Response, Request, status
from pydantic import BaseModel
from sqlmodel import Session, select
from app.database import get_session
from app.models import (
    User,
    AppSetting,
    Family,
    FamilyInvite,
    PasswordResetToken,
    DEFAULT_FREE_STORAGE_QUOTA_BYTES,
)
from app.services.tenant_service import (
    get_family_id,
    get_or_create_family,
    generate_unique_family_slug,
    validate_requested_slug,
    get_app_base_domain,
    build_family_workspace_url,
    get_family_member_count,
    get_default_free_quota_bytes,
    get_default_free_max_members,
    check_family_member_limit,
    serialize_family_summary,
    should_enforce_quotas,
)
from app.services.plan_service import require_feature, user_has_feature, raise_upgrade_required
from app.services.email_service import send_password_reset_email
from app.auth import (
    DUMMY_PASSWORD_HASH,
    verify_password,
    get_password_hash,
    create_access_token,
    get_current_user,
    require_admin,
)
from app.security import (
    LOGIN_RATE_LIMITER,
    INVITE_RATE_LIMITER,
    SETUP_RATE_LIMITER,
    get_real_client_ip,
    get_trusted_forwarded_host,
    get_trusted_forwarded_proto,
    validate_password_strength,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])

_SETUP_LOCK = threading.Lock()
_INVITE_LOCK = threading.Lock()

class LoginRequest(BaseModel):
    username: str
    password: str

class UserResponse(BaseModel):
    id: int
    username: str
    email: Optional[str] = None
    role: str
    family_id: int = 1
    data_saver: bool = False

class UserPreferencesUpdate(BaseModel):
    data_saver: Optional[bool] = None

class RegisterFamilyRequest(BaseModel):
    family_name: str
    username: str
    password: str
    email: Optional[str] = None
    slug: Optional[str] = None
    country_code: Optional[str] = None
    accept_terms: Optional[bool] = None

class ForgotPasswordRequest(BaseModel):
    identifier: str  # email or username

class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str

class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str

class CreateFamilyUserRequest(BaseModel):
    username: str
    password: str
    role: str = "family"

@router.post("/login")
def login(
    payload: LoginRequest,
    response: Response,
    request: Request,
    session: Session = Depends(get_session)
):
    client_ip = get_real_client_ip(request)
    if LOGIN_RATE_LIMITER.is_limited(client_ip):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Zu viele fehlgeschlagene Anmeldeversuche. Bitte 5 Minuten warten."
        )

    clean_username = (payload.username or "").strip().lower()
    statement = select(User).where(User.username == clean_username)
    user = session.exec(statement).first()
    if not user:
        # Equalize response timing to prevent username enumeration
        verify_password(payload.password or "", DUMMY_PASSWORD_HASH)
        LOGIN_RATE_LIMITER.record(client_ip)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect username or password"
        )

    if not verify_password(payload.password, user.hashed_password):
        LOGIN_RATE_LIMITER.record(client_ip)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect username or password"
        )

    LOGIN_RATE_LIMITER.reset(client_ip)
    token = create_access_token(
        data={
            "sub": user.username,
            "role": user.role,
            "tv": int(getattr(user, "token_version", 0) or 0),
        }
    )

    _set_auth_cookie(response, request, token)

    # Only send login username push to external ntfy.sh when explicitly opted in (privacy / revDSG)
    if (os.getenv("NTFY_LOGIN_PUSH", "false") or "").strip().lower() in ("1", "true", "yes", "on"):
        from app.services.notify_service import send_admin_push
        send_admin_push(
            title="MiaMusica Login",
            message=f"{user.username} nutzt gerade MiaMusica.",
            tags="headphones",
            dedupe_key=f"login:{user.username}",
            cooldown_sec=7200,
        )

    return {
        "id": user.id,
        "username": user.username,
        "email": user.email,
        "role": user.role,
        "family_id": get_family_id(user),
        "data_saver": bool(getattr(user, "data_saver", False)),
        "token": token,
    }

def _clear_auth_cookie(response: Response, request: Request) -> None:
    response.delete_cookie(key="access_token", path="/")
    base_domain = get_app_base_domain()
    req_host = get_trusted_forwarded_host(request).split(":")[0].strip().lower()
    if base_domain and (req_host == base_domain or req_host.endswith(f".{base_domain}")):
        response.delete_cookie(key="access_token", path="/", domain=f".{base_domain}")


@router.post("/logout")
def logout(response: Response, request: Request):
    _clear_auth_cookie(response, request)
    return {"message": "Logged out successfully"}

@router.get("/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_user)):
    return current_user

@router.get("/family")
def get_my_family(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    return serialize_family_summary(session, get_family_id(current_user))


def _is_public_signup_enabled() -> bool:
    raw = (os.getenv("ALLOW_PUBLIC_SIGNUP", "true") or "true").strip().lower()
    return raw not in ("0", "false", "no")


def _validate_optional_email(raw: Optional[str]) -> Optional[str]:
    if not raw or not raw.strip():
        return None
    email = raw.strip().lower()
    if len(email) > 120 or not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
        raise HTTPException(status_code=400, detail="Bitte eine gültige E-Mail-Adresse eingeben.")
    return email


def _get_allowed_signup_countries() -> Optional[set]:
    raw = (os.getenv("ALLOWED_SIGNUP_COUNTRIES", "CH,LI") or "").strip().upper()
    if not raw or raw in ("*", "ALL"):
        return None
    return {c.strip() for c in raw.split(",") if c.strip()}


def _require_signup_legal_consent() -> bool:
    return (os.getenv("REQUIRE_SIGNUP_LEGAL_CONSENT", "false") or "").strip().lower() in ("1", "true", "yes", "on")


@router.post("/register-family")
def register_family(
    payload: RegisterFamilyRequest,
    response: Response,
    request: Request,
    session: Session = Depends(get_session),
):
    """SaaS self-service signup: creates an isolated Family workspace + its initial admin user."""
    if not _is_public_signup_enabled():
        raise HTTPException(status_code=403, detail="Öffentliche Registrierung ist auf dieser Instanz deaktiviert.")

    client_ip = get_real_client_ip(request)
    if not SETUP_RATE_LIMITER.check_and_record(f"signup:{client_ip}"):
        raise HTTPException(status_code=429, detail="Zu viele Registrierungsversuche. Bitte später erneut versuchen.")

    strict_consent = _require_signup_legal_consent()
    if payload.accept_terms is False or (strict_consent and payload.accept_terms is not True):
        raise HTTPException(
            status_code=400,
            detail="Bitte stimme den AGB und der Datenschutzerklärung zu.",
        )

    allowed_countries = _get_allowed_signup_countries()
    country = (payload.country_code or "").strip().upper()
    if allowed_countries is not None:
        if country and country not in allowed_countries:
            raise HTTPException(
                status_code=403,
                detail=(
                    "Das gehostete MiaMusica Cloud-Angebot ist aktuell ausschliesslich für die Schweiz (CH) "
                    "und Liechtenstein (LI) verfügbar. Self-Hosting & Desktop-App bleiben weltweit kostenlos."
                ),
            )
        if strict_consent and not country:
            raise HTTPException(
                status_code=400,
                detail="Bitte wähle dein Wohnsitzland (Schweiz oder Liechtenstein).",
            )

    fam_name = (payload.family_name or "").strip()[:60]
    if len(fam_name) < 2:
        raise HTTPException(status_code=400, detail="Bitte einen Familiennamen eingeben (mind. 2 Zeichen).")

    uname = _validate_username(payload.username)
    pwd = validate_password_strength(payload.password, min_length=8)
    clean_email = _validate_optional_email(payload.email)

    with _SETUP_LOCK:
        if session.exec(select(User).where(User.username == uname)).first():
            raise HTTPException(status_code=409, detail="Dieser Benutzername ist bereits vergeben.")
        if clean_email and session.exec(select(User).where(User.email == clean_email)).first():
            raise HTTPException(status_code=409, detail="Diese E-Mail-Adresse ist bereits registriert.")

        slug = (
            validate_requested_slug(session, payload.slug)
            if payload.slug and payload.slug.strip()
            else generate_unique_family_slug(session, fam_name)
        )
        family = Family(
            name=fam_name,
            slug=slug,
            plan="free",
            storage_quota_bytes=get_default_free_quota_bytes(),
            max_members=get_default_free_max_members(),
        )
        session.add(family)
        session.flush()

        admin_user = User(
            family_id=family.id,
            username=uname,
            email=clean_email,
            hashed_password=get_password_hash(pwd),
            role="admin",
        )
        session.add(admin_user)
        session.commit()
        session.refresh(admin_user)
        session.refresh(family)

    token = create_access_token(
        data={
            "sub": admin_user.username,
            "role": admin_user.role,
            "family_id": family.id,
            "tv": int(getattr(admin_user, "token_version", 0) or 0),
        }
    )
    _set_auth_cookie(response, request, token)
    workspace_url = build_family_workspace_url(family.slug)
    return {
        "id": admin_user.id,
        "username": admin_user.username,
        "email": admin_user.email,
        "role": admin_user.role,
        "family_id": family.id,
        "family_slug": family.slug,
        "workspace_url": workspace_url,
        "family": serialize_family_summary(session, family.id),
        "token": token,
    }


@router.post("/forgot-password")
def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    session: Session = Depends(get_session),
):
    """Generate a 1-hour password reset token and email it if SMTP is configured."""
    client_ip = get_real_client_ip(request)
    if not INVITE_RATE_LIMITER.check_and_record(f"forgot:{client_ip}"):
        raise HTTPException(status_code=429, detail="Zu viele Anfragen. Bitte später erneut versuchen.")

    ident = (payload.identifier or "").strip().lower()
    if ident:
        user = session.exec(
            select(User).where((User.email == ident) | (User.username == ident))
        ).first()
        if user and user.email:
            # Invalidate any prior unused reset tokens for this user
            prior_tokens = session.exec(
                select(PasswordResetToken).where(
                    PasswordResetToken.user_id == user.id,
                    PasswordResetToken.used == False,  # noqa: E712
                )
            ).all()
            for old_t in prior_tokens:
                old_t.used = True
                session.add(old_t)

            raw_token = secrets.token_urlsafe(32)
            token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
            prt = PasswordResetToken(
                user_id=user.id,
                token_hash=token_hash,
                expires_at=datetime.now(timezone.utc) + timedelta(hours=1),
                used=False,
            )
            session.add(prt)
            session.commit()

            app_domain = (os.getenv("APP_DOMAIN") or "").strip()
            base_domain = get_app_base_domain()
            if app_domain:
                base_url = f"https://{app_domain}"
            elif base_domain:
                base_url = f"https://{base_domain}"
            else:
                base_url = "http://localhost:3000"
            reset_url = f"{base_url}/login?reset_token={raw_token}"
            send_password_reset_email(user.email, user.username, reset_url)

    return {
        "ok": True,
        "message": "Falls ein Konto mit diesen Angaben existiert, wurde ein Link zum Zurücksetzen gesendet.",
    }


@router.post("/reset-password")
def reset_password(
    payload: ResetPasswordRequest,
    request: Request,
    session: Session = Depends(get_session),
):
    client_ip = get_real_client_ip(request)
    if not INVITE_RATE_LIMITER.check_and_record(f"reset:{client_ip}"):
        raise HTTPException(status_code=429, detail="Zu viele Anfragen. Bitte später erneut versuchen.")

    raw_token = (payload.token or "").strip()
    if not raw_token:
        raise HTTPException(status_code=400, detail="Ungültiger Reset-Token.")

    new_pwd = validate_password_strength(payload.new_password, min_length=8)
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    prt = session.exec(
        select(PasswordResetToken).where(PasswordResetToken.token_hash == token_hash)
    ).first()
    now = datetime.now(timezone.utc)
    if not prt or prt.used:
        raise HTTPException(status_code=400, detail="Reset-Link ist ungültig oder wurde bereits verwendet.")
    exp = prt.expires_at if prt.expires_at.tzinfo else prt.expires_at.replace(tzinfo=timezone.utc)
    if exp <= now:
        raise HTTPException(status_code=400, detail="Reset-Link ist abgelaufen.")

    user = session.get(User, prt.user_id)
    if not user:
        raise HTTPException(status_code=404, detail="Benutzer nicht gefunden.")

    user.hashed_password = get_password_hash(new_pwd)
    user.token_version = int(getattr(user, "token_version", 0) or 0) + 1
    prt.used = True
    session.add(user)
    session.add(prt)
    session.commit()
    return {"ok": True, "message": "Passwort erfolgreich zurückgesetzt."}

@router.patch("/preferences")
def update_user_preferences(
    payload: UserPreferencesUpdate,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    if payload.data_saver is not None:
        current_user.data_saver = bool(payload.data_saver)
    session.add(current_user)
    session.commit()
    session.refresh(current_user)
    return {"data_saver": bool(getattr(current_user, "data_saver", False))}

@router.post("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    response: Response,
    request: Request,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    client_ip = get_real_client_ip(request)
    if LOGIN_RATE_LIMITER.is_limited(f"chpw:{client_ip}"):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Zu viele Versuche. Bitte später erneut versuchen."
        )
    new_pwd = validate_password_strength(payload.new_password, min_length=8)
    if not verify_password(payload.current_password, current_user.hashed_password):
        LOGIN_RATE_LIMITER.record(f"chpw:{client_ip}")
        raise HTTPException(status_code=400, detail="Aktuelles Passwort ist nicht korrekt.")
    LOGIN_RATE_LIMITER.reset(f"chpw:{client_ip}")
    current_user.hashed_password = get_password_hash(new_pwd)
    current_user.token_version = int(getattr(current_user, "token_version", 0) or 0) + 1
    session.add(current_user)
    session.commit()
    fresh_token = create_access_token(
        data={
            "sub": current_user.username,
            "role": current_user.role,
            "tv": current_user.token_version,
        }
    )
    _set_auth_cookie(response, request, fresh_token)
    return {"status": "ok", "message": "Passwort erfolgreich geändert!"}

@router.get("/users", response_model=List[UserResponse])
def list_family_users(
    session: Session = Depends(get_session),
    admin: User = Depends(require_admin),
):
    fid = get_family_id(admin)
    return session.exec(select(User).where(User.family_id == fid).order_by(User.id.asc())).all()

@router.post("/users", response_model=UserResponse)
def create_family_user(
    payload: CreateFamilyUserRequest,
    session: Session = Depends(get_session),
    admin: User = Depends(require_admin),
):
    fid = get_family_id(admin)
    allowed, plan_status = user_has_feature(session, admin, "family_multi_user")
    if not allowed:
        raise_upgrade_required(
            code="FEATURE_UPGRADE_REQUIRED",
            feature="family_multi_user",
            plan=plan_status["plan"],
            message="Mehrere Familienmitglieder erfordern MiaMusica Family Cloud.",
        )
    check_family_member_limit(session, fid)
    uname = _validate_username(payload.username)
    pwd = validate_password_strength(payload.password, min_length=8)
    existing = session.exec(select(User).where(User.username == uname)).first()
    if existing:
        raise HTTPException(status_code=409, detail="Dieser Benutzername existiert bereits.")
    role = "admin" if payload.role == "admin" else "family"
    new_user = User(family_id=fid, username=uname, hashed_password=get_password_hash(pwd), role=role)
    session.add(new_user)
    session.commit()
    session.refresh(new_user)
    return new_user

class DeleteFamilyRequest(BaseModel):
    password: str


@router.get("/export-my-data")
def export_my_data(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Self-service JSON data export (Swiss revDSG Art. 28 / AGB §6 data portability)."""
    from app.models import (
        Track, Playlist, PlaylistItem, Favorite, RadioBookmark,
        PlayEvent, TrackMemory, FamilyTip, TrackLike, TrackDislike,
    )

    fid = get_family_id(current_user)
    fam = session.get(Family, fid)
    tracks = session.exec(select(Track).where(Track.family_id == fid)).all()
    playlists = [
        p for p in session.exec(select(Playlist).where(Playlist.family_id == fid)).all()
        if p.user_id == current_user.id or bool(getattr(p, "is_shared", False))
    ]
    pl_ids = [p.id for p in playlists if p.id is not None]
    pl_items = (
        session.exec(select(PlaylistItem).where(PlaylistItem.playlist_id.in_(pl_ids))).all()
        if pl_ids
        else []
    )
    favorites = session.exec(select(Favorite).where(Favorite.user_id == current_user.id)).all()
    likes = session.exec(select(TrackLike).where(TrackLike.user_id == current_user.id)).all()
    dislikes = session.exec(select(TrackDislike).where(TrackDislike.user_id == current_user.id)).all()
    memories = session.exec(select(TrackMemory).where(TrackMemory.family_id == fid)).all()
    tips = [
        tip for tip in session.exec(select(FamilyTip).where(FamilyTip.family_id == fid)).all()
        if tip.from_user_id == current_user.id
        or (getattr(tip, "to_username", "all") or "all") in ("all", current_user.username)
    ]
    bookmarks = session.exec(select(RadioBookmark).where(RadioBookmark.user_id == current_user.id)).all()
    play_events = session.exec(
        select(PlayEvent).where(PlayEvent.user_id == current_user.id).order_by(PlayEvent.played_at.desc()).limit(5000)
    ).all()

    return {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "user": {
            "id": current_user.id,
            "username": current_user.username,
            "email": current_user.email,
            "role": current_user.role,
            "family_id": fid,
            "created_at": current_user.created_at.isoformat() if current_user.created_at else None,
        },
        "family": {
            "id": fam.id,
            "name": fam.name,
            "slug": fam.slug,
            "plan": fam.plan,
            "created_at": fam.created_at.isoformat() if fam.created_at else None,
        } if fam else None,
        "tracks": [
            {
                "id": t.id,
                "title": t.title,
                "artist": t.artist,
                "album": t.album,
                "genre": t.genre,
                "release_year": getattr(t, "release_year", None),
                "duration": t.duration,
                "file_format": getattr(t, "file_format", None),
                "file_size_bytes": getattr(t, "file_size_bytes", None),
                "bpm": getattr(t, "bpm", None),
                "musical_key": getattr(t, "musical_key", None),
                "play_count": getattr(t, "play_count", 0),
                "created_at": t.created_at.isoformat() if getattr(t, "created_at", None) else None,
            }
            for t in tracks
        ],
        "playlists": [
            {
                "id": p.id,
                "name": p.name,
                "is_shared": bool(getattr(p, "is_shared", False)),
                "track_ids": [pi.track_id for pi in sorted(
                    [x for x in pl_items if x.playlist_id == p.id],
                    key=lambda x: x.position,
                )],
            }
            for p in playlists
        ],
        "favorite_track_ids": [f.track_id for f in favorites],
        "liked_track_ids": [l.track_id for l in likes],
        "disliked_track_ids": [d.track_id for d in dislikes],
        "memories": [
            {
                "track_id": m.track_id,
                "username": getattr(m, "username", None),
                "note": m.note,
                "created_at": m.created_at.isoformat() if m.created_at else None,
            }
            for m in memories
        ],
        "family_tips": [
            {
                "track_id": tip.track_id,
                "from_username": tip.from_username,
                "to_username": getattr(tip, "to_username", "all"),
                "message": tip.message,
                "created_at": tip.created_at.isoformat() if tip.created_at else None,
            }
            for tip in tips
        ],
        "radio_bookmarks": [
            {
                "title": getattr(b, "title", None),
                "artist": getattr(b, "artist", None),
                "station_name": getattr(b, "station_name", None),
                "created_at": b.created_at.isoformat() if getattr(b, "created_at", None) else None,
            }
            for b in bookmarks
        ],
        "recent_play_events": [
            {
                "track_id": pe.track_id,
                "played_at": pe.played_at.isoformat() if pe.played_at else None,
            }
            for pe in play_events
        ],
    }


@router.delete("/family")
def delete_own_family(
    payload: DeleteFamilyRequest,
    response: Response,
    request: Request,
    session: Session = Depends(get_session),
    admin: User = Depends(require_admin),
):
    """Self-service full deletion of a SaaS family workspace, all member accounts, active Stripe subs, and stored media files."""
    if not verify_password(payload.password or "", admin.hashed_password):
        raise HTTPException(status_code=403, detail="Passwort ist nicht korrekt.")

    fid = get_family_id(admin)
    if fid == 1:
        raise HTTPException(
            status_code=400,
            detail="Die Haupt-Instanz (Family #1) kann nicht per Self-Service gelöscht werden.",
        )

    from app.database import COVERS_DIR
    from app.models import (
        Track, Playlist, PlaylistItem, Favorite, RadioBookmark, ImportJob,
        PlayEvent, PartyQueueItem, TrackMemory, FamilyTip, FeatureEvent,
        GuestPartyPass, ShareLink, TrackLike, TrackDislike,
        RecommendationFeedback, RecommendationImpression,
        FeatureSuggestion, FeatureSuggestionVote, CustomRadioStation,
    )
    from app.routers.entitlements import cancel_stripe_subscriptions_for_customers
    from app.services.storage_service import storage_backend

    fam_obj = session.get(Family, fid)
    family_members = session.exec(select(User).where(User.family_id == fid)).all()
    member_ids = [u.id for u in family_members if u.id is not None]

    # Cancel any active/trialing Stripe subscriptions before deleting the workspace
    stripe_customer_ids = [
        getattr(u, "stripe_customer_id", None) for u in family_members
    ]
    if fam_obj and getattr(fam_obj, "stripe_customer_id", None):
        stripe_customer_ids.append(fam_obj.stripe_customer_id)
    cancelled_subs = cancel_stripe_subscriptions_for_customers(
        [cid for cid in stripe_customer_ids if cid]
    )

    # Delete all stored audio & cover files belonging to this family
    tracks = session.exec(select(Track).where(Track.family_id == fid)).all()
    track_ids = [t.id for t in tracks if t.id is not None]
    for tr in tracks:
        if tr.file_path:
            storage_backend.delete_stored_file(tr.file_path)
        if tr.cover_path:
            storage_backend.delete_stored_file(tr.cover_path)
            if tr.cover_path.startswith("/api/covers/"):
                cover_name = tr.cover_path.split("/api/covers/", 1)[1].split("?", 1)[0].strip()
                if cover_name and "/" not in cover_name and "\\" not in cover_name and ".." not in cover_name:
                    try:
                        cfile = (COVERS_DIR / cover_name).resolve()
                        if cfile.parent == COVERS_DIR.resolve() and cfile.is_file():
                            cfile.unlink(missing_ok=True)
                        tfile = (COVERS_DIR / "thumbs" / f"{cfile.stem}.webp").resolve()
                        if tfile.parent == (COVERS_DIR / "thumbs").resolve() and tfile.is_file():
                            tfile.unlink(missing_ok=True)
                    except Exception:
                        pass

    # Delete playlists & playlist items
    playlists = session.exec(select(Playlist).where(Playlist.family_id == fid)).all()
    for pl in playlists:
        for pi in session.exec(select(PlaylistItem).where(PlaylistItem.playlist_id == pl.id)).all():
            session.delete(pi)
        session.flush()
        session.delete(pl)

    # Delete suggestions & votes authored by family members
    if member_ids:
        for sug in session.exec(select(FeatureSuggestion).where(FeatureSuggestion.user_id.in_(member_ids))).all():
            for sv in session.exec(select(FeatureSuggestionVote).where(FeatureSuggestionVote.suggestion_id == sug.id)).all():
                session.delete(sv)
            session.flush()
            session.delete(sug)

    # Delete family-scoped rows
    for model in (
        ShareLink,
        GuestPartyPass,
        FamilyInvite,
        CustomRadioStation,
        PartyQueueItem,
        TrackMemory,
        FamilyTip,
        ImportJob,
    ):
        if hasattr(model, "family_id"):
            for row in session.exec(select(model).where(model.family_id == fid)).all():
                session.delete(row)

    # Delete user-scoped rows
    if member_ids:
        for model, col in (
            (Favorite, Favorite.user_id),
            (RadioBookmark, RadioBookmark.user_id),
            (PlayEvent, PlayEvent.user_id),
            (FeatureEvent, FeatureEvent.user_id),
            (TrackLike, TrackLike.user_id),
            (TrackDislike, TrackDislike.user_id),
            (RecommendationFeedback, RecommendationFeedback.user_id),
            (RecommendationImpression, RecommendationImpression.user_id),
            (FeatureSuggestionVote, FeatureSuggestionVote.user_id),
            (PasswordResetToken, PasswordResetToken.user_id),
        ):
            for row in session.exec(select(model).where(col.in_(member_ids))).all():
                session.delete(row)

    # Delete track-scoped orphans & tracks
    if track_ids:
        for model, col in (
            (PlaylistItem, PlaylistItem.track_id),
            (Favorite, Favorite.track_id),
            (PlayEvent, PlayEvent.track_id),
            (TrackLike, TrackLike.track_id),
            (TrackDislike, TrackDislike.track_id),
            (TrackMemory, TrackMemory.track_id),
            (FamilyTip, FamilyTip.track_id),
            (PartyQueueItem, PartyQueueItem.track_id),
            (RecommendationFeedback, RecommendationFeedback.track_id),
            (RecommendationImpression, RecommendationImpression.track_id),
        ):
            for row in session.exec(select(model).where(col.in_(track_ids))).all():
                session.delete(row)
        session.flush()

    for tr in tracks:
        session.delete(tr)
    session.flush()

    for u in session.exec(select(User).where(User.family_id == fid)).all():
        session.delete(u)
    session.flush()

    fam = session.get(Family, fid)
    if fam:
        session.delete(fam)
    session.commit()

    _clear_auth_cookie(response, request)
    return {
        "status": "deleted",
        "family_id": fid,
        "deleted_tracks": len(tracks),
        "deleted_users": len(member_ids),
        "cancelled_stripe_subscriptions": cancelled_subs,
    }


@router.delete("/users/{user_id}")
def delete_family_user(
    user_id: int,
    session: Session = Depends(get_session),
    admin: User = Depends(require_admin),
):
    if user_id == admin.id:
        raise HTTPException(status_code=400, detail="Du kannst deinen eigenen Admin-Account nicht löschen.")
    target = session.get(User, user_id)
    if not target or int(getattr(target, "family_id", 1) or 1) != get_family_id(admin):
        raise HTTPException(status_code=404, detail="Benutzer nicht gefunden.")

    from app.models import (
        Track, Playlist, PlaylistItem, Favorite, RadioBookmark, ImportJob,
        PlayEvent, PartyQueueItem, TrackMemory, FamilyTip, FeatureEvent,
        GuestPartyPass, ShareLink, TrackLike, TrackDislike,
        RecommendationFeedback, RecommendationImpression,
        FeatureSuggestion, FeatureSuggestionVote, CustomRadioStation,
    )
    # Nullify optional references
    for tr in session.exec(select(Track).where(Track.uploader_id == user_id)).all():
        tr.uploader_id = None
        session.add(tr)
    for pq in session.exec(select(PartyQueueItem).where(PartyQueueItem.added_by_user_id == user_id)).all():
        pq.added_by_user_id = None
        session.add(pq)
    for fe in session.exec(select(FeatureEvent).where(FeatureEvent.user_id == user_id)).all():
        fe.user_id = None
        session.add(fe)
    # Reassign shared family resources to deleting admin so they aren't lost
    for st in session.exec(select(CustomRadioStation).where(CustomRadioStation.created_by_user_id == user_id)).all():
        st.created_by_user_id = admin.id
        session.add(st)
    for inv in session.exec(select(FamilyInvite).where(FamilyInvite.created_by_user_id == user_id)).all():
        inv.created_by_user_id = admin.id
        session.add(inv)
    # Delete personal playlists (and items); reassign shared playlists to admin
    for pl in session.exec(select(Playlist).where(Playlist.user_id == user_id)).all():
        if bool(getattr(pl, "is_shared", False)):
            pl.user_id = admin.id
            session.add(pl)
        else:
            for pi in session.exec(select(PlaylistItem).where(PlaylistItem.playlist_id == pl.id)).all():
                session.delete(pi)
            session.flush()
            session.delete(pl)
    # Delete suggestions authored by user (and their votes)
    for sug in session.exec(select(FeatureSuggestion).where(FeatureSuggestion.user_id == user_id)).all():
        for sv in session.exec(select(FeatureSuggestionVote).where(FeatureSuggestionVote.suggestion_id == sug.id)).all():
            session.delete(sv)
        session.flush()
        session.delete(sug)
    # Delete remaining personal rows
    for model, col in (
        (Favorite, Favorite.user_id),
        (RadioBookmark, RadioBookmark.user_id),
        (ImportJob, ImportJob.user_id),
        (PlayEvent, PlayEvent.user_id),
        (TrackMemory, TrackMemory.user_id),
        (FamilyTip, FamilyTip.from_user_id),
        (GuestPartyPass, GuestPartyPass.created_by_user_id),
        (ShareLink, ShareLink.created_by_user_id),
        (TrackLike, TrackLike.user_id),
        (TrackDislike, TrackDislike.user_id),
        (RecommendationFeedback, RecommendationFeedback.user_id),
        (RecommendationImpression, RecommendationImpression.user_id),
        (FeatureSuggestionVote, FeatureSuggestionVote.user_id),
        (PasswordResetToken, PasswordResetToken.user_id),
    ):
        for row in session.exec(select(model).where(col == user_id)).all():
            session.delete(row)

    session.flush()
    session.delete(target)
    session.commit()
    return {"status": "ok"}


# ---------------------------------------------------------------------------
# First-Run Setup Wizard & Instance Settings (Open-Source Ready)
# ---------------------------------------------------------------------------
class SetupRequest(BaseModel):
    instance_name: str = "MiaMusica"
    username: str
    password: str


class SettingsUpdateRequest(BaseModel):
    instance_name: str


def _get_setting(session: Session, key: str, default: str = "") -> str:
    row = session.get(AppSetting, key)
    return row.value if row else default


def _set_setting(session: Session, key: str, value: str) -> None:
    row = session.get(AppSetting, key)
    if row:
        row.value = value
        row.updated_at = datetime.now(timezone.utc)
    else:
        row = AppSetting(key=key, value=value)
    session.add(row)


def _set_auth_cookie(response: Response, request: Request, token: str) -> None:
    is_secure = get_trusted_forwarded_proto(request) == "https"
    req_host = get_trusted_forwarded_host(request).split(":")[0].strip().lower()
    base_domain = get_app_base_domain()
    cookie_domain = (
        f".{base_domain}"
        if base_domain and (req_host == base_domain or req_host.endswith(f".{base_domain}"))
        else None
    )
    response.set_cookie(
        key="access_token",
        value=token,
        httponly=True,
        max_age=30 * 24 * 3600,
        samesite="lax",
        secure=is_secure,
        path="/",
        domain=cookie_domain,
    )


def _validate_username(raw: str) -> str:
    uname = raw.strip().lower()
    if len(uname) < 2 or len(uname) > 32 or not re.match(r"^[a-z0-9._-]+$", uname):
        raise HTTPException(
            status_code=400,
            detail="Benutzername muss 2–32 Zeichen lang sein (a-z, 0-9, ., _, -).",
        )
    return uname


@router.get("/setup-status")
def get_setup_status(session: Session = Depends(get_session)):
    has_user = session.exec(select(User).limit(1)).first() is not None
    return {
        "initialized": has_user,
        "allow_public_signup": _is_public_signup_enabled(),
        "app_base_domain": get_app_base_domain() or None,
    }


@router.get("/tenant-info")
def get_tenant_info(request: Request, session: Session = Depends(get_session)):
    """Resolve the active family workspace from the request's subdomain (e.g. sonounitaliano.miamusica.io)."""
    base_domain = get_app_base_domain()
    req_host = get_trusted_forwarded_host(request).split(":")[0].strip().lower()
    if not base_domain or not req_host.endswith(f".{base_domain}"):
        return {"found": False, "slug": None, "name": None}

    sub = req_host[: -(len(base_domain) + 1)].strip().lower()
    if not sub or "." in sub:
        return {"found": False, "slug": None, "name": None}

    fam = session.exec(select(Family).where(Family.slug == sub)).first()
    if not fam:
        return {"found": False, "slug": sub, "name": None}
    return {"found": True, "slug": fam.slug, "name": fam.name}


@router.post("/setup")
def run_first_setup(
    payload: SetupRequest,
    response: Response,
    request: Request,
    session: Session = Depends(get_session),
):
    client_ip = get_real_client_ip(request)
    if not SETUP_RATE_LIMITER.check_and_record(client_ip):
        raise HTTPException(status_code=429, detail="Zu viele Anfragen. Bitte später erneut versuchen.")

    with _SETUP_LOCK:
        if session.exec(select(User).limit(1)).first() is not None:
            raise HTTPException(status_code=403, detail="Einrichtung wurde bereits abgeschlossen.")

        uname = _validate_username(payload.username)
        pwd = validate_password_strength(payload.password, min_length=8)

        inst_name = (payload.instance_name or "MiaMusica").strip()[:60] or "MiaMusica"
        admin_user = User(username=uname, hashed_password=get_password_hash(pwd), role="admin")
        session.add(admin_user)
        _set_setting(session, "instance_name", inst_name)
        session.commit()
        session.refresh(admin_user)

    token = create_access_token(
        data={
            "sub": admin_user.username,
            "role": admin_user.role,
            "tv": int(getattr(admin_user, "token_version", 0) or 0),
        }
    )
    _set_auth_cookie(response, request, token)
    return {
        "id": admin_user.id,
        "username": admin_user.username,
        "role": admin_user.role,
        "instance_name": inst_name,
        "token": token,
    }


@router.get("/settings")
def get_instance_settings(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    return {"instance_name": _get_setting(session, "instance_name", "MiaMusica")}


@router.patch("/settings")
def update_instance_settings(
    payload: SettingsUpdateRequest,
    session: Session = Depends(get_session),
    admin: User = Depends(require_admin),
):
    from app.auth import is_superadmin
    if not is_superadmin(admin):
        raise HTTPException(status_code=403, detail="Superadmin privileges required")
    inst_name = payload.instance_name.strip()[:60]
    if not inst_name:
        raise HTTPException(status_code=400, detail="Name darf nicht leer sein.")
    _set_setting(session, "instance_name", inst_name)
    session.commit()
    return {"instance_name": inst_name}


# ---------------------------------------------------------------------------
# Family Invite Links & QR Codes
# ---------------------------------------------------------------------------
class CreateInviteRequest(BaseModel):
    label: str = "Familienmitglied"
    role: str = "family"
    max_uses: int = 1
    expires_in_days: int = 7


class AcceptInviteRequest(BaseModel):
    username: str
    password: str


def _is_invite_valid(inv: FamilyInvite) -> bool:
    now = datetime.now(timezone.utc)
    exp = inv.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    return inv.use_count < inv.max_uses and exp > now


@router.get("/invites")
def list_invites(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    fid = get_family_id(current_user)
    stmt = select(FamilyInvite).where(FamilyInvite.family_id == fid)
    if current_user.role != "admin":
        stmt = stmt.where(FamilyInvite.created_by_user_id == current_user.id)
    invites = session.exec(stmt.order_by(FamilyInvite.created_at.desc())).all()
    now = datetime.now(timezone.utc)
    result = []
    for inv in invites:
        exp = inv.expires_at if inv.expires_at.tzinfo else inv.expires_at.replace(tzinfo=timezone.utc)
        if inv.use_count >= inv.max_uses:
            inv_status = "used"
        elif exp <= now:
            inv_status = "expired"
        else:
            inv_status = "active"
        result.append({
            "id": inv.id,
            "token": inv.token,
            "label": inv.label,
            "role": inv.role,
            "max_uses": inv.max_uses,
            "use_count": inv.use_count,
            "expires_at": exp.isoformat(),
            "status": inv_status,
        })
    return result


@router.post("/invites")
def create_invite(
    payload: CreateInviteRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(require_feature("family_multi_user")),
):
    fid = get_family_id(current_user)
    check_family_member_limit(session, fid)
    role = "admin" if (current_user.role == "admin" and payload.role == "admin") else "family"
    max_uses = max(1, min(20, int(payload.max_uses or 1)))
    days = max(1, min(30, int(payload.expires_in_days or 7)))
    label = (payload.label or "Familienmitglied").strip()[:50] or "Familienmitglied"

    inv = FamilyInvite(
        family_id=get_family_id(current_user),
        token=secrets.token_urlsafe(24),
        label=label,
        role=role,
        created_by_user_id=current_user.id,
        max_uses=max_uses,
        use_count=0,
        expires_at=datetime.now(timezone.utc) + timedelta(days=days),
    )
    session.add(inv)
    session.commit()
    session.refresh(inv)
    return {
        "id": inv.id,
        "token": inv.token,
        "label": inv.label,
        "role": inv.role,
        "max_uses": inv.max_uses,
        "use_count": inv.use_count,
        "expires_at": inv.expires_at.isoformat(),
        "status": "active",
    }


@router.delete("/invites/{invite_id}")
def revoke_invite(
    invite_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    inv = session.get(FamilyInvite, invite_id)
    if not inv or int(getattr(inv, "family_id", 1) or 1) != get_family_id(current_user):
        raise HTTPException(status_code=404, detail="Einladung nicht gefunden.")
    if current_user.role != "admin" and inv.created_by_user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Keine Berechtigung für diese Einladung.")
    session.delete(inv)
    session.commit()
    return {"status": "ok"}


@router.get("/invite/{token}")
def check_invite(token: str, request: Request, session: Session = Depends(get_session)):
    client_ip = get_real_client_ip(request)
    if not INVITE_RATE_LIMITER.check_and_record(client_ip):
        raise HTTPException(status_code=429, detail="Zu viele Anfragen. Bitte später erneut versuchen.")

    inv = session.exec(select(FamilyInvite).where(FamilyInvite.token == token)).first()
    if not inv or not _is_invite_valid(inv):
        raise HTTPException(status_code=404, detail="Einladungslink ist ungültig oder abgelaufen.")
    return {
        "valid": True,
        "label": inv.label,
        "role": inv.role,
        "expires_at": inv.expires_at.isoformat(),
    }


@router.post("/invite/{token}/accept")
def accept_invite(
    token: str,
    payload: AcceptInviteRequest,
    response: Response,
    request: Request,
    session: Session = Depends(get_session),
):
    client_ip = get_real_client_ip(request)
    if not INVITE_RATE_LIMITER.check_and_record(client_ip):
        raise HTTPException(status_code=429, detail="Zu viele Anfragen. Bitte später erneut versuchen.")

    with _INVITE_LOCK:
        inv = session.exec(select(FamilyInvite).where(FamilyInvite.token == token)).first()
        if not inv or not _is_invite_valid(inv):
            raise HTTPException(status_code=404, detail="Einladungslink ist ungültig oder abgelaufen.")

        uname = _validate_username(payload.username)
        pwd = validate_password_strength(payload.password, min_length=8)

        if session.exec(select(User).where(User.username == uname)).first():
            raise HTTPException(status_code=409, detail="Dieser Benutzername ist bereits vergeben.")

        inv_fid = int(getattr(inv, "family_id", 1) or 1)
        check_family_member_limit(session, inv_fid)

        new_user = User(
            family_id=inv_fid,
            username=uname,
            hashed_password=get_password_hash(pwd),
            role=inv.role,
        )
        inv.use_count += 1
        session.add(new_user)
        session.add(inv)
        session.commit()
        session.refresh(new_user)

    jwt_token = create_access_token(
        data={
            "sub": new_user.username,
            "role": new_user.role,
            "tv": int(getattr(new_user, "token_version", 0) or 0),
        }
    )
    _set_auth_cookie(response, request, jwt_token)
    return {
        "id": new_user.id,
        "username": new_user.username,
        "role": new_user.role,
        "token": jwt_token,
    }
