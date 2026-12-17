// Admin navigation: a slow older tab must never overwrite a newer one, and tabs clicked past before they start are skipped.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.AUTH_RATE_MAX = '1000';
const { boot, Client } = await import('./helpers.js'); const { JSDOM } = await import('jsdom');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });

test('overview answering after the RFQ tab was opened does not replace the RFQ screen', async () => {
  const adm = new Client(app.base); await adm.loginStaff('nav-adm@sri.in', 'super_admin'); const calls = [];
  const html = (await (await fetch(app.base + '/admin/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, '');
  const dom = new JSDOM(html, { url: app.base + '/admin/', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.fetch = async (u, o = {}) => { const path = String(u); calls.push(path); if (path.includes('/admin/stats')) await new Promise(r => setTimeout(r, 600)); // the slow one: the first screen
      return fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: adm.cookie } }); }; } });
  try {
    const d = dom.window.document, wait = async (fn, ms = 6000) => { for (let i = 0; i < ms / 25; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } throw new Error('timeout: ' + fn); };
    await wait(() => !d.querySelector('#app').hidden); d.querySelector('[data-tab=rfqs]').click();
    await wait(() => /RFQs & quotations/.test(d.querySelector('#view').textContent)); await new Promise(r => setTimeout(r, 1200)); // long enough for the slow overview to have answered
    assert.match(d.querySelector('#view').textContent, /RFQs & quotations/, 'the newest tab stays on screen'); assert.ok(d.querySelector('#view table'), 'the RFQ screen is intact'); assert.equal(d.querySelector('#nav .on').dataset.tab, 'rfqs');
    // rapid clicks: only the last tab's data is fetched once the first has finished
    const before = calls.length; d.querySelector('[data-tab=orders]').click(); d.querySelector('[data-tab=support]').click(); d.querySelector('[data-tab=rfqs]').click();
    await wait(() => /RFQs & quotations/.test(d.querySelector('#view').textContent)); await new Promise(r => setTimeout(r, 300));
    const fetched = calls.slice(before).join(' '); assert.ok(!/\/admin\/orders|\/admin\/tickets/.test(fetched), 'tabs that were clicked past before they started are not even requested: ' + fetched); assert.match(d.querySelector('#view').textContent, /RFQs & quotations/);
  } finally { dom.window.close(); }
});
