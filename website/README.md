# MiaMusica Appetizer-Website (Docker + Traefik)

Schlanke, statische Produkt-Website für MiaMusica – vollständig getrennt von der privaten Mediathek, betrieben mit `caddy:2-alpine` (< 10 MB RAM) hinter dem bestehenden Traefik-Proxy. Enthält zwei Privacy-First-Analytics-Varianten (ohne Cookies, ohne Drittanbieter):

1. **GoAccess (Server-Logs):** Reine Auswertung der Caddy-JSON-Access-Logs direkt auf dem VPS (0 MB RAM im Leerlauf, funktioniert selbst bei deaktiviertem JavaScript).
2. **Umami (Web-Dashboard):** Selbst gehostetes, cookiefreies Dashboard auf einer eigenen Subdomain (`UMAMI_DOMAIN`), First-Party über `/stats/*` angebunden.

## Deployment auf dem VPS

1. DNS-Einträge (`A`/`AAAA`) auf die IP deines VPS setzen:
   - `WEBSITE_DOMAIN` (z. B. `miamusica.io` + `www.miamusica.io`)
   - `UMAMI_DOMAIN` (z. B. `stats.miamusica.io`)
2. Konfiguration anlegen:
   ```bash
   cd website
   cp .env.example .env
   nano .env
   ```
   Setze `WEBSITE_DOMAIN`, `UMAMI_DOMAIN`, `UMAMI_APP_SECRET` (`openssl rand -hex 32`) und `UMAMI_DB_PASSWORD`.
3. Starten:
   ```bash
   docker compose up -d
   ```

Traefik holt automatisch Let's-Encrypt-SSL-Zertifikate für `WEBSITE_DOMAIN` und `UMAMI_DOMAIN`.

## Variante 1: GoAccess (Server-Log-Auswertung)

Caddy schreibt automatisch rotierte JSON-Logs nach `website/logs/access.log` (max. 30 Tage Aufbewahrung).

- **Interaktive Live-Auswertung im Terminal (SSH):**
  ```bash
  ./scripts/goaccess-report.sh
  ```
- **Statischen HTML-Report erzeugen (`website/reports/goaccess.html`):**
  ```bash
  ./scripts/goaccess-report.sh html
  ```

## Variante 2: Umami aktivieren (Web-Dashboard)

1. Öffne `https://<UMAMI_DOMAIN>` im Browser und melde dich mit dem Standard-Login `admin` / `umami` an.
2. **Sofort Passwort ändern** (*Settings → Profile*).
3. Unter *Websites → Add website* deine Domain (z. B. `miamusica.io`) anlegen und die generierte **Website ID** kopieren.
4. Die ID in `website/.env` eintragen:
   ```env
   UMAMI_WEBSITE_ID=<deine-umami-website-id>
   ```
5. Website-Container neu laden (damit Caddy die neue Umgebungsvariable übernimmt):
   ```bash
   docker compose up -d website
   ```

Ab sofort liefert Caddy `/stats/loader.js` mit deiner Website-ID aus und proxyt `/stats/script.js` sowie `/stats/api/send` als First-Party-Anfragen intern an Umami – komplett ohne Cookies und ohne externe Domains in der CSP.

## Updates einspielen

Nach Änderungen an `website/public/index.html` ist kein Container-Rebuild nötig – die Datei ist direkt gemountet und sofort live.
