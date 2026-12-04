// Regression: recording an AMC or a warranty from the admin console. Errors used to be drawn under the modal dialog (invisible), so "Create" looked like it did nothing.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.AUTH_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { JSDOM } = await import('jsdom');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });

test('AMC and warranty creation: problems are shown inside the dialog, and a valid form creates the record and closes the dialog', async () => {
  const st = new Client(app.base), cust = new Client(app.base); await st.loginStaff('sc-s@sri.in', 'support_engineer'); await cust.loginCustomer('sc-c@x.in', 'Sc Co');
  const html = (await (await fetch(app.base + '/admin/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, '');
  const dom = new JSDOM(html, { url: app.base + '/admin/', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.fetch = (u, o = {}) => fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: st.cookie } });
    w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); }; w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); }; w.scrollTo = () => {}; w.Element.prototype.scrollIntoView = () => {}; } });
  try {
    const w = dom.window, d = w.document, wait = async (fn, ms = 6000) => { for (let i = 0; i < ms / 25; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } throw new Error('timeout: ' + fn); };
    const dlg = () => d.querySelector('#dlg'), msg = () => dlg().querySelector('.dlg-msg:not([hidden])')?.textContent ?? '', set = (id, v) => { d.getElementById(id).value = v; };
    await wait(() => !d.querySelector('#app').hidden); d.querySelector('[data-tab=service]').click(); await wait(() => d.querySelector('button[data-sv=newamc]'));
    // AMC: empty form
    d.querySelector('button[data-sv=newamc]').click(); await wait(() => d.getElementById('sa-e')); d.querySelector('button[data-sv=mkamc]').click(); await wait(() => /start and end dates/.test(msg()));
    assert.ok(dlg().hasAttribute('open'), 'dialog stays open so nothing typed is lost');
    // AMC: free first year without an order is refused by policy; the reason is visible
    set('sa-e', 'sc-c@x.in'); set('sa-s', '2026-12-01'); set('sa-n', '2027-11-30'); d.querySelector('input[name=sa-sv][value=supply]').checked = true; set('sa-c', 'Quarterly checks'); d.querySelector('button[data-sv=mkamc]').click();
    await wait(() => /linked to an order/.test(msg())); assert.ok(dlg().hasAttribute('open'));
    // AMC: a paid plan for a known customer is recorded
    set('sa-p', 'paid'); d.querySelector('button[data-sv=mkamc]').click(); await wait(() => !dlg().hasAttribute('open'));
    assert.equal((await st.req('GET', '/api/v1/admin/service/amc')).body.items.length, 1); await wait(() => /sc-c@x\.in|Sc Co/.test(d.querySelector('#view').textContent));
    // Warranty: no customer, then an unknown customer, then a valid one
    d.querySelector('button[data-sv=newwar]').click(); await wait(() => d.getElementById('sw-n')); set('sw-n', 'Core Switch'); set('sw-s', '2026-12-01'); set('sw-t', '2027-12-01'); d.querySelector('button[data-sv=mkwar]').click(); await wait(() => /customer/i.test(msg()));
    set('sw-e', 'nobody@x.in'); d.querySelector('button[data-sv=mkwar]').click(); await wait(() => /No active customer/.test(msg()));
    set('sw-e', 'sc-c@x.in'); d.querySelector('button[data-sv=mkwar]').click(); await wait(() => !dlg().hasAttribute('open'));
    assert.equal((await st.req('GET', '/api/v1/admin/service/warranties')).body.items.length, 1);
  } finally { dom.window.close(); }
});
