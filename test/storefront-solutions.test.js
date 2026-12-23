import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const ctx=vm.createContext({});vm.runInContext(read('assets/store/solution-engine.js'),ctx);
const M=ctx.SriRangaPlanner;
const modes=['network','wireless','server','cctv','firewall','small','growing','enterprise'];
test('all eight menu selections are distinct deep links and route to the solutions workspace',()=>{
 const html=read('sri-ranga-emarket.html'),menu=html.split('id="mm-solutions"')[1].split('id="mm-services"')[0];
 for(const mode of modes)assert.ok(menu.includes('href="#solution-'+mode+'"'),mode);
 assert.match(html,/id="v-solutions"/);assert.match(read('assets/store/store.js'),/solution-\(network\|wireless\|server\|cctv\|firewall\|small\|growing\|enterprise\)/);
 for(const key of modes){const p=M.calculate(key,M.defaults(key));assert.ok(p.metrics.length>=2);assert.ok(p.bom.every(b=>b.qty>0));assert.ok(p.security.length);assert.ok(p.actions.length);assert.ok(p.disclaimer.includes('not a surveyed design'));M.validateDiagrams(M.diagrams(p));}
});
test('network counts per floor and per site, not pooled; PoE includes maxima and headroom',()=>{
 const r={...M.defaults('network'),users:40,wired:30,extra:0,sites:2,floors:2,area:400,width:20,cameras:8,devices:80,growth:25,coverage:150,clients:30,apWatts:25,cameraWatts:15};
 const p=M.calculate('network',r);
 assert.equal(p.counts.apFloor,3);assert.equal(p.counts.portsFloor,26);assert.equal(p.counts.swFloor,2);assert.equal(p.bom.find(x=>x.name==='Managed access switch').qty,8);
 assert.equal(p.metrics.find(x=>x.label==='PoE floor budget').value,'169 W');
});
test('wireless capacity and coverage are independently calculated',()=>{
 const r={...M.defaults('wireless'),floors:1,area:300,width:20,devices:120,coverage:150,clients:30,growth:25};
 assert.equal(M.calculate('wireless',r).counts.aps,5);
});
test('storage is usable decimal TB and camera peak is independent of duty',()=>{
 const p=M.calculate('cctv',{...M.defaults('cctv'),cameras:10,bitrate:4,days:30,duty:50});
 assert.equal(p.metrics.find(m=>m.label==='Recording capacity').value,'7.8 TB/site');
 assert.equal(p.metrics.find(m=>m.label==='Peak camera ingress').value,'40 Mbps/site');
});
test('three-year data growth, RAID fraction, headroom, backups and firewall HA are explicit',()=>{
 const p=M.calculate('server',{...M.defaults('server'),data:4,annual:25,growth:25,raid:50,copies:2});
 assert.equal(p.metrics.find(m=>m.label==='Year 3 usable primary').value,'9.8 TB/site');
 assert.equal(p.metrics.find(m=>m.label==='Raw primary disks').value,'19.5 TB/site');
 const f=M.calculate('firewall',{...M.defaults('firewall'),sites:3,wan:1000,growth:25,ha:1});
 assert.equal(f.metrics.find(m=>m.label==='Inspected WAN throughput').value,'1250 Mbps');
 assert.equal(f.bom.find(b=>b.name==='Next-generation firewall').qty,6);
});
test('input limits, invalid numbers, geometry, hidden prototype names and impossible counts are rejected',()=>{
 for(const raw of [{users:'NaN'},{users:''},{users:Infinity},{floors:0},{wired:9999},{area:10,width:250},{vpn:999},{growth:-1},{bitrate:0.11},{description:'x'.repeat(2001)}])assert.throws(()=>M.calculate('network',{...M.defaults('network'),...raw}));
 assert.throws(()=>M.defaults('__proto__'));
});
test('editable project roundtrip validates mode, text, node positions, IDs and edges',()=>{
 const p=M.calculate('small',M.defaults('small')),drawings=M.diagrams(p);
 const record={version:1,mode:p.mode,requirements:p.r,diagrams:drawings,notes:'Review first'};
 const imported=M.importProject(record);assert.equal(imported.notes,'Review first');
 assert.equal(JSON.stringify(imported.drawings),JSON.stringify(drawings));
 for(const mutate of [
   v=>v.version=2,
   v=>v.diagrams.logical.nodes[0].x=Infinity,
   v=>v.diagrams.logical.nodes[0].type='bad',
   v=>v.diagrams.logical.links[0].to='unknown',
   v=>v.diagrams.logical.nodes.push(v.diagrams.logical.nodes[0]),
   v=>v.diagrams.logical.links.push(v.diagrams.logical.links[0]),
   v=>v.notes='x'.repeat(4001),
 ]){const bad=JSON.parse(JSON.stringify(record));mutate(bad);assert.throws(()=>M.importProject(bad));}
});

test('document encoder creates A4 PDF object graph and an editable Word OpenXML ZIP',()=>{
 const c=vm.createContext({TextEncoder,atob});vm.runInContext(read('assets/store/solution-engine.js'),c);vm.runInContext(read('assets/store/solution-export.js'),c);
 const E=c.SriRangaPlanExport,P=c.SriRangaPlanner.calculate('small',c.SriRangaPlanner.defaults('small')),D=c.SriRangaPlanner.diagrams(P);
 const p=Buffer.from(E.pdfBytes([{width:1190,height:1684,data:new Uint8Array([255,216,255,217])}])).toString('latin1');
 assert.match(p,/^%PDF-1\.4/);assert.match(p,/MediaBox \[0 0 595\.28 841\.89\]/);assert.match(p,/\/Count 1/);assert.match(p,/startxref\n\d+\n%%EOF/);
 const tiny='data:image/png;base64,iVBORw0KGgo=';
 const report=E.report(P,D,'<script>alert(1)</script>');
 const word=Buffer.from(E.docx(report,Object.keys(D).map(key=>({key,url:tiny})),tiny));
 assert.equal(word.readUInt32LE(0),0x04034b50);assert.equal(word.readUInt32LE(word.length-22),0x06054b50);
 assert.ok(word.includes(Buffer.from('word/document.xml')));assert.ok(word.includes(Buffer.from('&lt;script&gt;alert(1)&lt;/script&gt;')));
 assert.ok(word.includes(Buffer.from('word/media/image3.png')));
});

test('customer requirement list exposes a validated pending planner draft only; loading does not submit',async()=>{
 const requests=[],view={innerHTML:''},dlg={addEventListener(){}};
 const draft={version:1,created:Date.now(),title:'Small office',description:'Preliminary draft review needed',site_count:1,user_count:15};
 const context=vm.createContext({VIEWS:{},TABS:{profile:'Profile'},sessionStorage:{getItem:()=>JSON.stringify(draft)},api:async (method,url)=>{requests.push([method,url]);return {requirements:[]}},$:(s)=>s==='#view'?view:dlg,document:{addEventListener(){}},esc:s=>String(s??''),toast(){},Date});
 vm.runInContext(read('account/requirements.js'),context);
 await context.VIEWS.requirements();
 assert.match(view.innerHTML,/Review imported requirement/);
 assert.deepEqual(requests,[['GET','/solution/requirements']]);
 draft.site_count=-1;await context.VIEWS.requirements();
 assert.doesNotMatch(view.innerHTML,/Review imported requirement/);
 draft.site_count=1;draft.created=Date.now()-3*3600000;await context.VIEWS.requirements();
 assert.doesNotMatch(view.innerHTML,/Review imported requirement/);
 assert.ok(requests.every(([method])=>method==='GET'));
});

test('floor zones, new icon types and drawing/connection metadata survive a validated project round trip',()=>{
 const p=M.calculate('enterprise',M.defaults('enterprise')),d=M.diagrams(p);
 assert.equal(d.visual.shapes.length,4);
 assert.ok(d.visual.shapes.every(s=>s.type==='Rectangle'));
 // Geometry fits the representative floor, not inferred surveyed walls.
 assert.ok(d.visual.shapes.every(s=>s.x1>=10&&s.x2<=990&&s.y1>=35&&s.y2<=580&&s.x2>s.x1&&s.y2>s.y1));
 d.logical.nodes.push({id:'customRouter',type:'Router',label:'New router',x:120,y:85});
 d.logical.links.push({from:'customRouter',to:'fw',label:'WAN path',style:'Fibre'});
 d.logical.shapes=[{id:'customWall',type:'Wall',label:'Partition',x1:45,y1:90,x2:350,y2:90}];
 const record={version:1,mode:p.mode,requirements:p.r,diagrams:d,notes:''};
 assert.equal(JSON.stringify(M.importProject(record).drawings),JSON.stringify(d));
 for(const mutate of [
   v=>v.diagrams.logical.shapes[0].x2=1001,
   v=>v.diagrams.logical.shapes[0].y1=NaN,
   v=>v.diagrams.logical.shapes[0].type='svg',
   v=>v.diagrams.logical.shapes[0].id='fw',
   v=>v.diagrams.logical.links.at(-1).style='invalid',
 ]){const bad=JSON.parse(JSON.stringify(record));mutate(bad);assert.throws(()=>M.importProject(bad));}
 const legacy=JSON.parse(JSON.stringify(record));delete legacy.diagrams.visual.shapes;delete legacy.diagrams.logical.shapes;delete legacy.diagrams.logical.links.at(-1).style;
 assert.doesNotThrow(()=>M.importProject(legacy));
});

test('renderer uses icons and draws the dot grid only in the editor, not exports',()=>{
 const c=vm.createContext({TextEncoder,atob});vm.runInContext(read('assets/store/solution-engine.js'),c);vm.runInContext(read('assets/store/solution-export.js'),c);
 const E=c.SriRangaPlanExport,P=c.SriRangaPlanner.calculate('small',c.SriRangaPlanner.defaults('small')),D=c.SriRangaPlanner.diagrams(P);
 let dots=0,icons=0;
 const ctx=new Proxy({arc(x,y,r){if(r===1)dots++;},scale(){icons++;},measureText(s){return {width:s.length*6}}},{get(o,k){return k in o?o[k]:()=>{};}});
 const canvas={getContext:()=>ctx};
 E.diagram(canvas,'logical',D.logical,P,null,null,{grid:true});assert.ok(dots>100);assert.ok(icons>=D.logical.nodes.length);
 dots=0;icons=0;E.diagram(canvas,'logical',D.logical,P,null,null);assert.ok(dots<20);assert.ok(icons>=D.logical.nodes.length);
 const report=E.report(P,D,'');assert.ok(report.rows.at(-1)[1].some(r=>r[0].includes('Rectangle')));
});

test('scaled floor preserves real aspect and dimensions, rejects out-of-bounds rooms, and reads legacy layouts',()=>{
 const p=M.calculate('growing',{...M.defaults('growing'),width:30,area:360}),d=M.diagrams(p),f=M.floorGeometry(p);
 assert.equal(f.width,30);assert.equal(f.depth,12);assert.ok(Math.abs(f.w/f.h-2.5)<1e-9);
 assert.ok(d.visual.scaled);assert.ok(d.visual.shapes.every(sh=>M.insideFloor(p,sh)));
 const sh={id:'roomExact',type:'Room',label:'Meeting room',...M.measuredRoom(p,{left:1.25,top:2,width:5.5,depth:3.25})};
 const size=M.roomSize(p,sh);assert.ok(Math.abs(size.width-5.5)<1e-9);assert.ok(Math.abs(size.depth-3.25)<1e-9);
 d.visual.shapes.push(sh,{id:'dim',type:'Dimension',label:'',x1:sh.x1,y1:sh.y1,x2:sh.x2,y2:sh.y1});
 const record={version:1,mode:p.mode,requirements:p.r,diagrams:d,notes:''};
 assert.equal(JSON.stringify(M.importProject(record).drawings),JSON.stringify(d));
 assert.throws(()=>M.measuredRoom(p,{left:29,top:0,width:2,depth:3}),/fit inside/);
 assert.throws(()=>M.measuredRoom(p,{left:0,top:0,width:0,depth:2}),/positive/);
 const outside=JSON.parse(JSON.stringify(record));outside.diagrams.visual.shapes.at(-2).x2=990;assert.throws(()=>M.importProject(outside),/outside/);
 const legacy=JSON.parse(JSON.stringify(record));delete legacy.diagrams.visual.scaled;legacy.diagrams.visual.shapes=legacy.diagrams.visual.shapes.filter(sh=>sh.type==='Rectangle');assert.doesNotThrow(()=>M.importProject(legacy));
});

test('custom artwork is bounded inert RGBA data with validated references and no remote image URLs',()=>{
 const p=M.calculate('small',M.defaults('small')),d=M.diagrams(p);
 const pixels=Buffer.alloc(M.iconSide*M.iconSide*4,128).toString('base64');
 d.logical.icons=[{id:'art',name:'Customer router',pixels}];d.logical.nodes[0].iconId='art';
 const rec={version:1,mode:p.mode,requirements:p.r,diagrams:d,notes:''};
 const imported=M.importProject(rec);assert.equal(imported.drawings.logical.icons[0].pixels,pixels);assert.equal(imported.drawings.logical.nodes[0].iconId,'art');
 for(const mutate of [
  v=>v.diagrams.logical.icons[0].pixels='data:image/svg+xml,<svg/>',
  v=>v.diagrams.logical.icons[0].pixels='https://example.com/icon.png',
  v=>v.diagrams.logical.icons[0].pixels=pixels+'A',
  v=>v.diagrams.logical.nodes[0].iconId='missing',
  v=>v.diagrams.logical.icons.push(v.diagrams.logical.icons[0]),
  v=>v.diagrams.logical.icons=Array.from({length:13},(_,i)=>({id:'asset'+i,name:'Icon',pixels})),
 ]){const bad=JSON.parse(JSON.stringify(rec));mutate(bad);assert.throws(()=>M.importProject(bad));}
});

test('eight perimeter anchors stay attached after moving nodes and roundtrip in project v1',()=>{
 const c=vm.createContext({TextEncoder,atob});vm.runInContext(read('assets/store/solution-engine.js'),c);vm.runInContext(read('assets/store/solution-export.js'),c);
 const P=c.SriRangaPlanner,E=c.SriRangaPlanExport,p=P.calculate('growing',P.defaults('growing')),d=P.diagrams(p),a=d.logical.nodes.find(n=>n.id==='wan'),b=d.logical.nodes.find(n=>n.id==='fw'),edge=d.logical.links[0];
 assert.equal(P.portIds.length,8);assert.equal(new Set(P.portIds.map(id=>{const pt=E.nodePort('logical',a,id);return pt.x+':'+pt.y;})).size,8);
 edge.fromPort='ne';edge.toPort='sw';const route=E.edgeRoute('logical',a,b,edge);assert.equal(route[0].x,E.nodePort('logical',a,'ne').x);assert.equal(route.at(-1).y,E.nodePort('logical',b,'sw').y);
 a.x+=75;const moved=E.edgeRoute('logical',a,b,edge);assert.equal(moved[0].x,route[0].x+75);assert.equal(moved.at(-1).x,route.at(-1).x);
 assert.ok(moved.every(pt=>pt.x>=0&&pt.x<=1000&&pt.y>=0&&pt.y<=600));
 const rec={version:1,mode:p.mode,requirements:p.r,diagrams:d,notes:''};
 assert.equal(P.importProject(rec).drawings.logical.links[0].fromPort,'ne');
 // Distinct physical connections may share a pair of nodes; exact duplicates, even reversed, may not.
 d.logical.links.push({...edge,fromPort:'e',toPort:'w'});assert.doesNotThrow(()=>P.importProject(rec));
 d.logical.links.push({...edge,from:edge.to,to:edge.from,fromPort:edge.toPort,toPort:edge.fromPort});assert.throws(()=>P.importProject(rec),/Duplicate/);d.logical.links.pop();
 edge.fromPort='center';assert.throws(()=>P.importProject(rec),/anchor/);delete edge.fromPort;delete edge.toPort;assert.doesNotThrow(()=>P.importProject(rec));
});

test('reference image alignment preserves aspect ratio and rejects overflow; measured room overlap is reported',()=>{
 const p=M.calculate('growing',M.defaults('growing')),d=M.diagrams(p),b=M.blueprintGeometry(p,1000,500,{width:8,left:1,top:2,opacity:.4});
 assert.equal(b.width,8);assert.equal(b.depth,4);assert.ok(Math.abs(b.w/b.h-2)<1e-10);assert.equal(b.opacity,.4);
 assert.throws(()=>M.blueprintGeometry(p,1000,500,{width:80,left:0,top:0,opacity:.4}),/fit inside/);
 assert.throws(()=>M.blueprintGeometry(p,1000,500,{width:5,left:0,top:0,opacity:2}),/opacity/);
 d.visual.shapes.push({id:'r1',type:'Room',label:'Office',...M.measuredRoom(p,{left:0,top:0,width:5,depth:5})},{id:'r2',type:'Room',label:'Meeting',...M.measuredRoom(p,{left:2,top:2,width:5,depth:5})});
 assert.equal(JSON.stringify(M.roomOverlaps(d.visual)),JSON.stringify([['Office','Meeting']]));
});

function engineeringFixture(settings={}){
 const p=M.calculate('network',{...M.defaults('network'),area:400,width:20});
 const f=M.floorGeometry(p),at=(x,y)=>({x:f.x+x*f.scale,y:f.y+y*f.scale}),mark=(id,type,x,y,X,Y)=>({id,type,label:'',x1:at(x,y).x,y1:at(x,y).y,x2:at(X,Y).x,y2:at(X,Y).y});
 const d={scaled:true,nodes:[{id:'a',type:'Access point',label:'AP A',...at(3,10)},{id:'b',type:'Switch',label:'Switch B',...at(17,10)}],links:[{from:'a',to:'b',label:'',style:'Cable'}],shapes:[],engineering:M.engineeringSettings({routing:true,...settings})};
 return {p,d,at,mark,f};
}
test('routing estimates clear cable, blocks full-height wall, and routes through reviewed passage only',()=>{
 const {p,d,mark}=engineeringFixture({slack:20,copperLimit:10});
 let a=M.engineeringAnalysis(p,d);assert.equal(a.routes[0].status,'Estimated');assert.ok(Math.abs(a.routes[0].length-14)<1e-8);assert.ok(Math.abs(a.routes[0].allowance-16.8)<1e-8);assert.equal(a.routes[0].review,true);
 d.shapes.push(mark('wall','Wall',10,0,10,20));a=M.engineeringAnalysis(p,d);assert.equal(a.routes[0].status,'No clear grid route');assert.equal(a.routes[0].path,undefined);
 d.shapes.push(mark('door','Door',10,5,10,7));assert.equal(M.engineeringAnalysis(p,d).routes[0].status,'No clear grid route');
 d.shapes.push(mark('bad','Passage',11,5,11,7));assert.equal(M.engineeringAnalysis(p,d).matchedPassages,0);
 d.shapes.push(mark('pass','Passage',10,5,10,7));a=M.engineeringAnalysis(p,d);assert.equal(a.matchedPassages,1);assert.equal(a.routes[0].status,'Estimated');assert.ok(a.routes[0].length>14);
 const {path}=a.routes[0],f=M.floorGeometry(p),crossX=f.x+10*f.scale;
 for(let i=1;i<path.length;i++){const x=path[i-1],y=path[i];if((x.x-crossX)*(y.x-crossX)<=0&&x.x!==y.x){const at=(x.y+(y.y-x.y)*(crossX-x.x)/(y.x-x.x)-f.y)/f.scale;assert.ok(at>5.15&&at<6.85);}}
 d.engineering.clearance=1.2;assert.equal(M.engineeringAnalysis(p,d).routes[0].status,'No clear grid route');
 d.links[0].style='Wireless';assert.equal(M.engineeringAnalysis(p,d).routes.length,0);
});
test('routing avoids a partial wall, flags outside floor, and invalidates cache when coordinates move',()=>{
 const {p,d,mark}=engineeringFixture();
 d.shapes.push(mark('wall','Wall',10,0,10,13));const a=M.engineeringAnalysis(p,d);assert.ok(a.routes[0].length>14);assert.strictEqual(M.engineeringAnalysis(p,d),a);
 d.nodes[1].x=915;const b=M.engineeringAnalysis(p,d);assert.notStrictEqual(a,b);assert.equal(b.routes[0].status,'Outside floor');
});
test('RF heatmap distinguishes wall attenuation, no AP, target changes and out-of-envelope APs',()=>{
 const {p,d,mark}=engineeringFixture({routing:false,heatmap:true,wallLoss:20});
 const a=M.engineeringAnalysis(p,d);assert.equal(a.rf.aps,1);assert.ok(a.rf.cells.length>0&&a.rf.cells.length<=1296);assert.ok(a.rf.coverage>=0&&a.rf.coverage<=100);
 d.shapes.push(mark('wall','Wall',10,0,10,20));const b=M.engineeringAnalysis(p,d);assert.ok(b.rf.coverage<a.rf.coverage);
 const i=a.rf.cells.findIndex(c=>c.x>M.floorGeometry(p).x+M.floorGeometry(p).w*.75);assert.ok(Math.abs(a.rf.cells[i].signal-b.rf.cells[i].signal-20)<1e-7);
 d.engineering.target=-100;assert.ok(M.engineeringAnalysis(p,d).rf.coverage>=b.rf.coverage);
 d.nodes[0].type='Router';assert.equal(M.engineeringAnalysis(p,d).rf.coverage,null);
 d.engineering.heatmap=false;assert.equal(M.engineeringAnalysis(p,d),null);
});
test('engineering settings and passage roundtrip, reject hostile or non-scaled imports',()=>{
 const {p,d,mark}=engineeringFixture(),drawings=M.diagrams(p);d.shapes.push(mark('pass','Passage',10,5,10,7));drawings.visual=d;
 const project={version:1,mode:p.mode,requirements:p.r,diagrams:drawings,notes:''};
 const imported=M.importProject(project);assert.equal(imported.drawings.visual.engineering.routing,true);assert.equal(imported.drawings.visual.shapes[0].type,'Passage');
 for(const bad of [{routing:'true'},{slack:-1},{frequency:Infinity},{wallLoss:41},{heatmap:1},null])assert.throws(()=>M.engineeringSettings(bad));
 assert.throws(()=>M.validateDiagrams({...drawings,logical:{...drawings.logical,engineering:d.engineering}}));
});
test('raster stroke candidates require explicit review; transparent pixels and blank images ignored',()=>{
 const width=100,height=80,pixels=new Uint8ClampedArray(width*height*4);pixels.fill(255);
 for(let y=20;y<23;y++)for(let x=10;x<90;x++)pixels.fill(0,(y*width+x)*4,(y*width+x)*4+3);
 const candidates=M.detectWallCandidates(pixels,width,height);assert.equal(candidates.length,1);assert.ok(Math.abs(candidates[0].y1-21/79)<1e-8);assert.ok(candidates[0].x2>.89);
 pixels.fill(0);assert.equal(M.detectWallCandidates(pixels,width,height).length,0);
 assert.throws(()=>M.detectWallCandidates(pixels,641,80));
});
test('CAD draft DXF metre units and line entities; reports distinguish estimate and unresolved links',()=>{
 const c=vm.createContext({TextEncoder,atob});vm.runInContext(read('assets/store/solution-engine.js'),c);vm.runInContext(read('assets/store/solution-export.js'),c);const E=c.SriRangaPlanExport;
 const {p,d,mark}=engineeringFixture();const drawings=M.diagrams(p);drawings.visual=d;
 const file=E.dxf(p,d);assert.match(file,/\$INSUNITS\r\n70\r\n6/);assert.match(file,/DRAFT_FLOOR/);assert.match(file,/DRAFT_CABLE/);assert.match(file,/\r\nEOF\r\n$/);assert.ok(!file.includes('blueprint'));
 assert.throws(()=>E.dxf(p,{...d,scaled:false}));
 d.shapes.push(mark('wall','Wall',10,0,10,20));assert.ok(E.report(p,drawings,'').rows.find(([title])=>title==='Draft floor engineering')[1].some(r=>r[1].includes('No clear grid route')));
});
