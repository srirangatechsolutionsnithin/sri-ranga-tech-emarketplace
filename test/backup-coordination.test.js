import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const lib = fileURLToPath(new URL('../deploy/linux/lib/backup.sh', import.meta.url));
const setup = (t, mode) => {
  const root = mkdtempSync(join(tmpdir(), 'sr-backup-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'data/assets/staging'), { recursive: true });
  mkdirSync(join(root, 'backups'));
  writeFileSync(join(root, 'data/assets/staging/example.txt'), 'Synthetic staged file');
  writeFileSync(join(root, 'backups/last-success'), 'previous\n');
  const script = String.raw`
set -Eeuo pipefail
source "$LIB"
DATA_DIR="$ROOT/data"; BACKUP_DIR="$ROOT/backups"; DB_MODE=local; DRY_RUN=0
BACKUP_GPG_RECIPIENT=""; BACKUP_REMOTE=""; BACKUP_KEEP_DAYS=7
CONFIG_FILE="$ROOT/config"; SRS_LINUX_DIR="$ROOT"
touch "$CONFIG_FILE"
log() { :; }; ok() { :; }; warn() { printf '%s\n' "$*" >&2; }; debug() { :; }
die() { echo "$*" >&2; exit 1; }; have() { command -v "$1" >/dev/null; }
localdb_enabled() { return 0; }
localdb_dump() { head -c 18000 /dev/urandom | base64; echo 'PostgreSQL database dump complete'; }
backup_systemd_available() { [[ "$MODE" != no-systemd ]]; }
sleep() { :; }
systemctl() {
  printf '%s\n' "$*" >>"$ROOT/systemctl.log"
  case "$1" in
    show)
      case "$3 $4" in
        '-p LoadState')
          if [[ "$MODE" == missing ]]; then echo not-found; return 1; fi
          echo loaded ;;
        '-p ActiveState')
          case "$2" in
            *requests.timer) echo inactive ;;
            *sync.timer) echo active ;;
            *sync.service)
              if [[ ! -f "$ROOT/drained" ]]; then touch "$ROOT/drained"; echo activating; else echo inactive; fi ;;
            *) echo inactive ;;
          esac ;;
      esac ;;
    stop|start)
      if [[ "$MODE" == resume-fail && "$1" == start ]]; then return 1; fi ;;
  esac
}
tar() {
  if [[ "$1" == -czf && "$2" == */app-data.tar.gz ]]; then
    printf 'archive\n' >>"$ROOT/tar.log"
    case "$MODE" in
      retry) if [[ ! -f "$ROOT/retried" ]]; then touch "$ROOT/retried"; return 1; fi ;;
      changing) return 1 ;;
      fatal) return 2 ;;
    esac
  fi
  command tar "$@"
}
if [[ "$MODE" == locked ]]; then
  exec 9>"$BACKUP_DIR/.backup.lock"; flock -n 9
fi
backup_all
`;
  const r = spawnSync('bash', ['-c', script], { env: { ...process.env, LIB: lib, ROOT: root, MODE: mode }, encoding: 'utf8', timeout: 15000 });
  const read = name => { try { return readFileSync(join(root, name), 'utf8'); } catch { return ''; } };
  return { root, r, read, dirs: readdirSync(join(root, 'backups')) };
};
test('backup waits for photo jobs, restores only the previously active timer, and keeps staging in the verified archive', t => {
  const { r, root, read, dirs } = setup(t, 'retry');
  assert.equal(r.status, 0, r.stderr);
  assert.notEqual(read('backups/last-success'), 'previous\n');
  const log = read('systemctl.log');
  assert.match(log, /stop sri-ranga-assets-sync.timer/);
  assert.match(log, /show sri-ranga-assets-sync.service -p ActiveState --value\nshow sri-ranga-assets-sync.service -p ActiveState --value/);
  assert.match(log, /start sri-ranga-assets-sync.timer/);
  assert.doesNotMatch(log, /(?:stop|start) sri-ranga-assets-requests.timer/);
  assert.equal(read('tar.log'), 'archive\narchive\n');
  const backup = join(root, 'backups', dirs.find(x => /^20\d/.test(x)));
  const check = spawnSync('sha256sum', ['-c', 'SHA256SUMS'], { cwd: backup, encoding: 'utf8' });
  assert.equal(check.status, 0, check.stderr);
  const files = spawnSync('tar', ['-tzf', join(backup, 'app-data.tar.gz')], { encoding: 'utf8' });
  assert.match(files.stdout, /assets\/staging\/example.txt/);
});
for (const [mode, attempts] of [['changing', 3], ['fatal', 1], ['resume-fail', 1]]) {
  test('backup fails safely: ' + mode, t => {
    const { r, read, dirs } = setup(t, mode);
    assert.notEqual(r.status, 0);
    assert.equal(read('backups/last-success'), 'previous\n');
    assert.match(read('systemctl.log'), /start sri-ranga-assets-sync.timer/);
    assert.equal(read('tar.log').split('\n').filter(Boolean).length, attempts);
    assert.ok(dirs.filter(x => /^20\d/.test(x)).every(x => x.endsWith('.partial')));
  });
}
for (const mode of ['no-systemd', 'missing']) {
  test('backup also works without installed photo timers: ' + mode, t => {
    const { r, read } = setup(t, mode);
    assert.equal(r.status, 0, r.stderr);
    assert.notEqual(read('backups/last-success'), 'previous\n');
  });
}
test('overlapping backups are rejected before touching timers or last-success', t => {
  const { r, read } = setup(t, 'locked');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Another backup is running/);
  assert.equal(read('systemctl.log'), '');
  assert.equal(read('backups/last-success'), 'previous\n');
});
