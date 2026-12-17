#!/usr/bin/env bash
# MiaMusica Direct SSH Deployment Script
# Usage: ./scripts/deploy.sh

set -e

VPS_HOST="${1:-187.124.18.45}"
VPS_USER="${2:-root}"

echo "=================================================="
echo "🚀 MiaMusica: Push to GitHub & Deploy to VPS via SSH"
echo "=================================================="

# 1. Git Push to GitHub
echo "📤 Pushing code to GitHub..."
git push origin main

# 2. SSH into VPS and trigger git pull & docker rebuild
echo "📡 Executing git pull & Docker rebuild on VPS (${VPS_HOST})..."
ssh -o StrictHostKeyChecking=no "${VPS_USER}@${VPS_HOST}" "cd /opt/containers/family-music && git pull origin main && docker compose up -d --build"

echo "=================================================="
echo "✅ Deployment auf VPS (187.124.18.45) erfolgreich abgeschlossen!"
echo "=================================================="
