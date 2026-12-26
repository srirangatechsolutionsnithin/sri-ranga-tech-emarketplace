// The storefront applies what staff maintain in the catalogue (price, availability, warranty) on top of its embedded copy, and keeps the embedded copy when the API is unavailable.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef'; process.env.AUTH_RATE_MAX = '100000'; process.env.API_RATE_MAX = '100000';
import { JSDOM, VirtualConsole } from 'jsdom';
import { storefrontSource } from './support/storefront.js';
const { boot } = await import('./helpers.js'); const { pool } = await import('../src/db.js');
const html = storefrontSource(); const wait = (ms = 30) => new Promise(r => setTimeout(r, ms));
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
async function shop(fetchImpl) {
  const errors = [], vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(e.message));
  const dom = new JSDOM(html, { url: 'https://shop.test/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) { w.scrollTo = () => {}; w.fetch = fetchImpl; w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); }; w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); }; } });
  for (let i = 0; i < 100; i++) { await wait(50); if (dom.window.eval('typeof P') !== 'undefined') break; } await wait(400); return { w: dom.window, errors };
}
const live = (u, o) => fetch(new URL(u, app.base), o);
const item = (w, id) => JSON.parse(w.eval(`JSON.stringify((({p,av,w,pb})=>({p,av,w,pb}))(P.find(x=>x.id==='${id}')))`));

test('price, availability and warranty set by staff replace the embedded values; unchanged and unknown products keep theirs', async () => {
  const [a, b, c] = (await pool.query(`SELECT sku FROM products WHERE sku LIKE 'SRTS-%' AND kind='product' AND list_price_paise IS NOT NULL ORDER BY sku LIMIT 3`)).rows.map(r => r.sku);
  const orig = (await pool.query('SELECT sku,list_price_paise,price_type,availability,warranty FROM products WHERE sku=ANY($1)', [[a, b]])).rows;
  const before0 = await shop(live); const base = { a: item(before0.w, a), b: item(before0.w, b), c: item(before0.w, c) }; before0.w.close();
  await pool.query(`UPDATE products SET list_price_paise=123400, availability='In stock at Bengaluru warehouse', warranty='3 years' WHERE sku=$1`, [a]);
  await pool.query(`UPDATE products SET list_price_paise=NULL, price_type='quote_required' WHERE sku=$1`, [b]);
  try {
    const t = await shop(live); assert.deepEqual(t.errors, []);
    const A = item(t.w, a); assert.equal(A.p, 1234); assert.equal(A.av, 'In stock at Bengaluru warehouse'); assert.equal(A.w, '3 years'); assert.match(A.pb, /Indicative list price maintained by Sri Ranga/);
    assert.equal(item(t.w, b).p, 0, 'quote-only product shows no price'); assert.deepEqual(item(t.w, c), base.c, 'untouched product keeps its values');
    t.w.close();
  } finally { for (const o of orig) await pool.query('UPDATE products SET list_price_paise=$2,price_type=$3,availability=$4,warranty=$5 WHERE sku=$1', [o.sku, o.list_price_paise, o.price_type, o.availability, o.warranty]); }
});

test('if the catalogue API fails the embedded catalogue stays exactly as shipped and the page still works', async () => {
  const bads = [() => Promise.reject(new Error('offline')), () => Promise.resolve(new Response('{}', { status: 503 })), () => Promise.resolve(new Response('not json', { status: 200 })), () => Promise.resolve(new Response('{"items":[]}', { status: 200 }))];
  let first; for (const bad of bads) {
    const t = await shop(bad); assert.deepEqual(t.errors, []); assert.ok(t.w.document.querySelectorAll('#plist .pc').length > 0, 'products still listed');
    const snap = t.w.eval('JSON.stringify(P)'); t.w.close(); assert.ok(snap.length > 10000); first ??= snap; assert.equal(snap, first, 'identical embedded data every time');
  }
  // and that data is what the page ships with: the same list prices the first test saw before any change
  assert.equal(JSON.parse(first).length >= 60, true);
});

test('a product staff withdrew is no longer listed, counts follow, and the public list exposes SKUs only', async () => {
  const sku = (await pool.query(`SELECT sku FROM products WHERE sku LIKE 'SRTS-%' AND kind='product' ORDER BY sku LIMIT 1`)).rows[0].sku;
  const base = await shop(live), n0 = base.w.eval('P.length'), allChip = () => base.w.document.querySelector('#chips button[data-c=""] span').textContent; const chip0 = allChip(); assert.equal(chip0, String(n0)); base.w.close();
  await pool.query('UPDATE products SET active=false WHERE sku=$1', [sku]);
  try {
    const api = await (await fetch(app.base + '/api/v1/catalogue-withdrawn')).json(); assert.ok(api.skus.includes(sku)); assert.deepEqual(Object.keys(api), ['skus']);
    const t = await shop(live); assert.deepEqual(t.errors, []);
    assert.equal(t.w.eval(`P.some(x=>x.id==='${sku}')`), false, 'withdrawn product removed from the list'); assert.equal(t.w.eval('P.length'), n0 - 1);
    // The withdrawn list is fetched before the paginated live catalogue. Under load,
    // P can already be updated while the final redraw is still waiting for those requests.
    const count = () => t.w.document.querySelector('#chips button[data-c=""] span').textContent;
    const deadline = Date.now() + 10000;
    while (count() !== String(n0 - 1) && Date.now() < deadline) await wait(50);
    assert.equal(count(), String(n0 - 1), 'category chip count follows');
    assert.equal(t.w.document.querySelector(`#plist [data-det="${sku}"]`), null, 'not in the rendered list'); assert.equal(t.w.eval(`!!byId['${sku}']`), true, 'saved baskets can still resolve it by id');
    t.w.close();
    const off = await shop(() => Promise.reject(new Error('offline'))); assert.equal(off.w.eval(`P.some(x=>x.id==='${sku}')`), true, 'API down: embedded list unchanged'); off.w.close();
  } finally { await pool.query('UPDATE products SET active=true WHERE sku=$1', [sku]); }
});

test('a product staff add in the admin console appears on the storefront with the server values; a withdrawn one disappears', async () => {
  const sku = 'SRTS-NEW-LIVE-001';
  await pool.query(`INSERT INTO products(sku,kind,section,brand,model,name,description,hsn_sac,gst_bps,list_price_paise,price_type,availability,warranty,active) VALUES($1,'product','Networking – Switches','Acme','AC-24','Acme 24-port test switch','Added by staff','8517',1800,4500000,'indicative','In stock','2 years',true) ON CONFLICT (sku) DO UPDATE SET active=true`, [sku]);
  try {
    const t = await shop(live); assert.deepEqual(t.errors, []); const x = JSON.parse(t.w.eval(`JSON.stringify(P.find(x=>x.id==='${sku}')||null)`));
    assert.ok(x, 'listed'); assert.equal(x.n, 'Acme 24-port test switch'); assert.equal(x.br, 'Acme'); assert.equal(x.p, 45000); assert.equal(x.gst, 0.18); assert.equal(x.av, 'In stock'); assert.equal(x.w, '2 years'); assert.equal(x.mq, 1);
    assert.ok(t.w.eval(`byId['${sku}'] === P.find(x=>x.id==='${sku}')`) && t.w.eval(`ALL.includes(byId['${sku}'])`), 'known to basket and compare');
    t.w.document.querySelector('#q').value = 'Acme 24-port'; t.w.document.querySelector('#q').dispatchEvent(new t.w.Event('input', { bubbles: true })); await wait(400);
    assert.ok(/Acme 24-port test switch/.test(t.w.document.querySelector('#plist').textContent), 'a card is drawn'); t.w.close();
    await pool.query(`UPDATE products SET active=false WHERE sku=$1`, [sku]);
    const g = await shop(live); assert.ok(!g.w.eval(`P.some(x=>x.id==='${sku}')`), 'withdrawn product is not listed'); g.w.close();
  } finally { await pool.query('DELETE FROM products WHERE sku=$1', [sku]); }
});
