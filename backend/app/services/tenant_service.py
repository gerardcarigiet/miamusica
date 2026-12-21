"""Multi-Tenant Family Workspace & Storage Quota Service."""

import os
import re
import secrets
from typing import Any, Dict, Optional

from fastapi import HTTPException
from sqlalchemy import func
from sqlmodel import Session, select

from app.models import (
    DEFAULT_FREE_STORAGE_QUOTA_BYTES,
    FAMILY_CLOUD_MAX_MEMBERS,
    FAMILY_CLOUD_STORAGE_QUOTA_BYTES,
    FREEMIUM_FREE_MAX_MEMBERS,
    FREEMIUM_FREE_STORAGE_QUOTA_BYTES,
    Family,
    Track,
    User,
)
from app.services.plan_service import get_release_mode, raise_upgrade_required


RESERVED_FAMILY_SLUGS = {
    "www",
    "app",
    "api",
    "stats",
    "umami",
    "mail",
    "smtp",
    "imap",
    "pop",
    "ftp",
    "cdn",
    "static",
    "assets",
    "media",
    "files",
    "admin",
    "root",
    "support",
    "help",
    "docs",
    "status",
    "blog",
    "billing",
    "auth",
    "login",
    "signup",
    "register",
    "account",
    "miamusica",
    "default",
    "test",
    "demo",
    "staging",
    "dev",
}


def get_app_base_domain() -> str:
    """Return configured wildcard SaaS base domain (e.g. 'miamusica.io'), or empty string."""
    return (os.getenv("APP_BASE_DOMAIN") or "").strip().lower().lstrip(".")


def build_family_workspace_url(slug: str) -> Optional[str]:
    base = get_app_base_domain()
    if not base or not slug or slug in RESERVED_FAMILY_SLUGS:
        return None
    return f"https://{slug}.{base}"


def get_family_id(user: User) -> int:
    return int(getattr(user, "family_id", None) or 1)


def slugify_family_name(name: str) -> str:
    clean = re.sub(r"[^a-z0-9]+", "-", (name or "familie").strip().lower()).strip("-")
    clean = clean[:40].strip("-") or "familie"
    if clean in RESERVED_FAMILY_SLUGS:
        clean = f"{clean}-family"
    return clean


def validate_requested_slug(session: Session, raw_slug: str) -> str:
    slug = re.sub(r"[^a-z0-9-]", "", (raw_slug or "").strip().lower()).strip("-")
    if len(slug) < 3 or len(slug) > 40 or not re.match(r"^[a-z0-9][a-z0-9-]*[a-z0-9]$", slug):
        raise HTTPException(
            status_code=400,
            detail="Wunsch-Adresse muss 3–40 Zeichen lang sein (nur Kleinbuchstaben, Zahlen und Bindestrich).",
        )
    if slug in RESERVED_FAMILY_SLUGS:
        raise HTTPException(
            status_code=400,
            detail=f"Die Adresse '{slug}' ist reserviert. Bitte wähle eine andere.",
        )
    exists = session.exec(select(Family).where(Family.slug == slug)).first()
    if exists:
        raise HTTPException(
            status_code=409,
            detail=f"Die Adresse '{slug}' ist leider schon vergeben.",
        )
    return slug


def generate_unique_family_slug(session: Session, name: str) -> str:
    base = slugify_family_name(name)
    candidate = base
    for _ in range(10):
        exists = session.exec(select(Family).where(Family.slug == candidate)).first()
        if not exists:
            return candidate
        candidate = f"{base}-{secrets.token_hex(2)}"
    return f"{base}-{secrets.token_hex(4)}"


def get_default_free_quota_bytes() -> int:
    if get_release_mode() == "freemium":
        return FREEMIUM_FREE_STORAGE_QUOTA_BYTES
    return DEFAULT_FREE_STORAGE_QUOTA_BYTES


def get_default_free_max_members(family_id: int = 0) -> int:
    if get_release_mode() == "freemium":
        return FREEMIUM_FREE_MAX_MEMBERS
    return 8 if family_id == 1 else 2


def get_effective_storage_quota_bytes(fam: Family) -> int:
    if fam.plan == "family_cloud":
        return int(fam.storage_quota_bytes or FAMILY_CLOUD_STORAGE_QUOTA_BYTES)
    if get_release_mode() == "freemium":
        stored = int(fam.storage_quota_bytes or FREEMIUM_FREE_STORAGE_QUOTA_BYTES)
        return min(stored, FREEMIUM_FREE_STORAGE_QUOTA_BYTES)
    return int(fam.storage_quota_bytes or DEFAULT_FREE_STORAGE_QUOTA_BYTES)


def get_effective_max_members(fam: Family) -> int:
    if fam.plan == "family_cloud":
        if get_release_mode() == "freemium":
            return FAMILY_CLOUD_MAX_MEMBERS
        return int(fam.max_members or FAMILY_CLOUD_MAX_MEMBERS)
    if get_release_mode() == "freemium":
        return FREEMIUM_FREE_MAX_MEMBERS
    return int(fam.max_members or 2)


def get_or_create_family(session: Session, family_id: int) -> Family:
    fam = session.get(Family, family_id)
    if fam:
        return fam
    fam = Family(
        id=family_id,
        name="Meine Familie",
        slug="default" if family_id == 1 else f"family-{family_id}",
        plan="free",
        storage_quota_bytes=get_default_free_quota_bytes(),
        max_members=get_default_free_max_members(family_id),
    )
    session.add(fam)
    session.commit()
    session.refresh(fam)
    return fam


def get_family_storage_usage_bytes(session: Session, family_id: int) -> int:
    total = session.exec(
        select(func.coalesce(func.sum(Track.file_size_bytes), 0)).where(Track.family_id == family_id)
    ).one()
    return int(total or 0)


def get_family_member_count(session: Session, family_id: int) -> int:
    count = session.exec(
        select(func.count()).select_from(User).where(User.family_id == family_id)
    ).one()
    return int(count or 0)


def should_enforce_quotas() -> bool:
    raw = (os.getenv("ENFORCE_STORAGE_QUOTAS") or "").strip().lower()
    if raw in ("1", "true", "yes"):
        return True
    if raw in ("0", "false", "no"):
        return False
    mode = (os.getenv("APP_RELEASE_MODE") or "open_beta").strip().lower()
    return mode == "freemium"


def check_family_member_limit(
    session: Session,
    family_id: int,
    enforce: Optional[bool] = None,
) -> Dict[str, Any]:
    """Return family member count stats and raise 402 MEMBER_LIMIT_REACHED if limit is exceeded."""
    fam = get_or_create_family(session, family_id)
    members = get_family_member_count(session, family_id)
    max_members = get_effective_max_members(fam)
    active_enforce = should_enforce_quotas() if enforce is None else enforce

    if active_enforce and members >= max_members:
        raise_upgrade_required(
            code="MEMBER_LIMIT_REACHED",
            feature="family_multi_user",
            plan=fam.plan,
            message=(
                f"Mitglieder-Limit erreicht ({members}/{max_members}). "
                f"Upgrade auf MiaMusica Family Cloud für bis zu {FAMILY_CLOUD_MAX_MEMBERS} Familienmitglieder."
            ),
            extra={
                "member_count": members,
                "max_members": max_members,
                "upgrade_product": "family_cloud",
            },
        )

    return {
        "family_id": fam.id,
        "plan": fam.plan,
        "member_count": members,
        "max_members": max_members,
    }


def check_family_storage_quota(
    session: Session,
    family_id: int,
    incoming_bytes: int = 0,
    enforce: Optional[bool] = None,
) -> Dict[str, Any]:
    """Return family storage stats and raise 402 if quota enforcement is active and exceeded."""
    fam = get_or_create_family(session, family_id)
    used = get_family_storage_usage_bytes(session, family_id)
    quota = get_effective_storage_quota_bytes(fam)
    projected = used + max(0, int(incoming_bytes or 0))
    active_enforce = should_enforce_quotas() if enforce is None else enforce

    if active_enforce and quota > 0 and projected > quota:
        used_gb = round(used / (1024 ** 3), 2)
        quota_gb = round(quota / (1024 ** 3), 2)
        raise_upgrade_required(
            code="STORAGE_QUOTA_EXCEEDED",
            feature="storage_quota",
            plan=fam.plan,
            message=(
                f"Familienspeicher voll ({used_gb} GB / {quota_gb} GB). "
                "Upgrade auf MiaMusica Family Cloud (100 GB) für mehr Speicherplatz."
            ),
            extra={
                "storage_used_bytes": used,
                "storage_quota_bytes": quota,
                "incoming_bytes": incoming_bytes,
                "upgrade_product": "family_cloud",
            },
        )

    return {
        "family_id": fam.id,
        "plan": fam.plan,
        "storage_used_bytes": used,
        "storage_quota_bytes": quota,
        "storage_used_pct": round((used / quota) * 100.0, 1) if quota > 0 else 0.0,
    }


def apply_family_cloud_entitlement(session: Session, user: User, enabled: bool) -> Family:
    """Sync a user's family_cloud entitlement with their Family workspace quota and plan."""
    fid = get_family_id(user)
    fam = get_or_create_family(session, fid)
    if enabled:
        fam.plan = "family_cloud"
        fam.storage_quota_bytes = FAMILY_CLOUD_STORAGE_QUOTA_BYTES
        fam.max_members = FAMILY_CLOUD_MAX_MEMBERS
    else:
        # Only downgrade family if no other member holds active family_cloud
        other_paid = session.exec(
            select(User).where(
                User.family_id == fid,
                User.id != user.id,
                User.family_cloud == True,
            )
        ).first()
        if not other_paid:
            fam.plan = "pro" if user.pro_studio else "free"
            fam.storage_quota_bytes = get_default_free_quota_bytes()
            fam.max_members = get_default_free_max_members(fid)
    session.add(fam)
    session.commit()
    session.refresh(fam)
    return fam


def serialize_family_summary(session: Session, family_id: int) -> Dict[str, Any]:
    fam = get_or_create_family(session, family_id)
    used = get_family_storage_usage_bytes(session, family_id)
    quota = get_effective_storage_quota_bytes(fam)
    members = get_family_member_count(session, family_id)
    max_members = get_effective_max_members(fam)
    return {
        "id": fam.id,
        "name": fam.name,
        "slug": fam.slug,
        "workspace_url": build_family_workspace_url(fam.slug),
        "plan": fam.plan,
        "storage_used_bytes": used,
        "storage_quota_bytes": quota,
        "storage_used_pct": round((used / quota) * 100.0, 1) if quota > 0 else 0.0,
        "member_count": members,
        "max_members": max_members,
    }
