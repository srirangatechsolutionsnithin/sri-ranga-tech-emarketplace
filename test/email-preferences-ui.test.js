// The Profile tab shows the email preferences panel and saving it stores the choice.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.AUTH_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { JSDOM } = await import('jsdom');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });

test('Profile tab: preferences panel loads defaults and saves', async () => {
  const c = new Client(app.base); await c.loginCustomer('epu-c@x.in', 'Epu Co');
  const html = (await (await fetch(app.base + '/account/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, '');
  const dom = new JSDOM(html, { url: app.base + '/account/', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.fetch = (u, o = {}) => fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: c.cookie } }); w.scrollTo = () => {}; w.Element.prototype.scrollIntoView = () => {}; } });
  try {
    const d = dom.window.document, wait = async fn => { for (let i = 0; i < 240; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } throw new Error('timeout'); };
    await wait(() => d.querySelector('#nav [data-tab=profile]')); d.querySelector('#nav [data-tab=profile]').click();
    await wait(() => d.getElementById('ep')); assert.ok(d.getElementById('ep-p').checked && d.getElementById('ep-r').checked, 'defaults on');
    d.getElementById('ep-p').checked = false; d.getElementById('ep-save').click();
    for (let i = 0; i < 80 && (await c.req('GET', '/api/v1/me/email-preferences')).body.progress; i++) await new Promise(r => setTimeout(r, 50));
    assert.deepEqual((await c.req('GET', '/api/v1/me/email-preferences')).body, { progress: false, reminders: true });
  } finally { dom.window.close(); }
});
