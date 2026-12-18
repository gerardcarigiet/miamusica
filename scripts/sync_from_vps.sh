#!/usr/bin/env bash
# Automated content synchronization script from Hostinger VPS to localhost (Download / Pull)
# Usage: ./scripts/sync_from_vps.sh <VPS_HOST> [VPS_USER]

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
echo "📥 MiaMusica: Synchronisiere VPS (${VPS_HOST}) -> localhost"
echo "=================================================="

mkdir -p "${LOCAL_STORAGE}/audio" "${LOCAL_STORAGE}/covers"

# Initial connection to open master socket & pack files if needed
echo "🔑 Verbinde zum VPS..."
ssh_run "docker exec miamusica-backend mkdir -p /storage/audio /storage/covers"

# 1. Download Audio Files from VPS
echo "🎵 Lade MP3/FLAC Audio-Dateien vom VPS herunter..."
ssh_run "docker cp miamusica-backend:/storage/audio/. /tmp/sync_audio_down/ 2>/dev/null || true"
rsync_run --progress "${VPS_USER}@${VPS_HOST}:/tmp/sync_audio_down/" "${LOCAL_STORAGE}/audio/"
ssh_run "rm -rf /tmp/sync_audio_down"

# 2. Download Cover Images from VPS
echo "🖼️ Lade Cover-Art Bilder vom VPS herunter..."
ssh_run "docker cp miamusica-backend:/storage/covers/. /tmp/sync_covers_down/ 2>/dev/null || true"
rsync_run --progress "${VPS_USER}@${VPS_HOST}:/tmp/sync_covers_down/" "${LOCAL_STORAGE}/covers/"
ssh_run "rm -rf /tmp/sync_covers_down"

# 3. Download Database (music.db) from VPS if requested
echo "🗄️ Lade SQLite-Datenbank (music.db) herunter..."
ssh_run "docker cp miamusica-backend:/storage/music.db /tmp/music_down.db 2>/dev/null || true"
rsync_run "${VPS_USER}@${VPS_HOST}:/tmp/music_down.db" "${LOCAL_STORAGE}/music.db.tmp"
mv "${LOCAL_STORAGE}/music.db.tmp" "${LOCAL_STORAGE}/music.db"
ssh_run "rm -f /tmp/music_down.db"

echo "=================================================="
echo "✅ Download-Synchronisation erfolgreich abgeschlossen!"
echo "=================================================="
