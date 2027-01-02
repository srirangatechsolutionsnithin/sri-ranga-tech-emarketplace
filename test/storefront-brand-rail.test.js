import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { storefrontSource } from './support/storefront.js';
import { BRAND_LOGOS, mountStoreAssets } from '../src/storefront.js';

test('bundled brand marks are small PNGs served from the exact same-origin allowlist',()=>{
  const routes=[];mountStoreAssets({get:(path,h)=>routes.push({path,h})});
  const route=routes.find(r=>r.path==='/assets/store/brand-logos/v1/:name');
  const call=name=>{let rejected=false;const res={headers:{},set(h){Object.assign(this.headers,h);return this},send(b){this.body=b}};route.h({params:{name}},res,()=>{rejected=true});return {res,rejected}};
  let bytes=0;
  for(const name of BRAND_LOGOS){
    const {res,rejected}=call(name);assert.equal(rejected,false,name);assert.equal(res.headers['Content-Type'],'image/png');
    assert.equal(res.headers['X-Content-Type-Options'],'nosniff');assert.match(res.headers['Cache-Control'],/immutable/);
    assert.equal(res.body.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.deepEqual(res.body,fs.readFileSync(new URL('../assets/store/brand-logos/v1/'+name,import.meta.url)));bytes+=res.body.length;
  }
  assert.equal(BRAND_LOGOS.length,13);assert.ok(bytes<180*1024);
  for(const bad of ['nope.png','../store.js','constructor','__proto__','cisco.svg','cisco.png/../../app.js'])assert.equal(call(bad).rejected,true,bad);
  assert.match(fs.readFileSync(new URL('../deploy/linux/lib/deployment.sh',import.meta.url),'utf8'),/brand-logos\/v1\/\*\.png/);
});

test('brand cards show live counts, bundled marks, safe fallback and existing product filtering',async(t)=>{
  const errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));vc.on('error',e=>errors.push(String(e)));
  const dom=new JSDOM(storefrontSource(),{url:'https://shop.test/',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){w.fetch=async()=>({ok:false,status:404,json:async()=>({})});w.scrollTo=()=>{};}});
  t.after(()=>dom.window.close());const w=dom.window,d=w.document;
  await new Promise(r=>setTimeout(r,120));
  const counts=JSON.parse(w.eval('JSON.stringify(Object.fromEntries([...new Set(P.map(x=>x.br))].map(b=>[b,P.filter(x=>x.br===b).length])))'));
  const cards=[...d.querySelectorAll('#brands>.btile')];assert.equal(cards.length,Object.keys(counts).length);
  assert.deepEqual(cards.map(c=>c.dataset.brand),Object.keys(counts).sort((a,b)=>a.localeCompare(b)));
  for(const card of cards){
    const brand=card.dataset.brand,n=counts[brand];
    assert.equal(card.querySelector('.btile-title').textContent,brand);
    assert.equal(card.querySelector('.btile-count').textContent,n+' SKU'+(n===1?'':'s'));
    assert.ok(card.querySelector('.btile-logo'));
    const logo=card.querySelector('.btile-img');assert.ok(logo,brand);assert.ok(BRAND_LOGOS.includes(logo.getAttribute('src').split('/').pop()));
    assert.equal(logo.getAttribute('alt'),'');assert.equal(logo.loading??logo.getAttribute('loading'),'lazy');
  }
  const cisco=d.querySelector('#brands [data-brand="Cisco"]'),mark=cisco.querySelector('.btile-img');
  mark.dispatchEvent(new w.Event('error'));assert.equal(cisco.querySelector('.btile-img'),null);assert.ok(cisco.querySelector('.btile-fallback').textContent);
  w.eval('init()');assert.equal(d.querySelector('#brands [data-brand="Cisco"]'),cisco,'unchanged lists do not reset the rail');
  cisco.click();assert.equal(w.location.pathname,'/catalogue');assert.equal(w.location.hash,'');assert.equal(w.eval('st.b'),'Cisco');assert.match(d.querySelector('#cnt').textContent,new RegExp('^'+counts.Cisco+' of '));
  w.eval(`{const p={...P[0],id:'TEST-BRAND-001',br:'New <vendor>',n:'New test product'}; P.push(p); byId[p.id]=p; init();}`);
  const added=[...d.querySelectorAll('#brands>.btile')].find(c=>c.dataset.brand==='New <vendor>');
  assert.ok(added);assert.equal(added.querySelector('.btile-title').textContent,'New <vendor>');assert.equal(added.querySelector('.btile-count').textContent,'1 SKU');assert.equal(added.querySelector('img'),null);assert.ok(added.querySelector('.btile-fallback'));assert.equal(added.querySelector('vendor'),null);
  added.click();assert.equal(w.eval('st.b'),'New <vendor>');assert.match(d.querySelector('#cnt').textContent,/^1 of /);
  assert.deepEqual(errors,[]);
});
