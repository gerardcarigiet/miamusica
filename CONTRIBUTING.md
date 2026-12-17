# Mitwirken an MiaMusica (Contributing)

Vielen Dank für dein Interesse an **MiaMusica**! Beiträge, Fehlerberichte, Verbesserungsvorschläge und Dokumentation sind herzlich willkommen.

## Wie du helfen kannst

- **Fehler melden:** Nutze das [Bug-Report-Template](.github/ISSUE_TEMPLATE/bug_report.yml) und gib möglichst Plattform (Web, iOS, macOS/Windows/Linux Desktop), Schritte zum Reproduzieren und Logs an.
- **Ideen & Features:** Erstelle einen [Feature-Request](.github/ISSUE_TEMPLATE/feature_request.yml) und beschreibe den konkreten Anwendungsfall.
- **Pull Requests:** Kleine, fokussierte PRs mit klarer Beschreibung lassen sich am schnellsten prüfen und übernehmen.

## Lokale Entwicklung & Tests

### Backend (FastAPI / Python)
```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt -r requirements-dev.txt
pytest
```

### Frontend (Next.js / TypeScript)
```bash
cd frontend
npm ci
npm run dev    # Lokaler Entwicklungsserver
npm run build  # Produktions-Build prüfen
```

### Desktop-App (Electron)
```bash
cd desktop
npm ci
npm start
```

## Konventionen

- **Commit-Messages:** Bitte orientiere dich an [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `ui:`, `docs:`, `chore:`, `perf:`).
- **Transparenz:** Ergänze bei nutzerrelevanten Änderungen einen kurzen Eintrag im Abschnitt `[Unreleased]` in der [CHANGELOG.md](CHANGELOG.md).
- **Datenschutz & Sicherheit:** Committe niemals `.env`-Dateien, API-Keys, Passwörter oder private Audiodateien.

## Lizenzhinweis

Mit dem Einreichen eines Pull Requests erklärst du dich damit einverstanden, dass dein Beitrag unter der Projektlizenz (**GNU AGPL-3.0**, siehe [LICENSE](LICENSE) und [LICENSING.md](LICENSING.md)) veröffentlicht wird.
