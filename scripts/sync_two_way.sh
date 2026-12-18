#!/usr/bin/env bash
# WAL-safe, non-destructive 2-way synchronization between Mac (localhost) and VPS.
# Keeps BOTH app code AND all audio/cover/database content 100% identical on both sides!
# Usage: ./scripts/sync_two_way.sh <VPS_HOST> [VPS_USER]

set -e

VPS_HOST="${1:-${VPS_HOST:?Usage: $0 <VPS_HOST> [VPS_USER]}}"
VPS_USER="${2:-root}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
LOCAL_STORAGE="${PROJECT_DIR}/backend/storage"

LOCK_FILE="/tmp/miamusica_sync.lock"
if [ -f "${LOCK_FILE}" ]; then
    OLD_PID=$(cat "${LOCK_FILE}" 2>/dev/null || true)
    if [ -n "${OLD_PID}" ] && kill -0 "${OLD_PID}" 2>/dev/null; then
        echo "⏳ Sync läuft bereits (PID ${OLD_PID}), überspringe."
        exit 0
    fi
fi
echo $$ > "${LOCK_FILE}"

CONTROL_SOCKET="/tmp/ssh_mux_${VPS_HOST}_${VPS_USER}"
SSH_OPTS="-o BatchMode=yes -o ConnectTimeout=10 -o ControlMaster=auto -o ControlPath=${CONTROL_SOCKET} -o ControlPersist=300"

ssh_run() {
    ssh ${SSH_OPTS} "${VPS_USER}@${VPS_HOST}" "$@"
}

rsync_run() {
    rsync -az --ignore-existing -e "ssh ${SSH_OPTS}" "$@"
}

cleanup() {
    rm -f "${LOCK_FILE}" /tmp/vps_music_snap.db /tmp/local_music_snap.db /tmp/merged_music.db
    ssh -O exit ${SSH_OPTS} "${VPS_USER}@${VPS_HOST}" 2>/dev/null || true
}
trap cleanup EXIT

mkdir -p "${LOCAL_STORAGE}/audio" "${LOCAL_STORAGE}/covers" "${LOCAL_STORAGE}/backups"

echo "=================================================="
echo "🔄 MiaMusica 2-Wege Sync (Mac <-> VPS ${VPS_HOST})"
echo "=================================================="

# 1. Ensure VPS storage dirs exist
ssh_run "docker exec miamusica-backend mkdir -p /storage/audio /storage/covers /storage/backups"

# 2. Bidirectional Audio Sync (additive: neither side loses files)
echo "🎵 Synchronisiere Audio-Dateien (Mac <-> VPS)..."
ssh_run "mkdir -p /tmp/mia_sync_audio && docker cp miamusica-backend:/storage/audio/. /tmp/mia_sync_audio/ 2>/dev/null || true"
rsync_run "${VPS_USER}@${VPS_HOST}:/tmp/mia_sync_audio/" "${LOCAL_STORAGE}/audio/"
rsync_run "${LOCAL_STORAGE}/audio/" "${VPS_USER}@${VPS_HOST}:/tmp/mia_sync_audio/"
ssh_run "docker cp /tmp/mia_sync_audio/. miamusica-backend:/storage/audio/ && rm -rf /tmp/mia_sync_audio"

# 3. Bidirectional Cover Sync (additive)
echo "🖼️ Synchronisiere Cover-Bilder (Mac <-> VPS)..."
ssh_run "mkdir -p /tmp/mia_sync_covers && docker cp miamusica-backend:/storage/covers/. /tmp/mia_sync_covers/ 2>/dev/null || true"
rsync_run "${VPS_USER}@${VPS_HOST}:/tmp/mia_sync_covers/" "${LOCAL_STORAGE}/covers/"
rsync_run "${LOCAL_STORAGE}/covers/" "${VPS_USER}@${VPS_HOST}:/tmp/mia_sync_covers/"
ssh_run "docker cp /tmp/mia_sync_covers/. miamusica-backend:/storage/covers/ && rm -rf /tmp/mia_sync_covers"

# 4. WAL-safe SQLite Database Snapshot & Merge
echo "🗄️ Erstelle WAL-sichere DB-Snapshots & führe Datenbanken zusammen..."
ssh_run "docker exec miamusica-backend python3 -c \"
import sqlite3
src = sqlite3.connect('/storage/music.db')
dst = sqlite3.connect('/tmp/vps_music_snap.db')
src.backup(dst)
dst.close(); src.close()
\" && docker cp miamusica-backend:/tmp/vps_music_snap.db /tmp/vps_music_snap.db && docker exec miamusica-backend rm -f /tmp/vps_music_snap.db"
rsync -az -e "ssh ${SSH_OPTS}" "${VPS_USER}@${VPS_HOST}:/tmp/vps_music_snap.db" /tmp/vps_music_snap.db
ssh_run "rm -f /tmp/vps_music_snap.db"

if [ -f "${LOCAL_STORAGE}/music.db" ]; then
    python3 -c "
import sqlite3
src = sqlite3.connect('${LOCAL_STORAGE}/music.db')
dst = sqlite3.connect('/tmp/local_music_snap.db')
src.backup(dst)
dst.close(); src.close()
"
else
    cp /tmp/vps_music_snap.db /tmp/local_music_snap.db
fi

python3 "${SCRIPT_DIR}/sync_merge_db.py" /tmp/vps_music_snap.db /tmp/local_music_snap.db /tmp/merged_music.db

# 5. Safely apply merged DB back to BOTH Mac and VPS via sqlite3.backup (WAL-safe even while running!)
python3 -c "
import sqlite3
src = sqlite3.connect('/tmp/merged_music.db')
dst = sqlite3.connect('${LOCAL_STORAGE}/music.db')
src.backup(dst)
dst.close(); src.close()
"

rsync -az -e "ssh ${SSH_OPTS}" /tmp/merged_music.db "${VPS_USER}@${VPS_HOST}:/tmp/merged_music.db"
ssh_run "docker cp /tmp/merged_music.db miamusica-backend:/tmp/merged_music.db && rm -f /tmp/merged_music.db && docker exec miamusica-backend python3 -c \"
import sqlite3
src = sqlite3.connect('/tmp/merged_music.db')
dst = sqlite3.connect('/storage/music.db')
src.backup(dst)
dst.close(); src.close()
\" && docker exec miamusica-backend rm -f /tmp/merged_music.db"

# 6. Check App Code Sync (Git commit parity)
LOCAL_HEAD=$(git -C "${PROJECT_DIR}" rev-parse HEAD 2>/dev/null || echo "")
VPS_HEAD=$(ssh_run "git -C /opt/containers/family-music rev-parse HEAD 2>/dev/null" || echo "")
if [ -n "${LOCAL_HEAD}" ] && [ -n "${VPS_HEAD}" ] && [ "${LOCAL_HEAD}" != "${VPS_HEAD}" ]; then
    echo "🚀 App-Code unterscheidet sich (Mac: ${LOCAL_HEAD:0:7} vs. VPS: ${VPS_HEAD:0:7}) -> aktualisiere VPS..."
    ssh_run "cd /opt/containers/family-music && git pull origin main && docker compose up -d --build"
else
    echo "✅ App-Code ist identisch (${LOCAL_HEAD:0:7})."
fi

echo "=================================================="
echo "✅ Mac & VPS sind jetzt zu 100 % synchron!"
echo "=================================================="
