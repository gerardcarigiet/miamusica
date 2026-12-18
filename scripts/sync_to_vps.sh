#!/usr/bin/env bash
# Automated content synchronization script from localhost to Hostinger VPS
# Usage: ./scripts/sync_to_vps.sh <VPS_HOST> [VPS_USER]

VPS_HOST="${1:-${VPS_HOST:?Usage: $0 <VPS_HOST> [VPS_USER]}}"
VPS_USER="${2:-root}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
mkdir -p "${SCRIPT_DIR}/../backend/storage"
LOCAL_STORAGE="$(cd "${SCRIPT_DIR}/../backend/storage" && pwd)"

CONTROL_SOCKET="/tmp/ssh_mux_${VPS_HOST}_${VPS_USER}"
SSH_OPTS="-o ControlMaster=auto -o ControlPath=${CONTROL_SOCKET} -o ControlPersist=600"

ssh_run() {
    ssh ${SSH_OPTS} "${VPS_USER}@${VPS_HOST}" "$@"
}

rsync_run() {
    rsync -avz -e "ssh ${SSH_OPTS}" "$@"
}

cleanup_ssh() {
    ssh -O exit ${SSH_OPTS} "${VPS_USER}@${VPS_HOST}" 2>/dev/null || true
}
trap cleanup_ssh EXIT

echo "=================================================="
echo "🚀 MiaMusica: Synchronisiere localhost -> VPS (${VPS_HOST})"
echo "=================================================="

if [ ! -d "${LOCAL_STORAGE}" ]; then
    echo "❌ Fehler: Lokaler Ordner ${LOCAL_STORAGE} wurde nicht gefunden."
    exit 1
fi

# Initial connection to open master socket
echo "🔑 Verbinde zum VPS..."
ssh_run "docker exec miamusica-backend mkdir -p /storage/audio /storage/covers"

# 1. Sync Audio Files
echo "🎵 Übertrage MP3/FLAC Audio-Dateien..."
rsync_run --progress "${LOCAL_STORAGE}/audio/" "${VPS_USER}@${VPS_HOST}:/tmp/sync_audio/"
ssh_run "docker cp /tmp/sync_audio/. miamusica-backend:/storage/audio/ && rm -rf /tmp/sync_audio"

# 2. Sync Cover Images
echo "🖼️ Übertrage Cover-Art Bilder..."
if [ -d "${LOCAL_STORAGE}/covers" ]; then
    rsync_run --progress "${LOCAL_STORAGE}/covers/" "${VPS_USER}@${VPS_HOST}:/tmp/sync_covers/"
    ssh_run "docker cp /tmp/sync_covers/. miamusica-backend:/storage/covers/ && rm -rf /tmp/sync_covers"
fi

# 3. Sync Database (music.db)
if [ -f "${LOCAL_STORAGE}/music.db" ]; then
    echo "🗄️ Übertrage SQLite-Datenbank (music.db)..."
    rsync_run "${LOCAL_STORAGE}/music.db" "${VPS_USER}@${VPS_HOST}:/tmp/music.db"
    ssh_run "docker cp /tmp/music.db miamusica-backend:/storage/music.db.tmp && docker exec miamusica-backend mv /storage/music.db.tmp /storage/music.db && rm -f /tmp/music.db"
fi

# 4. Trigger storage rescan & permission fix on VPS
echo "🔄 Aktualisiere Mediathek & Dateirechte auf dem VPS..."
ssh_run "docker exec miamusica-backend python3 -c \"
try:
    from app.main import scan_existing_storage_files
    scan_existing_storage_files()
    print('Rescan complete.')
except Exception as e:
    print('Rescan note:', e)
\""

echo "=================================================="
echo "✅ Synchronisation erfolgreich abgeschlossen!"
echo "=================================================="
