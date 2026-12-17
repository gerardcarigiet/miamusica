# Apple Release Guide — TestFlight (iOS) & Signierte macOS `.dmg`

Kompakte Checkliste, um MiaMusica für die **10–20 Open-Beta-Familien** ohne Kabel, ohne 7-Tage-Limit und ohne macOS-Gatekeeper-Warnung auszuliefern.

---

## 1. Apple Developer Account (einmalig)
1. Unter [developer.apple.com/programs](https://developer.apple.com/programs/) im **Apple Developer Program** anmelden *(USD 99 / Jahr)*.
2. Nach Freischaltung (meist 24–48 Std.) in **Xcode → Settings → Accounts** deine Apple-ID neu anmelden, damit dein bezahltes Team sichtbar ist.

---

## 2. iOS-App über TestFlight an Test-Familien verteilen (ohne Kabel)

1. Projekt öffnen:
   ```bash
   open mobile/ios/App/App.xcodeproj
   ```
2. In **App → Signing & Capabilities**:
   - **Team:** dein bezahltes Apple-Developer-Team auswählen.
   - **Bundle Identifier:** z. B. `org.miamusica.mobile` (oder `ch.miamusica.app`).
3. In [appstoreconnect.apple.com](https://appstoreconnect.apple.com):
   - **Meine Apps → + Neue App → iOS** → Name `MiaMusica`, exakt dieselbe Bundle-ID wählen.
4. In **Xcode**:
   - Oben als Zielgerät **Any iOS Device (arm64)** auswählen.
   - Menü **Product → Archive** → danach **Distribute App → App Store Connect → Upload**.
5. In **App Store Connect → TestFlight**:
   - **Interne Gruppe** (bis 100 Team-Mitglieder): sofort ohne Apple-Prüfung verteilbar.
   - **Externe Gruppe („Open Beta Familien“):** Einmalige kurze Beta-Prüfung durch Apple (~24 Std.) → danach **Öffentlichen Link aktivieren** (`https://testflight.apple.com/join/...`) und diesen Link in `landing/index.html` eintragen!

> **Hinweis für den späteren öffentlichen App Store:**
> Für die öffentliche App-Store-Freigabe sollte in den Review-Notizen klar stehen, dass MiaMusica ein privater Client für selbstgehostete Familien-Mediatheken (eigene CDs/LPs und eigene Audiodateien) ist.

---

## 3. Signierte & notarisierte macOS `.dmg` (automatisch in GitHub Actions)

Die Workflow-Konfiguration in [.github/workflows/build-desktop.yml](../.github/workflows/build-desktop.yml) und [desktop/package.json](../desktop/package.json) ist bereits fertig vorbereitet. Du musst nur einmalig **5 GitHub Secrets** hinterlegen:

### A) Zertifikat als `.p12` exportieren (auf dem Mac)
1. **Xcode → Settings → Accounts → Manage Certificates → + → Developer ID Application**.
2. **Schlüsselbundverwaltung (Keychain Access)** öffnen → Kategorie *Meine Zertifikate* → **Developer ID Application: …** rechtsklicken → **Exportieren…** als `miamusica-dev-id.p12` mit starkem Passwort.
3. Im Terminal als Base64 kopieren:
   ```bash
   base64 -i miamusica-dev-id.p12 | pbcopy
   ```

### B) App-spezifisches Passwort für Apple-Notarisierung erstellen
1. Auf [account.apple.com](https://account.apple.com) → **Anmelden und Sicherheit → App-spezifische Passwörter** → neues Passwort z. B. `MiaMusica-Notarize` erzeugen.
2. Deine **Team ID** findest du auf [developer.apple.com/account](https://developer.apple.com/account) unter *Membership Details* (10 Zeichen).

### C) Die 5 Secrets in GitHub eintragen
In deinem GitHub-Repo unter **Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Wert |
|---|---|
| `CSC_LINK` | Der Base64-Text aus Schritt A (`pbcopy`) |
| `CSC_KEY_PASSWORD` | Das Passwort der `.p12`-Datei |
| `APPLE_ID` | Deine Apple-ID E-Mail |
| `APPLE_APP_SPECIFIC_PASSWORD` | Das App-spezifische Passwort aus Schritt B |
| `APPLE_TEAM_ID` | Deine 10-stellige Apple Team ID |

Sobald diese 5 Secrets hinterlegt sind, erzeugt jeder neue Release-Tag (`git tag v1.1.0 && git push origin v1.1.0`) automatisch eine **vollständig signierte & von Apple notarisierte macOS `.dmg`** ohne Gatekeeper-Warnung!

---

## 4. Landingpage live schalten (GitHub Pages)
1. Im GitHub-Repo → **Settings → Pages**.
2. Unter **Build and deployment → Source** auf **GitHub Actions** umstellen.
3. Beim nächsten Push auf `landing/` (oder manuell unter **Actions → Deploy MiaMusica Landing Page → Run workflow**) geht die Seite sofort live — und lässt sich unter *Custom domain* direkt mit `miamusica.ch` verbinden.
