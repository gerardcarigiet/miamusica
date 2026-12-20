import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional
import jwt
from passlib.context import CryptContext
from fastapi import Request, HTTPException, status, Depends
from sqlmodel import Session, select
from app.database import get_session, BASE_STORAGE
from app.models import User

_INSECURE_DEFAULTS = {
    "",
    "change-this-secret-key-in-production",
    "super-secret-family-music-key-change-in-prod",
}

def _load_or_create_secret_key() -> str:
    env_key = (os.getenv("SECRET_KEY") or "").strip()
    if env_key and env_key not in _INSECURE_DEFAULTS:
        return env_key
    secret_file = BASE_STORAGE / ".jwt_secret"
    try:
        if secret_file.exists():
            stored = secret_file.read_text(encoding="utf-8").strip()
            if len(stored) >= 32:
                return stored
        generated = secrets.token_hex(32)
        secret_file.write_text(generated, encoding="utf-8")
        try:
            os.chmod(secret_file, 0o600)
        except Exception:
            pass
        return generated
    except Exception:
        return secrets.token_hex(32)

SECRET_KEY = _load_or_create_secret_key()
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_DAYS = 30

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
# Precomputed valid bcrypt hash used to equalize response times for unknown usernames
DUMMY_PASSWORD_HASH = pwd_context.hash("miamusica-dummy-timing-guard-value")

def verify_password(plain_password: str, hashed_password: str) -> bool:
    if not plain_password or len(plain_password) > 128:
        return False
    try:
        return pwd_context.verify(plain_password, hashed_password)
    except Exception:
        return False

def get_password_hash(password: str) -> str:
    return pwd_context.hash(password)

def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    now = datetime.now(timezone.utc)
    if expires_delta:
        expire = now + expires_delta
    else:
        expire = now + timedelta(days=ACCESS_TOKEN_EXPIRE_DAYS)
    to_encode.update({"exp": expire, "iat": now})
    encoded_jwt = jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)
    return encoded_jwt

def get_current_user(request: Request, session: Session = Depends(get_session)) -> User:
    token = request.cookies.get("access_token")
    if not token:
        # Check authorization header fallback
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            token = auth_header.split(" ")[1]

    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
        )

    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        username: str = payload.get("sub")
        if username is None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")
    except jwt.PyJWTError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")

    statement = select(User).where(User.username == username)
    user = session.exec(statement).first()
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
    token_tv = payload.get("tv", 0)
    user_tv = int(getattr(user, "token_version", 0) or 0)
    if token_tv != user_tv:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired")
    return user

def require_admin(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin privileges required",
        )
    return current_user


def is_superadmin(user: User) -> bool:
    """Instance-wide operator check (distinct from tenant-level family admin).

    If SUPERADMIN_USERNAMES is set (comma-separated), only those admin accounts
    are superadmins. Otherwise only admins belonging to the default family (id=1)
    are treated as instance operators (self-registered SaaS families get id >= 2).
    """
    if getattr(user, "role", None) != "admin":
        return False
    raw = (os.getenv("SUPERADMIN_USERNAMES") or "").strip()
    if raw:
        allowed = {u.strip().lower() for u in raw.split(",") if u.strip()}
        return (getattr(user, "username", "") or "").strip().lower() in allowed
    return int(getattr(user, "family_id", 1) or 1) == 1


def require_superadmin(current_user: User = Depends(get_current_user)) -> User:
    if not is_superadmin(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Superadmin privileges required",
        )
    return current_user



