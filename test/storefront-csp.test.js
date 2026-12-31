// F-10: the storefront must not need inline script or style. The page references assets/store/* and its CSP has no 'unsafe-inline'.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { STORE_CSP, STORE_ASSETS, SPECIFICATION_ASSETS, REPORT_IMAGES, OCR_ASSETS, OCR_WORKER, OCR_WORKER_CSP, UI_FONT_FILES, LEGAL_CSP, mountStoreAssets, withUiFont, stampBuild } from '../src/storefront.js';
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const html = read('sri-ranga-emarket.html');

test('the page has no inline <script>, no <style> block, no inline event attributes and no style attributes', () => {
  assert.deepEqual(html.match(/<script(?![^>]*\bsrc=)(?![^>]*type="application\/ld\+json")[^>]*>/g) || [], []);
  assert.equal(/<style[\s>]/i.test(html), false);
  assert.equal(/\son[a-z]+\s*=\s*["']/i.test(html), false);
  assert.equal(/\sstyle\s*=\s*["']/i.test(html), false);
  assert.equal(/javascript:/i.test(html), false);
});
test('every referenced store asset exists and only the known names are referenced', () => {
  const refs = [...stampBuild(html, "test-build").matchAll(/(?:src|href)="\/assets\/store\/([\w.-]+)\?v=test-build"/g)].map(m => m[1]);
  assert.deepEqual(refs.sort(), Object.keys(STORE_ASSETS).sort());
  for (const n of refs) assert.ok(read('assets/store/' + n).length > 50, n);
});
test('script and style code no longer assign inline style attributes or use eval', () => {
  const js = ['store-theme.js', 'product-details.js', 'shortlist.js', 'store.js', 'store-live.js', 'store-nav.js', 'solution-engine.js', 'solution-network.js', 'solution-advanced-network.js', 'solution-advanced-network-ui.js', 'solution-export.js', 'solution-systems-ui.js', 'solution-selection.js', 'solution-ux.js', 'solution-render.js', 'solution-workspace.js', 'scroll-rails.js', 'table-pages.js'].map(n => read('assets/store/' + n)).join('\n');
  assert.equal(/setAttribute\(\s*['"]style['"]/.test(js), false);
  assert.equal(/\beval\(|new Function\(/.test(js), false);
  assert.equal(/\sstyle\s*=\s*\\?["']/.test(js), false, 'markup built in script must not carry style attributes');
});
test('STORE_CSP has no unsafe-inline/unsafe-eval and keeps the other restrictions', () => {
  assert.doesNotMatch(STORE_CSP, /unsafe-/); assert.match(STORE_CSP, /script-src 'self';/); assert.match(STORE_CSP, /style-src 'self' https:\/\/fonts\.googleapis\.com;/);
  assert.match(STORE_CSP, /frame-ancestors 'none'/); assert.match(STORE_CSP, /base-uri 'none'/);
});
test('the asset route serves only allow-listed names with the right type and nosniff', () => {
  const routes = []; mountStoreAssets({ get: (p, h) => routes.push({ p, h }) }); const h = routes[0].h;
  const call = name => { const res = { headers: {}, set(o) { Object.assign(this.headers, o); return this; }, send(b) { this.body = b; } }; let nexted = false; h({ params: { name } }, res, () => { nexted = true; }); return { res, nexted }; };
  for (const [n, type] of Object.entries({ ...STORE_ASSETS, ...SPECIFICATION_ASSETS, ...REPORT_IMAGES })) { const { res, nexted } = call(n); assert.equal(nexted, false, n); assert.equal(res.headers['Content-Type'], type); assert.equal(res.headers['X-Content-Type-Options'], 'nosniff'); assert.ok(res.body.length > 50); }
  for (const bad of ['../../src/config.js', 'store.js/../../app.js', '..%2Fapp.js', 'constructor', '__proto__', 'toString', 'nope.js']) assert.equal(call(bad).nexted, true, bad);
});
test('nginx configs: storefront CSP has no unsafe-inline and the asset location exists', () => {
  for (const f of ['deploy/linux/nginx/emarket.conf', 'deploy/nginx-marketplace.conf']) {
    const s = read(f); assert.match(s, /location \^~ \/assets\/store\//, f);
    const csp = s.split('\n').find(l => l.includes('Content-Security-Policy') && l.includes('formspree')); assert.ok(csp, f); assert.doesNotMatch(csp, /unsafe-inline/, f);
  }
  assert.match(read('deploy/linux/lib/deployment.sh'), /publish_storefront_assets\(\)/);
});

test('embedded OCR assets are allowlisted with a worker-only WebAssembly CSP and correct binary MIME',()=>{
  const routes=[];mountStoreAssets({get:(p,h)=>routes.push(h)});
  for(const [name,type] of Object.entries(OCR_ASSETS)){
    const res={headers:{},set(o){Object.assign(this.headers,o);return this},send(b){this.body=b}};
    routes[0]({params:{name}},res,()=>assert.fail('Unexpected rejection: '+name));
    assert.equal(res.headers['Content-Type'],type);assert.equal(res.headers['X-Content-Type-Options'],'nosniff');
    assert.equal(res.headers['Content-Security-Policy'],name===OCR_WORKER?OCR_WORKER_CSP:undefined);
    if(name.endsWith('.wasm'))assert.equal(res.body.subarray(0,4).toString('hex'),'0061736d');
    if(name.endsWith('.gz'))assert.equal(res.body.subarray(0,2).toString('hex'),'1f8b');
  }
  assert.match(OCR_WORKER_CSP,/script-src 'self' 'wasm-unsafe-eval'/);assert.match(OCR_WORKER_CSP,/connect-src 'self'/);
  assert.doesNotMatch(STORE_CSP,/wasm-unsafe-eval/);
  for(const f of ['deploy/linux/nginx/emarket.conf','deploy/nginx-marketplace.conf']){
    const s=read(f);assert.equal((s.match(/wasm-unsafe-eval/g)||[]).length,1);
    assert.match(s,/location = \/assets\/store\/planner-ocr-worker-v7\.js/);
    assert.match(s,/application\/wasm/);assert.match(s,/application\/gzip/);
  }
});

test('planner PDF reuses only the three commercial-document font binaries via same-origin allowlist',()=>{
 const routes=[];mountStoreAssets({get:(p,h)=>routes.push(h)});
 const files=['Carlito-Regular.ttf','Carlito-Bold.ttf','Caladea-Bold.ttf'];
 for(const name of files){
  const res={headers:{},set(o){Object.assign(this.headers,o);return this},send(b){this.body=b}};
  routes[0]({params:{name}},res,()=>assert.fail('Unexpected rejection: '+name));
  assert.equal(res.headers['Content-Type'],'font/ttf');assert.equal(res.headers['X-Content-Type-Options'],'nosniff');
  assert.deepEqual(res.body,fs.readFileSync(new URL('../assets/fonts/'+name,import.meta.url)));
  assert.ok(read('assets/store/solution-workspace.css').includes('/assets/store/'+name));
  for(const f of ['deploy/linux/nginx/emarket.conf','deploy/nginx-marketplace.conf'])assert.ok(read(f).includes('location = /assets/store/'+name));
 }
 assert.match(STORE_CSP,/font-src 'self' https:\/\/fonts\.gstatic\.com/);
});

test('Google Sans v77 serves every pinned subset from the same origin and rejects other names',()=>{
 const routes=[];mountStoreAssets({get:(p,h)=>routes.push({p,h})});
 const fontRoute=routes.find(r=>r.p==='/assets/store/fonts/google-sans/v77/:name').h;
 const noticeRoute=routes.find(r=>r.p==='/assets/store/fonts/google-sans/:name').h;
 const call=(handler,name)=>{let rejected=false;const res={headers:{},set(o){Object.assign(this.headers,o);return this;},send(b){this.body=b;}};handler({params:{name}},res,()=>{rejected=true;});return {res,rejected};};
 const css=read('assets/store/google-sans.css'),refs=[...css.matchAll(/url\(\/assets\/store\/fonts\/google-sans\/v77\/([\w.-]+)\)/g)].map(m=>m[1]);
 assert.equal(UI_FONT_FILES.length,54);assert.deepEqual(refs.sort(),[...UI_FONT_FILES].sort());assert.doesNotMatch(css,/https?:\/\//);
 let total=0;
 for(const name of UI_FONT_FILES){const {res,rejected}=call(fontRoute,name);assert.equal(rejected,false,name);assert.equal(res.headers['Content-Type'],'font/woff2');assert.equal(res.headers['X-Content-Type-Options'],'nosniff');assert.match(res.headers['Cache-Control'],/immutable/);assert.equal(res.body.toString('ascii',0,4),'wOF2');assert.equal(res.body.readUInt32BE(8),res.body.length);total+=res.body.length;}
 assert.ok(total<3*1024*1024);assert.ok(call(fontRoute,'normal-latin.woff2/../../app.js').rejected);assert.ok(call(fontRoute,'constructor').rejected);assert.ok(call(fontRoute,'not-a-font.woff2').rejected);
 assert.match(call(noticeRoute,'OFL.txt').res.body.toString(),/SIL OPEN FONT LICENSE/i);assert.ok(call(noticeRoute,'../app.js').rejected);
 for(const f of ['sri-ranga-emarket.html','account/index.html','admin/index.html',...['terms','privacy','shipping','pricing','refund-cancellation','contact'].map(n=>'legal/'+n+'.html'),'src/productPages.js']){
  const h=f==='sri-ranga-emarket.html'?withUiFont(read(f)):f.startsWith('legal/')?withUiFont(read(f),{policy:true}):read(f);assert.match(h,/\/assets\/store\/google-sans\.css/);assert.match(h,/rel="preload" as="font" type="font\/woff2" href="\/assets\/store\/fonts\/google-sans\/v77\/normal-latin\.woff2" crossorigin/);assert.doesNotMatch(h,/href="https:\/\/fonts\.googleapis\.com/);
 }
 assert.match(LEGAL_CSP,/font-src 'self'/);assert.equal((read('src/app.js').match(/font-src 'self' https:\/\/fonts\.gstatic\.com/g)||[]).length,2);
 for(const f of ['deploy/linux/nginx/emarket.conf','deploy/nginx-marketplace.conf']){assert.match(read(f),/location \^~ \/assets\/store\/fonts\/google-sans\/v77\//);assert.match(read(f),/default_type font\/woff2/);}
 assert.match(read('deploy/linux/lib/deployment.sh'),/fonts\/google-sans\/v77\/\*\.woff2/);
});
