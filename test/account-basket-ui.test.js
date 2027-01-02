// Runs the real account page (HTML + basket.js + account.js) in jsdom against a scripted API. No database or browser needed.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { JSDOM } from 'jsdom';
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const wait = (ms = 30) => new Promise(r => setTimeout(r, ms));
const CAT = { 'SKU-A': { sku: 'SKU-A', name: 'Switch A', kind: 'product', brand: 'Acme' }, 'SKU-B': { sku: 'SKU-B', name: 'AP B', kind: 'product', brand: 'Acme' }, 'SV-1': { sku: 'SV-1', name: 'Install service', kind: 'service' } };

// The account basket lives on the server (PUT /basket with a revision). localStorage `sr_cart` is only the GUEST basket of this device:
// it is never merged silently, the customer imports it with a button and a confirmation.
async function page({ guest, server = [], workspace = {}, searchFail = false, rfq } = {}) {
  const dom = new JSDOM(read('account/index.html'), { url: 'https://shop.test/account/', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, calls = []; w.HTMLDialogElement.prototype.showModal = function () { this.open = true; }; w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  w.confirm = () => true; // the import prompts are answered "yes"; jsdom does not implement confirm()
  if (guest) w.localStorage.setItem('sr_cart', JSON.stringify(guest)); let stored = server.map(x => ({ ...x })), rev = 0, ws = { ...workspace };
  const J = (status, body) => ({ ok: status < 400, status, json: async () => body });
  w.fetch = async (url, o = {}) => {
    const m = (o.method || 'GET').toUpperCase(), p = String(url).replace('/api/v1', ''), body = o.body && typeof o.body === 'string' ? JSON.parse(o.body) : undefined; calls.push({ m, p, body });
    if (p === '/me') return J(200, { id: 'u1', email: 'c@x.in', role: 'customer', csrfToken: 'tok', billing_state: '29' });
    if (p === '/me/workspace' && m === 'GET') return J(200, ws);
    if (p.startsWith('/me/workspace/') && m === 'PUT') { const k = p.split('/').pop(); ws[k] = { value: body.value, revision: (body.revision ?? 0) + 1 }; return J(200, ws[k]); }
    if (p === '/basket' && m === 'GET') return J(200, { items: stored.map(i => ({ ...i, ...CAT[i.sku], available: !!CAT[i.sku] })), revision: rev });
    if (p === '/basket' && m === 'PUT') {
      if (body.revision !== rev) return J(409, { error: 'workspace_conflict' }); // the page must send the revision it loaded
      const ok = body.items.filter(i => CAT[i.sku]), bad = body.items.filter(i => !CAT[i.sku]); stored = ok.map(i => ({ sku: i.sku, qty: i.qty })); rev++;
      return J(200, { items: ok.map(i => ({ ...i, ...CAT[i.sku], available: true })), rejected: bad.map(i => ({ sku: i.sku, qty: i.qty, reason: 'retired' })), revision: rev });
    }
    if (p.startsWith('/catalogue')) { if (searchFail) return J(500, { error: 'server_error' }); const q = new URL('https://x' + p).searchParams.get('q').toLowerCase(); return J(200, { items: Object.values(CAT).filter(c => !q || (c.name + c.sku).toLowerCase().includes(q)) }); }
    if (p === '/rfqs' && m === 'POST') return rfq ? rfq(body) : J(201, { id: 'r1', number: 'SRTS-RFQ-2026-00001' });
    return J(200, { items: [] });
  };
  w.eval(read('assets/store/page-routes.js')); w.eval(read('account/basket.js')); w.eval(read('account/account.js')); await wait(80);
  const $ = s => w.document.querySelector(s), open = async () => { w.document.querySelector('[data-tab="new"]').click(); await wait(150); };
  const map = list => Object.fromEntries(list.map(i => [i.sku, i.qty]));
  return { w, $, calls, open, server: () => map(stored), guest: () => JSON.parse(w.localStorage.getItem('sr_cart') || '{}'), text: () => $('#view').textContent };
}

test('account list carries into the quote screen, validated through the API; qty change and removal are saved to the account', async () => {
  const t = await page({ server: [{ sku: 'SKU-A', qty: 2 }, { sku: 'SV-1', qty: 1 }] }); await t.open();
  assert.match(t.text(), /Switch A/); assert.match(t.text(), /Install service/); assert.equal(t.$('[data-qty="0"]').value, '2');
  t.$('[data-qty="0"]').value = '5'; t.$('[data-qty="0"]').dispatchEvent(new t.w.Event('input', { bubbles: true })); await wait(300); assert.deepEqual(t.server(), { 'SKU-A': 5, 'SV-1': 1 });
  t.$('[data-del="1"]').click(); await wait(300); assert.deepEqual(t.server(), { 'SKU-A': 5 });
  assert.ok(t.calls.filter(c => c.m === 'PUT' && c.p === '/basket').every(c => typeof c.body.revision === 'number')); // every save names the revision it is based on
  assert.deepEqual(t.guest(), {}); // the account page does not write the guest basket
});
test('a retired SKU is shown in a notice, kept until the customer removes it, and not sent in the RFQ', async () => {
  const t = await page({ server: [{ sku: 'SKU-A', qty: 1 }, { sku: 'OLD-9', qty: 2 }] }); await t.open();
  assert.match(t.$('#bnote').textContent, /OLD-9/); assert.match(t.$('#bnote').textContent, /could not be kept/); assert.equal(t.server()['OLD-9'], 2); // not silently discarded
  t.$('[data-dismiss-lost]').click(); await wait(300); assert.equal(t.$('#bnote').querySelector('[data-bn]'), null); assert.equal(t.server()['OLD-9'], undefined); assert.equal(t.server()['SKU-A'], 1);
});
test('guest basket is offered, never merged silently; importing combines it with the account basket without doubling', async () => {
  const t = await page({ guest: { 'SKU-A': 2 }, server: [{ sku: 'SKU-A', qty: 2 }, { sku: 'SV-1', qty: 1 }] }); await t.open();
  assert.match(t.text(), /Switch A/); assert.match(t.text(), /Install service/); assert.ok(t.$('[data-import-basket]'), 'the import button is offered');
  assert.deepEqual(t.server(), { 'SKU-A': 2, 'SV-1': 1 }); assert.deepEqual(t.guest(), { 'SKU-A': 2 }); // nothing changed yet
  t.$('[data-import-basket]').click(); await wait(400);
  assert.deepEqual(t.server(), { 'SKU-A': 2, 'SV-1': 1 }); assert.deepEqual(t.guest(), {}); assert.equal(t.$('[data-import-basket]'), null);
  const g = await page({ guest: { 'SKU-B': 1 } }); g.w.confirm = () => false; await g.open(); g.$('[data-import-basket]').click(); await wait(200);
  assert.deepEqual(g.server(), {}); assert.deepEqual(g.guest(), { 'SKU-B': 1 }); // declining changes nothing
});
test('search: exact SKU, partial text and service results; an API failure is an error, never "no matches"', async () => {
  const t = await page(); await t.open(); const q = t.$('#sq');
  q.value = 'SKU-A'; q.dispatchEvent(new t.w.Event('input')); await wait(450); assert.match(t.$('#hits').textContent, /Switch A/);
  q.value = 'install'; q.dispatchEvent(new t.w.Event('input')); await wait(450); assert.match(t.$('#hits').textContent, /Install service/);
  q.value = 'zzzz'; q.dispatchEvent(new t.w.Event('input')); await wait(450); assert.match(t.$('#hits').textContent, /No products or services match/);
  const f = await page({ searchFail: true }); await f.open(); await wait(100); assert.match(f.$('#hits').textContent, /unavailable right now/); assert.doesNotMatch(f.$('#hits').textContent, /No products or services match/); assert.ok(f.$('[data-retry-search]'));
});
test('RFQ success is shown only with a server RFQ number, then ONLY the submitted lines leave the account basket', async () => {
  const t = await page({ server: [{ sku: 'SKU-A', qty: 2 }], guest: { 'SKU-B': 1 } }); await t.open();
  t.$('#dl').value = 'Bengaluru office'; t.$('#send').click(); t.$('#send').click(); await wait(300);
  assert.equal(t.calls.filter(c => c.m === 'POST' && c.p === '/rfqs').length, 1); // second click ignored
  const sent = t.calls.find(c => c.m === 'POST' && c.p === '/rfqs').body; assert.deepEqual(sent.items, [{ sku: 'SKU-A', qty: 2 }]); assert.equal(sent.delivery_location, 'Bengaluru office');
  assert.deepEqual(t.server(), {}); assert.deepEqual(t.guest(), { 'SKU-B': 1 }); // the device's guest list is not touched by an account request
  assert.match(t.w.document.querySelector('#toast').textContent, /SRTS-RFQ-2026-00001/);
});
test('RFQ failures and fake successes keep the basket and show an error', async () => {
  const bad = await page({ server: [{ sku: 'SKU-A', qty: 1 }], rfq: () => ({ ok: false, status: 400, json: async () => ({ error: 'unknown_sku' }) }) }); await bad.open(); bad.$('#dl').value = 'Mysuru'; bad.$('#send').click(); await wait(200);
  assert.deepEqual(bad.server(), { 'SKU-A': 1 }); assert.match(bad.w.document.querySelector('#toast').textContent, /no longer available/); assert.equal(bad.$('#send').disabled, false);
  const fake = await page({ server: [{ sku: 'SKU-A', qty: 1 }], rfq: () => ({ ok: true, status: 201, json: async () => ({}) }) }); await fake.open(); fake.$('#dl').value = 'Mysuru'; fake.$('#send').click(); await wait(200);
  assert.deepEqual(fake.server(), { 'SKU-A': 1 }); assert.doesNotMatch(fake.w.document.querySelector('#toast').textContent, /sent/i);
  const down = await page({ server: [{ sku: 'SKU-A', qty: 1 }], rfq: () => { throw new TypeError('Failed to fetch'); } }); await down.open(); down.$('#dl').value = 'Mysuru'; down.$('#send').click(); await wait(200);
  assert.deepEqual(down.server(), { 'SKU-A': 1 }); assert.match(down.w.document.querySelector('#toast').textContent, /Network problem/);
});
test('a guest basket changed in another tab never alters the account basket; the planning estimate lands in editable notes', async () => {
  const t = await page({ server: [{ sku: 'SKU-A', qty: 1 }] }); await t.open();
  t.w.localStorage.setItem('sr_cart', JSON.stringify({ 'SKU-A': 1, 'SKU-B': 3 })); t.w.dispatchEvent(new t.w.StorageEvent('storage', { key: 'sr_cart' })); await wait(300);
  assert.doesNotMatch(t.$('#sel').textContent, /AP B/); assert.deepEqual(t.server(), { 'SKU-A': 1 });
  const p = await page({ workspace: { plan_note: { value: 'Wireless planning assistant: About 6 access points.', revision: 1 } } }); await p.open();
  assert.match(p.$('#nt').value, /Preliminary planning estimate \(not a confirmed specification\): Wireless planning assistant: About 6 access points\./);
  const g = await page(); g.w.localStorage.setItem('sr_plan', JSON.stringify({ text: 'Guest note: 4 cameras.' })); await g.open();
  assert.equal(g.$('#nt').value, ''); assert.ok(g.$('[data-import-plan]'), 'a guest planning note is offered, not applied');
  g.$('[data-import-plan]').click(); await wait(300); assert.match(g.$('#nt').value, /Guest note: 4 cameras\./); assert.equal(g.w.localStorage.getItem('sr_plan'), null);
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
  const t = await page({ server: [{ sku: 'SKU-A', qty: 2 }, { sku: 'SV-1', qty: 1 }] }); await t.open(); await wait(100);
  assert.ok(t.$('.qwork .qfind #hits')); assert.ok(t.$('.qwork .qlist #sel')); assert.match(t.$('#lc').textContent, /\(2 items\)/); assert.ok(t.$('#sel table.sel-table')); assert.ok(t.$('.qlist #bnote'));
});
test('dashboard shows real data: saved list, awaiting decision, recent requests, open tickets, quick actions', async () => {
  const t = await page({ server: [{ sku: 'SKU-A', qty: 1 }, { sku: 'SV-1', qty: 1 }] }); const orig = t.w.fetch; const J = b => ({ ok: true, status: 200, json: async () => b });
  t.w.fetch = async (u, o) => { const p = String(u).replace('/api/v1', ''); if (p === '/rfqs') return J({ items: [{ id: 'r9', number: 'SRTS-RFQ-2026-00009', status: 'submitted', created_at: '2026-11-20T10:00:00Z' }] }); if (p === '/quotations') return J({ items: [{ id: 'q1', number: 'SRTS-QUO-1', status: 'sent', total_paise: 1180000, valid_until: '2026-12-31' }, { id: 'q2', number: 'SRTS-QUO-2', status: 'accepted', total_paise: 5, valid_until: '2026-12-31' }] }); if (p === '/tickets') return J({ items: [{ id: 't1', status: 'open' }, { id: 't2', status: 'closed' }, { id: 't3', status: 'pending_customer' }] }); return orig(u, o); };
  t.w.document.querySelector('[data-tab="home"]').click(); await wait(200); const v = t.$('#view').textContent;
  assert.match(v, /2 items are saved from the shop/); assert.match(v, /SRTS-RFQ-2026-00009/); assert.match(v, /SRTS-QUO-1/); assert.doesNotMatch(v, /SRTS-QUO-2/); // only quotations awaiting a decision
  const tiles = [...t.w.document.querySelectorAll('.tile')].map(x => x.textContent); assert.ok(tiles.some(x => /^2Open support tickets/.test(x))); assert.ok(t.$('[data-rfq="r9"]')); assert.ok(t.$('[data-quote="q1"]')); assert.ok(t.$('[data-tab="support"]'));
});
