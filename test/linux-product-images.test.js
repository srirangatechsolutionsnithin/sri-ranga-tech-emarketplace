// Regression for the Linux installer (separate from the legacy assets-worker Compose stack).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

test('Linux API mounts the same published directory read-only, without changing its data mount', () => {
  const api = read('deploy/linux/docker/docker-compose.production.yml').split('  api:')[1].split('  mail:')[0];
  assert.match(api, /ASSET_PUBLISHED_DIR: \/assets\/published/);
  assert.match(api, /\$\{DATA_DIR:\?\}:\/app\/data/);
  assert.match(api, /source: \$\{ASSET_HOST_DIR:-\/var\/lib\/sri-ranga-emarket\/assets\}\/published\s+target: \/assets\/published\s+read_only: true/);
});

test('Linux nginx proxies product images and manifest before the broader static asset location', () => {
  const conf = read('deploy/linux/nginx/emarket.conf');
  const route = conf.match(/location \^~ \/assets\/store\/product-images\/\s*\{([^}]+)\}/);
  assert.ok(route);
  assert.match(route[1], /proxy_pass http:\/\/127\.0\.0\.1:@APP_PORT@;/);
  assert.doesNotMatch(route[1], /try_files|alias/);
  assert.match(conf, /location \^~ \/assets\/store\/\s*\{[^}]*try_files \$uri =404;/);
});

test('Linux Compose forwards the root-only env file asset path and preserves the local DB project', t => {
  if (spawnSync('bash', ['--version']).error) return t.skip('bash not installed');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'srs-linux-assets-'));
  try {
    const envfile = path.join(tmp, 'production.env');
    for (const [contents, expected] of [['ASSET_HOST_DIR="/mnt/custom assets"\n', '/mnt/custom assets'], ['', '/var/lib/sri-ranga-emarket/assets']]) {
      fs.writeFileSync(envfile, contents);
      const r = spawnSync('bash', ['-c', `set -euo pipefail
        source deploy/linux/lib/environment.sh
        source deploy/linux/lib/deployment.sh
        SRS_LINUX_DIR=deploy/linux
        ENV_FILE="$1"
        APP_IMAGE=srs-emarket DATA_DIR=/data MIGRATE_ENV_FILE=/migrate APP_PORT=4000 DB_MODE=local DB_ENV_FILE=/db DB_DATA_DIR=/db-data
        docker() { printf '%s\\n' "$ASSET_HOST_DIR" "$*"; }
        compose up -d api mail`, 'bash', envfile], { cwd: root, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stdout.split('\n')[0], expected);
      assert.match(r.stdout, /--project-name sri-ranga-emarket .*docker-compose\.localdb\.yml up -d api mail/);
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
