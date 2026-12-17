import os
import threading
import time
import urllib.request
from typing import Dict, Optional

_LAST_SENT: Dict[str, float] = {}
_LOCK = threading.Lock()


def _get_config() -> tuple[str, str, str]:
    topic = os.getenv("NTFY_TOPIC", "").strip()
    server = os.getenv("NTFY_SERVER", "https://ntfy.sh").strip().rstrip("/")
    domain = os.getenv("APP_DOMAIN", "app.miamusica.io").strip()
    dashboard_url = f"https://{domain}/?hub=kpis"
    return topic, server, dashboard_url


def is_push_configured() -> bool:
    topic, _, _ = _get_config()
    return bool(topic)


def _post_ntfy(
    title: str,
    message: str,
    tags: Optional[str] = None,
    priority: str = "default",
    click_url: Optional[str] = None,
) -> bool:
    topic, server, default_dashboard_url = _get_config()
    if not topic:
        return False

    target_url = click_url or default_dashboard_url
    headers = {
        "Title": title.encode("ascii", "ignore").decode("ascii") or "MiaMusica",
        "Priority": priority,
        "Click": target_url,
        "Actions": f"view, Admin-KPIs oeffnen, {target_url}",
        "Content-Type": "text/plain; charset=utf-8",
    }
    if tags:
        headers["Tags"] = tags

    req = urllib.request.Request(
        f"{server}/{topic}",
        data=message.encode("utf-8"),
        headers=headers,
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=4.0) as resp:
            return 200 <= resp.status < 300
    except Exception:
        return False


def send_admin_push(
    title: str,
    message: str,
    tags: Optional[str] = None,
    priority: str = "default",
    dedupe_key: Optional[str] = None,
    cooldown_sec: int = 0,
    click_url: Optional[str] = None,
) -> None:
    """Fire-and-forget mobile push alert via ntfy.sh with 1-tap Dashboard link."""
    if not is_push_configured():
        return

    if dedupe_key and cooldown_sec > 0:
        now = time.time()
        with _LOCK:
            last = _LAST_SENT.get(dedupe_key, 0.0)
            if now - last < cooldown_sec:
                return
            _LAST_SENT[dedupe_key] = now

    t = threading.Thread(
        target=_post_ntfy,
        args=(title, message, tags, priority, click_url),
        daemon=True,
    )
    t.start()


def send_admin_push_sync(
    title: str,
    message: str,
    tags: Optional[str] = None,
    priority: str = "default",
    click_url: Optional[str] = None,
) -> bool:
    """Synchronous push used by Admin Test-Push button."""
    return _post_ntfy(title=title, message=message, tags=tags, priority=priority, click_url=click_url)
