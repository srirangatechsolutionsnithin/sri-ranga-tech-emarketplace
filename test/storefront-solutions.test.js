import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { withPageRoutes } from '../src/storefront.js';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const ctx=vm.createContext({});vm.runInContext(read('assets/store/solution-engine.js'),ctx);vm.runInContext(read('assets/store/solution-network.js'),ctx);vm.runInContext(read('assets/store/solution-advanced-network.js'),ctx);
const M=ctx.SriRangaPlanner;
const modes=['network','wireless','server','cctv','firewall','small','growing','enterprise'];
test('all eight menu selections are distinct deep links and route to the solutions workspace',()=>{
 const html=withPageRoutes(read('sri-ranga-emarket.html')),menu=html.split('id="mm-solutions"')[1].split('id="mm-services"')[0];
 for(const mode of modes)assert.ok(menu.includes('href="/solutions/'+mode+'"'),mode);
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
 assert.deepEqual(JSON.parse(JSON.stringify(imported.drawings)),JSON.parse(JSON.stringify(drawings)));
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
 const c=vm.createContext({TextEncoder,atob});vm.runInContext(read('assets/store/solution-engine.js'),c);vm.runInContext(read('assets/store/solution-network.js'),c);vm.runInContext(read('assets/store/solution-advanced-network.js'),c);vm.runInContext(read('assets/store/solution-export.js'),c);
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

test('exports follow the Sri Ranga controlled-document layout: cover, document control, contents, numbered sections, sign-off, page x of y',()=>{
 const c=vm.createContext({TextEncoder,atob});for(const f of ['solution-engine.js','solution-network.js','solution-advanced-network.js','solution-export.js'])vm.runInContext(read('assets/store/'+f),c);
 const E=c.SriRangaPlanExport,P=c.SriRangaPlanner.calculate('small',c.SriRangaPlanner.defaults('small')),D=c.SriRangaPlanner.diagrams(P),rep=E.report(P,D,'');
 const tiny='data:image/png;base64,iVBORw0KGgo=',zipText=b=>Buffer.from(b).toString('utf8');
 const doc=zipText(E.docx(rep,[{key:'visual',url:tiny}],tiny));
 for(const token of ['Your Network, Always ON. Always Secure.','PRELIMINARY PLAN','Document Control','Contents','1.  EXECUTIVE SUMMARY','2.  REQUIREMENTS','Decisions to confirm before procurement','REVIEW AND SIGN-OFF','[REVIEWER – TO BE CONFIRMED]','SRS-PLAN-','w:tblHeader','Page ','NUMPAGES','Sri Ranga Enterprises, trading as Sri Ranga Tech Solutions'])assert.ok(doc.includes(token),token);
 assert.ok(doc.includes('<w:sectPr><w:pgSz'),'cover section without header/footer');assert.ok(doc.includes('<w:sectPr><w:headerReference'),'body section with header/footer');assert.ok(!doc.includes('NaN'));
 assert.equal(doc.includes('Preliminary solution plan'),true);
 assert.ok(doc.includes('word/_rels/header1.xml.rels'),'logo relationship for the running header');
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
 assert.ok(d.visual.shapes.filter(s=>s.type==='Rectangle').length>=4);
 assert.ok(d.visual.shapes.some(s=>s.type==='Furniture'));
 assert.ok(d.visual.shapes.some(s=>s.type==='Wall'&&s.proposed));
 // Proposed geometry, including line segments, fits the supplied envelope.
 assert.ok(d.visual.shapes.every(s=>[s.x1,s.x2].every(x=>x>=10&&x<=990)&&[s.y1,s.y2].every(y=>y>=35&&y<=580)));
 d.logical.nodes.push({id:'customRouter',type:'Router',label:'New router',x:120,y:85});
 d.logical.links.push({from:'customRouter',to:'fw',label:'WAN path',style:'Fibre'});
 d.logical.shapes=[{id:'customWall',type:'Wall',label:'Partition',x1:45,y1:90,x2:350,y2:90}];
 const record={version:1,mode:p.mode,requirements:p.r,diagrams:d,notes:''};
 assert.deepEqual(JSON.parse(JSON.stringify(M.importProject(record).drawings)),JSON.parse(JSON.stringify(d)));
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
 const c=vm.createContext({TextEncoder,atob});vm.runInContext(read('assets/store/solution-engine.js'),c);vm.runInContext(read('assets/store/solution-network.js'),c);vm.runInContext(read('assets/store/solution-advanced-network.js'),c);vm.runInContext(read('assets/store/solution-export.js'),c);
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
 assert.ok(d.visual.scaled);assert.ok(d.visual.shapes.filter(sh=>['Rectangle','Furniture'].includes(sh.type)).every(sh=>M.insideFloor(p,sh)));
 const sh={id:'roomExact',type:'Room',label:'Meeting room',...M.measuredRoom(p,{left:1.25,top:2,width:5.5,depth:3.25})};
 const size=M.roomSize(p,sh);assert.ok(Math.abs(size.width-5.5)<1e-9);assert.ok(Math.abs(size.depth-3.25)<1e-9);
 d.visual.shapes.push(sh,{id:'dim',type:'Dimension',label:'',x1:sh.x1,y1:sh.y1,x2:sh.x2,y2:sh.y1});
 const record={version:1,mode:p.mode,requirements:p.r,diagrams:d,notes:''};
 assert.deepEqual(JSON.parse(JSON.stringify(M.importProject(record).drawings)),JSON.parse(JSON.stringify(d)));
 assert.throws(()=>M.measuredRoom(p,{left:29,top:0,width:2,depth:3}),/fit inside/);
 assert.throws(()=>M.measuredRoom(p,{left:0,top:0,width:0,depth:2}),/positive/);
 const outside=JSON.parse(JSON.stringify(record));outside.diagrams.visual.shapes.at(-2).x2=990;assert.throws(()=>M.importProject(outside),/outside/);
 const legacy=JSON.parse(JSON.stringify(record));delete legacy.diagrams.visual.scaled;legacy.diagrams.visual.shapes=legacy.diagrams.visual.shapes.filter(sh=>sh.type==='Rectangle').map(({id,type,label,x1,x2,y1,y2})=>({id,type,label,x1,x2,y1,y2}));assert.doesNotThrow(()=>M.importProject(legacy));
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
 const c=vm.createContext({TextEncoder,atob});vm.runInContext(read('assets/store/solution-engine.js'),c);vm.runInContext(read('assets/store/solution-network.js'),c);vm.runInContext(read('assets/store/solution-advanced-network.js'),c);vm.runInContext(read('assets/store/solution-export.js'),c);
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
 const c=vm.createContext({TextEncoder,atob});vm.runInContext(read('assets/store/solution-engine.js'),c);vm.runInContext(read('assets/store/solution-network.js'),c);vm.runInContext(read('assets/store/solution-advanced-network.js'),c);vm.runInContext(read('assets/store/solution-export.js'),c);const E=c.SriRangaPlanExport;
 const {p,d,mark}=engineeringFixture();const drawings=M.diagrams(p);drawings.visual=d;
 const file=E.dxf(p,d);assert.match(file,/\$INSUNITS\r\n70\r\n6/);assert.match(file,/DRAFT_FLOOR/);assert.match(file,/DRAFT_CABLE/);assert.match(file,/\r\nEOF\r\n$/);assert.ok(!file.includes('blueprint'));
 assert.throws(()=>E.dxf(p,{...d,scaled:false}));
 d.shapes.push(mark('wall','Wall',10,0,10,20));assert.ok(E.report(p,drawings,'').rows.find(([title])=>title==='Draft floor engineering')[1].some(r=>r[1].includes('No clear grid route')));
});

const dxfText=(records,unit=4,blocks=[])=>[0,'SECTION',2,'HEADER',9,'$INSUNITS',70,unit,0,'ENDSEC',...(blocks.length?[0,'SECTION',2,'BLOCKS',...blocks,0,'ENDSEC']:[]),0,'SECTION',2,'ENTITIES',...records,0,'ENDSEC',0,'EOF',''].join('\n');
test('ASCII CAD import preserves original units, layer choice, true coordinates, and block transforms',()=>{
 const {p,f}=engineeringFixture(),records=[0,'LINE',8,'Walls',10,1000,20,2000,11,15000,21,2000,
  0,'LWPOLYLINE',8,'Walls',90,3,70,0,10,15000,20,2000,10,15000,20,14000,10,1000,20,14000,
  0,'ARC',8,'Details',10,6000,20,6000,40,500,50,0,51,90,
  0,'TEXT',8,'Notes',10,3000,20,5000,1,'<img onerror=evil()>',
  0,'INSERT',8,'Symbols',2,'Device',10,9000,20,9000,41,2,42,2,50,90,
  0,'HATCH',8,'Details',0,'LINE',67,1,8,'Paper',10,0,20,0,11,100,21,100];
 const blocks=[0,'BLOCK',2,'Device',10,100,20,100,0,'LINE',8,'0',10,100,20,100,11,600,21,100,0,'ENDBLK'];
 const cad=M.parseDxf(dxfText(records,4,blocks));assert.equal(cad.units,'4');assert.equal(cad.layers.find(l=>l.name==='Walls').count,3);assert.ok(cad.skipped.some(v=>v.type==='HATCH'));assert.ok(cad.skipped.some(v=>v.type==='Paper space'));
 const insert=cad.parts.find(v=>v.layer==='Symbols');assert.ok(Math.abs(insert.x2-9000)<1e-7);assert.equal(insert.y2,10000);
 const placed=M.placeDxf(p,cad,{unit:'4',left:1,top:2,layers:{Walls:'Wall',Details:'Line',Notes:'Line',Symbols:'Line'}});
 assert.equal(placed.fits,true);assert.equal(placed.width,14);assert.equal(placed.depth,12);const wall=placed.shapes[0];assert.equal(wall.type,'Wall');assert.equal(wall.cadLayer,'Walls');assert.ok(Math.abs((wall.x2-wall.x1)/f.scale-14)<1e-8);assert.ok(wall.y1>f.y);
 assert.equal(M.placeDxf(p,cad,{unit:'6',left:0,top:0,layers:{Walls:'Wall'}}).fits,false);
 assert.throws(()=>M.placeDxf(p,cad,{unit:'',left:0,top:0,layers:{Walls:'Wall'}}));
 const d=M.diagrams(p);d.visual.shapes.push(...placed.shapes.map((v,i)=>({...v,id:'cad'+i})));assert.doesNotThrow(()=>M.validateDiagrams(d));
});
test('CAD parser rejects binary, malformed, missing coordinates and bounds nested block recursion',()=>{
 assert.throws(()=>M.parseDxf('AutoCAD Binary DXF\0'));
 assert.throws(()=>M.parseDxf('1\nabc\n7'));
 assert.throws(()=>M.parseDxf(dxfText([0,'LINE',10,1,20,2,11,5])),/Missing required/);
 const cad=M.parseDxf(dxfText([0,'LINE',8,'__proto__',10,0,20,0,11,1000,21,1000,0,'INSERT',2,'Loop',10,0,20,0],0,[0,'BLOCK',2,'Loop',10,0,20,0,0,'INSERT',2,'Loop',10,0,20,0,0,'ENDBLK']));
 assert.equal(cad.units,'');assert.ok(cad.skipped.some(v=>v.type.includes('INSERT')));assert.equal(cad.parts[0].layer,'__proto__');
 const {p}=engineeringFixture();assert.throws(()=>M.placeDxf(p,cad,{unit:'4',left:0,top:0,layers:{}}));const layers=Object.create(null);layers.__proto__='Line';assert.equal(M.placeDxf(p,cad,{unit:'4',left:0,top:0,layers}).shapes.length,1);
});
test('bulged polylines and legacy polyline geometry are editable bounded segments',()=>{
 const parsed=M.parseDxf(dxfText([0,'LWPOLYLINE',8,'Arc',90,2,70,0,10,0,20,0,42,1,10,1000,20,0,0,'POLYLINE',8,'Outline',70,1,0,'VERTEX',10,0,20,0,0,'VERTEX',10,0,20,1000,0,'VERTEX',10,1000,20,1000,0,'SEQEND']));
 const curved=parsed.parts.filter(x=>x.layer==='Arc');assert.ok(curved.length>2);assert.equal(curved[0].x1,0);assert.equal(curved.at(-1).x2,1000);assert.ok(curved.some(x=>Math.abs(x.y1)>100));assert.equal(parsed.parts.filter(x=>x.layer==='Outline').length,3);
});
test('routing avoids filled obstacle, adds vertical allowance and uses exact narrow passage waypoints',()=>{
 const {p,d,mark}=engineeringFixture({riseDrop:2,slack:10,clearance:.05});d.shapes.push(mark('o','Obstacle',8,8,12,12));
 let a=M.engineeringAnalysis(p,d);assert.equal(a.obstacleCount,1);assert.ok(a.routes[0].length>14);assert.ok(Math.abs(a.routes[0].allowance-(a.routes[0].length+2)*1.1)<1e-8);assert.ok(a.routes[0].bends>0);
 d.shapes=[mark('wall','Wall',10,0,10,20),mark('pass','Passage',10,5.02,10,5.25)];a=M.engineeringAnalysis(p,d);assert.equal(a.routes[0].status,'Estimated');
 d.shapes[0].wallThickness=.4;assert.equal(M.engineeringAnalysis(p,d).routes[0].status,'No clear grid route');
});
test('RF per-wall loss and AP EIRP, height, SNR and second-AP coverage are independently modelled',()=>{
 const {p,d,at,mark}=engineeringFixture({routing:false,heatmap:true,wallLoss:5,noiseFloor:-95,snrTarget:25});
 d.shapes.push({...mark('wall','Wall',10,0,10,20),wallLossDb:20});const a=M.engineeringAnalysis(p,d);const i=a.rf.cells.findIndex(c=>c.x>M.floorGeometry(p).x+M.floorGeometry(p).w*.75);
 d.shapes[0].wallLossDb=5;const b=M.engineeringAnalysis(p,d);assert.ok(Math.abs(b.rf.cells[i].signal-a.rf.cells[i].signal-15)<1e-7);
 d.nodes[0].rfEirp=30;const c=M.engineeringAnalysis(p,d);assert.ok(Math.abs(c.rf.cells[i].signal-b.rf.cells[i].signal-10)<1e-7);assert.equal(c.rf.redundancy,0);
 d.nodes.push({id:'c',type:'Access point',label:'AP C',...at(17,10)});d.engineering.rfView='redundancy';const r=M.engineeringAnalysis(p,d);assert.ok(r.rf.redundancy>0);assert.ok(r.rf.cells.every(x=>x.second!==null));
 d.engineering.heightDifference=5;const h=M.engineeringAnalysis(p,d);assert.ok(h.rf.cells[i].signal<r.rf.cells[i].signal);
 d.engineering.noiseFloor=-70;assert.ok(M.engineeringAnalysis(p,d).rf.snrCoverage<=h.rf.snrCoverage);
 assert.throws(()=>M.engineeringSettings({rfView:'bad'}));
});
test('raster scan recognizes angled strokes and inverted drawing without auto-accepting',()=>{
 const width=180,height=180,pixels=new Uint8ClampedArray(width*height*4);pixels.fill(255);
 for(let x=15;x<165;x++)for(let d=-1;d<=1;d++){const i=((x+d)*width+x)*4;pixels.fill(0,i,i+3);}
 let lines=M.detectWallCandidates(pixels,width,height,{threshold:125,minFraction:.15});assert.ok(lines.some(l=>Math.abs(l.x2-l.x1)>.65&&Math.abs(l.y2-l.y1)>.65));
 for(let i=0;i<pixels.length;i+=4){pixels[i]=255-pixels[i];pixels[i+1]=255-pixels[i+1];pixels[i+2]=255-pixels[i+2];}
 lines=M.detectWallCandidates(pixels,width,height,{invert:true});assert.ok(lines.some(l=>Math.abs(l.x2-l.x1)>.65&&Math.abs(l.y2-l.y1)>.65));assert.throws(()=>M.detectWallCandidates(pixels,width,height,{threshold:0}));
});

test('planner inspector inherits the storefront scrollbar and the diagram remains a fixed hidden-overflow viewport',()=>{
 const css=read('assets/store/solution-workspace.css'),store=read('assets/store/store.css'),rule=css.match(/#v-solutions #sp-edit-controls\{([^}]+)\}/)[1];
 assert.match(store,/\*::-webkit-scrollbar-thumb\{/);assert.match(rule,/overflow-y:auto/);assert.doesNotMatch(rule,/scrollbar-(?:width|color):/);assert.match(css,/\.sp-diagram-wrap\{[^}]*overflow:hidden/);
});

test('height-aware tray routing crosses a low partition, validates vertical approaches and persists heights',()=>{
 const {p,d,mark}=engineeringFixture({route3d:true,ceilingHeight:3,trayHeight:2.7,deviceHeight:1,slack:0});
 d.nodes[0].mountHeight=2.5;d.nodes[1].mountHeight=1.2;
 d.shapes.push({...mark('wall','Wall',10,0,10,20),height:2});
 let r=M.engineeringAnalysis(p,d).routes[0];assert.equal(r.status,'Estimated');assert.ok(Math.abs(r.length-14)<1e-8);assert.ok(Math.abs(r.vertical-1.7)<1e-8);assert.ok(Math.abs(r.total-15.7)<1e-8);assert.equal(r.path3d[0].z,2.5);assert.equal(r.path3d[1].z,2.7);assert.equal(r.path3d.at(-1).z,1.2);
 d.shapes[0].height=3;assert.equal(M.engineeringAnalysis(p,d).routes[0].path,undefined);
 d.shapes[0].height=2;d.nodes[0].mountHeight=4;assert.match(M.engineeringAnalysis(p,d).routes[0].status,/above ceiling/);
 d.nodes[0].mountHeight=1;d.shapes.push({...mark('ob','Obstacle',2,9,4,11),height:2});assert.match(M.engineeringAnalysis(p,d).routes[0].status,/Vertical approach blocked/);
 const drawings=M.diagrams(p);drawings.visual=d;assert.equal(M.validateDiagrams(drawings).visual.shapes[0].height,2);assert.throws(()=>M.engineeringSettings({route3d:true,trayHeight:5}),/ceiling/);
});
test('RF overlap is accumulated in linear power, activity and separation change SINR, and old SNR is retained',()=>{
 const {p,d,at}=engineeringFixture({routing:false,heatmap:true,interference:true,rfView:'sinr',frequency:5180,bandwidth:20,activity:100});
 d.nodes=[{id:'a',type:'Access point',label:'AP1',...at(10,10)},{id:'b',type:'Access point',label:'AP2',...at(10,10)}];d.links=[];
 const same=M.engineeringAnalysis(p,d).rf;assert.ok(same.cells.every(c=>c.sinr<=0));assert.equal(same.sinrCoverage,0);
 d.nodes[1].rfFrequency=5220;const separated=M.engineeringAnalysis(p,d).rf;assert.ok(separated.cells.every(c=>Math.abs(c.sinr-c.snr)<1e-8));assert.ok(separated.sinrCoverage>0);
 d.nodes[1].rfFrequency=5180;d.nodes[1].rfActivity=0;assert.equal(M.engineeringAnalysis(p,d).rf.sinrCoverage,separated.sinrCoverage);
 const drawings=M.diagrams(p);drawings.visual=d;assert.equal(M.validateDiagrams(drawings).visual.nodes[1].rfActivity,0);d.nodes[1].rfBandwidth=30;assert.throws(()=>M.validateDiagrams(drawings),/engineering property/);assert.throws(()=>M.engineeringSettings({rfView:'sinr'}),/Enable interference/);
});
test('semantic raster candidates recognise rectangular enclosed space without naming or approving an opening',()=>{
 const w=120,h=120,data=new Uint8ClampedArray(w*h*4);data.fill(255);const dot=(x,y)=>data.fill(0,(y*w+x)*4,(y*w+x)*4+3);
 for(let x=20;x<=90;x++){dot(x,20);dot(x,90);}for(let y=20;y<=90;y++){dot(20,y);dot(90,y);}
 const candidates=M.recognizeLayout(data,w,h);assert.ok(candidates.some(c=>c.type==='Room'));assert.ok(candidates.some(c=>c.type==='Wall'));assert.ok(candidates.every(c=>c.type!=='Passage'&&!c.checked));
 data.fill(255);assert.equal(M.recognizeLayout(data,w,h).length,0);assert.throws(()=>M.recognizeLayout(data,641,h));
});
test('IFC4 coordination exports and imports editable rectangular elements with metre units, explicit single-storey and malformed data rejection',()=>{
 const ctx=vm.createContext({TextEncoder,atob});vm.runInContext(read('assets/store/solution-engine.js'),ctx);vm.runInContext(read('assets/store/solution-network.js'),ctx);vm.runInContext(read('assets/store/solution-advanced-network.js'),ctx);vm.runInContext(read('assets/store/solution-export.js'),ctx);const E=ctx.SriRangaPlanExport;
 const {p,d,mark}=engineeringFixture({route3d:true});d.shapes.push({...mark('wall','Wall',5,2,10,2),height:2,wallThickness:.2}, {...mark('room','Room',2,3,7,7),height:3});
 const file=E.ifc(p,d);assert.match(file,/FILE_SCHEMA\(\('IFC4'\)\)/);assert.match(file,/IFCCABLESEGMENT/);
 const parsed=M.parseIfc(file);assert.equal(parsed.units,'6');assert.equal(parsed.parts.length,2);assert.equal(parsed.parts.find(v=>v.kind==='Wall').height,2);assert.ok(parsed.skipped.some(v=>v.type==='IFCCABLESEGMENT'));
 const layers=Object.fromEntries(parsed.layers.map(l=>[l.name,l.role])),placed=M.placeDxf(p,parsed,{unit:'6',left:1,top:1,layers});assert.equal(placed.fits,true);assert.equal(placed.shapes.length,2);assert.equal(placed.shapes.find(v=>v.type==='Wall').wallThickness,.2);assert.throws(()=>M.placeDxf(p,parsed,{unit:'4',left:0,top:0,layers}),/metres/);
 const other={...parsed,parts:parsed.parts.map((v,i)=>({...v,storey:i?'other':v.storey}))};assert.throws(()=>M.placeDxf(p,other,{unit:'6',left:0,top:0,layers}),/one storey/);
 assert.throws(()=>M.parseIfc(file.replace("'IFC4'","'IFC2X3'")));assert.throws(()=>M.parseIfc(file.replace('.METRE.','.FOOT.')));assert.throws(()=>M.parseIfc('AC1027\u0000'));
});

test('purpose-based office programme preserves envelope, unequal room allocations, separate circulation, and draft walls across all eight modes',()=>{
 for(const mode of Object.keys(M.modes)){
  const p=M.calculate(mode,M.defaults(mode)),d=M.diagrams(p),f=M.floorGeometry(p),l=M.layoutSummary(p,d.visual);
  assert.ok(l.rows.some(r=>r.use==='circulation'));assert.ok(l.rows.some(r=>r.use==='work'&&r.area>l.rows.find(a=>a.use==='it').area));
  assert.ok(l.rows.find(r=>r.use==='meeting').target>=12);assert.ok(l.proposedWalls>0);
  assert.ok(Math.abs(l.rows.reduce((n,r)=>n+r.area,0)-p.r.area)<1e-6);
  assert.ok(d.visual.shapes.some(sh=>sh.type==='Door'));assert.ok(d.visual.shapes.some(sh=>sh.type==='Furniture'));
  for(const sh of d.visual.shapes)assert.ok([sh.x1,sh.x2].every(x=>x>=f.x-1e-7&&x<=f.x+f.w+1e-7)&&[sh.y1,sh.y2].every(y=>y>=f.y-1e-7&&y<=f.y+f.h+1e-7));
  assert.doesNotThrow(()=>M.importProject({version:1,mode,requirements:p.r,diagrams:d,notes:''}));
  d.visual.engineering=M.engineeringSettings({heatmap:true});assert.equal(M.engineeringAnalysis(p,d.visual).wallCount,0);
  d.visual.engineering.useProposedWalls=true;assert.equal(M.engineeringAnalysis(p,d.visual).wallCount,l.proposedWalls);
 }
});
test('compact and transposed office envelopes retain area and report unmet planning allowances without overlapping room boxes',()=>{
 const p=M.calculate('small',{...M.defaults('small'),width:3,area:30,rooms:'IT rack, Reception, Work area, Pantry, Meeting room, Store, Focus room, Executive office, Washroom, Training room, Operations, Lobby'}),d=M.diagrams(p),l=M.layoutSummary(p,d.visual),f=M.floorGeometry(p);
 assert.ok(l.shortfall.length>0);assert.ok(Math.abs(l.rows.reduce((n,r)=>n+r.area,0)-30)<1e-6);
 const boxes=d.visual.shapes.filter(s=>s.type==='Rectangle');for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){const a=boxes[i],b=boxes[j];assert.ok(Math.min(a.x2,b.x2)-Math.max(a.x1,b.x1)<1e-6||Math.min(a.y2,b.y2)-Math.max(a.y1,b.y1)<1e-6);}
 assert.ok(d.visual.nodes.every(n=>n.x>=85&&n.x<=915&&n.y>=45&&n.y<=555));
 assert.doesNotThrow(()=>M.validateDiagrams(d));
 const sh=d.visual.shapes.find(s=>s.type==='Wall');sh.proposed='yes';assert.throws(()=>M.validateDiagrams(d),/proposed/);
});
test('channel reuse preview is deterministic, reduces overlapping nearby AP energy, does not mutate and accepts only explicit centres',()=>{
 const {p,d,at}=engineeringFixture({routing:false,heatmap:true,interference:true,frequency:5180,activity:100});
 d.nodes=[{id:'a',type:'Access point',label:'AP1',...at(8,10)},{id:'b',type:'Access point',label:'AP2',...at(9,10)},{id:'c',type:'Access point',label:'AP3',...at(17,10)}];d.links=[];
 const before=JSON.stringify(d),proposal=M.suggestChannels(p,d,[5180,5220],20);
 assert.ok(proposal.after<proposal.before);assert.ok(proposal.assignments.every(a=>[5180,5220].includes(a.frequency)));assert.equal(JSON.stringify(d),before);assert.equal(JSON.stringify(M.suggestChannels(p,d,[5180,5220],20)),JSON.stringify(proposal));
 assert.throws(()=>M.suggestChannels(p,d,[5180,5180],20),/unique/);assert.throws(()=>M.suggestChannels(p,d,[9000],20),/eligible/);d.nodes[0].label='AP ×3';assert.throws(()=>M.suggestChannels(p,d,[5180],20),/grouped/);
});
test('AP placement suggests bounded individual positions, retains count and does not mutate the floor',()=>{
 const {p,d,at,mark,f}=engineeringFixture({routing:false,heatmap:true});
 d.nodes=[{id:'a',type:'Access point',label:'AP1',...at(3,10)},{id:'b',type:'Access point',label:'AP2',...at(4,10)}];d.links=[];
 d.shapes.push(mark('ob','Obstacle',8,8,12,12));const original=JSON.stringify(d),proposal=M.suggestApPlacement(p,d);
 assert.equal(proposal.assignments.length,2);assert.equal(new Set(proposal.assignments.map(n=>n.x+':'+n.y)).size,2);assert.ok(proposal.assignments.every(n=>n.x>=f.x&&n.x<=f.x+f.w&&n.y>=f.y&&n.y<=f.y+f.h));assert.equal(JSON.stringify(d),original);
 assert.ok(proposal.after>=0&&proposal.after<=100);assert.ok(proposal.assignments.every(n=>!(n.metres.x>=8&&n.metres.x<=12&&n.metres.y>=8&&n.metres.y<=12)));
});

test('linked floor grid propagates a shared wall and room boundary atomically, preserves the envelope, and revokes moved approvals',()=>{
 const {p,d,mark,at,f}=engineeringFixture();
 const room=(id,x,w)=>({id,type:'Room',label:id,roomUse:'office',...M.measuredRoom(p,{left:x,top:0,width:w,depth:20})});
 d.shapes=[room('left',0,10),room('right',10,10),mark('wall','Wall',10,0,10,20),mark('door','Door',10,4,10,5),mark('pass','Passage',10,8,10,9),mark('table','Furniture',2,2,3,3)];
 d.parametric=true;const before=JSON.stringify(d),q=M.linkedGeometry(p,d,'left',{...d.shapes[0],x2:at(12,0).x});
 assert.equal(JSON.stringify(d),before);assert.equal(q.passages,1);assert.equal(q.shapes.find(s=>s.id==='right').x1,at(12,0).x);assert.equal(q.shapes.find(s=>s.id==='wall').x1,at(12,0).x);assert.equal(q.shapes.find(s=>s.id==='wall').proposed,true);assert.equal(q.shapes.find(s=>s.id==='door').x1,at(12,0).x);assert.equal(q.shapes.find(s=>s.id==='pass').type,'Line');
 assert.equal(q.shapes.find(s=>s.id==='table').x1,d.shapes.at(-1).x1);assert.equal(q.shapes.find(s=>s.id==='right').x2,f.x+f.w);
 assert.throws(()=>M.linkedGeometry(p,d,'left',{...d.shapes[0],x1:at(1,0).x}),/locked/);
 assert.throws(()=>M.linkedGeometry(p,d,'left',{...d.shapes[0],x2:f.x+f.w}),/cross|collapse/);
 assert.throws(()=>M.linkedGeometry(p,d,'wall',{...d.shapes[2],x1:at(12,0).x}),/orthogonal/);
 const wall=M.linkedGeometry(p,d,'wall',{...d.shapes[2],x1:at(11,0).x,x2:at(11,0).x});assert.equal(wall.shapes.find(s=>s.id==='left').x2,at(11,0).x);
 const original=M.diagrams(p);original.visual={...d,shapes:q.shapes};assert.equal(M.importProject({version:1,mode:p.mode,requirements:p.r,diagrams:original}).drawings.visual.parametric,true);
});
test('local OCR TSV groups recognised words, checks original image size and suggests room semantics without modifying measurements',()=>{
 const {p,d,f}=engineeringFixture();d.shapes=[{id:'room',type:'Room',label:'Unknown',...M.measuredRoom(p,{left:0,top:0,width:10,depth:10})}];
 const header='level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext';
 const tsv=[header,'1\t1\t0\t0\t0\t0\t0\t0\t1000\t1000\t-1\t','5\t1\t1\t1\t1\t1\t100\t100\t100\t30\t95\tMEETING','5\t1\t1\t1\t1\t2\t210\t100\t60\t30\t96\tROOM','5\t1\t1\t1\t2\t1\t600\t100\t120\t30\t88\t3000 mm','5\t1\t1\t1\t3\t1\t600\t400\t80\t40\t85\tCamera'].join('\n');
 const src=M.parseOcrTsv(tsv,1000,1000),before=JSON.stringify(d),labels=M.semanticOcr(src,{x:f.x,y:f.y,w:f.w,h:f.h},1000,1000,d);
 assert.equal(src[0].text,'MEETING ROOM');assert.equal(src[0].confidence,95.5);assert.equal(labels[0].roomId,'room');assert.equal(labels[0].use,'meeting');assert.equal(labels[1].kind,'Dimension text');assert.equal(labels[1].roomId,undefined);assert.equal(labels[2].kind,'Equipment label');assert.equal(JSON.stringify(d),before);
 assert.throws(()=>M.parseOcrTsv(tsv,800,1000),/size/);assert.throws(()=>M.parseOcrTsv(tsv.replace('5\t1\t1','5\t2\t1'),1000,1000),/single image/);
});
test('multi-floor routes use explicit adjacent approved risers, count vertical length and reject blocked, missing and overlapping floors',()=>{
 const {p,d,at,mark}=engineeringFixture({route3d:true,slack:10,clearance:.1});
 const floor=(id,label,elevation,nodes)=>({id,label,elevation,drawing:M.captureStorey({...d,nodes,links:[],shapes:[]})});
 const base={floors:[floor('g','Ground',0,[{id:'a',label:'Rack A',type:'Rack',...at(3,10),mountHeight:1}]),floor('m','First',3.5,[]),floor('t','Second',7,[{id:'b',label:'Switch B',type:'Switch',...at(17,10),mountHeight:1}])],risers:[{id:'r1',label:'West',from:'g',to:'m',x:7,y:10,approved:true},{id:'r2',label:'East',from:'m',to:'t',x:13,y:10,approved:true}],links:[{id:'l',style:'Fibre',from:{floor:'g',node:'a'},to:{floor:'t',node:'b'}}]};
 const before=JSON.stringify(base),a=M.buildingRoutes(p,base),r=a.routes[0];assert.equal(r.status,'Estimated');assert.ok(Math.abs(r.horizontal-14)<1e-7);assert.ok(Math.abs(r.vertical-10.4)<1e-7);assert.ok(Math.abs(r.allowance-26.84)<1e-7);assert.ok(r.path.some(v=>v.floor==='m'));assert.equal(JSON.stringify(base),before);assert.strictEqual(M.buildingRoutes(p,base),a);
 const bad=JSON.parse(before);bad.risers.pop();assert.equal(M.buildingRoutes(p,bad).routes[0].path,undefined);
 const blocked=JSON.parse(before);blocked.floors[1].drawing.shapes=[mark('wall','Wall',7,0,7,20)];assert.equal(M.buildingRoutes(p,blocked).routes[0].path,undefined);
 const obstacle=JSON.parse(before);obstacle.floors[1].drawing.shapes=[mark('o','Obstacle',9,0,11,20)];assert.equal(M.buildingRoutes(p,obstacle).routes[0].path,undefined);
 const improper=JSON.parse(before);improper.risers[0].to='t';assert.throws(()=>M.buildingSettings(improper),/adjacent/);improper.risers[0].to='m';improper.risers[0].approved=false;assert.throws(()=>M.buildingSettings(improper),/unapproved/);
 const overlap=JSON.parse(before);overlap.floors[1].elevation=2;assert.throws(()=>M.buildingSettings(overlap),/overlap/);
 const all=M.diagrams(p);all.visual.building=base;const round=M.importProject({version:1,mode:p.mode,requirements:p.r,diagrams:all});assert.equal(round.drawings.visual.building.floors.length,3);assert.equal(M.buildingRoutes(p,round.drawings.visual.building).routes[0].status,'Estimated');
});

test('parametric BIM openings follow hosts, reject overlaps and retain valid room boundary schedules',()=>{
 const {p,d,mark,at}=engineeringFixture();
 const wall={...mark('w','Wall',10,0,10,20),height:2.8,wallThickness:.2,bim:{material:'brick',base:0}};
 const door={...mark('door','Door',10,0,10,1),bim:{host:'w',offset:2,width:.9,height:2.1,sill:0}};
 const window={...mark('win','Window',10,0,10,1),bim:{host:'w',offset:4,width:1.2,height:1,sill:.9}};
 d.shapes=[wall,door,window,{id:'room',type:'Room',label:'Office',...M.measuredRoom(p,{left:0,top:0,width:10,depth:20})}];
 M.reconcileBim(p,d);assert.equal(door.y1,at(10,2).y);assert.equal(door.y2,at(10,2.9).y);
 assert.equal(M.bimRoomSchedule(p,d)[0].sides.find(s=>s.side==='East').covered,1);
 wall.x1=wall.x2=at(11,0).x;M.reconcileBim(p,d);assert.equal(door.x1,wall.x1);assert.equal(window.x2,wall.x2);
 window.bim.offset=2;assert.throws(()=>M.reconcileBim(p,d),/overlap/);window.bim.offset=4;
 wall.height=1;assert.throws(()=>M.reconcileBim(p,d),/fit/);wall.height=2.8;
 const all=M.diagrams(p);all.visual=d;const round=M.importProject({version:1,mode:p.mode,requirements:p.r,diagrams:all});
 assert.equal(round.drawings.visual.shapes.find(s=>s.id==='door').bim.host,'w');
 assert.equal(round.drawings.visual.shapes.find(s=>s.id==='w').bim.material,'brick');
 ctx.TextEncoder=TextEncoder;ctx.atob=atob;vm.runInContext(read('assets/store/solution-export.js'),ctx);const ifc=ctx.SriRangaPlanExport.ifc(p,d);assert.match(ifc,/IFCOPENINGELEMENT/);assert.match(ifc,/IFCRELVOIDSELEMENT/);assert.match(ifc,/IFCMATERIAL/);
 d.shapes=d.shapes.filter(s=>s.id!=='w');assert.throws(()=>M.reconcileBim(p,d),/parent wall/);
});
test('building RF includes slab loss, cross-floor servers and overlapping-channel interference',()=>{
 const {p,d,at}=engineeringFixture({frequency:5180,activity:100});
 const floor=(id,elevation,nodes,slabLoss)=>({id,label:id,elevation,slabLoss,drawing:M.captureStorey({...d,nodes,links:[]})});
 const ap={id:'ap',type:'Access point',label:'AP',...at(10,10),mountHeight:2.5,rfFrequency:5180};
 const value={floors:[floor('ground',0,[ap],0),floor('upper',3.5,[],0)],risers:[],links:[]};
 const a=M.buildingRf(p,value,'upper','5');assert.equal(a.aps,1);assert.equal(a.crossFloor,100);
 value.floors[1].slabLoss=40;const b=M.buildingRf(p,value,'upper','5');
 assert.ok(Math.abs(a.cells[0].signal-b.cells[0].signal-40)<1e-6);assert.equal(M.buildingRf(p,value,'upper','6').coverage,null);
 value.floors[1].slabLoss=0;value.floors[1].drawing.nodes=[{...ap,id:'ap2'}];const same=M.buildingRf(p,value,'upper','5');
 value.floors[0].drawing.nodes[0].rfFrequency=5500;const separated=M.buildingRf(p,value,'upper','5');
 assert.ok(same.cells.some((c,i)=>c.sinr<separated.cells[i].sinr));
});
test('3D collision review respects elevated obstacles, identifies entry points and exempts only matching approved slab risers',()=>{
 const {p,d,mark}=engineeringFixture({clearance:.1,route3d:true});
 const floor=(id,elevation,shapes)=>({id,label:id,elevation,drawing:M.captureStorey({...d,nodes:[],links:[],shapes})});
 const box={...mark('ob','Obstacle',8,8,12,12),height:.5,bim:{material:'metal',base:1.5}};
 const value={floors:[floor('g',0,[box]),floor('u',3.5,[])],risers:[],links:[]};
 const paths=[{id:'clear',path:[{x:1,y:10,z:1},{x:19,y:10,z:1}]},{id:'hit',path:[{x:1,y:10,z:1.8},{x:19,y:10,z:1.8}]},{id:'slab',path:[{x:4,y:5,z:2.7},{x:4,y:5,z:6.2}]},{id:'missing'}];
 const a=M.buildingClashes(p,value,paths);assert.equal(a.checked,3);assert.equal(a.unresolved,1);
 assert.equal(a.findings.some(x=>x.route==='clear'),false);const hit=a.findings.find(x=>x.route==='hit');assert.ok(hit&&Math.abs(hit.point.x-7.9)<1e-6);
 assert.ok(a.findings.some(x=>x.route==='slab'&&x.kind==='Slab intersection'));
 value.risers=[{id:'r',label:'Riser',from:'g',to:'u',x:4,y:5,approved:true}];
 const tray=d.engineering.trayHeight;paths[2].path=[{x:4,y:5,z:tray},{x:4,y:5,z:3.5+tray}];
 assert.equal(M.buildingClashes(p,value,paths).findings.some(x=>x.route==='slab'),false);
 paths[2].path[1].x=4.1;assert.ok(M.buildingClashes(p,value,paths).findings.some(x=>x.route==='slab'));
});

test('coordination solids validate rotated footprint, report intersections, check actual cable path and assigned tray fill',()=>{
 const {p,d,at}=engineeringFixture({clearance:.1,route3d:true});
 const floor=(id,elevation)=>({id,label:id,elevation,drawing:M.captureStorey({...d,nodes:[{id:'a',type:'Switch',label:id,...at(3,10),mountHeight:1}],links:[],shapes:[]})});
 const service={id:'svc',floor:'g',label:'HVAC duct',kind:'HVAC duct',x:10,y:10,base:1.5,length:4,width:1,height:.6,angle:45,rfLoss:10};
 const tray={id:'tray',floor:'g',label:'Tray A',x1:5,y1:10,x2:15,y2:10,base:1.8,widthMm:100,depthMm:50,fillLimit:40,links:['wire']};
 const value={floors:[floor('g',0),floor('u',3.5)],risers:[],links:[{id:'wire',from:{floor:'g',node:'a'},to:{floor:'u',node:'a'},style:'Cable',diameterMm:10,bendMm:50,count:30}],coordination:{solids:[service],trays:[tray]}};
 const path=[{id:'wire',path:[{x:5,y:10,z:1.82},{x:15,y:10,z:1.82},{x:15,y:12,z:1.82}]}],a=M.coordinationAnalysis(p,value,path);
 assert.equal(a.total,1);assert.equal(a.findings[0].kind,'Service / containment overlap');assert.ok(a.trays[0].over);assert.ok(Math.abs(a.trays[0].fill-Math.PI*100/4*30/5000*100)<1e-8);assert.ok(a.trays[0].assigned[0].inside>9.9);assert.ok(a.bends[0].feasible);
 assert.ok(M.buildingClashes(p,value,path).findings.some(r=>r.object==='HVAC duct'));
 assert.equal(M.coordinationAnalysis(p,value,[{id:'wire'}]).trays[0].assigned[0].unresolved,true);
 const out=JSON.parse(JSON.stringify(value));out.coordination.solids[0].x=.1;assert.throws(()=>M.coordinationPrisms(p,M.buildingSettings(out)),/measured floor/);
 out.coordination.solids[0].x=10;out.coordination.trays[0].links=['missing'];assert.throws(()=>M.buildingSettings(out),/assignments/);
 const v=M.diagrams(p);v.visual.building=value;const round=M.importProject({version:1,mode:p.mode,requirements:p.r,diagrams:v});assert.equal(round.drawings.visual.building.coordination.solids[0].angle,45);assert.equal(round.drawings.visual.building.links[0].count,30);
});
test('bend radius uses shared tangent budget, not independent per-corner length checks',()=>{
 const path=[{x:0,y:0,z:1},{x:1,y:0,z:1},{x:1,y:.15,z:1},{x:2,y:.15,z:1}];
 const a=M.bendReview(path,100);assert.equal(a.bends.length,2);assert.deepEqual(Array.from(a.failed),[1]);assert.equal(a.feasible,false);
 assert.equal(M.bendReview(path,60).feasible,true);assert.equal(M.bendReview([path[0],path[0],path[1]],100).bends.length,0);
});
test('bounded RF alternative paths preserve direct baseline and model a real specular reflection around an absorber',()=>{
 const a={x:2,y:2,z:1.5,floor:'g',freq:5180,eirp:20},p={x:8,y:2,z:1.5},v=M.engineeringSettings();
 const absorber={floor:'g',id:'block',type:'wall',x:5,y:2,cs:0,sn:1,w:1,d:.1,z1:0,z2:3,loss:40};
 const reflector={floor:'g',id:'reflect',type:'wall',x:5,y:5,cs:1,sn:0,w:10,d:.1,z1:0,z2:3,loss:10};
 const direct=M.rfPathStudy(a,p,[absorber,reflector],v,false),advanced=M.rfPathStudy(a,p,[absorber,reflector],v,true);
 assert.equal(direct.method,'direct');assert.ok(advanced.signal>direct.signal);assert.equal(advanced.direct,direct.signal);assert.notEqual(advanced.method,'direct');
 const transparent=M.rfPathStudy(a,p,[],v,true);assert.equal(transparent.method,'direct');
 const edge=M.rfPathStudy(a,p,[absorber],v,true);assert.equal(edge.method,'diffraction');
});
test('whole-building IFC geometry roundtrip retains common coordinate origin, levels, materials, openings and service envelopes',()=>{
 const {p,d,mark,at}=engineeringFixture({route3d:true});const wall={...mark('w','Wall',5,2,5,12),label:'Brick wall',height:2.8,wallThickness:.15,bim:{material:'brick',base:0}};
 const door={...mark('o','Door',5,4,5,5),label:'Door',bim:{host:'w',offset:2,width:.9,height:2.1,sill:0}};
 const upper={...mark('up','Obstacle',10,8,12,10),label:'Elevated',height:.4,bim:{material:'metal',base:1.6}};
 const lower={...d,nodes:[],links:[],shapes:[wall,door]},higher={...d,nodes:[],links:[],shapes:[upper]};M.reconcileBim(p,lower);
 const value={floors:[{id:'g',label:'Ground',elevation:0,slabThickness:.25,drawing:M.captureStorey(lower)},{id:'u',label:'First',elevation:3.5,drawing:M.captureStorey(higher)}],risers:[],links:[],coordination:{solids:[{id:'svc',floor:'u',label:'Duct',kind:'HVAC duct',x:8,y:9,base:2,length:2,width:.4,height:.3,angle:30,rfLoss:0}],trays:[]}};
 ctx.TextEncoder=TextEncoder;ctx.atob=atob;vm.runInContext(read('assets/store/solution-export.js'),ctx);const ifc=ctx.SriRangaPlanExport.ifc(p,{...lower,building:value},{building:true});
 assert.equal((ifc.match(/IFCBUILDINGSTOREY\(/g)||[]).length,2);assert.match(ifc,/IFCSLAB/);assert.match(ifc,/SRS_SERVICE:HVAC duct/);
 const parsed=M.parseIfc(ifc,{multiStorey:true}),review=M.placeBuildingIfc(p,parsed,{originX:0,originY:0}),b=review.building;
 assert.equal(b.floors.length,2);assert.equal(b.floors[1].elevation,3.5);assert.ok(Math.abs(b.floors[0].slabThickness-.25)<1e-6);
 const shapes=b.floors[0].drawing.shapes,w=shapes.find(x=>x.type==='Wall'),o=shapes.find(x=>x.type==='Door');
 assert.equal(w.bim.material,'brick');assert.ok(w.proposed);assert.equal(o.bim.host,w.id);assert.ok(Math.abs(o.bim.width-.9)<1e-6);assert.ok(Math.abs(w.x1-at(5,2).x)<1e-5);
 assert.ok(Math.abs(b.floors[1].drawing.shapes.find(x=>x.type==='Obstacle').bim.base-1.6)<1e-6);
 assert.equal(b.coordination.solids[0].kind,'HVAC duct');assert.ok(Math.abs(b.coordination.solids[0].angle-30)<.001);
 assert.equal(b.links.length,0);assert.equal(b.risers.length,0);assert.throws(()=>M.placeBuildingIfc(p,parsed,{originX:100,originY:0}),/footprint/);
});

test('coordination clearance distinguishes exact surface separation from hard overlaps and round-trips user settings',()=>{
 const {p,d}=engineeringFixture({route3d:true});const floor={id:'g',label:'Ground',elevation:0,drawing:M.captureStorey({...d,nodes:[],links:[],shapes:[]})};
 const part=(id,x,y,base,angle=0)=>({id,floor:'g',label:id,kind:'HVAC duct',x,y,base,length:2,width:1,height:.5,angle,rfLoss:0});
 const a=part('a',5,5,1),b=part('b',7.2,5,1),value={floors:[floor],risers:[],links:[],coordination:{solids:[a,b],trays:[],clearanceMm:250}};
 let result=M.coordinationAnalysis(p,value,[]);assert.equal(result.hard,0);assert.equal(result.clearance,1);assert.ok(Math.abs(result.findings[0].clearanceMm-200)<1e-6);
 value.coordination.solids[1].base=1.6;result=M.coordinationAnalysis(p,value,[]);assert.ok(Math.abs(result.findings[0].clearanceMm-Math.hypot(200,100))<1e-6);
 value.coordination.solids[1].x=6.9;value.coordination.solids[1].base=1;result=M.coordinationAnalysis(p,value,[]);assert.equal(result.hard,1);assert.equal(result.clearance,0);
 value.coordination.solids[1].x=8;value.coordination.solids[1].angle=45;assert.equal(M.coordinationAnalysis(p,value,[]).total,0);
 assert.equal(M.buildingSettings(value).coordination.clearanceMm,250);value.coordination.clearanceMm=-1;assert.throws(()=>M.buildingSettings(value),/clearanceMm/);
});

test('tray assignment previews follow longitudinal route overlap and available capacity without mutating the original',()=>{
 const {p,d,at}=engineeringFixture({route3d:true});const floor=(id,elevation)=>({id,label:id,elevation,drawing:M.captureStorey({...d,nodes:['fit','over','cross','missing'].map((n,i)=>({id:n,type:'Switch',label:n,...at(3+i,10),mountHeight:1})),links:[],shapes:[]})});
 const wire=(id,count)=>({id,from:{floor:'g',node:id},to:{floor:'u',node:id},style:'Cable',diameterMm:10,count,bendMm:50});
 const tray={id:'t',floor:'g',label:'T',x1:5,y1:10,x2:15,y2:10,base:1.8,widthMm:100,depthMm:50,fillLimit:40,links:[]};
 const value={floors:[floor('g',0),floor('u',3.5)],risers:[],links:[wire('fit',10),wire('over',30),wire('cross',1),wire('missing',1)],coordination:{solids:[],trays:[tray]}};
 const path=[{x:5,y:10,z:1.82},{x:15,y:10,z:1.82}],cross=[{x:10,y:8,z:1.82},{x:10,y:12,z:1.82}];
 const res=M.suggestTrayAssignments(p,value,[{id:'fit',from:'A',to:'B',path},{id:'over',from:'C',to:'D',path},{id:'cross',path:cross},{id:'missing'}]);
 assert.equal(res.proposals.length,2);assert.equal(res.proposals[0].fits,true);assert.equal(res.proposals[1].fits,false);assert.ok(res.proposals[0].inside>9.99);assert.deepEqual(Array.from(res.unresolved),['missing']);assert.equal(tray.links.length,0);
});

function connectedTrayFixture(){
 const {p,d,at}=engineeringFixture({route3d:true,ceilingHeight:3,trayHeight:2.5,clearance:.05});
 const floor=(id,elevation)=>({id,label:id,elevation,drawing:M.captureStorey({...d,nodes:[{id:'a',type:'Switch',label:'A',...at(3,10),mountHeight:1},{id:'b',type:'Switch',label:'B',...at(17,10),mountHeight:1}],shapes:[],links:[]})});
 const tray=(id,floor,x1,x2)=>({id,floor,label:id,x1,y1:10,x2,y2:10,base:2.475,widthMm:100,depthMm:50,fillLimit:40,links:[]});
 const wire={id:'wire',from:{floor:'g',node:'a'},to:{floor:'u',node:'b'},style:'Cable',diameterMm:10,count:10,bendMm:50,routeMode:'tray',maxLeadM:2};
 return {p,value:{floors:[floor('g',0),floor('u',3.5)],risers:[{id:'r',label:'Approved shaft',from:'g',to:'u',x:12,y:10,approved:true}],links:[wire],coordination:{solids:[],trays:[tray('g1','g',3,8),tray('g2','g',8,12),tray('u1','u',12,17)]}}};
}
test('connected tray routing follows coincident ends and approved risers, reserves capacity, and exports real path',()=>{
 const {p,value}=connectedTrayFixture(),before=JSON.stringify(value),a=M.buildingRoutes(p,value),r=a.routes[0];
 assert.equal(r.routeMode,'tray');assert.ok(r.path,r.status);assert.deepEqual(Array.from(r.trayIds),['g1','g2','u1']);assert.deepEqual(Array.from(r.risers),['r']);assert.ok(Math.abs(r.horizontal-14)<1e-6);assert.ok(Math.abs(r.vertical-6.5)<1e-6);
 assert.equal(M.buildingClashes(p,value).total,0);assert.equal(M.coordinationAnalysis(p,value).trays.every(t=>t.assigned.length===1&&t.assigned[0].automatic&&t.assigned[0].inside>0),true);assert.equal(M.suggestTrayAssignments(p,value).proposals.length,0);
 assert.equal(JSON.stringify(value),before);
 const all=M.diagrams(p);all.visual.building=value;const saved=M.importProject({version:1,mode:p.mode,requirements:p.r,diagrams:all});assert.equal(saved.drawings.visual.building.links[0].routeMode,'tray');assert.equal(saved.drawings.visual.building.links[0].maxLeadM,2);
 ctx.TextEncoder=TextEncoder;ctx.atob=atob;vm.runInContext(read('assets/store/solution-export.js'),ctx);assert.match(ctx.SriRangaPlanExport.ifc(p,all.visual,{building:true}),/IFCCABLESEGMENT|SRS_CABLE|Cable/);
});
test('tray network rejects disconnected or crossing geometry, misaligned riser heights, blocked envelopes, full trays and excessive bends without falling back',()=>{
 const {p,value}=connectedTrayFixture(),clone=()=>JSON.parse(JSON.stringify(value)),cases=[];
 let v=clone();v.coordination.trays[1].x1=8.1;cases.push(v);
 v=clone();v.coordination.trays[1].x1=7;cases.push(v);
 v=clone();v.coordination.trays[2].base=2.4;cases.push(v);
 v=clone();v.risers=[];cases.push(v);
 v=clone();v.coordination.trays[1].fillLimit=1;cases.push(v);
 v=clone();v.links[0].maxLeadM=1;cases.push(v);
 v=clone();v.links[0].bendMm=2000;cases.push(v);
 v=clone();v.coordination.solids=[{id:'block',floor:'g',kind:'HVAC duct',label:'Duct',x:10,y:10,base:2.4,length:1,width:1,height:.2,angle:0,rfLoss:0}];cases.push(v);
 for(const testValue of cases){const r=M.buildingRoutes(p,testValue).routes[0];assert.equal(r.path,undefined,JSON.stringify(testValue));assert.equal(r.routeMode,'tray');}
 v=clone();delete v.links[0].routeMode;delete v.links[0].maxLeadM;assert.ok(M.buildingRoutes(p,v).routes[0].path);
 v=clone();v.links[0].maxLeadM=31;assert.throws(()=>M.buildingSettings(v),/access lead/);
});
test('automatic tray capacity reservations are deterministic and do not double-count a manual assignment',()=>{
 const {p,value}=connectedTrayFixture();
 for(const floor of value.floors)floor.drawing.nodes.push(...floor.drawing.nodes.map(n=>({...n,id:n.id+'2'})));
 const first=value.links[0],second={...first,id:'second',from:{floor:'g',node:'a2'},to:{floor:'u',node:'b2'},count:20};
 assert.ok(M.buildingRoutes(p,{...value,links:[second]}).routes[0].path);
 value.links.push(second);
 let a=M.buildingRoutes(p,value);assert.ok(a.routes[0].path);assert.equal(a.routes[1].path,undefined);
 a=M.buildingRoutes(p,{...value,links:[second,first]});assert.ok(a.routes[0].path);assert.equal(a.routes[1].path,undefined);
 value.coordination.trays[0].links=['wire'];
 const t=M.coordinationAnalysis(p,value).trays[0];assert.equal(t.assigned.length,1);assert.ok(Math.abs(t.area-Math.PI*25*10)<1e-7);
});

test('parametric fittings derive tangent arcs, distinguish elbows, tees and reducers, and expose project conflicts',()=>{
 const {p,value}=connectedTrayFixture(),t=value.coordination.trays;
 t[1].x2=8;t[1].y2=14;
 const fitting={id:'fit1',label:'90 degree elbow',kind:'Elbow',trays:['g1','g2'],radiusMm:300,lengthMm:150};value.coordination.fittings=[fitting];
 let review=M.fittingReview(p,value,[]).rows[0];assert.equal(review.valid,true,review.issues.join(';'));assert.ok(Math.abs(review.pairs[0].turn-90)<1e-6);assert.ok(Math.abs(review.pairs[0].tangentM-.3)<1e-6);assert.equal(review.paths[0].length,17);assert.ok(Math.abs(review.paths[0][0].x-7.7)<1e-6);assert.ok(Math.abs(review.paths[0].at(-1).y-10.3)<1e-6);
 t[1].base=2.4;assert.match(M.fittingReview(p,value,[]).rows[0].issues.join(' '),/same-storey/);t[1].base=2.475;
 value.coordination.solids=[{id:'block',floor:'g',kind:'HVAC duct',label:'Duct',x:7.8,y:10.15,base:2.4,length:.1,width:.1,height:.2,angle:0,rfLoss:0}];assert.match(M.fittingReview(p,value,[]).rows[0].issues.join(' '),/clearance/);value.coordination.solids=[];
 t.push({...t[0],id:'g3',label:'g3',x1:8,x2:12});fitting.kind='Tee';fitting.trays.push('g3');review=M.fittingReview(p,value,[]).rows[0];assert.equal(review.valid,true,review.issues.join(';'));assert.equal(review.pairs.length,3);
 fitting.kind='Reducer';fitting.trays=['g1','g3'];t.at(-1).widthMm=150;assert.equal(M.fittingReview(p,value,[]).rows[0].valid,true);fitting.kind='Coupler';assert.match(M.fittingReview(p,value,[]).rows[0].issues.join(' '),/reducer/);
 fitting.trays=['g1','missing'];assert.throws(()=>M.buildingSettings(value),/existing tray/);
});

test('optional fitting policy preserves prior routing and rejects missing or invalid same-floor junctions',()=>{
 const {p,value}=connectedTrayFixture();assert.ok(M.buildingRoutes(p,value).routes[0].path);
 value.coordination.requireFittings=true;assert.equal(M.buildingRoutes(p,value).routes[0].path,undefined);
 value.coordination.fittings=[{id:'fit1',label:'Coupler',kind:'Coupler',trays:['g1','g2'],radiusMm:150,lengthMm:150}];let a=M.buildingRoutes(p,value);assert.ok(a.routes[0].path,a.routes[0].status);assert.deepEqual(Array.from(M.fittingReview(p,value).routes[0].matched),['Coupler']);
 value.coordination.fittings[0].kind='Elbow';assert.equal(M.buildingRoutes(p,value).routes[0].path,undefined);
 delete value.coordination.requireFittings;assert.ok(M.buildingRoutes(p,value).routes[0].path);
});

test('segregation classifies power and shared compartments, enforces data capacity and measured separation when configured',()=>{
 const {p,value}=connectedTrayFixture(),t=value.coordination.trays;
 t[0].use='power';t[0].links=['wire'];assert.equal(M.buildingRoutes(p,value).routes[0].path,undefined);assert.match(M.segregationReview(p,value).rows.map(r=>r.detail).join(' '),/power-only/);
 t[0].use='shared';t[0].links=[];t[0].dataWidthMm=80;t[0].dividerConfirmed=false;assert.equal(M.buildingRoutes(p,value).routes[0].path,undefined);
 t[0].dividerConfirmed=true;t[0].dataWidthMm=20;assert.equal(M.buildingRoutes(p,value).routes[0].path,undefined);t[0].dataWidthMm=80;assert.ok(M.buildingRoutes(p,value).routes[0].path);
 assert.equal(M.coordinationAnalysis(p,value).trays[0].capacity,4000);
 for(const tray of t)tray.use='data';delete t[0].dataWidthMm;delete t[0].dividerConfirmed;
 t.push({...t[0],id:'power',label:'Power',use:'power',y1:10.2,y2:10.2,links:[]});value.coordination.segregationMm=200;
 let r=M.segregationReview(p,value);assert.ok(r.rows.some(v=>Math.abs(v.gapMm-100)<1e-6));assert.equal(M.buildingRoutes(p,value).routes[0].path,undefined);
 value.coordination.segregationMm=50;assert.ok(M.buildingRoutes(p,value).routes[0].path);assert.equal(M.segregationReview(p,value).rows.filter(v=>v.kind==='Separation review').length,0);
});

test('rack elevation validates referenced markers, U overlaps, depth, power and reserve and round-trips saved projects',()=>{
 const {p,value}=connectedTrayFixture();value.floors[0].drawing.nodes[0].type='Rack';
 const rack={id:'rack1',floor:'g',node:'a',label:'Rack A',capacityU:12,depthMm:600,maxKg:50,maxW:500,reserveU:9,items:[{id:'eq1',kind:'Switch',label:'Switch',startU:2,units:2,depthMm:500,kg:10,watts:300},{id:'eq2',kind:'UPS',label:'UPS',startU:3,units:2,depthMm:700,kg:45,watts:300}]};value.coordination.racks=[rack];
 let r=M.rackReview(rack);assert.equal(r.used,3);assert.equal(r.free,9);assert.equal(r.kg,55);assert.equal(r.watts,600);assert.equal(r.slots[2].length,2);assert.ok(r.items.every(i=>i.issues.some(s=>s.includes('Overlaps'))));assert.match(r.items[1].issues.join(' '),/depth/);assert.equal(r.issues.length,2);
 rack.items[1].startU=4;assert.match(M.rackReview(rack).issues.join(' '),/reserve/);rack.items[1].startU=12;assert.match(M.rackReview(rack).items[1].issues.join(' '),/capacity/);
 const all=M.diagrams(p);all.visual.building=value;const round=M.importProject({version:1,mode:p.mode,requirements:p.r,diagrams:all});assert.equal(round.drawings.visual.building.coordination.racks[0].items[1].startU,12);
 rack.node='b';assert.throws(()=>M.buildingSettings(value),/Rack component/);
});

test('installation screening uses entered per-cable directional limits, and exports all optional schedules',()=>{
 const {p,value}=connectedTrayFixture();const wire=value.links[0],pull={kgM:.1,friction:.2,startN:10,limitN:50,sidewallLimit:200};wire.pull=pull;
 const path=[{x:0,y:0,z:0},{x:10,y:0,z:0},{x:10,y:0,z:2}],paths=[{id:wire.id,from:'A',to:'B',path}];let r=M.pullingReview(p,value,paths)[0];assert.ok(Math.abs(r.forward.peakN-((10+.1*9.80665*.2*10)*Math.exp(.2*Math.PI/2)+.1*9.80665*2))<1e-8);assert.equal(r.forward.bends,1);assert.equal(r.forward.within,false);assert.equal(r.count,10);
 assert.equal(M.pullingReview(p,value,[{id:wire.id}])[0].status,'Route unresolved');delete wire.pull;assert.match(M.pullingReview(p,value,paths)[0].status,/not entered/);wire.pull=pull;
 value.coordination.fittings=[{id:'fit1',label:'Coupler',kind:'Coupler',trays:['g1','g2'],radiusMm:150,lengthMm:150}];value.coordination.segregationMm=100;value.floors[0].drawing.nodes[0].type='Rack';value.coordination.racks=[{id:'rack1',floor:'g',node:'a',label:'Rack A',capacityU:12,depthMm:600,maxKg:50,maxW:500,reserveU:4,items:[]}];
 ctx.TextEncoder=TextEncoder;ctx.atob=atob;vm.runInContext(read('assets/store/solution-export.js'),ctx);const d=M.diagrams(p);d.visual.building=value;const report=ctx.SriRangaPlanExport.report(p,d,'');const headers=Array.from(report.rows.map(r=>r[0]));for(const name of ['Parametric tray fitting schedule','Data and power segregation','Rack elevation & equipment schedule','Installation feasibility screening'])assert.ok(headers.includes(name),name);
 const copy=M.importProject({version:1,mode:p.mode,requirements:p.r,diagrams:d});assert.equal(copy.drawings.visual.building.links[0].pull.limitN,50);wire.pull.limitN=-1;assert.throws(()=>M.buildingSettings(value),/limitN/);
});

function rackSystemsFixture(){
 const {p,value}=connectedTrayFixture();value.floors[0].drawing.nodes[0].type='Rack';value.floors[1].drawing.nodes[1].type='Access point';
 const item=(id,kind,startU,watts)=>({id,kind,label:id,startU,units:1,depthMm:300,kg:4,watts});
 value.coordination.racks=[{id:'rack1',floor:'g',node:'a',label:'Rack A',capacityU:24,depthMm:600,maxKg:200,maxW:1000,reserveU:4,items:[item('sw1','Switch',1,40),item('pp1','Patch panel',2,0),item('pdu1','PDU',3,2),item('ups1','UPS',4,10),item('srv1','Server',5,100)]}];
 const rk=id=>'rack/rack1/'+id,profile=(id,target,extra={})=>({id,target,copper:4,fibre:2,poePorts:0,portW:0,budgetW:0,efficiency:90,demandW:0,inputPort:0,...extra});
 const link=(id,p1,port1,p2,port2)=>({id,label:id,from:{profile:p1,port:port1},to:{profile:p2,port:port2},lengthM:10});
 value.systems={profiles:[profile('ps',rk('sw1'),{poePorts:2,portW:30,budgetW:60,efficiency:80}),profile('patch',rk('pp1')),profile('pd','node/u/b',{copper:1,demandW:20,inputPort:1})],connections:[link('patch1','ps','C1','patch','C1'),link('patch2','patch','B1','pd','C1')],feeds:[{id:'feed1',label:'Feed 1',pdu:rk('pdu1'),ups:rk('ups1'),devices:[rk('sw1'),rk('srv1')],volts:230,maxA:2,maxW:300,maxVA:300,pf:.8,reservePct:20}],ups:[{target:rk('ups1'),ratedW:500,ratedVA:600,usableWh:200,efficiency:90,targetMin:30}],thermal:[{rack:'rack1',ambientC:24,maxOutletC:35,airflowM3h:100,coolingW:300,reservePct:20}]};
 return {p,value};
}
test('port-to-port passive continuity, PoE, PDU, UPS and thermal estimates use entered ratings and survive JSON and report export',()=>{
 const {p,value}=rackSystemsFixture(),before=JSON.stringify(value),r=M.rackSystemsReview(value),near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' vs '+b);
 assert.equal(r.demands[0].source,'ps');assert.equal(r.demands[0].sourcePort,'C1');assert.equal(r.sources[0].used,1);assert.equal(r.profiles[1].used,2);
 near(r.sources[0].requestedW,20);near(r.sources[0].extraACW,25);near(r.feeds[0].loadW,167);near(r.feeds[0].plannedW,200.4);near(r.feeds[0].va,250.5);near(r.feeds[0].currentA,250.5/230);near(r.ups[0].runtimeMin,180/200.4*60);
 near(r.racks[0].heatW,157);near(r.racks[0].loadW,177);near(r.racks[0].plannedHeatW,188.4);near(r.racks[0].outletC,24+188.4/(1.2*1005*100/3600));assert.equal(r.racks[0].issues.length,0);assert.equal(r.unassigned.length,0);
 assert.equal(JSON.stringify(value),before);
 const d=M.diagrams(p);d.visual.building=value;const imported=M.importProject({version:1,mode:p.mode,requirements:p.r,diagrams:d});assert.deepEqual(JSON.parse(JSON.stringify(imported.drawings.visual.building.systems)),value.systems);
 ctx.TextEncoder=TextEncoder;ctx.atob=atob;vm.runInContext(read('assets/store/solution-export.js'),ctx);const rows=ctx.SriRangaPlanExport.report(p,d,'').rows;
 for(const name of ['Rack port-to-port schedule','PoE budget and passive path review','Rack power distribution','UPS runtime screening','Rack thermal screening'])assert.ok(rows.some(r=>r[0]===name),name);
});
test('systems reject duplicate and incompatible ports and feeds; screen overloads and unresolved paths; prune only deleted parents',()=>{
 const {value}=rackSystemsFixture(),s=value.systems;
 s.connections.push({...s.connections[0],id:'dup'});assert.throws(()=>M.buildingSettings(value),/already has a connection/);s.connections.pop();
 s.connections[0].to.port='F1';assert.throws(()=>M.buildingSettings(value),/compatible/);s.connections[0].to.port='C1';
 s.feeds[0].devices.push(s.feeds[0].devices[0]);assert.throws(()=>M.buildingSettings(value),/one feed only/);s.feeds[0].devices.pop();
 s.profiles[0].portW=10;s.profiles[0].budgetW=15;s.feeds[0].maxVA=100;s.ups[0].ratedVA=100;s.thermal[0].coolingW=100;s.thermal[0].airflowM3h=10;
 let r=M.rackSystemsReview(value);assert.equal(r.sources[0].issues.length,2);assert.equal(r.demands[0].issues.length,2);assert.match(r.feeds[0].issues.join(' '),/VA/);assert.equal(r.ups[0].runtimeMin,null);assert.match(r.racks[0].issues.join(' '),/cooling allocation/);assert.match(r.racks[0].issues.join(' '),/outlet temperature/);
 s.connections.pop();r=M.rackSystemsReview(value);assert.equal(r.demands[0].source,null);assert.equal(r.sources[0].requestedW,0);assert.match(r.feeds[0].issues.join(' '),/unresolved/);
 value.coordination.racks[0].items.splice(1,1);assert.throws(()=>M.buildingSettings(value),/existing equipment/);M.pruneSystems(value);assert.equal(s.connections.length,0);assert.equal(s.profiles.length,2);assert.doesNotThrow(()=>M.buildingSettings(value));
});
test('3D movement preserves object size, identity, schedules and original snapshots; rejects invalid spatial limits',()=>{
 const {p,value}=rackSystemsFixture(),before=JSON.stringify(value);const objects=M.modelObjects(p,value);assert.ok(objects.some(o=>o.key==='node/g/a'));assert.ok(objects.some(o=>o.key==='tray/g1'));
 const moved=M.moveModelObject(p,value,'tray/g1',{x:6,y:11,z:2.475,angle:90}),t=moved.coordination.trays[0];assert.ok(Math.abs(t.x1-6)<1e-9);assert.equal(t.y1,8.5);assert.equal(t.y2,13.5);assert.equal(t.widthMm,100);assert.equal(moved.systems.connections.length,2);assert.equal(M.buildingRoutes(p,moved).routes[0].path,undefined);
 const n=M.moveModelObject(p,value,'node/g/a',{x:4,y:10,z:1.2,angle:0});const o=M.modelObjects(p,n).find(o=>o.key==='node/g/a');assert.ok(Math.abs(o.x-4)<1e-9);assert.equal(o.z,1.2);assert.equal(n.coordination.racks[0].node,'a');assert.equal(JSON.stringify(value),before);
 assert.throws(()=>M.moveModelObject(p,value,'tray/g1',{x:-1,y:10,z:2,angle:0}),/valid position/);assert.throws(()=>M.moveModelObject(p,value,'node/g/a',{x:4,y:10,z:9,angle:0}),/ceiling/);
});

test('allocation reserves compatible free ports and complete passive pairs without modifying the plan',()=>{
 const {value}=rackSystemsFixture(),s=value.systems;s.connections=[];
 const snapshot=JSON.stringify(value),a=M.suggestPortAllocation(value,{source:'ps',panel:'patch',kind:'poe',targets:['pd']});
 assert.equal(JSON.stringify(value),snapshot);assert.equal(a.rows.length,1);assert.equal(a.links.length,2);assert.equal(a.remainingW,40);
 assert.equal(a.links[0].from.port,'C1');assert.equal(a.links[0].to.port,'C1');assert.equal(a.links[1].from.port,'B1');assert.equal(a.links[1].to.port,'C1');
 s.connections=a.links.map((o,i)=>({...o,id:'a'+i}));assert.doesNotThrow(()=>M.buildingSettings(value));assert.equal(M.rackSystemsReview(value).demands[0].source,'ps');
 assert.equal(M.suggestPortAllocation(value,{source:'ps',kind:'poe',targets:['pd']}).links.length,0);
 s.connections=[];s.profiles[0].portW=10;assert.equal(M.suggestPortAllocation(value,{source:'ps',kind:'poe',targets:['pd']}).links.length,0);
 s.profiles.push({...s.profiles[1],id:'server',target:'rack/rack1/srv1'});
 const data=M.suggestPortAllocation(value,{source:'ps',kind:'copper',targets:['server']});assert.equal(data.links[0].from.port,'C3');
 const fibre=M.suggestPortAllocation(value,{source:'ps',panel:'patch',kind:'fibre',targets:['server']});assert.equal(fibre.links[0].from.port,'F1');assert.equal(fibre.links[1].from.port,'R1');
});
test('A/B feed outage review models full surviving demand, shared UPS failure and legacy compatibility',()=>{
 const {p,value}=rackSystemsFixture(),s=value.systems,rack=value.coordination.racks[0],rk=id=>'rack/rack1/'+id;
 rack.items.push({...rack.items[2],id:'pdu2',label:'PDU B',startU:6},{...rack.items[3],id:'ups2',label:'UPS B',startU:7});
 s.feeds.push({...s.feeds[0],id:'feedB',label:'Feed B',pdu:rk('pdu2'),ups:rk('ups2'),devices:[]});
 s.ups.push({...s.ups[0],target:rk('ups2')});
 s.redundancy=[{target:rk('srv1'),primary:'feed1',secondary:'feedB',primaryPct:50,independent:true}];
 const r=M.rackSystemsReview(value),out=r.power.scenarios.find(o=>o.kind==='pdu'&&o.failed==='feed1');
 assert.equal(r.feeds[0].loadW,117);assert.equal(r.feeds[1].loadW,52);assert.equal(out.feeds[0].loadW,102);assert.ok(out.lost.includes(rk('sw1')));assert.ok(!out.lost.includes(rk('srv1')));assert.equal(r.power.records[0].issues.length,0);
 const d=M.diagrams(p);d.visual.building=value;assert.doesNotThrow(()=>M.importProject({version:1,mode:p.mode,requirements:p.r,diagrams:d}));
 ctx.TextEncoder=TextEncoder;ctx.atob=atob;vm.runInContext(read('assets/store/solution-export.js'),ctx);
 const E=ctx.SriRangaPlanExport,rep=E.report(p,d,'');assert.ok(rep.rows.some(row=>row[0]==='Redundant A/B power and single-outage screening'));
 const doc=Buffer.from(E.docx(rep,[],''));for(const token of ['word/header1.xml','word/footer1.xml','word/styles.xml','Cambria','Calibri','w:sz w:val="18"','NUMPAGES','0F3B24'])assert.ok(doc.includes(token),token);
 assert.match(E.htmlDoc(rep,[],''),/Cambria/);assert.match(E.htmlDoc(rep,[],''),/Calibri/);
 s.redundancy[0].primaryPct=100;assert.equal(M.rackSystemsReview(value).feeds[0].loadW,167);
 s.feeds[1].maxW=100;assert.equal(M.rackSystemsReview(value).power.scenarios.find(o=>o.failed==='feed1').feeds[0].over,true);
 s.feeds[1].ups=rk('ups1');const shared=M.rackSystemsReview(value);assert.match(shared.power.records[0].issues.join(' '),/common failure/);assert.ok(shared.power.scenarios.find(o=>o.failed===rk('ups1')).lost.includes(rk('srv1')));
 s.redundancy[0].secondary='feed1';assert.throws(()=>M.buildingSettings(value));s.redundancy[0].secondary='feedB';
 rack.items=rack.items.filter(i=>i.id!=='pdu2');M.pruneSystems(value);assert.equal(s.redundancy.length,0);assert.ok(s.feeds[0].devices.includes(rk('srv1')));
});

test('OEM starter templates preserve source identity and rack placement is deterministic, fixed, bounded and non-mutating',()=>{
 const {p,value}=rackSystemsFixture(),rack=value.coordination.racks[0],original=JSON.stringify(value);
 assert.equal(M.equipmentLibrary.length,8);for(const m of M.equipmentLibrary){assert.match(m.source,/^https:\/\//);assert.ok(m.brand&&m.model&&m.revision);}
 const m=M.equipmentLibrary.find(o=>o.id==='ubi-usw-24-poe');assert.equal(m.poePorts,16);assert.equal(m.budgetW,95);assert.equal(m.kg,3.1);
 const a=M.suggestRackPlacement(value,rack.id,['pp1']);assert.ok(a.valid,a.issues.join(';'));assert.equal(a.rack.items.find(i=>i.id==='pp1').startU,2);
 assert.equal(a.rack.items.find(i=>i.id==='ups1').startU,1);assert.equal(a.rack.items.find(i=>i.id==='sw1').startU,24);assert.equal(a.rack.items.length,rack.items.length);assert.equal(JSON.stringify(value),original);
 assert.equal(JSON.stringify(a),JSON.stringify(M.suggestRackPlacement(value,rack.id,['pp1'])));
 const newItem={id:'newSwitch',label:m.model,kind:m.kind,units:m.units,depthMm:m.depthMm,kg:m.kg,watts:m.watts,modelRef:{brand:m.brand,model:m.model,revision:m.revision,template:m.id,reference:'OEM review'}};
 const insert=M.suggestRackPlacement(value,rack.id,rack.items.map(i=>i.id),newItem);assert.ok(insert.valid);assert.equal(insert.rack.items.find(i=>i.id===newItem.id).modelRef.model,m.model);assert.equal(rack.items.length,5);
 value.coordination.racks[0]=insert.rack;const d=M.diagrams(p);d.visual.building=value;const imported=M.importProject({version:1,mode:p.mode,requirements:p.r,diagrams:d});assert.equal(imported.drawings.visual.building.coordination.racks[0].items.at(-1).modelRef.template,m.id);
 assert.equal(imported.drawings.visual.building.systems.connections.length,2);
 value.coordination.racks[0].reserveU=24;assert.equal(M.suggestRackPlacement(value,rack.id).valid,false);value.coordination.racks[0].reserveU=0;
 value.coordination.racks[0].maxW=160;assert.match(M.suggestRackPlacement(value,rack.id).issues.join(' '),/PoE/);
 value.coordination.racks[0].items.at(-1).modelRef.model='incorrect';assert.throws(()=>M.buildingSettings(value),/template/);
});

test('physical network paths distinguish independent links, shared forwarding devices, paired patch panels and rack loss',()=>{
 const {p,value}=rackSystemsFixture(),s=value.systems,r=value.coordination.racks[0],rk=id=>'rack/rack1/'+id;
 r.items.push({...r.items[0],id:'sw2',label:'Backup switch',startU:7},{...r.items[0],id:'sw3',label:'Forward A',startU:8},{...r.items[0],id:'sw4',label:'Forward B',startU:9});
 s.profiles=s.profiles.filter(o=>o.id!=='pd');const template={...s.profiles[0],poePorts:0,portW:0,budgetW:0,demandW:0,inputPort:0};
 for(const [id,target] of [['dst','sw2'],['a','sw3'],['b','sw4']])s.profiles.push({...template,id,target:rk(target)});
 const cable=(id,a,ap,b,bp)=>({id,label:id,from:{profile:a,port:ap},to:{profile:b,port:bp},lengthM:0});
 s.connections=[cable('c1','ps','C1','patch','C1'),cable('c2','patch','B1','a','C1'),cable('c3','a','C2','dst','C1'),cable('c4','ps','C2','b','C1'),cable('c5','b','C2','dst','C2')];
 const q={id:'review1',label:'Core path',from:'ps',to:'dst',transit:['a','b']},original=JSON.stringify(value),review=M.networkPathReview(value,q);
 assert.equal(JSON.stringify(value),original);assert.ok(review.baseline);assert.equal(review.cableResilient,true);assert.equal(review.deviceResilient,true);assert.equal(review.rackResilient,false);assert.ok(review.critical.some(c=>c.kind==='rack'));
 assert.equal(M.networkPathReview(value,{...q,transit:[]}).baseline,null);
 let single=M.networkPathReview(value,{...q,transit:['a']});assert.equal(single.deviceResilient,false);assert.equal(single.cableResilient,false);assert.ok(single.baseline.devices.includes('patch'));
 s.connections[1].from.port='B2';assert.equal(M.networkPathReview(value,{...q,transit:['a']}).baseline,null);s.connections[1].from.port='B1';
 s.pathReviews=[q];assert.doesNotThrow(()=>M.buildingSettings(value));const d=M.diagrams(p);d.visual.building=value;assert.equal(M.importProject({version:1,mode:p.mode,requirements:p.r,diagrams:d}).drawings.visual.building.systems.pathReviews[0].label,'Core path');
 ctx.TextEncoder=TextEncoder;ctx.atob=atob;vm.runInContext(read('assets/store/solution-export.js'),ctx);assert.ok(ctx.SriRangaPlanExport.report(p,d,'').rows.some(x=>x[0]==='Network physical path redundancy'));
 s.pathReviews[0].transit.push('patch');assert.throws(()=>M.buildingSettings(value),/forwarding/);s.pathReviews[0].transit.pop();
 r.items=r.items.filter(i=>i.id!=='sw4');M.pruneSystems(value);assert.deepEqual(Array.from(s.pathReviews[0].transit),['a']);assert.doesNotThrow(()=>M.buildingSettings(value));
});

test('matched OEM faceplates retain stable IDs, distinguish uplink rates and power roles, and reject changed templates',()=>{
 const N=ctx.SriRangaNetworkPlanner;
 for(const m of M.equipmentLibrary){
  const t={kind:m.kind,modelRef:{brand:m.brand,model:m.model,revision:m.revision,template:m.id}},p={copper:m.copper,fibre:m.fibre},f=N.faceplate(t,p);
  assert.ok(f,m.id);assert.equal(Object.keys(f.ports).length,m.copper+m.fibre);assert.match(f.source,/^https:/);assert.ok(f.rear);
  assert.equal(f.ports.C1.mbps,1000);assert.equal(N.faceplate(t,{...p,copper:1}),null);
  assert.equal(N.faceplate({...t,modelRef:{...t.modelRef,revision:'custom'}},p),null);
  if(m.id==='ubi-usw-24-poe'){assert.equal(f.ports.C16.group,'PoE+');assert.equal(f.ports.C17.group,'Copper');assert.equal(f.ports.F1.mbps,1000);}
  if(m.id==='ubi-usw-pro-24'){assert.equal(f.ports.C17.group,'PoE++');assert.equal(f.ports.F1.mbps,10000);}
  if(m.id==='forti-fg100f'){assert.equal(f.ports.C13.group,'WAN');assert.equal(f.ports.F1.alias,'FortiLink X1');}
 }
});

test('uplink circuits trace passive pairs once; rating ceilings, LAG N-1 and dependent pruning are enforced',()=>{
 const N=ctx.SriRangaNetworkPlanner,{p,value}=rackSystemsFixture(),s=value.systems,rack=value.coordination.racks[0],model=M.equipmentLibrary.find(x=>x.id==='ubi-usw-24-poe');
 const modelRef={brand:model.brand,model:model.model,revision:model.revision,template:model.id,reference:''};
 Object.assign(rack.items[0],{modelRef});rack.items.push({...rack.items[0],id:'sw2',label:'Peer',startU:6});
 s.profiles[0].copper=24;s.profiles.push({...s.profiles[0],id:'peer',target:'rack/rack1/sw2'});
 const cable=(id,a,ap,b,bp)=>({id,label:id,from:{profile:a,port:ap},to:{profile:b,port:bp},lengthM:0});
 s.connections=[cable('a1','ps','F1','patch','F1'),cable('a2','patch','R1','peer','F1'),cable('b1','ps','F2','peer','F2')];
 const ts=M.systemTargets(value),cs=N.circuits(s.profiles,s.connections,ts);assert.equal(cs.length,2);assert.equal(cs.find(c=>c.id==='a1').cables.length,2);assert.ok(cs.every(c=>c.maxMbps===1000&&c.knownEnds===2));
 const plan=N.blank();plan.rates=cs.map(c=>({circuit:c.id,signature:c.signature,mbps:1000,demandMbps:500,verified:true}));
 plan.groups=[{id:'lag1',label:'Core links',mode:'lacp',members:['a1','b1'],minLinks:1,demandMbps:1500,verified:true}];s.networkPlan=plan;
 const valid=M.buildingSettings(value),review=N.review(valid.systems.networkPlan,s.profiles,s.connections,ts);
 assert.equal(review.groups[0].normal,2000);assert.equal(review.groups[0].failover,1000);assert.equal(review.groups[0].singleFlow,1000);assert.equal(review.groups[0].utilizationPct,75);assert.equal(review.groups[0].failoverHeadroomMbps,-500);assert.match(review.groups[0].issues.join(' '),/outage/);
 plan.groups[0].minLinks=2;assert.equal(N.review(plan,s.profiles,s.connections,ts).groups[0].failover,0);plan.groups[0].minLinks=1;
 plan.rates[0].mbps=10000;assert.throws(()=>M.buildingSettings(value),/ceiling/);plan.rates[0].mbps=100;
 assert.throws(()=>M.buildingSettings(value),/equal rate/);plan.rates[0].mbps=1000;
 s.connections[1].from.port='R2';assert.equal(N.circuits(s.profiles,s.connections,ts).length,1);assert.throws(()=>M.buildingSettings(value),/stale/);
 M.pruneSystems(value);assert.equal(s.networkPlan.rates.length,1);assert.equal(s.networkPlan.groups.length,0);assert.doesNotThrow(()=>M.buildingSettings(value));
 const d=M.diagrams(p);d.visual.building=value;assert.equal(M.importProject({version:1,mode:p.mode,requirements:p.r,diagrams:d}).drawings.visual.building.systems.networkPlan.rates.length,1);
});

test('private IPv4 VLSM avoids existing ranges, reserves gateway and static addresses, rejects overlaps and invalid port VLANs',()=>{
 const N=ctx.SriRangaNetworkPlanner,{p,value}=rackSystemsFixture(),s=value.systems,ts=M.systemTargets(value),plan=N.blank();
 plan.avoid=['10.20.0.0/26'];plan.vlans=N.suggest('10.20.0.0/24',[{vid:10,label:'Staff',hosts:40},{vid:20,label:'Guest',hosts:12}],[],plan.avoid,25,5);
 assert.equal(plan.vlans[0].cidr,'10.20.0.64/26');assert.equal(plan.vlans[0].gateway,'10.20.0.65');assert.equal(plan.vlans[0].dhcpStart,'10.20.0.71');assert.equal(plan.vlans[0].hosts,50);assert.equal(plan.vlans[1].cidr,'10.20.0.128/27');
 assert.throws(()=>N.suggest('8.8.8.0/24',[{vid:10,label:'Staff',hosts:40}],[],[],0,0),/private space/);
 assert.throws(()=>N.suggest('10.20.0.0/26',[{vid:10,label:'Staff',hosts:100}],[],[],0,0),/cannot accommodate/);
 plan.bindings=[{profile:'ps',port:'C1',mode:'trunk',vlans:[20,10],native:10},{profile:'pd',port:'C1',mode:'access',vlans:[10],native:10}];s.networkPlan=plan;
 const valid=M.buildingSettings(value);assert.deepEqual(Array.from(valid.systems.networkPlan.bindings[0].vlans),[10,20]);const review=N.review(valid.systems.networkPlan,s.profiles,s.connections,ts);assert.equal(review.circuits[0].vlanWarning,true);assert.equal(review.vlans[0].available,61);
 const v=plan.vlans[0];plan.vlans.push({...v,vid:30});assert.throws(()=>M.buildingSettings(value),/overlap/);plan.vlans.pop();
 v.gateway='10.20.0.64';assert.throws(()=>M.buildingSettings(value),/Gateway/);v.gateway='10.20.0.65';
 v.dhcpStart=v.gateway;assert.throws(()=>M.buildingSettings(value),/DHCP/);v.dhcpStart='10.20.0.71';
 plan.bindings[0].native=99;assert.throws(()=>M.buildingSettings(value),/binding/);plan.bindings[0].native=10;
 plan.bindings[0].profile='patch';assert.throws(()=>M.buildingSettings(value),/binding/);plan.bindings[0].profile='ps';
 const d=M.diagrams(p);d.visual.building=value;const saved=M.importProject({version:1,mode:p.mode,requirements:p.r,diagrams:d});assert.equal(saved.drawings.visual.building.systems.networkPlan.vlans.length,2);
 ctx.TextEncoder=TextEncoder;ctx.atob=atob;vm.runInContext(read('assets/store/solution-export.js'),ctx);const report=ctx.SriRangaPlanExport.report(p,d,'');
 for(const title of ['Uplink capacity screening','Link aggregation screening','VLAN and IPv4 address plan'])assert.ok(report.rows.some(row=>row[0]===title),title);
 const doc=Buffer.from(ctx.SriRangaPlanExport.docx(report,[],''));assert.ok(doc.includes('10.20.0.64/26'));
});

function advancedNetworkFixture(){
 const {p,value}=rackSystemsFixture(),s=value.systems,rack=value.coordination.racks[0],N=ctx.SriRangaNetworkPlanner,A=ctx.SriRangaAdvancedNetwork;
 for(const [id,u] of [['sw2',7],['sw3',8]])rack.items.push({...rack.items[0],id,label:id,startU:u});
 const base={...s.profiles[0],poePorts:0,portW:0,budgetW:0,demandW:0,inputPort:0};for(const [id,target] of [['s2','sw2'],['s3','sw3']])s.profiles.push({...base,id,target:'rack/rack1/'+target});
 const link=(id,a,ap,b,bp)=>({id,label:id,from:{profile:a,port:ap},to:{profile:b,port:bp},lengthM:100});
 s.connections=[link('a','ps','F1','s2','F1'),link('b','s2','F2','s3','F1'),link('c','s3','F2','ps','F2')];
 const ts=M.systemTargets(value),plan=N.blank();plan.vlans=N.suggest('10.30.0.0/24',[{vid:10,label:'Staff',hosts:20},{vid:20,label:'Guest',hosts:20},{vid:99,label:'Transit',hosts:1}],[],[],0,2);
 // Dedicated transit /28: no DHCP; address planning retains its gateway.
 const vr=plan.vlans.find(v=>v.vid===99);vr.dhcpStart='';vr.dhcpEnd='';
 for(const c of s.connections)for(const e of [c.from,c.to])plan.bindings.push({...e,mode:'trunk',vlans:[10,20,99],native:0});
 plan.rates=N.circuits(s.profiles,s.connections,ts).map(c=>({circuit:c.id,signature:c.signature,mbps:1000,demandMbps:100,verified:true}));s.networkPlan=plan;
 return {p,value,s,plan,ts,x:A.context(plan,s.profiles,s.connections,ts)};
}
test('optical directional budgeting screens loss, overload, reach, BiDi pairing, host ceiling and stale records',()=>{
 const A=ctx.SriRangaAdvancedNetwork,{value,s,plan,ts,x}=advancedNetworkFixture(),c=x.cm.get('a');
 const o={circuit:c.id,signature:c.signature,fibre:'OM3',lengthM:100,attenuation:3.5,connectors:2,connectorDb:.3,splices:0,spliceDb:.1,otherDb:0,reserveDb:1,minLossDb:0,hostA:true,hostB:true,lengthVerified:true,channelVerified:true,a:{template:'sx'},b:{template:'sx'}};
 plan.optics=[o];let v=M.buildingSettings(value).systems.networkPlan,r=A.opticalReview(v.optics[0],x);assert.ok(Math.abs(r.loss-.95)<1e-8);assert.ok(Math.abs(r.ab.margin-3.05)<1e-8);assert.equal(r.ab.overload,false);
 o.reserveDb=5;assert.ok(A.opticalReview(o,x).ab.margin<0);o.reserveDb=1;o.b={template:'lr'};r=A.opticalReview(o,x);assert.match(r.issues.join(' '),/mismatch/);assert.match(r.issues.join(' '),/Fibre class/);o.b={template:'sx'};
 o.fibre='OS2';o.a={template:'bxu'};o.b={template:'bxd'};r=A.opticalReview(o,x);assert.ok(!r.issues.some(n=>n.includes('wavelengths mismatch')));o.b={template:'bxu'};assert.match(A.opticalReview(o,x).issues.join(' '),/wavelengths mismatch/);
 o.a={template:'lr'};o.b={template:'lr'};o.fibre='OS2';o.lengthM=10001;assert.match(A.opticalReview(o,x).issues.join(' '),/exceeds modeled module reach/);o.lengthM=100;
 o.a={template:'sx'};o.b={template:'sx'};o.fibre='OM3';o.minLossDb=10;assert.throws(()=>M.buildingSettings(value),/channel budget/);o.minLossDb=0;
 s.connections=s.connections.filter(c=>c.id!=='a');M.pruneSystems(value);assert.equal(s.networkPlan.optics.length,0);assert.doesNotThrow(()=>M.buildingSettings(value));
});
test('spanning tree elects root, blocks triangle link, honors costs, collapses aggregation, rejects overlapping MSTIs',()=>{
 const A=ctx.SriRangaAdvancedNetwork,{value,s,plan,ts,x}=advancedNetworkFixture();
 const review={id:'tree',label:'Core',mode:'mstp',instance:0,region:'Campus',revision:1,vlans:[],links:A.stpEdges(x).map(e=>({edge:e.id,signature:e.signature,cost:20000})),bridges:[{profile:'ps',priority:4096,mac:'02:00:00:00:00:01'},{profile:'s2',priority:32768,mac:'02:00:00:00:00:02'},{profile:'s3',priority:32768,mac:'02:00:00:00:00:03'}]};
 plan.spanning=[review];assert.doesNotThrow(()=>M.buildingSettings(value));let r=A.stpReview(review,x);assert.equal(r.blocked,1);assert.equal(r.bridges.find(b=>b.profile==='s2').root,'Rack A / sw1');assert.equal(r.rows.find(e=>e.id==='c/b').forwarding,false);
 review.links.find(l=>l.edge==='c/c').cost=100000;r=A.stpReview(review,x);assert.equal(r.rows.find(e=>e.id==='c/c').forwarding,false);
 plan.spanning.push({...review,id:'mst1',instance:1,vlans:[10]},{...review,id:'mst2',instance:2,vlans:[10]});assert.throws(()=>M.buildingSettings(value),/only one MST instance/);plan.spanning.pop();assert.doesNotThrow(()=>M.buildingSettings(value));
 review.bridges[1].priority=100;assert.throws(()=>M.buildingSettings(value),/multiple of 4096/);review.bridges[1].priority=32768;
 s.connections=s.connections.filter(c=>c.id!=='b');M.pruneSystems(value);assert.equal(s.networkPlan.spanning.length,0);assert.doesNotThrow(()=>M.buildingSettings(value));
});
test('gateway attachment, VLAN continuity and direct transit produce reviewed static route candidates only for valid distinct owners',()=>{
 const A=ctx.SriRangaAdvancedNetwork,{p,value,s,plan,x}=advancedNetworkFixture(),e=x.em.get('c/a'),vl=plan.vlans.find(v=>v.vid===99),a=vl.gateway,b=a.split('.').slice(0,3).join('.')+'.'+(+a.split('.')[3]+1);
 const routing={gateways:[{vid:10,profile:'ps',port:'F1',type:'svi',zone:'Staff',l3Confirmed:true},{vid:20,profile:'s2',port:'F1',type:'svi',zone:'Guest',l3Confirmed:true}],transits:[{id:'tr',edge:e.id,signature:e.signature,vid:99,ipA:a,ipB:b,confirmed:true}],policies:[{id:'pol',from:10,to:20,service:'HTTPS',action:'allow',reviewed:true}]};
 plan.routing=routing;const checked=M.buildingSettings(value).systems.networkPlan,r=A.routingReview(checked.routing,x,[]);assert.match(r.policies[0].state,/static route candidate/);assert.match(r.policies[0].issues.join(' '),/ via /);assert.equal(r.transits[0].ready,true);
 routing.transits[0].ipB=a;assert.throws(()=>M.buildingSettings(value),/conflict/);routing.transits[0].ipB=b;
 routing.transits[0].confirmed=false;assert.match(A.routingReview(routing,x,[]).policies[0].state,/Unresolved/);routing.transits[0].confirmed=true;
 routing.gateways[1].profile='ps';routing.gateways[1].port='F2';assert.match(A.routingReview(routing,x,[]).policies[0].state,/Same L3 owner/);routing.gateways[1].profile='s2';routing.gateways[1].port='F1';
 const d=M.diagrams(p);d.visual.building=value;const reopened=M.importProject({version:1,mode:p.mode,requirements:p.r,diagrams:d});assert.equal(reopened.drawings.visual.building.systems.networkPlan.routing.transits.length,1);
 ctx.TextEncoder=TextEncoder;ctx.atob=atob;vm.runInContext(read('assets/store/solution-export.js'),ctx);assert.ok(ctx.SriRangaPlanExport.report(p,d,'').rows.some(r=>r[0]==='Inter-VLAN gateway ownership and policy intent'));
});
test('spanning-tree topology treats a rated aggregation as a single logical adjacency',()=>{
 const A=ctx.SriRangaAdvancedNetwork,N=ctx.SriRangaNetworkPlanner,{s,plan,ts}=advancedNetworkFixture();
 for(let i=2;i<=3;i++)s.connections.push({id:'lag'+i,label:'Member '+i,from:{profile:'ps',port:'C'+i},to:{profile:'s2',port:'C'+i},lengthM:2});
 const cs=N.circuits(s.profiles,s.connections,ts);for(const c of cs.filter(c=>c.id.startsWith('lag')))plan.rates.push({circuit:c.id,signature:c.signature,mbps:1000,demandMbps:0,verified:true});
 plan.groups=[{id:'g1',label:'LAG',mode:'lacp',members:['lag2','lag3'],minLinks:1,demandMbps:1000,verified:true}];const x=A.context(plan,s.profiles,s.connections,ts);
 assert.equal(A.stpEdges(x).length,4);assert.equal(x.em.get('g/g1').members.length,2);assert.equal(x.em.get('g/g1').mbps,2000);assert.equal(x.em.has('c/lag2'),false);assert.equal(A.edgeCost(x.em.get('g/g1')),10000);
});

test('gateway screening distinguishes declared physical subinterface from another port on the same switch',()=>{
 const A=ctx.SriRangaAdvancedNetwork,{s,plan,ts}=advancedNetworkFixture();
 // F2 remains VLAN-bound but has no physical circuit. A path through F1
 // cannot prove continuity for a router-on-a-stick attachment on F2.
 s.connections=s.connections.filter(c=>c.id==='a'||c.id==='b');
 const x=A.context(plan,s.profiles,s.connections,ts);
 const g={vid:10,profile:'ps',port:'F2',type:'subinterface',zone:'Staff',l3Confirmed:true};
 const check=A.routingReview({gateways:[g],policies:[],transits:[]},x,[]).gateways[0];
 assert.equal(check.reachable,0);assert.ok(check.total>0);assert.match(check.issues.join(' '),/declared gateway attachment/);
 g.port='F1';assert.equal(A.routingReview({gateways:[g],policies:[]},x,[]).gateways[0].reachable,check.total);
 g.port='F2';g.type='svi';assert.equal(A.routingReview({gateways:[g],policies:[]},x,[]).gateways[0].reachable,check.total);
});

test('architectural floor presentation preserves model geometry, routes, RF and exports; labels have bounded positions',()=>{
 const c=vm.createContext({TextEncoder,atob});for(const file of ['solution-engine.js','solution-network.js','solution-advanced-network.js','solution-export.js'])vm.runInContext(read('assets/store/'+file),c);
 const E=c.SriRangaPlanExport,P=c.SriRangaPlanner,operations=[];
 const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}}),measureText:s=>({width:String(s).length*5.5}),fillRect(x,y,w,h){operations.push(['fill',this.fillStyle,x,y,w,h]);},fillText(v,x,y){operations.push(['text',v,x,y]);},roundRect(x,y,w,h){operations.push(['rect',x,y,w,h]);},arc(x,y,r){if(r===.8)operations.push(['floor-dot']);},drawImage(){operations.push(['image']);}},{get(o,k){return k in o?o[k]:()=>{};}});
 const canvas={getContext:()=>ctx};
 const intersects=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
 for(const mode of modes){
  const p=P.calculate(mode,P.defaults(mode)),d=P.diagrams(p),floor=d.visual;floor.engineering=P.engineeringSettings({routing:true,heatmap:true});
  const snapshot=JSON.stringify(d),analysis=JSON.stringify(P.engineeringAnalysis(p,floor)),report=JSON.stringify(E.report(p,d,''));
  const layout=E.floorLabelLayout(ctx,floor,floor.shapes,p,null),labels=[...layout.rooms,...layout.devices];
  assert.ok(labels.length>0,mode);assert.ok(layout.rooms.length>0,mode);assert.ok(layout.devices.length>0,mode);
  for(let i=0;i<labels.length;i++){
   const l=labels[i];assert.ok(l.x>=0&&l.y>=0&&l.x+l.w<=1000&&l.y+l.h<=600,mode);
   for(let j=i+1;j<labels.length;j++)assert.equal(intersects(l,labels[j]),false,mode);
   for(const n of floor.nodes){const b=E.nodeBounds('visual',n);assert.equal(intersects(l,{x:n.x-b.w/2,y:n.y-b.h/2,w:b.w,h:b.h}),false,mode);}
  }
  for(const view of ['combined','floor','network']){
   operations.length=0;E.diagram(canvas,'visual',floor,p,null,null,{emphasis:view,resolution:2});
   assert.equal(canvas.width,2000);assert.equal(canvas.height,1200);
   assert.ok(operations.some(o=>o[0]==='text'&&o[1]===p.r.width+' m'),mode);
   assert.equal(operations.some(o=>o[0]==='fill'&&['rgba(32,143,85,.26)','rgba(231,168,36,.35)','rgba(197,55,62,.28)'].includes(o[1])),!!P.engineeringAnalysis(p,floor)?.rf?.cells.length,mode);
   // One marker outline for every original device, regardless of emphasis.
   for(const n of floor.nodes){const b=E.nodeBounds('visual',n);assert.ok(operations.some(o=>o[0]==='rect'&&o[1]===n.x-b.w/2&&o[2]===n.y-b.h/2&&o[3]===b.w&&o[4]===b.h),mode);}
  }
  operations.length=0;E.diagram(canvas,'visual',floor,p,{width:800,height:400},null,{transparent:true,viewport:true,floorGrid:true});assert.ok(operations.some(o=>o[0]==='image'));assert.ok(operations.some(o=>o[0]==='floor-dot'));
  operations.length=0;E.diagram(canvas,'visual',floor,p,null,null);assert.ok(!operations.some(o=>o[0]==='floor-dot'));
  operations.length=0;E.diagram(canvas,'visual',floor,p,null,null,{viewport:true});
  assert.ok(!operations.some(o=>o[0]==='text'&&String(o[1]).includes('Sri Ranga Tech Solutions · preliminary')));
  operations.length=0;E.floorViewportScale(ctx,p,{w:320,h:320,scale:.75});assert.ok(operations.some(o=>o[0]==='text'&&/ m$/.test(o[1])));assert.ok(operations.filter(o=>o[0]==='rect').every(o=>o[1]>=0&&o[2]>=0&&o[1]+o[3]<=320&&o[2]+o[4]<=320));
  assert.equal(JSON.stringify(d),snapshot);assert.equal(JSON.stringify(P.engineeringAnalysis(p,floor)),analysis);assert.equal(JSON.stringify(E.report(p,d,'')),report);
  assert.doesNotThrow(()=>P.importProject({version:1,mode:p.mode,requirements:p.r,diagrams:d,notes:''}));
 }
});

test('measured irregular outlines validate, survive project/storey round trips and constrain floor RF and cable paths',()=>{
 const p=M.calculate('growing',M.defaults('growing')),d=M.diagrams(p),f=M.floorGeometry(p),floor=d.visual;
 const outline=[{x:0,y:0},{x:20,y:0},{x:20,y:8},{x:8,y:8},{x:8,y:20},{x:0,y:20}];
 assert.equal(M.floorOutline(outline,p).area,256);assert.equal(M.floorOutline(outline,p).perimeter,80);
 assert.equal(M.outlineContains(outline,{x:12,y:12}),false);
 assert.throws(()=>M.floorOutline([{x:0,y:0},{x:10,y:10},{x:10,y:0},{x:0,y:10}],p),/cross/);
 assert.throws(()=>M.floorOutline([{x:0,y:0},{x:10,y:0},{x:5,y:0},{x:1,y:10}],p),/double back/);
 assert.throws(()=>M.floorOutline([{x:0,y:0},{x:21,y:0},{x:1,y:10}],p),/envelope/);
 const n=(id,type,x,y)=>({id,type,label:id,x:f.x+x*f.scale,y:f.y+y*f.scale});
 floor.shapes=[];floor.nodes=[n('ap1','Access point',17,5),n('server','Server',5,17),n('ap2','Access point',15,15)];
 floor.links=[{from:'ap1',to:'server',label:'',style:'Cable'},{from:'ap1',to:'ap2',label:'',style:'Cable'}];
 floor.engineering=M.engineeringSettings({routing:true,heatmap:true});const rectangular=M.engineeringAnalysis(p,floor);assert.equal(rectangular.rf.aps,2);assert.equal(rectangular.routes[0].bends,0);
 floor.outline=outline;const a=M.engineeringAnalysis(p,floor);assert.equal(a.rf.aps,1);assert.ok(a.rf.cells.every(c=>M.outlineContains(outline,{x:(c.x+c.w/2-f.x)/f.scale,y:(c.y+c.h/2-f.y)/f.scale})));
 assert.equal(a.routes[1].status,'Outside floor');assert.ok(a.routes[0].path&&a.routes[0].bends>0);
 for(let i=1;i<a.routes[0].path.length;i++){const u=a.routes[0].path[i-1],v=a.routes[0].path[i];for(let j=0;j<=20;j++)assert.ok(M.outlineContains(outline,{x:(u.x+(v.x-u.x)*j/20-f.x)/f.scale,y:(u.y+(v.y-u.y)*j/20-f.y)/f.scale}));}
 assert.deepEqual(JSON.parse(JSON.stringify(M.captureStorey(floor).outline)),outline);
 assert.deepEqual(JSON.parse(JSON.stringify(M.importProject({version:1,mode:p.mode,requirements:p.r,diagrams:d}).drawings.visual.outline)),outline);
 const invalid={...d,logical:{...d.logical,outline}};assert.throws(()=>M.validateDiagrams(invalid),/Outline requires/);
 ctx.TextEncoder=TextEncoder;ctx.atob=atob;vm.runInContext(read('assets/store/solution-export.js'),ctx);const E=ctx.SriRangaPlanExport;
 assert.ok(E.report(p,d,'').rows.some(([title,rows])=>title==='Measured outline'&&rows.some(row=>row[1].includes('256.00 m²'))));
 assert.match(E.dxf(p,floor),/DRAFT_FLOOR/);
});

test('schematic routing detours around other device symbols without moving anchors or floor cable geometry',()=>{
 const c=vm.createContext({TextEncoder,atob});for(const name of ['solution-engine.js','solution-network.js','solution-advanced-network.js','solution-export.js'])vm.runInContext(read('assets/store/'+name),c);
 const E=c.SriRangaPlanExport,a={id:'a',type:'Router',x:150,y:250},b={id:'b',type:'Switch',x:850,y:250},block={id:'c',type:'Firewall',x:500,y:250},second={id:'d',type:'Server',x:500,y:345},edge={from:'a',to:'b',style:'Cable',fromPort:'e',toPort:'w'};
 const before=JSON.stringify([a,b,block,second,edge]),inside=(p,q,n)=>{const {w,h}=E.nodeBounds('logical',n),x1=n.x-w/2,y1=n.y-h/2,x2=n.x+w/2,y2=n.y+h/2;return p.x===q.x?p.x>x1&&p.x<x2&&Math.min(p.y,q.y)<y2&&Math.max(p.y,q.y)>y1:p.y===q.y?p.y>y1&&p.y<y2&&Math.min(p.x,q.x)<x2&&Math.max(p.x,q.x)>x1:false;};
 for(const key of ['logical','physical']){
  const plain=E.edgeRoute(key,a,b,edge),clean=E.edgeRoute(key,a,b,edge,[a,b,block,second]);
  assert.ok(plain.slice(1).some((p,i)=>inside(plain[i],p,block)));
  assert.deepEqual(clean[0],E.nodePort(key,a,'e'));assert.deepEqual(clean.at(-1),E.nodePort(key,b,'w'));
  assert.ok(clean.slice(1).every((p,i)=>!inside(clean[i],p,block)&&!inside(clean[i],p,second)));
  assert.ok(clean.every(p=>p.x>=0&&p.x<=1000&&p.y>=0&&p.y<=600));
  assert.deepEqual(E.edgeRoute(key,a,b,edge,[a,b,block,second]),clean);
  assert.deepEqual(E.edgeRoute(key,a,b,edge,[a,b,{...block,y:500}]),plain);
  const auto={from:'a',to:'b',style:'Fibre'},autoBefore=E.edgeRoute(key,a,b,auto),autoAfter=E.edgeRoute(key,a,b,auto,[a,b,block]);assert.deepEqual(autoAfter[0],autoBefore[0]);assert.deepEqual(autoAfter.at(-1),autoBefore.at(-1));assert.ok(autoAfter.slice(1).every((p,i)=>!inside(autoAfter[i],p,block)));
 }
 assert.deepEqual(E.edgeRoute('visual',a,b,edge,[a,b,block]),E.edgeRoute('visual',a,b,edge));
 assert.equal(JSON.stringify([a,b,block,second,edge]),before);
 // Fully overlapping endpoints cannot produce a truthful clearance corridor:
 // retain the old path rather than omit or mutate the connection.
 assert.deepEqual(E.edgeRoute('logical',a,b,edge,[a,b,{...block,x:225,y:250}]),E.edgeRoute('logical',a,b,edge));
});
