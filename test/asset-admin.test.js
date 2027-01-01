// Admin "Photos" overview: read-only, derives a state per SKU from the worker's ledger/approvals and the active manifest; degrades when nothing is mounted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assetOverview } from '../src/assetAdmin.js';

const w = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o)); };
function world() {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'aa-')), st = path.join(t, 'state'), pub = path.join(t, 'pub');
  const cat = { items: { A: { alt: 'Alpha' }, B: { alt: 'Beta' }, C: { alt: 'Gamma' }, D: { alt: 'Delta', publish: false, hold_reason: 'duplicate_bytes' }, E: { alt: 'Eps' }, F: { alt: 'Phi' }, G: { alt: 'Gee' } } };
  w(path.join(t, 'cat.json'), cat); w(path.join(t, 'bundled.json'), { base: '/assets/store/product-images/', i: {} });
  w(path.join(pub, 'manifest.json'), { v: 2, base: '/assets/store/product-images/', release: 'r1', i: { A: ['alpha.320.abcd1234.webp', 320, 320, 'abcd1234'] } });
  w(path.join(st, 'ledger.json'), { items: { A: { status: 'APPROVED' }, B: { status: 'PENDING_APPROVAL', flags: ['large_part_removed_review'] }, C: { status: 'CHECKSUM_MISMATCH' }, E: { status: 'REJECTED' }, F: { status: 'PENDING_APPROVAL' } }, jobs: [{ type: 'sync', mode: 'full', finished: 'x', failed: 0 }] });
  w(path.join(st, 'approvals.json'), { items: { A: { 'alpha.320.abcd1234.webp': { sha256: 'x', kind: 'processed', by: 'Nithin', at: '2026-12-23' } }, F: { 'f.webp': { sha256: 'y', kind: 'processed', by: 'Nithin', at: '2026-12-23' } } } });
  return { t, opts: { stateDir: st, publishedDir: pub, catalogueFile: path.join(t, 'cat.json'), bundledManifest: path.join(t, 'bundled.json') } };
}

test('every SKU gets one state; problems and pending sort first; flags and approver are shown', () => {
  const { opts } = world(), r = assetOverview(opts), by = Object.fromEntries(r.items.map(i => [i.sku, i]));
  assert.equal(by.A.state, 'live'); assert.match(by.A.thumb, /alpha\.320\.abcd1234\.webp\?v=abcd1234$/); assert.equal(by.A.approved_by, 'Nithin');
  assert.equal(by.B.state, 'pending'); assert.deepEqual(by.B.flags, ['large_part_removed_review']);
  assert.equal(by.C.state, 'problem'); assert.equal(by.D.state, 'held'); assert.equal(by.D.reason, 'duplicate_bytes'); assert.equal(by.E.state, 'rejected');
  assert.equal(by.F.state, 'approved_not_live'); assert.equal(by.G.state, 'no_photo'); assert.equal(by.G.thumb, null);
  assert.equal(r.counts.catalogue, 7); assert.equal(r.counts.live, 1); assert.equal(r.counts.flagged, 1); assert.equal(r.release, 'r1'); assert.equal(r.items[0].state, 'problem'); assert.equal(r.items.at(-1).state, 'live');
  assert.equal(r.jobs[0].type, 'sync'); assert.equal(r.hint, null);
});
test('nothing mounted or never run: no crash, a hint, and no photo is invented', () => {
  const { opts } = world(); const none = assetOverview({ ...opts, stateDir: undefined, publishedDir: undefined });
  assert.equal(none.worker_state, false); assert.match(none.hint, /not mounted/); assert.equal(none.counts.live, 0); assert.ok(none.items.every(i => i.thumb === null));
  const empty = assetOverview({ ...opts, stateDir: path.join(opts.stateDir, 'missing') }); assert.match(empty.hint, /not run yet/);
  fs.writeFileSync(path.join(opts.stateDir, 'ledger.json'), '{broken'); assert.equal(assetOverview(opts).worker_state, false, 'a corrupt ledger is treated as absent, not as an error');
});
test('the overview never writes into the worker folders', () => {
  const { opts } = world(), snap = d => fs.readdirSync(d, { recursive: true }).sort().join('|'), a = snap(path.dirname(opts.stateDir));
  assetOverview(opts); assert.equal(snap(path.dirname(opts.stateDir)), a);
});
test('extra (gallery) photos are not product rows; they are counted per product and overall', () => {
  const { opts } = world();
  w(path.join(opts.publishedDir, 'manifest.json'), { v: 2, base: '/assets/store/product-images/', release: 'r2', i: { A: ['a.webp', 1, 1, 'aaaaaaaa'], 'A.g2': ['a2.webp', 1, 1, 'bbbbbbbb'], 'A.g3': ['a3.webp', 1, 1, 'cccccccc'] } });
  w(path.join(opts.stateDir, 'extras.json'), { v: 1, items: { 'A.g2': {}, 'A.g3': {}, 'A.g4': {} } });
  const r = assetOverview(opts), a = r.items.find(i => i.sku === 'A');
  assert.equal(r.counts.catalogue, 7); assert.ok(!r.items.some(i => /\.g\d$/.test(i.sku))); assert.equal(r.extra_photos_live, 2); assert.equal(a.extra_live, 2); assert.equal(a.extra_candidates, 3);
});
test('Drive uploads: new products from Drive appear as waiting, replacements show why, and unmatched uploads are listed with the reason', () => {
  const { opts } = world(), L = path.join(opts.stateDir, 'ledger.json'), led = JSON.parse(fs.readFileSync(L, 'utf8'));
  led.drive = { d1: { name: 'random.png', status: 'UNMAPPED', reason: 'name_is_not_a_product_id', by: 'a@x.test', modified: '2026-12-24T10:00:00Z' }, d2: { name: 'b.png', status: 'CHECKSUM_MISMATCH', reason: 'replacement_waiting_for_accept', itemId: 'B', by: 'c@x.test', modified: '2026-12-24T11:00:00Z' }, d3: { name: 'ok.png', status: 'SYNCED' } };
  fs.writeFileSync(L, JSON.stringify(led)); w(path.join(opts.stateDir, 'drive-items.json'), { v: 1, items: { NEW1: { alt: 'Brand new' }, 'A.g2': { alt: 'x' } } });
  const r = assetOverview(opts), by = Object.fromEntries(r.items.map(i => [i.sku, i]));
  assert.equal(by.NEW1.state, 'pending'); assert.match(by.NEW1.reason, /waiting for processing/); assert.equal(by.NEW1.name, 'Brand new'); assert.ok(!by['A.g2']);
  assert.match(by.B.reason, /waiting for accept/); assert.equal(r.counts.catalogue, 8);
  assert.deepEqual(r.uploads.map(u => u.name), ['b.png', 'random.png'], 'newest first; synced files are not listed'); assert.equal(r.uploads[1].reason, 'name_is_not_a_product_id');
});

test('live replacements and independently reviewable gallery slots are exposed without changing product counts', () => {
  const { opts } = world(), L = path.join(opts.stateDir, 'ledger.json'), led = JSON.parse(fs.readFileSync(L, 'utf8'));
  const out = id => [{ role: 'webp', size: 640, file: `${id.toLowerCase()}.640.webp`, sha256: 'a1'.repeat(32) }];
  led.drive = { dr1: { name: 'a.jpg', status: 'CHECKSUM_MISMATCH', reason: 'replacement_waiting_for_accept', itemId: 'A', got: 'ab'.repeat(32) },
    dr2: { name: 'a__3.jpg', status: 'CHECKSUM_MISMATCH', reason: 'replacement_waiting_for_accept', itemId: 'A.g3', got: 'bc'.repeat(32) },
    dr3: { name: 'd__2.jpg', status: 'CHECKSUM_MISMATCH', reason: 'replacement_waiting_for_accept', itemId: 'D.g2', got: 'cc'.repeat(32) } };
  led.items.A = { status: 'PENDING_APPROVAL', outputs: out('A') };
  led.items['A.g2'] = { status: 'PENDING_APPROVAL', outputs: out('A.g2'), flags: ['drive_upload_confirm_source_rights'] };
  led.items['A.g4'] = { status: 'PENDING_REPROCESS', outputs: out('A.g4') };
  led.items['D.g2'] = { status: 'PENDING_APPROVAL', outputs: out('D.g2') };
  w(L, led);
  w(path.join(opts.stateDir, 'drive-items.json'), { items: { 'A.g2': { alt: 'Alpha side', publish: true }, 'A.g3': { alt: 'Alpha rear', publish: true }, 'A.g4': { alt: 'Alpha detail', publish: true }, 'D.g2': { publish: true } } });
  w(path.join(opts.stateDir, 'extras.json'), { items: { 'A.g2': { publish: true } } });
  const r = assetOverview(opts), a = r.items.find(x => x.sku === 'A'), g = Object.fromEntries(r.gallery_items.map(x => [x.sku, x]));
  assert.equal(r.counts.catalogue, 7); assert.equal(r.counts.live, 1);
  assert.equal(a.state, 'live'); assert.equal(a.review_state, 'accept'); assert.equal(a.accept_fp, 'ab'.repeat(8)); assert.equal(a.approve_fp, null); assert.equal(a.replacement_id, 'dr1');
  assert.equal(g['A.g2'].review_state, 'approve'); assert.ok(g['A.g2'].approve_fp); assert.equal(g['A.g2'].gallery_slot, 2); assert.equal(g['A.g2'].parent_sku, 'A');
  assert.equal(g['A.g3'].accept_fp, 'bc'.repeat(8)); assert.equal(g['A.g4'].review_state, 'processing');
  assert.equal(g['D.g2'].approve_fp, null); assert.equal(g['D.g2'].accept_fp, null); assert.equal(g['D.g2'].state, 'held');
  assert.equal(a.extra_candidates, 3); assert.equal(r.review_counts.accept, 2); assert.equal(r.review_counts.approve, 1);
});
test('a processed replacement on a live product is shown for approval, then as approved awaiting publication', () => {
  const { opts } = world(), L = path.join(opts.stateDir, 'ledger.json'), led = JSON.parse(fs.readFileSync(L, 'utf8'));
  const sha256 = 'ef'.repeat(32); led.items.A = { status: 'PENDING_APPROVAL', outputs: [{ role: 'webp', size: 320, file: 'a.320.webp', sha256 }] }; w(L, led);
  const get = () => assetOverview(opts).items.find(x => x.sku === 'A');
  assert.equal(get().review_state, 'approve'); assert.ok(get().approve_fp);
  led.items.A.status = 'APPROVED'; w(L, led);
  w(path.join(opts.stateDir, 'approvals.json'), { items: { A: { 'a.320.efefefef.webp': { by: 'Nithin', sha256 } } } });
  assert.equal(get().review_state, 'approved_not_live'); assert.equal(get().state, 'live');
});

test('service approval list includes services with no uploads and excludes products and unrelated gallery entries', () => {
  const { opts } = world();
  const productsFile = path.join(path.dirname(opts.stateDir),'services.json');
  w(productsFile, { P: [{id:'A'}], S: [{id:'SV-NET-001',n:'Survey'}, {id:'SV-NET-002',n:'Design'}] });
  w(path.join(opts.stateDir,'drive-items.json'), { items: {'SV-NET-001':{alt:'Survey',publish:true},'SV-NET-001.g2':{alt:'Survey alternate',publish:true}} });
  const product = assetOverview({...opts,productsFile});
  const service = assetOverview({...opts,productsFile,kind:'service'});
  assert.ok(product.items.every(i=>!i.sku.startsWith('SV-')));
  assert.equal(service.counts.catalogue,2); assert.equal(service.items.find(i=>i.sku==='SV-NET-002').state,'no_photo');
  assert.equal(service.items.find(i=>i.sku==='SV-NET-001').review_state,'processing');
  assert.equal(service.gallery_items[0].sku,'SV-NET-001.g2');
});

test('legacy lowercase service uploads appear only in service diagnostics, valid old rejects request resync, orphan galleries stay hidden', () => {
  const { opts } = world(), productsFile = path.join(path.dirname(opts.stateDir), 'services.json');
  w(productsFile, { P: [{id:'A'}], S: [{id:'SV-SOP-FW-SETUP',n:'Firewall setup'},{id:'SV-NET-001',n:'Survey'}] });
  const L = path.join(opts.stateDir,'ledger.json'), led = JSON.parse(fs.readFileSync(L,'utf8'));
  led.drive = { a:{name:'sv-sop-fw-setup.png',status:'UNMAPPED',reason:'name_is_not_a_product_id'}, b:{name:'sv-sop-fw-setup__2.png',status:'UNMAPPED',reason:'name_is_not_a_product_id'}, c:{name:'SV-UNKNOWN.png',status:'UNMAPPED',reason:'name_is_not_a_service_id'}, d:{name:'random.png',status:'UNMAPPED',reason:'name_is_not_a_product_id'}, e:{name:'replacement.png',itemId:'SV-NET-001.g2',status:'FAILED'} };
  w(L, led); w(path.join(opts.stateDir,'drive-items.json'), { items: {'SV-NET-001.g2': {alt:'orphan',publish:true}} });
  const p = assetOverview({...opts,productsFile}), s = assetOverview({...opts,productsFile,kind:'service'});
  assert.deepEqual(p.uploads.map(u=>u.name),['random.png']); assert.equal(s.uploads.length,4); assert.equal(s.uploads.filter(u=>u.needs_resync).length,2);
  assert.equal(s.service_sync_current,false); assert.equal(s.expected_service_sync_schema,2); assert.equal(s.gallery_items.length,0);
});

test('paged workflows scale beyond the old 400-photo and 100-diagnostic limits while preserving sections', () => {
  const { t, opts } = world(), productsFile=path.join(t,'products.json'), requestsDir=path.join(t,'requests');
  const items={}, ledger={items:{},drive:{}}, extras={items:{}}, services=[];
  const out=[{role:'webp',size:320,file:'review.webp',sha256:'ab'.repeat(32)}];
  for(let n=0;n<601;n++){
    const id='SRTS-P-'+String(n).padStart(4,'0');items[id]={alt:'Product '+n};
    ledger.items[id]={status:'PENDING_APPROVAL',outputs:out};
    ledger.drive['d'+n]={name:id+'.jpg',status:'DUPLICATE_NAME',reason:'duplicate_name',itemId:id,modified:'2026-12-28T00:00:00Z'};
  }
  for(let n=0;n<31;n++){
    const id='SV-SERVICE-'+String(n).padStart(3,'0');services.push({id,n:'Service '+n});
    ledger.items[id]={status:'PENDING_APPROVAL',outputs:out};
    ledger.drive['s'+n]={name:id+'.jpg',status:'UNMAPPED',reason:'name_is_not_a_service_id',itemId:id};
  }
  extras.items['SRTS-P-0600.g2']={alt:'Rear view'};ledger.items['SRTS-P-0600.g2']={status:'FAILED',reason:'processor_crashed'};
  extras.items['SV-SERVICE-030.g2']={alt:'Service photo'};items['SV-SERVICE-030']={alt:'Service 30'};
  ledger.items['SV-SERVICE-030.g2']={status:'PENDING_APPROVAL',outputs:out};
  ledger.drive.rep={name:'SRTS-P-0001.jpg',status:'CHECKSUM_MISMATCH',reason:'replacement_waiting_for_accept',itemId:'SRTS-P-0001',got:'ff'.repeat(32)};
  w(opts.catalogueFile,{items});w(productsFile,{S:services});w(path.join(opts.stateDir,'ledger.json'),ledger);w(path.join(opts.stateDir,'extras.json'),extras);
  // 130 queued requests ensure queued SKU protection is not truncated at the old 100-entry limit.
  for(let n=0;n<130;n++)w(path.join(requestsDir,`20261228T000000Z-${n.toString(16).padStart(8,'0')}.json`),{type:'approve',sku:'SRTS-P-'+String(n).padStart(4,'0')});
  for(let n=0;n<35;n++)w(path.join(requestsDir,'done',`20261228T000001Z-${n.toString(16).padStart(8,'0')}.json`),{request:{type:'approve',sku:'SV-SERVICE-030'},ok:true,message:'approved',handled_at:'2026-12-28'});
  const get=(view,other={})=>assetOverview({...opts,productsFile,requestsDir,view,...other});
  const first=get('approve');
  assert.equal(first.items.length,24);assert.equal(first.page_info.total,600);assert.equal(first.tab_counts.accept,1);assert.equal(first.tab_counts.problems,1);
  assert.equal(first.tab_counts.catalogue,602);assert.equal(first.queue.pending_count,130);assert.ok(first.queued_skus.includes('SRTS-P-0000'));assert.equal(first.requests.length,0);assert.equal(first.uploads.length,0);
  const chosen = get('approve',{page:2,pageSize:'10'});
  assert.deepEqual(chosen.page_info,{number:2,size:10,total:600,pages:60});
  assert.equal(chosen.items.length,10); assert.equal(chosen.items[0].sku,first.items[10].sku);
  assert.equal(get('approve',{page:12,pageSize:'50'}).items.length,50);
  assert.equal(get('requests',{kind:'service',page:2,pageSize:'10'}).requests.length,10);
  const seen=new Set();
  for(let page=1;page<=first.page_info.pages;page++){const r=get('approve',{page});for(const i of r.items){assert.ok(!seen.has(i.sku));seen.add(i.sku);}}
  assert.equal(seen.size,600);
  assert.deepEqual(get('approve',{page:999}).page_info,{number:25,size:24,total:600,pages:25});
  const last=get('approve',{q:'Product 600'});assert.equal(last.page_info.total,1);assert.equal(last.items[0].sku,'SRTS-P-0600');
  assert.equal(get('catalogue',{q:'SRTS-P-0600__2',filter:'gallery'}).gallery_items[0].reason,'processor_crashed');
  assert.equal(get('problems').gallery_items[0].sku,'SRTS-P-0600.g2');
  const drive=get('drive',{q:'SRTS-P-0600'});assert.equal(drive.uploads.length,1);assert.equal(drive.tab_counts.drive,602);assert.equal(drive.items.length,0);
  assert.equal(get('drive',{page:26}).uploads.length,2);
  const sv=get('approve',{kind:'service'});assert.equal(sv.page_info.total,32);assert.ok([...sv.items,...sv.gallery_items].every(i=>i.sku.startsWith('SV-')));assert.equal(sv.queue.pending_count,0);
  assert.equal(get('drive',{kind:'service'}).tab_counts.drive,31);assert.ok(get('drive',{kind:'service'}).uploads.every(i=>i.name.startsWith('SV-')));
  const reqs=get('requests',{kind:'service',page:2});assert.equal(reqs.page_info.total,35);assert.equal(reqs.requests.length,11);assert.equal(reqs.items.length,0);assert.ok(reqs.requests.every(r=>r.sku==='SV-SERVICE-030'));
  assert.equal(get('requests',{q:'SRTS-P-0000'}).requests.length,1);
  fs.rmSync(t,{recursive:true,force:true});
});

test('rejected bytes cannot reappear in replacement review; Drive offers the rejected source while a new digest stays reviewable', () => {
  const { opts } = world(), digest = 'a'.repeat(64), fresh = 'b'.repeat(64);
  const stale = { name: 'alpha.png', itemId: 'A', status: 'CHECKSUM_MISMATCH', reason: 'replacement_waiting_for_accept', got: digest };
  w(path.join(opts.stateDir, 'ledger.json'), { items: { A: { status: 'APPROVED' } }, rejectedReplacements: { ['A:' + digest]: { by: 'reviewer', at: '2026-01-01' } }, drive: { rejected_file: stale, new_file: { ...stale, got: fresh } } });
  let r = assetOverview({ ...opts, view: 'accept' });
  assert.equal(r.tab_counts.accept, 1);
  assert.equal(r.items[0].replacement_id, 'new_file');
  r = assetOverview({ ...opts, view: 'drive', q: 'rejected' });
  assert.equal(r.uploads.length, 1); assert.equal(r.uploads[0].id, 'rejected_file'); assert.equal(r.uploads[0].status, 'REPLACEMENT_REJECTED');
  w(path.join(opts.stateDir, 'ledger.json'), { items: { A: { status: 'APPROVED' } }, rejectedReplacements: { ['A:' + digest]: { by: 'reviewer', at: '2026-01-01' } }, drive: { rejected_file: stale } });
  r = assetOverview({ ...opts, view: 'accept' }); assert.equal(r.tab_counts.accept, 0); assert.equal(r.items.length, 0);
  r = assetOverview({ ...opts, view: 'catalogue', q: 'Alpha' }); assert.equal(r.items[0].state, 'live'); assert.equal(r.items[0].accept_fp, null);
});
