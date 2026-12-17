# Prozesse & Betriebs-Runbook — MiaMusica

## 1. Kern-Prozesse (Sequenzdiagramme)

### A. Direkter Audio-CD-Import (Desktop-App → Cloud)

```mermaid
sequenceDiagram
    participant User as Nutzer
    participant App as MiaMusica Desktop App
    participant MB as MusicBrainz API
    participant API as MiaMusica Server (HTTPS)

    User->>App: Audio-CD einlegen → "Nach CD suchen"
    App->>App: Laufwerk scannen + DiscID berechnen
    App->>MB: DiscID abfragen (Album, Titel, Cover)
    MB-->>App: Metadaten
    User->>App: "Import starten" (M4A / FLAC)
    loop Pro ausgewähltem Titel
        App->>App: Lokal rippen (CoreAudio afconvert / FFmpeg)
        App->>API: POST /api/import/file (Qualitätsprüfung & Speicherung)
        API-->>App: 200 OK (oder 409 übersprungen)
    end
    App->>App: Optional CD automatisch auswerfen (Stapelmodus)
```

### B. Familien-Einladung per QR-Code

```mermaid
sequenceDiagram
    participant Admin as Admin
    participant Server as MiaMusica Server
    participant Member as Familienmitglied (Handy)

    Admin->>Server: POST /api/auth/invites (Label, Gültigkeit, max. Nutzungen)
    Server-->>Admin: Kryptographischer Token (192 Bit)
    Admin->>Admin: Lokale QR-Code-Anzeige im Browser
    Member->>Server: QR scannen → GET /invite?token=...
    Member->>Server: POST /api/auth/invite/{token}/accept (Name + Passwort)
    Server-->>Member: Konto erstellt + HttpOnly Login-Cookie
```

### C. Hintergrund-Ordner-Upload & Song-Analyse

1. Nutzer wählt Dateien oder ganze Ordner inkl. Unterordner → globaler Zustand in `useUploadStore` überlebt jeden Seitenwechsel.
2. Backend prüft Duplikate anhand normalisiertem Titel/Interpret + Qualitätsprofil (`FLAC > 320k > 256k > 128k`).
3. Song-Analyse (`audio_analyzer.py`) ermittelt lokal BPM, Tonart (Camelot), Energie, Stimmung, LUFS-Lautheit, 80-Balken-Wellenform und *Sweet-Fade*-Outro-Punkt; bei unbekannten Titeln greift automatisch Shazam vorab.

---

## 2. Betriebs-Runbook (Operations)

### Deployment / Update
```bash
cd /opt/containers/family-music
git pull origin main
docker compose up -d --build
```

### Datenbank-Backup & Restore
- **Automatisch:** Täglicher WAL-sicherer SQLite-Snapshot nach `/storage/backups/music_backup_YYYYMMDD_HHMMSS.db` (Rotation behält die letzten 10 Stände).
- **Manuell:** In der Web-App unter *Entdecken → Gesundheit → Backup erstellen* oder per CLI:
  ```bash
  docker exec miamusica-backend sqlite3 /storage/music.db ".backup '/storage/backups/manual.db'"
  ```
- **Restore:** Container stoppen, gewünschtes Backup nach `/storage/music.db` kopieren (`.db-wal` / `.db-shm` entfernen), Container wieder starten.

### Konfiguration (`.env`)
Siehe [.env.example](../.env.example):
- `APP_DOMAIN` — öffentliche HTTPS-Domain für Traefik & CORS
- `CORS_ORIGINS` — optionale zusätzliche erlaubte Origins
- `SECRET_KEY` — optional (wird sonst automatisch sicher generiert)
- `SUBSONIC_LEGACY_PASSWORDS` — optional für ältere Subsonic-Token-Clients
