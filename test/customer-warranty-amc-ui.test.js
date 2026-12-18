// The portal and admin screens for customer-registered warranties and AMC requests.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.AUTH_RATE_MAX = '100000'; process.env.API_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js'); const { JSDOM } = await import('jsdom');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });
const iso = off => new Date(Date.now() + 330 * 60000 + off * 864e5).toISOString().slice(0, 10);
const wait = async fn => { for (let i = 0; i < 300; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } throw new Error('timeout'); };
const open = async (c, path) => { const html = (await (await fetch(app.base + path)).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, ''); const calls = [];
  const dom = new JSDOM(html, { url: app.base + path, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.fetch = (u, o = {}) => { if (o.method && o.method !== 'GET') calls.push([o.method, String(u), o.body]); return fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: c.cookie } }); };
    w.scrollTo = () => {}; w.confirm = () => true; w.Element.prototype.scrollIntoView = () => {}; w.HTMLDialogElement.prototype.showModal = function () { this.open = true; }; w.HTMLDialogElement.prototype.close = function () { this.open = false; }; } }); return { dom, d: dom.window.document, calls }; };
const set = (d, id, v) => { d.getElementById(id).value = v; };

test('portal: register, edit, delete a warranty; send and cancel an AMC request', async () => {
  const c = new Client(app.base); await c.loginCustomer('cui-c@x.in', 'CUI Co'); const { dom, d, calls } = await open(c, '/account/');
  try {
    (await wait(() => d.querySelector('#nav [data-tab=service]'))).click(); (await wait(() => d.querySelector('[data-ss=newwar]'))).click();
    await wait(() => /Register a warranty/.test(d.getElementById('dlg').textContent) && d.getElementById('ss-n')); set(d, 'ss-n', 'Aruba AP-515'); set(d, 'ss-r', 'AP-77'); set(d, 'ss-s', iso(-10)); set(d, 'ss-t', iso(355)); d.querySelector('[data-ss=savewar]').click();
    await wait(() => /Aruba AP-515/.test(d.querySelector('#view').textContent)); assert.match(d.querySelector('#view').textContent, /Registered by you · awaiting verification/); assert.ok(d.querySelector('[data-ss=editwar]') && d.querySelector('[data-ss=delwar]'));
    d.querySelector('[data-ss=editwar]').click(); await wait(() => /Edit warranty/.test(d.getElementById('dlg').textContent) && d.getElementById('ss-n')?.value === 'Aruba AP-515'); set(d, 'ss-r', 'AP-78'); d.querySelector('[data-ss=savewar]').click(); await wait(() => /AP-78/.test(d.querySelector('#view').textContent));
    d.querySelector('[data-st=amc]').click(); (await wait(() => d.querySelector('[data-ss=newamc]'))).click(); await wait(() => d.getElementById('ss-q')); assert.match(d.getElementById('dlg').textContent, /not a contract/); set(d, 'ss-q', '3 access points'); set(d, 'ss-l', 'Head office'); d.querySelector('[data-ss=sendamc]').click();
    await wait(() => /Your AMC requests/.test(d.querySelector('#view').textContent)); assert.match(d.querySelector('#view').textContent, /SRTS-AMCR-\d{4}-\d{5}/); assert.match(d.querySelector('#view').textContent, /3 access points/);
    d.querySelector('[data-ss=cancelreq]').click(); await wait(() => /cancelled/.test(d.querySelector('#view').textContent)); assert.ok(!d.querySelector('[data-ss=cancelreq]'));
    d.querySelector('[data-st=warranty]').click(); (await wait(() => d.querySelector('[data-ss=delwar]'))).click(); await wait(() => !/Aruba AP-515/.test(d.querySelector('#view').textContent)); assert.ok(calls.some(x => x[0] === 'DELETE') && calls.some(x => x[0] === 'PUT'));
  } finally { dom.window.close(); }
});

test('admin: unverified badge and Mark as verified; review an AMC request and accept it with a contract', async () => {
  const c = new Client(app.base), eng = new Client(app.base); await c.loginCustomer('cui-a@x.in', 'CUI Admin Co'); await eng.loginStaff('cui-e@sri.in', 'support_engineer');
  const wid = (await c.req('POST', '/api/v1/me/warranties', { product_name: 'Switch SW-9', warranty_start: iso(-5), warranty_end: iso(360) })).body.id; const rid = (await c.req('POST', '/api/v1/me/amc-requests', { devices: 'Switch SW-9 and 2 APs' })).body.id;
  const own = await eng.req('POST', '/api/v1/admin/service/amc', { customer_email: 'cui-a@x.in', plan: 'paid', services: ['support'], start_date: iso(0), end_date: iso(364), scope: 'Support visits' }); assert.equal(own.status, 201);
  const { dom, d } = await open(eng, '/admin/');
  try {
    (await wait(() => d.querySelector('#nav [data-tab=service]'))).click(); await wait(() => d.querySelector('#ar-panel')); assert.match(d.querySelector('#ar-panel').textContent, /Switch SW-9 and 2 APs/); assert.match(d.querySelector('#view').textContent, /Unverified/);
    const row = [...d.querySelectorAll('#view tr')].find(r => /Switch SW-9/.test(r.textContent) && r.querySelector('[data-sv=war]')); row.querySelector('[data-sv=war]').click();
    await wait(() => d.querySelector('[data-sv=verify]')); d.querySelector('[data-sv=verify]').click(); await wait(() => !d.querySelector('[data-sv=verify]')); assert.equal((await c.req('GET', '/api/v1/warranties')).body.items.find(x => x.id === wid).verified, true);
    d.getElementById('dlg').close(); d.querySelector('[data-ar=review]').click(); await wait(() => d.getElementById('ar-s')); d.getElementById('ar-s').value = 'converted'; d.getElementById('ar-a').value = own.body.id; d.getElementById('ar-m').value = 'Contract recorded'; d.querySelector('[data-ar=save]').click();
    await wait(async () => 1); for (let i = 0; i < 80; i++) { if ((await c.req('GET', '/api/v1/me/amc-requests')).body.items.find(x => x.id === rid)?.status === 'converted') break; await new Promise(r => setTimeout(r, 50)); }
    assert.equal((await c.req('GET', '/api/v1/me/amc-requests')).body.items.find(x => x.id === rid).status, 'converted'); await wait(() => /converted/.test(d.querySelector('#ar-panel')?.textContent || ''));
  } finally { dom.window.close(); }
});
