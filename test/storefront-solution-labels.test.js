import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const c=vm.createContext({TextEncoder,atob});
for(const file of ['solution-engine.js','solution-network.js','solution-advanced-network.js','solution-export.js'])vm.runInContext(fs.readFileSync(new URL('../assets/store/'+file,import.meta.url),'utf8'),c);
const M=c.SriRangaPlanner,E=c.SriRangaPlanExport;
const ctx={save(){},restore(){},measureText:t=>({width:String(t).length*5.5})};
const p=M.calculate('growing',M.defaults('growing'));
const overlaps=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
const within=b=>b.x>=3&&b.y>=28&&b.x+b.w<=997&&b.y+b.h<=570;
const plain=a=>JSON.parse(JSON.stringify(a));
function noOverlap(labels,boxes=[]){
  for(const [i,l] of labels.entries()){
    assert.ok(within(l),JSON.stringify(l));
    for(const b of [...labels.slice(i+1),...boxes])assert.ok(!overlaps(l,b),JSON.stringify([l,b]));
  }
}
test('dense floor labels are bounded, deterministic, prioritize selected device and preserve annotations',()=>{
  const d=M.diagrams(p).visual;
  d.nodes=Array.from({length:20},(_,i)=>({id:'dev'+i,type:'Access point',label:'Conference wireless access point '+i,x:260+(i%5)*43,y:185+Math.floor(i/5)*43}));
  d.shapes=[{id:'room',type:'Room',label:'Large conference room',x1:200,y1:120,x2:570,y2:390,roomUse:'meeting'},{id:'note',type:'Text',label:'Explicit annotation',x1:350,y1:155,x2:350,y2:155}];d.links=[];
  const selected=d.nodes.at(-1).id,before=JSON.stringify(d);
  const layout=E.floorLabelLayout(ctx,d,d.shapes,p,selected);
  assert.equal(layout.devices[0].id,selected);
  assert.ok(layout.devices.length>5);assert.ok(layout.rooms.length);
  const labels=[...layout.rooms,...layout.devices];
  const nodeBoxes=d.nodes.map(n=>({x:n.x-18,y:n.y-18,w:36,h:36}));
  noOverlap(labels,[...nodeBoxes,{x:354,y:138,w:'Explicit annotation'.length*5.5,h:15}]);
  assert.deepEqual(plain(layout),plain(E.floorLabelLayout(ctx,d,d.shapes,p,selected)));
  assert.equal(JSON.stringify(d),before);
});
test('a device with blocked cardinal placements receives a dashed leader to a free diagonal label',()=>{
  const d=M.diagrams(p).visual;d.shapes=[];d.links=[];
  d.nodes=[[500,300],[500,345],[545,300],[500,255],[455,300]].map(([x,y],i)=>({id:'ap'+i,type:'Access point',label:'AP '+i,x,y}));
  const label=E.floorLabelLayout(ctx,d,[],p,'ap0').devices.find(x=>x.id==='ap0');
  assert.ok(label?.leader,JSON.stringify(label));assert.equal(label.leader.length,2);
  assert.ok(label.leader[1].x>=label.x&&label.leader[1].x<=label.x+label.w);
});
test('all views place links without collisions; an impossible label is omitted, never drawn on a symbol',()=>{
  for(const key of ['logical','physical','visual']){
    const nodes=[{id:'a',x:100,y:300,type:'Switch'},{id:'b',x:900,y:300,type:'Firewall'},{id:'c',x:500,y:300,type:'Server'}];
    const drawing={nodes,scaled:key==='visual'};
    const route=[{x:180,y:300},{x:820,y:300}];
    const records=Array.from({length:12},(_,index)=>({index,edge:{from:'a',to:'b',label:'Detailed network connection '+index},route}));
    const reserves=nodes.map(n=>{const {w,h}=E.nodeBounds(key,n);return {x:n.x-w/2,y:n.y-h/2,w,h};});
    reserves.push({x:375,y:280,w:80,h:40});
    const before=JSON.stringify(records),labels=E.linkLabelLayout(ctx,key,drawing,records,reserves);
    assert.ok(labels.length>0,key);assert.ok(labels.length<records.length,key);
    noOverlap(labels,reserves);
    assert.ok(labels.every(l=>Math.abs(l.y+l.h/2-300)<1e-9),key);
    assert.deepEqual(plain(labels),plain(E.linkLabelLayout(ctx,key,drawing,records,reserves)));
    assert.equal(JSON.stringify(records),before);
    const impossible=[{index:99,edge:{from:'a',to:'a',label:'Never overlay a device'},route:[{x:95,y:300},{x:105,y:300}]}];
    assert.equal(E.linkLabelLayout(ctx,key,drawing,impossible,reserves).length,0,key);
  }
});
test('compact labels do not remove the full names or links from document schedules',()=>{
  const d=M.diagrams(p);
  d.logical.nodes[0].label='Long customer-defined logical infrastructure component name';
  d.logical.links[0].label='Full customer-defined connection description for export';
  const report=E.report(p,d,'');
  const schedules=JSON.stringify(report.rows.at(-1));
  assert.match(schedules,/Long customer-defined logical infrastructure component name/);
  assert.match(schedules,/Full customer-defined connection description for export/);
  assert.match(JSON.stringify(report.rows),/Dense views may shorten or omit display labels/);
});
