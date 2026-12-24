#!/usr/bin/env bash
# Runs the whole test suite against a throwaway PostgreSQL 16, inside a disposable Node 22 container with the psql client installed (the PostgreSQL-backed tests
# are skipped without psql). Run it from the source checkout:  bash scripts/test-in-docker.sh
# Touches nothing else: the database, network and containers it creates are removed on exit. It never reads .env or the production database.
set -euo pipefail
cd "$(dirname "$0")/.."
NET="emarket-test-net-$$" DB="emarket-test-db-$$" PW="test-$(head -c8 /dev/urandom | od -An -tx1 | tr -d ' \n')"
cleanup() { docker rm -f "$DB" >/dev/null 2>&1 || true; docker network rm "$NET" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker network create "$NET" >/dev/null
docker run -d --name "$DB" --network "$NET" -e POSTGRES_PASSWORD="$PW" -e POSTGRES_DB=emarket_test postgres:16 >/dev/null
for i in $(seq 1 30); do docker exec "$DB" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done
docker run --rm --network "$NET" -v "$PWD":/app -w /app \
  -e DATABASE_URL="postgres://postgres:$PW@$DB:5432/emarket_test" \
  -e PGHOST="$DB" -e PGUSER=postgres -e PGPASSWORD="$PW" \
  -e PAYMENT_WEBHOOK_SECRET=test-webhook-secret-0123456789abcdef \
  node:22 sh -c 'apt-get update -qq >/dev/null && apt-get install -y -qq postgresql-client python3-venv python3-numpy >/dev/null && python3 -m venv --system-site-packages /opt/asset-test && /opt/asset-test/bin/pip install --no-cache-dir --only-binary=Pillow -r assets-worker/requirements-image.txt && export PATH=/opt/asset-test/bin:$PATH ASSET_REQUIRE_IMAGE_CODECS=1 && python3 assets-worker/check_image_codecs.py && npm ci --no-audit --no-fund --loglevel=error && npm test'
