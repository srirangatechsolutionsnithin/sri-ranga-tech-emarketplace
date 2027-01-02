import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { IDBFactory } from 'fake-indexeddb';
const source=name=>fs.readFileSync(new URL('../assets/store/'+name,import.meta.url),'utf8');
function workspace(mode='network',db=new IDBFactory(),frameTest=false,brandedDropdowns=false){
 const dom=new JSDOM('<div id="v-home"></div><section id="solution-workspace"></section>',{url:'https://example.test/#solution-'+mode,runScripts:'outside-only'});
 const w=dom.window,doc=w.document,downloads=[],frames=new Map();let nextFrame=0,renders=0;
 if(frameTest){w.requestAnimationFrame=fn=>{frames.set(++nextFrame,fn);return nextFrame;};w.cancelAnimationFrame=id=>frames.delete(id);}
 const flushFrames=()=>{const batch=[...frames.values()];frames.clear();for(const fn of batch)fn(0);};
 Object.defineProperty(w,'indexedDB',{value:db});
 const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}}),measureText:s=>({width:s.length*6})},{get:(o,k)=>k in o?o[k]:()=>{}});
 w.HTMLCanvasElement.prototype.getContext=()=>ctx;
 w.HTMLElement.prototype.scrollIntoView=()=>{};
 w.confirm=()=>true;w.TextEncoder=TextEncoder;
 if(brandedDropdowns){const js=source('store.js'),start=js.indexOf('// ---------- glass dropdown'),end=js.indexOf('\n})();',start);w.eval('(()=>{'+js.slice(start,end)+'\n})();');}
 w.eval(source('page-routes.js'));w.eval(source('solution-engine.js'));w.eval(source('solution-network.js'));w.eval(source('solution-advanced-network.js'));w.eval(source('solution-advanced-network-ui.js'));w.eval(source('solution-export.js'));
 const realDiagram=w.SriRangaPlanExport.diagram;w.SriRangaPlanExport={...w.SriRangaPlanExport,diagram:(...args)=>{renders++;return realDiagram(...args);},exportFile:(format,plan,drawings,notes)=>downloads.push({format,plan,drawings:JSON.parse(JSON.stringify(drawings)),notes})};
 w.eval(source('solution-systems-ui.js'));w.eval(source('solution-selection.js'));w.eval(source('solution-ux.js'));w.eval(source('solution-render.js'));w.eval(source('solution-workspace.js'));
 const $=s=>doc.querySelector(s),click=s=>$(s).click(),set=(s,value)=>{const el=$(s);el.value=value;el.dispatchEvent(new w.Event('input',{bubbles:true}));el.dispatchEvent(new w.Event('change',{bubbles:true}));};
 const submit=s=>$(s).dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 const visible=()=>[...doc.querySelectorAll('[data-sp-panel]')].filter(p=>!p.hidden).map(p=>p.dataset.spPanel);
 return {dom,w,doc,$,click,set,submit,visible,downloads,frames,flushFrames,renderCount:()=>renders};
}

test('wizard locks steps until validated; one panel at a time; edits relock and block exports',()=>{
 const a=workspace();const {$,click,set,submit,visible,doc}=a;
 try{
  assert.deepEqual(visible(),['0']);assert.equal($('#sp-tab-1').disabled,true);assert.equal(doc.querySelector('.sp-mode-nav'),null);
  assert.equal(doc.querySelectorAll('[data-sp-section]:not([hidden])').length,1);
  click('[data-sp-category="firewall"]');assert.equal($('[data-sp-section="firewall"]').hidden,false);
  set('[name="users"]','0');submit('#sp-form');assert.deepEqual(visible(),['0']);assert.equal($('[data-sp-section="site"]').hidden,false);
  set('[name="users"]','40');submit('#sp-form');assert.deepEqual(visible(),['1']);assert.equal($('#sp-tab-2').disabled,true);
  click('#sp-to-design');assert.deepEqual(visible(),['2']);assert.equal($('#sp-tab-3').disabled,true);
  click('#sp-to-export');assert.deepEqual(visible(),['3']);click('#sp-pdf');assert.equal(a.downloads.length,1);
  click('#sp-tab-0');set('[name="users"]','41');assert.equal($('#sp-tab-3').disabled,true);click('#sp-pdf');assert.equal(a.downloads.length,1);
  submit('#sp-form');assert.deepEqual(visible(),['1']);assert.equal($('#sp-tab-2').disabled,true);
 }finally{a.dom.window.close();}
});

test('icons, shape drawing, label edits, undo and redo persist independently of design view and step',()=>{
 const a=workspace('enterprise');const {$,click,set,submit,visible}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('#sp-editor-toggle');
  click('[data-sp-add="Router"]');set('#sp-edit-item [name="label"]','Custom router');submit('#sp-edit-item');
  click('#sp-undo');click('#sp-redo');
  click('[data-sp-view="visual"]');click('[data-sp-side="components"]');click('#sp-insert-drawing');submit('#sp-add-shape');
  set('#sp-edit-item [name="label"]','New zone');submit('#sp-edit-item');
  click('#sp-to-export');assert.deepEqual(visible(),['3']);click('#sp-json');
  const d=a.downloads[0].drawings;assert.ok(d.logical.nodes.some(n=>n.label==='Custom router'));assert.ok(d.visual.shapes.some(n=>n.label==='New zone'));
  assert.doesNotThrow(()=>a.w.SriRangaPlanner.validateDiagrams(d));
  click('#sp-back-design');click('[data-sp-view="logical"]');click('[data-sp-side="inspector"]');
  const node=d.logical.nodes.find(n=>n.label==='Custom router');set('#sp-object',node.id);click('#sp-delete');click('#sp-undo');
  click('#sp-to-export');click('#sp-json');assert.ok(a.downloads[1].drawings.logical.nodes.some(n=>n.label==='Custom router'));
 }finally{a.dom.window.close();}
});

test('reopening a saved project enters analysis and detached requirement changes cannot reset the imported wizard',async()=>{
 const a=workspace('enterprise');const {$,click,set,submit,visible}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('#sp-to-export');click('#sp-json');
  const saved=a.downloads[0];click('#sp-tab-0');set('[name="users"]','151');
  const oldForm=$('#sp-form'),input=$('#sp-import'),data=JSON.stringify({version:1,mode:saved.plan.mode,requirements:saved.plan.r,diagrams:saved.drawings,notes:saved.notes});
  Object.defineProperty(input,'files',{value:[{size:data.length,text:async()=>data}]});
  input.dispatchEvent(new a.w.Event('change',{bubbles:true}));
  await new Promise(resolve=>setTimeout(resolve,0));
  oldForm.dispatchEvent(new a.w.Event('change',{bubbles:true}));
  assert.deepEqual(visible(),['1']);assert.equal($('#sp-tab-2').disabled,true);
  assert.match($('#sp-status').textContent,/Project opened/);
  assert.equal($('#sp-form [name="users"]').value,'150');
 }finally{a.dom.window.close();}
});

test('metre room form validates dimensions, edits geometry, and preserves undo/redo and project export',()=>{
 const a=workspace('growing');const {$,click,set,submit}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('#sp-editor-toggle');click('[data-sp-view=visual]');click('[data-sp-side=floor]');
  set('#sp-room-form [name=label]','Measured office');set('#sp-room-form [name=width]','999');submit('#sp-room-form');assert.match($('#sp-status').textContent,/fit inside/);
  set('#sp-room-form [name=width]','4.5');set('#sp-room-form [name=depth]','3.25');submit('#sp-room-form');assert.equal($('#sp-edit-item [name=width]').value,'4.5');
  set('#sp-edit-item [name=width]','5.25');submit('#sp-edit-item');click('#sp-undo');click('#sp-redo');click('#sp-to-export');click('#sp-json');
  const {plan,drawings}=a.downloads[0],room=drawings.visual.shapes.find(s=>s.label==='Measured office');
  assert.ok(Math.abs(a.w.SriRangaPlanner.roomSize(plan,room).width-5.25)<1e-8);
  assert.doesNotThrow(()=>a.w.SriRangaPlanner.importProject({version:1,mode:plan.mode,requirements:plan.r,diagrams:drawings,notes:''}));
 }finally{a.dom.window.close();}
});

test('editor camera zoom is bounded, resets with Fit, and has no scroll-dependent positioning',()=>{
 const a=workspace();const {$,click,submit}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('#sp-editor-toggle');click('#sp-zoom-in');assert.equal($('#sp-zoom').textContent,'125%');
  for(let i=0;i<20;i++)click('#sp-zoom-in');assert.equal($('#sp-zoom').textContent,'800%');assert.equal($('#sp-zoom-in').disabled,true);
  for(let i=0;i<20;i++)click('#sp-zoom-out');assert.equal($('#sp-zoom').textContent,'75%');click('#sp-fit');assert.equal($('#sp-zoom').textContent,'100%');
 }finally{a.dom.window.close();}
});

test('blank canvas drag pans without changing nodes; two anchor gestures create and attach links',()=>{
 const a=workspace('growing');const {$,w,click,submit}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('#sp-editor-toggle');
  const M=w.SriRangaPlanner,E=w.SriRangaPlanExport,plan=M.calculate('growing',M.defaults('growing')),logical=M.diagrams(plan).logical,n=id=>logical.nodes.find(n=>n.id===id),canvas=$('#sp-canvas');
  const pointer=(type,x,y)=>{const ev=new w.MouseEvent(type,{clientX:x,clientY:y,bubbles:true,cancelable:true,button:0});Object.defineProperties(ev,{pointerId:{value:1},pointerType:{value:'mouse'}});canvas.dispatchEvent(ev);};
  const press=(p)=>{pointer('pointerdown',p.x,p.y);pointer('pointerup',p.x,p.y);};
  pointer('pointerdown',20,60);pointer('pointermove',120,100);pointer('pointerup',120,100);
  press({x:n('wan').x+100,y:n('wan').y+40});assert.equal($('#sp-object').value,'wan');click('#sp-fit');
  const from=E.nodePort('logical',n('wan'),'e'),to=E.nodePort('logical',n('fw'),'w');
  pointer('pointerdown',from.x,from.y);pointer('pointermove',to.x,to.y);pointer('pointerup',to.x,to.y);
  assert.equal($('#sp-edit-link [name=fromPort]').value,'e');assert.equal($('#sp-edit-link [name=toPort]').value,'w');
  press(E.nodePort('logical',n('wan'),'nw'));press(E.nodePort('logical',n('core'),'ne'));
  assert.equal($('#sp-edit-link [name=fromPort]').value,'nw');click('#sp-undo');click('#sp-redo');
  click('#sp-to-export');click('#sp-json');const drawn=a.downloads[0].drawings.logical;
  assert.equal(drawn.nodes.find(n=>n.id==='wan').x,n('wan').x);assert.ok(drawn.links.some(l=>l.from==='wan'&&l.to==='fw'&&l.fromPort==='e'&&l.toPort==='w'));assert.ok(drawn.links.some(l=>l.from==='wan'&&l.to==='core'&&l.fromPort==='nw'&&l.toPort==='ne'));
 }finally{a.dom.window.close();}
});

test('engineering is opt-in and visual-only; settings undo, redo and DXF export do not change sizing or the other diagrams',()=>{
 const a=workspace('growing');const {$,click,submit,set}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('#sp-editor-toggle');assert.equal($('[data-sp-side=engineering]').hidden,true);
  click('[data-sp-view=visual]');click('[data-sp-side=engineering]');
  assert.equal($('[name=routing]').checked,false);assert.equal($('[name=heatmap]').checked,false);
  click('[name=routing]');click('[name=heatmap]');set('[name=slack]','25');submit('#sp-engineering-form');
  assert.match($('.sp-engineering-results').textContent,/Draft results/);assert.match($('.sp-engineering-results').textContent,/open-floor assumption/);
  click('#sp-undo');assert.equal($('[name=routing]').checked,false);click('#sp-redo');assert.equal($('[name=heatmap]').checked,true);
  click('[data-sp-view=logical]');assert.equal($('[data-sp-side=engineering]').hidden,true);
  click('#sp-to-export');click('#sp-dxf');click('#sp-json');const {plan,drawings}=a.downloads[1];
  assert.equal(a.downloads[0].format,'dxf');assert.equal(drawings.visual.engineering.slack,25);assert.equal(drawings.logical.engineering,undefined);assert.equal(drawings.physical.engineering,undefined);
  assert.equal(JSON.stringify(plan.bom),JSON.stringify(a.w.SriRangaPlanner.calculate(plan.mode,plan.r).bom));
 }finally{a.dom.window.close();}
});

test('CAD import is explicit, unit-checked, editable in metres and undoable without changing the other views',async()=>{
 const a=workspace('growing');const {$,w,click,set,submit}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('#sp-editor-toggle');click('[data-sp-view=visual]');
  const dxf=[0,'SECTION',2,'HEADER',9,'$INSUNITS',70,4,0,'ENDSEC',0,'SECTION',2,'ENTITIES',0,'LINE',8,'A-WALL',10,1000,20,1000,11,11000,21,1000,0,'ENDSEC',0,'EOF',''].join('\n');
  const input=$('#sp-cad-file');Object.defineProperty(input,'files',{value:[{name:'test.dxf',size:dxf.length,text:async()=>dxf}]});input.dispatchEvent(new w.Event('change',{bubbles:true}));await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal($('#sp-cad-add').disabled,true);assert.equal($('#sp-cad-form [name=unit]').value,'4');
  click('#sp-cad-all');set('[data-cad-role="0"]','Wall');submit('#sp-cad-form');assert.match($('#sp-cad-preview-status').textContent,/10.000 × 0.000 m/);
  assert.equal($('#sp-cad-add').disabled,false);click('#sp-cad-add');assert.match($('#sp-status').textContent,/1 CAD objects/);
  click('[data-sp-side=inspector]');const wall=[...$('#sp-object').options].find(o=>o.textContent.includes('A-WALL'));assert.ok(wall);set('#sp-object',wall.value);set('[name=mx1]','1');set('[name=wallLossDb]','12');set('[name=wallThickness]','.2');submit('#sp-edit-item');
  click('#sp-undo');click('#sp-redo');click('#sp-to-export');click('#sp-json');
  const {plan,drawings}=a.downloads[0],sh=drawings.visual.shapes.find(v=>v.cadLayer==='A-WALL'),f=w.SriRangaPlanner.floorGeometry(plan);
  assert.ok(Math.abs((sh.x1-f.x)/f.scale-1)<1e-6);assert.equal(sh.wallLossDb,12);assert.equal(sh.wallThickness,.2);assert.ok(!drawings.logical.shapes?.some(v=>v.cadLayer));assert.ok(!drawings.physical.shapes?.some(v=>v.cadLayer));assert.doesNotThrow(()=>w.SriRangaPlanner.validateDiagrams(drawings));
 }finally{a.dom.window.close();}
});

test('floor toolbar icons, 3D review and SINR settings preserve existing design and export wizard',()=>{
 const a=workspace('growing');const {$,click,submit,set}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('#sp-editor-toggle');click('[data-sp-view=visual]');
  assert.ok($('[data-sp-tool=Select] svg'));assert.ok($('[data-sp-tool=Pan] svg'));assert.ok($('[data-sp-tool=Connect] svg'));
  click('[data-sp-side=engineering]');click('[name=routing]');click('[name=route3d]');click('[name=heatmap]');click('[name=interference]');set('[name=rfView]','sinr');submit('#sp-engineering-form');
  assert.equal($('#sp-3d').hidden,false);assert.match($('.sp-engineering-results').textContent,/SINR/);
  click('#sp-undo');assert.equal($('#sp-3d').hidden,true);click('#sp-redo');assert.equal($('#sp-3d').hidden,false);
  click('[data-sp-view=logical]');assert.equal($('#sp-3d').hidden,true);click('#sp-to-export');click('#sp-ifc');click('#sp-json');
  assert.equal(a.downloads[0].format,'ifc');assert.equal(a.downloads[1].drawings.visual.engineering.rfView,'sinr');assert.equal(a.downloads[1].drawings.logical.engineering,undefined);
 }finally{a.dom.window.close();}
});

test('icon-only grouped floor controls, snap, measured proposed programme and reviewed channel suggestions preserve undo and sizing',()=>{
 const a=workspace('growing');const {$,click,submit,set}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('#sp-editor-toggle');click('[data-sp-view=visual]');
  const t=$('[data-sp-tool=Select]');assert.equal(t.textContent,'');assert.equal(t.getAttribute('aria-label'),'Select');assert.equal(t.dataset.tooltip,'Select');assert.ok(t.querySelector('svg'));assert.ok(a.doc.querySelectorAll('.sp-tool-cluster').length>=4);
  assert.equal($('#sp-snap').getAttribute('aria-pressed'),'true');click('#sp-snap');assert.equal($('#sp-snap').getAttribute('aria-pressed'),'false');click('#sp-ortho');assert.equal($('#sp-ortho').getAttribute('aria-pressed'),'true');
  click('[data-sp-side=floor]');assert.match($('.sp-office-summary').textContent,/Work area/);assert.match($('.sp-office-summary').textContent,/Circulation/);
  click('[data-sp-side=engineering]');assert.equal($('[name=useProposedWalls]').checked,false);
  set('#sp-channel-form [name=centres]','5180,5220');submit('#sp-channel-form');assert.ok($('#sp-channel-apply'));click('#sp-channel-apply');assert.equal($('[name=rfView]').value,'sinr');
  click('#sp-undo');assert.equal($('[name=interference]').checked,false);click('#sp-redo');assert.equal($('[name=interference]').checked,true);
  click('#sp-ap-preview');assert.ok($('#sp-ap-apply'));click('#sp-ap-apply');click('#sp-undo');click('#sp-redo');
  click('#sp-to-export');click('#sp-json');const {plan,drawings}=a.downloads[0];assert.ok(drawings.visual.nodes.filter(n=>n.type==='Access point').every(n=>[5180,5220].includes(n.rfFrequency)));assert.ok(drawings.visual.shapes.some(sh=>sh.type==='Furniture'));assert.equal(drawings.logical.engineering,undefined);assert.deepEqual(JSON.parse(JSON.stringify(plan.bom)),JSON.parse(JSON.stringify(a.w.SriRangaPlanner.calculate(plan.mode,plan.r).bom)));
 }finally{a.dom.window.close();}
});

test('building workflow captures independent floors, adds reviewed risers and links, exports and supports history without changing BOM',()=>{
 const a=workspace('growing');const {$,click,submit,set}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('#sp-editor-toggle');click('[data-sp-view=visual]');click('[data-sp-side=floor]');click('#sp-parametric');assert.equal($('#sp-parametric').checked,true);click('#sp-undo');assert.equal($('#sp-parametric').checked,false);click('#sp-redo');
  click('[data-sp-side=engineering]');click('#sp-building-open');set('#sp-building-floor [name=label]','Ground');submit('#sp-building-floor');
  set('#sp-building-floor [name=label]','First');set('#sp-building-floor [name=elevation]','3.5');submit('#sp-building-floor');
  const options=[...$('#sp-building-riser [name=from]').options];assert.equal(options.length,2);
  set('#sp-building-riser [name=label]','IT shaft');set('#sp-building-riser [name=from]',options[0].value);set('#sp-building-riser [name=to]',options[1].value);click('#sp-building-riser [name=approved]');submit('#sp-building-riser');
  assert.ok(a.doc.querySelector('[data-sp-remove-riser]'));
  const ends=[...$('#sp-building-link [name=from]').options].filter(o=>o.value);const start=ends[0].value,finish=ends.find(o=>o.value.split('/')[0]!==start.split('/')[0]).value;
  set('#sp-building-link [name=from]',start);set('#sp-building-link [name=to]',finish);submit('#sp-building-link');assert.ok($('#sp-building-calculate'));click('#sp-building-calculate');assert.ok($('#sp-building-canvas'));assert.match($('#sp-building-results').textContent,/estimated/);
  click('#sp-undo');assert.equal($('#sp-building-calculate'),null);click('#sp-redo');assert.ok($('#sp-building-calculate'));
  click('#sp-to-export');click('#sp-json');const {plan,drawings}=a.downloads[0];assert.equal(drawings.visual.building.floors.length,2);assert.equal(drawings.visual.building.links.length,1);assert.equal(drawings.visual.parametric,true);assert.equal(drawings.logical.building,undefined);assert.deepEqual(JSON.parse(JSON.stringify(plan.bom)),JSON.parse(JSON.stringify(a.w.SriRangaPlanner.calculate(plan.mode,plan.r).bom)));
 }finally{a.dom.window.close();}
});

test('BIM hosted openings, undo/redo, building RF and collision review stay optional and export with the working project',()=>{
 const a=workspace('growing');const {$,click,submit,set}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('#sp-editor-toggle');click('[data-sp-view=visual]');click('[data-sp-side=floor]');click('#sp-bim-open');
  assert.ok($('#sp-bim-preview'));submit('#sp-bim-opening-form');
  assert.equal($('#sp-bim-opening').options.length,2);assert.match($('#sp-bim-opening-form').textContent,/Update hosted opening/);
  click('#sp-undo');assert.equal($('#sp-bim-opening').options.length,1);click('#sp-redo');assert.equal($('#sp-bim-opening').options.length,2);
  click('#sp-bim-back');click('[data-sp-side=engineering]');click('#sp-building-open');
  set('#sp-building-floor [name=label]','Ground');submit('#sp-building-floor');
  set('#sp-building-floor [name=label]','First');set('#sp-building-floor [name=elevation]','3.5');submit('#sp-building-floor');
  submit('#sp-building-rf');assert.ok($('#sp-building-rf-canvas')||/No eligible/.test($('#sp-building-rf-results').textContent));
  click('#sp-building-clash');assert.ok($('#sp-clash-canvas'));assert.match($('#sp-building-clash-results').textContent,/finding/);
  click('#sp-to-export');click('#sp-json');const {plan,drawings}=a.downloads[0];
  assert.ok(drawings.visual.shapes.some(s=>s.bim?.host));assert.ok(drawings.visual.building.rfReview);assert.equal(drawings.visual.building.floors.length,2);
  assert.deepEqual(JSON.parse(JSON.stringify(plan.bom)),JSON.parse(JSON.stringify(a.w.SriRangaPlanner.calculate(plan.mode,plan.r).bom)));
 }finally{a.dom.window.close();}
});

test('3D coordination uses saved floors, supports edit/history and building IFC export without modifying sizing',()=>{
 const a=workspace('growing');const {$,click,submit,set}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('#sp-editor-toggle');click('[data-sp-view=visual]');click('[data-sp-side=engineering]');click('#sp-building-open');
  set('#sp-building-floor [name=label]','Ground');submit('#sp-building-floor');set('#sp-building-floor [name=label]','First');set('#sp-building-floor [name=elevation]','3.5');submit('#sp-building-floor');
  assert.ok($('#sp-building-ifc-file'));set('#sp-building-rf [name=method]','paths');submit('#sp-building-rf');assert.match($('#sp-building-rf-results').textContent,/alternative path|No eligible/);
  click('#sp-coordination-open');set('#sp-coord-solid [name=label]','Duct');set('#sp-coord-solid [name=angle]','30');submit('#sp-coord-solid');assert.equal($('#sp-coord-solid-select').options.length,2);
  click('#sp-undo');assert.equal($('#sp-coord-solid-select').options.length,1);click('#sp-redo');assert.equal($('#sp-coord-solid-select').options.length,2);
  set('#sp-coord-tray [name=label]','Tray section');submit('#sp-coord-tray');assert.equal($('#sp-coord-tray-select').options.length,2);
  click('#sp-coord-check');assert.match($('#sp-coord-results').textContent,/fill/);assert.ok($('#sp-coord-canvas'));
  click('#sp-to-export');assert.equal($('#sp-building-ifc').disabled,false);click('#sp-building-ifc');click('#sp-json');
  const entry=a.downloads.find(x=>x.format==='json')||a.downloads.at(-1);assert.equal(entry.drawings.visual.building.coordination.solids[0].angle,30);assert.equal(entry.drawings.visual.building.coordination.trays.length,1);assert.deepEqual(JSON.parse(JSON.stringify(entry.plan.bom)),JSON.parse(JSON.stringify(a.w.SriRangaPlanner.calculate(entry.plan.mode,entry.plan.r).bom)));
 }finally{a.dom.window.close();}
});

test('engineering workbench uses a full-width task surface, preserves draft settings between tabs and returns to the diagram',()=>{
 const a=workspace('growing');const {$,click,set,submit,doc,w}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-engineering-workspace');
  assert.equal($('#sp-advanced-workspace').hidden,false);assert.equal($('#sp-designer').hidden,true);
  assert.equal(doc.querySelectorAll('#sp-advanced-controls > [data-eng-panel]:not([hidden])').length,1);
  set('#sp-mobile-eng-category','engineering');assert.equal($('#sp-eng-tab-routing').getAttribute('aria-selected'),'true');assert.equal($('#sp-mobile-eng-task').value,'routing');
  set('#sp-engineering-form [name=slack]','24');set('#sp-mobile-eng-task','wireless');set('#sp-engineering-form [name=target]','-65');
  assert.equal($('#sp-engineering-form [name=slack]').value,'24');click('#sp-eng-tab-routing');assert.equal($('#sp-engineering-form [name=target]').value,'-65');
  submit('#sp-engineering-form');click('#sp-eng-tab-results');assert.equal($('#sp-eng-panel-results').hidden,false);
  click('[data-sp-side=building]');set('#sp-building-floor [name=label]','Ground');submit('#sp-building-floor');
  click('[data-sp-side=coordination]');click('#sp-eng-tab-review');set('#sp-coord-clearance [name=clearanceMm]','150');submit('#sp-coord-clearance');assert.equal($('#sp-eng-tab-review').getAttribute('aria-selected'),'true');
  click('#sp-eng-undo');assert.equal($('#sp-coord-clearance [name=clearanceMm]').value,'0');click('#sp-eng-redo');assert.equal($('#sp-coord-clearance [name=clearanceMm]').value,'150');
  click('[data-sp-side=reference]');assert.equal($('#sp-reference-controls').hidden,false);assert.equal($('#sp-eng-panel-image').hidden,false);click('#sp-eng-tab-cad');assert.equal($('#sp-eng-panel-cad').hidden,false);assert.equal($('#sp-eng-panel-image').hidden,true);
  click('#sp-diagram-workspace');assert.equal($('#sp-advanced-workspace').hidden,true);assert.equal($('#sp-designer').hidden,false);assert.ok($('#sp-canvas'));
  click('#sp-engineering-workspace');assert.equal($('#sp-eng-tab-cad').getAttribute('aria-selected'),'true');assert.equal($('#sp-mobile-eng-task').value,'cad');
  click('[data-sp-view=logical]');assert.equal($('#sp-advanced-workspace').hidden,true);assert.equal($('#sp-workspace-switch').hidden,true);
  click('#sp-to-export');click('#sp-json');assert.equal(a.downloads[0].drawings.visual.engineering.slack,24);assert.equal(a.downloads[0].drawings.visual.building.coordination.clearanceMm,150);
 }finally{a.dom.window.close();}
});

test('long engineering review lists paginate without removing records or losing selection',async()=>{
 const a=workspace('growing');const {$,click,submit,doc}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-engineering-workspace');click('[data-sp-side=engineering]');click('#sp-eng-tab-results');
  const list=doc.createElement('ul');list.className='sp-route-list';
  for(let i=0;i<14;i++){const item=doc.createElement('li');item.innerHTML='<label><input type="checkbox">Route '+i+'</label>';list.append(item);}
  $('#sp-eng-panel-results').append(list);await new Promise(r=>setTimeout(r,0));const records=[...list.querySelectorAll('li:not(.sp-data-pages)')];
  assert.equal(records.length,14);assert.equal(records.filter(e=>!e.hidden).length,10);records[0].querySelector('input').checked=true;
  list.querySelector('.sp-data-pages button:last-child').click();assert.equal(records.filter(e=>!e.hidden).length,4);assert.equal(records[0].hidden,true);
  list.querySelector('.sp-data-pages button:first-child').click();assert.equal(records[0].querySelector('input').checked,true);
  const size=list.querySelector('.sp-data-pages select');size.value='20';size.dispatchEvent(new a.dom.window.Event('change',{bubbles:true}));assert.equal(records.filter(e=>!e.hidden).length,14);assert.equal(records[0].querySelector('input').checked,true);assert.equal(list.querySelector('.sp-data-pages button:last-child').disabled,true);
 }finally{a.dom.window.close();}
});

test('connected tray mode is optional, supports engineering history and previews unresolved links without changing BOM',()=>{
 const a=workspace('growing');const {$,click,submit,set}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-engineering-workspace');
  click('[data-sp-side=building]');set('#sp-building-floor [name=label]','Ground');submit('#sp-building-floor');
  set('#sp-building-floor [name=label]','First');set('#sp-building-floor [name=elevation]','3.5');submit('#sp-building-floor');
  const ends=[...$('#sp-building-link [name=from]').options].filter(o=>o.value),start=ends[0].value,finish=ends.find(o=>o.value.split('/')[0]!==start.split('/')[0]).value;
  set('#sp-building-link [name=from]',start);set('#sp-building-link [name=to]',finish);submit('#sp-building-link');
  click('[data-sp-side=coordination]');click('#sp-eng-tab-specs');
  assert.equal($('#sp-coord-cable [name=routeMode]').value,'open');
  set('#sp-coord-cable [name=routeMode]','tray');set('#sp-coord-cable [name=maxLeadM]','2');submit('#sp-coord-cable');
  click('#sp-eng-undo');assert.equal($('#sp-coord-cable [name=routeMode]').value,'open');
  click('#sp-eng-redo');assert.equal($('#sp-coord-cable [name=routeMode]').value,'tray');assert.equal($('#sp-coord-cable [name=maxLeadM]').value,'2');
  click('#sp-eng-tab-network');click('#sp-coord-route-preview');assert.match($('#sp-coord-route-results').textContent,/0\/1 tray-network links estimated/);assert.ok($('#sp-tray-network-canvas'));
  click('#sp-to-export');click('#sp-json');const {plan,drawings}=a.downloads[0];
  assert.equal(drawings.visual.building.links[0].routeMode,'tray');assert.equal(drawings.visual.building.links[0].maxLeadM,2);
  assert.deepEqual(JSON.parse(JSON.stringify(plan.bom)),JSON.parse(JSON.stringify(a.w.SriRangaPlanner.calculate(plan.mode,plan.r).bom)));
 }finally{a.dom.window.close();}
});

test('installation workbench edits fittings, segregation, rack positions and pulling inputs with undo, review and editable project export',()=>{
 const a=workspace('growing');const {$,click,submit,set,w}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-engineering-workspace');click('[data-sp-side=building]');
  set('#sp-building-floor [name=label]','Ground');submit('#sp-building-floor');set('#sp-building-floor [name=label]','First');set('#sp-building-floor [name=elevation]','3.5');submit('#sp-building-floor');
  const ends=[...$('#sp-building-link [name=from]').options].filter(o=>o.value),start=ends[0].value,finish=ends.find(o=>o.value.split('/')[0]!==start.split('/')[0]).value;
  set('#sp-building-link [name=from]',start);set('#sp-building-link [name=to]',finish);submit('#sp-building-link');
  click('[data-sp-side=coordination]');click('#sp-eng-tab-trays');
  set('#sp-coord-tray [name=label]','Data A');set('#sp-coord-tray [name=x1]','2');set('#sp-coord-tray [name=x2]','4');set('#sp-coord-tray [name=y1]','2');set('#sp-coord-tray [name=y2]','2');set('#sp-coord-tray [name=use]','shared');assert.equal($('#sp-tray-divider-fields').hidden,false);set('#sp-coord-tray [name=dataWidthMm]','150');click('#sp-coord-tray [name=dividerConfirmed]');submit('#sp-coord-tray');
  set('#sp-coord-tray-select','');set('#sp-coord-tray [name=label]','Data B');set('#sp-coord-tray [name=x1]','4');set('#sp-coord-tray [name=x2]','6');set('#sp-coord-tray [name=y1]','2');set('#sp-coord-tray [name=y2]','2');set('#sp-coord-tray [name=use]','data');submit('#sp-coord-tray');
  click('#sp-eng-tab-fittings');const trays=[...$('#sp-fitting-form [name=a]').options].filter(o=>o.value);assert.equal(trays.length,2);
  set('#sp-fitting-form [name=label]','Coupler A');set('#sp-fitting-form [name=kind]','Coupler');set('#sp-fitting-form [name=a]',trays[0].value);set('#sp-fitting-form [name=b]',trays[1].value);submit('#sp-fitting-form');
  assert.ok($('#sp-fitting-canvas'));click('#sp-fitting-review');assert.match($('#sp-fitting-results').textContent,/1\/1 modeled fittings/);
  click('#sp-fitting-policy [name=requireFittings]');submit('#sp-fitting-policy');click('#sp-eng-undo');assert.equal($('#sp-fitting-policy [name=requireFittings]').checked,false);click('#sp-eng-redo');assert.equal($('#sp-fitting-policy [name=requireFittings]').checked,true);
  set('#sp-mobile-eng-task','segregation');set('#sp-segregation-form [name=segregationMm]','120');submit('#sp-segregation-form');click('#sp-segregation-review');assert.match($('#sp-segregation-results').textContent,/120 mm/);
  click('#sp-eng-tab-racks');const marker=[...$('#sp-rack-form [name=marker]').options].find(o=>o.value);assert.ok(marker);
  set('#sp-rack-form [name=label]','Rack 1');set('#sp-rack-form [name=marker]',marker.value);submit('#sp-rack-form');assert.ok($('#sp-rack-canvas'));
  set('#sp-rack-item-form [name=label]','Switch 1');set('#sp-rack-item-form [name=kg]','4');set('#sp-rack-item-form [name=watts]','50');set('#sp-rack-item-form [name=depthMm]','350');submit('#sp-rack-item-form');assert.match($('#sp-rack-results').textContent,/1\/24 U occupied/);
  click('#sp-eng-undo');assert.match($('#sp-rack-results').textContent,/0\/24 U occupied/);click('#sp-eng-redo');assert.match($('#sp-rack-results').textContent,/1\/24 U occupied/);
  click('#sp-eng-tab-pulling');for(const [k,v] of Object.entries({kgM:.1,friction:.2,startN:10,limitN:50,sidewallLimit:200}))set('#sp-pull-form [name='+k+']',String(v));submit('#sp-pull-form');click('#sp-pull-review');assert.match($('#sp-pull-results').textContent,/Route unresolved/);
  click('#sp-to-export');click('#sp-json');const {plan,drawings}=a.downloads[0],b=drawings.visual.building;assert.equal(b.coordination.fittings[0].label,'Coupler A');assert.equal(b.coordination.requireFittings,true);assert.equal(b.coordination.segregationMm,120);assert.equal(b.coordination.racks[0].items[0].watts,50);assert.equal(b.links[0].pull.limitN,50);
  assert.equal(w.SriRangaPlanner.importProject({version:1,mode:plan.mode,requirements:plan.r,diagrams:drawings}).drawings.visual.building.coordination.racks[0].label,'Rack 1');
  assert.deepEqual(JSON.parse(JSON.stringify(plan.bom)),JSON.parse(JSON.stringify(w.SriRangaPlanner.calculate(plan.mode,plan.r).bom)));
  click('#sp-back-design');click('[data-sp-view=visual]');click('#sp-engineering-workspace');click('[data-sp-side=coordination]');click('#sp-eng-tab-trays');set('#sp-coord-tray-select',trays[0].value);click('#sp-coord-tray-remove');click('#sp-eng-tab-fittings');assert.equal($('#sp-fitting-form'),null);click('#sp-eng-undo');assert.ok($('#sp-fitting-form'));
 }finally{a.dom.window.close();}
});

test('rack and power workbench saves port paths, feeds, UPS and thermal inputs; 3D position preview and history preserve the project',()=>{
 const a=workspace('growing');const {$,click,submit,set,w}=a,fill=(form,values)=>{for(const [k,v] of Object.entries(values))set(form+' [name='+k+']',String(v));},match=(sel,label)=>[...$(sel).options].find(o=>o.value&&o.textContent.includes(label))?.value;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-engineering-workspace');click('[data-sp-side=building]');set('#sp-building-floor [name=label]','Ground');submit('#sp-building-floor');
  click('[data-sp-side=coordination]');click('#sp-eng-tab-racks');set('#sp-rack-form [name=marker]',[...$('#sp-rack-form [name=marker]').options].find(o=>o.value).value);set('#sp-rack-form [name=label]','Rack 1');submit('#sp-rack-form');
  for(const [kind,label,startU,watts] of [['Switch','Edge switch',1,40],['Patch panel','Patch panel A',2,0],['PDU','PDU A',3,2],['UPS','UPS A',4,10],['Server','Server A',5,100]]){
   set('#sp-rack-item-select','');fill('#sp-rack-item-form',{kind,label,startU,units:1,depthMm:300,kg:4,watts});submit('#sp-rack-item-form');
  }
  click('[data-sp-side=systems]');click('#sp-eng-tab-profiles');
  const profile=(label,v)=>{set('#sp-system-profile','');const target=match('#sp-system-target',label);assert.ok(target,label);set('#sp-system-target',target);fill('#sp-system-profile-form',v);submit('#sp-system-profile-form');return $('#sp-system-profile').value;};
  const ps=profile('Edge switch',{copper:4,poePorts:2,portW:30,budgetW:60,efficiency:80}),pp=profile('Patch panel A',{copper:4}),pd=profile('AP ',{copper:1,demandW:20,inputPort:1});
  assert.ok(ps&&pp&&pd);click('#sp-eng-tab-ports');
  const cable=(label,from,fromPort,to,toPort)=>{set('#sp-system-connection','');fill('#sp-system-port-form',{label,from,fromPort,to,toPort,lengthM:10});submit('#sp-system-port-form');};
  cable('Front',ps,'C1',pp,'C1');cable('Rear',pp,'B1',pd,'C1');assert.match($('#sp-port-results').textContent,/Rear/);
  click('#sp-eng-tab-poe');assert.match($('#sp-poe-results').textContent,/20.0 \/ 60 W/);assert.match($('#sp-poe-results').textContent,/Traced to configured PSE/);
  set('#sp-mobile-eng-task','feeds');fill('#sp-system-feed-form',{label:'Feed 1',pdu:match('#sp-feed-pdu','PDU A'),ups:match('#sp-feed-ups','UPS A')||'',volts:230,maxA:2,maxW:300,maxVA:300,pf:.8,reservePct:20});
  set('#sp-feed-ups',match('#sp-feed-ups','UPS A'));for(const c of a.doc.querySelectorAll('#sp-feed-devices input'))if(/Edge switch|Server A/.test(c.parentElement.textContent))c.checked=true;submit('#sp-system-feed-form');assert.match($('#sp-feed-results').textContent,/167.0 W/);
  click('#sp-eng-tab-ups');set('#sp-system-ups',match('#sp-system-ups','UPS A'));fill('#sp-system-ups-form',{ratedW:500,ratedVA:600,usableWh:200,efficiency:90,targetMin:30});submit('#sp-system-ups-form');assert.match($('#sp-ups-results').textContent,/53.9 min/);
  click('#sp-eng-tab-thermal');set('#sp-system-thermal',match('#sp-system-thermal','Rack 1'));fill('#sp-system-thermal-form',{ambientC:24,maxOutletC:35,airflowM3h:100,coolingW:300,reservePct:20});submit('#sp-system-thermal-form');assert.match($('#sp-thermal-results').textContent,/157.0 W heat/);
  click('[data-sp-side=building]');click('#sp-eng-tab-model');const rack=match('#sp-model-object','Rack');assert.ok(rack);set('#sp-model-object',rack);const before=$('#sp-model-form [name=x]').value;fill('#sp-model-form',{x:4,y:4,z:1.2});click('#sp-model-preview');assert.match($('#sp-model-status').textContent,/Draft preview/);submit('#sp-model-form');assert.equal($('#sp-model-form [name=x]').value,'4');click('#sp-eng-undo');assert.equal($('#sp-model-form [name=x]').value,before);click('#sp-eng-redo');assert.equal($('#sp-model-form [name=x]').value,'4');
  click('#sp-to-export');click('#sp-json');const {plan,drawings}=a.downloads[0],b=drawings.visual.building;assert.equal(b.systems.connections.length,2);assert.equal(b.systems.ups[0].usableWh,200);assert.ok(Math.abs(w.SriRangaPlanner.modelObjects(plan,b).find(o=>o.key===rack).x-4)<1e-7);assert.doesNotThrow(()=>w.SriRangaPlanner.importProject({version:1,mode:plan.mode,requirements:plan.r,diagrams:drawings}));assert.deepEqual(JSON.parse(JSON.stringify(plan.bom)),JSON.parse(JSON.stringify(w.SriRangaPlanner.calculate(plan.mode,plan.r).bom)));
 }finally{a.dom.window.close();}
});

test('selected floor devices open scoped engineering configuration with explicit storey identity and existing history',()=>{
 const a=workspace('growing'),{$,click,submit,set,w}=a;
 const fill=(form,values)=>{for(const [k,v] of Object.entries(values))set(form+' [name='+k+']',String(v));};
 const match=(sel,label)=>[...$(sel).options].find(o=>o.value&&o.textContent.includes(label))?.value;
 const configure=()=>{click('#sp-device-configure');assert.ok($('#sp-device-dialog').hasAttribute('open'));};
 const board=()=>click('#sp-diagram-workspace');
 const F='#sp-system-profile-form';
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-editor-toggle');
  click('[data-sp-side=components]');click('[data-sp-add=Router]');set('#sp-edit-item [name=label]','Context router');submit('#sp-edit-item');
  const router=$('#sp-object').value;configure();assert.match($('#sp-device-summary').textContent,/not an exact match/);assert.equal($('#sp-device-profile'),null);
  click('#sp-device-close');set('#sp-edit-item [name=label]','Unapplied name');configure();w.confirm=()=>false;click('#sp-device-storeys');assert.ok($('#sp-device-dialog').hasAttribute('open'));assert.equal($('#sp-edit-item [name=label]').value,'Unapplied name');click('#sp-device-close');set('#sp-edit-item [name=label]','Context router');w.confirm=()=>true;
  configure();click('#sp-device-storeys');assert.equal($('#sp-mobile-eng-category').value,'building');assert.equal($('#sp-mobile-eng-task').value,'storeys');
  set('#sp-building-floor [name=label]','Ground');submit('#sp-building-floor');board();assert.equal($('#sp-object').value,router);configure();
  assert.match($('#sp-device-summary').textContent,/Ground · 0 m/);assert.match($('#sp-device-summary').textContent,/No port profile yet/);
  click('#sp-device-profile');assert.equal($('#sp-mobile-eng-task').value,'profiles');const ground=$('#sp-system-target').value;assert.ok(ground.endsWith('/'+router));
  fill(F,{copper:4,fibre:2,poePorts:2,portW:30,budgetW:60});submit(F);const profile=$('#sp-system-profile').value;assert.ok(profile);
  board();configure();assert.match($('#sp-device-summary').textContent,/6 \/ 6/);assert.match($('#sp-device-summary').textContent,/2 PSE ports \/ 60 W/);
  click('#sp-device-profile');assert.equal($('#sp-system-profile').value,profile);assert.equal($(F+' [name=copper]').value,'4');assert.equal($(F).closest('details').open,true);
  board();const ap=match('#sp-object','Access point');set('#sp-object',ap);configure();assert.ok($('#sp-device-radio'));click('#sp-device-radio');assert.ok(!$('#sp-device-dialog').hasAttribute('open'));assert.ok(['rfFrequency','mountHeight'].includes(a.doc.activeElement.name));
  configure();click('#sp-device-profile');assert.ok($('#sp-system-target').value.endsWith('/'+ap));fill(F,{copper:1,demandW:15,inputPort:1});submit(F);const apProfile=$('#sp-system-profile').value;assert.notEqual(apProfile,profile);
  board();set('#sp-object',router);configure();click('#sp-device-connect');assert.equal($('#sp-mobile-eng-task').value,'ports');assert.equal($('#sp-port-from').value,profile);assert.equal($('#sp-port-from-id').value,'');
  fill('#sp-system-port-form',{label:'AP cable',fromPort:'C1',to:apProfile,toPort:'C1',lengthM:15});submit('#sp-system-port-form');const cable=$('#sp-system-connection').value;
  board();configure();assert.match($('#sp-device-summary').textContent,/5 \/ 6/);assert.ok($('#sp-device-edit-cable').disabled);set('#sp-device-cable',cable);click('#sp-device-edit-cable');assert.equal($('#sp-system-connection').value,cable);assert.equal($('#sp-system-port-form').closest('details').open,true);
  board();configure();click('#sp-device-vlans');assert.equal($('#sp-mobile-eng-task').value,'vlans');
  fill('#sp-net-vlan-form',{vid:10,label:'Staff',cidr:'10.20.0.0/24',gateway:'10.20.0.1',dhcpStart:'10.20.0.10',dhcpEnd:'10.20.0.100',hosts:25});submit('#sp-net-vlan-form');
  board();configure();click('#sp-device-vlans');assert.equal($('#sp-mobile-eng-task').value,'bindings');assert.equal($('#sp-net-profile').value,profile);set('#sp-net-port','C1');click('#sp-net-bind-form [name=vlan]');submit('#sp-net-bind-form');
  board();configure();assert.match($('#sp-device-summary').textContent,/1Port VLAN assignments/);click('#sp-device-close');
  // Two identical snapshots must never resolve a marker by ID alone.
  click('#sp-engineering-workspace');click('[data-sp-side=building]');click('#sp-eng-tab-storeys');fill('#sp-building-floor',{label:'First',elevation:3.5});submit('#sp-building-floor');board();configure();
  assert.ok($('#sp-device-storey'));assert.equal($('#sp-device-profile'),null);set('#sp-device-storey',match('#sp-device-storey','First'));assert.match($('#sp-device-summary').textContent,/No port profile yet/);click('#sp-device-profile');
  assert.notEqual($('#sp-system-target').value,ground);assert.ok($('#sp-system-target').value.endsWith('/'+router));fill(F,{copper:2});submit(F);const upstairs=$('#sp-system-profile').value;assert.notEqual(upstairs,profile);
  click('#sp-eng-undo');click('#sp-eng-redo');board();set('#sp-object',router);configure();set('#sp-device-storey',match('#sp-device-storey','Ground'));assert.match($('#sp-device-summary').textContent,/5 \/ 6/);click('#sp-device-close');
  // Changed geometry must be explicitly saved, even if the marker still exists.
  set('#sp-edit-item [name=label]','Router moved to new revision');submit('#sp-edit-item');configure();assert.equal($('#sp-device-profile'),null);assert.match($('#sp-device-summary').textContent,/not an exact match/);click('#sp-device-close');
  click('#sp-to-export');click('#sp-json');const {plan,drawings}=a.downloads[0],b=drawings.visual.building;
  assert.equal(b.systems.profiles.length,3);assert.equal(b.systems.connections.length,1);assert.equal(b.systems.networkPlan.bindings[0].profile,profile);
  assert.ok(b.systems.profiles.some(p=>p.target===ground&&p.copper===4));assert.ok(b.systems.profiles.some(p=>p.id===upstairs&&p.target!==ground&&p.copper===2));
  assert.equal(b.floors[0].drawing.nodes.find(n=>n.id===router).label,'Context router');assert.doesNotThrow(()=>w.SriRangaPlanner.importProject({version:1,mode:plan.mode,requirements:plan.r,diagrams:drawings}));
 }finally{a.dom.window.close();}
});

test('manual cable entry guides free compatible endpoints, preserves valid draft inputs and reopens saved cable ports',()=>{
 const a=workspace('growing'),{$,click,submit,set,w}=a;
 const fill=(form,values)=>{for(const [k,v] of Object.entries(values))set(form+' [name='+k+']',String(v));};
 const match=(sel,label)=>[...$(sel).options].find(o=>o.value&&o.textContent.includes(label))?.value;
 const opt=(sel,id)=>[...$(sel).options].find(o=>o.value===id);
 const ids=sel=>[...$(sel).options].filter(o=>o.value).map(o=>o.value);
 const F='#sp-system-port-form',A=F+' button[type=submit]';
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-engineering-workspace');click('[data-sp-side=building]');set('#sp-building-floor [name=label]','Ground');submit('#sp-building-floor');
  click('[data-sp-side=coordination]');click('#sp-eng-tab-racks');set('#sp-rack-form [name=marker]',ids('#sp-rack-form [name=marker]')[0]);set('#sp-rack-form [name=label]','Rack A');submit('#sp-rack-form');
  for(const [kind,label,startU] of [['Switch','Dual media',1],['Patch panel','Copper panel',2],['Switch','Fibre only',3]]){
   set('#sp-rack-item-select','');fill('#sp-rack-item-form',{kind,label,startU,units:1,depthMm:300,kg:1,watts:0});submit('#sp-rack-item-form');
  }
  click('[data-sp-side=systems]');click('#sp-eng-tab-profiles');
  const profile=(label,copper,fibre)=>{set('#sp-system-profile','');set('#sp-system-target',match('#sp-system-target',label));fill('#sp-system-profile-form',{copper,fibre});submit('#sp-system-profile-form');return $('#sp-system-profile').value;};
  const dual=profile('Dual media',2,2);
  click('#sp-eng-tab-ports');assert.equal($('.sp-ux-next-task').textContent,'Create port profiles');click('.sp-ux-next-task');assert.equal($('#sp-mobile-eng-task').value,'profiles');
  const panel=profile('Copper panel',1,0),fibre=profile('Fibre only',0,1);
  click('#sp-eng-tab-ports');assert.equal($(A).disabled,true);assert.equal($('#sp-port-to').disabled,true);
  fill(F,{label:'Measured cable',lengthM:17,from:dual,fromPort:'C1'});
  assert.equal(opt('#sp-port-to',dual).disabled,true);assert.equal(opt('#sp-port-to',fibre).disabled,true);assert.equal(opt('#sp-port-to',panel).disabled,false);
  assert.match($('#sp-port-hint').textContent,/1 compatible device/);
  set('#sp-port-to',panel);assert.deepEqual(ids('#sp-port-to-id'),['C1','B1']);assert.match(opt('#sp-port-to-id','B1').textContent,/rear copper/);
  set('#sp-port-to-id','B1');assert.equal($(A).disabled,false);
  set('#sp-port-from-id','C2');assert.equal($('#sp-port-to').value,panel);assert.equal($('#sp-port-to-id').value,'B1');
  set('#sp-port-from-id','F1');assert.equal($('#sp-port-to').value,'');assert.equal($('#sp-port-to-id').value,'');assert.equal($(A).disabled,true);assert.equal(opt('#sp-port-to',panel).disabled,true);assert.equal(opt('#sp-port-to',fibre).disabled,false);
  assert.equal($(F+' [name=label]').value,'Measured cable');assert.equal($(F+' [name=lengthM]').value,'17');
  submit(F);assert.equal($('#sp-port-results').children.length,0);
  fill(F,{to:fibre,toPort:'F1'});submit(F);assert.match($('#sp-port-results').textContent,/Measured cable/);
  assert.equal($('#sp-port-from-id').value,'F1');assert.equal($('#sp-port-to-id').value,'F1');assert.equal($(A).disabled,false);
  set('#sp-system-connection','');assert.equal(opt('#sp-port-from',fibre).disabled,true);set('#sp-port-from',dual);assert.deepEqual(ids('#sp-port-from-id'),['C1','C2','F2']);
  set('#sp-port-from-id','F2');assert.match($('#sp-port-hint').textContent,/No other device has a free fibre port/);assert.equal($(A).disabled,true);
  fill(F,{label:'Rear patch',fromPort:'C1',to:panel,toPort:'B1',lengthM:4});submit(F);assert.match($('#sp-port-results').textContent,/Rear patch/);
  click('#sp-eng-undo');assert.doesNotMatch($('#sp-port-results').textContent,/Rear patch/);click('#sp-eng-redo');assert.match($('#sp-port-results').textContent,/Rear patch/);
  click('#sp-to-export');click('#sp-json');const {plan,drawings}=a.downloads[0],cables=drawings.visual.building.systems.connections;
  assert.equal(cables.length,2);assert.ok(cables.some(c=>c.label==='Measured cable'&&c.lengthM===17&&c.from.port==='F1'&&c.to.port==='F1'));assert.ok(cables.some(c=>c.label==='Rear patch'&&c.to.port==='B1'));
  assert.doesNotThrow(()=>w.SriRangaPlanner.importProject({version:1,mode:plan.mode,requirements:plan.r,diagrams:drawings}));
 }finally{a.dom.window.close();}
});

test('visual patch ports, previewed allocation and redundant feeds save through validated project history',()=>{
 const a=workspace('growing'),{$,click,submit,set,w}=a;
 const fill=(form,values)=>{for(const [k,v] of Object.entries(values))set(form+' [name='+k+']',String(v));};
 const match=(sel,label)=>[...$(sel).options].find(o=>o.value&&o.textContent.includes(label))?.value;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-engineering-workspace');click('[data-sp-side=building]');set('#sp-building-floor [name=label]','Ground');submit('#sp-building-floor');
  click('[data-sp-side=coordination]');click('#sp-eng-tab-racks');set('#sp-rack-form [name=marker]',[...$('#sp-rack-form [name=marker]').options].find(o=>o.value).value);set('#sp-rack-form [name=label]','Rack A');submit('#sp-rack-form');
  for(const [kind,label,startU,watts] of [['Switch','Edge switch',1,40],['Patch panel','Patch panel A',2,0],['PDU','PDU A',3,2],['PDU','PDU B',4,2],['Server','Server A',5,100]]){
   set('#sp-rack-item-select','');fill('#sp-rack-item-form',{kind,label,startU,units:1,depthMm:300,kg:4,watts});submit('#sp-rack-item-form');
  }
  click('[data-sp-side=systems]');click('#sp-eng-tab-profiles');
  const profile=(label,v)=>{set('#sp-system-profile','');set('#sp-system-target',match('#sp-system-target',label));fill('#sp-system-profile-form',v);submit('#sp-system-profile-form');return $('#sp-system-profile').value;};
  const ps=profile('Edge switch',{copper:4,poePorts:2,portW:30,budgetW:60}),pp=profile('Patch panel A',{copper:48}),pd=profile('AP ',{copper:1,demandW:20,inputPort:1});
  click('#sp-eng-tab-allocate');set('#sp-allocate-source',ps);set('#sp-allocate-panel',pp);click('#sp-allocate-targets input[value="'+pd+'"]');submit('#sp-allocate-form');assert.equal($('#sp-allocate-apply').disabled,false);click('#sp-allocate-apply');
  click('#sp-eng-tab-rackfaces');set('#sp-face-rack',match('#sp-face-rack','Rack A'));set('#sp-face-device',match('#sp-face-device','Patch panel A'));set('#sp-face-side','rear');assert.equal(a.doc.querySelectorAll('[data-face-port]').length,16);click('[data-bank=next]');assert.ok($('[data-face-port=B17]'));click('[data-bank=prev]');click('[data-face-port=B1]');assert.match($('#sp-face-selection').textContent,/AP /);assert.equal($('#sp-face-remove').disabled,false);click('#sp-face-remove');assert.match($('[data-face-port=B1]').textContent,/Free/);click('#sp-eng-undo');assert.match($('[data-face-port=B1]').textContent,/Linked/);
  click('#sp-eng-tab-feeds');for(const label of ['A','B']){
   set('#sp-system-feed','');fill('#sp-system-feed-form',{label:'Feed '+label,pdu:match('#sp-feed-pdu','PDU '+label),volts:230,maxA:2,maxW:300,maxVA:300,pf:.8,reservePct:20});
   if(label==='A')for(const c of a.doc.querySelectorAll('#sp-feed-devices input'))if(/Server A|Edge switch/.test(c.parentElement.textContent))c.checked=true;submit('#sp-system-feed-form');
  }
  click('#sp-eng-tab-redundancy');set('#sp-redundancy-target',match('#sp-redundancy-target','Server A'));set('#sp-redundancy-secondary',match('#sp-redundancy-secondary','Feed B'));set('#sp-redundancy-form [name=primaryPct]','50');click('#sp-redundancy-form [name=independent]');submit('#sp-redundancy-form');
  click('#sp-to-export');click('#sp-json');const b=a.downloads[0].drawings.visual.building;assert.equal(b.systems.connections.length,2);assert.equal(b.systems.redundancy.length,1);assert.equal(b.systems.redundancy[0].primaryPct,50);assert.doesNotThrow(()=>w.SriRangaPlanner.buildingSettings(b));
 }finally{a.dom.window.close();}
});

test('equipment library preview, rack placement and network path review persist as optional project records',()=>{
 const a=workspace('growing'),{$,click,submit,set,w}=a,match=(sel,label)=>[...$(sel).options].find(o=>o.value&&o.textContent.includes(label))?.value;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-engineering-workspace');click('[data-sp-side=building]');set('#sp-building-floor [name=label]','Ground');submit('#sp-building-floor');
  click('[data-sp-side=coordination]');click('#sp-eng-tab-racks');set('#sp-rack-form [name=marker]',[...$('#sp-rack-form [name=marker]').options].find(o=>o.value).value);set('#sp-rack-form [name=label]','Rack A');submit('#sp-rack-form');
  click('[data-sp-side=systems]');click('#sp-eng-tab-library');
  for(const [model,label] of [['ubi-usw-24-poe','Edge A'],['hpe-jl682a','Edge B']]){
   set('#sp-lib-rack',match('#sp-lib-rack','Rack A'));set('#sp-lib-model',model);set('#sp-lib-form [name=label]',label);click('#sp-lib-form [name=reviewed]');submit('#sp-lib-form');assert.equal($('#sp-lib-apply').disabled,false,$('#sp-lib-preview').textContent);click('#sp-lib-apply');
  }
  click('#sp-eng-tab-placement');set('#sp-place-rack',match('#sp-place-rack','Rack A'));assert.equal(a.doc.querySelectorAll('#sp-place-fixed input').length,2);submit('#sp-place-form');assert.equal($('#sp-place-figures').hidden,false);
  click('#sp-eng-tab-ports');const from=match('#sp-port-from','Edge A'),to=match('#sp-port-to','Edge B');assert.ok(from&&to);
  set('#sp-system-port-form [name=label]','Uplink');set('#sp-port-from',from);set('#sp-port-from-id','F1');set('#sp-port-to',to);set('#sp-port-to-id','F1');set('#sp-system-port-form [name=lengthM]','2');submit('#sp-system-port-form');
  click('#sp-eng-tab-resilience');set('#sp-path-form [name=label]','Uplink review');set('#sp-path-from',from);set('#sp-path-to',to);submit('#sp-path-form');assert.match($('#sp-path-results').textContent,/Connected/);assert.match($('#sp-path-results').textContent,/Path lost/);click('#sp-path-save');
  click('#sp-to-export');click('#sp-json');const {plan,drawings}=a.downloads[0],b=drawings.visual.building;assert.equal(b.coordination.racks[0].items.length,2);assert.equal(b.coordination.racks[0].items[0].modelRef.model,'USW-24-POE');assert.equal(b.systems.profiles.length,2);assert.equal(b.systems.connections.length,1);assert.equal(b.systems.pathReviews[0].label,'Uplink review');assert.doesNotThrow(()=>w.SriRangaPlanner.buildingSettings(b));assert.deepEqual(JSON.parse(JSON.stringify(plan.bom)),JSON.parse(JSON.stringify(w.SriRangaPlanner.calculate(plan.mode,plan.r).bom)));
 }finally{a.dom.window.close();}
});

test('OEM faceplate, uplink aggregation and VLAN wizard save reviewed records and support undo and JSON replay',()=>{
 const a=workspace('growing'),{$,click,submit,set,w}=a,match=(sel,label)=>[...$(sel).options].find(o=>o.value&&o.textContent.includes(label))?.value,fill=(form,values)=>{for(const [k,v] of Object.entries(values))set(form+' [name='+k+']',String(v));};
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-engineering-workspace');click('[data-sp-side=building]');set('#sp-building-floor [name=label]','Ground');submit('#sp-building-floor');
  click('[data-sp-side=coordination]');click('#sp-eng-tab-racks');fill('#sp-rack-form',{marker:[...$('#sp-rack-form [name=marker]').options].find(o=>o.value).value,label:'Rack A'});submit('#sp-rack-form');
  click('[data-sp-side=systems]');click('#sp-eng-tab-library');
  for(const [model,label] of [['ubi-usw-24-poe','Edge A'],['hpe-jl682a','Edge B']]){
   set('#sp-lib-rack',match('#sp-lib-rack','Rack A'));set('#sp-lib-model',model);set('#sp-lib-form [name=label]',label);click('#sp-lib-form [name=reviewed]');submit('#sp-lib-form');assert.equal($('#sp-lib-apply').disabled,false);click('#sp-lib-apply');
  }
  click('#sp-eng-tab-ports');const from=match('#sp-port-from','Edge A'),to=match('#sp-port-to','Edge B');
  for(let i=1;i<=2;i++){set('#sp-system-connection','');fill('#sp-system-port-form',{label:'Uplink '+i,from,fromPort:'F'+i,to,toPort:'F'+i,lengthM:2});submit('#sp-system-port-form');}
  click('#sp-eng-tab-rackfaces');set('#sp-face-rack',match('#sp-face-rack','Rack A'));set('#sp-face-device',match('#sp-face-device','Edge A'));assert.match($('#sp-face-device-panel').textContent,/USW-24-POE/);click('[data-bank=next]');assert.match($('[data-face-port=F1]').textContent,/SFP 25/);set('#sp-face-side','rear');assert.match($('#sp-face-device-panel').textContent,/AC input/);
  set('#sp-mobile-eng-task','uplinks');const ids=[...$('#sp-net-circuit').options].map(o=>o.value);assert.equal(ids.length,2);
  for(const id of ids){set('#sp-net-circuit',id);assert.ok(![...$('#sp-net-speed').options].some(o=>o.value==='10000'));fill('#sp-net-rate-form',{mbps:1000,demandMbps:750});click('#sp-net-rate-form [name=verified]');submit('#sp-net-rate-form');}
  click('#sp-eng-tab-aggregation');fill('#sp-net-group-form',{label:'LAG 1',minLinks:1,demandMbps:1500});for(const e of a.doc.querySelectorAll('#sp-net-group-form [name=member]'))e.checked=true;click('#sp-net-group-form [name=verified]');submit('#sp-net-group-form');assert.match($('#sp-eng-panel-aggregation').textContent,/2 Gbps normal · 1 Gbps after one member loss/);
  click('#sp-eng-tab-vlans');submit('#sp-net-suggest-form');assert.equal($('#sp-net-suggest-apply').disabled,false);click('#sp-net-suggest-apply');assert.match($('#sp-net-vlan').textContent,/Staff/);
  click('#sp-eng-tab-bindings');set('#sp-net-profile',from);set('#sp-net-port','F1');set('#sp-net-bind-mode','trunk');for(const e of a.doc.querySelectorAll('#sp-net-bind-form [name=vlan]'))e.checked=true;submit('#sp-net-bind-form');assert.match($('#sp-eng-panel-bindings').textContent,/trunk · VLAN 10, 20, 30, 40/);
  click('#sp-eng-undo');assert.equal($('#sp-net-bind-remove'),null);click('#sp-eng-redo');assert.ok($('#sp-net-bind-remove'));
  click('#sp-to-export');click('#sp-json');const {plan,drawings}=a.downloads[0],n=drawings.visual.building.systems.networkPlan;assert.equal(n.rates.length,2);assert.equal(n.groups.length,1);assert.equal(n.vlans.length,4);assert.equal(n.bindings.length,1);const designReview=[...w.SriRangaPlannerUX.designReview(plan,drawings)];assert.ok(designReview.find(g=>g.id==='network').findings.some(r=>r.level==='attention'&&r.action.id==='aggregation'&&r.title==='LAG 1'));
  assert.doesNotThrow(()=>w.SriRangaPlanner.importProject({version:1,mode:plan.mode,requirements:plan.r,diagrams:drawings}));assert.deepEqual(JSON.parse(JSON.stringify(plan.bom)),JSON.parse(JSON.stringify(w.SriRangaPlanner.calculate(plan.mode,plan.r).bom)));
 }finally{a.dom.window.close();}
});

test('optical, spanning-tree, gateway and routed transit tasks persist through history and branded project export',()=>{
 const a=workspace('growing'),{$,click,submit,set,w}=a,match=(sel,label)=>[...$(sel).options].find(o=>o.value&&o.textContent.includes(label))?.value,fill=(form,values)=>{for(const [k,v] of Object.entries(values))set(form+' [name='+k+']',String(v));};
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-engineering-workspace');click('[data-sp-side=building]');set('#sp-building-floor [name=label]','Ground');submit('#sp-building-floor');click('[data-sp-side=coordination]');click('#sp-eng-tab-racks');fill('#sp-rack-form',{marker:[...$('#sp-rack-form [name=marker]').options].find(o=>o.value).value,label:'Rack A'});submit('#sp-rack-form');
  click('[data-sp-side=systems]');click('#sp-eng-tab-library');
  for(const [model,label] of [['ubi-usw-24-poe','Edge A'],['hpe-jl682a','Edge B']]){set('#sp-lib-rack',match('#sp-lib-rack','Rack A'));set('#sp-lib-model',model);set('#sp-lib-form [name=label]',label);click('#sp-lib-form [name=reviewed]');submit('#sp-lib-form');assert.equal($('#sp-lib-apply').disabled,false);click('#sp-lib-apply');}
  click('#sp-eng-tab-ports');const from=match('#sp-port-from','Edge A'),to=match('#sp-port-to','Edge B');fill('#sp-system-port-form',{label:'Fibre uplink',from,fromPort:'F1',to,toPort:'F1',lengthM:100});submit('#sp-system-port-form');
  click('#sp-eng-tab-uplinks');fill('#sp-net-rate-form',{mbps:1000,demandMbps:500});click('#sp-net-rate-form [name=verified]');submit('#sp-net-rate-form');
  set('#sp-mobile-eng-task','optical');fill('#sp-opt-form',{lengthM:100,attenuation:3.5,connectors:2,connectorDb:.3,reserveDb:1});submit('#sp-opt-form');assert.match($('#sp-eng-panel-optical').textContent,/3.05 dB/);
  click('#sp-eng-tab-vlans');submit('#sp-net-suggest-form');assert.equal($('#sp-net-suggest-apply').disabled,false);click('#sp-net-suggest-apply');set('#sp-net-vlan','');fill('#sp-net-vlan-form',{vid:99,label:'Transit',cidr:'10.20.1.0/29',gateway:'10.20.1.1',hosts:0});submit('#sp-net-vlan-form');
  click('#sp-eng-tab-bindings');for(const pr of [from,to]){set('#sp-net-profile',pr);set('#sp-net-port','F1');set('#sp-net-bind-mode','trunk');for(const e of a.doc.querySelectorAll('#sp-net-bind-form [name=vlan]'))e.checked=true;submit('#sp-net-bind-form');}
  click('#sp-eng-tab-spanning');fill('#sp-stp-form',{label:'Core RSTP',mode:'rstp',instance:0});submit('#sp-stp-form');assert.match($('#sp-eng-panel-spanning').textContent,/0 blocked link\(s\)/);
  click('#sp-eng-tab-routing');for(const [vid,device] of [[10,from],[20,to]]){set('#sp-route-vlan',String(vid));set('#sp-route-attach',device+'/F1');click('#sp-route-gateway-form [name=confirmed]');submit('#sp-route-gateway-form');}
  click('#sp-eng-tab-routepolicy');fill('#sp-route-transit-form',{vid:99,ipA:'10.20.1.2',ipB:'10.20.1.3'});click('#sp-route-transit-form [name=confirmed]');submit('#sp-route-transit-form');fill('#sp-route-policy-form',{from:10,to:20,service:'HTTPS (TCP 443)',action:'allow'});click('#sp-route-policy-form [name=reviewed]');submit('#sp-route-policy-form');assert.match($('#sp-eng-panel-routepolicy').textContent,/Direct transit · static route candidate/);
  click('#sp-eng-undo');assert.doesNotMatch($('#sp-eng-panel-routepolicy').textContent,/Direct transit · static route candidate/);click('#sp-eng-redo');assert.match($('#sp-eng-panel-routepolicy').textContent,/Direct transit · static route candidate/);
  click('#sp-to-export');click('#sp-json');const {plan,drawings}=a.downloads[0],n=drawings.visual.building.systems.networkPlan;assert.equal(n.optics.length,1);assert.equal(n.spanning.length,1);assert.equal(n.routing.gateways.length,2);assert.equal(n.routing.transits.length,1);assert.equal(n.routing.policies.length,1);const designReview=[...w.SriRangaPlannerUX.designReview(plan,drawings)];assert.equal(designReview.length,8);assert.deepEqual(designReview.map(g=>g.id),["layout","architecture","wireless","cable","building","installation","power","network"]);assert.ok(!designReview.flatMap(g=>g.findings).some(r=>r.title.endsWith(' unavailable')),JSON.stringify(designReview));assert.ok(designReview.find(g=>g.id==='network').findings.some(r=>r.action.id==='optical'));assert.ok(designReview.find(g=>g.id==='network').findings.some(r=>r.action.id==='spanning'));assert.doesNotThrow(()=>w.SriRangaPlanner.importProject({version:1,mode:plan.mode,requirements:plan.r,diagrams:drawings}));assert.deepEqual(JSON.parse(JSON.stringify(plan.bom)),JSON.parse(JSON.stringify(w.SriRangaPlanner.calculate(plan.mode,plan.r).bom)));
 }finally{a.dom.window.close();}
});

test('guided requirements preserve editable assumptions, offer explicit dependent examples, and reveal cross-field errors',()=>{
 const a=workspace('growing'),{$,click,set,submit,visible}=a;
 try{
  const assumptions=$('[data-sp-section=wireless] .sp-ux-details');assert.ok(assumptions);assert.equal(assumptions.open,false);
  const initial=$('[name=wired]').value;set('[name=users]','12');assert.equal($('[name=wired]').value,initial);
  assert.equal($('.sp-ux-count-suggestion').hidden,false);click('.sp-ux-count-suggestion button');assert.equal($('[name=wired]').value,'9');assert.equal($('[name=devices]').value,'24');assert.equal($('[name=vpn]').value,'3');set('[name=users]','60');assert.equal($('.sp-ux-count-suggestion').hidden,false);set('[name=users]','12');
  set('[name=coverage]','0');submit('#sp-form');assert.deepEqual(visible(),['0']);assert.equal(assumptions.open,true);assert.equal($('[data-sp-section=wireless]').hidden,false);
  set('[name=coverage]','150');set('[name=wired]','20');submit('#sp-form');assert.equal($('[data-sp-section=network]').hidden,false);assert.match($('#sp-status').textContent,/Wired seats/);
  set('[name=wired]','9');submit('#sp-form');assert.deepEqual(visible(),['1']);
 }finally{a.dom.window.close();}
});
test('floor context shortcuts and grouped engineering tabs select existing controls without hiding current task',()=>{
 const a=workspace(),{$,click,set,submit,doc}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-editor-toggle');
  assert.equal($('#sp-floor-context').hidden,false);assert.match($('.sp-ux-floor-info').textContent,/[1-9]\d* spaces · proposed layout/);
  assert.equal($('.sp-ux-more-tools').open,false);click('.sp-ux-more-tools summary');assert.equal($('.sp-ux-more-tools').open,true);click('[data-sp-tool=Dimension]');assert.equal($('.sp-ux-more-tools').open,false);assert.equal($('[data-sp-tool=Dimension]').getAttribute('aria-pressed'),'true');
  set('#sp-floor-actions','reference/cad');assert.equal($('#sp-eng-tab-cad').getAttribute('aria-selected'),'true');
  click('[data-sp-side=building]');set('#sp-building-floor [name=label]','Ground');submit('#sp-building-floor');
  click('[data-sp-side=systems]');assert.equal(doc.querySelectorAll('.sp-ux-task-group button').length,4);
  assert.ok(doc.querySelectorAll('#sp-eng-task-nav button:not([hidden])').length<=6);
  set('#sp-mobile-eng-task','thermal');assert.equal($('#sp-eng-tab-thermal').hidden,false);assert.equal($('#sp-eng-tab-optical').hidden,true);
  click('#sp-eng-tab-optical');assert.equal($('#sp-eng-tab-optical').hidden,false);assert.equal($('#sp-eng-tab-thermal').hidden,true);assert.equal($('#sp-mobile-eng-task').value,'optical');
 }finally{a.dom.window.close();}
});

test('floor fit remembers each view, metric positioning is precise, and project format stays compatible',()=>{
 const a=workspace('growing'),{$,w,click,set,submit}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-editor-toggle');
  assert.equal($('#sp-fit').getAttribute('aria-label'),'Fit floor plan');
  const fitted=$('#sp-zoom').textContent;click('#sp-zoom-in');const zoom=$('#sp-zoom').textContent;
  click('[data-sp-view=physical]');assert.equal($('#sp-zoom').textContent,'100%');click('[data-sp-view=visual]');assert.equal($('#sp-zoom').textContent,zoom);
  click('#sp-fit');assert.equal($('#sp-zoom').textContent,fitted);
  click('[data-sp-side=components]');click('[data-sp-add=Router]');
  assert.ok($('#sp-edit-item [name=floorLeftM]'));
  const M=w.SriRangaPlanner,plan=M.calculate('growing',M.defaults('growing')),floor=M.floorGeometry(plan);
  const left=+$('#sp-edit-item [name=floorLeftM]').value,top=+$('#sp-edit-item [name=floorTopM]').value;
  assert.ok(left>=0&&left<=floor.w/floor.scale&&top>=0&&top<=floor.h/floor.scale);
  set('#sp-edit-item [name=floorLeftM]','4.1234');set('#sp-edit-item [name=floorTopM]','5.6789');set('#sp-edit-item [name=label]','Measured router');submit('#sp-edit-item');
  assert.match($('#sp-ux-selected').textContent,/4\.12 m left \/ 5\.68 m top/);
  click('[aria-label="Focus selected object on floor"]');click('#sp-fit');assert.equal($('#sp-zoom').textContent,fitted);
  click('#sp-to-export');click('#sp-json');const saved=a.downloads[0],n=saved.drawings.visual.nodes.find(n=>n.label==='Measured router');
  assert.ok(Math.abs((n.x-floor.x)/floor.scale-4.1234)<1e-7);assert.ok(Math.abs((n.y-floor.y)/floor.scale-5.6789)<1e-7);
  assert.equal(n.floorLeftM,undefined);assert.equal(n.floorTopM,undefined);
  assert.doesNotThrow(()=>M.importProject({version:1,mode:saved.plan.mode,requirements:saved.plan.r,diagrams:saved.drawings,notes:''}));
 }finally{a.dom.window.close();}
});

test('floor drawing requires a deliberate drag and displays live dimensions without polluting undo',()=>{
 const a=workspace('growing'),{$,w,click,submit}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-editor-toggle');click('#sp-fit');
  const M=w.SriRangaPlanner,plan=M.calculate('growing',M.defaults('growing')),drawings=M.diagrams(plan),f=M.floorGeometry(plan);
  const s={key:'visual',drawings,plan,selected:null};w.SriRangaPlannerUX.fitCamera(s,$('#sp-diagram'));
  const screen=(x,y)=>[500+(x-s.camera.cx)*s.camera.zoom,300+(y-s.camera.cy)*s.camera.zoom];
  const pointer=(type,p)=>{const ev=new w.MouseEvent(type,{clientX:p[0],clientY:p[1],bubbles:true,cancelable:true,button:0});Object.defineProperties(ev,{pointerId:{value:1},pointerType:{value:'mouse'}});$('#sp-canvas').dispatchEvent(ev);};
  click('[data-sp-tool=Wall]');const p=screen(f.x+2*f.scale,f.y+4*f.scale),q=screen(f.x+7*f.scale,f.y+4*f.scale);
  pointer('pointerdown',p);pointer('pointerup',p);assert.match($('#sp-status').textContent,/Drag to draw/);assert.equal($('#sp-undo').disabled,true);
  pointer('pointerdown',p);pointer('pointermove',q);assert.equal($('#sp-ux-gesture').hidden,false);assert.match($('#sp-ux-gesture').textContent,/Wall · [\d.]+ m/);
  pointer('pointerup',q);assert.equal($('#sp-ux-gesture').hidden,true);assert.equal($('#sp-undo').disabled,false);
  click('#sp-to-export');click('#sp-json');assert.equal(a.downloads[0].drawings.visual.shapes.length,drawings.visual.shapes.length+1);
 }finally{a.dom.window.close();}
});

test('engineering draft protection preserves record selection, undo and contextual navigation when cancelled',()=>{
 const a=workspace('growing'),{$,w,click,set,submit}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-engineering-workspace');click('[data-sp-side=building]');
  set('#sp-building-floor [name=label]','Ground');submit('#sp-building-floor');
  set('#sp-building-floor [name=label]','First');set('#sp-building-floor [name=elevation]','3.5');submit('#sp-building-floor');
  const selected=$('#sp-building-select').value,other=[...$('#sp-building-select').options].find(o=>o.value!==selected).value;
  set('#sp-building-level [name=label]','Unapplied edit');assert.match($('#sp-ux-draft').textContent,/Unapplied changes/);
  w.confirm=()=>false;set('#sp-building-select',other);assert.equal($('#sp-building-select').value,selected);assert.equal($('#sp-building-level [name=label]').value,'Unapplied edit');
  click('#sp-eng-undo');assert.equal($('#sp-building-level [name=label]').value,'Unapplied edit');
  assert.match($('.sp-ux-next-task').textContent,/rack elevations/);click('.sp-ux-next-task');assert.equal($('[data-sp-side=building]').getAttribute('aria-pressed'),'true');
  w.confirm=()=>true;set('#sp-building-select',other);assert.equal($('#sp-building-select').value,other);assert.equal($('#sp-ux-draft').hidden,true);
  click('#sp-building-load');assert.equal($('#sp-designer').hidden,false);assert.equal($('#sp-advanced-workspace').hidden,true);
  click('#sp-engineering-workspace');click('[data-sp-side=systems]');click('#sp-eng-tab-optical');
  assert.match($('.sp-ux-next-task').textContent,/Create port profiles/);click('.sp-ux-next-task');assert.equal($('#sp-eng-tab-profiles').getAttribute('aria-selected'),'true');
 }finally{a.dom.window.close();}
});

test('floor emphasis, expanding the canvas and tapping a room preserve unchanged geometry, pending property inputs and history',()=>{
 const a=workspace('growing'),{$,w,click,set,submit}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-editor-toggle');click('#sp-fit');
  const M=w.SriRangaPlanner,p=M.calculate('growing',M.defaults('growing')),d=M.diagrams(p),room=d.visual.shapes.find(sh=>sh.roomUse==='flex');
  const s={key:'visual',drawings:d,plan:p,selected:null};w.SriRangaPlannerUX.fitCamera(s,$('#sp-diagram'));
  const x=500+((room.x1+room.x2)/2-s.camera.cx)*s.camera.zoom,y=300+((room.y1+room.y2)/2-s.camera.cy)*s.camera.zoom;
  const pointer=(type,x,y)=>{const ev=new w.MouseEvent(type,{clientX:x,clientY:y,bubbles:true,cancelable:true,button:0});Object.defineProperties(ev,{pointerId:{value:1},pointerType:{value:'mouse'}});$('#sp-canvas').dispatchEvent(ev);};
  pointer('pointermove',x,y);assert.equal($('#sp-floor-hover').hidden,false);assert.match($('#sp-floor-hover').textContent,/Flexible/);
  pointer('pointerdown',x,y);pointer('pointerup',x,y);assert.equal($('#sp-object').value,room.id);assert.equal($('#sp-undo').disabled,true);
  set('#sp-edit-item [name=label]','Unapplied room name');click('#sp-floor-expand');assert.equal($('#sp-designer').classList.contains('sp-floor-expanded'),true);
  assert.equal($('#sp-edit-item [name=label]').value,'Unapplied room name');set('#sp-floor-emphasis','network');assert.equal($('#sp-edit-item [name=label]').value,'Unapplied room name');assert.equal($('#sp-undo').disabled,true);
  click('#sp-floor-expand');assert.equal($('#sp-designer').classList.contains('sp-floor-expanded'),false);
  click('#sp-to-export');click('#sp-json');const saved=a.downloads[0];
  assert.equal(JSON.stringify(saved.drawings.visual),JSON.stringify(d.visual));assert.equal(saved.drawings.visual.floorEmphasis,undefined);
  assert.doesNotThrow(()=>M.importProject({version:1,mode:saved.plan.mode,requirements:saved.plan.r,diagrams:saved.drawings,notes:''}));
 }finally{a.dom.window.close();}
});

test('visual footprint sketch previews independently, applies original dimensions together, stays in the sizing model',()=>{
 const a=workspace('growing'),{$,w,click,submit}=a;
 try{
  const canvas=$('#sp-footprint-canvas'),width=$('[name=width]'),area=$('[name=area]'),before=[width.value,area.value];
  $('.sp-ux-footprint').open=true;canvas.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
  assert.deepEqual([width.value,area.value],before);assert.equal($('#sp-footprint-apply').disabled,false);
  click('#sp-footprint-apply');assert.equal(+width.value,+before[0]+1);assert.equal(+area.value,Math.round((+before[0]+1)*+before[1]/+before[0]));
  assert.equal($('#sp-footprint-apply').disabled,true);submit('#sp-form');assert.equal($('#sp-tab-1').getAttribute('aria-selected'),'true');
 }finally{a.dom.window.close();}
});

test('visual room presets clear only generated geometry; place measured rooms and draft shared walls with undo, redo and valid exports',()=>{
 const a=workspace('growing'),{$,w,click,submit}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-editor-toggle');click('#sp-fit');
  const M=w.SriRangaPlanner,plan=M.calculate('growing',M.defaults('growing')),drawings=M.diagrams(plan),f=M.floorGeometry(plan);
  const state={key:'visual',drawings,plan,selected:null};w.SriRangaPlannerUX.fitCamera(state,$('#sp-diagram'));
  const screen=(x,y)=>[500+(f.x+x*f.scale-state.camera.cx)*state.camera.zoom,300+(f.y+y*f.scale-state.camera.cy)*state.camera.zoom];
  const pointer=(type,p)=>{const ev=new w.MouseEvent(type,{clientX:p[0],clientY:p[1],bubbles:true,cancelable:true,button:0});Object.defineProperties(ev,{pointerId:{value:1},pointerType:{value:'mouse'}});$('#sp-canvas').dispatchEvent(ev);};
  const tap=(x,y)=>{const p=screen(x,y);pointer('pointerdown',p);pointer('pointerup',p);};
  const drag=(x,y,X,Y)=>{pointer('pointerdown',screen(x,y));pointer('pointermove',screen(X,Y));pointer('pointerup',screen(X,Y));};
  const preset=k=>{click('.sp-ux-build summary');click('[data-sp-room='+k+']');};
  click('.sp-ux-build summary');click('#sp-clear-suggested');assert.equal($('.sp-ux-build').open,false);assert.match($('.sp-ux-floor-info').textContent,/0 spaces · custom layout/);
  click('#sp-undo');assert.match($('.sp-ux-floor-info').textContent,/proposed layout/);click('#sp-redo');
  click('#sp-build-walls');preset('meeting');assert.match($('#sp-tool-hint').textContent,/4 × 5 m/);tap(1,1);assert.equal($('#sp-edit-item [name=label]').value,'Meeting room');
  preset('office');drag(5,1,8,6);assert.equal($('#sp-edit-item [name=label]').value,'Private office');
  preset('storage');tap(2,2);assert.match($('#sp-status').textContent,/overlaps Meeting room/);assert.equal($('[data-sp-tool=Room]').getAttribute('aria-pressed'),'true');
  click('[data-sp-tool=Select]');click('#sp-undo');click('#sp-redo');click('#sp-to-export');click('#sp-json');
  const saved=a.downloads[0],d=saved.drawings.visual,rooms=d.shapes.filter(sh=>sh.type==='Room'),walls=d.shapes.filter(sh=>sh.type==='Wall');
  assert.equal(rooms.length,2);assert.equal(walls.length,7);assert.ok(walls.every(sh=>sh.proposed&&sh.wallThickness===.12));
  assert.equal(rooms[0].roomUse,'meeting');assert.equal(rooms[1].roomUse,'office');
  const size=M.roomSize(plan,rooms[0]),size2=M.roomSize(plan,rooms[1]);assert.ok(Math.abs(size.width-4)<1e-6&&Math.abs(size.depth-5)<1e-6);assert.ok(Math.abs(size2.width-3)<1e-6&&Math.abs(size2.depth-5)<1e-6);
  assert.deepEqual(JSON.parse(JSON.stringify(d.nodes)),JSON.parse(JSON.stringify(drawings.visual.nodes)));
  assert.deepEqual(JSON.parse(JSON.stringify(d.links)),JSON.parse(JSON.stringify(drawings.visual.links)));
  assert.deepEqual(saved.drawings.logical,JSON.parse(JSON.stringify(drawings.logical)));assert.deepEqual(saved.drawings.physical,JSON.parse(JSON.stringify(drawings.physical)));
  assert.doesNotThrow(()=>M.importProject({version:1,mode:plan.mode,requirements:plan.r,diagrams:saved.drawings,notes:''}));
 }finally{a.dom.window.close();}
});

test('floating tools remain closed after selection, dismiss on Escape and hover-away, and never lose tool selection',async()=>{
 const a=workspace('growing'),{$,w,click,submit}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-editor-toggle');
  const menu=$('.sp-ux-more-tools'),summary=menu.querySelector('summary'),pointer=type=>{const e=new w.MouseEvent(type,{bubbles:false});Object.defineProperty(e,'pointerType',{value:'mouse'});summary.dispatchEvent(e);};
  pointer('pointerenter');assert.equal(menu.open,true);pointer('pointerleave');await new Promise(r=>setTimeout(r,280));assert.equal(menu.open,false);
  click('.sp-ux-more-tools summary');assert.equal(menu.open,true);click('[data-sp-tool=Dimension]');assert.equal(menu.open,false);assert.equal($('[data-sp-tool=Dimension]').getAttribute('aria-pressed'),'true');
  click('.sp-ux-more-tools summary');summary.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(menu.open,false);assert.equal(a.doc.activeElement,summary);
  click('.sp-ux-build summary');assert.equal($('.sp-ux-build').open,true);click('.sp-ux-more-tools summary');assert.equal($('.sp-ux-build').open,false);
 }finally{a.dom.window.close();}
});

test('clearing suggested geometry preserves confirmed and imported drawings, hosted walls and saved engineering state',()=>{
 const a=workspace('growing'),{w}=a;
 try{
  const M=w.SriRangaPlanner,p=M.calculate('growing',M.defaults('growing')),d=M.diagrams(p).visual;
  const wall=d.shapes.find(sh=>sh.type==='Wall'),confirmed=d.shapes.find(sh=>sh.type==='Rectangle');confirmed.proposed=false;
  const imported={id:'ifc-123',type:'Room',proposed:true,label:'Imported room'},custom={id:'custom123',type:'Wall',proposed:true},opening={id:'custom124',type:'Door',bim:{host:wall.id}},building={floors:[{id:'f1'}]},engineering={routing:true};
  d.shapes.push(imported,custom,opening);d.building=building;d.engineering=engineering;const nodes=d.nodes,links=d.links,s={drawings:{visual:d},selected:wall.id};
  w.SriRangaPlannerUX.clearSuggested(s);
  assert.deepEqual(Array.from(d.shapes,sh=>sh.id).sort(),[wall.id,confirmed.id,imported.id,custom.id,opening.id].sort());
  assert.strictEqual(d.nodes,nodes);assert.strictEqual(d.links,links);assert.strictEqual(d.building,building);assert.strictEqual(d.engineering,engineering);assert.equal(s.selected,wall.id);
 }finally{a.dom.window.close();}
});

test('precision drawing creates a concave footprint, measured perimeter, wall and hosted door atomically with existing history and exports',()=>{
 const a=workspace('growing'),{$,w,click,set,submit}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-editor-toggle');
  const open=()=>{click('.sp-ux-build summary');click('#sp-open-precision');assert.equal($('#sp-precision').open,true);};
  const point=(x,y)=>{set('#sp-precision-x',String(x));set('#sp-precision-y',String(y));click('#sp-precision-point');};
  open();point(1,1);point(12,1);point(12,7);point(7,7);point(7,13);point(1,13);
  assert.match($('#sp-precision-measure').textContent,/102.00 m²/);
  // Draft changes remain outside the actual drawing/history until applying.
  assert.equal($('#sp-undo').disabled,true);click('#sp-precision-clear');click('#sp-precision-perimeter');click('#sp-precision-apply');
  assert.equal($('#sp-precision').open,false);assert.match($('.sp-ux-floor-info').textContent,/102.00 m² outline/);
  click('#sp-undo');assert.doesNotMatch($('.sp-ux-floor-info').textContent,/outline/);click('#sp-redo');
  open();click('[data-sp-precision=wall]');point(2,2);set('#sp-precision-length','4.125');set('#sp-precision-angle','30');click('#sp-precision-vector');
  set('#sp-precision-wall-label','Measured partition');set('#sp-precision-thickness','0.15');set('#sp-precision-wall-height','2.8');click('#sp-precision-apply');
  assert.equal($('#sp-precision').open,false);assert.equal($('#sp-edit-item [name=label]').value,'Measured partition');
  const wall=$('#sp-object').value;open();click('[data-sp-precision=door]');set('#sp-precision-host',wall);
  set('#sp-precision-offset','3.8');set('#sp-precision-door-width','0.925');click('#sp-precision-apply');assert.match($('#sp-precision-status').textContent,/fit within/);assert.equal($('#sp-precision').open,true);
  set('#sp-precision-offset','1.125');set('#sp-precision-door-height','2.05');set('#sp-precision-door-label','Precise door');click('#sp-precision-apply');
  assert.equal($('#sp-precision').open,false);assert.equal($('#sp-edit-item [name=label]').value,'Precise door');
  click('#sp-undo');click('#sp-redo');click('#sp-to-export');click('#sp-json');
  const {plan,drawings}=a.downloads[0],M=w.SriRangaPlanner,d=drawings.visual,sh=d.shapes.find(v=>v.id===wall),door=d.shapes.find(v=>v.label==='Precise door');
  assert.equal(d.outline.length,6);assert.equal(M.floorOutline(d.outline,plan).area,102);assert.equal(d.shapes.filter(sh=>sh.type==='Wall').length,7);
  assert.ok(Math.abs(Math.hypot(sh.x2-sh.x1,sh.y2-sh.y1)/M.floorGeometry(plan).scale-4.125)<1e-6);
  assert.equal(door.bim.width,.925);assert.equal(door.bim.offset,1.125);assert.equal(door.bim.host,wall);
  assert.doesNotThrow(()=>M.importProject({version:1,mode:plan.mode,requirements:plan.r,diagrams:drawings,notes:''}));
  assert.deepEqual(JSON.parse(JSON.stringify(M.calculate(plan.mode,plan.r).bom)),JSON.parse(JSON.stringify(plan.bom)));
 }finally{a.dom.window.close();}
});

test('precision invalid crossings and cancelled drafts preserve the previous outline and history',()=>{
 const a=workspace('growing'),{$,click,set,submit}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-editor-toggle');
  click('.sp-ux-build summary');click('#sp-open-precision');
  for(const [x,y] of [[1,1],[9,9],[9,1],[1,9]]){set('#sp-precision-x',String(x));set('#sp-precision-y',String(y));click('#sp-precision-point');}
  click('#sp-precision-apply');assert.match($('#sp-precision-status').textContent,/cross|area/);assert.equal($('#sp-precision').open,true);
  click('#sp-precision-cancel');assert.equal($('#sp-precision').open,false);assert.equal($('#sp-undo').disabled,true);
  click('#sp-to-export');click('#sp-json');assert.equal(a.downloads[0].drawings.visual.outline,undefined);
 }finally{a.dom.window.close();}
});

test('compact tool palettes keep one active group, all original tools, room options and keyboard focus',async()=>{
 const a=workspace('growing'),{$,w,click,submit,doc}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-editor-toggle');
  const more=$('.sp-ux-more-tools'),build=$('.sp-ux-build'),mt=more.querySelector('summary'),bt=build.querySelector('summary'),rooms=()=>[...build.querySelectorAll('[data-sp-room]:not([hidden])')].map(x=>x.dataset.spRoom);
  assert.equal(mt.getAttribute('aria-controls'),'sp-more-palette');assert.equal(bt.getAttribute('aria-controls'),'sp-build-palette');
  assert.equal(more.querySelectorAll('[data-sp-tool]').length,7);assert.equal(more.querySelectorAll('.sp-ux-tool-caption').length,7);
  assert.equal(more.dataset.columns,'4');assert.equal(more.querySelectorAll('[data-sp-tool]:not([hidden])').length,7);
  assert.deepEqual(rooms(),['work','meeting','office','reception','focus']);
  click('.sp-ux-build summary');assert.equal(bt.getAttribute('aria-expanded'),'true');click('[data-sp-room-group=facilities]');
  assert.deepEqual(rooms(),['it','pantry','washroom','storage','other']);assert.equal($('[data-sp-room-group=facilities]').getAttribute('aria-pressed'),'true');
  assert.equal($('[data-sp-room-group=office]').getAttribute('aria-pressed'),'false');
  click('#sp-build-walls');click('[data-sp-room=it]');assert.equal(build.open,false);assert.match($('#sp-tool-hint').textContent,/IT \/ server room.*Draft walls enabled/);
  click('.sp-ux-build summary');assert.equal($('[data-sp-room=it]').getAttribute('aria-pressed'),'true');assert.equal($('#sp-build-walls').checked,true);
  click('.sp-ux-build .sp-ux-palette-dismiss');assert.equal(doc.activeElement,bt);
  click('.sp-ux-more-tools summary');assert.equal(mt.getAttribute('aria-expanded'),'true');assert.equal(build.open,false);
  click('[data-sp-tool=Passage]');assert.equal(more.open,false);assert.equal($('[data-sp-tool=Passage]').getAttribute('aria-pressed'),'true');assert.equal($('[data-sp-room=it]').getAttribute('aria-pressed'),'false');
  // Hover then click pins the palette until a second click or external dismissal.
  const pointer=(type)=>{const ev=new w.MouseEvent(type,{bubbles:false});Object.defineProperty(ev,'pointerType',{value:'mouse'});mt.dispatchEvent(ev);};
  bt.blur();doc.activeElement?.blur();pointer('pointerenter');assert.equal(more.open,true);
  mt.dispatchEvent(new w.MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));pointer('pointerleave');await new Promise(r=>setTimeout(r,260));
  assert.equal(more.open,true);mt.dispatchEvent(new w.MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));assert.equal(more.open,false);
  click('.sp-ux-more-tools summary');doc.body.dispatchEvent(new w.MouseEvent('pointerdown',{bubbles:true}));assert.equal(more.open,false);assert.equal(mt.getAttribute('aria-expanded'),'false');
  const toolNodes=[...more.querySelectorAll('[data-sp-tool]')];
  for(const view of ['logical','physical','visual']){
    click('[data-sp-view='+view+']');
    const visible=[...more.querySelectorAll('[data-sp-tool]:not([hidden])')];
    assert.equal(visible.length,view==='visual'?7:3);
    assert.equal(more.dataset.columns,view==='visual'?'4':'3');
    assert.deepEqual([...more.querySelectorAll('[data-sp-tool]')],toolNodes);
    click('.sp-ux-more-tools summary');assert.equal(more.open,true);
    click('.sp-ux-more-tools .sp-ux-palette-dismiss');assert.equal(more.open,false);
  }
  assert.equal($('#sp-undo').disabled,true);
 }finally{a.dom.window.close();}
});

test('precision drawing cannot apply unconfirmed point fields; Enter confirms a coordinate and discarded edits leave history intact',()=>{
 const a=workspace('growing'),{$,w,click,set,submit}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-editor-toggle');click('.sp-ux-build summary');click('#sp-open-precision');
  set('#sp-precision-x','1.25');set('#sp-precision-y','2');click('#sp-precision-apply');assert.match($('#sp-precision-status').textContent,/Set exact point/);
  $('#sp-precision-y').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));assert.match($('#sp-precision-measure').textContent,/1 corner/);
  set('#sp-precision-length','4');set('#sp-precision-angle','30');click('#sp-precision-apply');assert.match($('#sp-precision-status').textContent,/Set by length/);
  $('#sp-precision-angle').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));assert.match($('#sp-precision-measure').textContent,/2 corners/);
  set('#sp-precision-x','5');set('#sp-precision-y','6');w.confirm=()=>false;
  set('#sp-precision-index','0');assert.equal($('#sp-precision-index').value,'2');assert.equal($('#sp-precision-x').value,'5');
  click('[data-sp-precision=door]');assert.equal($('[data-sp-precision=outline]').getAttribute('aria-pressed'),'true');click('#sp-precision-cancel');
  assert.equal($('#sp-precision').open,false);assert.equal($('#sp-undo').disabled,true);
 }finally{a.dom.window.close();}
});

test('room presets place directly on the suggested floor and protect occupied spaces',()=>{
 const a=workspace('growing'),{$,w,click,submit}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-editor-toggle');click('#sp-fit');
  const M=w.SriRangaPlanner,plan=M.calculate('growing',M.defaults('growing')),original=M.diagrams(plan),UX=w.SriRangaPlannerUX;
  const state={key:'visual',drawings:original,plan,selected:null};UX.fitCamera(state,$('#sp-diagram'));
  const screen=sh=>[500+((sh.x1+sh.x2)/2-state.camera.cx)*state.camera.zoom,300+((sh.y1+sh.y2)/2-state.camera.cy)*state.camera.zoom];
  const tap=sh=>{const [clientX,clientY]=screen(sh);for(const type of ['pointerdown','pointerup']){const ev=new w.MouseEvent(type,{clientX,clientY,bubbles:true,cancelable:true,button:0});Object.defineProperties(ev,{pointerId:{value:1},pointerType:{value:'mouse'}});$('#sp-canvas').dispatchEvent(ev);}};
  const preset=k=>{click('.sp-ux-build summary');click('[data-sp-room='+k+']');};
  const exportBoard=()=>{click('#sp-to-export');click('#sp-json');const result=a.downloads.at(-1).drawings;click('#sp-back-design');return result;};
  const flexible=original.visual.shapes.find(sh=>sh.roomUse==='flex'),target=original.visual.shapes.find(sh=>sh.roomUse==='work');
  preset('meeting');tap(flexible);assert.match($('#sp-status').textContent,/Room placed/);assert.equal($('#sp-edit-item [name=label]').value,'Meeting room');
  const after=exportBoard(),custom=after.visual.shapes.find(sh=>sh.type==='Room');
  assert.equal(custom.roomUse,'meeting');
  const area=sh=>{const r=M.roomSize(plan,sh);return r.width*r.depth;};
  assert.ok(Math.abs(after.visual.shapes.filter(sh=>sh.roomUse==='flex').reduce((a,sh)=>a+area(sh),0)+area(custom)-area(flexible))<1e-6);
  const json=v=>JSON.parse(JSON.stringify(v));
  assert.deepEqual(after.visual.nodes,json(original.visual.nodes));assert.deepEqual(after.visual.links,json(original.visual.links));
  assert.deepEqual(after.logical,json(original.logical));assert.deepEqual(after.physical,json(original.physical));
  assert.deepEqual(after.visual.shapes.filter(sh=>sh.id.startsWith('proposed-')),json(original.visual.shapes.filter(sh=>sh.id.startsWith('proposed-'))));
  click('#sp-undo');assert.deepEqual(exportBoard(),json(original));click('#sp-redo');assert.deepEqual(exportBoard(),after);
  preset('office');w.confirm=()=>false;tap(target);assert.match($('#sp-status').textContent,/cancelled/);assert.match($('#sp-ux-selected').textContent,/cancelled/);
  assert.deepEqual(exportBoard(),after);
  w.confirm=()=>true;tap(target);const repurposed=exportBoard(),replacement=repurposed.visual.shapes.find(sh=>sh.roomUse==='office'&&sh.type==='Room');
  assert.ok(replacement);assert.equal(footprintSize(replacement),footprintSize(target));assert.ok(!repurposed.visual.shapes.some(sh=>sh.id===target.id));
  function footprintSize(sh){const r=M.roomSize(plan,sh);return [r.width.toFixed(6),r.depth.toFixed(6)].join('x');}
  preset('meeting');tap(custom);assert.match($('#sp-status').textContent,/overlaps Meeting room/);click('#sp-placement-cancel');
  assert.equal($('[data-sp-tool=Select]').getAttribute('aria-pressed'),'true');
  assert.doesNotThrow(()=>M.importProject({version:1,mode:plan.mode,requirements:plan.r,diagrams:repurposed,notes:''}));
 }finally{a.dom.window.close();}
});

test('blank floor clears only the working visual board, preserves snapshots, and supports undo, new rooms and projects',()=>{
 const a=workspace('growing'),{$,w,click,set,submit}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-engineering-workspace');
  click('[data-sp-side=building]');set('#sp-building-floor [name=label]','Existing floor');submit('#sp-building-floor');click('#sp-diagram-workspace');
  const exportBoard=()=>{click('#sp-to-export');click('#sp-json');const result=a.downloads.at(-1).drawings;click('#sp-back-design');return result;};
  const before=exportBoard();assert.ok(before.visual.building.floors.length);
  click('.sp-ux-build summary');w.confirm=()=>false;click('#sp-start-blank');assert.deepEqual(exportBoard(),before);
  if(!$('.sp-ux-build').open)click('.sp-ux-build summary');w.confirm=()=>true;click('#sp-start-blank');
  assert.match($('.sp-ux-floor-info').textContent,/0 spaces · blank floor/);assert.equal($('#sp-start-blank').disabled,true);
  const blank=exportBoard();assert.deepEqual(blank.visual.nodes,[]);assert.deepEqual(blank.visual.links,[]);assert.deepEqual(blank.visual.shapes,[]);
  assert.equal(blank.visual.scaled,true);assert.deepEqual(blank.visual.building,before.visual.building);
  assert.deepEqual(blank.logical,before.logical);assert.deepEqual(blank.physical,before.physical);
  click('#sp-undo');assert.deepEqual(exportBoard(),before);click('#sp-redo');assert.deepEqual(exportBoard(),blank);
  click('#sp-fit');const M=w.SriRangaPlanner,plan=M.calculate('growing',M.defaults('growing')),state={key:'visual',drawings:blank,plan,selected:null};
  w.SriRangaPlannerUX.fitCamera(state,$('#sp-diagram'));const f=M.floorGeometry(plan),clientX=500+(f.x+f.scale-state.camera.cx)*state.camera.zoom,clientY=300+(f.y+f.scale-state.camera.cy)*state.camera.zoom;
  click('.sp-ux-build summary');click('[data-sp-room=meeting]');for(const type of ['pointerdown','pointerup']){const ev=new w.MouseEvent(type,{clientX,clientY,bubbles:true,cancelable:true,button:0});Object.defineProperties(ev,{pointerId:{value:1},pointerType:{value:'mouse'}});$('#sp-canvas').dispatchEvent(ev);}
  assert.equal($('#sp-edit-item [name=label]').value,'Meeting room');const built=exportBoard();
  assert.equal(built.visual.shapes.filter(sh=>sh.type==='Room').length,1);assert.deepEqual(built.visual.nodes,[]);
  assert.doesNotThrow(()=>M.importProject({version:1,mode:plan.mode,requirements:plan.r,diagrams:built,notes:''}));
 }finally{a.dom.window.close();}
});

test('engineering task navigator defaults to compact controls and safely switches to grouped tiles',()=>{
 const a=workspace('growing'),{$,click,set,submit}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-engineering-workspace');
  const work=$('#sp-advanced-workspace');assert.equal(work.dataset.spNavMode,'compact');assert.equal($('#sp-eng-prerequisite').hidden,false);
  assert.equal($('[data-sp-side=systems]').disabled,true);
  click('#sp-eng-storey-shortcut');assert.equal($('#sp-eng-tab-storeys').getAttribute('aria-selected'),'true');
  set('#sp-building-floor [name=label]','Ground');submit('#sp-building-floor');assert.equal($('#sp-eng-prerequisite').hidden,true);
  set('#sp-mobile-eng-category','systems');set('#sp-mobile-eng-task','optical');assert.equal($('#sp-eng-tab-optical').getAttribute('aria-selected'),'true');
  click('#sp-eng-browse-tasks');assert.equal(work.dataset.spNavMode,'tiles');assert.equal($('#sp-eng-browse-tasks').getAttribute('aria-pressed'),'true');
  set('#sp-mobile-eng-task','profiles');assert.equal($('#sp-eng-tab-profiles').getAttribute('aria-selected'),'true');
  set('#sp-mobile-eng-task','optical');const groups=[...work.querySelectorAll('.sp-ux-task-group button')],other=groups.find(b=>b.getAttribute('aria-pressed')!=='true'),chosen=groups.find(b=>b.getAttribute('aria-pressed')==='true');
  other.click();chosen.click();assert.equal($('#sp-mobile-eng-task').value,'optical');
  click('#sp-eng-browse-tasks');assert.equal(work.dataset.spNavMode,'compact');assert.equal($('#sp-mobile-eng-task').value,'optical');
 }finally{a.dom.window.close();}
});

const waitFor=async(fn)=>{for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,10));}assert.fail('Timed out waiting for project transaction');};
test('planner branded dropdowns support requirement values, dynamic floor tasks and empty saved projects',async()=>{
 const a=workspace('network',new IDBFactory(),false,true),{$,doc,w,click,submit}=a;
 const choose=async(selector,text)=>{
   const select=$(selector);await waitFor(()=>select.parentElement.querySelector('.sel-trig'));select.parentElement.querySelector('.sel-trig').click();
   const op=[...doc.querySelectorAll('.sel-pop .sel-opt')].find(e=>e.textContent===text);assert.ok(op,text);op.click();
 };
 try{
  click('[data-sp-category=firewall]');await choose('[name=ha]','High availability pair');assert.equal($('[name=ha]').value,'1');
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-editor-toggle');click('#sp-engineering-workspace');
  await waitFor(()=>$('#sp-mobile-eng-category').parentElement.querySelector('.sel-trig'));
  assert.equal($('#sp-mobile-eng-category').parentElement.querySelector('.sel-trig').getAttribute('aria-label'),'Category');
  click('#sp-my-projects');await waitFor(()=>$('#sp-project-list').parentElement.querySelector('.sel-trig')&&!$('#sp-project-close').disabled);
  assert.equal($('#sp-project-list').parentElement.querySelector('.sel-trig').textContent,'No options for Saved project');
  click('#sp-project-close');click('#sp-to-export');click('#sp-json');assert.equal(a.downloads.at(-1).plan.r.ha,1);
 }finally{a.dom.window.close();}
});

test('project name can be edited before export and saved without regenerating or losing drawings',async()=>{
 const a=workspace('growing'),{$,click,set,submit}=a;
 try{
  assert.equal($('#sp-requirements-project-name').closest('details'),null);
  set('#sp-requirements-project-name','Initial office');submit('#sp-form');click('#sp-to-design');click('#sp-editor-toggle');click('[data-sp-add=Router]');click('#sp-to-export');
  assert.equal($('#sp-export-project-name').value,'Initial office');click('#sp-json');const original=a.downloads[0].drawings;
  set('#sp-export-project-name','Renamed office');assert.deepEqual(a.visible(),['3']);assert.equal($('#sp-requirements-project-name').value,'Renamed office');
  click('#sp-json');assert.equal(a.downloads.at(-1).plan.r.project,'Renamed office');assert.deepEqual(a.downloads.at(-1).drawings,original);
  click('#sp-save-project');assert.equal($('#sp-project-name').value,'Renamed office');set('#sp-project-name','Saved office title');submit('#sp-project-save-form');
  await waitFor(()=>$('#sp-project-message').textContent.includes('version 1.')&&!$('#sp-project-close').disabled);click('#sp-project-close');
  assert.equal($('#sp-export-project-name').value,'Saved office title');click('#sp-json');assert.equal(a.downloads.at(-1).plan.r.project,'Saved office title');assert.deepEqual(a.downloads.at(-1).drawings,original);
  click('#sp-my-projects');await waitFor(()=>$('#sp-version-list').options.length===1&&!$('#sp-project-close').disabled);
  click('#sp-version-open');await waitFor(()=>a.visible()[0]==='1');click('#sp-to-design');click('#sp-to-export');assert.equal($('#sp-export-project-name').value,'Saved office title');
  click('#sp-json');assert.deepEqual(a.downloads.at(-1).drawings,original);
 }finally{a.dom.window.close();}
});

test('named local projects persist across page sessions, restore old versions, and branch without overwriting',async()=>{
 const db=new IDBFactory(),a=workspace('growing',db);let b;
 const save=async(w,version,note='')=>{
  const {$,click,set,submit}=w;click('#sp-save-project');set('#sp-project-name','Bengaluru office');set('#sp-project-note',note);submit('#sp-project-save-form');
  await waitFor(()=>$('#sp-project-message').textContent.includes('version '+version+'.')&&!$('#sp-project-close').disabled);
  click('#sp-project-close');
 };
 try{
  a.submit('#sp-form');a.click('#sp-to-design');
  await save(a,1,'Baseline');
  a.click('#sp-editor-toggle');a.click('[data-sp-add=Router]');
  await save(a,2,'Extra router');
  a.dom.window.close();

  b=workspace('growing',db);b.click('#sp-my-projects');await waitFor(()=>b.$('#sp-version-list').options.length===2&&!b.$('#sp-project-close').disabled);
  assert.match(b.$('#sp-version-list').options[0].textContent,/v2 — Extra router/);
  b.set('#sp-version-list',b.$('#sp-version-list').options[1].value);b.click('#sp-version-open');await waitFor(()=>b.$('#sp-tab-1').getAttribute('aria-selected')==='true');
  assert.match(b.$('#sp-project-version').textContent,/v1/);
  b.click('#sp-to-design');b.click('#sp-to-export');b.click('#sp-json');const baseline=b.downloads[0].drawings;
  const M=b.w.SriRangaPlanner,plan=M.calculate('growing',M.defaults('growing'));assert.equal(baseline.logical.nodes.length,M.diagrams(plan).logical.nodes.length);
  await save(b,3,'Branch from baseline');b.click('#sp-my-projects');await waitFor(()=>b.$('#sp-version-list').options.length===3&&!b.$('#sp-project-close').disabled);
  assert.match(b.$('#sp-version-details').textContent,/Based on v1/);
  const opts=[...b.$('#sp-version-list').options];b.set('#sp-version-list',opts[1].value);b.click('#sp-version-open');await waitFor(()=>b.$('#sp-project-version').textContent.includes('v2')&&b.$('#sp-tab-1').getAttribute('aria-selected')==='true');
  b.click('#sp-to-design');b.click('#sp-to-export');b.click('#sp-json');assert.equal(b.downloads.at(-1).drawings.logical.nodes.length,baseline.logical.nodes.length+1);
  b.click('#sp-my-projects');await waitFor(()=>b.$('#sp-version-list').options.length===3&&!b.$('#sp-project-close').disabled);
  b.set('#sp-version-list',[...b.$('#sp-version-list').options].find(o=>o.textContent.startsWith('v1')).value);b.click('#sp-version-delete');await waitFor(()=>b.$('#sp-version-list').options.length===2&&!b.$('#sp-project-close').disabled);
  assert.ok([...b.$('#sp-version-list').options].every(o=>!o.textContent.startsWith('v1')));b.click('#sp-project-close');
  // A missing/current stale analysis cannot be saved as a silently outdated revision.
  b.click('#sp-tab-0');b.set('[name=users]','41');b.click('#sp-save-project');b.submit('#sp-project-save-form');
  await waitFor(()=>/refresh the analysis/.test(b.$('#sp-project-message').textContent));b.click('#sp-project-close');
 }finally{b?.dom.window.close();try{a.dom.window.close();}catch{}}
});

test('Connect visually selects multiple devices, reviews mixed types, and commits one undoable batch',()=>{
 const a=workspace('growing'),{$,w,click,submit,set}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('#sp-editor-toggle');
  const M=w.SriRangaPlanner,p=M.calculate('growing',M.defaults('growing')),original=M.diagrams(p).logical,canvas=$('#sp-canvas'),n=id=>original.nodes.find(n=>n.id===id);
  const tap=id=>{const {x,y}=n(id);for(const type of ['pointerdown','pointerup']){const ev=new w.MouseEvent(type,{clientX:x,clientY:y,bubbles:true,cancelable:true,button:0});Object.defineProperties(ev,{pointerId:{value:1},pointerType:{value:'mouse'}});canvas.dispatchEvent(ev);}};
  click('[data-sp-tool=Connect]');tap('wan');tap('fw');tap('core');assert.match($('#sp-batch-review').textContent,/Review \(2\)/);assert.equal($('#sp-undo').disabled,true);
  tap('core');assert.match($('#sp-batch-review').textContent,/Review \(1\)/);tap('core');
  click('#sp-batch-review');assert.equal($('#sp-batch-dialog').open,true);const rows=[...a.doc.querySelectorAll('.sp-batch-target')];assert.equal(rows.length,2);
  assert.match(rows[0].textContent,/Existing connection/);assert.match(rows[1].textContent,/New connection/);
  const change=(el,v)=>{el.value=v;el.dispatchEvent(new w.Event('change',{bubbles:true}));};
  change(rows[0].querySelectorAll('select')[1],'VPN');change(rows[1].querySelectorAll('select')[1],'Wireless');
  click('#sp-batch-more');assert.equal($('#sp-batch-dialog').open,false);click('#sp-batch-review');
  assert.equal(a.doc.querySelectorAll('.sp-batch-target')[1].querySelectorAll('select')[1].value,'Wireless');
  click('#sp-batch-apply');assert.equal($('#sp-batch-dialog').open,false);assert.match($('#sp-status').textContent,/1 added · 1 updated/);
  const exportBoard=()=>{click('#sp-to-export');click('#sp-json');const d=a.downloads.at(-1).drawings;click('#sp-back-design');return d;};
  const changed=exportBoard();assert.equal(changed.logical.links.length,original.links.length+1);
  assert.ok(changed.logical.links.some(l=>l.from==='wan'&&l.to==='fw'&&l.style==='VPN'));assert.ok(changed.logical.links.some(l=>l.from==='wan'&&l.to==='core'&&l.style==='Wireless'));
  assert.doesNotThrow(()=>M.validateDiagrams(changed));click('#sp-undo');assert.deepEqual(exportBoard().logical,JSON.parse(JSON.stringify(original)));click('#sp-redo');assert.deepEqual(exportBoard(),changed);
  // Other view, accessible selector fallback, then cancellation must not mutate drawings.
  click('[data-sp-view=visual]');click('[data-sp-tool=Connect]');click('#sp-batch-review');const source=$('#sp-batch-source');set('#sp-batch-source',source.options[1].value);set('#sp-batch-destination',$('#sp-batch-destination').options[1].value);click('#sp-batch-add');assert.equal(a.doc.querySelectorAll('.sp-batch-target').length,1);click('#sp-batch-more');click('#sp-batch-cancel');assert.deepEqual(exportBoard(),changed);
 }finally{a.dom.window.close();}
});

test('simultaneous local version saves allocate independent revision numbers and storage failures remain recoverable',async()=>{
 const db=new IDBFactory(),a=workspace('growing',db),b=workspace('growing',db),c=workspace('growing',db),unavailable=workspace('growing',null);
 const save=async(w,name,note)=>{w.click('#sp-save-project');w.set('#sp-project-name',name);w.set('#sp-project-note',note);w.submit('#sp-project-save-form');await waitFor(()=>/Saved .*version \d+\./.test(w.$('#sp-project-message').textContent)&&!w.$('#sp-project-close').disabled);w.click('#sp-project-close');};
 const open=async w=>{w.click('#sp-my-projects');await waitFor(()=>w.$('#sp-version-list').options.length===1&&!w.$('#sp-project-close').disabled);w.click('#sp-version-open');await waitFor(()=>w.$('#sp-tab-1').getAttribute('aria-selected')==='true');};
 try{
  a.submit('#sp-form');await save(a,'Concurrent','Base');
  await Promise.all([open(b),open(c)]);
  await Promise.all([save(b,'Concurrent','Branch B'),save(c,'Concurrent','Branch C')]);
  a.click('#sp-my-projects');await waitFor(()=>a.$('#sp-version-list').options.length===3&&!a.$('#sp-project-close').disabled);
  assert.deepEqual([...a.$('#sp-version-list').options].map(o=>o.textContent.split(' — ')[0]),['v3','v2','v1']);
  for(const o of [...a.$('#sp-version-list').options].slice(0,2)){a.set('#sp-version-list',o.value);assert.match(a.$('#sp-version-details').textContent,/Based on v1/);}
  unavailable.submit('#sp-form');unavailable.click('#sp-save-project');unavailable.submit('#sp-project-save-form');await waitFor(()=>/unavailable/.test(unavailable.$('#sp-project-message').textContent));
  assert.doesNotMatch(unavailable.$('#sp-project-version').textContent,/Saved version/);
 }finally{for(const w of [a,b,c,unavailable])w.dom.window.close();}
});

test('opt-in recovery restores incomplete requirements, applied diagrams, and stale inputs without unlocking exports',async()=>{
 const db=new IDBFactory(),pref='sr_planner_recovery_v1_growing',a=workspace('growing',db);let b,c;
 const enable=w=>{w.$('#sp-draft-opt-in').click();};
 const updated=w=>waitFor(()=>w.$('.sp-recovery-state').textContent.includes('Recovery draft updated'));
 const reload=()=>{const w=workspace('growing',db);w.w.localStorage.setItem(pref,'yes'); // new JSDOM has separate localStorage; trigger the same setting as the previous page
  enable(w);return w;};
 try{
  a.set('[name=project]','Recoverable office');a.set('[name=users]','');assert.equal(a.$('#sp-draft-opt-in').checked,false);
  assert.equal(a.$('.sp-recovery-row').hidden,true);enable(a);await updated(a);
  b=reload();await waitFor(()=>!b.$('#sp-recover-draft').hidden&&!b.$('#sp-recover-draft').disabled);
  b.click('#sp-recover-draft');await waitFor(()=>b.$('#sp-status').textContent.includes('Recovery draft opened'));
  assert.equal(b.$('[name=project]').value,'Recoverable office');assert.equal(b.$('[name=users]').value,'');assert.deepEqual(b.visible(),['0']);assert.equal(b.$('#sp-tab-1').disabled,true);
  b.set('[name=users]','60');b.submit('#sp-form');b.click('#sp-to-design');b.click('#sp-editor-toggle');b.click('[data-sp-add=Router]');
  b.click('#sp-to-export');b.set('#sp-notes','Recovery note');b.click('#sp-json');const expected=b.downloads.at(-1).drawings;
  b.click('#sp-tab-0');b.set('[name=users]','61');
  await updated(b);await new Promise(r=>setTimeout(r,700));
  c=reload();await waitFor(()=>!c.$('#sp-recover-draft').hidden&&!c.$('#sp-recover-draft').disabled);
  c.click('#sp-recover-draft');await waitFor(()=>c.$('#sp-status').textContent.includes('Recovery draft opened'));
  assert.equal(c.$('[name=users]').value,'61');assert.equal(c.$('#sp-tab-1').disabled,true);assert.equal(c.$('#sp-notes').value,'Recovery note');
  c.click('#sp-json');assert.equal(c.downloads.length,0,'stale data must not export');
  // Resetting inputs to the previous number still requires a new analysis.
  assert.deepEqual(c.visible(),['0']);assert.ok(expected.logical.nodes.some(n=>n.type==='Router'));
 }finally{for(const w of [a,b,c])w?.dom.window.close();}
});

test('recovery uses atomic ownership checks and does not overwrite another tab’s draft',async()=>{
 const db=new IDBFactory(),a=workspace('growing',db),b=workspace('growing',db),c=workspace('growing',db);
 const updated=w=>waitFor(()=>w.$('.sp-recovery-state').textContent.includes('Recovery draft updated'));
 try{
  a.click('#sp-draft-opt-in');b.click('#sp-draft-opt-in');
  await waitFor(()=>[a,b].every(w=>!w.$('#sp-draft-opt-in').disabled));
  a.set('[name=project]','First tab');await updated(a);
  b.set('[name=project]','Second tab');await waitFor(()=>!b.$('#sp-recover-draft').hidden&&!b.$('#sp-recover-draft').disabled);
  assert.match(b.$('.sp-recovery-state').textContent,/before recovery resumes/);
  c.click('#sp-draft-opt-in');await waitFor(()=>!c.$('#sp-recover-draft').hidden&&!c.$('#sp-recover-draft').disabled);
  c.click('#sp-recover-draft');await waitFor(()=>c.$('#sp-status').textContent.includes('Recovery draft opened'));
  assert.equal(c.$('[name=project]').value,'First tab');
  b.w.confirm=()=>false;b.click('#sp-discard-draft');assert.equal(b.$('#sp-recover-draft').hidden,false);
  b.w.confirm=()=>true;b.click('#sp-draft-opt-in');await waitFor(()=>!b.$('#sp-draft-opt-in').checked&&!b.$('#sp-draft-opt-in').disabled);
  assert.equal(b.$('.sp-recovery-row').hidden,true);
 }finally{for(const w of [a,b,c])w.dom.window.close();}
});

test('group select supports tap, marquee, bounded group drag, alignment, spacing and one-step history without changing links',()=>{
 const a=workspace('growing'),{$,w,click,submit}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('#sp-editor-toggle');
  const M=w.SriRangaPlanner,p=M.calculate('growing',M.defaults('growing')),original=M.diagrams(p).logical,canvas=$('#sp-canvas'),n=id=>original.nodes.find(n=>n.id===id);
  const pointer=(type,x,y)=>{const ev=new w.MouseEvent(type,{clientX:x,clientY:y,bubbles:true,cancelable:true,button:0});Object.defineProperties(ev,{pointerId:{value:1},pointerType:{value:'mouse'}});canvas.dispatchEvent(ev);};
  const tap=({x,y})=>{pointer('pointerdown',x,y);pointer('pointerup',x,y);};
  const drag=(a,b)=>{pointer('pointerdown',a.x,a.y);pointer('pointermove',b.x,b.y);pointer('pointerup',b.x,b.y);};
  click('[data-sp-tool=Group]');tap(n('wan'));tap(n('fw'));assert.match($('#sp-group-review').textContent,/Arrange \(2\)/);assert.equal($('#sp-undo').disabled,true);
  drag(n('wan'),{x:n('wan').x+20,y:n('wan').y+10});assert.match($('#sp-status').textContent,/Moved 2 devices/);
  click('#sp-group-review');assert.equal($('#sp-group-dialog').open,true);assert.equal(a.doc.querySelectorAll('#sp-group-devices input:checked').length,2);
  click('[data-sp-arrange=centreY]');assert.match($('#sp-group-message').textContent,/applied/);click('#sp-group-done');
  const exportBoard=()=>{click('#sp-to-export');click('#sp-json');const d=a.downloads.at(-1).drawings;click('#sp-back-design');return d;};
  const aligned=exportBoard();assert.equal(aligned.logical.nodes.find(n=>n.id==='wan').y,aligned.logical.nodes.find(n=>n.id==='fw').y);
  assert.deepEqual(aligned.logical.links,JSON.parse(JSON.stringify(original.links)));assert.doesNotThrow(()=>M.validateDiagrams(aligned));
  click('#sp-undo');const moved=exportBoard();const dx=moved.logical.nodes.find(n=>n.id==='wan').x-n('wan').x,dy=moved.logical.nodes.find(n=>n.id==='wan').y-n('wan').y;
  assert.equal(moved.logical.nodes.find(n=>n.id==='fw').x-n('fw').x,dx);assert.equal(moved.logical.nodes.find(n=>n.id==='fw').y-n('fw').y,dy);
  click('#sp-undo');assert.deepEqual(exportBoard().logical,JSON.parse(JSON.stringify(original)));click('#sp-redo');click('#sp-redo');assert.deepEqual(exportBoard(),aligned);
  click('[data-sp-tool=Group]');drag({x:1,y:1},{x:999,y:599});assert.match($('#sp-group-review').textContent,new RegExp('Arrange \\('+original.nodes.length+'\\)'));
  click('#sp-group-review');click('[data-sp-arrange=spaceX]');click('#sp-group-done');
  const spaced=exportBoard(),xs=spaced.logical.nodes.map(n=>n.x).sort((a,b)=>a-b);for(let i=2;i<xs.length;i++)assert.ok(Math.abs((xs[i]-xs[i-1])-(xs[1]-xs[0]))<1e-8);
  assert.deepEqual(spaced.logical.links,aligned.logical.links);assert.doesNotThrow(()=>M.validateDiagrams(spaced));click('[data-sp-view=visual]');assert.equal($('#sp-group-review').closest('.sp-ux-group-actions').hidden,true);
 }finally{a.dom.window.close();}
});

test('recovered edits keep named version lineage and clear only their own recovery draft when saved',async()=>{
 const db=new IDBFactory(),a=workspace('growing',db),b=workspace('growing',db);
 const save=async(w,num)=>{w.click('#sp-save-project');w.set('#sp-project-name','Versioned recovery');w.submit('#sp-project-save-form');await waitFor(()=>w.$('#sp-project-message').textContent.includes('version '+num+'.')&&!w.$('#sp-project-close').disabled);w.click('#sp-project-close');};
 try{
  a.submit('#sp-form');await save(a,1);a.click('#sp-draft-opt-in');await waitFor(()=>!a.$('#sp-draft-opt-in').disabled);
  a.click('#sp-to-design');a.click('#sp-editor-toggle');a.click('[data-sp-add=Router]');await waitFor(()=>/draft updated/.test(a.$('.sp-recovery-state').textContent));
  b.click('#sp-draft-opt-in');await waitFor(()=>!b.$('#sp-recover-draft').hidden&&!b.$('#sp-recover-draft').disabled);b.click('#sp-recover-draft');
  await waitFor(()=>/Recovery draft opened/.test(b.$('#sp-status').textContent));
  assert.match(b.$('#sp-project-version').textContent,/v1 · Unsaved edits/);await save(b,2);
  await waitFor(()=>/draft cleared/.test(b.$('.sp-recovery-state').textContent));
  b.click('#sp-my-projects');await waitFor(()=>b.$('#sp-version-list').options.length===2&&!b.$('#sp-project-close').disabled);
  assert.match(b.$('#sp-version-details').textContent,/Based on v1/);
 }finally{a.dom.window.close();b.dom.window.close();}
});

test('saved-version comparison is read-only, reversible, and compares architecture, requirements and notes',async()=>{
 const a=workspace('growing'),{$,w,click,set,submit}=a;
 const save=async n=>{click('#sp-save-project');set('#sp-project-name','Comparison office');set('#sp-project-note','Revision '+n);submit('#sp-project-save-form');await waitFor(()=>$('#sp-project-message').textContent.includes('version '+n+'.')&&!$('#sp-project-close').disabled);click('#sp-project-close');};
 const manager=async n=>{click('#sp-my-projects');await waitFor(()=>$('#sp-version-list').options.length===n&&!$('#sp-project-close').disabled);};
 try{
  submit('#sp-form');await save(1);await manager(1);assert.equal($('#sp-version-compare').disabled,true);click('#sp-project-close');
  click('#sp-to-design');click('#sp-editor-toggle');click('[data-sp-add=Router]');set('#sp-edit-item [name=label]','Branch router');submit('#sp-edit-item');click('#sp-to-export');set('#sp-notes','New router and revised design');click('#sp-json');const expected=a.downloads.at(-1).drawings;await save(2);
  await manager(2);set('#sp-version-list',$('#sp-version-list').options[0].value);click('#sp-version-compare');await waitFor(()=>!$('#sp-compare-result').hidden);assert.match($('#sp-compare-status').textContent,/Compared v1 with v2/);
  assert.equal($('#sp-project-dialog').open,false);assert.equal($('#sp-compare-dialog').open,true);assert.match($('#sp-compare-count').textContent,/1 added · 0 removed/);assert.match($('#sp-compare-records').textContent,/Branch router/);
  assert.match($('#sp-compare-requirements').textContent,/New router and revised design/);assert.equal($('#sp-compare-canvas-before').width,1000);
  set('#sp-compare-view','visual');assert.match($('#sp-compare-count').textContent,/0 added · 0 removed · 0 modified/);
  const first=$('#sp-compare-before').value,second=$('#sp-compare-after').value;set('#sp-compare-before',second);assert.equal($('#sp-compare-run').disabled,true);set('#sp-compare-after',first);click('#sp-compare-run');await waitFor(()=>!$('#sp-compare-result').hidden);set('#sp-compare-view','logical');assert.match($('#sp-compare-count').textContent,/0 added · 1 removed/);
  click('#sp-compare-back');await waitFor(()=>$('#sp-project-dialog').open&&!$('#sp-project-close').disabled);click('#sp-project-close');click('#sp-json');assert.deepEqual(a.downloads.at(-1).drawings,expected);assert.match($('#sp-project-version').textContent,/v2 · Saved version/);
  // A regenerated plan has requirement and equipment differences, and the prior versions remain immutable.
  click('#sp-tab-0');set('[name=users]','120');set('[name=wired]','90');set('[name=devices]','240');submit('#sp-form');await save(3);await manager(3);set('#sp-version-list',$('#sp-version-list').options[0].value);click('#sp-version-compare');await waitFor(()=>!$('#sp-compare-result').hidden);
  assert.match($('#sp-compare-requirements').textContent,/Users per site/);assert.ok($('#sp-compare-bom').querySelector('.sp-compare-record'));assert.match($('#sp-compare-status').textContent,/Compared v2 with v3/);
  click('#sp-compare-close');await waitFor(()=>$('#sp-project-dialog').open&&!$('#sp-project-close').disabled);assert.equal($('#sp-version-list').options.length,3);
 }finally{a.dom.window.close();}
});

test('wall joins snap to segment interiors and preserve orthogonal axes; hosted openings draw, move and resize with validation',()=>{
 const a=workspace('growing'),{$,w,click,submit}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-editor-toggle');click('.sp-ux-build summary');click('#sp-start-blank');
  const M=w.SriRangaPlanner,UX=w.SriRangaPlannerUX,plan=M.calculate('growing',M.defaults('growing')),f=M.floorGeometry(plan);
  const exportBoard=()=>{click('#sp-to-export');click('#sp-json');const d=a.downloads.at(-1).drawings;click('#sp-back-design');return d;};
  const state={key:'visual',drawings:exportBoard(),plan,selected:null};click('#sp-fit');UX.fitCamera(state,$('#sp-diagram'));
  const point=(x,y)=>({x:f.x+x*f.scale,y:f.y+y*f.scale}),screen=p=>[500+(p.x-state.camera.cx)*state.camera.zoom,300+(p.y-state.camera.cy)*state.camera.zoom];
  const pointer=(type,p)=>{const [clientX,clientY]=screen(p),ev=new w.MouseEvent(type,{clientX,clientY,bubbles:true,cancelable:true,button:0});Object.defineProperties(ev,{pointerId:{value:1},pointerType:{value:'mouse'}});$('#sp-canvas').dispatchEvent(ev);};
  const drag=(from,to)=>{pointer('pointerdown',from);pointer('pointermove',to);pointer('pointerup',to);};const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b);
  click('[data-sp-tool=Wall]');drag(point(2,4),point(12,4));
  click('#sp-ortho');click('[data-sp-tool=Wall]');drag(point(8,8),point(8.08,4.12));
  let d=exportBoard(),walls=d.visual.shapes.filter(sh=>sh.type==='Wall');assert.equal(walls.length,2);
  near(walls[1].x1,walls[1].x2);near(walls[1].y2,walls[0].y1);near(walls[1].x2,point(8,4).x);
  click('[data-sp-tool=Door]');drag(point(3,4.08),point(4.05,4.16));assert.match($('#sp-status').textContent,/Wall-hosted opening placed/);
  click('[data-sp-tool=Window]');drag(point(5.4,4.06),point(6.5,4.17));assert.match($('#sp-status').textContent,/Wall-hosted opening placed/);
  d=exportBoard();let door=d.visual.shapes.find(sh=>sh.type==='Door'),win=d.visual.shapes.find(sh=>sh.type==='Window');assert.equal(door.bim.host,walls[0].id);assert.equal(win.bim.host,walls[0].id);
  near(door.bim.offset,1);near(door.bim.width,1.05);near(win.bim.width,1.1);near(door.y1,walls[0].y1);near(win.y2,walls[0].y1);
  const before=d;
  click('[data-sp-tool=Door]');drag(point(3.2,4.02),point(4.2,4.04));assert.match($('#sp-status').textContent,/overlap/);assert.deepEqual(exportBoard(),before);
  click('[data-sp-tool=Select]');drag(point(3.525,4),point(3.925,4));d=exportBoard();door=d.visual.shapes.find(sh=>sh.type==='Door');near(door.bim.offset,1.4);near(door.bim.width,1.05);
  const moved=d;drag({x:door.x2,y:door.y2},point(4.7,4.03));d=exportBoard();door=d.visual.shapes.find(sh=>sh.type==='Door');near(door.bim.width,1.3);near(door.bim.offset,1.4);
  assert.doesNotThrow(()=>M.importProject({version:1,mode:plan.mode,requirements:plan.r,diagrams:d,notes:''}));assert.deepEqual(d.physical,before.physical);assert.deepEqual(d.logical,before.logical);
  click('#sp-undo');assert.deepEqual(exportBoard(),moved);click('#sp-undo');assert.deepEqual(exportBoard(),before);
  // Properties provides the exact existing BIM controls, without accepting misleading free coordinates.
  click('[data-sp-tool=Select]');pointer('pointerdown',point(3.525,4));pointer('pointerup',point(3.525,4));
  assert.ok($('#sp-hosted-dimensions'));assert.equal($('#sp-edit-item [name=mx1]').readOnly,true);
  click('#sp-hosted-dimensions');assert.equal($('#sp-bim-opening').value,door.id);assert.equal($('#sp-eng-tab-openings').getAttribute('aria-selected'),'true');
  click('#sp-diagram-workspace');
  // Snap off retains existing free, schematic door/window drawing.
  click('#sp-snap');click('[data-sp-tool=Window]');drag(point(2,6),point(3,6));d=exportBoard();assert.ok(d.visual.shapes.some(sh=>sh.type==='Window'&&!sh.bim));
 }finally{a.dom.window.close();}
});

test('device alignment guides snap deliberate drags, support bypass and preserve history and attached links',async()=>{
 const a=workspace('growing'),{$,w,click,set,submit}=a;
 try{
  const M=w.SriRangaPlanner,p=M.calculate('growing',M.defaults('growing')),d=M.diagrams(p);
  d.logical.nodes=[{id:'a',type:'Router',label:'Router A',x:200,y:140},{id:'b',type:'Switch',label:'Switch B',x:500,y:260},{id:'c',type:'Firewall',label:'Firewall C',x:790,y:460}];
  d.logical.links=[{from:'a',to:'b',style:'Cable',label:'A-B'},{from:'b',to:'c',style:'VPN',label:'B-C'}];
  const data=JSON.stringify({version:1,mode:p.mode,requirements:p.r,diagrams:d,notes:''}),file=$('#sp-import');Object.defineProperty(file,'files',{value:[{size:data.length,text:async()=>data}]});file.dispatchEvent(new w.Event('change',{bubbles:true}));await new Promise(r=>setTimeout(r,0));
  click('#sp-to-design');click('#sp-editor-toggle');click('#sp-fit');
  assert.equal($('.sp-floor-aids').hidden,false);assert.equal($('#sp-ortho').hidden,true);assert.equal($('#sp-snap').getAttribute('aria-pressed'),'true');
  const pointer=(type,x,y,altKey=false)=>{const ev=new w.MouseEvent(type,{clientX:x,clientY:y,bubbles:true,cancelable:true,button:0,altKey});Object.defineProperties(ev,{pointerId:{value:1},pointerType:{value:'mouse'}});$('#sp-canvas').dispatchEvent(ev);};
  const press=(x,y)=>{pointer('pointerdown',x,y);pointer('pointerup',x,y);};
  const drag=(x,y,X,Y,alt=false)=>{pointer('pointerdown',x,y);pointer('pointermove',X,Y,alt);pointer('pointerup',X,Y,alt);};
  const save=()=>{click('#sp-to-export');click('#sp-json');const v=a.downloads.at(-1).drawings;click('#sp-back-design');return v;};
  pointer('pointerdown',200,140);pointer('pointermove',506,115);assert.match($('#sp-ux-gesture').textContent,/Centre aligned/);pointer('pointerup',506,115);
  const snapped=save();assert.equal(snapped.logical.nodes[0].x,500);assert.equal(snapped.logical.nodes[0].y,115);assert.deepEqual(snapped.logical.links,JSON.parse(JSON.stringify(d.logical.links)));
  click('#sp-undo');assert.equal(save().logical.nodes[0].x,200);click('#sp-redo');assert.deepEqual(save(),snapped);
  drag(500,115,506,95,true);assert.equal(save().logical.nodes[0].x,506);
  click('#sp-snap');drag(506,95,503,130);assert.equal(save().logical.nodes[0].x,503);
  pointer('pointerdown',503,130);pointer('pointermove',504,131);pointer('pointerup',504,131);assert.equal(save().logical.nodes[0].x,503);
  // Filtering the inspector changes only its visible choices; editing uses original indices.
  press(503,130);assert.equal($('#sp-selected-links').hidden,false);assert.match($('#sp-selected-links').getAttribute('aria-label'),/1 link attached/);click('#sp-selected-links');assert.match($('.sp-link-filter').textContent,/Router A/);
  assert.deepEqual([...$('#sp-link-list').options].map(o=>o.value),['','0']);set('#sp-link-list','0');set('#sp-edit-link [name=label]','Reviewed A-B');submit('#sp-edit-link');
  click('#sp-show-all-links');assert.deepEqual([...$('#sp-link-list').options].map(o=>o.value),['','0','1']);assert.deepEqual(save().logical.links.map(l=>l.label),['Reviewed A-B','B-C']);
  press(30,40);assert.equal($('#sp-ux-selected').hidden,false);assert.equal($('#sp-selected-links').hidden,true);assert.match($('.sp-ux-selected-label').textContent,/Select a device/);click('[data-sp-view=physical]');assert.equal($('.sp-floor-aids').hidden,false);click('[data-sp-view=visual]');assert.equal($('#sp-ortho').hidden,false);
  // Measured floor snapping uses the room centre only inside a room and never
  // moves a device on a click or newly overlaps another symbol.
  const UX=w.SriRangaPlannerUX,visual={key:'visual',drawings:{visual:{scaled:true,nodes:[{id:'a',type:'Access point',x:200,y:200}],shapes:[{id:'r',type:'Room',x1:280,y1:160,x2:500,y2:400}]}},snapEnabled:true};
  let n=visual.drawings.visual.nodes[0],g={item:n,origin:{...n},point:{x:200,y:200}},v=UX.devicePosition(visual,g,{x:394,y:284},1);assert.equal(v.x,390);assert.equal(v.y,280);assert.equal(g.guides.length,2);
  const outside=UX.devicePosition(visual,g,{x:394,y:410},1);assert.equal(outside.x,394);assert.equal(g.guides.length,0);
  assert.deepEqual(save().physical,JSON.parse(JSON.stringify(d.physical)));
 }finally{a.dom.window.close();}
});

test('consolidated design review uses applied model results and remains read-only in all solution modes',()=>{
 const a=workspace('growing'),{w}=a;
 try{
  const M=w.SriRangaPlanner,UX=w.SriRangaPlannerUX,review=(p,d)=>Array.from(UX.designReview(p,d)),
   check=(p,d)=>{const before=JSON.stringify(d),r=review(p,d);assert.equal(JSON.stringify(d),before);assert.deepEqual(Array.from(r,g=>g.id),['layout','architecture','wireless','cable','building','installation','power','network']);assert.ok(!r.flatMap(g=>g.findings).some(f=>f.title.endsWith(' unavailable')),JSON.stringify(r));return r;};
  for(const mode of Object.keys(M.modes)){const p=M.calculate(mode,M.defaults(mode));check(p,M.diagrams(p));}
  const p=M.calculate('growing',M.defaults('growing')),d=M.diagrams(p),v=d.visual,f=M.floorGeometry(p);
  const at=(x,y)=>({x:f.x+x*f.scale,y:f.y+y*f.scale});
  v.nodes=[{id:'a',type:'Access point',label:'AP A',...at(2,2)},{id:'b',type:'Switch',label:'Switch B',...at(8,2)},{id:'c',type:'Switch',label:'Outside switch',x:80,y:45}];
  v.links=[{from:'a',to:'b',style:'Cable',label:'Inside'},{from:'b',to:'c',style:'Cable',label:'Outside'}];v.shapes=[];
  v.engineering=M.engineeringSettings({routing:true,heatmap:true,interference:true,copperLimit:1});
  const result=M.engineeringAnalysis(p,v),groups=check(p,d),metric=(group,label)=>groups.find(g=>g.id===group).metrics.find(m=>m.label===label)?.value;
  assert.equal(metric('wireless','Sampled RSSI target'),result.rf.coverage.toFixed(1)+'% at '+v.engineering.target+' dBm');
  assert.equal(metric('wireless','Assumed SINR target'),result.rf.sinrCoverage.toFixed(1)+'%');
  const routes=result.routes.filter(r=>r.path);assert.equal(routes.length,1);
  assert.equal(metric('cable','Estimated paths'),'1 / 2');assert.equal(metric('cable','Cable with allowance'),routes[0].allowance.toFixed(1)+' m');
  assert.equal(groups.find(g=>g.id==='cable').findings.filter(x=>x.level==='attention').length,2);
  v.nodes[0].type='Switch';assert.ok(check(p,d).find(g=>g.id==='wireless').findings.some(x=>x.title==='Coverage not estimated'&&x.level==='attention'));
  // A captured floor remains a separate, applied snapshot and optional systems reviews use entered limits.
  v.nodes=[{id:'r',type:'Rack',label:'Rack marker',...at(2,2)},{id:'b',type:'Access point',label:'AP B',...at(8,2)}];v.links=[];
  const rack={id:'rack1',floor:'g',node:'r',label:'Rack A',capacityU:12,depthMm:600,maxKg:50,maxW:500,reserveU:4,items:[{id:'sw',kind:'Switch',label:'Switch A',startU:12,units:2,depthMm:700,kg:10,watts:40}]};
  const profile=(id,target,extra)=>({id,target,copper:4,fibre:0,poePorts:0,portW:0,budgetW:0,efficiency:90,demandW:0,inputPort:0,...extra});
  v.building=M.buildingSettings({floors:[{id:'g',label:'Ground',elevation:0,drawing:M.captureStorey(v)}],risers:[],links:[],coordination:{solids:[],trays:[],racks:[rack]},systems:{profiles:[profile('ps','rack/rack1/sw',{poePorts:2,portW:10,budgetW:15}),profile('pd','node/g/b',{copper:1,demandW:20,inputPort:1})],connections:[{id:'link1',label:'AP cable',from:{profile:'ps',port:'C1'},to:{profile:'pd',port:'C1'},lengthM:10}],feeds:[],ups:[],thermal:[]}});
  const saved=check(p,d),installation=saved.find(g=>g.id==='installation'),power=saved.find(g=>g.id==='power');
  assert.ok(installation.findings.some(x=>x.level==='attention'&&x.title.includes('Switch A')&&x.detail.includes('capacity')));
  assert.ok(power.findings.some(x=>x.level==='attention'&&x.detail.includes('budget')));
  assert.equal(saved.find(g=>g.id==='building').metrics[0].value,'1 / '+p.r.floors+' declared');
 }finally{a.dom.window.close();}
});

test('design review filters, guarded task links and export access preserve applied drawings',async()=>{
 const a=workspace('growing'),{$,w,click,set,submit,doc}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('#sp-to-export');click('#sp-json');const before=a.downloads.at(-1).drawings;click('#sp-back-design');
  const open=async(id='#sp-design-review')=>{click(id);await waitFor(()=>!$('#sp-dr-body').hidden);assert.match($('#sp-dr-progress').textContent,/Reviewed 8 sections/);assert.equal($('#sp-dr-category').options.length,9);};
  const action=label=>[...doc.querySelectorAll('#sp-dr-findings button')].find(b=>b.textContent===label);
  await open();set('#sp-dr-category','wireless');assert.match($('#sp-dr-metrics').textContent,/AP markers/);
  click('[data-level=attention]');assert.match($('#sp-dr-list-count').textContent,/No findings/);
  click('[data-level=input]');assert.ok(action('Wireless settings'));action('Wireless settings').click();
  assert.equal($('#sp-design-review-dialog').open,false);assert.equal($('#sp-eng-tab-wireless').getAttribute('aria-selected'),'true');assert.equal(doc.activeElement.id,'sp-mobile-eng-task');
  set('#sp-engineering-form [name=target]','-65');await open();assert.equal($('#sp-dr-pending').hidden,false);
  set('#sp-dr-category','building');w.confirm=()=>false;assert.ok(action('Saved storeys'));action('Saved storeys').click();
  assert.equal($('#sp-design-review-dialog').open,true);assert.equal($('#sp-engineering-form [name=target]').value,'-65');
  click('#sp-dr-close');w.confirm=()=>true;set('#sp-engineering-form [name=target]',String(before.visual.engineering?.target??-67));
  click('#sp-to-export');click('#sp-json');assert.deepEqual(a.downloads.at(-1).drawings,before);
  await open('#sp-export-design-review');set('#sp-dr-category','cable');assert.ok(action('Cable settings'));action('Cable settings').click();
  assert.equal($('#sp-design-review-dialog').open,false);assert.deepEqual(a.visible(),['2']);assert.equal($('#sp-eng-tab-routing').getAttribute('aria-selected'),'true');
 }finally{a.dom.window.close();}
});

test('object finder disambiguates layered floor objects, searches dimensions and preserves geometry and drafts',async()=>{
 const a=workspace('growing'),{$,w,doc,click,set,submit}=a;
 try{
  const M=w.SriRangaPlanner,UX=w.SriRangaPlannerUX,p=M.calculate('growing',M.defaults('growing')),d=M.diagrams(p),f=M.floorGeometry(p),at=(x,y)=>({x:f.x+x*f.scale,y:f.y+y*f.scale});
  const shape=(id,type,label,x1,y1,x2,y2,extra={})=>({id,type,label,x1:at(x1,y1).x,y1:at(x1,y1).y,x2:at(x2,y2).x,y2:at(x2,y2).y,...extra});
  d.visual.nodes=[{id:'a',type:'Access point',label:'AP A',...at(6,4),mountHeight:2.5},{id:'b',type:'Switch',label:'Switch B',...at(6,4)},...Array.from({length:9},(_,i)=>({id:'device'+i,type:'Router',label:'Router '+(i+1),...at(11+i*.7,7)}))];
  d.visual.shapes=[shape('room','Room','Meeting room',3,2,9,6),shape('wall','Wall','Partition 1',3,4,9,4,{cadLayer:'A-WALL',wallThickness:.15}),shape('door','Door','Door 1',5.5,4,6.5,4)];
  d.visual.links=[{from:'a',to:'b',style:'Cable',label:'AP link'}];
  assert.doesNotThrow(()=>M.importProject({version:1,mode:p.mode,requirements:p.r,diagrams:d,notes:''}));
  const file=$('#sp-import'),data=JSON.stringify({version:1,mode:p.mode,requirements:p.r,diagrams:d,notes:''});Object.defineProperty(file,'files',{value:[{size:data.length,text:async()=>data}]});file.dispatchEvent(new w.Event('change',{bubbles:true}));await waitFor(()=>$('#sp-tab-1').getAttribute('aria-selected')==='true');
  click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-editor-toggle');click('#sp-fit');
  const snapshot=()=>{click('#sp-to-export');click('#sp-json');const board=a.downloads.at(-1).drawings;click('#sp-back-design');return board;};
  const before=snapshot(),state={key:'visual',drawings:before,plan:p,selected:null};UX.fitCamera(state,$('#sp-diagram'));click('#sp-fit');
  const pointer=(type,pt)=>{const x=500+(pt.x-state.camera.cx)*state.camera.zoom,y=300+(pt.y-state.camera.cy)*state.camera.zoom,ev=new w.MouseEvent(type,{clientX:x,clientY:y,bubbles:true,cancelable:true,button:0});Object.defineProperties(ev,{pointerId:{value:1},pointerType:{value:'mouse'}});$('#sp-canvas').dispatchEvent(ev);};
  const tap=at(6,4);pointer('pointerdown',tap);pointer('pointerup',tap);
  assert.equal($('#sp-object').value,'b');assert.equal($('#sp-undo').disabled,true);
  const zoom=$('#sp-zoom').textContent,open=()=>{click('#sp-find-object');assert.equal($('#sp-object-picker').open,true);};
  open();assert.equal($('#sp-picker-scope').value,'near');assert.equal($('#sp-picker-focus').checked,false);assert.equal(doc.querySelectorAll('.sp-picker-result').length,5);
  set('#sp-picker-category','spaces');assert.equal(doc.querySelectorAll('.sp-picker-result').length,1);assert.match($('#sp-picker-results').textContent,/6\.00 × 4\.00 m · 24\.00 m²/);
  click('[data-object-id=room]');assert.equal($('#sp-object').value,'room');assert.equal($('#sp-zoom').textContent,zoom);assert.equal($('#sp-undo').disabled,true);
  open();assert.equal($('#sp-picker-scope').value,'near');set('#sp-picker-query','A-WALL');assert.match($('#sp-picker-results').textContent,/6\.00 m length · 0\.15 m thick/);click('[data-object-id=wall]');
  assert.equal($('#sp-object').value,'wall');set('#sp-edit-item [name=label]','Unapplied wall label');open();set('#sp-picker-query','AP A');
  w.confirm=()=>false;click('[data-object-id=a]');assert.equal($('#sp-object-picker').open,true);assert.equal($('#sp-edit-item [name=label]').value,'Unapplied wall label');assert.match($('#sp-picker-message').textContent,/Selection unchanged/);
  click('#sp-picker-close');open();set('#sp-picker-query','A-WALL');click('[data-object-id=wall]');assert.equal($('#sp-edit-item [name=label]').value,'Unapplied wall label');
  open();set('#sp-picker-scope','all');set('#sp-picker-category','devices');assert.equal(doc.querySelectorAll('.sp-picker-result').length,6);assert.match($('#sp-picker-count').textContent,/of 11 objects/);click('#sp-picker-next');assert.equal(doc.querySelectorAll('.sp-picker-result').length,5);assert.equal($('#sp-picker-next').disabled,true);
  set('#sp-picker-query','router 9');assert.equal(doc.querySelectorAll('.sp-picker-result').length,1);w.confirm=()=>true;click('[data-object-id=device8]');assert.equal($('#sp-object').value,'device8');assert.notEqual($('#sp-zoom').textContent,zoom);assert.equal($('#sp-undo').disabled,true);
  open();assert.equal($('#sp-picker-scope').value,'all');set('#sp-picker-query','no such device');assert.match($('#sp-picker-count').textContent,/No objects match/);click('#sp-picker-done');assert.equal(doc.activeElement.id,'sp-find-object');
  // Other tools are not interrupted by the finder, and a different view has its own object set.
  click('[data-sp-tool=Connect]');assert.equal($('#sp-find-object').disabled,true);click('[data-sp-tool=Select]');click('[data-sp-view=logical]');open();assert.equal($('#sp-picker-scope').options[1].disabled,true);assert.match($('#sp-picker-view').textContent,/Logical/);assert.doesNotMatch($('#sp-picker-results').textContent,/m²/);click('#sp-picker-close');
  assert.deepEqual(snapshot(),before);
 }finally{a.dom.window.close();}
});

test('object finder opens an empty floor, excludes stale last-tap candidates and handles non-measured views',()=>{
 const a=workspace('growing'),{$,w,click,submit}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-editor-toggle');click('.sp-ux-build summary');click('#sp-start-blank');
  click('#sp-find-object');assert.match($('#sp-picker-count').textContent,/No objects match/);assert.equal($('#sp-picker-prev').disabled,true);assert.equal($('#sp-picker-next').disabled,true);click('#sp-picker-done');
  const M=w.SriRangaPlanner,UX=w.SriRangaPlannerUX,p=M.calculate('growing',M.defaults('growing')),d=M.diagrams(p),f=M.floorGeometry(p),q={x:f.x+f.scale*3,y:f.y+f.scale*3};
  d.visual.nodes=[{id:'a',type:'Switch',label:'A',...q},{id:'b',type:'Access point',label:'B',...q}];d.visual.shapes=[];
  const state={plan:p,key:'visual',drawings:d,selected:'a'};assert.deepEqual(Array.from(UX.pickCandidates(state,q,1),i=>i.id),['b','a']);
  assert.match(UX.objectDetails(state,d.visual.nodes[0]).position,/3\.00 m left \/ 3\.00 m top/);
  assert.match(UX.objectDetails({...state,key:'logical'},d.logical.nodes[0]).position,/Diagram:/);
 }finally{a.dom.window.close();}
});

test('floor resize preserves the grip offset, ignores tap jitter and rolls cancelled gestures back',()=>{
 const a=workspace('growing'),{$,w,click,submit}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-editor-toggle');click('.sp-ux-build summary');click('#sp-start-blank');
  const M=w.SriRangaPlanner,UX=w.SriRangaPlannerUX,plan=M.calculate('growing',M.defaults('growing')),f=M.floorGeometry(plan);
  const saved=()=>{click('#sp-to-export');click('#sp-json');const d=a.downloads.at(-1).drawings;click('#sp-back-design');return d;};
  const state={key:'visual',drawings:saved(),plan,selected:null};click('#sp-fit');UX.fitCamera(state,$('#sp-diagram'));
  const at=(x,y)=>({x:f.x+x*f.scale,y:f.y+y*f.scale}),screen=p=>[500+(p.x-state.camera.cx)*state.camera.zoom,300+(p.y-state.camera.cy)*state.camera.zoom];
  const point=(type,p)=>{const [clientX,clientY]=screen(p),ev=new w.MouseEvent(type,{clientX,clientY,bubbles:true,cancelable:true,button:0});Object.defineProperties(ev,{pointerId:{value:1},pointerType:{value:'touch'}});$('#sp-canvas').dispatchEvent(ev);};
  const drag=(p,q)=>{point('pointerdown',p);point('pointermove',q);point('pointerup',q);};
  click('[data-sp-tool=Wall]');const p=at(2,4),q=at(10,4),tiny=1/state.camera.zoom;
  drag(p,{x:p.x+tiny,y:p.y+tiny});assert.match($('#sp-status').textContent,/Drag to draw/);assert.equal(saved().visual.shapes.length,0);
  drag(p,q);const before=saved(),wall=before.visual.shapes[0];assert.equal(wall.type,'Wall');
  click('#sp-snap');const grip={x:wall.x2+5/state.camera.zoom,y:wall.y2+3/state.camera.zoom};
  drag(grip,{x:grip.x+tiny,y:grip.y+tiny});assert.deepEqual(saved(),before,'tiny pointer movement does not resize an endpoint');
  point('pointerdown',grip);point('pointermove',{x:grip.x+f.scale,y:grip.y+f.scale});point('pointercancel',grip);assert.deepEqual(saved(),before);
  drag(grip,{x:grip.x+f.scale*2,y:grip.y+f.scale});const after=saved(),moved=after.visual.shapes[0];
  assert.ok(Math.abs(moved.x2-wall.x2-f.scale*2)<1e-7);assert.ok(Math.abs(moved.y2-wall.y2-f.scale)<1e-7);
  assert.equal(moved.x1,wall.x1);assert.equal(moved.y1,wall.y1);
  assert.deepEqual(after.logical,before.logical);assert.deepEqual(after.physical,before.physical);
  click('#sp-undo');assert.deepEqual(saved(),before);click('#sp-redo');assert.deepEqual(saved(),after);
 }finally{a.dom.window.close();}
});

test('animation-frame batching preserves the latest geometry, one-step history and camera-only redraws',()=>{
 const a=workspace('growing',new IDBFactory(),true),{$,w,click,submit,frames,flushFrames,renderCount}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('[data-sp-view=visual]');click('#sp-editor-toggle');click('.sp-ux-build summary');click('#sp-start-blank');click('#sp-fit');
  const M=w.SriRangaPlanner,UX=w.SriRangaPlannerUX,plan=M.calculate('growing',M.defaults('growing')),f=M.floorGeometry(plan);
  const saved=()=>{click('#sp-to-export');click('#sp-json');const d=a.downloads.at(-1).drawings;click('#sp-back-design');return d;};
  const state={key:'visual',drawings:saved(),plan,selected:null};UX.fitCamera(state,$('#sp-diagram'));
  const at=(x,y)=>({x:f.x+x*f.scale,y:f.y+y*f.scale}),screen=p=>[500+(p.x-state.camera.cx)*state.camera.zoom,300+(p.y-state.camera.cy)*state.camera.zoom];
  const pointer=(type,p)=>{const [clientX,clientY]=screen(p),ev=new w.MouseEvent(type,{clientX,clientY,bubbles:true,cancelable:true,button:0});Object.defineProperties(ev,{pointerId:{value:1},pointerType:{value:'mouse'}});$('#sp-canvas').dispatchEvent(ev);};
  click('[data-sp-tool=Wall]');click('#sp-snap');pointer('pointerdown',at(2,4));let count=renderCount();
  for(let i=1;i<=40;i++)pointer('pointermove',at(2+i/8,4));
  assert.equal(renderCount(),count);assert.equal(frames.size,1);
  flushFrames();assert.equal(renderCount(),count+1);assert.match($('#sp-ux-gesture').textContent,/Wall · 5\.00 m/);
  for(let i=1;i<=40;i++)pointer('pointermove',at(7+i/10,4));
  assert.equal(frames.size,1);pointer('pointerup',at(11,4));assert.equal(frames.size,0);count=renderCount();flushFrames();assert.equal(renderCount(),count);
  const after=saved(),wall=after.visual.shapes[0];assert.equal(after.visual.shapes.length,1);assert.ok(Math.abs(wall.x2-at(11,4).x)<1e-7);
  click('#sp-undo');assert.equal(saved().visual.shapes.length,0);click('#sp-redo');assert.deepEqual(saved(),after);
  // A different view cancels a pending move rather than committing it silently.
  pointer('pointerdown',at(6,4));pointer('pointermove',at(6,6));assert.equal(frames.size,1);
  click('[data-sp-view=physical]');assert.equal(frames.size,0);count=renderCount();flushFrames();assert.equal(renderCount(),count);
  assert.deepEqual(saved(),after);
  click('[data-sp-view=visual]');click('[data-sp-tool=Pan]');count=renderCount();
  pointer('pointerdown',at(15,15));for(let i=1;i<=30;i++)pointer('pointermove',at(15+i/30,15));pointer('pointerup',at(16,15));
  assert.equal(frames.size,1);flushFrames();assert.equal(renderCount(),count,'camera-only burst does not rebuild scene');assert.deepEqual(saved(),after);
 }finally{a.dom.window.close();}
});

test('leaving a solution during an uncommitted device drag cancels the render and restores the applied model',()=>{
 const a=workspace('network',new IDBFactory(),true),{$,w,click,submit,frames,flushFrames,renderCount}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('#sp-editor-toggle');
  const save=()=>{click('#sp-to-export');click('#sp-json');const d=a.downloads.at(-1).drawings;click('#sp-back-design');return d;};
  const old=save(),n=old.logical.nodes[0];
  const pointer=(type,x,y)=>{const ev=new w.MouseEvent(type,{clientX:x,clientY:y,bubbles:true,cancelable:true,button:0});Object.defineProperties(ev,{pointerId:{value:1},pointerType:{value:'mouse'}});$('#sp-canvas').dispatchEvent(ev);};
  pointer('pointerdown',n.x,n.y);pointer('pointermove',n.x+25,n.y+20);assert.equal(frames.size,1);
  const route=hash=>{w.location.hash=hash;w.dispatchEvent(new w.HashChangeEvent('hashchange'));};
  route('#solution-wireless');assert.equal(frames.size,0);const count=renderCount();flushFrames();assert.equal(renderCount(),count);
  route('#solution-network');assert.deepEqual(save(),old);assert.equal($('#sp-undo').disabled,true);
 }finally{a.dom.window.close();}
});

test('long press groups devices, chooses an explicit source and visually adds links with atomic history',async()=>{
 const a=workspace('growing'),{$,w,click,submit,set}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('#sp-editor-toggle');
  const M=w.SriRangaPlanner,p=M.calculate('growing',M.defaults('growing')),original=M.diagrams(p).logical,canvas=$('#sp-canvas'),n=id=>original.nodes.find(n=>n.id===id);
  const pointer=(type,pos,id=1)=>{const ev=new w.MouseEvent(type,{clientX:pos.x,clientY:pos.y,bubbles:true,cancelable:true,button:0});Object.defineProperties(ev,{pointerId:{value:id},pointerType:{value:'touch'}});canvas.dispatchEvent(ev);};
  const tap=pos=>{pointer('pointerdown',pos);pointer('pointerup',pos);};
  const drag=(from,to)=>{pointer('pointerdown',from);pointer('pointermove',to);pointer('pointerup',to);};
  tap(n('wan'));assert.equal($('[data-sp-tool=Select]').getAttribute('aria-pressed'),'true');
  pointer('pointerdown',n('wan'));pointer('pointermove',{x:n('wan').x+2,y:n('wan').y+2});
  await waitFor(()=>$('[data-sp-tool=Group]').getAttribute('aria-pressed')==='true');
  pointer('pointerup',n('wan'));assert.match($('#sp-group-review').textContent,/Arrange \(1\)/);assert.equal($('#sp-group-link').disabled,true);
  tap(n('fw'));tap(n('core'));assert.match($('#sp-group-link').textContent,/Link \(3\)/);assert.equal($('#sp-undo').disabled,true);
  click('#sp-group-link');assert.equal($('#sp-batch-dialog').open,true);assert.equal($('#sp-batch-source').value,'');assert.equal($('#sp-batch-apply').disabled,true);
  assert.match($('#sp-batch-group-note').textContent,/3 selected devices/);set('#sp-batch-source','wan');
  const rows=()=>[...a.doc.querySelectorAll('.sp-batch-target')];assert.equal(rows().length,2);
  w.confirm=()=>false;set('#sp-batch-source','core');assert.equal($('#sp-batch-source').value,'wan');assert.equal(rows().length,2);
  w.confirm=()=>true;set('#sp-batch-source','core');assert.equal(rows().length,2);set('#sp-batch-source','wan');
  const change=(el,v)=>{el.value=v;el.dispatchEvent(new w.Event('change',{bubbles:true}));};
  change(rows()[0].querySelectorAll('select')[1],'VPN');change(rows()[1].querySelectorAll('select')[1],'Wireless');
  click('#sp-batch-more');const extra=original.nodes.find(x=>!['wan','fw','core'].includes(x.id));assert.ok(extra);
  drag(n('wan'),extra);assert.match($('#sp-batch-review').textContent,/Review \(3\)/);
  drag(n('wan'),extra);drag(n('fw'),n('core'));drag(n('wan'),{x:1,y:1});
  assert.match($('#sp-batch-review').textContent,/Review \(3\)/);assert.equal($('#sp-undo').disabled,true);
  click('#sp-batch-review');assert.equal(rows().length,3);assert.equal(rows()[0].querySelectorAll('select')[1].value,'VPN');assert.equal(rows()[1].querySelectorAll('select')[1].value,'Wireless');
  click('#sp-batch-apply');assert.equal($('#sp-batch-dialog').open,false);
  const exportBoard=()=>{click('#sp-to-export');click('#sp-json');const d=a.downloads.at(-1).drawings;click('#sp-back-design');return d;};
  const changed=exportBoard();assert.ok(changed.logical.links.some(l=>l.from==='wan'&&l.to==='fw'&&l.style==='VPN'));assert.ok(changed.logical.links.some(l=>l.from==='wan'&&l.to==='core'&&l.style==='Wireless'));assert.ok(changed.logical.links.some(l=>l.from==='wan'&&l.to===extra.id));
  assert.doesNotThrow(()=>M.validateDiagrams(changed));click('#sp-undo');assert.deepEqual(exportBoard().logical,JSON.parse(JSON.stringify(original)));click('#sp-redo');assert.deepEqual(exportBoard(),changed);
 }finally{a.dom.window.close();}
});

test('long press is disarmed by movement, cancellation, pinch and view changes',async()=>{
 const a=workspace('growing'),{$,w,click,submit}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('#sp-editor-toggle');
  const M=w.SriRangaPlanner,p=M.calculate('growing',M.defaults('growing')),n=M.diagrams(p).logical.nodes.find(n=>n.id==='wan'),canvas=$('#sp-canvas');
  const pointer=(type,pos=n,id=1)=>{const ev=new w.MouseEvent(type,{clientX:pos.x,clientY:pos.y,bubbles:true,cancelable:true,button:0});Object.defineProperties(ev,{pointerId:{value:id},pointerType:{value:'touch'}});canvas.dispatchEvent(ev);};
  const pause=()=>new Promise(resolve=>setTimeout(resolve,550)),select=()=>assert.equal($('[data-sp-tool=Select]').getAttribute('aria-pressed'),'true');
  pointer('pointerdown');pointer('pointermove',{x:n.x+20,y:n.y+10});await pause();select();pointer('pointerup',{x:n.x+20,y:n.y+10});click('#sp-undo');
  pointer('pointerdown');pointer('pointercancel');await pause();select();assert.equal($('#sp-undo').disabled,true);
  pointer('pointerdown');pointer('pointerdown',{x:n.x+40,y:n.y+40},2);await pause();select();pointer('pointerup',n,2);pointer('pointerup');
  pointer('pointerdown');click('[data-sp-view=visual]');await pause();select();assert.equal($('#sp-undo').disabled,true);
 }finally{a.dom.window.close();}
});

test('group device search and selected-only checklist retain hidden selections without mutating the plan',()=>{
 const a=workspace('growing'),{$,w,click,submit,set,doc}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('#sp-editor-toggle');
  const M=w.SriRangaPlanner,original=M.diagrams(M.calculate('growing',M.defaults('growing'))).logical;
  click('[data-sp-tool=Group]');click('#sp-group-review');
  const devices=()=>[...doc.querySelectorAll('#sp-group-devices input')];
  assert.equal(devices().length,original.nodes.length);
  set('#sp-group-search','  WAN  ');assert.ok(devices().some(n=>n.value==='wan'));assert.ok(devices().length<original.nodes.length);
  const selected=devices().map(n=>n.value);click('#sp-group-all');
  assert.equal($('#sp-group-all').textContent,'Select shown');assert.equal($('#sp-group-all').disabled,true);
  set('#sp-group-search','no device matches this string');assert.equal(devices().length,0);assert.match($('#sp-group-devices').textContent,/No matching devices/);
  assert.match($('#sp-group-count').textContent,new RegExp('^'+selected.length+' selected'));
  set('#sp-group-search','');click('#sp-group-only');assert.deepEqual(devices().map(n=>n.value),selected);assert.ok(devices().every(n=>n.checked));
  devices()[0].click();assert.deepEqual(devices().map(n=>n.value),selected.slice(1));
  click('#sp-group-only');set('#sp-group-search','core');assert.ok(devices().some(n=>n.value==='core'));click('#sp-group-all');
  click('#sp-group-done');assert.equal($('#sp-undo').disabled,true);click('#sp-group-review');
  assert.equal($('#sp-group-search').value,'');assert.equal($('#sp-group-only').checked,false);
  const checked=devices().filter(n=>n.checked).map(n=>n.value);assert.ok(checked.includes('core'));assert.ok(selected.slice(1).every(id=>checked.includes(id)));
  click('#sp-group-none');assert.ok(devices().every(n=>!n.checked));click('#sp-group-done');
  click('#sp-to-export');click('#sp-json');assert.deepEqual(a.downloads.at(-1).drawings.logical,JSON.parse(JSON.stringify(original)));
 }finally{a.dom.window.close();}
});

test('connection review filters unused destinations, previews exact changes and leaves skipped edits intact',()=>{
 const a=workspace('growing'),{$,w,click,submit,set,doc}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('#sp-editor-toggle');
  const M=w.SriRangaPlanner,original=M.diagrams(M.calculate('growing',M.defaults('growing'))).logical;
  click('[data-sp-tool=Connect]');click('#sp-batch-review');assert.equal($('#sp-batch-search').disabled,true);
  set('#sp-batch-source','wan');assert.equal($('#sp-batch-add').disabled,true);
  set('#sp-batch-search','no destination matches');assert.equal($('#sp-batch-destination').disabled,true);assert.match($('#sp-batch-destination').textContent,/No available matches/);
  set('#sp-batch-search','FW');assert.ok([...$('#sp-batch-destination').options].some(o=>o.value==='fw'));
  set('#sp-batch-destination','fw');click('#sp-batch-add');
  assert.ok(![...$('#sp-batch-destination').options].some(o=>o.value==='fw'));assert.match($('#sp-batch-summary').textContent,/0 new · 0 updated · 1 unchanged\/skipped/);
  set('#sp-batch-search','CORE');set('#sp-batch-destination','core');click('#sp-batch-add');assert.match($('#sp-batch-summary').textContent,/1 new · 0 updated · 1 unchanged\/skipped/);
  const rows=()=>[...doc.querySelectorAll('.sp-batch-target')],change=(el,v)=>{el.value=v;el.dispatchEvent(new w.Event('change',{bubbles:true}));};
  change(rows()[0].querySelectorAll('select')[1],'VPN');assert.match($('#sp-batch-summary').textContent,/1 new · 1 updated/);
  change(rows()[0].querySelectorAll('select')[0],'skip');set('#sp-batch-default','Fibre');click('#sp-batch-set-all');
  assert.equal(rows()[0].querySelectorAll('select')[1].value,'VPN');assert.equal(rows()[1].querySelectorAll('select')[1].value,'Fibre');
  change(rows()[1].querySelectorAll('select')[0],'skip');assert.equal($('#sp-batch-apply').disabled,true);assert.equal($('#sp-batch-set-all').disabled,true);
  change(rows()[1].querySelectorAll('select')[0],'add');assert.match($('#sp-batch-summary').textContent,/1 new · 0 updated · 1 unchanged\/skipped/);
  click('#sp-batch-more');assert.equal($('#sp-undo').disabled,true);click('#sp-batch-review');assert.equal($('#sp-batch-search').value,'CORE');assert.equal(rows()[0].querySelectorAll('select')[0].value,'skip');
  click('#sp-batch-apply');assert.match($('#sp-status').textContent,/1 added · 0 updated · 1 unchanged\/skipped/);
  const exportBoard=()=>{click('#sp-to-export');click('#sp-json');const d=a.downloads.at(-1).drawings;click('#sp-back-design');return d;};
  const edited=exportBoard();assert.deepEqual(edited.logical.links.slice(0,original.links.length),JSON.parse(JSON.stringify(original.links)));assert.ok(edited.logical.links.some(l=>l.from==='wan'&&l.to==='core'&&l.style==='Fibre'));
  click('#sp-undo');assert.deepEqual(exportBoard().logical,JSON.parse(JSON.stringify(original)));click('#sp-redo');assert.deepEqual(exportBoard(),edited);
  // Reviewing an implicit wired link without edits must not add a history entry.
  click('[data-sp-tool=Connect]');click('#sp-batch-review');assert.equal($('#sp-batch-search').value,'');
  set('#sp-batch-source','wan');set('#sp-batch-destination','fw');click('#sp-batch-add');
  assert.match($('#sp-batch-summary').textContent,/No drawing changes/);click('#sp-batch-apply');assert.deepEqual(exportBoard(),edited);
  click('#sp-undo');assert.deepEqual(exportBoard().logical,JSON.parse(JSON.stringify(original)));
 }finally{a.dom.window.close();}
});

test('schematic connectivity recognizes parallel links, isolated groups and marker dependencies without editing drawings',()=>{
 const a=workspace('growing'),{w}=a;
 try{
  const UX=w.SriRangaPlannerUX,M=w.SriRangaPlanner,d={nodes:[...'abcde'].map(id=>({id,label:id,type:'Switch'})),links:[{from:'a',to:'b',style:'Cable'},{from:'a',to:'b',style:'Fibre'},{from:'b',to:'c',style:'Wireless'},{from:'c',to:'a',style:'VPN'},{from:'c',to:'d'}]};
  const raw=JSON.stringify(d),v=UX.diagramConnectivity(d);
  assert.equal(JSON.stringify(d),raw);assert.equal(v.nodes,5);assert.equal(v.links,5);assert.deepEqual(Array.from(v.groups,g=>Array.from(g).sort()),[['a','b','c','d'],['e']]);
  assert.deepEqual(Array.from(v.isolated),['e']);assert.deepEqual(Array.from(v.bridges,b=>[b.link.from,b.link.to,Array.from(b.parts)]),[['c','d',[3,1]]]);
  assert.deepEqual(Array.from(v.dependencies,b=>[b.id,Array.from(b.parts)]),[['c',[2,1]]]);
  const parallel=UX.diagramConnectivity({nodes:d.nodes.slice(0,2),links:d.links.slice(0,2)});assert.equal(parallel.bridges.length,0);assert.equal(parallel.dependencies.length,0);
  assert.equal(UX.diagramConnectivity({nodes:[],links:[]}).groups.length,0);
  const p=M.calculate('growing',M.defaults('growing')),drawings=M.diagrams(p);drawings.logical=d;
  const review=Array.from(UX.designReview(p,drawings)).find(g=>g.id==='architecture');
  assert.match(review.metrics.find(x=>x.label==='Logical board').value,/Groups: 2 · Isolated: 1/);assert.ok(review.findings.some(x=>x.title==='Logical · marker dependency'&&x.action.view==='logical'));assert.ok(review.findings.some(x=>x.title==='Logical · isolated markers'));assert.ok(review.findings.every(x=>x.level!=='attention'));assert.equal(JSON.stringify(drawings.logical),raw);
 }finally{a.dom.window.close();}
});

test('schematic review navigates to the corresponding architecture editor and preserves applied model and history',async()=>{
 const a=workspace('growing'),{$,doc,click,set,submit}=a;
 try{
  submit('#sp-form');click('#sp-to-design');click('#sp-to-export');click('#sp-json');const before=a.downloads.at(-1).drawings;click('#sp-back-design');
  click('[data-sp-view=visual]');click('#sp-design-review');await waitFor(()=>!$('#sp-dr-body').hidden);
  set('#sp-dr-category','architecture');assert.match($('#sp-dr-scope').textContent,/undirected links/);assert.match($('#sp-dr-metrics').textContent,/Logical.*Physical.*Floor/s);
  const action=[...doc.querySelectorAll('#sp-dr-findings button')].find(b=>b.textContent==='Open logical editor');assert.ok(action);action.click();
  assert.equal($('#sp-design-review-dialog').open,false);assert.equal($('#sp-view-logical').getAttribute('aria-selected'),'true');assert.equal($('#sp-undo').disabled,true);
  click('#sp-to-export');click('#sp-json');assert.deepEqual(a.downloads.at(-1).drawings,before);
 }finally{a.dom.window.close();}
});
