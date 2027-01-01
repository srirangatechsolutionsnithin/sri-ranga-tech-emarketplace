// The storefront still sends requests to Formspree and now also posts the same request to our own server (which emails the business over SMTP).
import test from 'node:test'; import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';
import { storefrontSource } from './support/storefront.js';
const html = storefrontSource().replace('name="emarket-account" content=""', 'name="emarket-account" content="/account/"');
const wait = (ms = 30) => new Promise(r => setTimeout(r, ms));
async function run({ formspree = true, mine = true }) {
  const calls = [], vc = new VirtualConsole(); vc.on('jsdomError', () => {});
  const dom = new JSDOM(html, { url: 'https://shop.test/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) {
    w.scrollTo = () => {}; w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {} }));
    w.fetch = async (u, o = {}) => { calls.push({ u: String(u), o }); if(String(u).endsWith('/me'))return {ok:false,status:401,json:async()=>({error:'unauthenticated'})}; const ok = String(u).includes('formspree') ? formspree : String(u).includes('/public/enquiry') ? mine : true; if (!ok) throw new Error('down'); return { ok: true, status: 202, json: async () => ({}) }; };
  } });
  await wait(100); const d = dom.window.document, f = d.querySelector('#af');
  for (const [k, v] of Object.entries({ business: 'Fixture Organisation', name: 'Test Contact', phone: '0000000000', email: 'contact@example.invalid', location: 'Fixture Location', users: '25', notes: 'Hi' })) f.querySelector(`[name=${k}]`).value = v;
  f.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); await wait(150);
  return { calls, msg: d.querySelector('#am').textContent };
}
test('a request goes to Formspree and to our own endpoint; the visitor sees success', async () => {
  const { calls, msg } = await run({}); assert.ok(calls.some(c => c.u === 'https://formspree.io/f/xppqjgya'), 'Formspree still used');
  const m = calls.find(c => c.u === '/api/v1/public/enquiry'); assert.ok(m, 'own endpoint used'); const b = JSON.parse(m.o.body);
  assert.equal(b.type, 'audit'); assert.equal(b.business, 'Fixture Organisation'); assert.equal(b.email, 'contact@example.invalid'); assert.match(msg, /Request sent/);
});
test('success when only one route works, an error only when both fail', async () => {
  assert.match((await run({ formspree: false })).msg, /Request sent/); assert.match((await run({ mine: false })).msg, /Request sent/);
  assert.match((await run({ formspree: false, mine: false })).msg, /could not send/);
});
