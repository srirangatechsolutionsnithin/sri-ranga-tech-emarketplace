import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto';
import { createAudit } from '../src/logging/audit.js';
import { createExportRequests } from '../src/logging/exportRequests.js';
import { runExport, verifyExportDir } from '../src/logging/export.js';
import { readManifest, readExportFile } from '../src/logging/exportManifest.js';
import { createTestDb, psqlAvailable } from './support/psql-db.js';
const skip = !psqlAvailable() && 'psql/PostgreSQL not available';
const KEY = crypto.randomBytes(32), T0 = new Date('2026-11-11T05:00:00Z');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'srx-'));
async function seed(db) {
  const audit = createAudit({ db, environment: 'test', component: 'seed' });
  const u1 = (await db.query(`INSERT INTO users(email,password_hash) VALUES('u1@x.com','h') RETURNING id`)).rows[0].id;
  const u2 = (await db.query(`INSERT INTO users(email,password_hash) VALUES('u2@x.com','h') RETURNING id`)).rows[0].id;
  const staff = (await db.query(`INSERT INTO users(email,password_hash,role) VALUES('s@x.com','h','super_admin') RETURNING id`)).rows[0].id;
  const s2 = (await db.query(`INSERT INTO users(email,password_hash,role) VALUES('s2@x.com','h','auditor') RETURNING id`)).rows[0].id;
  await audit.record({ category: 'authentication', eventType: 'auth.login', actorId: u1, requestId: 'req-aaaa1111', correlationId: 'cor-aaaa1111' });
  await audit.record({ category: 'security', eventType: 'auth.login_failed', severity: 'warning', outcome: 'failure', actorId: u2, requestId: 'req-bbbb2222' });
  await audit.record({ category: 'gst_verification', eventType: 'gst.completed', actorId: u1, provider: 'mockgst', providerRef: 'ref-1', detail: { gstin: '29AVWPN4693B1ZW' } });
  await audit.record({ category: 'esign', eventType: '=cmd|calc', actorId: u2 });
  await db.query(`INSERT INTO business_verifications(user_id,gstin,verification_status,provider,provider_ref) VALUES($1,'29AVWPN4693B1ZW','VERIFIED','mockgst','ref-1')`, [u1]);
  return { audit, u1, u2, staff, s2 };
}
const scopeAll = { from: new Date(T0.getTime() - 86400e3).toISOString(), to: new Date(Date.now() + 3600e3).toISOString() };

test('export lifecycle end-to-end: authorize, collect, review, generate, deliver; encrypted, manifest verified, gaps declared', { skip }, async () => {
  const db = createTestDb(); try {
    const { audit, staff, u1 } = await seed(db); const dir = tmp();
    const er = createExportRequests({ db, audit, outDir: dir, key: KEY, now: () => T0 });
    const r = await er.create({ reference: 'CERT-IN/2026/77', authority: 'CERT-In', legalBasis: 'Sec 70B(6) IT Act direction', requestedBy: staff, scope: scopeAll });
    assert.equal(r.status, 'received'); assert.equal(new Date(r.deadline_at) - new Date(r.received_at), 4 * 3600e3);
    await assert.rejects(() => er.generate(r.id, staff), /invalid_transition|cannot generate/); await assert.rejects(() => er.review(r.id, staff), { code: 'invalid_transition' });
    await er.authorize(r.id, staff); await assert.rejects(() => er.authorize(r.id, staff), { code: 'invalid_transition' });
    const c = await er.collect(r.id, staff); assert.equal(c.status, 'collected');
    const m = readManifest(c.export_path, KEY);
    assert.equal(m.encrypted, true); assert.equal(m.chain.status, 'intact'); assert.ok(m.row_counts.audit_events >= 5, JSON.stringify(m.row_counts)); assert.equal(m.row_counts.gst_verifications, 1);
    assert.ok(m.files.every(f => f.encrypted && f.file.endsWith('.enc') && f.plaintext_sha256 && f.stored_sha256));
    for (const f of fs.readdirSync(c.export_path)) if (f.endsWith('.json') || f.endsWith('.csv') || f.endsWith('.txt')) assert.fail('plaintext evidence file on disk: ' + f);
    const events = JSON.parse(readExportFile(c.export_path, m, 'audit_events.json', KEY)); assert.ok(events.some(e => e.detail?.gstin === '29**********1ZW')); assert.ok(!JSON.stringify(events).includes('29AVWPN4693B1ZW'));
    const csv = readExportFile(c.export_path, m, 'audit_events.csv', KEY).toString(); assert.ok(csv.includes("'=cmd|calc"), 'CSV formula injection neutralised');
    const gv = JSON.parse(readExportFile(c.export_path, m, 'gst_verifications.json', KEY)); assert.equal(gv[0].gstin_masked, '29**********1ZW'); assert.ok(!('gstin' in gv[0]));
    const names = m.gaps.map(g => g.source); for (const n of ['application_stdout', 'nginx_access_error_logs', 'postgres_server_logs']) assert.ok(names.includes(n), n + ' gap declared');
    const summary = readExportFile(c.export_path, m, 'INCIDENT_SUMMARY.txt', KEY).toString(); assert.match(summary, /SOURCE GAPS/); assert.match(summary, /Period \(IST\)/); assert.match(summary, /Hash chain over exported range: intact/);
    assert.ok(verifyExportDir(c.export_path, m).ok);
    await er.review(r.id, staff); const g = await er.generate(r.id, staff); assert.equal(g.status, 'exported');
    const d = await er.deliver(r.id, staff, { deliveredTo: 'cert-in poc via secure portal', note: 'ack 123' }); assert.equal(d.status, 'delivered');
    for (const k of ['received_at', 'authorized_at', 'collection_started_at', 'collection_completed_at', 'review_completed_at', 'export_generated_at', 'delivered_at']) assert.ok(d[k], k + ' stamped');
    const rep = await er.slaReport(); assert.equal(rep[0].within_sla, true);
    const trail = (await db.query(`SELECT event_type FROM audit_events WHERE target_type='log_export_request' ORDER BY id`)).rows.map(x => x.event_type);
    assert.deepEqual(trail, ['log_export.received', 'log_export.authorize', 'log_export.startCollection', 'log_export.completeCollection', 'log_export.review', 'log_export.generate', 'log_export.deliver']);
    assert.equal((await audit.verifyChain()).first_bad_id, null);
  } finally { db.drop(); }
});

test('export filters: user, request id, provider+reference, category', { skip }, async () => {
  const db = createTestDb(); try {
    const { u1, u2 } = await seed(db); const dir = tmp(); const run = async scope => { const x = await runExport({ db, scope: { ...scopeAll, ...scope }, outDir: dir, key: KEY, makePdf: false }); return { x, ev: JSON.parse(readExportFile(x.dir, x.manifest, 'audit_events.json', KEY)) }; };
    assert.ok((await run({ userId: u2 })).ev.every(e => e.actor_id === u2));
    const byReq = await run({ requestId: 'req-bbbb2222' }); assert.equal(byReq.ev.length, 1); assert.equal(byReq.ev[0].event_type, 'auth.login_failed');
    const byProv = await run({ provider: 'mockgst', providerRef: 'ref-1' }); assert.equal(byProv.ev.length, 1); assert.equal(byProv.x.manifest.row_counts.gst_verifications, 1);
    const cat = await run({ categories: ['security'] }); assert.ok(cat.ev.length >= 1 && cat.ev.every(e => e.category === 'security')); assert.ok(cat.x.manifest.notes.some(n => /category filter/.test(n.note)));
    const other = await run({ userId: u1, requestId: 'req-aaaa1111' }); assert.equal(other.ev.length, 1);
    await assert.rejects(() => runExport({ db, scope: { from: 'x', to: 'y' }, outDir: dir, key: KEY }), { code: 'invalid_time_range' });
    await assert.rejects(() => runExport({ db, scope: { ...scopeAll, userId: "x' OR 1=1" }, outDir: dir, key: KEY }), { code: 'invalid_user' });
    await assert.rejects(() => runExport({ db, scope: { ...scopeAll, requestId: "a'; DROP TABLE users;--" }, outDir: dir, key: KEY }), { code: 'invalid_requestId' });
    await assert.rejects(() => runExport({ db, scope: scopeAll, outDir: dir, key: null }), { code: 'encryption_key_required' });
    assert.equal(Number(db.sql('select count(*) from users')), 4, 'users table intact');
  } finally { db.drop(); }
});

test('missing tables are reported as gaps, never silently omitted', { skip }, async () => {
  const db = createTestDb({ upTo: '007_audit_logging.sql' }); try {
    const dir = tmp(); const x = await runExport({ db, scope: scopeAll, outDir: dir, key: KEY, makePdf: false });
    const g = x.gaps.filter(g => g.reason === 'table_not_present').map(g => g.source); for (const n of ['gst_verifications', 'esign_requests', 'consent_records', 'integration_transactions']) assert.ok(g.includes(n), n);
  } finally { db.drop(); }
});

test('tampering with a collected file is caught before delivery', { skip }, async () => {
  const db = createTestDb(); try {
    const { audit, staff } = await seed(db); const dir = tmp(); const er = createExportRequests({ db, audit, outDir: dir, key: KEY, now: () => T0 });
    const r = await er.create({ reference: 'REF-1', authority: 'Court', legalBasis: 'order 5', requestedBy: staff, scope: scopeAll }); await er.authorize(r.id, staff); const c = await er.collect(r.id, staff); await er.review(r.id, staff);
    const f = path.join(c.export_path, 'audit_events.json.enc'); const b = fs.readFileSync(f); b[b.length - 20] ^= 1; fs.writeFileSync(f, b);
    await assert.rejects(() => er.generate(r.id, staff), { code: 'integrity_check_failed' });
    assert.equal((await db.query(`SELECT count(*)::int c FROM audit_events WHERE event_type='log_export.integrity_failure' AND severity='critical'`)).rows[0].c, 1);
  } finally { db.drop(); }
});

test('deadline alerts: warn once near 4h, breach once, SLA report flags overdue; second-approver mode', { skip }, async () => {
  const db = createTestDb(); try {
    const { audit, staff, s2 } = await seed(db); let now = T0; const dir = tmp();
    const er = createExportRequests({ db, audit, outDir: dir, key: KEY, now: () => now, supportEmail: 'sec@x.com', requireSecondApprover: true });
    const r = await er.create({ reference: 'REF-2', authority: 'Police', legalBasis: 'notice', requestedBy: staff, scope: scopeAll });
    await assert.rejects(() => er.authorize(r.id, staff), { code: 'second_approver_required' }); await er.authorize(r.id, s2);
    now = new Date(T0.getTime() + 2 * 3600e3); assert.deepEqual(await er.checkDeadlines(), { approaching: [], breached: [] });
    now = new Date(T0.getTime() + (3 * 60 + 10) * 60e3); let o = await er.checkDeadlines(); assert.deepEqual(o.approaching, [r.id]); o = await er.checkDeadlines(); assert.deepEqual(o, { approaching: [], breached: [] });
    now = new Date(T0.getTime() + (4 * 60 + 1) * 60e3); o = await er.checkDeadlines(); assert.deepEqual(o.breached, [r.id]); assert.deepEqual(await er.checkDeadlines(), { approaching: [], breached: [] });
    assert.equal((await db.query(`SELECT count(*)::int c FROM outbox WHERE to_email='sec@x.com'`)).rows[0].c, 2);
    assert.equal((await db.query(`SELECT count(*)::int c FROM audit_events WHERE event_type IN ('log_export.deadline_approaching','log_export.deadline_breached')`)).rows[0].c, 2);
    assert.equal((await er.slaReport())[0].overdue, true);
    await assert.rejects(() => er.create({ reference: 'x', authority: 'y', legalBasis: 'z', requestedBy: staff, scope: scopeAll }), { code: 'invalid_request' });
    const r3 = await er.create({ reference: 'REF-3', authority: 'Auth', legalBasis: 'basis', requestedBy: staff, scope: scopeAll }); const rj = await er.reject(r3.id, staff, 'not authorised'); assert.equal(rj.status, 'rejected'); await assert.rejects(() => er.reject(r3.id, staff, 'again'), { code: 'invalid_transition' });
  } finally { db.drop(); }
});
