# MiaMusica - Private Family Music App

## Architecture & Tech Stack
- **Backend:** FastAPI (Python 3.9+), SQLite / PostgreSQL (SQLModel / SQLAlchemy), mutagen (ID3/FLAC/M4A tagging), uvicorn.
- **Frontend:** Next.js 14 (App Router), Tailwind CSS, Lucide Icons, Three.js (3D Visualizer), Zustand (Player & Auth State), HTML5 Audio + MediaSession API.

## Core Features & System Components

### 1. Local Library Sync & Watch-Folder
- **Desktop Watch-Folder:** Native desktop app (macOS / Windows / Linux) monitors local music folders and uploads new or upgraded audio files via HTTPS delta sync.
- **Direct CD & Analog Import:** Audio-CD and MP3/Data-CD import plus analog/USB recording straight into the family library.

### 2. Modern 3-Level UI Layout & Restructured Header
- **Level 1 (Top Bar):** Integrated Search and List Sort selector (*Neueste, Meistgespielt, A-Z*).
- **Level 2 (Main Navigation Tabs):** Horizontal pill tabs: `🎵 Titel`, `⭐ Favoriten`, `✨ Empfehlungen`, `💿 Alben`, `🎤 Künstler`, `📜 Playlists`, `📻 Radio`.
- **Level 3 (Sub-Toolbar & Tools Dropdown):** Compact Genre Selector `🏷️ Genre: [ Select ]`, `✨ Extras`, and unified `⚙️ Werkzeuge` dropdown menu (*Merkzettel, Dubletten bereinigen, Mediathek Rescan, Genres auto-erkennen*).

### 3. Songcards mit Floating Context Popover Menu (`•••` - Variante B)
- **Clean Track Row:** Displays Play/Pause button, Cover, Title, Artist, Genre chip, Play Count badge (`🔥 Xx`), Favorite Heart (`❤️`), and More Options (`•••`).
- **Floating Context Menu (`•••`):** Glassmorphism popover dropdown providing track actions:
  - 💾 *Offline speichern / ✓ Offline gespeichert*
  - ➕ *Zu Playlist hinzufügen* & *In Warteschlange*
  - 📖 *Künstler-Story & Hintergründe*
  - ✨ *Metadaten auto-erkennen* & ✏️ *Metadaten bearbeiten*
  - 📺 *Video ansehen* & 🗑️ *Titel löschen*

### 4. Genre-Reaktiver 3D-Visualizer & Ambient Glow
- **Three.js 3D Visualizer:** 6 specialized WebGL themes (*Synthwave Grid, Cyber Tunnel, Disco Neon, Country Sunset, Classical Aurora, Metal Firestorm*) with auto-genre detection.
- **Ambient Glow:** Mediathek and player backgrounds dynamically morph into dominant cover art colors.

### 5. DJ & Beat-Crossfade (DJFantastix)
- Automatic voice announcements between songs with audio ducking and seamless crossfading (0s–10s) including "Nur Übergänge (Ohne Stimme)" mode.

### 6. List Sorting & Backend Play-Count Tracking
- Tracks sortable by Date, Play Count (`play_count` database column), Title, Artist, and Album.

### 7. Radio Merkzettel, Live-Historie & Sicherheit
- **Radio Merkzettel & Historie Modal:** Station Dropdown Selector, live station history polling (`ilike` station matching), automatic pre-fill of currently playing radio tracks.
- **Sicherheits- & Performance-Härtung:** HTTP Security Headers (`nosniff`, `SAMEORIGIN`, `XSS Protection`), Pfad-Traversal Schutz bei Cover-Downloads, 7-Tage-Browser-Caching (`Cache-Control: public, max-age=604800, immutable`), SQLite WAL Concurrency.

