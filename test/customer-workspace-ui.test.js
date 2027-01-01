import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';
import { storefrontSource } from './support/storefront.js';
import { validateProject, validateWorkspace } from '../src/routes/customer-workspace.js';

test('planner workspace validates and canonicalises bounded data, rejects prototype keys and active image markup',()=>{
  const p=globalThis.SriRangaPlanner,requirements={...p.defaults('network'),project:'Test plan',unused:'not stored'},plan=p.calculate('network',requirements);
  const data={version:1,mode:'network',requirements,diagrams:p.diagrams(plan),notes:'Test'};
  const saved=validateProject(JSON.stringify(data),'network');
  assert.equal(saved.requirements.project,'Test plan');assert.equal(saved.requirements.unused,undefined);
  assert.equal(validateProject(JSON.stringify(data),'cctv'),null);
  assert.equal(validateProject(JSON.stringify(data).replace('"unused":','"__proto__":'),'network'),null);
  assert.equal(validateWorkspace('saved',['SV-NET-001']),true);
  assert.equal(validateWorkspace('saved',['SV-NET-001','SV-NET-001']),false);
  assert.equal(validateWorkspace('logo','data:image/svg+xml;base64,AAAA'),false);
  assert.equal(validateWorkspace('logo','https://example.invalid/logo.png'),false);
});
const html=storefrontSource().replace('name="emarket-account" content=""','name="emarket-account" content="/account/"');
const user={id:'00000000-0000-4000-8000-000000000001',role:'customer',csrfToken:'fixture-only',email:'fixture@example.invalid',billing_state:'29'};
const mockState=()=>({basket:{items:[{sku:'SV-SRV-002',qty:1}],revision:1},saved:{value:['SV-SRV-002'],revision:1},comparison:{value:[],revision:0},plan_note:{value:null,revision:0},logo:{value:null,revision:0}});
async function shop(state,conflict=false){
  const calls=[],errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
  const response=(status,body)=>({status,ok:status<400,json:async()=>structuredClone(body)});
  const dom=new JSDOM(html,{url:'https://fixture.example.invalid/#services',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
    w.scrollTo=()=>{};w.confirm=()=>true;
    w.localStorage.setItem('sr_cart',JSON.stringify({'SV-NET-001':7}));w.localStorage.setItem('sr_wish',JSON.stringify(['SV-NET-001']));
    w.fetch=async(url,opts={})=>{
      const path=String(url),method=opts.method||'GET';calls.push({path,method,headers:opts.headers,body:opts.body});
      if(path==='/api/v1/me')return response(200,user);
      if(path==='/api/v1/me/workspace')return response(200,Object.fromEntries(['saved','comparison','plan_note','logo'].map(k=>[k,state[k]])));
      if(path==='/api/v1/basket'&&method==='GET')return response(200,state.basket);
      if(path==='/api/v1/basket'&&method==='PUT'){const b=JSON.parse(opts.body);if(conflict||b.revision!==state.basket.revision)return response(409,{error:'workspace_conflict'});state.basket={items:b.items,revision:b.revision+1};return response(200,{...state.basket,rejected:[]});}
      if(path.startsWith('/api/v1/me/workspace/')&&method==='PUT'){const k=path.split('/').at(-1),b=JSON.parse(opts.body);if(conflict||b.revision!==state[k].revision)return response(409,{error:'workspace_conflict'});state[k]={value:b.value,revision:b.revision+1};return response(200,state[k]);}
      return response(404,{});
    };
  }});
  const w=dom.window;
  assert.equal(await w.SRAccountWorkspace.ready,'customer');
  return {w,d:w.document,calls,errors,close:()=>w.close()};
}
test('signed-in storefront reads server lists, saves with account identity, and never writes guest data',async()=>{
  const state=mockState(),a=await shop(state);
  try{
    assert.deepEqual(a.errors,[]);assert.equal(a.d.querySelector('#cn').textContent,'1');
    assert.equal(a.d.querySelector('[data-wish="SV-SRV-002"]').getAttribute('aria-pressed'),'true');
    assert.equal(a.d.querySelector('[data-wish="SV-NET-001"]').getAttribute('aria-pressed'),'false');
    a.d.querySelector('[data-wish="SV-NET-001"]').click();a.d.querySelector('[data-add="SV-NET-001"]').click();await a.w.SRAccountWorkspace.flush();
    assert.ok(state.saved.value.includes('SV-NET-001'));assert.equal(state.basket.items.length,2);
    assert.deepEqual(JSON.parse(a.w.localStorage.getItem('sr_cart')),{'SV-NET-001':7});
    assert.ok(a.calls.filter(c=>c.method==='PUT').every(c=>c.headers['x-workspace-account']===user.id&&c.headers['x-csrf-token']===user.csrfToken));
    const b=await shop(state);try{assert.equal(b.d.querySelector('#cn').textContent,'2');assert.equal(b.d.querySelector('[data-wish="SV-NET-001"]').getAttribute('aria-pressed'),'true');}finally{b.close();}
  }finally{a.close();}
});
test('conflict is visible and does not fall back to device storage',async()=>{
  const t=await shop(mockState(),true);
  try{t.d.querySelector('[data-add="SV-NET-001"]').click();await t.w.SRAccountWorkspace.flush();assert.match(t.d.querySelector('#sr-workspace-notice').textContent,/another device/i);assert.deepEqual(JSON.parse(t.w.localStorage.getItem('sr_cart')),{'SV-NET-001':7});}finally{t.close();}
});
