import test from 'node:test'; import assert from 'node:assert/strict';
import { redact, scrubString, maskGstin } from '../src/logging/redact.js';
import { requestContext, getContext, sessionRef, als } from '../src/logging/context.js';
import { createLogger } from '../src/logging/logger.js';
import { createAudit } from '../src/logging/audit.js';
import { encrypt, decrypt, parseKey } from '../src/crypto.js';
import { createTestDb, psqlAvailable } from './support/psql-db.js';
import crypto from 'node:crypto';

test('redaction removes secrets, masks identifiers and scrubs sensitive strings', () => {
  const o = redact({ password: 'hunter2hunter2', access_token: 'abc', gstin: '29AVWPN4693B1ZW', pan: 'ABCDE1234F', aadhaar: '123412341234', nested: { Authorization: 'Bearer abcdefghijkl', ok: 'keep' },
    note: 'call 1234 5678 9012 or token=supersecretvalue for PAN ABCDE1234F', code: 'authcode', state: 'x', list: [{ otp: '123456' }] });
  assert.equal(o.password, '[REDACTED]'); assert.equal(o.access_token, '[REDACTED]'); assert.equal(o.aadhaar, '[REDACTED]'); assert.equal(o.code, '[REDACTED]'); assert.equal(o.state, '[REDACTED]');
  assert.equal(o.gstin, '29**********1ZW'); assert.match(o.pan, /^\*{6}234F$/); assert.equal(o.nested.Authorization, '[REDACTED]'); assert.equal(o.nested.ok, 'keep'); assert.equal(o.list[0].otp, '[REDACTED]');
  assert.ok(!/1234 5678 9012/.test(o.note) && !/supersecretvalue/.test(o.note) && !/ABCDE1234F/.test(o.note), o.note);
  const s = JSON.stringify(o); for (const leak of ['hunter2', 'abcdefghijkl', '29AVWPN4693B1ZW', '123412341234']) assert.ok(!s.includes(leak), leak);
});
test('redaction survives cycles, depth, binary and errors', () => {
  const a = { n: 1 }; a.self = a; assert.equal(redact(a).self, '[circular]');
  assert.equal(redact(Buffer.from('xx')), '[binary 2 bytes]'); assert.equal(redact(new Error('Bearer abcdefghijkl boom')).message, 'Bearer [REDACTED] boom');
  let deep = {}; let cur = deep; for (let i = 0; i < 20; i++) { cur.x = {}; cur = cur.x; } assert.ok(JSON.stringify(redact(deep)).includes('[max-depth]'));
  assert.equal(scrubString('x'.repeat(3000)).length < 2100, true); assert.equal(maskGstin('29AVWPN4693B1ZW').length, 15);
});
test('request context: server-made request id, safe inbound correlation id only', () => {
  const mk = h => { const res = { hdr: {}, setHeader(k, v) { this.hdr[k] = v; } }; const req = { method: 'GET', url: '/x?a=1', get: k => h[k.toLowerCase()], socket: { remoteAddress: '10.0.0.1' } }; return { req, res }; };
  let seen; const a = mk({ 'x-correlation-id': 'corr-12345678' }); requestContext()(a.req, a.res, () => { seen = { ...getContext() }; });
  assert.equal(seen.correlationId, 'corr-12345678'); assert.match(seen.requestId, /^[0-9a-f-]{36}$/); assert.equal(a.res.hdr['X-Request-Id'], seen.requestId); assert.equal(seen.path, '/x');
  const b = mk({ 'x-correlation-id': 'bad\nid injected', 'x-request-id': 'spoof-spoof-1' }); requestContext()(b.req, b.res, () => { seen = { ...getContext() }; });
  assert.notEqual(seen.correlationId, 'bad\nid injected'); assert.notEqual(seen.requestId, 'spoof-spoof-1');
  assert.equal(sessionRef('abc').length, 12); assert.equal(sessionRef(null), null);
});
test('logger writes one redacted JSON line with context and UTC timestamp', () => {
  const lines = []; const log = createLogger({ write: l => lines.push(l), level: 'info' });
  als.run({ requestId: 'rid', correlationId: 'cid', actorId: 'u1' }, () => { log.info('hello', { password: 'x', gstin: '29AVWPN4693B1ZW' }); log.debug('hidden'); });
  assert.equal(lines.length, 1); const j = JSON.parse(lines[0]);
  assert.equal(j.request_id, 'rid'); assert.equal(j.correlation_id, 'cid'); assert.equal(j.password, '[REDACTED]'); assert.match(j.ts, /Z$/); assert.ok(!lines[0].includes('29AVWPN4693B1ZW'));
});
test('AES-256-GCM: round trip, tamper and wrong key fail, AAD binds', () => {
  const k = parseKey(crypto.randomBytes(32).toString('base64')), k2 = crypto.randomBytes(32);
  const c = encrypt('secret text', k, 7, 'ctx'); assert.equal(decrypt(c, new Map([[7, k]]), 'ctx').toString(), 'secret text');
  assert.throws(() => decrypt(c, k2, 'ctx')); assert.throws(() => decrypt(c, k, 'other')); const t = Buffer.from(c); t[t.length - 1] ^= 1; assert.throws(() => decrypt(t, k, 'ctx'));
  assert.throws(() => parseKey('short'));
});

const pg = psqlAvailable();
test('audit events: chain, append-only, redaction, mirror of legacy audit_log', { skip: !pg && 'psql/PostgreSQL not available' }, async () => {
  const db = createTestDb(); try {
    const audit = createAudit({ db, environment: 'test', component: 'unit' });
    const u = (await db.query(`INSERT INTO users(email,password_hash) VALUES('a@x.com','h') RETURNING id`)).rows[0].id;
    await als.run({ requestId: 'req-1', correlationId: 'cor-1', ip: '203.0.113.9', userAgent: 'ua' }, () => audit.record({ category: 'security', eventType: 'auth.login_failed', severity: 'warning', actorId: u, outcome: 'failure', detail: { password: 'x', gstin: '29AVWPN4693B1ZW', n: 1 } }));
    await audit.record({ category: 'esign', eventType: 'esign.created', providerRef: 'tx-9', provider: 'mock' });
    await db.query(`INSERT INTO audit_log(actor,action,entity,entity_id,detail) VALUES($1,'quote.sent','quotation','q1','{"a":1}')`, [u]);
    const rows = (await db.query('SELECT * FROM audit_events ORDER BY id')).rows;
    assert.equal(rows.length, 3); assert.equal(rows[0].request_id, 'req-1'); assert.equal(rows[0].correlation_id, 'cor-1'); assert.equal(rows[0].environment, 'test');
    assert.equal(rows[0].detail.password, '[REDACTED]'); assert.equal(rows[0].detail.gstin, '29**********1ZW'); assert.equal(rows[2].category, 'business'); assert.equal(rows[2].component, 'legacy_audit_log');
    assert.equal(rows[1].prev_hash, rows[0].hash); assert.deepEqual(await audit.verifyChain(), { checked: 3, first_bad_id: null });
    for (const q of ['UPDATE audit_events SET outcome=\'failure\'', 'DELETE FROM audit_events', 'TRUNCATE audit_events']) await assert.rejects(() => db.query(q), /append-only/);
    await assert.rejects(() => audit.record({ category: 'nope', eventType: 'x' }), /bad category/); await assert.rejects(() => audit.record({ category: 'admin' }), /eventType/);
    db.sql('ALTER TABLE audit_events DISABLE TRIGGER audit_events_no_change'); db.sql(`UPDATE audit_events SET outcome='success' WHERE id=${rows[0].id}`);
    assert.equal((await audit.verifyChain()).first_bad_id, rows[0].id, 'tampering by a privileged user is detected');
  } finally { db.drop(); }
});

test('legacy audit_log rows are mirrored with auth category and failure outcome', { skip: !pg && 'psql/PostgreSQL not available' }, async () => {
  const t = { db: createTestDb(), };  t.drop = () => t.db.drop();
  try {
    await t.db.query(`INSERT INTO audit_log(actor,action,entity,entity_id) VALUES(NULL,'auth.login_failed','user','x')`);
    await t.db.query(`INSERT INTO audit_log(actor,action,entity,entity_id) VALUES(NULL,'order.create','order','y')`);
    const r = (await t.db.query(`SELECT event_type,category,outcome,severity FROM audit_events WHERE component='legacy_audit_log' ORDER BY id`)).rows;
    assert.deepEqual(r.map(x => [x.event_type, x.category, x.outcome]), [['auth.login_failed', 'authentication', 'failure'], ['order.create', 'business', 'success']]);
    assert.equal(r[0].severity, 'warning');
  } finally { await t.drop(); }
});
