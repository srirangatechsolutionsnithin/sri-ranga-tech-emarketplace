// Runs the real account page (HTML + basket.js + account.js) in jsdom against a scripted API. No database or browser needed.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { JSDOM } from 'jsdom';
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const wait = (ms = 30) => new Promise(r => setTimeout(r, ms));
const CAT = { 'SKU-A': { sku: 'SKU-A', name: 'Switch A', kind: 'product', brand: 'Acme' }, 'SKU-B': { sku: 'SKU-B', name: 'AP B', kind: 'product', brand: 'Acme' }, 'SV-1': { sku: 'SV-1', name: 'Install service', kind: 'service' } };

async function page({ cart, server = [], searchFail = false, rfq } = {}) {
  const dom = new JSDOM(read('account/index.html'), { url: 'https://shop.test/account/', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, calls = []; w.HTMLDialogElement.prototype.showModal = function () { this.open = true; }; w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  if (cart) w.localStorage.setItem('sr_cart', JSON.stringify(cart)); let stored = server.map(x => ({ ...x }));
  const J = (status, body) => ({ ok: status < 400, status, json: async () => body });
  w.fetch = async (url, o = {}) => {
    const m = (o.method || 'GET').toUpperCase(), p = String(url).replace('/api/v1', ''), body = o.body && typeof o.body === 'string' ? JSON.parse(o.body) : undefined; calls.push({ m, p, body });
    if (p === '/me') return J(200, { id: 'u1', email: 'c@x.in', role: 'customer', csrfToken: 'tok', billing_state: '29' });
    if (p === '/basket' && m === 'GET') return J(200, { items: stored.map(i => ({ ...i, ...CAT[i.sku], available: !!CAT[i.sku] })) });
    if (p === '/basket' && m === 'PUT') { const ok = body.items.filter(i => CAT[i.sku]), bad = body.items.filter(i => !CAT[i.sku]); stored = ok; return J(200, { items: ok.map(i => ({ ...i, ...CAT[i.sku], available: true })), rejected: bad.map(i => ({ sku: i.sku, qty: i.qty, reason: 'retired' })) }); }
    if (p.startsWith('/catalogue')) { if (searchFail) return J(500, { error: 'server_error' }); const q = new URL('https://x' + p).searchParams.get('q').toLowerCase(); return J(200, { items: Object.values(CAT).filter(c => !q || (c.name + c.sku).toLowerCase().includes(q)) }); }
    if (p === '/rfqs' && m === 'POST') return rfq ? rfq(body) : J(201, { id: 'r1', number: 'SRTS-RFQ-2026-00001' });
    return J(200, { items: [] });
  };
  w.eval(read('account/basket.js')); w.eval(read('account/account.js')); await wait(80);
  const $ = s => w.document.querySelector(s), open = async () => { w.document.querySelector('[data-tab="new"]').click(); await wait(150); };
  return { w, $, calls, open, cart: () => JSON.parse(w.localStorage.getItem('sr_cart') || '{}'), text: () => $('#view').textContent };
}

test('storefront list carries into the quote screen, validated through the API; qty change and removal persist to sr_cart', async () => {
  const t = await page({ cart: { 'SKU-A': 2, 'SV-1': 1 } }); await t.open();
  assert.match(t.text(), /Switch A/); assert.match(t.text(), /Install service/); assert.equal(t.$('[data-qty="0"]').value, '2');
  t.$('[data-qty="0"]').value = '5'; t.$('[data-qty="0"]').dispatchEvent(new t.w.Event('input', { bubbles: true })); assert.equal(t.cart()['SKU-A'], 5);
  t.$('[data-del="1"]').click(); await wait(); assert.deepEqual(t.cart(), { 'SKU-A': 5 });
  await wait(400); assert.ok(t.calls.some(c => c.m === 'PUT' && c.p === '/basket' && c.body.items.length === 1)); // server copy follows
});
test('a retired SKU is shown in a notice, kept until the customer removes it, and not sent in the RFQ', async () => {
  const t = await page({ cart: { 'SKU-A': 1, 'OLD-9': 2 } }); await t.open();
  assert.match(t.$('#bnote').textContent, /OLD-9/); assert.match(t.$('#bnote').textContent, /could not be kept/); assert.equal(t.cart()['OLD-9'], 2); // not silently discarded
  t.$('[data-dismiss-lost]').click(); await wait(); assert.equal(t.$('#bnote').querySelector('[data-bn]'), null); assert.equal(t.cart()['OLD-9'], undefined);
});
test('sign-in merge: server basket and browser list are combined, not doubled', async () => {
  const t = await page({ cart: { 'SKU-A': 2 }, server: [{ sku: 'SKU-A', qty: 2 }, { sku: 'SV-1', qty: 1 }] }); await t.open();
  assert.deepEqual(t.cart(), { 'SKU-A': 2, 'SV-1': 1 }); assert.match(t.text(), /Switch A/); assert.match(t.text(), /Install service/);
});
test('search: exact SKU, partial text and service results; an API failure is an error, never "no matches"', async () => {
  const t = await page(); await t.open(); const q = t.$('#sq');
  q.value = 'SKU-A'; q.dispatchEvent(new t.w.Event('input')); await wait(450); assert.match(t.$('#hits').textContent, /Switch A/);
  q.value = 'install'; q.dispatchEvent(new t.w.Event('input')); await wait(450); assert.match(t.$('#hits').textContent, /Install service/);
  q.value = 'zzzz'; q.dispatchEvent(new t.w.Event('input')); await wait(450); assert.match(t.$('#hits').textContent, /No products or services match/);
  const f = await page({ searchFail: true }); await f.open(); await wait(100); assert.match(f.$('#hits').textContent, /unavailable right now/); assert.doesNotMatch(f.$('#hits').textContent, /No products or services match/); assert.ok(f.$('[data-retry-search]'));
});
test('RFQ success is shown only with a server RFQ number, then ONLY the submitted lines leave the basket', async () => {
  const t = await page({ cart: { 'SKU-A': 2 } }); await t.open();
  t.w.localStorage.setItem('sr_cart', JSON.stringify({ 'SKU-A': 2, 'SKU-B': 1 })); // added in another tab while this one is open
  t.$('#dl').value = 'Bengaluru office'; t.$('#send').click(); t.$('#send').click(); await wait(200);
  assert.equal(t.calls.filter(c => c.m === 'POST' && c.p === '/rfqs').length, 1); // second click ignored
  const sent = t.calls.find(c => c.m === 'POST' && c.p === '/rfqs').body; assert.deepEqual(sent.items, [{ sku: 'SKU-A', qty: 2 }]); assert.equal(sent.delivery_location, 'Bengaluru office');
  assert.deepEqual(t.cart(), { 'SKU-B': 1 }); assert.match(t.w.document.querySelector('#toast').textContent, /SRTS-RFQ-2026-00001/);
});
test('RFQ failures and fake successes keep the basket and show an error', async () => {
  const bad = await page({ cart: { 'SKU-A': 1 }, rfq: () => ({ ok: false, status: 400, json: async () => ({ error: 'unknown_sku' }) }) }); await bad.open(); bad.$('#dl').value = 'Mysuru'; bad.$('#send').click(); await wait(200);
  assert.deepEqual(bad.cart(), { 'SKU-A': 1 }); assert.match(bad.w.document.querySelector('#toast').textContent, /no longer available/); assert.equal(bad.$('#send').disabled, false);
  const fake = await page({ cart: { 'SKU-A': 1 }, rfq: () => ({ ok: true, status: 201, json: async () => ({}) }) }); await fake.open(); fake.$('#dl').value = 'Mysuru'; fake.$('#send').click(); await wait(200);
  assert.deepEqual(fake.cart(), { 'SKU-A': 1 }); assert.doesNotMatch(fake.w.document.querySelector('#toast').textContent, /sent/i);
  const down = await page({ cart: { 'SKU-A': 1 }, rfq: () => { throw new TypeError('Failed to fetch'); } }); await down.open(); down.$('#dl').value = 'Mysuru'; down.$('#send').click(); await wait(200);
  assert.deepEqual(down.cart(), { 'SKU-A': 1 }); assert.match(down.w.document.querySelector('#toast').textContent, /Network problem/);
});
test('another tab changing sr_cart updates the open quote screen; planning estimate lands in editable notes', async () => {
  const t = await page({ cart: { 'SKU-A': 1 } }); await t.open();
  t.w.localStorage.setItem('sr_cart', JSON.stringify({ 'SKU-A': 1, 'SKU-B': 3 })); t.w.dispatchEvent(new t.w.StorageEvent('storage', { key: 'sr_cart' })); await wait(500); assert.match(t.text(), /AP B/);
  const p = await page(); p.w.localStorage.setItem('sr_plan', JSON.stringify({ text: 'Wireless planning assistant: About 6 access points.' })); await p.open();
  assert.match(p.$('#nt').value, /Preliminary planning estimate \(not a confirmed specification\): Wireless planning assistant: About 6 access points\./);
});
test('empty catalogue is explained (not a bare "no matches"); a no-match search offers "Show all items" and it works', async () => {
  const w0 = await page(); const orig = w0.w.fetch; w0.w.fetch = async (u, o) => String(u).includes('/catalogue') ? { ok: true, status: 200, json: async () => ({ items: [] }) } : orig(u, o); await w0.open(); await wait(100);
  assert.match(w0.$('#hits').textContent, /catalogue is not available to browse right now/); assert.doesNotMatch(w0.$('#hits').textContent, /No products or services match/);
  const t = await page(); await t.open(); const q = t.$('#sq'); q.value = 'zzzz'; q.dispatchEvent(new t.w.Event('input')); await wait(450); assert.ok(t.$('[data-browse-all]'));
  t.$('[data-browse-all]').click(); await wait(200); assert.equal(q.value, ''); assert.match(t.$('#hits').textContent, /Switch A/);
});
test('account search asks for up to 12 results so partial matches give a list to choose from', async () => {
  const t = await page(); await t.open(); await wait(100); assert.ok(t.calls.some(c => c.p.startsWith('/catalogue?limit=12&q=')));
});
test('quote screen is a two-panel workspace: the list (with live count) sits beside search, and list rows can reflow on phones', async () => {
  const t = await page({ cart: { 'SKU-A': 2, 'SV-1': 1 } }); await t.open(); await wait(100);
  assert.ok(t.$('.qwork .qfind #hits')); assert.ok(t.$('.qwork .qlist #sel')); assert.match(t.$('#lc').textContent, /\(2 items\)/); assert.ok(t.$('#sel table.sel-table')); assert.ok(t.$('.qlist #bnote'));
});
test('dashboard shows real data: saved list, awaiting decision, recent requests, open tickets, quick actions', async () => {
  const t = await page({ cart: { 'SKU-A': 1, 'SV-1': 1 } }); const orig = t.w.fetch; const J = b => ({ ok: true, status: 200, json: async () => b });
  t.w.fetch = async (u, o) => { const p = String(u).replace('/api/v1', ''); if (p === '/rfqs') return J({ items: [{ id: 'r9', number: 'SRTS-RFQ-2026-00009', status: 'submitted', created_at: '2026-11-20T10:00:00Z' }] }); if (p === '/quotations') return J({ items: [{ id: 'q1', number: 'SRTS-QUO-1', status: 'sent', total_paise: 1180000, valid_until: '2026-12-31' }, { id: 'q2', number: 'SRTS-QUO-2', status: 'accepted', total_paise: 5, valid_until: '2026-12-31' }] }); if (p === '/tickets') return J({ items: [{ id: 't1', status: 'open' }, { id: 't2', status: 'closed' }, { id: 't3', status: 'pending_customer' }] }); return orig(u, o); };
  t.w.document.querySelector('[data-tab="home"]').click(); await wait(200); const v = t.$('#view').textContent;
  assert.match(v, /2 items are saved from the shop/); assert.match(v, /SRTS-RFQ-2026-00009/); assert.match(v, /SRTS-QUO-1/); assert.doesNotMatch(v, /SRTS-QUO-2/); // only quotations awaiting a decision
  const tiles = [...t.w.document.querySelectorAll('.tile')].map(x => x.textContent); assert.ok(tiles.some(x => /^2Open support tickets/.test(x))); assert.ok(t.$('[data-rfq="r9"]')); assert.ok(t.$('[data-quote="q1"]')); assert.ok(t.$('[data-tab="support"]'));
});
