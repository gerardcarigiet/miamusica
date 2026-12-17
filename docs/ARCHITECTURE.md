# Architektur — MiaMusica (C4 & Sicherheitsmodell)

## 1. System-Kontext (C4 Level 1)

```mermaid
flowchart LR
    Family["👨‍👩‍👧‍👦 Familie (Browser / Handy / CarPlay)"]
    Desktop["🖥️ MiaMusica Desktop Hub (macOS / Win / Linux)"]
    Server["🎵 MiaMusica Server (Docker Stack)"]
    ExtMeta["🌐 Optionale Metadaten-APIs (MusicBrainz, Deezer, iTunes, LRCLIB, Shazam)"]

    Family -- "HTTPS (TLS 1.3) · Web & Subsonic /rest/*" --> Server
    Desktop -- "HTTPS · Watch-Folder & CD-Rip Upload" --> Server
    Server -- "Nur Song-/Künstlername oder Audio-Fingerprint" --> ExtMeta
```

---

## 2. Container-Architektur (C4 Level 2)

```mermaid
flowchart TD
    Client["Client (Browser, Desktop App, CarPlay/Subsonic)"]
    Traefik["Traefik Reverse Proxy (:443 TLS 1.3 / Let's Encrypt)"]
    Caddy["Caddy Gateway (miamusica-caddy :80)"]
    FE["Next.js 14 Frontend (miamusica-frontend :3000)"]
    BE["FastAPI Backend (miamusica-backend :8000)"]
    Storage[("Persistent Volume /storage\nmusic.db (SQLite WAL) · audio/ · covers/ · backups/")]

    Client --> Traefik --> Caddy
    Caddy -- "/api/*, /rest/*, /covers/*" --> BE
    Caddy -- "UI & Static Assets" --> FE
    BE --> Storage
```

---

## 3. Komponenten-Übersicht

| Komponente | Technologie | Aufgabe |
|---|---|---|
| **Reverse Proxy** | Traefik + Caddy | TLS 1.3 Terminierung, HTTP→HTTPS Redirect, 250 MB Upload-Limit, Range-Request-Passthrough |
| **Frontend** | Next.js 14, React, Tailwind CSS, Zustand | SPA/PWA, Audio-Player (Wellenform, EQ, Sweet Fades, Schlaf-Timer), Wurlitzer-Jukebox, globaler Hintergrund-Upload-Store |
| **Backend** | FastAPI, SQLModel, SQLite (WAL), NumPy, FFmpeg | Auth, Streaming & 128k Mobile-Transcoding, Subsonic XML/JSON API, lokale DSP-Song-Analyse, Listen Together / Connect |
| **Desktop Hub** | Electron (`desktop/`) | Native App (macOS/Win/Linux) mit **Local-First 3-Wege-Onboarding** (Lokal / Family Cloud / Eigener Server), System-Tray, globalen Medientasten, Auto-Watch-Folder (HTTPS-Delta-Sync) & nativer Audio-CD-Bridge |

---

## 4. Sicherheits-Architektur

1. **Authentifizierung:**
   - JWT (`HS256`) signiert mit persistentem 256-Bit-Secret (`/storage/.jwt_secret`, `0600`) oder `SECRET_KEY` aus `.env`.
   - Passwörter mit `bcrypt` gehasht; Cookies mit `HttpOnly`, `Secure` (auf HTTPS) und `SameSite=Lax`.
   - Striktes `401 Unauthorized` auf **allen** API-, Stream-, Cover- und Subsonic-Endpunkten ohne gültige Anmeldung.
2. **Stealth & Angriffsflächen-Reduktion:**
   - Unscheinbare, neutrale Login-Startseite ohne Branding oder Musik-Hinweise.
   - `/docs`, `/redoc`, `/openapi.json` deaktiviert (`404`).
   - `robots.txt` (`Disallow: /`) + `X-Robots-Tag: noindex, nofollow, noarchive`.
   - `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`.
   - Striktes CORS auf `APP_DOMAIN` und `CORS_ORIGINS` aus `.env`.
   - Brute-Force-Rate-Limiter pro echter Client-IP (`X-Forwarded-For` / `X-Real-IP`).
3. **Familien-Schutz:**
   - Nur Admin oder Original-Uploader dürfen Titel aus der gemeinsamen Haupt-Mediathek löschen.
   - Einladungs-QR-Codes werden zu 100 % lokal im Browser generiert (kein Token-Leak an Drittanbieter).
