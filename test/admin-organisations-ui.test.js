// The staff Organisations tab renders the organisations and their members.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.AUTH_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { JSDOM } = await import('jsdom');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });

test('Organisations tab lists an organisation and its member', async () => {
  const st = new Client(app.base), c = new Client(app.base); await st.loginStaff('aou-s@sri.in', 'sales_manager'); await c.loginCustomer('aou-c@x.in', 'Aou Co');
  assert.equal((await c.req('POST', '/api/v1/orgs', {})).status, 201);
  const html = (await (await fetch(app.base + '/admin/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, '');
  const dom = new JSDOM(html, { url: app.base + '/admin/', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.fetch = (u, o = {}) => fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: st.cookie } }); w.scrollTo = () => {}; } });
  try {
    const d = dom.window.document, wait = async fn => { for (let i = 0; i < 240; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } throw new Error('timeout'); };
    await wait(() => !d.querySelector('#app').hidden); await wait(() => d.querySelector('[data-tab=organisations]')); d.querySelector('[data-tab=organisations]').click();
    await wait(() => /aou-c@x\.in/.test(d.querySelector('#view').textContent)); assert.match(d.querySelector('#view').textContent, /org admin/);
  } finally { dom.window.close(); }
});
