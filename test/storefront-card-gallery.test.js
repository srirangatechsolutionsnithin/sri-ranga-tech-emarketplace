import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';
import { storefrontSource } from './support/storefront.js';
const sku = 'SRTS-FW-SOP-XGS-8500';
const other = 'SRTS-FW-SOP-XGS-88';
const base = 'https://cdn.example.test/products/';
const local = '/assets/store/product-images/';
const row = (file, hash = '12345678') => [file, 1600, 1200, hash];
const i = {[sku]:row('front.webp'),[sku+'.g2']:row('rear.webp'),[sku+'.g4']:row('angle.webp'),
  [sku+'.g5']:row('rear.webp'),[other]:row('one.webp'),['MISSING.g2']:row('orphan.webp')};
const wait = ms => new Promise(r => setTimeout(r, ms));
async function setup() {
  const errors = [], vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(e.message));
  const dom = new JSDOM(storefrontSource(), { url:'https://shop.test/',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,
    beforeParse(w) {w.fetch=async url=>({ok:String(url).endsWith('manifest.json'),json:async()=>({i,base,s:{[sku]:[[640,'front-640.webp']]}})});
      w.scrollTo=()=>{};w.matchMedia=()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});w.IntersectionObserver=class{observe(){}disconnect(){}unobserve(){}};}});
  await wait(100);
  const w = dom.window, q = w.document.querySelector('#q');
  // Use the normal search input to locate the exact SKU regardless of initial pagination.
  const search = q || w.document.querySelector('input[placeholder*="SKU"]');
  assert.ok(search); search.value=sku; search.dispatchEvent(new w.Event('input',{bubbles:true})); await wait(250);
  const box=w.document.querySelector('[data-card-gallery="'+sku+'"]');
  assert.ok(box, 'approved gallery card rendered'); return {dom,w,box,errors};
}
function touch(w, el, type, x, y) {
  const ev=new w.Event(type,{bubbles:true}); Object.defineProperties(ev,{touches:{value:type==='touchstart'?[{clientX:x,clientY:y}]:[]},changedTouches:{value:[{clientX:x,clientY:y}]}});
  el.dispatchEvent(ev);
}
test('approved multi-view card: arrows, keyboard, swipe, responsive primary and quote', async () => {
  const {dom,w,box,errors}=await setup(); try {
    const img=box.querySelector('img'), next=box.querySelector('[data-gallery-step="1"]'), prev=box.querySelector('[data-gallery-step="-1"]');
    assert.equal(img.src,base+'front.webp?v=12345678');assert.match(img.srcset,/front-640/);
    assert.equal(box.querySelector('.pc-gallery-count').textContent,'1 / 3');
    next.click();assert.match(img.src,/rear\.webp/);assert.equal(img.srcset,'');
    next.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));assert.match(img.src,/angle\.webp/);
    touch(w,img,'touchstart',150,100);touch(w,img,'touchend',50,105);assert.match(img.src,/front\.webp/);
    touch(w,img,'touchstart',150,100);touch(w,img,'touchend',140,200);assert.match(img.src,/front\.webp/);
    prev.click();assert.match(img.src,/angle\.webp/);
    box.closest('article').querySelector('[data-add]').click();assert.equal(JSON.parse(w.localStorage.getItem('sr_cart'))[sku],1);
    assert.deepEqual(errors,[]);
  } finally {dom.window.close();}
});
test('failed extra falls back to origin, then to primary; single and orphan views have no arrows', async()=>{
  const {dom,w,box,errors}=await setup();try{
    const img=box.querySelector('img');box.querySelector('[data-gallery-step="1"]').click();
    img.dispatchEvent(new w.Event('error'));assert.equal(img.getAttribute('src'),local+'rear.webp?v=12345678');
    img.dispatchEvent(new w.Event('error'));assert.match(img.src,/front\.webp/);assert.equal(box.querySelector('.pc-gallery-count').textContent,'1 / 2');
    const markup=w.SRTSCardGallery.markup('<div class="pc-img"></div>',{id:other,n:'Single'},i,{},base,local,String);assert.doesNotMatch(markup,/data-gallery-step/);
    assert.doesNotMatch(w.SRTSCardGallery.markup('<div class="pc-img"></div>',{id:'MISSING',n:'Missing'},i,{},base,local,String),/data-gallery-step/);
    assert.deepEqual(errors,[]);
  }finally{dom.window.close();}
});

test('approved product and service images open a full image viewer independently of quote actions', async()=>{
  const {dom,w,box,errors}=await setup();try{
    if(!w.HTMLDialogElement.prototype.showModal)w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
    if(!w.HTMLDialogElement.prototype.close)w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
    box.querySelector('img').click();
    const dialog=w.document.querySelector('.sr-photo-viewer'); assert.ok(dialog.open);
    assert.match(dialog.querySelector('img').src,/front-640\.webp/);
    dialog.querySelector('[data-viewer-step="1"]').click(); assert.match(dialog.querySelector('img').src,/rear\.webp/);
    dialog.querySelector('[data-viewer-close]').click(); assert.equal(dialog.open,false);
    assert.equal(JSON.parse(w.localStorage.getItem('sr_cart')||'{}')[sku],undefined);
    const holder=w.document.createElement('div');holder.innerHTML=w.SRTSCardGallery.markup('<div class="pc-img"><img class="pc-photo"></div>',{id:'SV-TEST',n:'Service'}, {'SV-TEST':row('service.webp')},{},base,local,String);
    w.document.body.append(holder); assert.equal(holder.querySelectorAll('[data-gallery-step]').length,0);holder.querySelector('img').click();
    assert.equal(dialog.open,true); assert.match(dialog.querySelector('img').src,/service\.webp/); assert.deepEqual(errors,[]);
  }finally{dom.window.close();}
});
