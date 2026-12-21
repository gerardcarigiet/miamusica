<p align="right">
  <strong>English</strong> · <a href="README.de.md">Deutsch</a>
</p>

# 🎵 MiaMusica — Private Family Hi-Fi Studio

> **Your own music — forever.**  
> A self-hosted music platform for families & collectors featuring a 50s retro jukebox, mini-LP changer, local audio analysis (BPM, key, waveform), direct audio CD ripping, a cross-platform desktop hub (macOS / Windows / Linux), and Apple CarPlay / Subsonic support.
>
> **🎁 30-day free trial · Free forever when self-hosted:** **The desktop app and self-hosting (Docker) stay free forever (Open Source, AGPL-3.0).** For families in Switzerland & Liechtenstein without their own server, an optional **Family Cloud** is available (100 GB Swiss Cloud, up to 6 members, 30-day free trial, then CHF 6.90/mo or CHF 69/yr), plus a one-time **Pro Studio** unlock (CHF 19.90) for self-hosters.

### ⬇️ Download Desktop App (macOS · Windows · Linux)

- **[Download latest release (GitHub Releases)](https://github.com/gerardcarigiet/miamusica/releases/latest)** — `.dmg` (macOS), `.exe` (Windows), `.AppImage` / `.deb` (Linux).

---

## Highlights

- **Family Library & Privacy:** 100% self-hosted, stealth login landing screen, first-run setup wizard, invite links & local QR codes, shared & private playlists, deletion protection, and strict multi-tenant family isolation.
- **50s Retro Jukebox & Mini-LP Changer:** Fullscreen 50s retro jukebox with mechanical mini-LP swap animation, dual VU meters, lazy-loaded 3D WebGL visualizer & live karaoke.
- **Local Audio Intelligence (No Cloud AI):** Automatic BPM, Camelot key, energy, mood/valence, LUFS loudness & 80-bar waveform analysis, 2D Mood Radar, Music DNA, Harmonic Auto-DJ & Plexamp-inspired *Sweet Fades*.
- **Family Experience:** *Listen Together* (synchronized playback across devices), *MiaMusica Connect* (control the living-room PC from your phone), family memories (*Music Diary*), 1-click family tips, guest party queue, sleep timer with smooth fade-out & MiaMusica Wrapped.
- **Desktop Hub (`desktop/`):** Native app for **macOS, Windows & Linux** with auto-watch folder (HTTPS delta sync), menu bar / tray icon, global media keys & direct audio CD ripper with batch mode.
- **Mobile & Car:** Offline caching for songs, albums & playlists, 128 kbps data-saver mode, plus a full **Subsonic XML/JSON API** (`/rest/*`) for Apple CarPlay & Android Auto (e.g. Amperfy, Substreamer, Symfonium).

---

## Quick Start (Docker — 3 Steps)

```bash
# 1. Clone the repository
git clone https://github.com/gerardcarigiet/miamusica.git
cd miamusica

# 2. Create configuration (edit .env, never commit it!)
cp .env.example .env

# 3. Start the stack
docker compose up -d --build
```

On first visit, the **First-Run Setup Wizard** starts automatically to configure your family/server name and create the initial admin account.

> **Note for production:** Set a strong `POSTGRES_PASSWORD`, `SECRET_KEY`, and `DATABASE_URL` in `.env`. If you enable `ALLOW_PUBLIC_SIGNUP=true`, also configure `ENFORCE_STORAGE_QUOTAS=true` and your `STRIPE_*` keys before enabling paid plans.

---

## Desktop App (macOS, Windows & Linux)

```bash
cd desktop
npm install
npm start          # Run locally
npm run dist:mac   # Build macOS .dmg
npm run dist:win   # Build Windows .exe
npm run dist:linux # Build Linux .AppImage / .deb
```

Automated multi-OS builds also run via [.github/workflows/build-desktop.yml](.github/workflows/build-desktop.yml).

---

## Documentation (`/docs`)

| Document | Contents |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System context, container architecture, security model |
| [docs/PROCESSES.md](docs/PROCESSES.md) | Core workflows (CD import, invites, analysis, sync) & ops runbook |
| [docs/DATA_MODEL.md](docs/DATA_MODEL.md) | ER diagram, storage layout & privacy overview |
| [docs/SHOWCASE.md](docs/SHOWCASE.md) | Product showcase, comparison & open-core concept |
| [docs/adr/001-key-decisions.md](docs/adr/001-key-decisions.md) | Architecture Decision Records (ADRs) |

*(Note: Most documentation and the app UI are currently in German; full English UI i18n is on the roadmap.)*

---

## Support & Origins

MiaMusica is built in Graubünden (Switzerland) and stays free, local, and independent. Voluntary supporter contributions go (after payment fees) **70% to operations & development** and **30% to the MiaMusica Studio-Time Fund** for young Romansh musicians.

- **Goal:** Once **CHF 1,000** is raised, it funds **one full studio day incl. sound engineering** in Graubünden (paid directly to the partner studio; 100% of rights remain with the musicians).
- **Selection & Transparency:** Awarded together with an independent Romansh cultural/music organization and documented in a short report (annually or upon handover). If the fund closes early, the full balance goes to a Romansh music/culture initiative.
- **Get Involved:** A direct support link will follow after Open Beta. Until then, reach out at [allegra@miamusica.io](mailto:allegra@miamusica.io).
- **Note:** MiaMusica is not a registered non-profit; voluntary contributions are not tax-deductible donations.

---

## License & Copyright

Copyright © 2026 MiaMusica. Released under the **GNU AGPL-3.0** ([LICENSE](LICENSE)) with a **dual-licensing option** for commercial / proprietary use ([LICENSING.md](LICENSING.md)).

- **Personal & Family:** Free to use, fully inspectable & self-hostable.
- **SaaS Protection:** Modified third-party network/cloud services are subject to AGPL-3.0 source disclosure or require a commercial license.
- **Trademark & Logo:** The name "MiaMusica" and logo are not part of the code license.
- **Disclaimer & Copyright ([DISCLAIMER.md](DISCLAIMER.md)):** MiaMusica does not distribute any music content. Users are solely responsible for using only audio files they own or are legally licensed to use under local copyright law.
- **Contact:** [allegra@miamusica.io](mailto:allegra@miamusica.io)
