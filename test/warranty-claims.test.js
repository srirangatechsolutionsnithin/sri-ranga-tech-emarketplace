// Customer-raised warranty claims: ownership, one claim at a time, expiry, role limits inside an organisation, staff visibility, notifications.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const A = () => new Client(app.base), PW = 'Correct-Horse-Battery-9', TXT = 'The device powers off by itself every few hours.';
const U = '00000000-0000-0000-0000-000000000000';
const warranty = async (email, days = 365) => (await pool.query(`INSERT INTO warranty_records(user_id,product_name,serial_number,warranty_start,warranty_end,created_by,claim_note) SELECT id,'Core Switch','SN-${Math.random().toString(36).slice(2, 8)}',current_date-400,current_date+$2::int,id,'internal: do not show' FROM users WHERE email=$1 RETURNING id`, [email, days])).rows[0].id;
const claim = (c, id, description = TXT) => c.req('POST', `/api/v1/warranties/${id}/claim`, { description });
async function join(admin, email, role) {
  assert.equal((await admin.req('POST', '/api/v1/orgs/invites', { email, role })).status, 201);
  const token = (await pool.query(`SELECT link FROM outbox WHERE to_email=$1 ORDER BY id DESC LIMIT 1`, [email])).rows[0].link.split('#join=')[1];
  const c = A(); assert.equal((await c.req('POST', '/api/v1/auth/org-invite/accept', { token, password: PW })).status, 201);
  const l = await c.req('POST', '/api/v1/auth/login', { email, password: PW }); c.csrf = l.body.csrfToken; return c;
}

test('an individual customer can raise one claim on their own running warranty', async () => {
  const c = A(), other = A(), staff = A(); await c.loginCustomer('wc-a@x.in', 'A Co'); await other.loginCustomer('wc-b@x.in', 'B Co'); await staff.loginStaff('wc-s@sri.in', 'support_engineer');
  const id = await warranty('wc-a@x.in'), expired = await warranty('wc-a@x.in', -5);
  assert.equal((await claim(A(), id)).status, 401);
  assert.equal((await claim(c, id, 'short')).status, 400); assert.equal((await c.req('POST', `/api/v1/warranties/${id}/claim`, { description: TXT, claim_status: 'approved' })).status, 400, 'strict body: cannot set status');
  assert.equal((await claim(other, id)).status, 404, 'another customer cannot claim on it'); assert.equal((await claim(c, U)).status, 404); assert.equal((await claim(c, 'not-a-uuid')).status, 404);
  assert.equal((await pool.query('SELECT claim_status FROM warranty_records WHERE id=$1', [id])).rows[0].claim_status, 'none', 'failed attempts changed nothing');
  assert.equal((await claim(c, expired)).body.error, 'warranty_expired');
  const m = Number((await pool.query('SELECT coalesce(max(id),0) m FROM outbox')).rows[0].m);
  const r = await claim(c, id); assert.equal(r.status, 200); assert.equal(r.body.claim_status, 'claimed');
  assert.equal((await claim(c, id)).body.error, 'claim_exists');
  const mine = (await c.req('GET', '/api/v1/warranties')).body.items.find(x => x.id === id); assert.equal(mine.claim_status, 'claimed'); assert.equal(mine.claim_description, TXT);
  assert.equal(JSON.stringify(mine).includes('internal'), false, 'the internal claim note is never shown to the customer');
  assert.equal((await other.req('GET', '/api/v1/warranties')).body.items.length, 0);
  const sv = (await staff.req('GET', '/api/v1/admin/service/warranties')).body.items.find(x => x.id === id); assert.equal(sv.claim_description, TXT); assert.equal(sv.claim_status, 'claimed');
  const mails = (await pool.query(`SELECT to_email, subject FROM outbox WHERE id>$1`, [m])).rows;
  assert.ok(mails.some(x => x.to_email === 'wc-a@x.in' && /Warranty update/.test(x.subject)), 'customer is told it was received'); assert.ok(mails.some(x => /Warranty claim raised/.test(x.subject) && x.to_email !== 'wc-a@x.in'), 'staff are told');
  assert.equal((await pool.query(`SELECT count(*)::int n FROM audit_log WHERE action='warranty.claim_raised' AND entity_id=$1`, [id])).rows[0].n, 1);
  // staff carry on through the existing workflow
  assert.equal((await staff.req('PATCH', `/api/v1/admin/service/warranties/${id}`, { claim_status: 'in_progress' })).status, 200);
});

test('inside an organisation only the administrator and technical contact can raise claims; other organisations cannot', async () => {
  const admin = A(); await admin.loginCustomer('wo-admin@x.in', 'Wo Co'); assert.equal((await admin.req('POST', '/api/v1/orgs', {})).status, 201);
  const buyer = await join(admin, 'wo-buyer@x.in', 'purchaser'), tech = await join(admin, 'wo-tech@x.in', 'technical'), acct = await join(admin, 'wo-acct@x.in', 'accounts');
  const outsider = A(); await outsider.loginCustomer('wo-out@x.in', 'Out Co'); assert.equal((await outsider.req('POST', '/api/v1/orgs', {})).status, 201);
  const w1 = await warranty('wo-buyer@x.in'), w2 = await warranty('wo-buyer@x.in'); // the warranty belongs to the purchaser's order
  for (const who of [buyer, acct]) assert.equal((await claim(who, w1)).status, 403);
  assert.equal((await claim(outsider, w1)).status, 404); assert.equal((await claim(tech, w1)).status, 200); assert.equal((await claim(admin, w2)).status, 200);
  assert.equal((await pool.query(`SELECT count(*)::int n FROM warranty_records WHERE id IN ($1,$2) AND claim_status='claimed'`, [w1, w2])).rows[0].n, 2);
});

test('the customer sees a claim timeline with status and time only; others get 404; history cannot be edited', async () => {
  const c = A(), other = A(), staff = A(); await c.loginCustomer('wt-a@x.in', 'T Co'); await other.loginCustomer('wt-b@x.in', 'T2 Co'); await staff.loginStaff('wt-s@sri.in', 'support_engineer');
  const id = await warranty('wt-a@x.in');
  assert.deepEqual((await c.req('GET', `/api/v1/warranties/${id}/timeline`)).body.items, [], 'no claim, no history');
  assert.equal((await claim(c, id)).status, 200);
  assert.equal((await staff.req('PATCH', `/api/v1/admin/service/warranties/${id}`, { claim_status: 'in_progress', claim_note: 'internal secret note' })).status, 200);
  const t = await c.req('GET', `/api/v1/warranties/${id}/timeline`); assert.equal(t.status, 200);
  assert.deepEqual(t.body.items.map(x => x.status), ['claimed', 'in_progress']); assert.deepEqual(t.body.items.map(x => x.label), ['Claim received', 'Claim in progress']);
  assert.deepEqual(Object.keys(t.body.items[0]).sort(), ['at', 'label', 'status']);
  assert.equal(JSON.stringify(t.body).includes('internal'), false);
  assert.equal((await other.req('GET', `/api/v1/warranties/${id}/timeline`)).status, 404); assert.equal((await A().req('GET', `/api/v1/warranties/${id}/timeline`)).status, 401);
  assert.equal((await c.req('GET', `/api/v1/warranties/${U}/timeline`)).status, 404); assert.equal((await c.req('GET', '/api/v1/warranties/not-a-uuid/timeline')).status, 404);
  await assert.rejects(pool.query('UPDATE warranty_claim_events SET to_status=$2 WHERE warranty_id=$1', [id, 'resolved']), /append-only/);
  await assert.rejects(pool.query('DELETE FROM warranty_claim_events WHERE warranty_id=$1', [id]), /append-only/);
});

test('a resolved claim can be reopened by its owner while the warranty runs, at most twice; other states and users cannot', async () => {
  const c = A(), other = A(), staff = A(); await c.loginCustomer('wr-a@x.in', 'R Co'); await other.loginCustomer('wr-b@x.in', 'R2 Co'); await staff.loginStaff('wr-s@sri.in', 'support_engineer');
  const id = await warranty('wr-a@x.in'), reopen = (cl, w = id, d = TXT) => cl.req('POST', `/api/v1/warranties/${w}/reopen`, { description: d });
  const setStatus = s => staff.req('PATCH', `/api/v1/admin/service/warranties/${id}`, { claim_status: s });
  assert.equal((await reopen(c)).body.error, 'not_resolved', 'no claim yet'); assert.equal((await claim(c, id)).status, 200);
  assert.equal((await reopen(c)).body.error, 'not_resolved', 'an open claim is not reopened');
  assert.equal((await setStatus('resolved')).status, 200);
  assert.equal((await reopen(A())).status, 401); assert.equal((await reopen(other)).status, 404); assert.equal((await reopen(c, U)).status, 404); assert.equal((await reopen(c, id, 'short')).status, 400);
  assert.equal((await c.req('POST', `/api/v1/warranties/${id}/reopen`, { description: TXT, claim_status: 'approved' })).status, 400);
  assert.equal((await pool.query('SELECT claim_status FROM warranty_records WHERE id=$1', [id])).rows[0].claim_status, 'resolved', 'failed attempts changed nothing');
  assert.equal((await reopen(c, id, 'The same fault has come back after the repair.')).status, 200);
  assert.equal((await c.req('GET', '/api/v1/warranties')).body.items.find(x => x.id === id).claim_status, 'claimed');
  assert.deepEqual((await c.req('GET', `/api/v1/warranties/${id}/timeline`)).body.items.map(x => x.status), ['claimed', 'resolved', 'claimed']);
  assert.equal((await pool.query(`SELECT count(*)::int n FROM audit_log WHERE action='warranty.claim_reopened' AND entity_id=$1`, [id])).rows[0].n, 1);
  assert.equal((await setStatus('resolved')).status, 200); assert.equal((await reopen(c)).status, 200);
  assert.equal((await setStatus('resolved')).status, 200); assert.equal((await reopen(c)).body.error, 'reopen_limit');
  const ended = await warranty('wr-a@x.in', -5); await pool.query(`UPDATE warranty_records SET claim_status='resolved' WHERE id=$1`, [ended]);
  assert.equal((await reopen(c, ended)).body.error, 'warranty_expired');
});

test('claim photos: owner only, needs a claim, PNG/JPEG only, at most five, staff can read, others get 404', async () => {
  const c = A(), other = A(), staff = A(), sales = A(); await c.loginCustomer('wp-a@x.in', 'Wp Co'); await other.loginCustomer('wp-b@x.in', 'Wq Co'); await staff.loginStaff('wp-s@sri.in', 'support_engineer'); await sales.loginStaff('wp-x@sri.in', 'sales_manager');
  const id = await warranty('wp-a@x.in'), base = `/api/v1/warranties/${id}/claim-photos`;
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]), PDF = Buffer.from('%PDF-1.4\n%test\n'), JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 2)]);
  const up = (cl, body, p = base) => fetch(app.base + p, { method: 'POST', body, headers: { 'content-type': 'application/octet-stream', cookie: cl.cookie, 'x-csrf-token': cl.csrf, 'x-filename': 'damage.png' } });
  assert.equal((await up(c, PNG)).status, 409, 'no photos before a claim exists'); assert.equal((await claim(c, id)).status, 200);
  assert.equal((await up(other, PNG)).status, 404, 'another customer cannot attach'); assert.equal((await up(c, PNG, `/api/v1/warranties/${U}/claim-photos`)).status, 404); assert.equal((await up(c, PNG, '/api/v1/warranties/not-a-uuid/claim-photos')).status, 404);
  assert.equal((await up(c, PDF)).status, 415, 'only pictures'); assert.equal((await up(c, Buffer.alloc(0))).status, 400);
  const ok = await up(c, PNG); assert.equal(ok.status, 201); const fid = (await ok.json()).id; assert.equal((await up(c, JPG)).status, 201);
  const mine = (await c.req('GET', base)).body.items; assert.equal(mine.length, 2); assert.equal((await other.req('GET', base)).status, 404);
  const dl = async cl => fetch(app.base + `/api/v1/files/${fid}`, { headers: { cookie: cl.cookie } });
  assert.equal((await dl(c)).status, 200); assert.equal((await dl(other)).status, 404, 'another customer cannot download'); assert.equal((await dl(staff)).status, 200, 'service staff can');
  assert.equal((await staff.req('GET', `/api/v1/admin/service/warranties/${id}/claim-photos`)).body.items.length, 2); assert.equal((await c.req('GET', `/api/v1/admin/service/warranties/${id}/claim-photos`)).status, 403);
  for (let i = 0; i < 3; i++) assert.equal((await up(c, PNG)).status, 201); assert.equal((await up(c, PNG)).status, 409, 'at most five');
  assert.equal((await pool.query(`SELECT count(*)::int n FROM audit_log WHERE action='warranty.claim_photo'`)).rows[0].n >= 5, true);
});

test('claim photos: private metadata is stripped on upload; the owner can remove a photo until the claim is decided', async () => {
  const c = A(), other = A(), staff = A(); await c.loginCustomer('wd-a@x.in', 'Wd Co'); await other.loginCustomer('wd-b@x.in', 'We Co'); await staff.loginStaff('wd-s@sri.in', 'support_engineer');
  const id = await warranty('wd-a@x.in'), base = `/api/v1/warranties/${id}/claim-photos`; assert.equal((await claim(c, id)).status, 200);
  const seg = (m, p) => Buffer.concat([Buffer.from([0xff, m, (p.length + 2) >> 8, (p.length + 2) & 255]), p]);
  const JPG = Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from('JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00', 'latin1')), seg(0xe1, Buffer.from('Exif\x00\x00GPSLATITUDE-SECRET', 'latin1')), seg(0xfe, Buffer.from('owner-comment')), seg(0xdb, Buffer.alloc(65)), Buffer.from([0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9])]);
  const up = body => fetch(app.base + base, { method: 'POST', body, headers: { 'content-type': 'application/octet-stream', cookie: c.cookie, 'x-csrf-token': c.csrf, 'x-filename': 'p.jpg' } });
  const r = await up(JPG); assert.equal(r.status, 201); const fid = (await r.json()).id;
  const stored = Buffer.from(await (await fetch(app.base + `/api/v1/files/${fid}`, { headers: { cookie: c.cookie } })).arrayBuffer());
  assert.ok(!/GPSLATITUDE|owner-comment/.test(stored.toString('latin1')), 'metadata is gone'); assert.equal(stored[0], 0xff); assert.ok(stored.includes(Buffer.from('JFIF')), 'the picture itself is kept');
  const del = (cl, f = fid, i = id) => cl.req('DELETE', `/api/v1/warranties/${i}/claim-photos/${f}`);
  assert.equal((await c.req('GET', base)).body.can_delete, true);
  assert.equal((await del(other)).status, 404, 'another customer cannot remove it'); assert.ok([403, 404].includes((await del(staff)).status), 'staff keep evidence (refused, not deleted)'); assert.equal((await del(A())).status, 401);
  assert.equal((await del(c, U)).status, 404); assert.equal((await del(c, 'not-a-uuid')).status, 404);
  assert.equal((await del(c)).status, 200); assert.equal((await del(c)).status, 404); assert.equal((await c.req('GET', base)).body.items.length, 0);
  assert.equal((await fetch(app.base + `/api/v1/files/${fid}`, { headers: { cookie: c.cookie } })).status, 404);
  assert.equal((await pool.query(`SELECT count(*)::int n FROM audit_log WHERE action='warranty.claim_photo_delete' AND entity_id=$1`, [id])).rows[0].n, 1);
  const r2 = await up(JPG); const f2 = (await r2.json()).id; await pool.query(`UPDATE warranty_records SET claim_status='approved' WHERE id=$1`, [id]);
  assert.equal((await c.req('GET', base)).body.can_delete, false); assert.equal((await del(c, f2)).body.error, 'claim_decided');
});
