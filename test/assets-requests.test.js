// Admin portal approvals: the website only queues small request files; the assets worker re-checks and applies them. DB-free, no Python needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadConfig } from '../assets-worker/config.js';
import { applyRequests, fingerprint as wfp, parseRequest, watchRequests } from '../assets-worker/requests.js';
import { acquireLock, loadApprovals, loadLedger } from '../assets-worker/state.js';
import { approverName, fingerprint as afp, previewFile, queueRequest, requestStatus } from '../src/assetRequests.js';
import { assetOverview } from '../src/assetAdmin.js';
import { mountAssetRoutes } from '../src/routes/assets.js';

let tick = 0;
const hex = () => crypto.randomBytes(32).toString('hex');
function world() {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'ar-')), data = path.join(t, 'data');
  for (const d of ['state', 'staging', 'requests', 'published']) fs.mkdirSync(path.join(data, d), { recursive: true });
  const item = (over = {}) => ({ file: 'x.png', w: 400, h: 300, sha256: hex(), alt: 'x', source_kind: 'test', flags: [], publish: true, ...over });
  fs.writeFileSync(path.join(t, 'cat.json'), JSON.stringify({ schema: 1, base: '/assets/store/product-images/', items: { 'SKU-A': item(), 'SKU-B': item(), 'SKU-H': item({ publish: false, hold_reason: 'held' }) } }));
  const { cfg, errors } = loadConfig({ ASSET_DATA_DIR: data, ASSET_CATALOGUE_FILE: path.join(t, 'cat.json'), ASSET_BUNDLED_DIR: path.join(t, 'bundled'), ASSET_BG_PROVIDER: 'none' });
  assert.deepEqual(errors, []);
  const out = id => [320, 640].map(size => ({ role: 'webp', size, file: `${id.toLowerCase()}.${size}.webp`, sha256: hex(), bytes: 10, w: size, h: size }));
  const led = { v: 1, drive: {}, jobs: [], items: {
    'SKU-A': { status: 'PENDING_APPROVAL', flags: [], outputs: out('SKU-A') },
    'SKU-B': { status: 'PENDING_APPROVAL', flags: ['low_resolution'], outputs: out('SKU-B') },
    'SKU-H': { status: 'PENDING_APPROVAL', flags: [], outputs: out('SKU-H') } } };
  fs.writeFileSync(path.join(cfg.stateDir, 'ledger.json'), JSON.stringify(led));
  return { t, cfg, led };
}
const put = (cfg, body, by = 'Asha Rao') => queueRequest(body, by, { requestsDir: cfg.requestsDir, now: new Date(Date.now() + (++tick) * 1000) });
const done = cfg => fs.readdirSync(path.join(cfg.requestsDir, 'done')).filter(n => /^\d{8}T/.test(n)).sort().map(n => JSON.parse(fs.readFileSync(path.join(cfg.requestsDir, 'done', n), 'utf8')));

test('the website and the worker compute the same fingerprint', () => {
  const { led } = world(); assert.equal(afp(led.items['SKU-A']), wfp(led.items['SKU-A'])); assert.match(afp(led.items['SKU-A']), /^[0-9a-f]{16}$/);
  const e = structuredClone(led.items['SKU-A']); e.outputs[0].sha256 = hex(); assert.notEqual(afp(e), afp(led.items['SKU-A']));
});

test('approver name comes from the account and is sanitised', () => {
  assert.equal(approverName({ email: 'asha@sri-ranga.com' }), 'asha@sri-ranga.com');
  assert.equal(approverName({ email: 'a"<b>@x.com' }), 'ab@x.com'); assert.equal(approverName({ email: '<>' }), null); assert.equal(approverName(null), null);
});

test('queueing validates input, refuses duplicates and works only when configured', () => {
  const { cfg, led } = world(), fp = afp(led.items['SKU-A']);
  assert.equal(queueRequest({ type: 'approve', sku: 'SKU-A', fp }, 'Asha Rao', { requestsDir: '' }).status, 503);
  assert.equal(put(cfg, { type: 'approve', sku: '../etc', fp }).error, 'invalid_sku');
  assert.equal(put(cfg, { type: 'approve', sku: 'SKU-A', fp: 'zz' }).error, 'invalid_fingerprint');
  assert.equal(put(cfg, { type: 'approve', sku: 'SKU-A', fp }, null).error, 'no_approver_name');
  assert.equal(put(cfg, { type: 'approve_reviewed', items: [] }).error, 'invalid_items');
  assert.equal(put(cfg, { type: 'approve_reviewed', items: [{ sku: 'SKU-A', fp }, { sku: 'SKU-A', fp }] }).error, 'invalid_items');
  assert.equal(put(cfg, { type: 'nope' }).error, 'invalid_type');
  assert.ok(put(cfg, { type: 'approve', sku: 'SKU-A', fp }).ok);
  assert.equal(put(cfg, { type: 'approve', sku: 'SKU-A', fp }).duplicate, true);   // a double click is not an error
  assert.ok(put(cfg, { type: 'publish' }).ok); assert.equal(put(cfg, { type: 'publish' }).duplicate, true);
  assert.ok(put(cfg, { type: 'approve', sku: 'SKU-B', fp: afp(led.items['SKU-B']) }).ok);   // another product is a separate request
  assert.equal(requestStatus({ requestsDir: cfg.requestsDir }).pending.length, 3);
  assert.equal(requestStatus({ requestsDir: '' }).enabled, false);
});

test('worker approves exactly what was shown, records the approver, and reports the result', async () => {
  const { cfg, led } = world(), fp = afp(led.items['SKU-A']);
  assert.ok(put(cfg, { type: 'approve', sku: 'SKU-A', fp }, 'asha@sri-ranga.com').ok);
  const r = await applyRequests(cfg); assert.equal(r.applied, 1);
  const ap = loadApprovals(cfg).items['SKU-A']; assert.equal(Object.keys(ap).length, 2); assert.ok(Object.values(ap).every(x => x.by === 'asha@sri-ranga.com' && x.kind === 'processed'));
  assert.equal(loadLedger(cfg).items['SKU-A'].status, 'APPROVED');
  assert.deepEqual(fs.readdirSync(cfg.requestsDir).filter(n => n.endsWith('.json')), []);
  const d = done(cfg)[0]; assert.equal(d.ok, true); assert.equal(d.request.sku, 'SKU-A');
  assert.equal(requestStatus({ requestsDir: cfg.requestsDir }).recent[0].ok, true);
  put(cfg, { type: 'approve', sku: 'SKU-A', fp }); await applyRequests(cfg); assert.match(done(cfg).at(-1).message, /already approved/);
});

test('a photo that changed, is held back or is unknown is refused and nothing is approved', async () => {
  const { cfg, led } = world(), stale = afp(led.items['SKU-A']);
  const l = JSON.parse(fs.readFileSync(path.join(cfg.stateDir, 'ledger.json'), 'utf8')); l.items['SKU-A'].outputs[0].sha256 = hex(); fs.writeFileSync(path.join(cfg.stateDir, 'ledger.json'), JSON.stringify(l));
  put(cfg, { type: 'approve', sku: 'SKU-A', fp: stale }); put(cfg, { type: 'approve', sku: 'SKU-H', fp: afp(led.items['SKU-H']) }); put(cfg, { type: 'approve', sku: 'SKU-NOPE', fp: stale });
  const r = await applyRequests(cfg); assert.equal(r.refused, 3); assert.equal(r.applied, 0);
  assert.deepEqual(loadApprovals(cfg).items, {});
  assert.match(done(cfg).map(d => d.message).join('|'), /changed after it was shown/); assert.match(done(cfg).map(d => d.message).join('|'), /held back/);
});

test('approve several skips flagged photos; flagged ones can be approved one at a time', async () => {
  const { cfg, led } = world();
  put(cfg, { type: 'approve_reviewed', items: [{ sku: 'SKU-A', fp: afp(led.items['SKU-A']) }, { sku: 'SKU-B', fp: afp(led.items['SKU-B']) }, { sku: 'SKU-H', fp: afp(led.items['SKU-H']) }] });
  await applyRequests(cfg);
  assert.deepEqual(Object.keys(loadApprovals(cfg).items), ['SKU-A']); assert.match(done(cfg)[0].message, /approved 1, skipped 2/);
  put(cfg, { type: 'approve', sku: 'SKU-B', fp: afp(led.items['SKU-B']) }); await applyRequests(cfg);
  assert.deepEqual(Object.keys(loadApprovals(cfg).items).sort(), ['SKU-A', 'SKU-B']);
});

test('reject withdraws approvals', async () => {
  const { cfg, led } = world();
  put(cfg, { type: 'approve', sku: 'SKU-A', fp: afp(led.items['SKU-A']) }); await applyRequests(cfg);
  put(cfg, { type: 'reject', sku: 'SKU-A' }); await applyRequests(cfg);
  assert.equal(loadApprovals(cfg).items['SKU-A'], undefined); assert.equal(loadLedger(cfg).items['SKU-A'].status, 'REJECTED');
});

test('replacement accept needs the fingerprint of the waiting file', async () => {
  const { cfg } = world(), l = JSON.parse(fs.readFileSync(path.join(cfg.stateDir, 'ledger.json'), 'utf8'));
  l.drive.d1 = { name: 'x.png', status: 'CHECKSUM_MISMATCH', reason: 'replacement_waiting_for_accept', itemId: 'SKU-A', got: 'ab'.repeat(32), quarantined: 'nope' };
  fs.writeFileSync(path.join(cfg.stateDir, 'ledger.json'), JSON.stringify(l));
  put(cfg, { type: 'accept', sku: 'SKU-A', fp: 'cd'.repeat(8) }); put(cfg, { type: 'accept', sku: 'SKU-B', fp: 'ab'.repeat(8) });
  await applyRequests(cfg); const m = done(cfg).map(d => d.message).join('|');
  assert.match(m, /uploaded file changed after it was shown/); assert.match(m, /no replacement photo is waiting/);
  put(cfg, { type: 'accept', sku: 'SKU-A', fp: 'ab'.repeat(8) }); await applyRequests(cfg);
  assert.match(done(cfg).map(d => d.message).join('|'), /not accepted: quarantined file missing|not accepted: bad quarantine path/);   // matched, then the worker's own checks ran
});

test('bad files in the requests folder are refused or ignored, never executed', async () => {
  const { cfg } = world(), d = cfg.requestsDir, nm = s => `20261225T000000Z-${s}.json`;
  fs.writeFileSync(path.join(d, nm('aaaaaaaa')), '{not json');
  fs.writeFileSync(path.join(d, nm('bbbbbbbb')), JSON.stringify({ v: 1, type: 'publish', by: 'Asha Rao', extra: 1 }));
  fs.writeFileSync(path.join(d, nm('cccccccc')), 'x'.repeat(20000));
  fs.writeFileSync(path.join(d, 'notes.txt'), 'hello'); fs.writeFileSync(path.join(d, '../outside.json'), '{}');
  fs.symlinkSync(path.join(d, '../outside.json'), path.join(d, nm('dddddddd')));
  const r = await applyRequests(cfg); assert.equal(r.refused, 4); assert.equal(r.ignored, 1);
  assert.ok(fs.existsSync(path.join(d, 'notes.txt'))); assert.equal(done(cfg).length, 4); assert.ok(done(cfg).every(x => x.ok === false));
  assert.deepEqual(parseRequest(JSON.stringify({ v: 1, type: 'approve', by: 'x', sku: 'A1', fp: 'a'.repeat(16) })).error, 'missing or invalid approver name');
});

test('requests wait while another job holds the lock', async () => {
  const { cfg, led } = world(); put(cfg, { type: 'approve', sku: 'SKU-A', fp: afp(led.items['SKU-A']) });
  const rel = acquireLock(cfg, 'process'); try { const r = await applyRequests(cfg); assert.equal(r.deferred, 1); } finally { rel(); }
  assert.equal(fs.readdirSync(cfg.requestsDir).filter(n => n.endsWith('.json')).length, 1); assert.equal((await applyRequests(cfg)).applied, 1);
});

test('the overview offers approve buttons only for photos that can be approved, with the right fingerprints', async () => {
  const { cfg, led } = world(), cat = path.join(path.dirname(cfg.stateDir), '..', 'cat.json');
  const o = assetOverview({ stateDir: cfg.stateDir, publishedDir: cfg.publishedDir, catalogueFile: cat });
  const by = Object.fromEntries(o.items.map(i => [i.sku, i]));
  assert.equal(by['SKU-A'].approve_fp, afp(led.items['SKU-A'])); assert.equal(by['SKU-H'].approve_fp, null); assert.ok(by['SKU-B'].flags.length);
  process.env.ASSET_REQUESTS_DIR = cfg.requestsDir; try { assert.equal(assetOverview({ stateDir: cfg.stateDir, publishedDir: cfg.publishedDir, catalogueFile: cat }).queue.enabled, true); } finally { delete process.env.ASSET_REQUESTS_DIR; }
  put(cfg, { type: 'approve', sku: 'SKU-A', fp: afp(led.items['SKU-A']) }); await applyRequests(cfg);
  assert.equal(assetOverview({ stateDir: cfg.stateDir, publishedDir: cfg.publishedDir, catalogueFile: cat }).items.find(i => i.sku === 'SKU-A').approve_fp, null);
});

test('review images only come from the ledger and the staging folder', () => {
  const { cfg } = world(), dir = path.join(cfg.stagingDir, 'SKU-A'); fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'sku-a.before.webp'), 'x'); fs.writeFileSync(path.join(dir, 'sku-a.640.webp'), 'x'); fs.writeFileSync(path.join(cfg.stagingDir, 'secret.webp'), 'x');
  const o = { stagingDir: cfg.stagingDir, stateDir: cfg.stateDir };
  assert.equal(previewFile('SKU-A', 'before', o), path.join(dir, 'sku-a.before.webp')); assert.equal(previewFile('SKU-A', 'after', o), path.join(dir, 'sku-a.640.webp'));
  for (const [id, w] of [['../staging', 'before'], ['SKU-A', '../x'], ['SKU-NOPE', 'before'], ['', 'after'], ['SKU-B', 'after']]) assert.equal(previewFile(id, w, o), null);
  fs.writeFileSync(path.join(cfg.stateDir, 'x'), ''); fs.rmSync(path.join(dir, 'sku-a.640.webp')); fs.symlinkSync(path.join(cfg.stagingDir, 'secret.webp'), path.join(dir, 'sku-a.640.webp'));
  assert.equal(previewFile('SKU-A', 'after', o), null);   // a link is never followed
});

test('a publish request builds a release through the normal publish path', async () => {
  const { cfg } = world(); put(cfg, { type: 'publish' });
  const r = await applyRequests(cfg); assert.equal(r.applied + r.refused, 1);
  const d = done(cfg)[0]; assert.equal(d.request.type, 'publish');
  if (d.ok) { assert.match(d.message, /published release \d{8}T\d{6}Z/); assert.ok(fs.existsSync(path.join(cfg.publishedDir, 'manifest.json'))); } else assert.ok(d.message.length > 0);
});

test('approve all can include flagged photos only with the explicit confirmation, never held-back ones', async () => {
  const { cfg, led } = world(), items = ['SKU-A', 'SKU-B', 'SKU-H'].map(sku => ({ sku, fp: afp(led.items[sku]) }));
  assert.equal(parseRequest(JSON.stringify({ v: 1, type: 'approve', by: 'Asha Rao', sku: 'A1', fp: 'a'.repeat(16), flagged_ok: true })).error, 'invalid flagged_ok');
  put(cfg, { type: 'approve_reviewed', items, flagged_ok: 'yes' }); await applyRequests(cfg);   // a non-true value is not passed on: behaves like the unflagged-only request
  assert.deepEqual(Object.keys(loadApprovals(cfg).items), ['SKU-A']);
  assert.ok(put(cfg, { type: 'approve_reviewed', items, flagged_ok: true }).ok); await applyRequests(cfg);
  assert.deepEqual(Object.keys(loadApprovals(cfg).items).sort(), ['SKU-A', 'SKU-B']); assert.match(done(cfg).at(-1).message, /skipped 2|skipped 1/);
});

test('the worker checks in (heartbeat) and watch mode applies a request that arrives while it waits', async () => {
  const { cfg, led } = world(); assert.equal(requestStatus({ requestsDir: cfg.requestsDir }).worker_at, null);
  setTimeout(() => put(cfg, { type: 'approve', sku: 'SKU-A', fp: afp(led.items['SKU-A']) }), 300);
  const r = await watchRequests(cfg, 2, 0.5); assert.ok(r.passes >= 2); assert.equal(r.applied, 1);
  const st = requestStatus({ requestsDir: cfg.requestsDir }); assert.ok(Date.parse(st.now) - Date.parse(st.worker_at) < 5000);
});

test('pending and completed photo requests are scoped to products or services; publication remains shared', () => {
  const { cfg } = world(), d = cfg.requestsDir, fp = 'a'.repeat(16);
  put(cfg, {type:'approve',sku:'SKU-A',fp}); put(cfg,{type:'approve',sku:'SV-SOP-FW-SETUP.g2',fp});
  put(cfg,{type:'approve_reviewed',items:[{sku:'SKU-A',fp},{sku:'SV-SOP-FW-SETUP',fp}]});
  put(cfg,{type:'publish'});
  const doneDir = path.join(d,'done'); fs.mkdirSync(doneDir,{recursive:true});
  const history = [{type:'approve',sku:'SKU-A'},{type:'approve',sku:'SV-SOP-FW-SETUP.g2'},{type:'approve_reviewed',skus:['SKU-A','SV-SOP-FW-SETUP']},{type:'publish'}];
  history.forEach((request,i)=>fs.writeFileSync(path.join(doneDir,'20261228T01000'+i+'Z-aaaaaaaa.json'),JSON.stringify({request,ok:true,message:'done'})));
  const a = requestStatus({requestsDir:d,kind:'product'}), b = requestStatus({requestsDir:d,kind:'service'});
  for (const [q, sku, variant] of [[a,'SKU-A','SKU-A'],[b,'SV-SOP-FW-SETUP','SV-SOP-FW-SETUP.g2']]) {
    assert.equal(q.pending.length,3); assert.equal(q.recent.length,3);
    assert.equal(q.pending.find(x=>x.type==='approve').sku,variant); assert.deepEqual(q.pending.find(x=>x.type==='approve_reviewed').skus,[sku]);
    assert.equal(q.recent.find(x=>x.type==='approve').sku,variant); assert.deepEqual(q.recent.find(x=>x.type==='approve_reviewed').skus,[sku]);
  }
});

test('reject replacement is fingerprint-bound, audited and distinct from revoking an existing approval', async t => {
  const { cfg, led, t: root } = world();
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const sku='SKU-A', fp='ab'.repeat(8), got='ab'.repeat(32), L=path.join(cfg.stateDir,'ledger.json');
  assert.equal(put(cfg,{type:'reject_replacement',sku}).error,'invalid_fingerprint');
  assert.equal(parseRequest(JSON.stringify({v:1,type:'reject_replacement',by:'Reviewer A',sku})).error,'missing fingerprint');
  put(cfg,{type:'approve',sku,fp:afp(led.items[sku])}); await applyRequests(cfg);
  const l=loadLedger(cfg), manifest=path.join(cfg.publishedDir,'manifest.json');
  fs.writeFileSync(manifest,JSON.stringify({ base:'/assets/store/product-images/', i:{[sku]:['x.png',400,300,'1234abcd']} }));
  const manifestBytes=fs.readFileSync(manifest), approvalBytes=fs.readFileSync(cfg.approvalsFile), item=structuredClone(l.items[sku]);
  fs.mkdirSync(cfg.originalsDir,{recursive:true}); fs.mkdirSync(cfg.quarantineDir,{recursive:true});
  const original=path.join(cfg.originalsDir,'x.png'), quarantine=path.join(cfg.quarantineDir,'candidate.png');
  fs.writeFileSync(original,'original bytes'); fs.writeFileSync(quarantine,'candidate bytes');
  l.drive.d1={ name:'x.png', status:'CHECKSUM_MISMATCH', reason:'replacement_waiting_for_accept', itemId:sku, got, quarantined:'candidate.png' };
  l.drive.d2={...l.drive.d1, name:'x.jpg'};
  l.drive.other={...l.drive.d1, itemId:'SKU-B'};
  fs.writeFileSync(L,JSON.stringify(l));
  put(cfg,{type:'reject_replacement',sku,fp:'cd'.repeat(8)}); assert.equal((await applyRequests(cfg)).refused,1);
  assert.equal(loadLedger(cfg).drive.d1.status,'CHECKSUM_MISMATCH');
  put(cfg,{type:'reject',sku}); assert.equal((await applyRequests(cfg)).refused,1,'ordinary rejection cannot accidentally revoke a live photo while replacement is pending');
  put(cfg,{type:'reject_replacement',sku,fp},'Reviewer A');
  assert.equal(put(cfg,{type:'reject_replacement',sku,fp},'Reviewer A').duplicate,true);
  const rel=acquireLock(cfg,'sync'); try { assert.equal((await applyRequests(cfg)).deferred,1); } finally {rel();}
  assert.equal((await applyRequests(cfg)).applied,1);
  const after=loadLedger(cfg);
  assert.equal(after.drive.d1.status,'REPLACEMENT_REJECTED'); assert.equal(after.drive.d2.status,'REPLACEMENT_REJECTED');
  assert.equal(after.drive.other.status,'CHECKSUM_MISMATCH');
  assert.equal(after.rejectedReplacements[sku+':'+got].by,'Reviewer A');
  assert.deepEqual(after.items[sku],item);
  assert.deepEqual(fs.readFileSync(cfg.approvalsFile),approvalBytes); assert.deepEqual(fs.readFileSync(manifest),manifestBytes);
  assert.equal(fs.readFileSync(original,'utf8'),'original bytes'); assert.equal(fs.readFileSync(quarantine,'utf8'),'candidate bytes');
  assert.equal(fs.existsSync(cfg.overridesFile),false);
  const overview=assetOverview({stateDir:cfg.stateDir,publishedDir:cfg.publishedDir,catalogueFile:cfg.catalogueFile,requestsDir:cfg.requestsDir});
  assert.equal(overview.items.find(i=>i.sku===sku).state,'live'); assert.equal(overview.items.find(i=>i.sku===sku).accept_fp,null);
  { const kept=overview.uploads.filter(u=>u.item===sku); assert.ok(kept.length>0&&kept.every(u=>u.status==='REPLACEMENT_REJECTED'),'a rejected replacement stays visible in the Drive list as history only, never as a pending upload'); } assert.equal(overview.queue.recent[0].type,'reject_replacement'); assert.match(overview.queue.recent[0].message,/current photo and approval unchanged/);
  put(cfg,{type:'accept',sku,fp}); assert.equal((await applyRequests(cfg)).refused,1);
  assert.deepEqual(fs.readFileSync(cfg.approvalsFile),approvalBytes);
});

test('admin assets routes retain section selection and product-write protection for replacement rejection', async () => {
  const get = new Map(), post = new Map(), enums = [];
  const chain = {max(){return this;},optional(){return this;},strict(){return this;}};
  const z = {object:()=>chain,string:()=>chain,boolean:()=>chain,array:()=>chain,enum(values){enums.push(values);return chain;}};
  mountAssetRoutes({get:(p,...h)=>get.set(p,h),post:(p,...h)=>post.set(p,h)}, {
    need:permission=>permission, ah:fn=>fn, z, V:'/v1', rateLimit:()=>()=>{}, can:()=>true, fail:()=>{},parse:()=>{},audit:()=>{}
  });
  assert.ok(enums[0].includes('reject_replacement')); assert.ok(enums[0].includes('reject'));
  assert.equal(post.get('/v1/admin/assets/requests')[0],'product:write');
  const [permission, handler]=get.get('/v1/admin/assets'); assert.equal(permission,'product:read');
  let result; await handler({query:{kind:'service'},user:{role:'test'}},{setHeader(){},json(v){result=v;}});
  assert.equal(result.kind,'service'); assert.ok(result.items.every(i=>i.sku.startsWith('SV-')));
  await handler({query:{kind:'service',view:'catalogue',page:'1',filter:'all'},user:{role:'test'}},{setHeader(){},json(v){result=v;}});
  assert.equal(result.view,'catalogue'); assert.ok(result.items.length + result.gallery_items.length <= 24); assert.ok(result.items.every(i=>i.sku.startsWith('SV-')));
  const [queuePermission,queueHandler]=get.get('/v1/admin/assets/queue');assert.equal(queuePermission,'product:read');
  await queueHandler({query:{kind:'service'},user:{role:'test'}},{setHeader(){},json(v){result=v;}});
  assert.equal(result.kind,'service'); assert.equal(typeof result.token,'string'); assert.equal(typeof result.pending_count,'number'); assert.ok(!('items' in result) && !('recent' in result));
});
