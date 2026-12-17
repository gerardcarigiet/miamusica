# ADR 001 — Zentrale Architektur-Entscheidungen

## ADR-001: SQLite im WAL-Modus als Standard-Datenbank
- **Kontext:** MiaMusica soll auf einem einzelnen VPS, Raspberry Pi oder NAS ohne separate Datenbank-Wartung laufen.
- **Entscheidung:** SQLite mit `PRAGMA journal_mode=WAL` + täglichen Online-Snapshots (`.backup`).
- **Folge:** Zero-Config-Betrieb, blitzschnelle Reads bis ~20'000 Titel; bei späterem Multi-Tenant-SaaS sauber auf PostgreSQL migrierbar (SQLModel).

## ADR-002: Lokale DSP-Song-Analyse statt Cloud-KI
- **Kontext:** BPM, Tonart (Camelot), Energie, Stimmung, Lautheit (LUFS), Wellenform & *Sweet Fades* sollen ohne laufende API-Kosten und ohne Datenabfluss funktionieren.
- **Entscheidung:** Eigener NumPy + FFmpeg/CoreAudio DSP-Analyzer (`backend/app/services/audio_analyzer.py`).
- **Folge:** ~0.4 s pro Song, 0 CHF laufende Kosten, 100 % offlinefähig.

## ADR-003: HTTPS-Delta-Sync statt SSH/`rsync` für Desktop-App
- **Kontext:** Die Desktop-Zentrale soll auf macOS, Windows und Linux ohne SSH-Keys und hinter beliebigen Firewalls laufen.
- **Entscheidung:** `/api/extras/sync-manifest` + `/api/import/file` über Port 443 mit bestehender Session.
- **Folge:** Identisches Verhalten auf allen 3 Betriebssystemen.

## ADR-004: Electron als Desktop-Wrapper mit nativer Hardware-Bridge
- **Kontext:** Direkter Zugriff auf physische CD-Laufwerke, Watch-Folder, System-Tray und globale Medientasten auf macOS, Windows und Linux.
- **Entscheidung:** Electron-Shell (`desktop/`) mit `contextIsolation: true` und expliziter Preload-Bridge (`window.miamusicaDesktop`), die sich gegen jeden beliebigen MiaMusica-Server verbindet.
- **Folge:** Sofortige Multi-OS-Builds via GitHub Actions, native CD-Erkennung direkt in der Web-UI.

## ADR-005: Strikte Trennung von Code & Instanzdaten (Open-Source-Readiness)
- **Kontext:** Keine persönlichen Domains, Familiennamen, IPs oder Standard-Passwörter im Quellcode.
- **Entscheidung:** `.env` + `.env.example`, First-Run Setup-Assistent (`/api/auth/setup`) und zeitlich begrenzte Familien-Einladungslinks (`/invite`).
- **Folge:** Sichere Open-Source-Veröffentlichung jederzeit möglich.
