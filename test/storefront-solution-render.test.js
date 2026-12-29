import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const c=vm.createContext({});vm.runInContext(fs.readFileSync(new URL('../assets/store/solution-render.js',import.meta.url),'utf8'),c);
const {frameQueue}=c.SriRangaPlannerRender;
function harness(){
 let scope={s:{},scene:{},key:'visual'},next=0;const requested=new Map(),cancelled=[],renders=[];
 const q=frameQueue({request:cb=>{requested.set(++next,cb);return next;},cancel:id=>cancelled.push(id),
  valid:t=>t.s===scope.s&&t.scene===scope.scene&&t.key===scope.key,
  render:(t,full)=>renders.push({key:t.key,scene:t.scene,full})});
 return {q,requested,cancelled,renders,scope:()=>scope,switch:v=>{scope={...scope,...v};}};
}
test('render queue combines burst events and prioritizes a full scene over camera-only changes',()=>{
 const h=harness();
 for(let i=0;i<100;i++)h.q.schedule(h.scope(),i===12);
 assert.equal(h.requested.size,1);assert.equal(h.renders.length,0);
 h.requested.get(1)();assert.equal(h.renders.length,1);assert.equal(h.renders[0].full,true);
 for(let i=0;i<20;i++)h.q.schedule(h.scope(),false);
 h.requested.get(2)();assert.equal(h.renders.length,2);assert.equal(h.renders[1].full,false);
});
test('immediate changes flush the newest full scene and suppress queued callbacks even if already dispatched',()=>{
 const h=harness();h.q.schedule(h.scope(),true);h.q.immediate(h.scope(),false);
 assert.deepEqual(h.cancelled,[1]);assert.equal(h.renders.length,1);assert.equal(h.renders[0].full,true);
 h.requested.get(1)();assert.equal(h.renders.length,1);
 h.q.schedule(h.scope(),true);h.q.clear();h.requested.get(2)();assert.equal(h.renders.length,1);
});
test('old project, view and scene callbacks cannot repaint new content; a new scope schedules independently',()=>{
 const h=harness();
 for(const change of [{key:'physical'},{scene:{}},{s:{}}]){
  const old=h.requested.size+1;h.q.schedule(h.scope(),true);h.switch(change);
  const before=h.renders.length;
  h.q.schedule(h.scope(),false);h.requested.get(old)();assert.equal(h.renders.length,before);
  h.requested.get(old+1)();assert.equal(h.renders.length,before+1);assert.equal(h.renders.at(-1).key,h.scope().key);
 }
 h.q.schedule(h.scope(),true);h.switch({key:'logical'});h.requested.get(h.requested.size)();
 assert.equal(h.renders.length,3,'invalid scope alone also drops callback');
});
test('no animation-frame API retains synchronous rendering',()=>{
 const calls=[],q=frameQueue({valid:()=>true,render:(t,full)=>calls.push(full)});
 q.schedule({},true);q.schedule({},false);assert.deepEqual(calls,[true,false]);
});
test('renderer is loaded before workspace and is included in static deployment build fingerprint',()=>{
 const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const html=read('sri-ranga-emarket.html');assert.ok(html.indexOf('/assets/store/solution-render.js')>html.indexOf('/assets/store/solution-ux.js'));assert.ok(html.indexOf('/assets/store/solution-render.js')<html.indexOf('/assets/store/solution-workspace.js'));
 assert.match(read('deploy/linux/lib/deployment.sh'),/solution-ux\.js solution-render\.js solution-workspace\.js/);
 assert.match(read('scripts/check-files.js'),/assets\/store\/solution-render\.js/);
});

test('selection module loads before the UI and is included in the static deployment fingerprint',()=>{
 const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const html=read('sri-ranga-emarket.html');const start=html.indexOf('/assets/store/solution-selection.js');assert.ok(start>=0&&start<html.indexOf('/assets/store/solution-ux.js'));
 assert.match(read('deploy/linux/lib/deployment.sh'),/solution-selection\.js solution-ux\.js/);
 assert.match(read('scripts/check-files.js'),/assets\/store\/solution-selection\.js/);
});
