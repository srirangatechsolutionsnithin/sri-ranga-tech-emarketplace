// The Notifications tab shows the customer's notifications, marks them read, and links into the portal.
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
process.env.AUTH_RATE_MAX = '100000';
const { boot, Client } = await import('./helpers.js'); const { pool } = await import('../src/db.js'); const { queueMail } = await import('../src/notify.js'); const { JSDOM } = await import('jsdom');
let app; before(async () => { app = await boot(); }); after(async () => { await app.close(); });

test('Notifications tab lists, links and marks as read', async () => {
  const c = new Client(app.base); await c.loginCustomer('niu-c@x.in', 'Niu Co');
  await queueMail(pool, { to: 'niu-c@x.in', subject: 'Order update UI-1', body: 'Line one\nLine two', link: `${app.base}/account/#orders` });
  const html = (await (await fetch(app.base + '/account/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, '');
  const dom = new JSDOM(html, { url: app.base + '/account/', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.fetch = (u, o = {}) => fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: c.cookie } }); w.scrollTo = () => {}; w.Element.prototype.scrollIntoView = () => {}; } });
  try {
    const d = dom.window.document, wait = async fn => { for (let i = 0; i < 240; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } throw new Error('timeout'); };
    const tabEl = () => d.querySelector('#nav [data-tab=inbox]'); await wait(tabEl);
    await wait(() => tabEl()?.dataset.unread === '1'); assert.equal(tabEl().getAttribute('aria-label'), 'Notifications, 1 unread', 'badge on load, with an accessible name');
    const bar = d.querySelector('#nav'); bar.innerHTML = [...bar.children].map(b => `<button data-tab="${b.dataset.tab}">${b.textContent.replace(/\d+$/, '')}</button>`).join(''); // another script rebuilding the tab bar must not lose the badge
    await wait(() => tabEl()?.dataset.unread === '1'); assert.equal(tabEl().getAttribute('aria-label'), 'Notifications, 1 unread', 'badge survives a rebuilt tab bar');
    tabEl().click();
    await wait(() => /Order update UI-1/.test(d.querySelector('#view').textContent)); assert.match(d.querySelector('#view').textContent, /New/); assert.match(d.querySelector('#view').textContent, /Line two/);
    assert.equal(d.querySelector('#view a[href="#orders"]')?.textContent, 'Open');
    for (let i = 0; i < 80 && (await c.req('GET', '/api/v1/me/notifications')).body.unread; i++) await new Promise(r => setTimeout(r, 50));
    assert.equal((await c.req('GET', '/api/v1/me/notifications')).body.unread, 0, 'opening the tab marked it read');
    await wait(() => !tabEl().dataset.unread); assert.equal(tabEl().getAttribute('aria-label'), null, 'badge cleared once read');
  } finally { dom.window.close(); }
});

test('the Open button opens the tab a notification is about, and so does a link with a tab in the address', async () => {
  const c = new Client(app.base); await c.loginCustomer('niu-o@x.in', 'Niu Open Co');
  await queueMail(pool, { to: 'niu-o@x.in', subject: 'Order update UI-2', body: 'Your order moved on', link: `${app.base}/account/#orders` });
  await queueMail(pool, { to: 'niu-o@x.in', subject: 'Support reply UI-3', body: 'We replied', link: `${app.base}/account/#support` });
  const html = (await (await fetch(app.base + '/account/')).text()).replace(/<link[^>]*fonts\.googleapis[^>]*>/, ''), mk = hash => new JSDOM(html, { url: app.base + '/account/' + hash, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, beforeParse(w) {
    w.fetch = (u, o = {}) => fetch(new URL(u, app.base), { ...o, headers: { ...(o.headers || {}), cookie: c.cookie } }); w.scrollTo = () => {}; w.Element.prototype.scrollIntoView = () => {}; } });
  const wait = async fn => { for (let i = 0; i < 240; i++) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 25)); } throw new Error('timeout'); };
  let dom = mk('');
  try {
    const d = dom.window.document, on = () => d.querySelector('#nav button.on')?.dataset.tab; (await wait(() => d.querySelector('#nav [data-tab=inbox]'))).click();
    await wait(() => d.querySelectorAll('#view a[data-nt]').length === 2); const open = h => d.querySelector(`#view a[href="${h}"]`);
    open('#orders').click(); await wait(() => on() === 'orders'); assert.match(d.querySelector('#nav button.on').textContent, /Orders/); assert.ok(!dom.window.location.hash || dom.window.location.hash === '', 'the page address is not left on a stale tab');
    d.querySelector('#nav [data-tab=inbox]').click(); await wait(() => d.querySelectorAll('#view a[data-nt]').length === 2);
    open('#orders').click(); await wait(() => on() === 'orders'); // opening the same one a second time works too
    d.querySelector('#nav [data-tab=inbox]').click(); await wait(() => d.querySelectorAll('#view a[data-nt]').length === 2); open('#support').click(); await wait(() => on() === 'support');
  } finally { dom.window.close(); }
  dom = mk('#orders'); // a link in an email: /account/#orders opens Orders once signed in
  try { const d = dom.window.document; await wait(() => d.querySelector('#nav button.on')?.dataset.tab === 'orders'); assert.equal(dom.window.location.hash, ''); } finally { dom.window.close(); }
  dom = mk('#not-a-tab'); // an unknown tab in the address is ignored: the portal opens on Home as before
  try { const d = dom.window.document; await wait(() => d.querySelector('#nav button.on')?.dataset.tab === 'home'); } finally { dom.window.close(); }
});
