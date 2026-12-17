#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEBSITE_DIR="$(dirname "$SCRIPT_DIR")"
LOG_FILE="$WEBSITE_DIR/logs/access.log"
REPORT_DIR="$WEBSITE_DIR/reports"

if [[ ! -f "$LOG_FILE" ]]; then
  echo "Noch keine Access-Logs unter $LOG_FILE gefunden."
  echo "Starte zuerst 'docker compose up -d' in $WEBSITE_DIR und rufe die Website einmal auf."
  exit 1
fi

mkdir -p "$REPORT_DIR"

MODE="${1:-tui}"

case "$MODE" in
  tui)
    docker compose -f "$WEBSITE_DIR/docker-compose.yml" --profile goaccess run --rm -it goaccess \
      /var/log/caddy/access.log \
      --log-format=CADDY \
      --anonymize-ip
    ;;
  html)
    docker compose -f "$WEBSITE_DIR/docker-compose.yml" --profile goaccess run --rm goaccess \
      /var/log/caddy/access.log \
      --log-format=CADDY \
      --anonymize-ip \
      -o /reports/goaccess.html
    echo "HTML-Report erstellt: $REPORT_DIR/goaccess.html"
    ;;
  *)
    echo "Verwendung: $0 [tui|html]"
    exit 1
    ;;
esac
