import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = name => fs.readFileSync(new URL('../' + name, import.meta.url),'utf8');
const script = source('assets/store/scroll-rails.js');
const css = source('assets/store/scroll-rails.css');
const html = source('sri-ranga-emarket.html');
const ux = source('assets/store/solution-ux.js');
const navs = ['sp-steps','sp-category-bar','sp-viewbar','sp-workspace-switch','sp-eng-nav','sp-eng-task-nav','sp-ux-task-group','sp-inspector-tabs','sp-library-switch','sp-precision-tabs'];

// A small deterministic DOM/scroll fixture for the actual browser controller.
// Layout measurements are simulated; the tests do not claim browser rendering.
function fixture() {
  let root, observer, frame, seq=0;
  const resized = [];
  class Element {
    constructor(tag='div',cl='',id='') {
      this.tagName=tag;this.className=cl;this.id=id;this.children=[];this.attributes={};this.handlers={};
      this.clientWidth=240;this.scrollWidth=600;this.scrollLeft=0;this.nodeType=1;this.namespaceURI='http://www.w3.org/1999/xhtml';
      this.classList={add:name=>{this.className+=' '+name;},contains:name=>this.className.split(' ').includes(name)};
    }
    get parentElement(){return this.parent;}
    get isConnected(){return this===root||!!this.parent?.isConnected;}
    get firstElementChild(){return this.children[0];}
    setAttribute(k,v){this.attributes[k]=String(v);}
    getAttribute(k){return this.attributes[k]??null;}
    matches(sel){return sel.split(',').some(s=>{
      if(s.startsWith('.'))return this.classList.contains(s.slice(1));
      if(s.startsWith('[aria-'))return /\[([^=]+)="true"\]/.test(s)&&this.getAttribute(RegExp.$1)==='true'&&!this.hidden;
      return false;
    });}
    closest(sel){return this.matches(sel)?this:this.parent?.closest(sel);}
    querySelectorAll(sel){return this.children.flatMap(c=>[...(c.matches(sel)?[c]:[]),...c.querySelectorAll(sel)]);}
    querySelector(sel){return this.querySelectorAll(sel)[0]||null;}
    append(...els){for(const e of els){e.remove();e.parent=this;this.children.push(e);}}
    before(e){const p=this.parent;assert.ok(p);e.remove();e.parent=p;p.children.splice(p.children.indexOf(this),0,e);}
    remove(){if(this.parent){this.parent.children.splice(this.parent.children.indexOf(this),1);this.parent=null;}}
    addEventListener(k,fn){(this.handlers[k]??=[]).push(fn);}
    fire(k){for(const fn of this.handlers[k]||[])fn();}
    getBoundingClientRect(){if(this.parent?.matches('.sr-rail-track')){const left=this.parent.children.indexOf(this)*160-this.parent.scrollLeft;return {left,right:left+150,width:150};}return {left:0,right:this.clientWidth,width:this.clientWidth};}
    scrollBy({left,behavior}){this.lastBehavior=behavior;this.scrollLeft=Math.max(0,Math.min(this.scrollWidth-this.clientWidth,this.scrollLeft+left));this.fire('scroll');}
  }
  root=new Element('main');const feat=new Element('div','grid pgrid','feat'),brands=new Element('div','brands','brands'),planner=new Element('section','','v-solutions');
  root.append(feat,brands,planner);for(let i=0;i<4;i++){feat.append(new Element('article','pc'));brands.append(new Element('button','btile'));}
  const tracks=navs.map(c=>new Element('div',c));for(const t of tracks){planner.append(t);for(let i=0;i<4;i++)t.append(new Element('button'));t.children[0].setAttribute('aria-selected','true');}
  const document={getElementById:id=>[root,...root.querySelectorAll('.'+navs.join(',.')+',.grid,.brands'),planner].find(e=>e.id===id)||null,createElement:t=>new Element(t)};
  const window={addEventListener(){},matchMedia:()=>({matches:true}),MutationObserver:class{},ResizeObserver:class{}};
  class MutationObserver{constructor(fn){observer=fn;}observe(){}}
  class ResizeObserver{constructor(fn){this.fn=fn;resized.push(this);}observe(el){this.el=el;}disconnect(){this.disconnected=true;}}
  vm.runInNewContext(script,{document,window,MutationObserver,ResizeObserver,requestAnimationFrame:fn=>{frame=fn;return ++seq;},getComputedStyle:()=>({columnGap:'16px'})});
  const mutate=(target,record={})=>{observer([{type:'childList',target,addedNodes:[],removedNodes:[],...record}]);if(frame){const fn=frame;frame=null;fn();}};
  return {root,feat,brands,planner,tracks,Element,mutate,resized};
}

test('all planner subtabs keep their original nodes and use one independent scroll controller',()=>{
  const {tracks,mutate}=fixture();
  for(const t of tracks){
    const [prev,track,next]=t.parent.children;assert.equal(track,t);assert.equal(track.children.length,4);
    assert.equal(prev.type,'button');assert.equal(next.getAttribute('aria-controls'),t.id);
    assert.equal(prev.getAttribute('aria-disabled'),'true');assert.equal(next.getAttribute('aria-disabled'),'false');
    let called=0;track.children[1].addEventListener('click',()=>called++);
    next.fire('click');assert.ok(track.scrollLeft>0);assert.equal(called,0);
    assert.equal(track.children[0].getAttribute('aria-selected'),'true');
    track.children[1].fire('click');assert.equal(called,1);
    mutate(track);assert.equal(track.parent.children.length,3);
    prev.fire('click');assert.equal(track.scrollLeft,0);
    track.scrollBy({left:1000});assert.equal(next.getAttribute('aria-disabled'),'true');
  }
});

test('featured cards scroll a card at a time, preserve descendants and update both ends',()=>{
  const {feat,mutate}=fixture();const [prev,track,next]=feat.parent.children;
  const card=feat.firstElementChild;let quote=0;card.addEventListener('click',()=>quote++);
  next.fire('click');assert.equal(track.scrollLeft,166);assert.equal(track.lastBehavior,'instant');
  assert.equal(track.firstElementChild,card);card.fire('click');assert.equal(quote,1);
  next.fire('click');next.fire('click');assert.equal(track.scrollLeft,360);
  assert.equal(next.getAttribute('aria-disabled'),'true');prev.fire('click');assert.equal(track.scrollLeft,194);
  track.scrollWidth=track.clientWidth;track.scrollLeft=0;mutate(track);
  assert.equal(next.getAttribute('aria-disabled'),'true');assert.equal(prev.getAttribute('aria-disabled'),'true');
});

test('selection changes reveal offscreen tabs; replacement and resize do not accumulate wrappers or observers',()=>{
  const {tracks,planner,Element,mutate,resized}=fixture();const old=tracks[5];
  old.children[0].setAttribute('aria-selected','false');old.children[3].setAttribute('aria-selected','true');
  mutate(old.children[3],{type:'attributes',attributeName:'aria-selected'});
  assert.ok(old.scrollLeft>0);
  const wrapper=old.parent;wrapper.remove();const fresh=new Element('div','sp-eng-task-nav');fresh.append(new Element('button'));planner.append(fresh);
  mutate(planner,{addedNodes:[fresh],removedNodes:[wrapper]});
  assert.equal(fresh.parent.children.length,3);assert.ok(resized.find(r=>r.el===old).disconnected);
  fresh.scrollWidth=fresh.clientWidth;resized.find(r=>r.el===fresh).fn();
  assert.equal(fresh.parent.children[2].getAttribute('aria-disabled'),'true');
});

test('CSS and integration contract: desktop-mode/tablet hero; scoped featured and no-wrap planner rails',()=>{
  assert.match(css,/@media \(min-width:48rem\) and \(width < 64rem\)\{\s*\.deck-in\{grid-template-columns:minmax\(0,1\.05fr\) minmax\(0,\.95fr\)/);
  // The original small-phone hero rule is not overwritten outside this range.
  assert.match(source('assets/store/store.css'),/\.deck-in\{grid-template-columns:minmax\(0,1fr\)\}/);
  assert.match(css,/#feat\.sr-rail-track\{[\s\S]*?grid-auto-flow:column/);
  assert.match(css,/\.sr-tab-rail>\.sr-rail-track:not\(\[hidden\]\)[\s\S]*?flex-wrap:nowrap/);
  assert.match(css,/data-sp-nav-mode=compact[^\n]*display:none/);
  assert.match(css,/\.sr-tab-rail:has\(>\.sr-rail-track\[hidden\]\)\{display:none\}/);
  assert.match(css,/@media\(max-width:47\.99rem\)[\s\S]*?grid-auto-columns:100%/);
  assert.ok(html.indexOf('scroll-rails.css')>html.indexOf('solution-workspace.css'));
  assert.ok(html.indexOf('scroll-rails.js')>html.indexOf('solution-workspace.js'));
  assert.match(ux,/container=anchor\.parentElement;\s*clearTaskGroups\(container\)/);
  assert.match(ux,/anchor\.before\(group\)/);assert.match(ux,/anchor\.after\(guide\)/);
  assert.match(ux,/\.sr-tab-rail > \.sp-ux-task-group/);
});


test('brand rail independently advances one whole card and follows live child changes',()=>{
 const {brands,feat,mutate,Element}=fixture(),[prev,track,next]=brands.parent.children;
 assert.equal(track,brands);assert.match(brands.parent.className,/sr-brand-rail/);
 assert.equal(next.getAttribute('aria-label'),'Scroll catalogue brands right');
 assert.equal(next.getAttribute('aria-controls'),'brands');assert.equal(track.getAttribute('aria-labelledby'),'h-br');
 assert.equal(prev.getAttribute('aria-disabled'),'true');next.fire('click');assert.equal(brands.scrollLeft,166);
 assert.equal(feat.scrollLeft,0);prev.fire('click');assert.equal(brands.scrollLeft,0);
 brands.scrollWidth=brands.clientWidth;mutate(brands);assert.equal(next.getAttribute('aria-disabled'),'true');
 brands.append(new Element('button','btile'));brands.scrollWidth=800;mutate(brands);
 assert.equal(next.getAttribute('aria-disabled'),'false');assert.equal(brands.parent.children.length,3);
 assert.match(css,/#brands>\.btile\{[\s\S]*?aspect-ratio:1/);
});
