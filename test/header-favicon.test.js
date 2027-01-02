import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { STORE_ASSETS, LEGAL_PAGES, mountStoreAssets, storefrontHtml, STORE_CSP, LEGAL_CSP } from '../src/storefront.js';
import { renderIndex, PRODUCT_CSP } from '../src/productPages.js';

const filename='sri-ranga-favicon-48-v1.png', asset='/assets/store/'+filename;
const read=(name,encoding='utf8')=>fs.readFileSync(new URL('../'+name,import.meta.url),encoding);
const icon=html=>{
  const tag=html.match(/<link rel="icon" type="image\/png" sizes="48x48" href="([^"]+)">/);
  assert.ok(tag,'favicon is explicitly declared');
  assert.equal(tag[1].split('?')[0],asset);
  assert.equal((html.match(/rel="icon"/g)||[]).length,1);
  return tag[1];
};
test('all public eMarket pages use one optimized versioned favicon',()=>{
  assert.equal(icon(read('sri-ranga-emarket.html')),asset);
  assert.match(icon(storefrontHtml()),/\?v=[\da-f]{10}$/);
  for(const name of LEGAL_PAGES)icon(read('legal/'+name+'.html'));
  icon(renderIndex([], 'https://example.test'));
  for(const csp of [STORE_CSP,LEGAL_CSP,PRODUCT_CSP])assert.match(csp,/img-src 'self'/);
});
test('48px (a multiple of 48, as Google requires) RGBA favicon is smaller than the original and is served by the allowlist',()=>{
  const png=read('assets/store/'+filename,null);
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16),48);assert.equal(png.readUInt32BE(20),48);assert.equal(png[25],6);
  assert.ok(png.length<read('assets/store/logo.png',null).length/4);
  assert.equal(STORE_ASSETS[filename],'image/png');
  const routes=[];mountStoreAssets({get(p,h){routes.push({p,h});}});
  const handler=routes.find(r=>r.p==='/assets/store/:name').h;
  const res={headers:{},set(h){Object.assign(this.headers,h);return this},send(body){this.body=body;return this}};
  handler({params:{name:filename}},res,()=>assert.fail('favicon should be served'));
  assert.equal(res.headers['Content-Type'],'image/png');
  assert.equal(res.headers['X-Content-Type-Options'],'nosniff');assert.deepEqual(res.body,png);
});
test('only the header rows receive modest padding; shared control tokens and sticky behavior remain',()=>{
  const css=read('assets/store/store.css'),product=read('assets/store/product-page.css');
  assert.match(css,/\.bar-in\{display:flex;align-items:center;gap:var\(--sp-3\);padding-block:\.4rem\}/);
  assert.match(css,/#mainnav\{display:flex;align-items:center;gap:var\(--sp-1\);padding-block:\.2rem\}/);
  assert.match(css,/#mainnav\{flex-direction:column;align-items:stretch;gap:0;padding-block:\.2rem\}/);
  assert.match(css,/header\.site\{position:sticky;top:-2\.25rem/);
  assert.match(css,/#mainnav>a,\.mt\{[^}]*min-height:var\(--ui-nav\);padding:\.1rem \.45rem/);
  assert.match(product,/\.pp-nav \{[^}]*padding-block: \.2rem;/);
});
