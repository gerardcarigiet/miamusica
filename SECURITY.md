# Sicherheitsrichtlinie (Security Policy)

## Unterstützte Versionen

MiaMusica befindet sich in aktiver Entwicklung. Sicherheitsupdates werden jeweils für den aktuellen Stand auf dem `main`-Branch sowie das neueste GitHub Release bereitgestellt.

| Version | Unterstützt |
| --- | --- |
| `main` / Neuestes Release | Ja |
| Ältere Releases | Nein |

## Sicherheitslücke melden

Bitte melde Sicherheitslücken **nicht** über ein öffentliches GitHub Issue.

Nutze stattdessen **GitHub Private Vulnerability Reporting** unter dem Tab **Security → Advisories → Report a vulnerability** in diesem Repository oder schreib direkt an **allegra@miamusica.io**.

Bitte füge nach Möglichkeit folgende Angaben bei:
- Betroffene Komponente (Backend, Frontend, Desktop-App, Docker/Caddy, Subsonic API)
- Schritte zur Reproduktion oder Proof-of-Concept
- Geschätzte Auswirkung

Wir bemühen uns, Meldungen innerhalb von **72 Stunden** zu bestätigen und gemeinsam einen Fix zu koordinieren, bevor Details veröffentlicht werden.

## Sicherheitshinweise für den Selbstbetrieb

- Verwende für `.env` starke, zufällige Secrets und checke `.env` niemals in Git ein.
- Betreibe MiaMusica extern immer hinter HTTPS (z. B. über die mitgelieferte `Caddyfile`).
- Halte Dependencies und Docker-Images regelmässig aktuell.
