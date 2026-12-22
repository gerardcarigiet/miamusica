# MiaMusica Fire TV App (APK)

Native Android / Amazon Fire TV App mit eigener Kachel auf dem Fire-TV-Startbildschirm, **QR- & 6-stelligem Koppelungscode** (wie OptiSigns) und direkter **Remote-Audio-Wiedergabe** ohne Fernbedienungs-Klick (`mediaPlaybackRequiresUserGesture = false`).

## 1. APK herunterladen
- Nach jedem Push baut GitHub Actions automatisch unter **Actions → Build Fire TV APK → Artifacts** die fertige **`MiaMusica-FireTV-APK`** (`app-debug.apk`).
- Über **Run workflow** kannst du bei Bedarf auch eine eigene Server-URL (z. B. Self-Hosting) angeben.

## 2. Auf dem Amazon Fire TV Stick installieren (in 1 Minute)
1. Auf dem Fire TV Stick unter **Einstellungen → Mein Fire TV → Entwickleroptionen** → **Apps unbekannter Herkunft** für **Downloader** aktivieren.
2. Kostenlose **Downloader**-App aus dem Amazon Appstore öffnen, APK-Link eingeben und installieren.
3. **MiaMusica TV** auf dem Fire TV Startbildschirm öffnen → **QR-Code mit dem Handy scannen** (oder den 6-stelligen Code in MiaMusica unter **📺 Fire TV & TV-Remote** eingeben) → fertig!

> **Tipp:** Mit der **Menü-Taste (≡)** auf der Fire-TV-Fernbedienung kannst du die Server-URL jederzeit direkt auf dem Fernseher anpassen.
