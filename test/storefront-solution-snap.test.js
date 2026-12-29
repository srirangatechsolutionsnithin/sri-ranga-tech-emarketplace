import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const c=vm.createContext({});
for(const file of ['solution-engine.js','solution-network.js','solution-advanced-network.js','solution-export.js','solution-selection.js','solution-ux.js'])vm.runInContext(fs.readFileSync(new URL('../assets/store/'+file,import.meta.url),'utf8'),c);
const M=c.SriRangaPlanner,UX=c.SriRangaPlannerUX,plan=M.calculate('growing',M.defaults('growing')),f=M.floorGeometry(plan);
const at=(x,y)=>({x:f.x+x*f.scale,y:f.y+y*f.scale});
const near=(a,b)=>{assert.ok(Math.abs(a.x-b.x)<1e-7,JSON.stringify({a,b}));assert.ok(Math.abs(a.y-b.y)<1e-7,JSON.stringify({a,b}));};
const shape=(id,type,x1,y1,x2,y2)=>({id,type,x1:at(x1,y1).x,y1:at(x1,y1).y,x2:at(x2,y2).x,y2:at(x2,y2).y});
function state(visual={}){return {key:'visual',plan,snapEnabled:true,ortho:false,drawings:{visual:{scaled:true,nodes:[],shapes:[],...visual}}};}
test('measured room, wall and device points snap to real geometry without grid rounding',()=>{
 const s=state({shapes:[shape('room','Room',1.25,1.15,5.37,5.75),shape('wall','Wall',9.17,2.27,15.33,2.27)],
  nodes:[{id:'ap',type:'Access point',...at(8.23,8.67)}]});
 const original=JSON.stringify(s.drawings);
 near(UX.snapFloor(s,at(5.49,3.22),{type:'Dimension'},1),at(5.37,3.22));
 assert.equal(s.snapGuide.label,'Room edge');
 near(UX.snapFloor(s,at(5.45,5.8),{type:'Room'},1),at(5.37,5.75));
 assert.equal(s.snapGuide.label,'Room corner');
 near(UX.snapFloor(s,at(12.39,2.4),{type:'Wall'},1),at(12.39,2.27));
 assert.equal(s.snapGuide.label,'Wall join');
 near(UX.snapFloor(s,at(8.3,8.7),{type:'Dimension'},1),at(8.23,8.67));
 assert.equal(s.snapGuide.label,'Device centre');
 near(UX.snapFloor(s,at(5.49,3.22),{type:'Room',exclude:'room'},1),at(5.5,3.2));
 assert.equal(s.snapGuide,null);
 assert.equal(JSON.stringify(s.drawings),original);
});
test('irregular measured floor edges project accurately and orthogonal joins preserve their axis',()=>{
 const outline=[{x:0,y:0},{x:20,y:0},{x:20,y:8},{x:8.35,y:20},{x:0,y:20}];
 const s=state({outline}),p=at(14.175,14),normal={x:12,y:11.65},n=Math.hypot(normal.x,normal.y);
 near(UX.snapFloor(s,{x:p.x+3*normal.x/n,y:p.y+3*normal.y/n},{type:'Dimension'},1),p);
 assert.equal(s.snapGuide.label,'Floor edge');
 near(UX.snapFloor(s,at(8.45,19.92),{type:'Wall'},1),at(8.35,20));
 assert.equal(s.snapGuide.label,'Floor corner');
 s.ortho=true;near(UX.snapFloor(s,at(14.24,14.11),{type:'Wall',origin:at(5,14)},1),p);
 assert.equal(s.snapGuide.label,'Floor edge');
 // The bounding rectangle is not a snap edge when an irregular outline exists.
 near(UX.snapFloor(s,at(19.96,15.13),{type:'Dimension'},1),at(20,15.1));
 assert.equal(s.snapGuide,null);
});
test('snap distance is bounded in metres, respects zoom, excludes off-envelope geometry and supports explicit opt-out',()=>{
 const s=state({shapes:[shape('wall','Wall',2,4.03,12,4.03),shape('outside','Wall',-0.2,9.13,-0.2,12)]});
 near(UX.snapFloor(s,at(6.23,4.74),{type:'Dimension'},.1),at(6.2,4.7));assert.equal(s.snapGuide,null);
 near(UX.snapFloor(s,at(6.23,4.12),{type:'Dimension'},8),at(6.2,4.1));assert.equal(s.snapGuide,null);
 near(UX.snapFloor(s,at(6.23,4.12),{type:'Dimension'},1),at(6.23,4.03));assert.ok(s.snapGuide);
 near(UX.snapFloor(s,at(0,9.13),{type:'Line'},1),at(0,9.1));assert.equal(s.snapGuide,null);
 s.snapEnabled=false;near(UX.snapFloor(s,at(6.23,4.12),{type:'Dimension'},1),at(6.23,4.12));assert.equal(s.snapGuide,null);
 s.ortho=true;near(UX.snapFloor(s,at(6.23,4.12),{type:'Wall',origin:at(2,4.05)},1),at(6.23,4.05));
 s.key='logical';near(UX.snapFloor(s,at(6.23,4.12),{type:'Dimension'},1),at(6.23,4.12));
});
