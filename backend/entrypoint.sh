#!/bin/sh
set -e

# Ensure existing mounted /storage volume is writable by non-root appuser
if [ "$(id -u)" = "0" ]; then
  mkdir -p "${STORAGE_DIR:-/storage}"
  chown -R appuser:appuser "${STORAGE_DIR:-/storage}" 2>/dev/null || true
  exec gosu appuser "$@"
fi

exec "$@"
