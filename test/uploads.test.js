import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import net from 'node:net'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const UP = fs.mkdtempSync(path.join(os.tmpdir(), 'srts-up-'));
Object.assign(process.env, { PAYMENT_WEBHOOK_SECRET: 'test-webhook-secret-0123456789abcdef', AUTH_RATE_MAX: '1000', UPLOAD_DIR: UP, MAX_UPLOAD_BYTES: '100000' });
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js'); const { config } = await import('../src/config.js'); const { JSDOM } = await import('jsdom');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); fs.rmSync(UP, { recursive: true, force: true }); });
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'), PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const up = (c, p, body, name = 'file.pdf', headers = {}) => fetch(app.base + '/api/v1' + p, { method: 'POST', body, headers: { 'content-type': 'application/octet-stream', cookie: c.cookie, 'x-csrf-token': c.csrf, 'x-filename': encodeURIComponent(name), ...headers } });
const get = (c, p) => fetch(app.base + '/api/v1' + p, { headers: { cookie: c.cookie } });
let seq = 0;
async function order() { const n = ++seq, cust = new Client(app.base), mgr = new Client(app.base); await cust.loginCustomer(`up${n}@x.in`, 'Upload Co'); await mgr.loginStaff(`upq${n}@sri.in`, 'quotation_manager');
  const sku = (await pool.query(`SELECT sku FROM products WHERE kind='product' LIMIT 1`)).rows[0].sku; const rfq = (await cust.req('POST', '/api/v1/rfqs', { items: [{ sku, qty: 1 }], delivery_location: 'Hebbal', place_of_supply: '29' })).body;
  const q = (await mgr.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: [{ sku, qty: 1, unit_price_paise: 100000 }] })).body; await mgr.req('POST', `/api/v1/admin/quotations/${q.id}/send`);
  return { cust, sku, orderId: (await cust.req('POST', `/api/v1/quotations/${q.id}/respond`, { decision: 'accept' })).body.order_id }; }

test('datasheets: staff only, real PDF bytes only, size cap, safe storage, public download as attachment', async () => {
  const pm = new Client(app.base), cust = new Client(app.base); await pm.loginStaff('pm@sri.in', 'product_manager'); await cust.loginCustomer('ds@x.in'); const sku = (await pool.query(`SELECT sku FROM products WHERE kind='product' LIMIT 1`)).rows[0].sku;
  assert.equal((await up(cust, `/admin/products/${sku}/datasheet`, PDF)).status, 403);
  assert.equal((await up(pm, `/admin/products/${sku}/datasheet`, PNG, 'x.pdf')).status, 415);                                  // an image is not a datasheet
  assert.equal((await up(pm, `/admin/products/${sku}/datasheet`, Buffer.from('<script>alert(1)</script>'), 'evil.pdf')).status, 415); // name says pdf, bytes say otherwise
  assert.equal((await up(pm, `/admin/products/${sku}/datasheet`, Buffer.alloc(0))).status, 400);
  assert.equal((await up(pm, `/admin/products/${sku}/datasheet`, Buffer.concat([PDF, Buffer.alloc(150000)]))).status, 413);
  assert.equal((await up(pm, `/admin/products/${sku}/datasheet`, PDF, 'x.pdf', { 'x-csrf-token': 'wrong' })).status, 403);
  const ok = await up(pm, `/admin/products/${sku}/datasheet`, PDF, '../../etc/passwd"\r\n.pdf'); assert.equal(ok.status, 201); const f = await ok.json(); assert.match(f.name, /^[\w\- ()]+\.pdf$/); assert.ok(!f.name.includes('/'));
  const stored = fs.readdirSync(UP); assert.deepEqual(stored, [f.id]); assert.ok(!path.extname(stored[0])); assert.equal(fs.statSync(path.join(UP, f.id)).mode & 0o077, 0); // random name, no extension, owner-only
  const dl = await fetch(app.base + `/api/v1/catalogue/${sku}/datasheet`); assert.equal(dl.status, 200); assert.equal(dl.headers.get('content-type'), 'application/pdf'); assert.match(dl.headers.get('content-disposition'), /^attachment/); assert.equal(dl.headers.get('x-content-type-options'), 'nosniff'); assert.ok(Buffer.from(await dl.arrayBuffer()).equals(PDF));
  assert.equal((await new Client(app.base).req('GET', `/api/v1/catalogue/${sku}`)).body.has_datasheet, true);
});
test('purchase orders: owner uploads, staff with order access can read, others cannot, PO number flows to the invoice', async () => {
  const { cust, orderId } = await order(), other = new Client(app.base), om = new Client(app.base), se = new Client(app.base), fin = new Client(app.base);
  await other.loginCustomer('up-other@x.in'); await om.loginStaff('om@sri.in', 'order_manager'); await se.loginStaff('se@sri.in', 'support_engineer'); await fin.loginStaff('fin-up@sri.in', 'finance_manager');
  assert.equal((await up(other, `/orders/${orderId}/po?po_number=X`, PDF)).status, 404);
  const r = await up(cust, `/orders/${orderId}/po?po_number=${encodeURIComponent('PO-123')}`, PNG, 'scan.png'); assert.equal(r.status, 201); const f = await r.json();
  assert.equal((await get(cust, `/files/${f.id}`)).status, 200); assert.equal((await get(om, `/files/${f.id}`)).status, 200); assert.equal((await get(other, `/files/${f.id}`)).status, 404); assert.equal((await get(se, `/files/${f.id}`)).status, 404);
  assert.equal((await get(new Client(app.base), `/files/${f.id}`)).status, 401); assert.equal((await cust.req('GET', '/api/v1/orders')).body.items[0].po_number, 'PO-123');
  const inv = (await fin.req('POST', `/api/v1/admin/orders/${orderId}/invoice`, {})).body; assert.equal((await pool.query('SELECT po_no FROM invoices WHERE id=$1', [inv.id])).rows[0].po_no, 'PO-123');
  for (let i = 0; i < 4; i++) assert.equal((await up(cust, `/orders/${orderId}/po`, PDF)).status, 201); assert.equal((await up(cust, `/orders/${orderId}/po`, PDF)).status, 409);
});
test('optional ClamAV scan: clean passes, infected is rejected and not stored, unreachable scanner fails closed', async () => {
  const clam = net.createServer(s => { let buf = Buffer.alloc(0); s.on('data', d => { buf = Buffer.concat([buf, d]); if (buf.subarray(-4).equals(Buffer.alloc(4))) s.end(buf.includes('EICAR') ? 'stream: Eicar-Test-Signature FOUND\0' : 'stream: OK\0'); }); }); await new Promise(r => clam.listen(0, '127.0.0.1', r));
  const { cust, orderId } = await order(); const before = fs.readdirSync(UP).length; Object.assign(config.clam, { host: '127.0.0.1', port: clam.address().port });
  try {
    assert.equal((await up(cust, `/orders/${orderId}/po`, PDF)).status, 201); assert.equal((await pool.query(`SELECT scan FROM files ORDER BY created_at DESC LIMIT 1`)).rows[0].scan, 'clean');
    const n = fs.readdirSync(UP).length; assert.equal((await up(cust, `/orders/${orderId}/po`, Buffer.concat([PDF, Buffer.from('EICAR')]))).status, 422); assert.equal(fs.readdirSync(UP).length, n);
    clam.close(); config.clam.port = 1; assert.equal((await up(cust, `/orders/${orderId}/po`, PDF)).status, 503); assert.equal(fs.readdirSync(UP).length, n);
  } finally { config.clam.host = undefined; config.clam.port = 3310; clam.close(); } assert.ok(fs.readdirSync(UP).length > before);
  assert.equal((await pool.query(`SELECT scan FROM files WHERE kind='po' ORDER BY created_at LIMIT 1`)).rows[0].scan, 'not_scanned');
});
test('support tickets: isolation, staff replies with email, attachments, status, closed tickets, rate limit', async () => {
  const a = new Client(app.base), b = new Client(app.base), se = new Client(app.base), sales = new Client(app.base); await a.loginCustomer('tk-a@x.in', 'Ticket Co'); await b.loginCustomer('tk-b@x.in'); await se.loginStaff('tk-se@sri.in', 'support_engineer'); await sales.loginStaff('tk-sales@sri.in', 'sales_manager');
  const t = (await a.req('POST', '/api/v1/tickets', { subject: 'Switch not powering on', body: 'Port 3 LED stays off.' })).body; assert.match(t.number, /^SRTS-TKT-\d{6}-\d{3}$/);
  assert.ok((await pool.query(`SELECT 1 FROM outbox WHERE to_email='nithin@sri-ranga.com' AND subject LIKE $1`, [`%${t.number}%`])).rowCount);
  assert.equal((await b.req('GET', `/api/v1/tickets/${t.id}`)).status, 404); assert.equal((await b.req('POST', `/api/v1/tickets/${t.id}/messages`, { body: 'hi' })).status, 404); assert.equal((await b.req('GET', '/api/v1/tickets')).body.items.length, 0);
  assert.equal((await a.req('GET', '/api/v1/admin/tickets')).status, 403); assert.equal((await se.req('GET', '/api/v1/admin/tickets')).body.items.length, 1); assert.equal((await sales.req('GET', `/api/v1/tickets/${t.id}`)).status, 200); assert.equal((await sales.req('POST', `/api/v1/tickets/${t.id}/messages`, { body: 'x' })).status, 404); // read-only role
  const sf = await (await up(se, `/tickets/${t.id}/files`, PDF, 'guide.pdf')).json(); assert.equal((await se.req('POST', `/api/v1/tickets/${t.id}/messages`, { body: 'Please try another cable. Guide attached.', file_id: sf.id })).status, 201);
  assert.equal((await pool.query('SELECT status FROM tickets WHERE id=$1', [t.id])).rows[0].status, 'pending_customer'); assert.ok((await pool.query(`SELECT link FROM outbox WHERE to_email='tk-a@x.in' AND subject LIKE 'Update on%'`)).rows[0].link.endsWith('/account/#tickets'));
  assert.equal((await get(a, `/files/${sf.id}`)).status, 200); assert.equal((await get(b, `/files/${sf.id}`)).status, 404);                          // customer may download staff attachment on their own ticket only
  const cf = await (await up(a, `/tickets/${t.id}/files`, PNG, 'photo.png')).json(); assert.equal((await a.req('POST', `/api/v1/tickets/${t.id}/messages`, { body: 'Photo attached', file_id: sf.id })).status, 400); // cannot attach someone else's file
  assert.equal((await a.req('POST', `/api/v1/tickets/${t.id}/messages`, { body: 'Photo attached', file_id: cf.id })).status, 201); assert.equal((await pool.query('SELECT status FROM tickets WHERE id=$1', [t.id])).rows[0].status, 'open');
  assert.equal((await a.req('PATCH', `/api/v1/admin/tickets/${t.id}`, { status: 'closed' })).status, 403); assert.equal((await se.req('PATCH', `/api/v1/admin/tickets/${t.id}`, { status: 'closed', priority: 'high' })).status, 200);
  assert.equal((await a.req('POST', `/api/v1/tickets/${t.id}/messages`, { body: 'still there?' })).status, 409); assert.equal((await up(a, `/tickets/${t.id}/files`, PDF)).status, 409);
  for (let i = 0; i < 9; i++) assert.equal((await a.req('POST', '/api/v1/tickets', { subject: 'Another question ' + i, body: 'x' })).status, 201); assert.equal((await a.req('POST', '/api/v1/tickets', { subject: 'One too many', body: 'x' })).status, 429);
});
test('portal UI: raise a support ticket and reply to it', async () => {
  const c = new Client(app.base); await c.loginCustomer('tk-ui@x.in'); const html = (await (await fetch(app.base + '/account/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, '');
  const dom = new JSDOM(html, { url: app.base + '/account/', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) { w.fetch = async (u, o = {}) => fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: c.cookie } });
    w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); }; w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); }; Object.defineProperty(w.HTMLDialogElement.prototype, 'open', { get() { return this.hasAttribute('open'); }, configurable: true }); } });
  const d = dom.window.document, q = s => d.querySelector(s), wait = async fn => { for (let i = 0; i < 240; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } throw new Error('timeout'); };
  await wait(() => !q('#app').hidden); q('[data-tab=support]').click(); await wait(() => q('#tnew')); q('#ts').value = 'Need a quote revision'; q('#tb').value = 'Please add two more access points.'; q('#tnew').click();
  await wait(() => /SRTS-TKT-\d{6}-\d{3}/.test(q('#view').textContent)); q('[data-tkt]').click(); await wait(() => q('[data-reply]')); q('#tr').value = 'Thanks, also need installation.'; q('[data-reply]').click(); await wait(() => /Thanks, also need installation/.test(q('#dlg').textContent));
  assert.equal((await pool.query(`SELECT count(*) c FROM ticket_messages m JOIN tickets t ON t.id=m.ticket_id JOIN users u ON u.id=t.user_id WHERE u.email='tk-ui@x.in'`)).rows[0].c, 2); dom.window.close();
});
