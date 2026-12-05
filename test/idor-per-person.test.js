// Cross-customer isolation (IDOR) over HTTP for the per-person routes: GST verification, DigiLocker, e-sign, files, basket, data export.
// Rule under test: customer B asking for customer A's record gets exactly the answer given for an id that does not exist, and A's data never appears in B's lists.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import crypto from 'node:crypto';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base), NONE = crypto.randomUUID(), P = '/api/v1';
const uidOf = async e => (await pool.query('SELECT id FROM users WHERE email=$1', [e])).rows[0].id;
const same = async (b, method, path, nonePath, body) => { // B's answer for A's record === B's answer for a record that does not exist
  const x = await b.req(method, P + path, body), y = await b.req(method, P + nonePath, body);
  assert.equal(x.status, y.status, `${method} ${path}: ${x.status} vs unknown ${y.status}`); assert.deepEqual(x.body, y.body, `${method} ${path}: body differs from the unknown-id answer`); return x;
};

test('GST verification, DigiLocker, e-sign: another customer gets the unknown-id answer; the owner still reaches their own record', async () => {
  const a = A(), b = A(); await a.loginCustomer('ip-a@x.in', 'Ip A'); await b.loginCustomer('ip-b@x.in', 'Ip B'); const ua = await uidOf('ip-a@x.in');
  const gst = (await pool.query(`INSERT INTO business_verifications(user_id,gstin,legal_name,verification_status) VALUES($1,'29ABCDE1234F1Z5','Ip A Pvt Ltd','VERIFIED') RETURNING id`, [ua])).rows[0].id;
  const tx = (await pool.query(`INSERT INTO digilocker_transactions(user_id,purpose,state_hash,code_verifier_enc,redirect_uri,expires_at) VALUES($1,'link',$2,'\\x00','https://x.test/cb',now()+interval '1 hour') RETURNING id`, [ua, crypto.randomUUID()])).rows[0].id;
  const ag = (await pool.query(`INSERT INTO agreements(user_id,kind,title,status) VALUES($1,'service','Ip A agreement','final') RETURNING id`, [ua])).rows[0].id;
  const consent = (await pool.query(`INSERT INTO consent_records(user_id,purpose,status,notice_version,notice_sha256) VALUES($1,'esign','granted','v1','x') RETURNING id`, [ua])).rows[0].id;
  const rq = (await pool.query(`INSERT INTO esign_requests(agreement_id,user_id,provider,document_sha256,consent_id,nonce_hash,expires_at) VALUES($1,$2,'mock','x',$3,'n',now()+interval '1 hour') RETURNING id`, [ag, ua, consent])).rows[0].id;

  // lists never include A's rows for B
  assert.ok(!JSON.stringify((await b.req('GET', P + '/verification/gst')).body).includes('Ip A Pvt Ltd'));
  assert.ok(!JSON.stringify((await b.req('GET', P + '/agreements')).body).includes('Ip A agreement'));
  assert.ok(JSON.stringify((await a.req('GET', P + '/verification/gst')).body).includes('Ip A Pvt Ltd'), 'owner sees own GST record');
  assert.ok(JSON.stringify((await a.req('GET', P + '/agreements')).body).includes('Ip A agreement'), 'owner sees own agreement');

  await same(b, 'POST', `/verification/gst/${gst}/confirm`, `/verification/gst/${NONE}/confirm`, {});
  await same(b, 'GET', `/digilocker/transactions/${tx}`, `/digilocker/transactions/${NONE}`);
  await same(b, 'GET', `/agreements/${ag}/document`, `/agreements/${NONE}/document`);
  await same(b, 'POST', `/agreements/${ag}/sign`, `/agreements/${NONE}/sign`, { consent: true });
  await same(b, 'GET', `/esign/requests/${rq}`, `/esign/requests/${NONE}`);
  await same(b, 'POST', `/esign/requests/${rq}/cancel`, `/esign/requests/${NONE}/cancel`, {});
  // B's attempts changed nothing of A's
  assert.equal((await pool.query('SELECT status FROM esign_requests WHERE id=$1', [rq])).rows[0].status, 'PENDING');
  assert.equal((await pool.query('SELECT user_confirmed_at FROM business_verifications WHERE id=$1', [gst])).rows[0].user_confirmed_at, null);
  // the owner is not locked out by the guard
  assert.equal((await a.req('GET', `${P}/esign/requests/${rq}`)).status, 200);
});

test('files, basket and data export stay with their owner', async () => {
  const a = A(), b = A(); await a.loginCustomer('ip-fa@x.in', 'Ip Fa'); await b.loginCustomer('ip-fb@x.in', 'Ip Fb');
  const t = await a.req('POST', P + '/tickets', { subject: 'private ticket', body: 'a-only-secret-text' }); assert.equal(t.status, 201, JSON.stringify(t.body));
  const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
  const f = await fetch(`${app.base}${P}/tickets/${t.body.id}/files`, { method: 'POST', body: PDF, headers: { 'content-type': 'application/octet-stream', cookie: a.cookie, 'x-csrf-token': a.csrf, 'x-filename': 'a.pdf' } }); assert.equal(f.status, 201); const fid = (await f.json()).id;
  const get = (c, id) => fetch(`${app.base}${P}/files/${id}`, { headers: { cookie: c.cookie } });
  assert.equal((await get(a, fid)).status, 200); assert.equal((await get(b, fid)).status, 404, 'foreign file'); assert.equal((await get(b, NONE)).status, 404);
  assert.equal((await b.req('POST', `${P}/tickets/${t.body.id}/reply`, { body: 'hijack' })).status, 404);
  const sku = (await pool.query(`SELECT sku FROM products WHERE kind='product' AND list_price_paise IS NOT NULL ORDER BY sku LIMIT 1`)).rows[0].sku;
  assert.equal((await a.req('PUT', P + '/basket', { items: [{ sku, qty: 3 }] })).status, 200);
  assert.equal((await b.req('GET', P + '/basket')).body.items.length, 0, 'basket is per person');
  assert.equal((await a.req('GET', P + '/basket')).body.items.length, 1);
  const ex = JSON.stringify((await b.req('GET', P + '/me/export')).body); assert.ok(!ex.includes('ip-fa@x.in') && !ex.includes('a-only-secret-text') && !ex.includes('private ticket'), 'export holds only B’s own data');
  assert.ok(JSON.stringify((await a.req('GET', P + '/me/export')).body).includes('ip-fa@x.in'));
});
