import hmac
import ipaddress
import os
import re
import secrets
import socket
import threading
import time
from collections import OrderedDict
from pathlib import Path
from typing import Optional, Tuple
from urllib.parse import urlparse

import requests
from fastapi import Depends, HTTPException, Request, status

from app.database import BASE_STORAGE

# ---------------------------------------------------------------------------
# 1. Trusted Proxy & Real Client IP Extraction (Anti-Spoofing)
# ---------------------------------------------------------------------------
_TRUSTED_PROXY_NETS = [
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("fc00::/7"),
    ipaddress.ip_network("fe80::/10"),
]


def _is_trusted_proxy_ip(ip_str: str) -> bool:
    if not ip_str:
        return False
    try:
        addr = ipaddress.ip_address(ip_str.strip())
        return any(addr in net for net in _TRUSTED_PROXY_NETS)
    except ValueError:
        return False


def get_real_client_ip(request: Request) -> str:
    """
    Extract client IP safely. Only trusts X-Real-IP / X-Forwarded-For when the
    immediate TCP peer is a trusted loopback or private reverse-proxy network
    (e.g. Caddy / Traefik / Docker bridge). Picks the rightmost untrusted IP
    from X-Forwarded-For to prevent client-side header spoofing.
    """
    peer_ip = request.client.host if request.client else ""
    if not _is_trusted_proxy_ip(peer_ip):
        return peer_ip or "unknown"

    xff = request.headers.get("x-forwarded-for", "")
    if xff:
        parts = [p.strip() for p in xff.split(",") if p.strip()]
        # Walk from right to left and return the first non-proxy (external) IP
        for candidate in reversed(parts):
            try:
                ipaddress.ip_address(candidate)
            except ValueError:
                continue
            if not _is_trusted_proxy_ip(candidate):
                return candidate
        if parts:
            return parts[-1]

    x_real = (request.headers.get("x-real-ip") or "").strip()
    if x_real:
        try:
            ipaddress.ip_address(x_real)
            return x_real
        except ValueError:
            pass

    return peer_ip or "unknown"


def get_trusted_forwarded_host(request: Request) -> str:
    """Return Host header, trusting X-Forwarded-Host only from a trusted reverse proxy (or ASGI testclient)."""
    peer_ip = request.client.host if request.client else ""
    if peer_ip == "testclient" or _is_trusted_proxy_ip(peer_ip):
        xfh = (request.headers.get("x-forwarded-host") or "").split(",")[0].strip().lower()
        if xfh:
            return xfh
    return (request.headers.get("host") or "").split(",")[0].strip().lower()


def get_trusted_forwarded_proto(request: Request) -> str:
    """Return scheme, trusting X-Forwarded-Proto only from a trusted reverse proxy (or ASGI testclient)."""
    peer_ip = request.client.host if request.client else ""
    if peer_ip == "testclient" or _is_trusted_proxy_ip(peer_ip):
        xfp = (request.headers.get("x-forwarded-proto") or "").split(",")[0].strip().lower()
        if xfp in ("http", "https"):
            return xfp
    return (request.url.scheme or "http").lower()


# ---------------------------------------------------------------------------
# 2. Bounded Thread-Safe Sliding-Window Rate Limiter (Anti-Brute-Force / DoS)
# ---------------------------------------------------------------------------
class SlidingWindowRateLimiter:
    def __init__(self, max_attempts: int, window_seconds: int, max_keys: int = 10000):
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self.max_keys = max_keys
        self._lock = threading.Lock()
        self._hits: OrderedDict[str, list[float]] = OrderedDict()

    def _prune_key(self, key: str, now: float) -> list[float]:
        timestamps = self._hits.get(key, [])
        cutoff = now - self.window_seconds
        fresh = [t for t in timestamps if t >= cutoff]
        if fresh:
            self._hits[key] = fresh
            self._hits.move_to_end(key)
        else:
            self._hits.pop(key, None)
        return fresh

    def is_limited(self, key: str) -> bool:
        now = time.monotonic()
        with self._lock:
            fresh = self._prune_key(key, now)
            return len(fresh) >= self.max_attempts

    def record(self, key: str) -> int:
        now = time.monotonic()
        with self._lock:
            fresh = self._prune_key(key, now)
            fresh.append(now)
            self._hits[key] = fresh
            self._hits.move_to_end(key)
            while len(self._hits) > self.max_keys:
                self._hits.popitem(last=False)
            return len(fresh)

    def reset(self, key: str) -> None:
        with self._lock:
            self._hits.pop(key, None)

    def check_and_record(self, key: str) -> bool:
        """Returns True if allowed, False if rate-limited."""
        now = time.monotonic()
        with self._lock:
            fresh = self._prune_key(key, now)
            if len(fresh) >= self.max_attempts:
                return False
            fresh.append(now)
            self._hits[key] = fresh
            self._hits.move_to_end(key)
            while len(self._hits) > self.max_keys:
                self._hits.popitem(last=False)
            return True


# Shared limiters across routers
LOGIN_RATE_LIMITER = SlidingWindowRateLimiter(max_attempts=8, window_seconds=300)
SUBSONIC_AUTH_LIMITER = SlidingWindowRateLimiter(max_attempts=15, window_seconds=300)
INVITE_RATE_LIMITER = SlidingWindowRateLimiter(max_attempts=15, window_seconds=300)
SETUP_RATE_LIMITER = SlidingWindowRateLimiter(max_attempts=10, window_seconds=300)


# ---------------------------------------------------------------------------
# 3. SSRF Protection for Outbound HTTP Requests
# ---------------------------------------------------------------------------
def _is_forbidden_ip(ip_obj) -> bool:
    return (
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
    )


def validate_public_http_url(url: str) -> str:
    """
    Validates that a URL uses http/https and resolves exclusively to public,
    globally routable IP addresses (blocking localhost, RFC1918, cloud metadata
    169.254.169.254, IPv6 ULA/link-local, etc.).
    Raises ValueError if the URL is unsafe or invalid.
    """
    if not url or not isinstance(url, str):
        raise ValueError("URL darf nicht leer sein.")
    clean = url.strip()
    if len(clean) > 2048:
        raise ValueError("URL ist zu lang.")

    parsed = urlparse(clean)
    if parsed.scheme.lower() not in ("http", "https"):
        raise ValueError("Nur http:// und https:// URLs sind erlaubt.")

    hostname = (parsed.hostname or "").strip().lower()
    if not hostname:
        raise ValueError("Ungültiger Hostname.")
    if hostname in ("localhost", "localhost.localdomain") or hostname.endswith(".local") or hostname.endswith(".internal"):
        raise ValueError("Lokale oder interne Hostnamen sind nicht erlaubt.")

    # Direct IP literal check
    try:
        ip_obj = ipaddress.ip_address(hostname)
        if _is_forbidden_ip(ip_obj):
            raise ValueError("Interne oder private IP-Adressen sind nicht erlaubt.")
        return clean
    except ValueError as e:
        if "nicht erlaubt" in str(e):
            raise

    # DNS resolution check (all A/AAAA records must be public)
    try:
        infos = socket.getaddrinfo(hostname, parsed.port or (443 if parsed.scheme == "https" else 80), type=socket.SOCK_STREAM)
    except socket.gaierror:
        raise ValueError("Hostname konnte nicht aufgelöst werden.")

    if not infos:
        raise ValueError("Hostname konnte nicht aufgelöst werden.")

    for info in infos:
        sockaddr = info[4]
        ip_str = sockaddr[0]
        try:
            ip_obj = ipaddress.ip_address(ip_str)
            if _is_forbidden_ip(ip_obj):
                raise ValueError("URL verweist auf eine interne oder private IP-Adresse.")
        except ValueError as e:
            if "interne oder private" in str(e):
                raise

    return clean


def safe_fetch_bytes(
    url: str,
    max_bytes: int = 10 * 1024 * 1024,
    timeout: int = 10,
    headers: Optional[dict] = None,
    max_redirects: int = 3,
) -> Tuple[bytes, str]:
    """
    Fetches a public URL with SSRF validation on every redirect hop and a strict
    byte cap to prevent memory exhaustion. Returns (content_bytes, content_type).
    """
    current_url = validate_public_http_url(url)
    req_headers = {"User-Agent": "MiaMusica/1.0"}
    if headers:
        req_headers.update(headers)

    for _ in range(max_redirects + 1):
        with requests.get(
            current_url,
            headers=req_headers,
            timeout=timeout,
            stream=True,
            allow_redirects=False,
        ) as res:
            if res.status_code in (301, 302, 303, 307, 308):
                loc = res.headers.get("location")
                if not loc:
                    raise ValueError("Ungültige Weiterleitung ohne Ziel.")
                if loc.startswith("/"):
                    parsed = urlparse(current_url)
                    loc = f"{parsed.scheme}://{parsed.netloc}{loc}"
                current_url = validate_public_http_url(loc)
                continue

            if res.status_code != 200:
                raise ValueError(f"HTTP {res.status_code}")

            chunks = []
            total = 0
            for chunk in res.iter_content(chunk_size=65536):
                if not chunk:
                    continue
                total += len(chunk)
                if total > max_bytes:
                    raise ValueError("Heruntergeladene Datei überschreitet das Größenlimit.")
                chunks.append(chunk)
            return b"".join(chunks), (res.headers.get("content-type") or "").lower()

    raise ValueError("Zu viele Weiterleitungen.")


# ---------------------------------------------------------------------------
# 4. Path Containment & Filename Sanitization
# ---------------------------------------------------------------------------
def is_within_directory(target_path: Path, base_dir: Path) -> bool:
    """Returns True iff resolved target_path is strictly inside resolved base_dir."""
    try:
        resolved_target = target_path.resolve()
        resolved_base = base_dir.resolve()
        return resolved_target.is_relative_to(resolved_base) and resolved_target != resolved_base
    except Exception:
        return False


def sanitize_header_filename(name: str, fallback: str = "download") -> str:
    """Sanitizes a filename for safe use in Content-Disposition headers."""
    clean = re.sub(r'[\r\n"\\/;\x00-\x1f\x7f]', "_", name or "").strip()
    return clean[:180] or fallback


# ---------------------------------------------------------------------------
# 5. Password Policy Validation
# ---------------------------------------------------------------------------
def validate_password_strength(password: str, min_length: int = 8, max_length: int = 128) -> str:
    pwd = (password or "").strip()
    if len(pwd) < min_length:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Passwort muss mindestens {min_length} Zeichen lang sein.",
        )
    if len(pwd) > max_length:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Passwort darf maximal {max_length} Zeichen lang sein.",
        )
    return pwd

