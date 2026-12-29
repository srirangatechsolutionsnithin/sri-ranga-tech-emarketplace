import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, rmSync, readFileSync, existsSync, utimesSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const shell=(script,env={})=>spawnSync('bash',['-Eeuo','pipefail','-c',script],{
  cwd:root,env:{...process.env,...env},encoding:'utf8',timeout:15000
});
const logs='ok(){ echo "ok $*"; }; warn(){ echo "warn $*"; }; fail(){ echo "FAIL $*"; }; die(){ fail "$*"; exit 1; }; debug(){ :; }; log(){ :; }';
function temp(t) {
  const dir=mkdtempSync(join(tmpdir(),'sr-backup-test-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir;
}
function backupDir(dir,name,days=0){
  const p=join(dir,name);mkdirSync(p);const date=new Date(Date.now()-days*86400000);utimesSync(p,date,date);return p;
}
const recent=['20260101-023000','20260102-023000','20260103-023000','20260104-023000'];

test('retention no-op with four fresh backups succeeds under errexit', t=>{
  const d=temp(t);for(const name of recent)backupDir(d,name);
  const r=shell('source deploy/linux/lib/backup.sh; '+logs+'; BACKUP_KEEP_DAYS=14; prune_backups; echo complete',{BACKUP_DIR:d});
  assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/complete/);
  for(const name of recent) assert.ok(existsSync(join(d,name)));
});
test('prunes expired backups only, protects newest three and partial directories',t=>{
  const d=temp(t);for(const name of recent)backupDir(d,name,30);
  backupDir(d,'20250101-023000.partial',30);
  const r=shell('source deploy/linux/lib/backup.sh; '+logs+'; BACKUP_KEEP_DAYS=14; prune_backups',{BACKUP_DIR:d});
  assert.equal(r.status,0,r.stderr);assert.equal(existsSync(join(d,recent[0])),false);
  for(const name of recent.slice(1))assert.ok(existsSync(join(d,name)));
  assert.ok(existsSync(join(d,'20250101-023000.partial')));
});
test('retention listing failure cannot be mistaken for an empty backup directory',t=>{
  const d=temp(t);
  const r=shell('source deploy/linux/lib/backup.sh; '+logs+'; BACKUP_KEEP_DAYS=14; find(){ return 7; }; prune_backups; echo should-not-reach',{BACKUP_DIR:d});
  assert.notEqual(r.status,0);assert.match(r.stdout,/Could not list backups/);assert.doesNotMatch(r.stdout,/should-not-reach/);
});
test('genuine retention deletion failure remains fatal',t=>{
  const d=temp(t);for(const name of recent)backupDir(d,name,30);
  const r=shell('source deploy/linux/lib/backup.sh; '+logs+'; BACKUP_KEEP_DAYS=14; rm(){ return 7; }; prune_backups; echo should-not-reach',{BACKUP_DIR:d});
  assert.notEqual(r.status,0);assert.match(r.stdout,/Could not prune expired backup/);
  assert.doesNotMatch(r.stdout,/should-not-reach/);
});

function fullBackup(t, mode='success') {
  const d=temp(t),data=join(d,'data'),backups=join(d,'backups'),config=join(d,'install.conf');
  mkdirSync(data);mkdirSync(backups);writeFileSync(join(data,'document.txt'),'test');writeFileSync(config,'# non-secret config');
  for(const name of recent)backupDir(backups,name);
  const marker=join(backups,'last-success');writeFileSync(marker,'old');
  const old=new Date(Date.now()-70*3600000);utimesSync(marker,old,old);
  const setup=`
    source deploy/linux/lib/backup.sh
    ${logs}
    run(){ "$@"; }
    have(){ command -v "$1" >/dev/null; }
    localdb_enabled(){ return 0; }
    localdb_dump(){ head -c 16000 /dev/urandom | base64; printf '\\n-- PostgreSQL database dump complete\\n'; }
    copy_offsite(){ if [[ "$FAIL_MODE" == offsite ]]; then die "Off-site copy failed"; fi; }
    if [[ "$FAIL_MODE" == archive ]]; then tar(){ return 2; }; fi
    if [[ "$FAIL_MODE" == gpg ]]; then gpg(){ return 1; }; fi
    if [[ "$FAIL_MODE" == checksum ]]; then
      sha256sum(){ if [[ "$1" == -c ]]; then return 1; else command sha256sum "$@"; fi; }
    fi
    backup_all
  `;
  const r=shell(setup,{DATA_DIR:data,BACKUP_DIR:backups,CONFIG_FILE:config,SRS_LINUX_DIR:join(d,'linux'),
    DRY_RUN:'0',DB_MODE:'local',BACKUP_GPG_RECIPIENT:mode==='gpg'?'fake-test-key':'',BACKUP_REMOTE:'',BACKUP_KEEP_DAYS:'14',FAIL_MODE:mode,ENV_FILE:config,MIGRATE_ENV_FILE:config,DB_ENV_FILE:config});
  return {r,marker,backups};
}
test('completed local backup with retained recent directories refreshes last-success',t=>{
  const {r,marker}=fullBackup(t);
  assert.equal(r.status,0,r.stdout+'\n'+r.stderr);assert.match(r.stdout,/backup complete/);
  assert.notEqual(readFileSync(marker,'utf8'),'old');
});
for(const mode of ['archive','checksum','offsite','gpg'])test('real '+mode+' failure never refreshes last-success',t=>{
  const {r,marker}=fullBackup(t,mode);
  assert.notEqual(r.status,0,r.stdout+'\n'+r.stderr);
  assert.equal(readFileSync(marker,'utf8'),'old');assert.doesNotMatch(r.stdout,/backup complete/);
});

function health(t, age, apiCode='200'){
  const d=temp(t);if(age!==null){const p=join(d,'last-success');writeFileSync(p,'backup');const when=new Date(Date.now()-age*3600000);utimesSync(p,when,when);}
  return shell(`
    source deploy/linux/lib/health.sh
    ${logs}
    have(){ return 0; }
    docker(){ echo running/healthy; }
    curl(){ if [[ "$*" == *http://127.0.0.1* ]]; then echo "$API_CODE"; else echo 200; fi; }
    nginx(){ return 0; }
    host_resources(){ DISK_FREE_MB=26819; }
    awk(){ echo 3146; }
    if health_report; then rc=0; else rc=1; fi
    echo "result=$rc total=$HEALTH_FAILS backups=$HEALTH_BACKUP_FAILS"
  `,{BACKUP_DIR:d,DATA_DIR:d,DB_MODE:'local',APP_PORT:'4000',DOMAIN:'emarket.example.test',API_CODE:apiCode});
}
test('70-hour backup failure is distinct from all passing application checks',t=>{
  const r=health(t,70);assert.equal(r.status,0,r.stderr);
  assert.match(r.stdout,/last successful backup: 70 h ago -- older than 36 hours/);
  assert.match(r.stdout,/result=1 total=1 backups=1/);
});
test('fresh backup passes; runtime failures still count alongside a stale backup',t=>{
  assert.match(health(t,1).stdout,/result=0 total=0 backups=0/);
  assert.match(health(t,70,'503').stdout,/result=1 total=2 backups=1/);
  assert.match(health(t,null).stdout,/no backup has completed yet/);
});
function deploy(t,onlyBackup){
  const d=temp(t);
  return shell(`
    source deploy/linux/lib/deployment.sh
    ${logs}
    for f in detect_os explain_support detect_arch preflight docker_ok validate_env require_root verify_native_deps db_connectivity_check start_stack publish_storefront install_nginx_conf sleep; do eval "$f(){ :; }"; done
    image_exists(){ return 0; }
    localdb_enabled(){ return 1; }
    health_report(){ HEALTH_BACKUP_FAILS=1; HEALTH_FAILS="$TOTAL"; return 1; }
    EXTRA_ARGS=(--no-build)
    deploy_flow
  `,{APP_IMAGE:'srs-emarket',MIGRATE_ENV_FILE:join(d,'missing'),CHECK_ONLY:'0',DRY_RUN:'0',
    SRS_LINUX_DIR:join(root,'deploy/linux'),CONFIG_FILE:join(d,'config'),TOTAL:onlyBackup?'1':'2'});
}
test('deploy preserves nonzero health result but advises backup repair instead of rollback',t=>{
  const r=deploy(t,true);assert.equal(r.status,1,r.stderr);assert.match(r.stdout,/Application checks passed/);
  assert.match(r.stdout,/backup.sh --config/);assert.doesNotMatch(r.stdout,/Roll back with:/);
});
test('actual application failure still offers the existing rollback path',t=>{
  const r=deploy(t,false);assert.equal(r.status,1,r.stderr);assert.match(r.stdout,/Roll back with:/);
});
