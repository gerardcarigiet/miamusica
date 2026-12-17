"""Optional SMTP email service for SaaS password resets and family onboarding.

Uses Python standard library smtplib (zero extra dependencies).
When SMTP_HOST is not configured, logs a safe notice without leaking tokens.
"""

import os
import smtplib
from email.message import EmailMessage


def is_smtp_configured() -> bool:
    return bool((os.getenv("SMTP_HOST") or "").strip())


def send_password_reset_email(to_email: str, username: str, reset_url: str) -> bool:
    host = (os.getenv("SMTP_HOST") or "").strip()
    if not host or not to_email:
        return False

    port = int(os.getenv("SMTP_PORT", "587") or "587")
    smtp_user = (os.getenv("SMTP_USER") or "").strip()
    smtp_pass = (os.getenv("SMTP_PASS") or "").strip()
    from_addr = (os.getenv("SMTP_FROM") or smtp_user or "noreply@miamusica.io").strip()
    use_tls = (os.getenv("SMTP_TLS", "true") or "true").strip().lower() not in ("0", "false", "no")

    msg = EmailMessage()
    msg["Subject"] = "MiaMusica – Passwort zurücksetzen"
    msg["From"] = from_addr
    msg["To"] = to_email
    msg.set_content(
        f"Hallo {username},\n\n"
        "du hast angefordert, dein MiaMusica-Passwort zurückzusetzen.\n"
        f"Öffne innerhalb von 60 Minuten folgenden Link:\n\n{reset_url}\n\n"
        "Falls du diese Anfrage nicht gestellt hast, kannst du diese E-Mail ignorieren.\n\n"
        "Dein MiaMusica-Team"
    )

    try:
        with smtplib.SMTP(host, port, timeout=10) as server:
            if use_tls:
                server.starttls()
            if smtp_user and smtp_pass:
                server.login(smtp_user, smtp_pass)
            server.send_message(msg)
        return True
    except Exception as e:
        print(f"[EmailService] Failed to send reset email: {e}")
        return False
