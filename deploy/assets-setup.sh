#!/usr/bin/env bash
# Creates the narrow host folders for the assets worker. Idempotent; changes nothing else; never uses chmod -R 777.
#   sudo bash deploy/assets-setup.sh [BASE_DIR]          (default /var/lib/sri-ranga-emarket/assets)
# The worker and the api container both run as uid 1000 (the "node" user). published/ is written by the worker and mounted read-only into the api;
# requests/ is the one folder the api may write (queued Photos-screen button presses, applied by the worker).
set -euo pipefail
BASE="${1:-${ASSET_HOST_DIR:-/var/lib/sri-ranga-emarket/assets}}"
case "$BASE" in /|/var|/var/lib|/etc|/usr|/home|"") echo "refusing unsafe base dir: $BASE" >&2; exit 2;; esac
for d in originals staging state quarantine requests requests/done published published/files published/releases models backups; do install -d -m 0750 -o 1000 -g 1000 "$BASE/$d"; done
echo "folders ready under $BASE"; ls -ld "$BASE"/*
echo "next: put the original photos in $BASE/originals (or set ASSET_ORIGINALS_HOST_DIR to your existing images folder), then see docs/assets/DEPLOYMENT.md"
