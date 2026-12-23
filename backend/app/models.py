from datetime import datetime, timezone
from typing import Optional
from sqlalchemy import BigInteger, Column
from sqlmodel import SQLModel, Field

def utcnow() -> datetime:
    return datetime.now(timezone.utc)

DEFAULT_FREE_STORAGE_QUOTA_BYTES = 5 * 1024 * 1024 * 1024  # 5 GB (Open Beta legacy default)
FREEMIUM_FREE_STORAGE_QUOTA_BYTES = 3 * 1024 * 1024 * 1024  # 3 GB (Freemium Free tier)
FAMILY_CLOUD_STORAGE_QUOTA_BYTES = 100 * 1024 * 1024 * 1024  # 100 GB
FREEMIUM_FREE_MAX_MEMBERS = 1
FAMILY_CLOUD_MAX_MEMBERS = 6


class Family(SQLModel, table=True):
    """Multi-tenant family workspace isolating users, libraries, playlists, and storage quotas."""
    id: Optional[int] = Field(default=None, primary_key=True)
    name: str = Field(default="Meine Familie")
    slug: str = Field(index=True, unique=True)
    plan: str = Field(default="free")  # "free" | "pro" | "family_cloud"
    storage_quota_bytes: int = Field(
        default=DEFAULT_FREE_STORAGE_QUOTA_BYTES,
        sa_column=Column(BigInteger, nullable=False, default=DEFAULT_FREE_STORAGE_QUOTA_BYTES),
    )
    max_members: int = Field(default=2)
    stripe_customer_id: Optional[str] = Field(default=None, index=True)
    created_at: datetime = Field(default_factory=utcnow)


class User(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    family_id: int = Field(default=1, foreign_key="family.id", index=True)
    username: str = Field(index=True, unique=True)
    email: Optional[str] = Field(default=None, index=True)
    hashed_password: str
    role: str = Field(default="family")  # "admin" or "family"
    skin_plays: int = Field(default=0)
    unlocked_skins_json: str = Field(default="[]")
    all_worlds_pass: bool = Field(default=False)
    early_adopter: bool = Field(default=True)
    pro_studio: bool = Field(default=False)
    family_cloud: bool = Field(default=False)
    stripe_customer_id: Optional[str] = Field(default=None, index=True)
    data_saver: bool = Field(default=False)
    audio_prefs_json: str = Field(default="{}")
    token_version: int = Field(default=0)
    created_at: Optional[datetime] = Field(default_factory=utcnow)

class Track(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    family_id: int = Field(default=1, foreign_key="family.id", index=True)
    title: str = Field(index=True)
    artist: str = Field(default="Unknown Artist", index=True)
    album: str = Field(default="Unknown Album", index=True)
    genre: Optional[str] = Field(default="Unbekannt", index=True)
    duration: float = Field(default=0.0)
    file_path: str
    file_size_bytes: int = Field(
        default=0,
        sa_column=Column(BigInteger, nullable=False, default=0),
    )
    cover_path: Optional[str] = None
    file_format: str = Field(default="mp3")
    lyrics: Optional[str] = Field(default=None)
    youtube_url: Optional[str] = Field(default=None)
    uploader_id: Optional[int] = Field(default=None, foreign_key="user.id")
    audio_fingerprint: Optional[str] = Field(default=None, index=True)
    play_count: int = Field(default=0, index=True)
    bpm: Optional[float] = Field(default=None, index=True)
    musical_key: Optional[str] = Field(default=None)
    camelot_key: Optional[str] = Field(default=None, index=True)
    energy: Optional[float] = Field(default=None)
    danceability: Optional[float] = Field(default=None)
    valence: Optional[float] = Field(default=None)
    mood_label: Optional[str] = Field(default=None, index=True)
    loudness_lufs: Optional[float] = Field(default=None)
    replay_gain_db: Optional[float] = Field(default=None)
    waveform_json: Optional[str] = Field(default=None)
    release_year: Optional[int] = Field(default=None, index=True)
    exclude_from_shuffle: bool = Field(default=False)
    tags: Optional[str] = Field(default=None)
    track_number: Optional[int] = Field(default=None)
    disc_number: Optional[int] = Field(default=None)
    album_artist: Optional[str] = Field(default=None, index=True)
    intro_start_sec: Optional[float] = Field(default=None)
    outro_start_sec: Optional[float] = Field(default=None)
    created_at: datetime = Field(default_factory=utcnow)

class Playlist(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    family_id: int = Field(default=1, foreign_key="family.id", index=True)
    name: str
    user_id: int = Field(foreign_key="user.id")
    is_shared: bool = Field(default=False)
    created_at: datetime = Field(default_factory=utcnow)

class PlaylistItem(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    playlist_id: int = Field(foreign_key="playlist.id")
    track_id: int = Field(foreign_key="track.id")
    position: int = Field(default=0)

class Favorite(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    track_id: int = Field(foreign_key="track.id", index=True)
    created_at: datetime = Field(default_factory=utcnow)

class RadioStation(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    family_id: Optional[int] = Field(default=None, foreign_key="family.id", index=True)
    name: str = Field(index=True)
    stream_url: str
    genre: str = Field(default="General")
    logo_url: Optional[str] = None
    created_at: datetime = Field(default_factory=utcnow)

class ArtistStory(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    artist_name: str = Field(index=True)
    track_title: Optional[str] = Field(default=None, index=True)
    story_1: str
    story_2: str
    story_3: str
    source_info: Optional[str] = Field(default="Wikipedia / MusicBrainz")
    created_at: datetime = Field(default_factory=utcnow)

class RadioBookmark(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    title: str = Field(index=True)
    artist: str = Field(default="Unknown Artist", index=True)
    station_name: str = Field(default="Radio Stream")
    created_at: datetime = Field(default_factory=utcnow)

class ImportJob(SQLModel, table=True):
    id: str = Field(primary_key=True)
    family_id: int = Field(default=1, foreign_key="family.id", index=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    url: Optional[str] = None
    status: str = Field(default="pending", index=True)
    progress: int = Field(default=0)
    title: Optional[str] = None
    artist: Optional[str] = None
    track_id: Optional[int] = None
    cover_path: Optional[str] = None
    error: Optional[str] = None
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)

class RadioHistory(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    station_name: str = Field(index=True)
    title: str = Field(index=True)
    artist: str = Field(default="Unknown Artist", index=True)
    played_at: datetime = Field(default_factory=utcnow)


class PlayEvent(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    track_id: int = Field(foreign_key="track.id", index=True)
    played_seconds: Optional[float] = Field(default=None)
    track_duration: Optional[float] = Field(default=None)
    completed: bool = Field(default=False)
    skipped: bool = Field(default=False)
    source: str = Field(default="manual")  # "manual" | "queue" | "autoplay"
    played_at: datetime = Field(default_factory=utcnow, index=True)


class PartyQueueItem(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    family_id: int = Field(default=1, foreign_key="family.id", index=True)
    track_id: int = Field(foreign_key="track.id", index=True)
    added_by_user_id: Optional[int] = Field(default=None, foreign_key="user.id")
    added_by_username: str = Field(default="Familie")
    votes: int = Field(default=1)
    created_at: datetime = Field(default_factory=utcnow, index=True)


class AppSetting(SQLModel, table=True):
    key: str = Field(primary_key=True)
    value: str = Field(default="")
    updated_at: datetime = Field(default_factory=utcnow)


class FamilyInvite(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    family_id: int = Field(default=1, foreign_key="family.id", index=True)
    token: str = Field(index=True, unique=True)
    label: str = Field(default="Familienmitglied")
    role: str = Field(default="family")  # "family" or "admin"
    created_by_user_id: int = Field(foreign_key="user.id")
    max_uses: int = Field(default=1)
    use_count: int = Field(default=0)
    expires_at: datetime
    created_at: datetime = Field(default_factory=utcnow)


class TrackMemory(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    family_id: int = Field(default=1, foreign_key="family.id", index=True)
    track_id: int = Field(foreign_key="track.id", index=True)
    user_id: int = Field(foreign_key="user.id")
    username: str = Field(default="Familie")
    note: str
    created_at: datetime = Field(default_factory=utcnow)


class FamilyTip(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    family_id: int = Field(default=1, foreign_key="family.id", index=True)
    track_id: int = Field(foreign_key="track.id", index=True)
    from_user_id: int = Field(foreign_key="user.id")
    from_username: str = Field(default="Familie")
    to_username: str = Field(default="all", index=True)  # "all" or specific username
    message: str = Field(default="")
    created_at: datetime = Field(default_factory=utcnow, index=True)


class FeatureEvent(SQLModel, table=True):
    """Privacy-friendly, local-only feature usage counter (zero third-party tracking)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: Optional[int] = Field(default=None, foreign_key="user.id", index=True)
    feature_key: str = Field(index=True)
    created_at: datetime = Field(default_factory=utcnow, index=True)


class GlobalTrendPulse(SQLModel, table=True):
    """100% anonymous aggregate trend counters (no user IDs, no IPs, no emails)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    kind: str = Field(index=True)  # "track" | "skin" | "radio"
    label: str = Field(index=True)
    sublabel: str = Field(default="")
    count: int = Field(default=1)
    day_bucket: str = Field(index=True)  # YYYY-MM-DD
    updated_at: datetime = Field(default_factory=utcnow)


class GuestPartyPass(SQLModel, table=True):
    """Time-limited QR pass allowing BBQ/party guests to request & upvote songs without an account."""
    id: Optional[int] = Field(default=None, primary_key=True)
    family_id: int = Field(default=1, foreign_key="family.id", index=True)
    token: str = Field(index=True, unique=True)
    label: str = Field(default="Familien-Party")
    created_by_user_id: int = Field(foreign_key="user.id")
    expires_at: datetime
    active: bool = Field(default=True)
    created_at: datetime = Field(default_factory=utcnow)


class ShareLink(SQLModel, table=True):
    """Time-limited public listening link (default 7 days) for a single track or playlist."""
    id: Optional[int] = Field(default=None, primary_key=True)
    family_id: int = Field(default=1, foreign_key="family.id", index=True)
    token: str = Field(index=True, unique=True)
    kind: str = Field(default="track")  # "track" | "playlist"
    target_id: int = Field(index=True)
    created_by_user_id: int = Field(foreign_key="user.id")
    created_by_username: str = Field(default="Familie")
    expires_at: datetime
    play_count: int = Field(default=0)
    created_at: datetime = Field(default_factory=utcnow)


class TrackLike(SQLModel, table=True):
    """Per-user track like (strictly scoped to user_id; automatically set when favoriting)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    track_id: int = Field(foreign_key="track.id", index=True)
    created_at: datetime = Field(default_factory=utcnow)


class TrackDislike(SQLModel, table=True):
    """Per-user track dislike (strictly scoped to user_id, reversible anytime)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    track_id: int = Field(foreign_key="track.id", index=True)
    created_at: datetime = Field(default_factory=utcnow)


class RecommendationFeedback(SQLModel, table=True):
    """Per-user recommendation feedback (like/dislike/dismiss) synced across all devices."""
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    source: str = Field(default="library")  # "library" | "external"
    track_id: Optional[int] = Field(default=None, index=True)
    artist: str = Field(default="")
    title: str = Field(default="")
    norm_key: str = Field(default="", index=True)  # f"{norm_artist}::{norm_title}"
    action: str = Field(default="like")  # "like" | "dislike" | "dismiss"
    created_at: datetime = Field(default_factory=utcnow)


class RecommendationImpression(SQLModel, table=True):
    """Per-user history of recently shown recommendations to enforce a freshness cooldown."""
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    source: str = Field(default="library", index=True)  # "library" | "external"
    track_id: Optional[int] = Field(default=None, index=True)
    norm_key: str = Field(default="", index=True)  # f"{norm_artist}::{norm_title}"
    shown_at: datetime = Field(default_factory=utcnow, index=True)


class FeatureSuggestion(SQLModel, table=True):
    """User-submitted feature ideas, comments, bug reports, and optional voice messages."""
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    username: str = Field(default="Familie")
    category: str = Field(default="feature")  # "feature" | "design" | "bug" | "other"
    text: str = Field(default="")
    audio_filename: Optional[str] = Field(default=None)
    audio_mime: Optional[str] = Field(default=None)
    audio_duration_sec: Optional[int] = Field(default=None)
    status: str = Field(default="new")  # "new" | "planned" | "done" | "declined"
    admin_reply: Optional[str] = Field(default=None)
    created_at: datetime = Field(default_factory=utcnow)


class FeatureSuggestionVote(SQLModel, table=True):
    """1-per-user upvote on a FeatureSuggestion."""
    id: Optional[int] = Field(default=None, primary_key=True)
    suggestion_id: int = Field(foreign_key="featuresuggestion.id", index=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    created_at: datetime = Field(default_factory=utcnow)


class CustomRadioStation(SQLModel, table=True):
    """User-created 24/7 nonstop live radio station seeded by 5-10 tracks."""
    id: Optional[int] = Field(default=None, primary_key=True)
    family_id: int = Field(default=1, foreign_key="family.id", index=True)
    name: str = Field(index=True)
    description: str = Field(default="")
    seed_track_ids_json: str = Field(default="[]")
    blocked_track_ids_json: str = Field(default="[]")
    blocked_artists_json: str = Field(default="[]")
    theme_keywords: str = Field(default="")
    theme_strict: bool = Field(default=False)
    variety: float = Field(default=0.35)
    stream_token: str = Field(index=True, unique=True)
    created_by_user_id: int = Field(foreign_key="user.id", index=True)
    created_by_username: str = Field(default="Familie")
    created_at: datetime = Field(default_factory=utcnow)


class PasswordResetToken(SQLModel, table=True):
    """One-time password reset token for SaaS self-service account recovery."""
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    token_hash: str = Field(index=True, unique=True)
    expires_at: datetime
    used: bool = Field(default=False)
    created_at: datetime = Field(default_factory=utcnow)


class StripeWebhookEvent(SQLModel, table=True):
    """Durable idempotency log for processed Stripe webhook events (survives restarts/deploys)."""
    event_id: str = Field(primary_key=True)
    event_type: str = Field(default="")
    processed_at: datetime = Field(default_factory=utcnow, index=True)


class TvDevice(SQLModel, table=True):
    """Paired TV / Fire TV Stick receiver controlled remotely via OptiSigns-style pairing code."""
    id: Optional[int] = Field(default=None, primary_key=True)
    family_id: Optional[int] = Field(default=None, foreign_key="family.id", index=True)
    paired_by_user_id: Optional[int] = Field(default=None, foreign_key="user.id", index=True)
    name: str = Field(default="Wohnzimmer TV")
    pairing_code: str = Field(index=True, unique=True)
    poll_secret: str = Field(default="")
    device_token: Optional[str] = Field(default=None, index=True, unique=True)
    status: str = Field(default="pending", index=True)  # pending | paired | revoked
    created_at: datetime = Field(default_factory=utcnow)
    paired_at: Optional[datetime] = Field(default=None)
    last_seen_at: Optional[datetime] = Field(default=None)
    current_state_json: str = Field(default="{}")
    pending_command_json: str = Field(default="{}")
    command_seq: int = Field(default=0)


class VoucherCode(SQLModel, table=True):
    """Single-use gift/partner voucher code (e.g. CD-Retter Box or store card) for Family Cloud."""
    id: Optional[int] = Field(default=None, primary_key=True)
    code: str = Field(index=True, unique=True)
    product: str = Field(default="family_cloud")
    months: int = Field(default=12)
    partner_slug: Optional[str] = Field(default=None, index=True)
    label: str = Field(default="CD-Retter · 1 Jahr Family Cloud")
    created_by_user_id: Optional[int] = Field(default=None, foreign_key="user.id")
    created_at: datetime = Field(default_factory=utcnow)
    expires_at: Optional[datetime] = Field(default=None)
    redeemed_by_user_id: Optional[int] = Field(default=None, foreign_key="user.id")
    redeemed_by_family_id: Optional[int] = Field(default=None, foreign_key="family.id", index=True)
    redeemed_at: Optional[datetime] = Field(default=None)
    valid_until: Optional[datetime] = Field(default=None)






