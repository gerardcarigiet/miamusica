#!/usr/bin/env bash
# Script to install a cron job for automatic 2-way sync every 15 minutes

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SYNC_SCRIPT="${PROJECT_DIR}/scripts/sync_two_way.sh"

chmod +x "${SYNC_SCRIPT}"

# Schedule every 15 minutes
CRON_JOB="*/15 * * * * ${SYNC_SCRIPT} > \"${PROJECT_DIR}/backend/storage/sync.log\" 2>&1"

# Add cron job if not already present
(crontab -l 2>/dev/null | grep -v "sync_two_way.sh" ; echo "${CRON_JOB}") | crontab -

echo "=================================================="
echo "✅ Automatischer Sync-Cronjob wurde eingerichtet!"
echo "⏰ Ausführung: Alle 15 Minuten (Mac ↔ VPS)"
echo "📄 Logfile: ${PROJECT_DIR}/backend/storage/sync.log"
echo "=================================================="
