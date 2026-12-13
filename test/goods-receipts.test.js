// Goods receipt notes: flexible receipts (partial, over, short, standalone, free-text), accepted vs rejected, stock effect, warnings, void, access, and the admin screen.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000'; process.env.API_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js'); const { JSDOM } = await import('jsdom');
let app, om, fin, aud, eng, cust, anon; const P = '/api/v1/admin/goods-receipts';
before(async () => { app = await boot(); om = new Client(app.base); fin = new Client(app.base); aud = new Client(app.base); eng = new Client(app.base); cust = new Client(app.base); anon = new Client(app.base);
  await om.loginStaff('gr-o@sri.in', 'order_manager'); await fin.loginStaff('gr-f@sri.in', 'finance_manager'); await aud.loginStaff('gr-a@sri.in', 'auditor'); await eng.loginStaff('gr-e@sri.in', 'support_engineer'); await cust.loginCustomer('gr-c@x.in', 'GR Co'); });
after(async () => { await app.close(); });
const skus = async () => (await pool.query(`SELECT sku FROM products WHERE kind='product' AND active AND list_price_paise IS NOT NULL ORDER BY sku LIMIT 3`)).rows.map(r => r.sku);
const onHand = async s => (await pool.query('SELECT coalesce((SELECT on_hand FROM product_stock WHERE sku=$1),0)::int n', [s])).rows[0].n;
const vendor = async n => (await pool.query(`INSERT INTO vendors(name,kind,status) VALUES($1,'vendor','active') RETURNING id`, [n])).rows[0].id;
// an order for two products, and one procurement row against it
async function order(tag, lines, vendorId) {
  const qm = new Client(app.base); await qm.loginStaff(`gr-q-${tag}@sri.in`, 'quotation_manager'); const c = new Client(app.base); await c.loginCustomer(`gr-c-${tag}@x.in`, `GR ${tag}`);
  const rfq = (await c.req('POST', '/api/v1/rfqs', { items: lines.map(([sku, qty]) => ({ sku, qty })), delivery_location: 'Bengaluru', place_of_supply: '29' })).body;
  const q = (await qm.req('POST', `/api/v1/admin/rfqs/${rfq.id}/quotations`, { lines: lines.map(([sku, qty]) => ({ sku, qty, unit_price_paise: 100000 })) })).body; await qm.req('POST', `/api/v1/admin/quotations/${q.id}/send`); await c.req('POST', `/api/v1/quotations/${q.id}/respond`, { decision: 'accept' });
  const oid = (await pool.query('SELECT id FROM orders WHERE quotation_id=$1', [q.id])).rows[0].id; const p = await om.req('POST', `/api/v1/admin/orders/${oid}/procurement`, { vendor_id: vendorId, po_reference: `PO-${tag}`, supplier_sku: 'SUP-1' }); assert.equal(p.status, 201, JSON.stringify(p.body));
  return { oid, pid: p.body.id };
}

test('access: read roles list and open receipts, only order manager and super admin can record or void; customers and anonymous cannot do anything', async () => {
  for (const c of [om, fin, aud]) assert.equal((await c.req('GET', P)).status, 200); for (const c of [eng, cust]) assert.equal((await c.req('GET', P)).status, 403); assert.equal((await anon.req('GET', P)).status, 401);
  const body = { lines: [{ description: 'x', qty_accepted: 1 }] };
  for (const c of [fin, aud, eng, cust]) assert.equal((await c.req('POST', P, body)).status, 403); assert.equal((await anon.req('POST', P, body)).status, 401);
  for (const c of [fin, aud, eng, cust]) assert.equal((await c.req('POST', `${P}/00000000-0000-0000-0000-000000000000/void`, { reason: 'nope nope' })).status, 403);
  for (const c of [fin, aud]) assert.equal((await c.req('GET', `${P}/form`)).status, 200); assert.equal((await eng.req('GET', `${P}/form`)).status, 403);
});

test('against a purchase: partial receipt adds only accepted units to stock, then the rest completes it and marks the purchase received', async () => {
  const [a, b] = await skus(), v = await vendor('GR Supplier A'), { oid, pid } = await order('p1', [[a, 5], [b, 2]], v), a0 = await onHand(a), b0 = await onHand(b);
  const f1 = (await om.req('GET', `${P}/form`)).body, pr = f1.procurements.find(x => x.id === pid); assert.ok(pr, 'open purchase offered'); assert.equal(pr.vendor_name, 'GR Supplier A'); assert.deepEqual(pr.items.map(i => [i.sku, i.ordered, i.accepted]).sort(), [[a, 5, 0], [b, 2, 0]].sort());
  assert.ok(f1.vendors.some(x => x.id === v) && f1.products.some(x => x.sku === a) && /^\d{4}-\d{2}-\d{2}$/.test(f1.today));
  const r1 = await om.req('POST', P, { procurement_id: pid, delivery_note: 'DC-100', lines: [{ sku: a, qty_accepted: 3, qty_rejected: 1, serial_numbers: 'S1, S2, S3' }, { sku: b, qty_accepted: 2 }] }); assert.equal(r1.status, 201, JSON.stringify(r1.body));
  assert.match(r1.body.number, /^SRTS-GRN-\d{4}-\d{5}$/); assert.deepEqual(r1.body.warnings, []);
  assert.equal(await onHand(a), a0 + 3, 'rejected units are not added'); assert.equal(await onHand(b), b0 + 2);
  const mv = (await pool.query(`SELECT reason, delta, note, order_id, receipt_id FROM stock_movements WHERE receipt_id=$1 AND sku=$2`, [r1.body.id, a])).rows[0]; assert.deepEqual([mv.reason, mv.delta, mv.order_id], ['receipt', 3, oid]); assert.match(mv.note, new RegExp(r1.body.number + '.*DC-100'));
  assert.equal((await pool.query('SELECT status FROM order_procurement WHERE id=$1', [pid])).rows[0].status, 'pending', 'a partial receipt does not mark the purchase received');
  const pr2 = (await om.req('GET', `${P}/form`)).body.procurements.find(x => x.id === pid); assert.equal(pr2.items.find(i => i.sku === a).accepted, 3, 'the form shows what has already arrived');
  const r2 = await om.req('POST', P, { procurement_id: pid, mark_procurement_received: true, received_on: '2026-01-15', lines: [{ sku: a, qty_accepted: 2 }] }); assert.equal(r2.status, 201); assert.match(r2.body.number, /^SRTS-GRN-2026-/);
  const pc = (await pool.query(`SELECT status, received_on::text d FROM order_procurement WHERE id=$1`, [pid])).rows[0]; assert.deepEqual([pc.status, pc.d], ['received', '2026-01-15']);
  assert.equal((await om.req('GET', `${P}/form`)).body.procurements.some(x => x.id === pid), false, 'a received purchase is no longer offered');
  const d = (await fin.req('GET', `${P}/${r1.body.id}`)).body; assert.equal(d.lines.length, 2); assert.equal(d.lines.find(l => l.sku === a).serial_numbers, 'S1, S2, S3'); assert.equal(d.accepted, 5); assert.equal(d.rejected, 1); assert.equal(d.stock_movements.length, 2); assert.equal(d.quotation_number.length > 3, true); assert.equal(d.po_reference, 'PO-p1');
});

test('flexible: over-receipt and unexpected items are allowed with warnings; standalone and free-text receipts work', async () => {
  const [a, b, c] = await skus(), v = await vendor('GR Supplier B'), { pid } = await order('p2', [[a, 2]], v), a0 = await onHand(a), c0 = await onHand(c);
  const r = await om.req('POST', P, { procurement_id: pid, lines: [{ sku: a, qty_accepted: 4 }, { sku: c, qty_accepted: 1 }] }); assert.equal(r.status, 201);
  assert.deepEqual(r.body.warnings.sort((x, y) => x.sku.localeCompare(y.sku)), [{ sku: a, type: 'over', ordered: 2, received_total: 4 }, { sku: c, type: 'unexpected' }].sort((x, y) => x.sku.localeCompare(y.sku)));
  assert.equal(await onHand(a), a0 + 4, 'nothing is blocked'); assert.equal(await onHand(c), c0 + 1);
  const b0 = await onHand(b), s = await om.req('POST', P, { vendor_id: await vendor('GR Supplier C'), delivery_note: 'INV-9', note: 'bought for stock', lines: [{ sku: b, qty_accepted: 10 }, { description: 'Patch cord 2m (not in catalogue)', qty_accepted: 50, note: 'box of 50' }] });
  assert.equal(s.status, 201); assert.deepEqual(s.body.warnings, []); assert.equal(await onHand(b), b0 + 10); const d = (await om.req('GET', `${P}/${s.body.id}`)).body; assert.equal(d.quotation_number, null); assert.equal(d.procurement_id, null); assert.equal(d.lines.find(l => !l.sku).description, 'Patch cord 2m (not in catalogue)');
  assert.equal(d.stock_movements.length, 1, 'only the catalogue item moved stock');
  const rej = await om.req('POST', P, { lines: [{ sku: b, qty_accepted: 0, qty_rejected: 4, note: 'damaged in transit' }] }); assert.equal(rej.status, 201); assert.equal(await onHand(b), b0 + 10, 'a fully rejected line adds nothing'); assert.equal((await om.req('GET', `${P}/${rej.body.id}`)).body.stock_movements.length, 0);
});

test('validation', async () => {
  const [a] = await skus(), v = await vendor('GR Supplier D'), { pid } = await order('p3', [[a, 1]], v), ok = { description: 'thing', qty_accepted: 1 };
  const bad = async (body, code, err) => { const r = await om.req('POST', P, body); assert.equal(r.status, code, JSON.stringify(body) + JSON.stringify(r.body)); if (err) assert.equal(r.body.error, err); return r; };
  await bad({ lines: [] }, 400); await bad({}, 400); await bad({ lines: [{ qty_accepted: 1 }] }, 400); await bad({ lines: [{ description: 'x', qty_accepted: 0 }] }, 400); await bad({ lines: [{ description: 'x', qty_accepted: -1 }] }, 400); await bad({ lines: [{ description: 'x', qty_accepted: 1.5 }] }, 400); await bad({ lines: [{ ...ok, extra: 1 }] }, 400); await bad({ lines: [ok], extra: 1 }, 400);
  await bad({ lines: Array.from({ length: 51 }, () => ok) }, 400); await bad({ lines: [ok], received_on: '2999-01-01' }, 400, 'future_date'); await bad({ lines: [ok], received_on: 'yesterday' }, 400);
  const u = await bad({ lines: [{ sku: 'NO-SUCH-SKU', qty_accepted: 1 }] }, 400, 'unknown_sku'); assert.deepEqual(u.body.detail, 'NO-SUCH-SKU');
  await bad({ lines: [ok], procurement_id: '00000000-0000-0000-0000-000000000000' }, 400, 'unknown_procurement'); await bad({ lines: [ok], vendor_id: '00000000-0000-0000-0000-000000000000' }, 400, 'unknown_vendor'); await bad({ lines: [ok], procurement_id: 'nope' }, 400);
  await pool.query(`UPDATE order_procurement SET status='cancelled' WHERE id=$1`, [pid]); await bad({ lines: [ok], procurement_id: pid }, 409, 'procurement_cancelled');
  assert.equal((await om.req('GET', `${P}/not-an-id`)).status, 404); assert.equal((await om.req('GET', `${P}/00000000-0000-0000-0000-000000000000`)).status, 404);
  assert.equal((await pool.query(`SELECT count(*)::int n FROM goods_receipts WHERE note IS NULL AND delivery_note IS NULL AND vendor_id IS NULL AND procurement_id IS NULL AND created_by=(SELECT id FROM users WHERE email='gr-o@sri.in') AND number LIKE '%NOPE%'`)).rows[0].n, 0);
});

test('void: takes the accepted units back out of stock, keeps the record, and refuses when the units have already gone', async () => {
  const [a] = await skus(), a0 = await onHand(a), r = await om.req('POST', P, { delivery_note: 'VOID-1', lines: [{ sku: a, qty_accepted: 6, qty_rejected: 2 }, { description: 'Free text item', qty_accepted: 3 }] }); assert.equal(r.status, 201); assert.equal(await onHand(a), a0 + 6);
  assert.equal((await om.req('POST', `${P}/${r.body.id}/void`, {})).status, 400, 'a reason is required'); assert.equal((await om.req('POST', `${P}/${r.body.id}/void`, { reason: 'ab' })).status, 400);
  assert.equal((await om.req('POST', `${P}/${r.body.id}/void`, { reason: 'Wrong delivery recorded' })).status, 200); assert.equal(await onHand(a), a0, 'accepted units taken back; rejected were never added');
  const d = (await om.req('GET', `${P}/${r.body.id}`)).body; assert.equal(d.status, 'voided'); assert.equal(d.lines.length, 2, 'the record is kept'); assert.deepEqual(d.stock_movements.map(m => m.delta), [6, -6]); assert.equal(d.stock_movements[1].reason, 'adjustment');
  assert.equal((await om.req('POST', `${P}/${r.body.id}/void`, { reason: 'again again' })).status, 409);
  const keep = await om.req('POST', P, { lines: [{ sku: a, qty_accepted: 4 }] }); assert.equal(await onHand(a), a0 + 4);
  assert.equal((await om.req('POST', `/api/v1/admin/stock/${a}/movements`, { reason: 'issue', qty: await onHand(a) - 1 })).status, 201); // most of it has been used
  const v = await om.req('POST', `${P}/${keep.body.id}/void`, { reason: 'late mistake' }); assert.equal(v.status, 409); assert.equal(v.body.error, 'insufficient_stock'); assert.equal(v.body.detail, a);
  assert.equal((await om.req('GET', `${P}/${keep.body.id}`)).body.status, 'posted', 'nothing changed when the void was refused'); assert.equal(await onHand(a), 1);
});

test('list: filters by status, supplier and search (number, delivery note, PO, SKU, description); newest first', async () => {
  const [a] = await skus(), v = await vendor('GR Supplier Search'), mk = async (b) => (await om.req('POST', P, b)).body;
  const r1 = await mk({ vendor_id: v, delivery_note: 'SRCH-ALPHA', lines: [{ sku: a, qty_accepted: 1 }] }), r2 = await mk({ vendor_id: v, delivery_note: 'SRCH-BETA', lines: [{ description: 'Unique-widget-zz', qty_accepted: 1 }] });
  await om.req('POST', `${P}/${r2.id}/void`, { reason: 'test void' }); const ids = async q => (await fin.req('GET', `${P}${q}`)).body.items.map(i => i.id);
  assert.deepEqual((await ids(`?vendor_id=${v}`)), [r2.id, r1.id], 'newest first'); assert.deepEqual(await ids(`?vendor_id=${v}&status=voided`), [r2.id]); assert.deepEqual(await ids(`?vendor_id=${v}&status=posted`), [r1.id]);
  assert.deepEqual(await ids('?q=SRCH-ALPHA'), [r1.id]); assert.deepEqual(await ids(`?q=${r2.number}`), [r2.id]); assert.deepEqual(await ids('?q=unique-widget'), [r2.id]); assert.ok((await ids(`?q=${encodeURIComponent(a)}`)).includes(r1.id)); assert.deepEqual(await ids('?q=%25'), [], 'wildcards are literal');
  assert.equal((await fin.req('GET', `${P}?status=bogus`)).status, 400); assert.equal((await fin.req('GET', `${P}?x=1`)).status, 400);
  const row = (await fin.req('GET', `${P}?q=SRCH-ALPHA`)).body.items[0]; assert.equal(row.vendor_name, 'GR Supplier Search'); assert.equal(row.accepted, 1); assert.equal(row.line_count, 1);
});

test('admin screen: record a receipt from an order (lines pre-filled), see it listed, open it and void it', async () => {
  const [a, b] = await skus(), v = await vendor('GR Supplier UI'), { pid } = await order('ui', [[a, 4], [b, 1]], v), a0 = await onHand(a), ui = new Client(app.base); await ui.loginStaff('gr-ui@sri.in', 'order_manager');
  const calls = [], html = (await (await fetch(app.base + '/admin/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, '');
  const dom = new JSDOM(html, { url: app.base + '/admin/', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.fetch = async (u, o = {}) => { const r = await fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: ui.cookie } }); calls.push(`${o.method || 'GET'} ${u} ${r.status}`); return r; }; w.scrollTo = () => {}; w.HTMLDialogElement.prototype.showModal = function () { this.open = true; }; w.HTMLDialogElement.prototype.close = function () { this.open = false; }; } });
  try {
    const d = dom.window.document, wait = async fn => { for (let i = 0; i < 240; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } throw new Error('timeout'); }, set = (el, val) => { el.value = val; el.dispatchEvent(new dom.window.Event('change', { bubbles: true })); };
    await wait(() => !d.querySelector('#app').hidden); await wait(() => d.querySelector('[data-tab=receipts]')); d.querySelector('[data-tab=receipts]').click();
    await wait(() => d.querySelector('[data-gr=new]')); assert.match(d.querySelector('#view').textContent, /Goods receipts/); d.querySelector('[data-gr=new]').click();
    await wait(() => d.querySelector('#gr-p')); set(d.querySelector('#gr-p'), pid); assert.equal(d.querySelectorAll('.gr-line').length, 2, 'one line per ordered product'); assert.match(d.querySelector('#gr-hint').textContent, new RegExp(`4 × ${a}`)); assert.equal(d.querySelector('#gr-mk').checked, true);
    const line = [...d.querySelectorAll('.gr-line')].find(r => r.querySelector('.gr-sku').value === a); assert.equal(line.querySelector('.gr-ok').value, '4', 'pre-filled with what is still to come'); line.querySelector('.gr-ok').value = '3'; line.querySelector('.gr-rej').value = '1';
    const other = [...d.querySelectorAll('.gr-line')].find(r => r !== line); other.querySelector('.gr-ok').value = ''; // that item did not arrive: left out
    d.querySelector('#gr-dn').value = 'UI-DC-1'; d.querySelector('#gr-mk').checked = false; d.querySelector('#gr-f').dispatchEvent(new dom.window.Event('submit', { cancelable: true, bubbles: true }));
    await wait(() => /UI-DC-1/.test(d.querySelector('#view').textContent)).catch(() => { throw new Error('receipt not listed; calls=' + calls.slice(-4).join(', ') + ' toast=' + (d.querySelector('#toast')?.textContent || d.body.textContent.match(/Receipt[^.]*\./)?.[0] || '')); }); assert.match(d.querySelector('#view').textContent, /SRTS-GRN-\d{4}-\d{5}/); assert.equal(await onHand(a), a0 + 3);
    d.querySelector('[data-gr=view]').click(); await wait(() => d.querySelector('[data-gr=void]')); assert.match(d.querySelector('#dlg').textContent, /UI-DC-1/, 'the newest receipt is first'); assert.match(d.querySelector('#dlg').textContent, /Accepted/);
    d.querySelector('[data-gr=void]').click(); assert.equal(await onHand(a), a0 + 3, 'a reason is needed first'); d.querySelector('#gr-vr').value = 'entered by mistake'; d.querySelector('[data-gr=void]').click();
    await wait(() => /voided/.test(d.querySelector('#view').textContent)); for (let i = 0; i < 40 && (await onHand(a)) !== a0; i++) await new Promise(r => setTimeout(r, 50)); assert.equal(await onHand(a), a0);
  } finally { dom.window.close(); }
});
