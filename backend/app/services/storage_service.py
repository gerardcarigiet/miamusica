import gzip
import os
import shutil
import sqlite3
import subprocess
from abc import ABC, abstractmethod
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from app.database import AUDIO_DIR, BACKUPS_DIR, COVERS_DIR, DATABASE_URL, DB_PATH, IS_POSTGRES


class StorageBackend(ABC):
    """Abstract storage adapter separating audio/cover persistence from business logic.
    Allows swapping local disk for S3 / Cloudflare R2 in multi-tenant SaaS deployments.
    """

    @abstractmethod
    def get_audio_storage_bytes(self) -> int:
        ...

    @abstractmethod
    def get_cover_storage_bytes(self) -> int:
        ...

    @abstractmethod
    def list_backups(self) -> List[Dict[str, Any]]:
        ...

    @abstractmethod
    def create_db_backup(self, max_keep: int = 10) -> Dict[str, Any]:
        ...

    @property
    def is_s3_enabled(self) -> bool:
        return False

    def store_audio_file(self, local_path: Path, family_id: int, filename: str) -> str:
        """Persist an uploaded audio file and return its stored path/URI."""
        return str(local_path)

    def get_presigned_stream_url(self, file_path: str, expires_in: int = 3600) -> Optional[str]:
        return None

    def delete_stored_file(self, file_path: str) -> None:
        try:
            p = Path(file_path)
            if p.exists() and p.is_file():
                p.unlink(missing_ok=True)
        except Exception:
            pass


class LocalDiskStorage(StorageBackend):
    def _dir_size_bytes(self, directory: Path) -> int:
        total = 0
        try:
            if directory.exists():
                for entry in directory.iterdir():
                    if entry.is_file():
                        total += entry.stat().st_size
        except Exception:
            pass
        return total

    def get_audio_storage_bytes(self) -> int:
        return self._dir_size_bytes(AUDIO_DIR)

    def get_cover_storage_bytes(self) -> int:
        return self._dir_size_bytes(COVERS_DIR)

    def list_backups(self) -> List[Dict[str, Any]]:
        BACKUPS_DIR.mkdir(parents=True, exist_ok=True)
        items: List[Dict[str, Any]] = []
        candidates = list(BACKUPS_DIR.glob("music_backup_*.db")) + list(BACKUPS_DIR.glob("music_backup_*.sql.gz"))
        for p in sorted(candidates, key=lambda x: x.name, reverse=True):
            try:
                st = p.stat()
                items.append({
                    "filename": p.name,
                    "size_kb": round(st.st_size / 1024.0, 1),
                    "created_at": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
                })
            except Exception:
                pass
        return items

    def create_db_backup(self, max_keep: int = 10) -> Dict[str, Any]:
        BACKUPS_DIR.mkdir(parents=True, exist_ok=True)
        ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")

        if IS_POSTGRES:
            from urllib.parse import urlparse, urlunparse
            pg_dump_bin = shutil.which("pg_dump")
            if not pg_dump_bin:
                raise RuntimeError("pg_dump binary not found in container")
            dest = BACKUPS_DIR / f"music_backup_{ts}.sql.gz"
            pg_dump_url = DATABASE_URL.replace("postgresql+psycopg2://", "postgresql://", 1)
            parsed = urlparse(pg_dump_url)
            env = os.environ.copy()
            if parsed.password:
                env["PGPASSWORD"] = parsed.password
            netloc = parsed.hostname or ""
            if parsed.username:
                netloc = f"{parsed.username}@{netloc}"
            if parsed.port:
                netloc = f"{netloc}:{parsed.port}"
            safe_pg_url = urlunparse((parsed.scheme, netloc, parsed.path, parsed.params, parsed.query, parsed.fragment))
            tmp_dest = dest.with_suffix(".gz.tmp")
            proc = subprocess.Popen(
                [pg_dump_bin, "--no-owner", "--no-acl", safe_pg_url],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                env=env,
            )
            try:
                assert proc.stdout is not None
                with gzip.open(tmp_dest, "wb") as gz:
                    while True:
                        chunk = proc.stdout.read(65536)
                        if not chunk:
                            break
                        gz.write(chunk)
                _, stderr_bytes = proc.communicate(timeout=120)
                if proc.returncode != 0:
                    tmp_dest.unlink(missing_ok=True)
                    err_msg = (stderr_bytes or b"").decode("utf-8", errors="replace").strip()
                    raise RuntimeError(f"pg_dump failed: {err_msg}")
                tmp_dest.replace(dest)
            except Exception:
                proc.kill()
                tmp_dest.unlink(missing_ok=True)
                raise
            all_backups = sorted(BACKUPS_DIR.glob("music_backup_*.sql.gz"), reverse=True)
        else:
            dest = BACKUPS_DIR / f"music_backup_{ts}.db"
            src_conn = sqlite3.connect(str(DB_PATH), timeout=15)
            dst_conn = sqlite3.connect(str(dest))
            try:
                src_conn.backup(dst_conn)
            finally:
                dst_conn.close()
                src_conn.close()
            all_backups = sorted(BACKUPS_DIR.glob("music_backup_*.db"), reverse=True)

        for old in all_backups[max_keep:]:
            try:
                old.unlink()
            except Exception:
                pass

        st = dest.stat()
        return {
            "filename": dest.name,
            "size_kb": round(st.st_size / 1024.0, 1),
            "created_at": datetime.now(timezone.utc).isoformat(),
        }

    def ensure_daily_backup(self) -> Optional[Dict[str, Any]]:
        existing = self.list_backups()
        today_prefix = f"music_backup_{datetime.now(timezone.utc).strftime('%Y%m%d')}_"
        if any(b["filename"].startswith(today_prefix) for b in existing):
            return None
        try:
            return self.create_db_backup(max_keep=10)
        except Exception as e:
            print(f"[StorageService] Daily backup skipped: {e}")
            return None

    def get_disk_capacity_status(self) -> Dict[str, Any]:
        """Return VPS disk usage metrics and early-warning status for Infomaniak migration."""
        warn_pct = int(os.getenv("STORAGE_WARN_PCT", "70") or "70")
        crit_pct = int(os.getenv("STORAGE_CRIT_PCT", "85") or "85")
        target_provider = (
            os.getenv("STORAGE_TARGET_PROVIDER", "Infomaniak (CH Object Storage)").strip()
            or "Infomaniak (CH Object Storage)"
        )

        target_path = AUDIO_DIR if AUDIO_DIR.exists() else Path("/")
        usage = shutil.disk_usage(target_path)
        total_gb = round(usage.total / (1024 ** 3), 2)
        used_gb = round(usage.used / (1024 ** 3), 2)
        free_gb = round(usage.free / (1024 ** 3), 2)
        used_pct = round((usage.used / usage.total) * 100.0, 1) if usage.total > 0 else 0.0

        if used_pct >= crit_pct:
            status = "critical"
            recommendation = (
                f"VPS-Speicher kritisch ({used_pct}% belegt, noch {free_gb} GB frei). "
                f"Jetzt Audio-Speicher auf {target_provider} auslagern!"
            )
        elif used_pct >= warn_pct:
            status = "warning"
            recommendation = (
                f"Frühwarnung: VPS-Speicher bei {used_pct}% ({free_gb} GB frei). "
                f"Zeitnah Auslagerung auf {target_provider} vorbereiten."
            )
        else:
            status = "ok"
            recommendation = (
                f"Genug Reserve ({free_gb} GB frei). "
                f"Automatische Frühwarnung ab {warn_pct}% (Ziel: {target_provider})."
            )

        return {
            "status": status,
            "disk_total_gb": total_gb,
            "disk_used_gb": used_gb,
            "disk_free_gb": free_gb,
            "disk_used_pct": used_pct,
            "warn_pct": warn_pct,
            "crit_pct": crit_pct,
            "target_provider": target_provider,
            "recommendation": recommendation,
        }

    def check_and_alert_storage_capacity(self) -> Dict[str, Any]:
        """Evaluate VPS disk capacity and trigger early admin push via ntfy.sh (24h dedupe)."""
        cap = self.get_disk_capacity_status()
        status = cap["status"]
        if status in ("warning", "critical"):
            try:
                from app.services.notify_service import send_admin_push

                is_crit = status == "critical"
                send_admin_push(
                    title="MiaMusica Speicher KRITISCH" if is_crit else "MiaMusica Speicher-Fruehwarnung",
                    message=(
                        f"VPS-Disk bei {cap['disk_used_pct']}% "
                        f"({cap['disk_used_gb']} / {cap['disk_total_gb']} GB, {cap['disk_free_gb']} GB frei). "
                        f"Empfohlener naechster Schritt: Audio-Storage auf {cap['target_provider']} erweitern."
                    ),
                    tags="rotating_light,floppy_disk" if is_crit else "warning,floppy_disk",
                    priority="urgent" if is_crit else "high",
                    dedupe_key=f"storage_capacity_{status}",
                    cooldown_sec=24 * 3600,
                )
            except Exception as e:
                print(f"[StorageService] Capacity alert skipped: {e}")
        return cap


class S3ObjectStorage(LocalDiskStorage):
    """S3-compatible Object Storage adapter (Infomaniak Swiss Object Storage, R2, MinIO, AWS S3).

    Stores tenant audio under `families/{family_id}/audio/{filename}` and serves
    direct presigned HTTPS URLs with native HTTP 206 Range support.
    """

    def __init__(
        self,
        bucket: str,
        endpoint_url: Optional[str] = None,
        region: str = "us-east-1",
        access_key: Optional[str] = None,
        secret_key: Optional[str] = None,
        client: Any = None,
    ):
        self.bucket = bucket.strip()
        self.endpoint_url = (endpoint_url or "").strip() or None
        self.region = (region or "us-east-1").strip()
        self.access_key = (access_key or "").strip() or None
        self.secret_key = (secret_key or "").strip() or None
        self._client = client

    @property
    def is_s3_enabled(self) -> bool:
        return bool(self.bucket)

    def _get_client(self):
        if self._client is not None:
            return self._client
        import boto3
        from botocore.config import Config

        self._client = boto3.client(
            "s3",
            endpoint_url=self.endpoint_url,
            region_name=self.region,
            aws_access_key_id=self.access_key,
            aws_secret_access_key=self.secret_key,
            config=Config(signature_version="s3v4"),
        )
        return self._client

    @staticmethod
    def parse_s3_uri(uri: str) -> Optional[tuple[str, str]]:
        if not uri or not uri.startswith("s3://"):
            return None
        rest = uri[len("s3://"):]
        parts = rest.split("/", 1)
        if len(parts) != 2 or not parts[0] or not parts[1]:
            return None
        return parts[0], parts[1]

    def store_audio_file(self, local_path: Path, family_id: int, filename: str) -> str:
        safe_name = os.path.basename(filename)
        key = f"families/{int(family_id)}/audio/{safe_name}"
        client = self._get_client()
        client.upload_file(str(local_path), self.bucket, key)
        try:
            local_path.unlink(missing_ok=True)
        except Exception:
            pass
        return f"s3://{self.bucket}/{key}"

    def get_presigned_stream_url(self, file_path: str, expires_in: int = 3600) -> Optional[str]:
        parsed = self.parse_s3_uri(file_path)
        if not parsed:
            return None
        bucket, key = parsed
        client = self._get_client()
        return client.generate_presigned_url(
            "get_object",
            Params={"Bucket": bucket, "Key": key},
            ExpiresIn=max(60, min(int(expires_in), 86400)),
        )

    def delete_stored_file(self, file_path: str) -> None:
        parsed = self.parse_s3_uri(file_path)
        if parsed:
            bucket, key = parsed
            try:
                self._get_client().delete_object(Bucket=bucket, Key=key)
            except Exception as e:
                print(f"[S3ObjectStorage] Delete failed for {file_path}: {e}")
            return
        super().delete_stored_file(file_path)


def build_storage_backend() -> LocalDiskStorage:
    backend_kind = (os.getenv("STORAGE_BACKEND") or "local").strip().lower()
    bucket = (os.getenv("S3_BUCKET") or "").strip()
    if backend_kind == "s3" and bucket:
        return S3ObjectStorage(
            bucket=bucket,
            endpoint_url=os.getenv("S3_ENDPOINT_URL"),
            region=os.getenv("S3_REGION", "ch-dk-2"),
            access_key=os.getenv("S3_ACCESS_KEY_ID"),
            secret_key=os.getenv("S3_SECRET_ACCESS_KEY"),
        )
    return LocalDiskStorage()


storage_backend = build_storage_backend()
