# MiaMusica Mobile (iOS & Android)

Leichter Capacitor-Wrapper für **iPhone, iPad & Android**, der sich direkt mit deinem MiaMusica-Server verbindet.

---

## 1. Einmalige Voraussetzungen auf dem Mac (für iPhone / iPad)

1. **Xcode** aus dem Mac App Store installieren *(kostenlos, ca. 10 GB)*.
2. Xcode einmal öffnen und die Lizenz akzeptieren, danach im Terminal ausführen:
   ```bash
   sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
   ```
3. **CocoaPods** installieren (falls noch nicht vorhanden):
   ```bash
   sudo gem install cocoapods
   # Alternativ mit Homebrew: brew install cocoapods
   ```

---

## 2. iOS-Projekt erzeugen & per USB-Kabel aufs iPhone laden

```bash
cd mobile
npm install
npm run ios:init
npm run ios:open
```

In **Xcode**:
1. Links auf **App** klicken → Reiter **Signing & Capabilities**.
2. Bei **Team** deinen Apple-Account auswählen (kostenlos oder Apple Developer Account) und bei **Bundle Identifier** ggf. etwas Eindeutiges eintragen (z. B. `ch.deinefamilie.miamusica`).
3. **Hintergrund-Audio aktivieren** (damit Musik bei gesperrtem Bildschirm weiterläuft):
   - **+ Capability** → **Background Modes** hinzufügen → Häkchen bei **Audio, AirPlay, and Picture in Picture**.
4. iPhone per **USB-Kabel** an den Mac anschliessen (auf dem iPhone ggf. *Einstellungen → Datenschutz & Sicherheit → Entwicklermodus* aktivieren).
5. Oben in Xcode dein iPhone auswählen und auf **▶ (Run)** klicken.
6. Beim ersten Start auf dem iPhone einmalig unter *Einstellungen → Allgemein → VPN & Geräteverwaltung* dem Entwicklerprofil vertrauen.

### Hinweis zur Haltbarkeit auf iPhones
- **Kostenloser Apple Account:** App läuft **7 Tage**, danach kurz wieder per Kabel über Xcode erneuern.
- **Apple Developer Account (USD 99/Jahr):** Per Kabel **1 Jahr** gültig — oder noch bequemer per **TestFlight** ohne Kabel an alle Familien-iPhones verteilen.

---

## Optional: Server-URL fest einbauen

Wenn Familienmitglieder die Server-Adresse gar nicht erst eintippen sollen, kannst du in `capacitor.config.json` unter `"server"` direkt deine feste URL ergänzen:

```json
"server": {
  "url": "https://musik.deinefamilie.ch",
  "allowNavigation": ["*"],
  "cleartext": true
}
```

Danach einmal `npm run ios:sync` ausführen.

---

## Android (`.apk` per Kabel oder Link)

```bash
cd mobile
npm install
npm run android:init
npm run android:open
```

In Android Studio über **Build → Build Bundle(s) / APK(s) → Build APK(s)** eine `.apk` erzeugen und direkt auf Android-Handys installieren (hält dauerhaft, ohne Ablaufdatum).
