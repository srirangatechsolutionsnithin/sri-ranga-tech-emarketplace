import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { mountStoreAssets } from '../src/storefront.js';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const routes = new Map();
mountStoreAssets({ get: (path, handler) => routes.set(path, handler) });
const alias = (name) => {
  const res = { headers: {}, set(headers) { Object.assign(this.headers, headers); return this; }, send(body) { this.body = body; } };
  let next = false;
  routes.get('/account/_record-ui/:name')({ params: { name } }, res, () => { next = true; });
  return { res, next };
};
const accountHtml = read('account/index.html');
const ORDER = 'f1234567-1234-4321-8123-123456789abc';
const INVOICE = 'SRTS-INV-202701-001';
const order = {
  id: ORDER, total_paise: 123000, status: 'pending_payment', payment_status: 'unpaid',
  pay_review: 'submitted', invoice_id: '12345678-1234-4321-8123-123456789abc', invoice_number: INVOICE,
  tracking_number: 'TRACK-00123456789', carrier: 'Fixture courier', history: []
};

test('Account loads record CSS and JS from its own no-store application route with a new cache key', () => {
  const refs = [...accountHtml.matchAll(/(?:src|href)="([^"]*\/account\/_record-ui\/[^"]+)"/g)].map(m => m[1]);
  assert.equal(refs.length, 2);
  for (const name of ['table-pages.js', 'record-ui.css']) {
    const ref = refs.find(r => r.includes(name));
    assert.match(ref, /\?v=[A-Za-z0-9.-]+$/);
    const { res, next } = alias(name);
    assert.equal(next, false);
    assert.equal(res.headers['Cache-Control'], 'no-store');
    assert.equal(res.headers['X-Content-Type-Options'], 'nosniff');
    assert.match(res.headers['Content-Type'], name.endsWith('.js') ? /javascript/ : /text\/css/);
    assert.equal(String(res.body), read('assets/store/' + name));
  }
  assert.doesNotMatch(accountHtml, /(?:src|href)="\/assets\/store\/(?:table-pages\.js|record-ui\.css)/);
  assert.ok(accountHtml.indexOf('/account/_record-ui/table-pages.js') < accountHtml.indexOf('src="account.js?'));
  for (const name of ['../src/config.js', 'store.js', '__proto__', 'nope.js']) assert.equal(alias(name).next, true);
});

async function waitFor(fn, message) {
  for (let i = 0; i < 100; i++) {
    const result = fn();
    if (result) return result;
    await new Promise(r => setTimeout(r, 15));
  }
  assert.fail(message);
}
function account({ oldHelper = false } = {}) {
  const errors = [], copied = [], calls = [];
  // Exercise the actual Account HTML script order and its real boot/view/click
  // handlers, with only transport and clipboard mocked. No customer data.
  let helper = String(alias('table-pages.js').res.body);
  if (oldHelper) helper = helper.split('/* Reference copying is independent')[0];
  const scripts = new Map([['/account/_record-ui/table-pages.js', helper],
    ['basket.js', read('account/basket.js')], ['account.js', read('account/account.js')],
    ['manualpay.js', read('account/manualpay.js')]]);
  const html = accountHtml.replace(/<script\b[^>]*\bsrc="([^"]+)"[^>]*><\/script>/g, (_, src) => {
    const code = scripts.get(src.split('?')[0]);
    return code ? '<script>' + code.replace(/<\/script/gi, '<\\/script') + '</script>' : '';
  });
  const vc = new VirtualConsole(); vc.on('jsdomError', err => errors.push(err.message));
  const dom = new JSDOM(html, { url: 'https://fixture.invalid/account/#orders', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) {
    w.fetch = async (input, init) => {
      const url = new URL(input, w.location.origin);
      const route = url.pathname.replace(/^\/api\/v1/, ''); calls.push([init.method, route, url.search]);
      const response = {
        '/me': { role: 'customer', organisation: 'Fixture organisation', email: 'fixture@example.invalid', csrfToken: 'fixture-only' },
        '/orders': { items: [order], page_info: { number: 1, size: 20, has_next: false, total: 1 } },
        '/payments/config': { enabled: false, manual: true },
        ['/orders/' + ORDER]: order,
        ['/orders/' + ORDER + '/pay/manual']: { order_ref: 'Order ' + ORDER.slice(0, 8), amount_paise: order.total_paise, submissions: [{ reference: 'FIXTURE-UTR-001', status: 'submitted' }] }
      };
      const result = response[route];
      return { ok: !!result, status: result ? 200 : 404, json: async () => result || { error: 'not_found' } };
    };
    Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async value => { copied.push(value); } } });
    w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
    w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new w.Event('close')); };
  }});
  return { dom, w: dom.window, d: dom.window.document, errors, copied, calls };
}

test('real Account Orders view copies and previews the full ID and keeps Track, invoice, PO and payment actions', async () => {
  const { dom, w, d, copied, calls, errors } = account();
  try {
    const ref = await waitFor(() => d.querySelector('#view button[data-sr-ref="' + ORDER + '"]'), 'Orders should render an explicit copy control');
    assert.equal(ref.textContent, ORDER.slice(0, 8));
    assert.equal(ref.title, ORDER);
    ref.dispatchEvent(new w.MouseEvent('pointerover', { bubbles: true }));
    assert.equal(d.querySelector('.sr-ref-preview').textContent, ORDER);
    ref.dispatchEvent(new w.MouseEvent('pointerout', { bubbles: true, relatedTarget: d.body }));
    assert.equal(d.querySelector('.sr-ref-preview'), null);
    ref.focus();
    assert.equal(d.querySelector('.sr-ref-preview').textContent, ORDER);
    ref.click();
    await waitFor(() => d.querySelector('.sr-ref-feedback .sr-ref-value'), 'copy feedback should identify the full value');
    assert.deepEqual(copied, [ORDER]);
    assert.equal(d.querySelector('.sr-ref-feedback .sr-ref-value').textContent, ORDER);
    assert.ok(!calls.some(c => c[1] === '/orders/' + ORDER), 'copy does not track or submit');
    assert.equal(d.querySelector('#view a.btn').getAttribute('href'), '/api/v1/invoices/' + order.invoice_id + '/pdf');
    const invoiceCopy = await waitFor(() => d.querySelector('#view button[data-sr-ref="' + INVOICE + '"]'), 'invoice has its own separate copy button');
    invoiceCopy.click(); await waitFor(() => copied.length === 2);
    assert.equal(copied[1], INVOICE);
    d.querySelector('[data-order]').click();
    const track = await waitFor(() => d.querySelector('#dlg[open] button[data-sr-ref="' + ORDER + '"]'), 'Track must open its original dialog');
    track.click(); await waitFor(() => copied.length === 3);
    assert.equal(copied[2], ORDER);
    assert.ok(d.querySelector('#dlg button[data-sr-ref="' + order.tracking_number + '"]'));
    d.querySelector('#dlg [data-close]').click();
    d.querySelector('[data-po]').click();
    await waitFor(() => d.querySelector('#dlg[open] [data-poup]'), 'Attach PO remains available');
    d.querySelector('#dlg [data-close]').click();
    d.querySelector('[data-pay]').click();
    await waitFor(() => d.querySelector('#dlg[open] button[data-sr-ref="' + ORDER + '"]'), 'Payment review retains full copy control');
    assert.equal(calls.filter(c => c[0] !== 'GET').length, 0);
    assert.deepEqual(errors, []);
  } finally { dom.window.close(); }
});

test('an old paginator-only helper cannot conceal the order ID or break tracking', async () => {
  const { dom, d, errors } = account({ oldHelper: true });
  try {
    const track = await waitFor(() => d.querySelector('#view [data-order]'), 'Orders must still render with old paginator');
    assert.equal(d.querySelector('#view table tr:nth-child(2) td').textContent, ORDER);
    track.click();
    await waitFor(() => d.querySelector('#dlg[open] h3'), 'tracking still works');
    assert.match(d.querySelector('#dlg h3').textContent, new RegExp(ORDER));
    assert.deepEqual(errors, []);
  } finally { dom.window.close(); }
});
