import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, writeFileSync, chmodSync, existsSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const logs='ok(){ echo "ok $*"; }; warn(){ echo "warn $*"; }; fail(){ echo "FAIL $*"; }; die(){ fail "$*"; exit 1; }; debug(){ :; }; log(){ :; }; have(){ command -v "$1" >/dev/null 2>&1; }';
// A fake rclone backed by a local folder: remote "fake:" maps to $FAKE_REMOTE.
function fixture(){
  const d=mkdtempSync(join(tmpdir(),'sr-bkremote-'));
  const bin=join(d,'bin'),remote=join(d,'remote'),backups=join(d,'backups');
  mkdirSync(bin);mkdirSync(remote);mkdirSync(backups);
  for(const n of ['20270101-023000','20270102-023000','notes']){mkdirSync(join(remote,'b',n),{recursive:true});writeFileSync(join(remote,'b',n,'SHA256SUMS'),'x');}
  writeFileSync(join(bin,'rclone'),`#!/usr/bin/env bash
map(){ echo "\${1/fake:/$FAKE_REMOTE/}"; }
case "$1" in
 lsf) shift; [[ "$1" == --dirs-only ]] && shift; (cd "$(map "$1")" && for x in */; do [[ -d "$x" ]] && echo "$x"; done) ;;
 copy) src="$(map "$2")"; dst="$(map "$3")"; mkdir -p "$dst"; if [[ -d "$src" ]]; then cp -r "$src"/. "$dst"/; else cp "$src" "$dst"/; fi ;;
 cat) cat "$(map "$2")" ;;
 deletefile) rm -f "$(map "$2")" ;;
 *) exit 9 ;;
esac
`);chmodSync(join(bin,'rclone'),0o755);
  return {d,bin,remote,backups};
}
const sh=(f,script,env={})=>spawnSync('bash',['-Eeuo','pipefail','-c',script],{cwd:root,encoding:'utf8',timeout:20000,
  env:{...process.env,PATH:`${f.bin}:${process.env.PATH}`,FAKE_REMOTE:f.remote,BACKUP_DIR:f.backups,BACKUP_REMOTE:'rclone:fake:b',CONFIG_FILE:'x',...env}});

test('remote list returns only timestamp folders, oldest first',()=>{
  const f=fixture();
  const r=sh(f,`${logs}; source deploy/linux/lib/backup.sh; bk_remote_list`);
  assert.equal(r.status,0,r.stderr+r.stdout);assert.equal(r.stdout.trim(),'20270101-023000\n20270102-023000');
});
test('fetch latest downloads into remote-restore and is not seen as a local backup',()=>{
  const f=fixture();
  const r=sh(f,`${logs}; source deploy/linux/lib/backup.sh; p="$(bk_fetch_remote latest)"; echo "$p"; test -f "$p/SHA256SUMS" && echo has-sums`);
  assert.equal(r.status,0,r.stderr+r.stdout);
  assert.match(r.stdout,/remote-restore\/20270102-023000/);assert.match(r.stdout,/has-sums/);
  const l=sh(f,`${logs}; source deploy/linux/lib/backup.sh; bk_local_latest`);assert.notEqual(l.status,0);
});
test('fetch rejects names that are not timestamps (no path tricks)',()=>{
  const f=fixture();
  const r=sh(f,`${logs}; source deploy/linux/lib/backup.sh; bk_fetch_remote ../../etc`);
  assert.notEqual(r.status,0);assert.match(r.stdout,/not a timestamp/);
});
test('selftest writes, reads back and deletes',()=>{
  const f=fixture();
  const r=sh(f,`${logs}; source deploy/linux/lib/backup.sh; bk_remote_selftest && echo passed; ls "$FAKE_REMOTE/b/.selftest" | wc -l`);
  assert.equal(r.status,0,r.stderr+r.stdout);assert.match(r.stdout,/passed/);assert.match(r.stdout.trim().split('\n').pop(),/^0$/);
});
test('selftest fails when no remote is configured',()=>{
  const f=fixture();
  const r=sh(f,`${logs}; source deploy/linux/lib/backup.sh; bk_remote_selftest`,{BACKUP_REMOTE:''});
  assert.notEqual(r.status,0);
});
test('restore.sh still requires a real folder and documents the new shortcuts',()=>{
  const src=readFileSync(join(root,'deploy/linux/restore.sh'),'utf8');
  assert.match(src,/latest\|remote\|remote:NAME/);
  const lib=readFileSync(join(root,'deploy/linux/lib/backup.sh'),'utf8');
  assert.match(lib,/latest\) from="\$\(bk_local_latest\)"/);
  assert.match(lib,/verify_backup_dir "\$from"/);   // downloaded backups are checksum-verified like local ones
});
test('backup-check.sh exists and is syntactically valid',()=>{
  assert.ok(existsSync(join(root,'deploy/linux/backup-check.sh')));
  const r=spawnSync('bash',['-n',join(root,'deploy/linux/backup-check.sh')],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
});
