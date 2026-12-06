// Customer portal: a slow earlier screen (the home screen loading) must never overwrite the tab the customer clicked meanwhile.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.AUTH_RATE_MAX = '100000'; process.env.API_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { JSDOM } = await import('jsdom');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });

test('a slow home screen does not replace the Orders screen opened while it was loading', async () => {
  const c = new Client(app.base); await c.loginCustomer('nr-c@x.in', 'Nr Co');
  const html = (await (await fetch(app.base + '/account/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, '');
  const dom = new JSDOM(html, { url: app.base + '/account/', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.fetch = async (u, o = {}) => { if (/\/api\/v1\/rfqs$/.test(String(u))) await new Promise(r => setTimeout(r, 900)); return fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: c.cookie } }); }; // only the home screen asks for /rfqs first
    w.scrollTo = () => {}; w.Element.prototype.scrollIntoView = () => {}; } });
  try {
    const d = dom.window.document, wait = async fn => { for (let i = 0; i < 400; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } throw new Error('timeout'); };
    await wait(() => d.querySelector('#nav [data-tab=orders]'));
    const homeH = d.querySelector('#view h2')?.textContent; // still loading
    d.querySelector('#nav [data-tab=orders]').click();
    await wait(() => /order/i.test(d.querySelector('#view h2')?.textContent || ''));
    await new Promise(r => setTimeout(r, 1500)); // long enough for the slow home screen to finish
    assert.match(d.querySelector('#view h2')?.textContent || '', /order/i, 'Orders is still on screen after the slow home screen finished');
    assert.equal(d.querySelector('#nav [data-tab=orders]').getAttribute('aria-current'), 'page'); assert.notEqual(homeH, 'x');
  } finally { dom.window.close(); }
});
