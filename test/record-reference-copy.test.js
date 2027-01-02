import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { createHash } from 'node:crypto';

const script = fs.readFileSync(new URL('../assets/store/table-pages.js', import.meta.url), 'utf8');
const wait = () => new Promise(r => setTimeout(r, 100));
const FULL = '12345678-abcd-4321-8abc-123456789012';
const SECOND = '87654321-abcd-4321-8abc-123456789012';
function setup(markup) {
  const dom = new JSDOM(markup, { url: 'https://example.invalid/', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, d = w.document, copied = [];
  Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async text => { copied.push(text); } }, configurable: true });
  w.eval(script);
  return { dom, w, d, copied };
}
test('an abbreviated record copies the exact authorized full ID and never activates a row action', async () => {
  const { dom, w, d, copied } = setup('<main id="view"><div id="row"><button data-track="yes">Track</button></div></main>');
  const row = d.querySelector('#row');
  row.insertAdjacentHTML('afterbegin', w.SRTSRefs.html(FULL, FULL.slice(0,8), 'order ID'));
  const ref = row.querySelector('.sr-ref');
  assert.equal(ref.textContent, FULL.slice(0,8));
  assert.equal(ref.title, FULL);
  assert.match(ref.getAttribute('aria-label'), /Copy order ID: 12345678-abcd/);
  let actions = 0; row.addEventListener('click', () => { actions++; });
  ref.click(); await wait();
  assert.deepEqual(copied, [FULL]); assert.equal(actions, 0);
  assert.match(d.querySelector('.sr-ref-feedback').textContent, /copied to clipboard/);
  row.querySelector('[data-track]').click(); assert.equal(actions, 1);
  const hostile = '<img src=x onerror=alert(1)> & "';
  row.insertAdjacentHTML('beforeend', w.SRTSRefs.html(hostile, 'Escaped'));
  assert.equal(row.querySelector('img'), null);
  assert.equal(row.lastElementChild.dataset.srRef, hostile);
  dom.window.close();
});
test('visible IDs in all portal tables, customer activity and storefront metadata are enhanced without reading hidden action values', async () => {
  const { dom, d, copied } = setup(`<main id="view"><table><tr><th>Order</th><th>Tracking number</th><th>Invoice</th><th>GSTIN</th></tr><tr>
    <td>0123abcd</td><td>TRACK-9876</td><td><a class="btn s o" href="/api/v1/invoices/${SECOND}/pdf">SRTS-INV-202601-001</a></td><td>29*******X</td></tr></table>
    <div class="hit"><b>SRTS-RFQ-2026-00001</b><button data-open="${FULL}">View</button></div>
    <input type="hidden" value="${SECOND}"></main>
    <dialog><h3>SRTS-QTN-202601-001</h3><ul class="cd-list"><li><b>SRTS-TKT-202601-001</b></li></ul></dialog>
    <p class="pc-meta">Example model <span>·</span> EXAMPLE-SKU-123</p><p class="pd-identity">Example <span>· SV-TEST-001</span></p>`);
  await wait();
  const refs = [...d.querySelectorAll('button[data-sr-ref]')].map(b => b.dataset.srRef);
  assert.deepEqual(new Set(refs), new Set(['TRACK-9876','SRTS-INV-202601-001','SRTS-RFQ-2026-00001','SRTS-QTN-202601-001','SRTS-TKT-202601-001','EXAMPLE-SKU-123','SV-TEST-001']));
  const link = d.querySelector('a.btn'); assert.match(link.getAttribute('href'), new RegExp(SECOND));
  let opened = 0; link.addEventListener('click', e => { e.preventDefault(); opened++; });
  link.nextElementSibling.click(); await wait();
  assert.deepEqual(copied, ['SRTS-INV-202601-001']); assert.equal(opened, 0); link.click(); assert.equal(opened, 1);
  d.querySelector('#view .hit').insertAdjacentHTML('beforeend','<span>SRTS-AMC-2026-00002</span>'); await wait();
  assert.equal(d.querySelectorAll('[data-sr-ref="SRTS-AMC-2026-00002"]').length, 1);
  await wait(); assert.equal(d.querySelectorAll('[data-sr-ref="SRTS-AMC-2026-00002"]').length, 1);
  dom.window.close();
});
test('the related order selector retains the selected value and copies the selected full ID', async () => {
  const { dom, w, d, copied } = setup(`<main id="view"><select id="to"><option value="">None</option><option value="${FULL}">Order 12345678</option><option value="${SECOND}">Order 87654321</option></select><button type="button" data-sr-ref-select="to" disabled>Copy selected order ID</button></main>`);
  const select = d.querySelector('select'), b = d.querySelector('button');
  assert.equal(b.disabled, true);
  select.value = SECOND; select.dispatchEvent(new w.Event('change', { bubbles:true }));
  assert.equal(b.disabled, false); assert.equal(b.title, SECOND); assert.equal(select.title, SECOND);
  b.click(); await wait();
  assert.deepEqual(copied, [SECOND]); assert.equal(select.value, SECOND);
  select.value = ''; select.dispatchEvent(new w.Event('change', { bubbles:true })); assert.equal(b.disabled, true);
  dom.window.close();
});
test('clipboard permission denial offers the full value for manual copying, not its abbreviation', async () => {
  const { dom, w, d } = setup('<dialog open><div id="row"></div></dialog>');
  Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async () => { throw new Error('denied'); } } });
  d.execCommand = () => false;
  d.querySelector('#row').innerHTML = w.SRTSRefs.html(FULL, '12345678', 'order ID');
  d.querySelector('.sr-ref').click(); await wait();
  const input = d.querySelector('dialog .sr-ref-feedback input');
  assert.equal(input.value, FULL); assert.equal(input.readOnly, true);
  assert.equal(input.selectionEnd, FULL.length);
  assert.equal(d.querySelector('.sr-ref-clipboard'), null);
  d.querySelector('.sr-ref-feedback button').click();
  assert.equal(d.querySelector('.sr-ref-feedback'), null);
  dom.window.close();
});
test('standalone product page loads the same helper via its exact SRI/CSP hash, with no pagination', async () => {
  const { PRODUCT_CSP, renderProduct } = await import('../src/productPages.js');
  const hash = 'sha256-' + createHash('sha256').update(script).digest('base64');
  assert.ok(PRODUCT_CSP.includes("'" + hash + "'"));
  assert.doesNotMatch(PRODUCT_CSP, /unsafe-inline|unsafe-eval/);
  const html = renderProduct({ sku:'SRTS-TEST-001', name:'Example device', model:'Example', brand:'Fixture', section:'Networking', kind:'product', price_type:'quote_required', hsn_sac:'8517', gst_bps:1800 }, [], '', null, []);
  assert.ok(html.includes('integrity="' + hash + '"'));
  assert.match(html, /record-ui\.css\?v=/);
  const { dom, d } = setup('<body class="pp-page"><dl class="facts"><div><dt>SKU</dt><dd>EXAMPLE-SKU-333</dd></div></dl><table><tr><th>A</th><th>B</th></tr>'+Array.from({length:30},()=>'<tr><td>1</td><td>2</td></tr>').join('')+'</table></body>');
  await wait(); assert.ok(d.querySelector('[data-sr-ref="EXAMPLE-SKU-333"]')); assert.equal(d.querySelector('.sr-pages'), null);
  dom.window.close();
});
test('static storefront publication injects the shared assets before applying the build fingerprint', () => {
  const deploy = fs.readFileSync(new URL('../deploy/linux/lib/deployment.sh', import.meta.url), 'utf8');
  assert.match(deploy, /record_head\+='[^']*\/assets\/store\/table-pages\.js/);
  assert.match(deploy, /record_head\+='[^']*\/assets\/store\/record-ui\.css/);
  assert.match(deploy, /-e "s#<\/head>#\$record_head<\/head>#"/); // applied in the same sed pass as the clean-route rewrites
});
