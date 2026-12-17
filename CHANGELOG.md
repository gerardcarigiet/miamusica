# Changelog

Alle nennenswerten Änderungen an **MiaMusica** werden in dieser Datei dokumentiert.

Das Format orientiert sich an [Keep a Changelog](https://keepachangelog.com/de/1.1.0/) und [Semantic Versioning](https://semver.org/lang/de/).

## [Unreleased]

### Hinzugefügt
- Nutzerbezogener Personal-Library-Ranking-Service v2 (`ranking_service.py`, `taste_service.py`) mit Audio-Feature-Geschmacksprofil, zirkadianem Kontext, Session-Intent, MMR-Diversität und eigenen Unit-Tests (`test_user_ranking.py`).
- Abrechnungs- & Plan-Konfiguration (`plan_service.py`, `test_billing.py`, LemonSqueezy-Umgebungsvariablen in `docker-compose.yml` und Family-Hub-Integration).
- Frühzeitige VPS-Speicherplatz-Warnungen via `ntfy.sh` (`storage_service.py`, `STORAGE_WARN_PCT`/`STORAGE_CRIT_PCT` in `.env.example` & `docker-compose.yml`).
- Audio-reaktive Living-World-Helfer und WebGL-Shader-Utilities im Frontend (`livingWorldAudio.ts`, `webglHelpers.ts`).
- GitHub-Community- & Transparenz-Basis (`CHANGELOG.md`, `CONTRIBUTING.md`, `SECURITY.md`, Issue-/PR-Templates, Dependabot & CI-Workflow).

### Geändert
- Erweiterte Track-, Favoriten- und Extras-APIs sowie Player-Store/Audio-Engine-Anpassungen.

## [Open Beta] - 2026-12-13

### Hinzugefügt
- Persistentes Like/Dislike-Empfehlungsfeedback pro Nutzer (bewertete Empfehlungen werden geräteübergreifend ausgeblendet).
- Globale `SwipeableTrackRow` mit Undo, Playlist-Detailansicht und dynamischer Home-Smart-Mix-Trackliste.
- Globales `AddToPlaylistModal` sowie Player-Schliessen-Button für Mobile und Desktop.
- Geführter iPhone-Invite-to-Home-Screen-Flow, automatischer Offline-Modus und Offline-Mediathek-Filter.
- Skin-fähige In-App-Toasts und Modals (ersetzen native Browser-`alert`/`confirm`-Dialoge) sowie Tooltips in der Desktop-Zentrale.

### Geändert
- Mobile-Navigation auf 3 Tabs mit iOS-Segmented-Switch (Mediathek/Radio) verschlankt.
- Desktop-Audio-Player aufgeräumt mit kompaktem „Mehr“-Popover.
- Performance-Optimierung: 12 Theme-Canvases werden lazy geladen und im Hintergrund pausiert; Tastaturkürzel & ESC-Schliessen ergänzt.

### Behoben
- iOS-Safari-Auto-Zoom-Problem durch 16px-Touch-Inputs, `touch-action: manipulation` und sauberen Viewport behoben.
- GitHub-Actions-Desktop-Build (`build-desktop.yml`) ohne Secrets in `if`-Ausdrücken stabilisiert.
- Ephemere Test-Passwörter in automatisierten Tests statt statischer Platzhalter.
