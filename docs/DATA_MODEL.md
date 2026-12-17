# Datenmodell & Datenschutz — MiaMusica

## 1. Entity-Relationship-Diagramm

```mermaid
erDiagram
    USER ||--o{ TRACK : uploads
    USER ||--o{ PLAYLIST : owns
    USER ||--o{ FAVORITE : marks
    USER ||--o{ PLAY_EVENT : listens
    USER ||--o{ TRACK_MEMORY : writes
    USER ||--o{ FAMILY_TIP : sends
    USER ||--o{ FAMILY_INVITE : creates

    PLAYLIST ||--o{ PLAYLIST_ITEM : contains
    TRACK ||--o{ PLAYLIST_ITEM : appears_in
    TRACK ||--o{ FAVORITE : liked_by
    TRACK ||--o{ PLAY_EVENT : played_in
    TRACK ||--o{ TRACK_MEMORY : has_memory
    TRACK ||--o{ FAMILY_TIP : recommended_in
    TRACK ||--o{ PARTY_QUEUE_ITEM : queued_in

    USER {
        int id PK
        string username UK
        string hashed_password
        string role
    }

    TRACK {
        int id PK
        string title
        string artist
        string album
        string album_artist
        int track_number
        int disc_number
        int release_year
        string genre
        string tags
        bool exclude_from_shuffle
        float duration
        string file_path
        string cover_path
        string file_format
        float bpm
        string musical_key
        string camelot_key
        float energy
        float danceability
        float valence
        string mood_label
        float loudness_lufs
        float replay_gain_db
        float outro_start_sec
        text waveform_json
        int play_count
    }

    PLAYLIST {
        int id PK
        string name
        int user_id FK
        bool is_shared
    }

    TRACK_MEMORY {
        int id PK
        int track_id FK
        int user_id FK
        string username
        string note
    }

    FAMILY_TIP {
        int id PK
        int track_id FK
        int from_user_id FK
        string to_username
        string message
    }

    FAMILY_INVITE {
        int id PK
        string token UK
        string label
        string role
        int max_uses
        int use_count
        datetime expires_at
    }
```

---

## 2. Speicher-Layout (`/storage`)

| Pfad | Inhalt |
|---|---|
| `/storage/music.db` | SQLite-Datenbank im WAL-Modus |
| `/storage/.jwt_secret` | Automatisch generierter 256-Bit JWT-Schlüssel (`0600`) |
| `/storage/audio/` | Original-Audiodateien (MP3, M4A, FLAC, WAV, OGG) |
| `/storage/covers/` | Album-Cover + `thumbs/*.webp` + `artists/*.jpg` |
| `/storage/backups/` | Tägliche & manuelle SQLite-Snapshots |

---

## 3. Datenschutz-Matrix (DSG / DSGVO)

| Datenkategorie | Speicherort | Weitergabe an Dritte |
|---|---|---|
| Benutzerkonten, Passwörter (bcrypt), Sessions | Ausschliesslich eigener Server | **Keine** |
| Favoriten, Playlists, Erinnerungen, Tipps, Hörverlauf | Ausschliesslich eigener Server | **Keine** |
| Audio-Analyse (BPM, Tonart, Wellenform, Stimmung) | **100 % lokal** berechnet (NumPy + FFmpeg) | **Keine** |
| Einladungs-QR-Codes | **100 % lokal** im Browser erzeugt | **Keine** |
| Optionale Metadaten-Lookups (Cover, Porträts, Lyrics, Shazam) | On-Demand | Nur Titel/Interpret/DiscID/Audio-Snippet — **niemals** Nutzerdaten |
