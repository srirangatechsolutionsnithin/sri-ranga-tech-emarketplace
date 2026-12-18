// The portal "Network assessment" tab: fill the form, read the labelled summary, reopen it from the list, and start a quote whose notes carry the estimate.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.AUTH_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { JSDOM } = await import('jsdom');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });

test('assessment tab: form to summary to list to quote notes', async () => {
  const c = new Client(app.base); await c.loginCustomer('asui-c@x.in', 'Asui Co');
  const html = (await (await fetch(app.base + '/account/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, '');
  const dom = new JSDOM(html, { url: app.base + '/account/', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.fetch = (u, o = {}) => fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: c.cookie } }); w.scrollTo = () => {}; w.confirm = () => true; w.Element.prototype.scrollIntoView = () => {}; w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); }; w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); }; } });
  try {
    const d = dom.window.document, wait = async fn => { for (let i = 0; i < 240; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } throw new Error('timeout'); };
    const tab = await wait(() => d.querySelector('#nav [data-tab=assessment]')); assert.match(tab.textContent, /Network assessment/); tab.click();
    const form = await wait(() => d.querySelector('#as-form')), set = (id, v) => { d.querySelector('#' + id).value = v; };
    form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); await new Promise(r => setTimeout(r, 150)); assert.ok(d.querySelector('#as-form'), 'incomplete form: stays on the form');
    set('as-org', 'Asui Traders'); set('as-users', '40'); set('as-loc', '1'); set('as-floors', '2'); set('as-wifi', 'Weak signal upstairs'); set('as-cam', '8'); set('as-bud', '1l_5l');
    form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    await wait(() => /Network assessment SRTS-NA-/.test(d.querySelector('#dlg').textContent)); const t = d.querySelector('#dlg').textContent;
    for (const h of ['What you told us', 'Assumptions we made', 'Recommendations', 'Equipment (planning estimate)', 'Approximate budget', 'To be confirmed at a site survey']) assert.ok(t.includes(h), h);
    assert.match(t, /not a survey result and not a quotation/); assert.ok(t.includes('Weak signal upstairs') && t.includes('₹1 to 5 lakh') && t.includes('Network video recorder'));
    d.querySelector('#as-back').click(); await wait(() => d.querySelector('[data-as]')); const num = d.querySelector('[data-as]').closest('tr').firstElementChild.textContent; assert.match(num, /^SRTS-NA-/); assert.equal(d.querySelector('[data-as]').textContent, 'View'); assert.equal(d.querySelector('.subtabs [aria-selected=true]').dataset.st, 'list', 'Closing the popup leaves the Your assessments sub-tab showing');
    d.querySelector('[data-as]').click(); await wait(() => d.querySelector('#dlg[open] #as-quote'));
    // edit: the form is prefilled, saving rebuilds the summary under the same number
    d.querySelector('#as-edit').click(); await wait(() => d.querySelector('#as-form') && /Edit assessment/.test(d.querySelector('#view').textContent));
    assert.equal(d.querySelector('#as-org').value, 'Asui Traders'); assert.equal(d.querySelector('#as-users').value, '40'); assert.equal(d.querySelector('#as-wifi').value, 'Weak signal upstairs'); assert.equal(d.querySelector('#as-bud').value, '1l_5l'); assert.equal(d.querySelector('#as-cam').value, '8');
    d.querySelector('#as-cancel').click(); await wait(() => d.querySelector('#dlg[open] #as-quote')); d.querySelector('#as-edit').click(); await wait(() => d.querySelector('#as-form'));
    d.querySelector('#as-users').value = '200'; d.querySelector('#as-form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    await wait(() => d.querySelector('#dlg[open] #as-quote') && /Network assessment SRTS-NA-/.test(d.querySelector('#dlg').textContent)); assert.ok(d.querySelector('#dlg').textContent.includes(num), 'same number'); assert.match(d.querySelector('#dlg').textContent, /7 to 10/);
    d.querySelector('#as-quote').click(); const nt = await wait(() => d.querySelector('#nt')); await wait(() => nt.value);
    assert.ok(nt.value.includes('Preliminary planning estimate') && nt.value.includes('Network assessment ' + num), 'quote notes carry the estimate and reference');
    // delete: back in the assessment tab, open it and delete it
    d.querySelector('#nav [data-tab=assessment]').click(); await wait(() => d.querySelector('[data-as]')); d.querySelector('[data-as]').click(); await wait(() => d.querySelector('#as-del')); d.querySelector('#as-del').click();
    await wait(() => /No assessments yet/.test(d.querySelector('#view').textContent)); d.querySelector('[data-st=new]').click(); await wait(() => d.querySelector('#as-form'));
  } finally { dom.window.close(); }
});
