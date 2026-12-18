#!/usr/bin/env bash
# MiaMusica Direct SSH Deployment Script
# Usage: ./scripts/deploy.sh <VPS_HOST> [VPS_USER]

set -e

VPS_HOST="${1:-${VPS_HOST:?Usage: $0 <VPS_HOST> [VPS_USER]}}"
VPS_USER="${2:-root}"
VPS_DIR="${VPS_DIR:-/opt/containers/miamusica}"

echo "=================================================="
echo "🚀 MiaMusica: Push to GitHub & Deploy to VPS via SSH"
echo "=================================================="

# 1. Git Push to GitHub
echo "📤 Pushing code to GitHub..."
git push origin main

# 2. SSH into VPS and trigger git pull & docker rebuild
echo "📡 Executing git pull & Docker rebuild on VPS (${VPS_HOST})..."
ssh -o StrictHostKeyChecking=accept-new "${VPS_USER}@${VPS_HOST}" "cd ${VPS_DIR} && git pull origin main && docker compose up -d --build"

echo "=================================================="
echo "✅ Deployment auf VPS (${VPS_HOST}) erfolgreich abgeschlossen!"
echo "=================================================="
