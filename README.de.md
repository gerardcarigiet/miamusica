<p align="right">
  <a href="README.md">English</a> · <strong>Deutsch</strong>
</p>

# 🎵 MiaMusica — Private Family Hi-Fi Studio

> **Deine eigene Musik — für immer.**  
> Selbstgehostete Musik-Plattform für Familien & Musiksammler mit 50s-Retro-Jukebox, Mini-LP-Wechsler, lokaler Song-Analyse (BPM, Tonart, Wellenform), CD-Direktimport, Desktop-Zentrale (macOS / Windows / Linux) und Apple CarPlay / Subsonic-Unterstützung.
>
> **🎁 30 Tage kostenlos testen · Dauerhaft kostenlos selbst hosten:** **Desktop-App und Self-Hosting (Docker) sind dauerhaft kostenlos & Open Source (AGPL-3.0).** Für Familien in der Schweiz & Liechtenstein ohne eigenen Server gibt es optional die **Family Cloud** (100 GB Schweizer Cloud, bis 6 Mitglieder, 30 Tage gratis testen, danach CHF 6.90/Mt. oder CHF 69.–/Jahr) sowie **Pro Studio** als Einmalkauf (CHF 19.90) für Self-Hoster.

### ⬇️ Desktop-App herunterladen (macOS · Windows · Linux)

- **[Aktuelle Version herunterladen (GitHub Releases)](https://github.com/gerardcarigiet/miamusica/releases/latest)** — `.dmg` (macOS), `.exe` (Windows), `.AppImage` / `.deb` (Linux).

---

## Highlights

- **Familien-Mediathek & Privatsphäre:** 100 % selbstgehostet, unscheinbare Stealth-Login-Startseite, First-Run Setup-Assistent, Einladungslinks & lokale QR-Codes, geteilte & private Playlists, Löschschutz.
- **50s-Retro-Jukebox & Mini-LP-Wechsler:** Vollbild-50s-Jukebox mit mechanischer Mini-LP-Wechselanimation, Dual-VU-Metern, 3D-Visualizer & Live-Karaoke.
- **Lokale Audio-Intelligenz (ohne Cloud-KI):** Automatische BPM-, Tonart- (Camelot), Energie-, Stimmungs-, LUFS-Lautheits- & 80-Balken-Wellenform-Analyse, 2D-Stimmungs-Radar, Musik-DNA, Harmonischer Auto-DJ & Plexamp-inspirierte *Sweet Fades*.
- **Familien-Erlebnis:** *Listen Together* (synchron auf mehreren Geräten hören), *MiaMusica Connect* (Handy steuert Wohnzimmer-PC), Familien-Erinnerungen (*Musik-Tagebuch*), 1-Klick-Familien-Tipps, Party-Queue, Schlaf-Timer mit sanftem Ausblenden & MiaMusica Wrapped.
- **Desktop-Zentrale (`desktop/`):** Native App für **macOS, Windows & Linux** mit Auto-Watch-Folder (HTTPS-Delta-Sync), Menüleisten-/Tray-Icon, globalen Medientasten & direktem Audio-CD-Ripper inkl. Stapelmodus.
- **Mobil & Auto:** Offline-Speicher für Songs, Alben & Playlists, 128 kbps Daten-Sparmodus sowie vollständige **Subsonic XML/JSON API** (`/rest/*`) für Apple CarPlay & Android Auto (z. B. Amperfy, Substreamer, Symfonium).

---

## Schnellstart (Docker — in 3 Schritten)

```bash
# 1. Repository klonen
git clone https://github.com/gerardcarigiet/miamusica.git
cd miamusica

# 2. Konfiguration anlegen (.env anpassen, niemals einchecken!)
cp .env.example .env

# 3. Starten
docker compose up -d --build
```

Beim allerersten Aufruf startet automatisch der **Ersteinrichtungs-Assistent**, um deinen Familien-/Servernamen und das erste Admin-Konto anzulegen.

---

## Desktop-App (macOS, Windows & Linux)

```bash
cd desktop
npm install
npm start          # Lokal starten
npm run dist:mac   # macOS .dmg bauen
npm run dist:win   # Windows .exe bauen
npm run dist:linux # Linux .AppImage / .deb bauen
```

Automatische Multi-OS-Builds laufen zusätzlich über [.github/workflows/build-desktop.yml](.github/workflows/build-desktop.yml).

---

## Dokumentation (`/docs`)

| Dokument | Inhalt |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System-Kontext, Container-Architektur, Sicherheitsmodell |
| [docs/PROCESSES.md](docs/PROCESSES.md) | Kern-Workflows (CD-Import, Einladungen, Analyse, Sync) & Betriebs-Runbook |
| [docs/DATA_MODEL.md](docs/DATA_MODEL.md) | ER-Diagramm, Speicher-Layout & Datenschutz-Übersicht |
| [docs/SHOWCASE.md](docs/SHOWCASE.md) | Produkt-Präsentation, Markt-Quervergleich & Open-Core-Konzept |
| [docs/adr/001-key-decisions.md](docs/adr/001-key-decisions.md) | Architecture Decision Records (ADRs) |

---

## Unterstützen & Herkunft

MiaMusica entsteht in Graubünden und bleibt frei, lokal und unabhängig. Freiwillige Unterstützungsbeiträge fliessen (nach allfälligen Zahlungsgebühren) zu **70 % in Betrieb & Entwicklung** und zu **30 % in den MiaMusica-Studiozeit-Topf** für junge rätoromanische Musik.

- **Ziel:** Sobald **CHF 1’000** im Topf sind, finanzieren wir damit **einen Studiotag inkl. Tontechnik** in Graubünden (direkt ans Partner-Studio, 100 % der Rechte bleiben bei den Musikerinnen und Musikern).
- **Vergabe & Transparenz:** Die Vergabe erfolgt bei Erreichen des Ziels gemeinsam mit einer unabhängigen rätoromanischen Kultur- oder Musikstelle — dokumentiert in einem kurzen Bericht (1× jährlich bzw. nach Übergabe). Sollte der Topf vorzeitig geschlossen werden, fliesst der volle bisherige Stand an eine rätoromanische Musik- oder Kulturförderung.
- **Mitmachen:** Ein direkter Unterstützungs-Link folgt nach der Open Beta. Bis dahin genügt bei Interesse eine kurze Mail an [allegra@miamusica.io](mailto:allegra@miamusica.io).
- **Hinweis:** MiaMusica ist kein gemeinnütziger Verein; freiwillige Beiträge sind nicht als Spende steuerlich absetzbar.

---

## Lizenz & Urheberrecht

Copyright © 2026 MiaMusica. Veröffentlicht unter der **GNU AGPL-3.0** ([LICENSE](LICENSE)) mit **Dual-Licensing-Option** für kommerzielle / proprietäre Nutzung ([LICENSING.md](LICENSING.md)).

- **Privat & Familie:** Kostenlos nutzbar, voll einsehbar & selbst hostbar.
- **SaaS-Schutz:** Modifizierte Netzwerk-/Cloud-Dienste Dritter unterliegen der AGPL-3.0-Offenlegungspflicht oder benötigen eine kommerzielle Lizenz.
- **Marke & Logo:** Name «MiaMusica» und Logo sind nicht Teil der Code-Lizenz.
- **Haftungsausschluss & Urheberrecht ([DISCLAIMER.md](DISCLAIMER.md)):** MiaMusica liefert keinerlei Musikinhalte aus. Nutzer sind selbst verantwortlich, nur eigene oder rechtmässig lizenzierte Audiodateien gemäss lokalem Urheberrecht zu verwenden.
- **Kontakt:** [allegra@miamusica.io](mailto:allegra@miamusica.io)
