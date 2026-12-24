/* Scoped storefront workspace. In-memory projects only; explicit download/import and quote-note handoff.
   No approval, product mutation, account access, payment or server-side file upload. */
(function(){
  'use strict';
  const M=globalThis.SriRangaPlanner,E=globalThis.SriRangaPlanExport,host=document.querySelector('#solution-workspace');
  if(!M||!E||!host)return;
  const $=s=>host.querySelector(s), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const button=(id,label,primary=false)=>'<button type="button" class="btn '+(primary?'':'o')+'" id="'+id+'">'+label+'</button>';
  const modeFromHash=()=>{const key=location.hash.slice(10);return location.hash.startsWith('#solution-')&&Object.hasOwn(M.modes,key)?key:null;};
  const projects=new Map();let current=null,version=0,drag=null,loadToken=0,iconToken=0,resizeObserver=null,taskObserver=null,scene=null,paletteDrag=null;
  const steps=['Requirements','Analysis','Design','Export & review'];
  const advancedGroups=[['floor','Floor & rooms'],['bim','BIM properties'],['engineering','Floor analysis'],['building','Building systems'],['coordination','MEP & cables'],['reference','Imports & recognition']];
  const advancedSide=side=>advancedGroups.some(([key])=>key===side);
  const isAdvanced=s=>s.key==='visual'&&s.editorOpen&&advancedSide(s.side);

  const makeState=(mode,extra={})=>({mode,values:M.defaults(mode),plan:null,drawings:null,notes:'',key:'logical',selected:null,blueprint:null,blueprintName:'',blueprintPlacement:null,wallCandidates:[],cadPending:null,cadPreview:null,dirty:false,edited:false,step:0,unlocked:0,group:'site',editorOpen:false,tool:'Select',side:'components',camera:{zoom:1,cx:500,cy:300},palettePage:0,paletteKind:'built-in',snapEnabled:true,ortho:false,azimuth:45,engineeringTasks:{},history:{},...extra});
  const state=mode=>{if(!projects.has(mode))projects.set(mode,makeState(mode));return projects.get(mode);};
  const status=message=>{const el=$('#sp-status');if(el)el.textContent=message;const advanced=$('#sp-eng-status');if(advanced)advanced.textContent=message;if(typeof toast==='function')toast(message);};
  const input=(f,v)=>{const [key,label,min,max,step]=f; if(key==='ha')return '<label><span>Firewall availability</span><select name="ha"><option value="0"'+(!Number(v)?' selected':'')+'>Single appliance</option><option value="1"'+(Number(v)?' selected':'')+'>High availability pair</option></select></label>';return '<label><span>'+esc(label)+'</span><input required name="'+key+'" type="number" min="'+min+'" max="'+max+'" step="'+step+'" value="'+esc(v)+'"></label>';};
  const groupKeys=s=>['site',...M.groupMap[s.mode]];
  function requirementForm(s){
    const keys=groupKeys(s),v=s.values;
    const site='<div class="fg sp-context"><label class="col-all"><span>Project or business name (optional)</span><input name="project" maxlength="120" value="'+esc(v.project)+'" placeholder="e.g. Bengaluru office"></label><label><span>Business needs / existing problems (optional)</span><textarea name="description" rows="3" maxlength="2000" placeholder="Current network, applications, downtime, budget or migration constraints">'+esc(v.description)+'</textarea></label><label><span>Representative room names (comma-separated)</span><textarea name="rooms" rows="3" maxlength="400" placeholder="Reception, work area, meeting room, IT rack">'+esc(v.rooms)+'</textarea></label></div>';
    return '<form id="sp-form" novalidate><div class="sp-form-head"><div><h3>Define your requirements</h3><p class="muted">Review each category. The values are examples; replace them with your actual site requirements.</p></div>'+button('sp-reset','Reset inputs')+'</div><div class="sp-category-bar" role="group" aria-label="Requirement categories">'+keys.map(k=>'<button type="button" data-sp-category="'+k+'" aria-pressed="'+(s.group===k)+'">'+esc(M.groups[k])+'</button>').join('')+'</div>'+keys.map(k=>'<section class="sp-field-card" data-sp-section="'+k+'"'+(s.group===k?'':' hidden')+'><h4>'+esc(M.groups[k])+'</h4>'+ (k==='site'?'<p class="note">Room names generate a proportioned office programme with proposed partitions and furnishings, not measured walls. Enter counts for one site; multiple sites assume identical requirements.</p>'+site:'')+'<div class="fg sp-fields">'+M.fields.filter(f=>f[6]===k).map(f=>input(f,v[f[0]])).join('')+'</div></section>').join('')+'<div class="sp-step-footer"><div class="sp-category-actions">'+button('sp-prev-category','Previous category')+button('sp-next-category','Next category')+'</div><button class="btn" type="submit">Continue to analysis</button></div></form>';
  }
  function selectCategory(k,focus=false){
    const s=current;if(!groupKeys(s).includes(k))return;s.group=k;
    host.querySelectorAll('[data-sp-section]').forEach(p=>p.hidden=p.dataset.spSection!==k);
    host.querySelectorAll('[data-sp-category]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.spCategory===k)));
    const keys=groupKeys(s),i=keys.indexOf(k);$('#sp-prev-category').disabled=i===0;$('#sp-next-category').disabled=i===keys.length-1;
    if(focus)host.querySelector('[data-sp-section="'+k+'"] input')?.focus();
  }
  function setStep(n,focus=true){
    const s=current;if(!s||n<0||n>s.unlocked||n>3)return;if(s.step===2&&n!==2&&!guardAdvanced(s))return;
    if(drag?.before&&s.drawings)s.drawings[s.key]=drag.before;s.step=n;drag=null;clearConnection(s);
    host.querySelectorAll('[data-sp-step]').forEach(b=>{
      const i=+b.dataset.spStep,blocked=i>s.unlocked;
      b.disabled=blocked;b.setAttribute('aria-disabled',String(blocked));b.setAttribute('aria-selected',String(i===n));b.tabIndex=i===n?0:-1;b.classList.toggle('done',i<n&&i<=s.unlocked);
    });
    host.querySelectorAll('[data-sp-panel]').forEach(p=>p.hidden=+p.dataset.spPanel!==n);
    $('#sp-progress').textContent='Step '+(n+1)+' of '+steps.length;
    if(n===2&&s.drawings)paintView();
    if(focus){$('#sp-steps').scrollIntoView?.({block:'start',behavior:'instant'});$('#sp-tab-'+n).focus({preventScroll:true});}
  }
  function advance(n){const s=current;if(!s.plan||s.dirty)return;s.unlocked=Math.max(s.unlocked,n);setStep(n);}
  function renderRoute(){
    const mode=modeFromHash();if(!mode){current=null;drag=null;++loadToken;++iconToken;resizeObserver?.disconnect();taskObserver?.disconnect();return;}
    if(current&&current.mode===mode)return;
    current=state(mode);drag=null;clearConnection(current);++loadToken;++iconToken;resizeObserver?.disconnect();taskObserver?.disconnect();
    const s=current;
    host.innerHTML='<div class="pg-hd sp-heading"><div><p class="kicker">Solution planning workspace</p><h2 tabindex="-1" id="sp-title">'+esc(M.modes[mode][0])+'</h2></div><p class="lead">'+esc(M.modes[mode][1])+'. Build and review a preliminary design before requesting a quote.</p></div><div class="sp-topbar"><p id="sp-progress" class="sp-progress"></p><label class="sp-import-button btn o s">Open saved project<input id="sp-import" type="file" accept=".json,application/json" aria-label="Open saved project (.json)"></label><details class="sp-privacy"><summary>Project privacy</summary><p>Requirements, uploaded icons and blueprints stay in memory. Save the project before refreshing. JSON includes custom icon pixels, but excludes blueprint backgrounds.</p></details></div><div class="subtabs sp-steps" id="sp-steps" role="tablist" aria-label="Solution planning steps">'+steps.map((label,i)=>'<button type="button" role="tab" data-sp-step="'+i+'" id="sp-tab-'+i+'" aria-controls="sp-panel-'+i+'"><span class="st-n">'+(i+1)+'</span><span>'+label+'</span></button>').join('')+'</div><p id="sp-status" class="sp-status" role="status" aria-live="polite"></p><section role="tabpanel" aria-labelledby="sp-tab-0" id="sp-panel-0" data-sp-panel="0" class="card sp-requirements">'+requirementForm(s)+'</section><section role="tabpanel" aria-labelledby="sp-tab-1" id="sp-panel-1" data-sp-panel="1" class="card sp-preview" hidden><div id="sp-result"></div><div class="sp-step-footer">'+button('sp-back-requirements','Back to requirements')+button('sp-to-design','Continue to design',true)+'</div></section><section role="tabpanel" aria-labelledby="sp-tab-2" id="sp-panel-2" data-sp-panel="2" class="card sp-design" hidden><div id="sp-design"></div><div class="sp-step-footer">'+button('sp-back-analysis','Back to analysis')+button('sp-to-export','Continue to export',true)+'</div></section><section role="tabpanel" aria-labelledby="sp-tab-3" id="sp-panel-3" data-sp-panel="3" class="card sp-docs" hidden><div id="sp-docs"></div><div class="sp-step-footer">'+button('sp-back-design','Back to design')+'</div></section>';
    host.querySelectorAll('[data-sp-step]').forEach(b=>b.addEventListener('click',()=>setStep(+b.dataset.spStep)));
    $('#sp-steps').addEventListener('keydown',ev=>{
      if(!['ArrowRight','ArrowLeft','ArrowUp','ArrowDown','Home','End'].includes(ev.key))return;ev.preventDefault();
      const n=ev.key==='Home'?0:ev.key==='End'?s.unlocked:Math.max(0,Math.min(s.unlocked,s.step+(['ArrowRight','ArrowDown'].includes(ev.key)?1:-1)));setStep(n);
    });
    $('#sp-back-requirements').addEventListener('click',()=>setStep(0));
    $('#sp-to-design').addEventListener('click',()=>advance(2));
    $('#sp-back-analysis').addEventListener('click',()=>setStep(1));
    $('#sp-to-export').addEventListener('click',()=>advance(3));
    $('#sp-back-design').addEventListener('click',()=>setStep(2));
    bindForm();selectCategory(s.group);renderResult();if(s.plan)renderDesign();setStep(Math.min(s.step,s.unlocked),false);
  }
  function bindForm(){
    const f=$('#sp-form'),s=current;
    const updateRequirements=()=>{
      // A browser may dispatch a late change when replacing a focused form on import.
      // Old/detached forms must never relock or navigate the newly imported project.
      if(current!==s||!f.isConnected)return;
      let changed=false;for(const [k,v] of new FormData(f)){if(String(s.values[k]??'')!==v)changed=true;s.values[k]=v;}
      if(changed&&s.plan){s.dirty=true;s.unlocked=0;setStep(0,false);$('#sp-status').textContent='Requirements updated. Generate the analysis again to unlock the next steps.';}
    };
    f.addEventListener('input',updateRequirements);f.addEventListener('change',updateRequirements);
    const revealInvalid=(only=false)=>{
      const invalid=[...f.elements].find(el=>typeof el.checkValidity==='function'&&!el.checkValidity()&&(!only||el.closest('[data-sp-section]')?.dataset.spSection===s.group));
      if(!invalid)return false;
      const group=invalid.closest('[data-sp-section]');if(group)selectCategory(group.dataset.spSection);
      invalid.reportValidity();invalid.focus();status('Check the highlighted requirement field.');return true;
    };
    host.querySelectorAll('[data-sp-category]').forEach(b=>b.addEventListener('click',()=>selectCategory(b.dataset.spCategory)));
    $('#sp-prev-category').addEventListener('click',()=>selectCategory(groupKeys(s)[groupKeys(s).indexOf(s.group)-1],true));
    $('#sp-next-category').addEventListener('click',()=>{if(!revealInvalid(true))selectCategory(groupKeys(s)[groupKeys(s).indexOf(s.group)+1],true);});
    f.addEventListener('submit',ev=>{
      ev.preventDefault();if(revealInvalid())return;
      if(s.plan&&!s.dirty){advance(1);return;}
      let p;try{p=M.calculate(s.mode,{...s.values,...Object.fromEntries(new FormData(f))});}catch(err){status(err.message);$('#sp-status').scrollIntoView?.({block:'nearest'});return;}
      if(s.edited&&!confirm('Generating a new suggestion replaces your edited diagrams. Continue?'))return;
      s.plan=p;s.blueprintPlacement=null;s.wallCandidates=[];s.cadPending=null;s.cadPreview=null;s.values={...p.r};s.drawings=M.diagrams(p);s.selected=null;s.dirty=false;s.edited=false;s.key='logical';if(advancedSide(s.side))s.side='components';s.history={};s.tool='Select';s.camera={zoom:1,cx:500,cy:300};s.palettePage=0;s.paletteKind='built-in';
      renderResult();renderDesign();advance(1);status('Suggested plan generated. Review the analysis before continuing to design.');
    });
    $('#sp-reset').addEventListener('click',()=>{
      if((s.plan||s.values.description)&&!confirm('Reset this solution’s requirements and plan? Download it first if you need a copy.'))return;
      ++loadToken;projects.delete(s.mode);current=null;renderRoute();status('Example requirements restored.');
    });
    $('#sp-import').addEventListener('change',async ev=>{
      const file=ev.target.files[0],token=++loadToken;if(!file)return;
      try{
        if(file.size>1024*1024)throw Error('Project file must be under 1 MB.');
        const data=M.importProject(JSON.parse(await file.text()));if(token!==loadToken)return;
        const mode=data.plan.mode, previous=projects.get(mode);
        if(previous&&(previous.plan||previous.values.description)&&!confirm('Replace the existing '+M.modes[mode][0]+' project with this saved draft?'))return;
        projects.set(mode,makeState(mode,{values:{...data.plan.r},plan:data.plan,drawings:data.drawings,notes:data.notes,edited:true,step:1,unlocked:1}));
        current=null;location.hash='solution-'+mode;renderRoute();setStep(1,false);status('Project opened. Re-select any private blueprint image to restore its background.');
      }catch(err){if(token===loadToken)status('Could not open project: '+err.message);}
      finally{ev.target.value='';}
    });
  }
  function list(items){return '<ul class="sp-list">'+items.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>';}
  function renderResult(){
    const s=current,el=$('#sp-result');
    if(!s.plan){el.innerHTML='<p class="kicker">Your planning output</p><h3>Start with a requirement</h3><p>Complete the fields and generate the suggested plan. You’ll receive the calculations, an indicative equipment schedule, risks, security controls and three editable architecture views.</p><div class="sp-flow"><div><strong>Requirements</strong><span>Site, workload and capacity</span></div><div><strong>Analysis</strong><span>Transparent sizing and constraints</span></div><div><strong>Design</strong><span>Logical, physical and floor concept</span></div><div><strong>Review</strong><span>Branded files and Sri Ranga review</span></div></div><p class="note">'+esc(M.disclaimer)+'</p>';return;}
    const p=s.plan;
    el.innerHTML='<h3>Analysis and recommendations</h3><p><strong>'+esc(p.r.project||M.modes[s.mode][0])+'</strong> · '+p.r.users+' users/site · '+p.r.sites+' site(s)</p><p class="sp-warning" id="sp-stale"'+(s.dirty?'':' hidden')+'>Inputs changed. Generate again before exporting or sharing. The displayed results reflect the last generated values.</p><div class="sp-metrics">'+p.metrics.map(m=>'<div class="sp-metric"><span>'+esc(m.label)+'</span><strong>'+esc(m.value)+'</strong><small>'+esc(m.detail)+'</small></div>').join('')+'</div><h4>Indicative equipment schedule (all sites)</h4><div class="tw sp-table"><table><thead><tr><th scope="col">Component</th><th scope="col">Qty</th><th scope="col">Selection guidance</th></tr></thead><tbody>'+p.bom.map(b=>'<tr><td>'+esc(b.name)+'</td><td>'+esc(b.qty)+' '+esc(b.unit)+'</td><td>'+esc(b.spec)+'</td></tr>').join('')+'</tbody></table></div><details class="sp-group" open><summary>Assumptions and validation risks</summary>'+list([...p.assumptions,...p.risks])+'</details><details class="sp-group"><summary>Security architecture</summary>'+list(p.security)+'</details><details class="sp-group"><summary>Implementation and acceptance checklist</summary><ol class="sp-list">'+p.actions.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ol></details><p class="note">'+esc(p.disclaimer)+'</p><a class="btn o" href="#products">Explore products (no automatic SKU selection)</a>';
  }
  // Original geometric toolbar glyphs, using the existing Sri Ranga button tokens.
  const toolPaths={Select:'M5 3l13 10-6 1-3 6z',Pan:'M8 12V6a2 2 0 014 0v4-6a2 2 0 014 0v6-3a2 2 0 014 0v7a7 7 0 01-7 7h-1a6 6 0 01-5-3l-3-5a2 2 0 013-2l1 1',Connect:'M5 7h5m4 10h5M10 7v4a2 2 0 002 2h2v4M3 5h4v4H3zm14 10h4v4h-4z',Room:'M4 4h16v16H4zM4 12h7v8m0-8h3',Rectangle:'M4 5h16v14H4z',Wall:'M3 6h18v12H3zM3 12h18M9 6v6m6 0v6',Door:'M4 20V4h12v16M4 20l12-7v-9',Window:'M3 6h18v12H3zM3 10h18M3 14h18m9-8v12',Dimension:'M4 5v14m16-14v14M4 12h16m-12-3-4 3 4 3m8-6 4 3-4 3',Passage:'M3 6h5v12H3zm13 0h5v12h-5zM10 12h4',Obstacle:'M4 4h16v16H4zM4 9l5-5M4 15 15 4m-9 16L20 6m-8 14 8-8m-2 8 2-2',Line:'M4 19 20 5',Text:'M4 5h16m-8 0v14m-4 0h8',Furniture:'M4 5h16v9H4zM8 14v6m8-6v6M9 8h6v3H9z',Undo:'M9 5 4 10l5 5M4 10h10a6 6 0 0 1 6 6v2',Redo:'M15 5l5 5-5 5m5-5H10a6 6 0 0 0-6 6v2',Reset:'M4 12a8 8 0 1 0 2-6M4 4v6h6',Snap:'M4 3v9a8 8 0 0 0 16 0V3h-5v9a3 3 0 0 1-6 0V3z',Ortho:'M4 4v16h16M8 16v-5h5',Fit:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5'};
  const toolGlyph=t=>'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+toolPaths[t]+'"/></svg>';
  const toolButton=(t,attr,label=t,id='')=>'<button type="button" class="btn o s sp-icon-tool" '+attr+(id?' id="'+id+'"':'')+' aria-label="'+esc(label)+'" data-tooltip="'+esc(label)+'" title="'+esc(label)+'">'+toolGlyph(t)+'</button>';
  const toolGroups=[['Select','Pan','Connect'],['Room','Rectangle','Wall','Door','Window','Furniture'],['Dimension','Passage','Obstacle','Line','Text']];
  const optionalNumber=(name,label,min,max,value,step='any')=>'<label><span>'+label+'</span><input name="'+name+'" type="number" min="'+min+'" max="'+max+'" step="'+step+'" value="'+(value??'')+'" placeholder="Default"></label>';
  const tools=['Select','Pan','Connect','Room','Rectangle','Wall','Door','Window','Dimension','Passage','Obstacle','Line','Text','Furniture'];
  const hint={Furniture:'Draw a scaled furniture footprint, then choose the symbol in Properties. Furniture is decorative, not a cable obstruction.',Obstacle:'Draw a solid rectangular no-cable zone within the floor. Routing avoids its area and clearance.',Passage:'Drag along a confirmed wall to mark a user-approved cable opening. The endpoints snap to the wall.',Room:'Draw a room within the scaled floor, then enter exact metre dimensions in Properties.',Door:'Drag along the wall to draw a door and swing.',Window:'Drag along a wall to draw a window.',Dimension:'Drag between two points to measure distance on the scaled floor.',Pan:'Drag anywhere to move the canvas. Wheel or pinch to zoom.',Select:'Drag empty space to pan; drag an object to move. Selected floor drawings have square resize handles; circular device handles connect.',Connect:'Click an edge handle, then click another handle; or drag between the handles.',Rectangle:'Drag to draw a room or zone rectangle.',Wall:'Drag to draw a wall segment.',Line:'Drag to draw a line or cable route.',Text:'Click to place a text annotation; rename it in the inspector.'};
  const copy=d=>JSON.parse(JSON.stringify(d));
  function clearConnection(s){s.connectFrom=null;s.portDraft=null;s.hoverPort=null;}
  const portLabels={nw:'Top left',n:'Top',ne:'Top right',e:'Right',se:'Bottom right',s:'Bottom',sw:'Bottom left',w:'Left'};
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,Math.round(v)));
  const drawingLimit=s=>s.key==='visual'?M.shapeLimit:100;
  const marks=d=>d.shapes||(d.shapes=[]);
  const hist=s=>s.history[s.key]||(s.history[s.key]={undo:[],redo:[]});
  function remember(s,before){const h=hist(s);h.undo.push(before);if(h.undo.length>30)h.undo.shift();h.redo=[];s.edited=true;}
  function mutate(message,fn){const s=current,before=copy(s.drawings[s.key]);try{fn();if(s.key==='visual')M.reconcileBim(s.plan,s.drawings[s.key]);}catch(err){s.drawings[s.key]=before;paintView();status(err.message);return false;}remember(s,before);paintView();status(message);return true;}
  function historyMove(direction){const s=current,h=hist(s),from=h[direction],to=h[direction==='undo'?'redo':'undo'];if(!from.length)return;to.push(copy(s.drawings[s.key]));s.drawings[s.key]=from.pop();s.edited=true;s.selected=null;s.linkIndex=-1;clearConnection(s);paintView();status(direction==='undo'?'Change undone.':'Change restored.');}
  function freshId(d){let id;do{id='custom'+(++version);}while(d.nodes.some(x=>x.id===id)||(d.shapes||[]).some(x=>x.id===id)||(d.icons||[]).some(x=>x.id===id));return id;}
  const getSelection=(s,d)=>d.nodes.find(n=>n.id===s.selected)||(d.shapes||[]).find(n=>n.id===s.selected);
  function addComponent(type,point=null,asset=null){
    const s=current,d=s.drawings[s.key];if(d.nodes.length>=80)return status('Limit: 80 components per diagram.');
    const {w,h}=E.nodeBounds(s.key,{type});let pos;
    for(let y=85;y<=545&&!pos;y+=h+12)for(let x=85;x<=915;x+=w+12)if(!d.nodes.some(n=>{const b=E.nodeBounds(s.key,n);return Math.abs(n.x-x)<(w+b.w)/2+6&&Math.abs(n.y-y)<(h+b.h)/2+6;})){pos={x,y};break;}
    const id=freshId(d);mutate((asset?.name||type)+' added.',()=>{d.nodes.push({id,type,label:asset?.name||type,...(point?{x:clamp(point.x,85,915),y:clamp(point.y,45,555)}:pos||{x:500,y:300}),...(asset?{iconId:asset.id}:{})});s.selected=id;if(!point)s.side='inspector';s.tool='Select';});
  }
  function newMark(type,x,y,x2,y2){
    const s=current,d=s.drawings[s.key],f=['Room','Passage','Obstacle','Furniture'].includes(type)&&s.key==='visual'&&d.scaled?M.floorGeometry(s.plan):null;
    const limit=(v,axis)=>f?Math.max(f[axis],Math.min(f[axis]+f[axis==='x'?'w':'h'],v)):clamp(v,axis==='x'?10:35,axis==='x'?990:580);
    return {id:freshId(d),type,label:type==='Furniture'?'':type==='Obstacle'?'No-cable zone':type==='Rectangle'?'New zone':type==='Room'?'New room':type==='Text'?'New annotation':'',x1:limit(x,'x'),y1:limit(y,'y'),x2:limit(x2,'x'),y2:limit(y2,'y'),...(type==='Furniture'?{furnitureKind:'desk'}:{})};
  }
  const nearShape=(sh,p)=>{
    const x=Math.min(sh.x1,sh.x2),y=Math.min(sh.y1,sh.y2),r=Math.max(sh.x1,sh.x2),b=Math.max(sh.y1,sh.y2);
    if(['Rectangle','Room','Obstacle','Furniture'].includes(sh.type)){const inBox=p.x>=x-5&&p.x<=r+5&&p.y>=y-5&&p.y<=b+5;return inBox&&(Math.min(Math.abs(p.x-x),Math.abs(p.x-r),Math.abs(p.y-y),Math.abs(p.y-b))<=8||p.y<=y+20);}
    if(sh.type==='Text')return Math.abs(p.y-sh.y1)<16&&p.x>=sh.x1-8&&p.x<sh.x1+210;
    const dx=sh.x2-sh.x1,dy=sh.y2-sh.y1,t=Math.max(0,Math.min(1,((p.x-sh.x1)*dx+(p.y-sh.y1)*dy)/(dx*dx+dy*dy||1)));
    return Math.hypot(p.x-sh.x1-t*dx,p.y-sh.y1-t*dy)<10;
  };
  function renderDesign(){
    const s=current;if(!s.plan)return;
    const d=$('#sp-design'),docs=$('#sp-docs');resizeObserver?.disconnect();taskObserver?.disconnect();scene=document.createElement('canvas');
    d.innerHTML='<div class="sp-form-head"><div><h3>Review your architecture</h3><p class="muted">Use the suggested plans or customise each independent view. Diagram changes are annotations, not recalculated equipment quantities.</p></div>'+button('sp-editor-toggle','Edit diagram',true)+'</div><div class="subtabs sp-viewbar" role="tablist" aria-label="Architecture views">'+Object.entries(M.diagramNames).map(([k,label])=>'<button type="button" role="tab" id="sp-view-'+k+'" aria-controls="sp-diagram" data-sp-view="'+k+'">'+esc(k==='logical'?'Logical network':k==='physical'?'Physical infrastructure':'Floor layout')+'</button>').join('')+'</div><p class="note" id="sp-view-note"></p><div id="sp-workspace-switch" class="sp-workspace-switch" role="group" aria-label="Floor layout workspace"><button type="button" id="sp-diagram-workspace" class="btn o" aria-pressed="true">Diagram editor</button><button type="button" id="sp-engineering-workspace" class="btn o" aria-pressed="false">Engineering workspace</button></div><section id="sp-advanced-workspace" class="sp-advanced-workspace" hidden aria-label="Engineering workspace"><div class="sp-eng-head"><div><h3>Engineering workspace</h3><p class="note">Review one task at a time. Changes remain in the current editable project.</p></div><div class="sp-eng-actions" role="group" aria-label="Engineering history">'+toolButton('Undo','','Undo engineering change','sp-eng-undo')+toolButton('Redo','','Redo engineering change','sp-eng-redo')+'</div></div><nav class="sp-eng-nav" aria-label="Engineering categories">'+advancedGroups.map(([key,label])=>'<button type="button" data-sp-side="'+key+'" aria-pressed="false">'+label+'</button>').join('')+'</nav><div class="sp-eng-mobile-navigation"><label><span>Engineering category</span><select id="sp-mobile-eng-category">'+advancedGroups.map(([key,label])=>'<option value="'+key+'">'+label+'</option>').join('')+'</select></label><label id="sp-mobile-task-field"><span>Task</span><select id="sp-mobile-eng-task"></select></label></div><p id="sp-eng-status" class="sp-eng-status" role="status" aria-live="polite"></p><div id="sp-eng-task-nav" class="sp-eng-task-nav" role="tablist" aria-label="Engineering tasks"></div><div id="sp-advanced-controls"></div><div id="sp-reference-controls" hidden><div class="sp-reference-layout"><div id="sp-reference-forms"></div><figure class="sp-reference-preview"><figcaption>Floor preview · reviewed features and proposed geometry</figcaption><canvas id="sp-engineering-preview" width="1000" height="600" role="img" aria-label="Floor blueprint and candidate geometry preview"></canvas></figure></div></div><div id="sp-review-controls" hidden></div></section><div class="sp-editor-tools" id="sp-editor-tools" hidden><div class="sp-toolbar" role="group" aria-label="Drawing tools">'+toolGroups.map((group,i)=>'<div class="sp-tool-cluster" role="group" aria-label="'+['Navigation and links','Architectural drawing','Dimensions and annotations'][i]+'">'+group.map(t=>toolButton(t,'data-sp-tool="'+t+'" aria-pressed="false"')).join('')+'</div>').join('')+'<div class="sp-tool-cluster sp-floor-aids" role="group" aria-label="Floor drawing alignment">'+toolButton('Snap','aria-pressed="true"','Snap to 0.1 m and wall endpoints','sp-snap')+toolButton('Ortho','aria-pressed="false"','Orthogonal wall drawing','sp-ortho')+'</div><div class="sp-tool-cluster sp-history-tools" role="group" aria-label="Diagram history">'+toolButton('Undo','','Undo','sp-undo')+toolButton('Redo','','Redo','sp-redo')+toolButton('Reset','','Reset diagrams','sp-restore')+'</div></div><p id="sp-tool-hint" class="note"></p></div><div class="sp-designer" id="sp-designer"><div class="sp-board"><div class="sp-board-top"><span id="sp-board-name"></span><div class="sp-zoom-controls" role="group" aria-label="Diagram zoom"><button type="button" class="btn o s" id="sp-zoom-out" aria-label="Zoom out">−</button><output id="sp-zoom" aria-live="polite">100%</output><button type="button" class="btn o s" id="sp-zoom-in" aria-label="Zoom in">+</button>'+toolButton('Fit','','Fit diagram','sp-fit')+'</div></div><div class="sp-diagram-wrap" id="sp-diagram" role="tabpanel" tabindex="0"><canvas id="sp-canvas" width="1000" height="600" role="img" aria-label="Architecture diagram. Use the component and connection inspector for an accessible text alternative."></canvas></div><p class="note" id="sp-grid-note" hidden>Drag empty space to pan · Scroll or pinch to zoom · Connect via the eight edge handles · Editor aids are excluded from downloads.</p><span class="sp-connection-live" id="sp-connection-live" role="status" aria-live="polite"></span></div><aside class="sp-editor" id="sp-editor" hidden><div class="sp-inspector-tabs" role="group" aria-label="Design panels">'+[['components','Icons'],['inspector','Properties'],['connections','Links'],['drawings','Drawing tools']].map(([key,label])=>'<button type="button" data-sp-side="'+key+'" aria-pressed="false">'+label+'</button>').join('')+'</div><div id="sp-edit-controls"></div></aside></div><details class="sp-group sp-blueprint sp-3d" id="sp-3d" hidden><summary>Height-aware 3D cable review</summary><p class="note">Rotate the view to review this floor. Edit dimensions, heights and links on the 2D board. Gold: copper; blue: fibre. Unresolved routes are not drawn.</p><label class="sp-angle"><span>View rotation <output id="sp-3d-value">45°</output></span><input type="range" id="sp-3d-angle" min="0" max="360" value="45" step="5" aria-label="Rotate isometric floor view"></label><canvas id="sp-3d-canvas" width="1000" height="600" role="img" aria-label="Isometric wall, obstacle and estimated cable routes"></canvas></details><details class="sp-group sp-blueprint" id="sp-blueprint" hidden><summary>Optional reference blueprint</summary><p class="note">PNG/JPEG/WebP, up to 8 MB. The image stays in memory. Fit automatically, or enter the known full-image width and position in metres for manual alignment. No image-based measurement or survey is performed.</p><label><span>Choose reference image</span><input id="sp-file" type="file" accept="image/png,image/jpeg,image/webp"></label><div class="sp-blueprint-row"><p id="sp-file-name" class="note">'+esc(s.blueprintName||'No blueprint selected')+'</p>'+button('sp-remove-image','Remove image')+'</div><div id="sp-blueprint-placement"></div></details><details class="sp-group sp-blueprint" id="sp-cad" hidden><summary>Import editable CAD / BIM floor</summary><p class="note">ASCII DXF or simplified IFC4 STEP up to 2 MB. IFC supports rectangular vertical wall, space and proxy extrusions from one storey only. Review all objects; proxy geometry is not necessarily an obstruction. Native binary DWG is not supported: use your CAD application to export an ASCII DXF or simplified IFC4 file.</p><label><span>Choose CAD file</span><input id="sp-cad-file" type="file" accept=".dxf,.ifc,.dwg,application/dxf,application/x-step"></label><div id="sp-cad-panel"></div></details>';
    docs.innerHTML='<div class="sp-form-head"><div><h3>Save, export and request review</h3><p class="muted">Your preliminary sizing, assumptions, security, acceptance plan and all three diagrams are included in the branded report.</p></div></div><label class="sp-notes"><span>Additional plan notes (optional)</span><textarea id="sp-notes" rows="3" maxlength="4000" placeholder="Add design decisions or customer review notes">'+esc(s.notes)+'</textarea></label><div id="sp-export-controls"><h4>Download your plan</h4><div class="sp-export-grid">'+[['sp-pdf','PDF report','Share a draft with your team.'],['sp-docx','Word (.docx)','Editable report text and tables.'],['sp-json','Project (.json)','Reopen and edit all drawings in this planner.'],['sp-dxf','CAD floor (.dxf)','Editable working-floor geometry in metres; draft only.'],['sp-ifc','BIM coordination (.ifc)','IFC4 working-floor wall, room, obstacle and calculated cable geometry.'],['sp-building-ifc','Building BIM (.ifc)','All saved storeys, service envelopes, slabs, trays and estimated cables. Geometry-only coordination exchange.']].map(([id,label,desc])=>'<article class="sp-export-card"><h4>'+label+'</h4><p>'+desc+'</p>'+button(id,id==='sp-json'?'Save editable project':'Download '+(id==='sp-pdf'?'PDF':id==='sp-dxf'?'DXF':['sp-ifc','sp-building-ifc'].includes(id)?'IFC':'Word'),id==='sp-pdf')+'</article>').join('')+'</div><h4>Next steps</h4><div class="sp-export-grid">'+[['sp-review','Engineering review','Open your account with a draft requirement.','Continue to review'],['sp-audit','Network audit','Arrange a site assessment.','Book an audit'],['sp-quote','Request a quotation','Add your sizing summary to quote notes.','Add sizing to quote notes']].map(([id,label,desc,cta])=>'<article class="sp-export-card"><h4>'+label+'</h4><p>'+desc+'</p>'+button(id,cta)+'</article>').join('')+'</div></div><p class="note">PDF and Word include the reference image if selected, without editing dots or selection outlines. JSON includes custom icons and room geometry, but excludes blueprints. Reports are drafts, not quotations. Nothing is submitted automatically; review sensitive content before sharing. Use the existing Requirements attachment limit (5 MB).</p>';
    const buildingReview=document.createElement('details');buildingReview.id='sp-building-review';buildingReview.className='sp-group sp-blueprint sp-3d';buildingReview.hidden=true;
    buildingReview.innerHTML='<summary>Multi-floor 3D cable review</summary><p class="note">Saved storeys only. Preliminary paths through approved risers; not construction or clash certification.</p><label><span>View rotation <output id="sp-building-wide-angle-value">45°</output></span><input id="sp-building-wide-angle" type="range" min="0" max="360" step="5" value="45" aria-label="Rotate multi-floor cable view"></label><canvas class="sp-building-canvas" id="sp-building-wide-canvas" width="1000" height="600" role="img" aria-label="Multi-floor cable routing projection"></canvas>';
    $('#sp-3d').after(buildingReview);
    $('#sp-reference-forms').append($('#sp-blueprint'),$('#sp-cad'));
    $('#sp-review-controls').innerHTML='<div id="sp-review-single"></div><div id="sp-review-building"></div>';$('#sp-review-single').append($('#sp-3d'));$('#sp-review-building').append(buildingReview);
    $('#sp-blueprint').open=$('#sp-cad').open=$('#sp-3d').open=true;
    $('#sp-diagram-workspace').addEventListener('click',()=>{if(!guardAdvanced(s))return;s.side=s.lastDiagramSide||'components';s.tool='Select';clearConnection(s);paintView();$('#sp-diagram-workspace').focus({preventScroll:true});});
    $('#sp-engineering-workspace').addEventListener('click',()=>{if(!isAdvanced(s)){s.lastDiagramSide=s.side;s.side=s.lastEngineeringSide||'floor';s.editorOpen=true;s.tool='Select';clearConnection(s);drag=null;paintView();}$('#sp-engineering-workspace').focus({preventScroll:true});});
    $('#sp-mobile-eng-category').addEventListener('change',ev=>{const value=ev.target.value;host.querySelector('[data-sp-side="'+value+'"]')?.click();ev.target.value=s.side;});
    $('#sp-eng-undo').addEventListener('click',()=>historyMove('undo'));$('#sp-eng-redo').addEventListener('click',()=>historyMove('redo'));

    $('#sp-building-wide-angle').addEventListener('input',ev=>{if(s.drawings.visual.building){$('#sp-building-wide-angle-value').textContent=ev.target.value+'°';E.building3d($('#sp-building-wide-canvas'),s.plan,s.drawings.visual.building,{azimuth:+ev.target.value});}});
    $('#sp-notes').addEventListener('input',ev=>s.notes=ev.target.value);
    d.querySelectorAll('[data-sp-view]').forEach(b=>b.addEventListener('click',()=>{if(b.dataset.spView!==s.key&&!guardAdvanced(s))return;s.key=b.dataset.spView;s.selected=null;s.linkIndex=-1;s.linkPane=null;clearConnection(s);s.tool='Select';s.camera={zoom:1,cx:500,cy:300};s.palettePage=0;s.paletteKind='built-in';if(advancedSide(s.side)&&s.key!=='visual')s.side='components';drag=null;paintView();}));
    d.querySelector('.sp-viewbar').addEventListener('keydown',ev=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(ev.key))return;ev.preventDefault();const keys=Object.keys(M.diagramNames),i=keys.indexOf(s.key),next=ev.key==='Home'?0:ev.key==='End'?keys.length-1:(i+(['ArrowRight','ArrowDown'].includes(ev.key)?1:-1)+keys.length)%keys.length;$('#sp-view-'+keys[next]).click();$('#sp-view-'+keys[next]).focus();});
    $('#sp-editor-toggle').addEventListener('click',()=>{s.editorOpen=!s.editorOpen;if(!s.editorOpen)s.camera={zoom:1,cx:500,cy:300};s.tool='Select';clearConnection(s);s.selected=null;drag=null;paintView();});
    d.querySelectorAll('[data-sp-tool]').forEach(b=>b.addEventListener('click',()=>{s.tool=b.dataset.spTool;clearConnection(s);drag=null;paintView();}));
    d.querySelectorAll('[data-sp-side]').forEach(b=>b.addEventListener('click',()=>{const next=b.dataset.spSide;if(next===s.side)return;if(!guardAdvanced(s))return;if(advancedSide(next)&&s.key!=='visual')return;if(!advancedSide(s.side))s.lastDiagramSide=s.side;$('#sp-eng-status').textContent='';s.side=next;if(advancedSide(next)){s.editorOpen=true;s.lastEngineeringSide=next;s.tool='Select';clearConnection(s);drag=null;}renderEditor();$('#sp-edit-controls').scrollTop=0;}));
    $('#sp-snap').addEventListener('click',()=>{s.snapEnabled=!s.snapEnabled;paintView();});$('#sp-ortho').addEventListener('click',()=>{s.ortho=!s.ortho;paintView();});
    $('#sp-3d-angle').addEventListener('input',ev=>{s.azimuth=+ev.target.value;$('#sp-3d-value').textContent=s.azimuth+'°';if(!$('#sp-3d').hidden)E.diagram3d($('#sp-3d-canvas'),s.drawings.visual,s.plan,{azimuth:s.azimuth});});
    $('#sp-undo').addEventListener('click',()=>historyMove('undo'));
    $('#sp-redo').addEventListener('click',()=>historyMove('redo'));
    $('#sp-restore').addEventListener('click',()=>{if(!confirm('Reset all three architecture diagrams to the generated suggestion?'))return;s.drawings=M.diagrams(s.plan);s.wallCandidates=[];s.cadPending=null;s.cadPreview=null;s.history={};s.selected=null;clearConnection(s);s.edited=false;s.paletteKind='built-in';s.palettePage=0;s.camera={zoom:1,cx:500,cy:300};paintView();status('Suggested diagrams restored.');});
    $('#sp-zoom-in').addEventListener('click',()=>zoomAt(s,1.25));$('#sp-zoom-out').addEventListener('click',()=>zoomAt(s,1/1.25));$('#sp-fit').addEventListener('click',()=>{s.camera={zoom:1,cx:500,cy:300};drawViewport(s);});
    $('#sp-file').addEventListener('change',loadBlueprint);$('#sp-cad-file').addEventListener('change',loadCad);
    $('#sp-remove-image').addEventListener('click',()=>{++loadToken;s.blueprint=null;s.blueprintSourceSize=null;s.blueprintName='';s.blueprintPlacement=null;s.wallCandidates=[];$('#sp-file').value='';paintView();status('Blueprint removed.');});
    for(const [id,fmt] of [['sp-pdf','pdf'],['sp-docx','docx'],['sp-json','json'],['sp-dxf','dxf'],['sp-ifc','ifc'],['sp-building-ifc','building-ifc']])$('#'+id).addEventListener('click',()=>{if(s.dirty)return;try{E.exportFile(fmt,s.plan,s.drawings,s.notes,s.blueprint,s.blueprintPlacement);status('Draft '+fmt.toUpperCase()+' download requested.');}catch(err){status('Export failed: '+err.message);}});
    $('#sp-review').addEventListener('click',()=>handoff('review'));
    $('#sp-audit').addEventListener('click',()=>handoff('audit'));
    $('#sp-quote').addEventListener('click',()=>handoff('quote'));
    bindCanvas(s);paintView();if(globalThis.MutationObserver){taskObserver=new MutationObserver(()=>paginateEngineering());taskObserver.observe($('#sp-advanced-workspace'),{childList:true,subtree:true});paginateEngineering();}if(globalThis.ResizeObserver){resizeObserver=new ResizeObserver(()=>{if(current===s&&s.step===2)drawViewport(s);});resizeObserver.observe($('#sp-diagram'));}
  }
  function connectNodes(from,to,label='',style='Cable',fromPort='',toPort=''){
    const s=current,d=s.drawings[s.key];
    if(!from||!to||from===to||!d.nodes.some(n=>n.id===from)||!d.nodes.some(n=>n.id===to))return status('Choose two different components.');
    if([fromPort,toPort].some(port=>port&&!M.portIds.includes(port)))return status('Choose a valid connection anchor.');
    const proposed={from,to,label,style,...(fromPort?{fromPort}:{}),...(toPort?{toPort}:{})};
    const pair=d.links.filter(l=>l.from===from&&l.to===to||l.from===to&&l.to===from);
    const duplicate=pair.find(l=>M.linkKey(l)===M.linkKey(proposed)),legacy=fromPort&&toPort&&pair.find(l=>!l.fromPort&&!l.toPort);
    if(duplicate){clearConnection(s);drawViewport(s);return status('This exact link already exists. Edit it in Links.');}
    // Attach a generated automatic link to the chosen handles rather than
    // silently creating a second connection between existing devices.
    if(legacy){mutate('Existing connection attached to the selected anchors.',()=>{if(legacy.from===from){legacy.fromPort=fromPort;legacy.toPort=toPort;}else{legacy.fromPort=toPort;legacy.toPort=fromPort;}clearConnection(s);s.side='connections';s.linkPane='edit';s.linkIndex=d.links.indexOf(legacy);});$('#sp-edit-controls').scrollTop=0;return;}
    if(d.links.length>=200){clearConnection(s);drawViewport(s);return status('Limit: 200 connections per diagram.');}
    mutate('Connection added.',()=>{d.links.push(proposed);clearConnection(s);s.side='connections';s.linkPane='edit';s.linkIndex=d.links.length-1;});$('#sp-edit-controls').scrollTop=0;
  }
  // The visible canvas is a camera over an unchanged 1000×600 world, not a scrolling element.
  function transform(s){
    const b=$('#sp-diagram').getBoundingClientRect(),w=b.width||1000,h=b.height||600,scale=Math.min(w/1000,h/600)*s.camera.zoom;
    return {b,w,h,scale,x:w/2-s.camera.cx*scale,y:h/2-s.camera.cy*scale};
  }
  function worldPoint(s,clientX,clientY){const t=transform(s);return {x:(clientX-t.b.left-t.x)/t.scale,y:(clientY-t.b.top-t.y)/t.scale};}
  const boundedCamera=s=>{s.camera.cx=Math.max(0,Math.min(1000,s.camera.cx));s.camera.cy=Math.max(0,Math.min(600,s.camera.cy));};
  function zoomAt(s,factor,clientX,clientY){
    const t=transform(s),x=clientX??t.b.left+t.w/2,y=clientY??t.b.top+t.h/2,p=worldPoint(s,x,y);
    s.camera.zoom=Math.max(.75,Math.min(8,s.camera.zoom*factor));const scale=transform(s).scale;
    s.camera.cx=p.x-(x-t.b.left-t.w/2)/scale;s.camera.cy=p.y-(y-t.b.top-t.h/2)/scale;boundedCamera(s);drawViewport(s);
  }
  const screenPoint=(p,t)=>({x:t.x+p.x*t.scale,y:t.y+p.y*t.scale});
  function hitPort(s,clientX,clientY,touch=false){
    if(!s.editorOpen||!['Select','Connect'].includes(s.tool))return null;
    const t=transform(s),x=clientX-t.b.left,y=clientY-t.b.top,limit=touch?13:9;let hit=null;
    for(const n of [...s.drawings[s.key].nodes].reverse())for(const id of M.portIds){
      const p=screenPoint(E.nodePort(s.key,n,id),t),distance=Math.hypot(x-p.x,y-p.y),bounds=E.nodeBounds(s.key,n),hitRadius=Math.min(limit,Math.max(4,Math.min(bounds.w,bounds.h)*t.scale*.22));
      if(distance<=hitRadius&&(!hit||distance<hit.distance))hit={node:n.id,port:id,distance};
    }return hit;
  }
  const rectShape=sh=>['Room','Rectangle','Obstacle','Furniture'].includes(sh.type);
  function shapeHandles(s){
    const d=s.drawings[s.key],sh=(d.shapes||[]).find(sh=>sh.id===s.selected);
    if(!s.editorOpen||s.key!=='visual'||s.tool!=='Select'||!d.scaled||!sh||!['Room','Rectangle','Obstacle','Furniture','Wall','Line','Door','Window','Dimension'].includes(sh.type))return [];
    const pairs=rectShape(sh)?[['x1','y1'],['x2','y1'],['x2','y2'],['x1','y2']]:[['x1','y1'],['x2','y2']];
    return pairs.map(([x,y])=>({sh,x,y,p:{x:sh[x],y:sh[y]}}));
  }
  function shapeHandleAt(s,clientX,clientY,touch){
    const t=transform(s),limit=touch?14:10;return shapeHandles(s).map(h=>({...h,dist:Math.hypot(clientX-t.b.left-(t.x+h.p.x*t.scale),clientY-t.b.top-(t.y+h.p.y*t.scale))})).filter(h=>h.dist<=limit).sort((a,b)=>a.dist-b.dist)[0];
  }
  function snapFloor(s,p,{origin,type,exclude}={}){
    if(s.key!=='visual'||!s.drawings.visual.scaled)return p;
    const f=M.floorGeometry(s.plan),clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));let q={x:clamp(p.x,f.x,f.x+f.w),y:clamp(p.y,f.y,f.y+f.h)};
    if(s.snapEnabled){
      const threshold=9/transform(s).scale,ends=(s.drawings.visual.shapes||[]).filter(sh=>['Wall','Room','Rectangle'].includes(sh.type)&&sh.id!==exclude).flatMap(sh=>rectShape(sh)?[{x:sh.x1,y:sh.y1},{x:sh.x2,y:sh.y1},{x:sh.x2,y:sh.y2},{x:sh.x1,y:sh.y2}]:[{x:sh.x1,y:sh.y1},{x:sh.x2,y:sh.y2}]);
      const near=ends.map(p=>({p,d:Math.hypot(p.x-q.x,p.y-q.y)})).filter(v=>v.d<=threshold).sort((a,b)=>a.d-b.d)[0];
      q=near?near.p:{x:clamp(f.x+Math.round((q.x-f.x)/f.scale*10)/10*f.scale,f.x,f.x+f.w),y:clamp(f.y+Math.round((q.y-f.y)/f.scale*10)/10*f.scale,f.y,f.y+f.h)};
    }
    if(s.ortho&&origin&&type==='Wall')q=Math.abs(q.x-origin.x)>=Math.abs(q.y-origin.y)?{x:q.x,y:origin.y}:{x:origin.x,y:q.y};
    return q;
  }
  function drawViewport(s){
    const canvas=$('#sp-canvas');if(!canvas||!scene)return;
    const t=transform(s),ratio=Math.min(2,globalThis.devicePixelRatio||1),w=Math.max(1,Math.round(t.w*ratio)),h=Math.max(1,Math.round(t.h*ratio));
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
    const ctx=canvas.getContext('2d');if(!ctx)return;ctx.setTransform(ratio,0,0,ratio,0,0);ctx.fillStyle=E.editorBackground;ctx.fillRect(0,0,t.w,t.h);
    if(s.editorOpen){
      // Grid is anchored to the same camera and continues beyond the original
      // drawing rectangle, so panning never exposes a second background patch.
      const step=20*t.scale*Math.max(1,Math.ceil(12/(20*t.scale))),mod=(v,n)=>((v%n)+n)%n;
      ctx.fillStyle='rgba(106,91,63,.23)';ctx.beginPath();
      for(let x=mod(t.x,step);x<t.w;x+=step)for(let y=mod(t.y,step);y<t.h;y+=step){ctx.moveTo(x+1,y);ctx.arc(x,y,1,0,Math.PI*2);}ctx.fill();
    }
    ctx.drawImage(scene,t.x,t.y,1000*t.scale,600*t.scale);
    if(s.editorOpen&&['Select','Connect'].includes(s.tool)){
      const draft=s.portDraft,nodes=s.drawings[s.key].nodes;
      if(draft){
        const from=nodes.find(n=>n.id===draft.node),target=s.hoverPort&&nodes.find(n=>n.id===s.hoverPort.node);
        if(from&&draft.point){const a=screenPoint(E.nodePort(s.key,from,draft.port),t),b=screenPoint(target&&target.id!==from.id?E.nodePort(s.key,target,s.hoverPort.port):draft.point,t);
          ctx.save();ctx.strokeStyle='#a56b0d';ctx.lineWidth=2;ctx.setLineDash([6,4]);ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.restore();}
      }
      ctx.save();
      for(const n of nodes)for(const port of M.portIds){
        if(s.key==='visual'&&s.tool==='Select'&&s.selected!==n.id&&s.hoverPort?.node!==n.id&&draft?.node!==n.id)continue;
        const p=screenPoint(E.nodePort(s.key,n,port),t);
        if(p.x<-8||p.x>t.w+8||p.y<-8||p.y>t.h+8)continue;
        const active=draft?.node===n.id&&draft.port===port||s.hoverPort?.node===n.id&&s.hoverPort.port===port;
        const radius=active?5.5:Math.max(2.5,Math.min(4,5*t.scale));ctx.fillStyle=active?'#c48719':'#fff8e5';ctx.strokeStyle=active?'#7c4b03':'#a18449';ctx.lineWidth=active?2:1.1;ctx.beginPath();ctx.arc(p.x,p.y,radius,0,Math.PI*2);ctx.fill();ctx.stroke();
      }ctx.restore();
    }
    for(const h of shapeHandles(s)){const p=screenPoint(h.p,t);ctx.fillStyle='#fff8e5';ctx.strokeStyle='#a56b0d';ctx.lineWidth=1.8;ctx.fillRect(p.x-4.5,p.y-4.5,9,9);ctx.strokeRect(p.x-4.5,p.y-4.5,9,9);}
    $('#sp-zoom').textContent=Math.round(s.camera.zoom*100)+'%';$('#sp-zoom-in').disabled=s.camera.zoom>=8;$('#sp-zoom-out').disabled=s.camera.zoom<=.75;
  }
  function bindCanvas(s){
    const canvas=$('#sp-canvas'),board=$('#sp-diagram'),pointers=new Map();let pinch=null,space=false;
    const coords=ev=>worldPoint(s,ev.clientX,ev.clientY),inside=p=>p.x>=0&&p.x<=1000&&p.y>=0&&p.y<=600;
    const capture=ev=>{try{canvas.setPointerCapture(ev.pointerId);}catch{}};
    const cancel=()=>{if(drag?.before)s.drawings[s.key]=drag.before;drag=null;clearConnection(s);canvas.dataset.gesture='';};
    const pair=()=>{const [a,b]=[...pointers.values()];return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,dist:Math.hypot(a.x-b.x,a.y-b.y)||1};};
    const pan=ev=>{drag={id:ev.pointerId,pan:true,x:ev.clientX,y:ev.clientY,cx:s.camera.cx,cy:s.camera.cy};canvas.dataset.gesture='pan';};
    const startLink=(ev,anchor,p)=>{
      const draft=s.portDraft;
      if(draft){if(draft.node===anchor.node){clearConnection(s);drawViewport(s);status('Connection cancelled. Choose another component.');}
        else connectNodes(draft.node,anchor.node,'','Cable',draft.port,anchor.port);return;}
      s.portDraft={node:anchor.node,port:anchor.port,point:p};s.connectFrom=anchor.node;s.hoverPort=anchor;
      drag={id:ev.pointerId,link:true};canvas.dataset.gesture='link';drawViewport(s);
      $('#sp-connection-live').textContent='Connection started. Drag to or click a handle on a different component.';
    };
    canvas.addEventListener('wheel',ev=>{if(!s.editorOpen)return;ev.preventDefault();const delta=ev.deltaY*(ev.deltaMode===1?16:ev.deltaMode===2?500:1);zoomAt(s,Math.exp(-delta*.0025),ev.clientX,ev.clientY);},{passive:false});
    board.addEventListener('keydown',ev=>{if(!s.editorOpen)return;
      if(ev.key==='Escape'){ev.preventDefault();cancel();paintView();status('Connection or drawing cancelled.');return;}
      if(ev.code==='Space'){ev.preventDefault();space=true;canvas.dataset.gesture='pan';return;}
      if(['+','=','-','0'].includes(ev.key)){ev.preventDefault();if(ev.key==='0'){$('#sp-fit').click();}else zoomAt(s,ev.key==='-'?1/1.25:1.25);}else if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(ev.key)){ev.preventDefault();s.camera.cx+=ev.key==='ArrowLeft'?-40:ev.key==='ArrowRight'?40:0;s.camera.cy+=ev.key==='ArrowUp'?-40:ev.key==='ArrowDown'?40:0;boundedCamera(s);drawViewport(s);}
    });
    board.addEventListener('keyup',ev=>{if(ev.code==='Space'){space=false;if(!drag)canvas.dataset.gesture='';}});
    board.addEventListener('blur',()=>{space=false;if(!drag)canvas.dataset.gesture='';});
    canvas.addEventListener('dragover',ev=>{if(s.editorOpen&&paletteDrag?.state===s){ev.preventDefault();ev.dataTransfer.dropEffect='copy';board.classList.add('sp-drop-ready');}});
    canvas.addEventListener('dragleave',()=>board.classList.remove('sp-drop-ready'));
    canvas.addEventListener('drop',ev=>{board.classList.remove('sp-drop-ready');if(!s.editorOpen||paletteDrag?.state!==s)return;ev.preventDefault();const p=coords(ev),item=paletteDrag;paletteDrag=null;if(inside(p)&&item.key===s.key)addComponent(item.type,p,item.asset);});
    canvas.addEventListener('pointerdown',ev=>{
      if(!s.editorOpen||ev.button!==0&&ev.button!==1)return;ev.preventDefault();board.focus({preventScroll:true});
      pointers.set(ev.pointerId,{x:ev.clientX,y:ev.clientY});capture(ev);
      if(pointers.size>1){cancel();pinch=pair();paintCanvas();return;}
      const d=s.drawings[s.key],p=coords(ev);
      if(s.tool==='Pan'||ev.button===1||space){pan(ev);return;}
      const handle=shapeHandleAt(s,ev.clientX,ev.clientY,ev.pointerType==='touch');if(handle){drag={id:ev.pointerId,resize:handle,item:handle.sh,origin:copy(handle.sh),point:p,before:copy(d)};canvas.dataset.gesture='move';return;}
      const anchor=hitPort(s,ev.clientX,ev.clientY,ev.pointerType==='touch');
      if(anchor){startLink(ev,anchor,p);return;}
      const node=inside(p)&&[...d.nodes].reverse().find(n=>{const b=E.nodeBounds(s.key,n);return Math.abs(n.x-p.x)<=b.w/2&&Math.abs(n.y-p.y)<=b.h/2;});
      if(s.tool==='Connect'){
        if(node){startLink(ev,{node:node.id,port:E.nearestPort(s.key,node,p)},p);return;}
        if(s.portDraft){clearConnection(s);drawViewport(s);status('Connection cancelled.');}
        pan(ev);return;
      }
      if(s.tool==='Select'){
        if(s.portDraft){clearConnection(s);drawViewport(s);}
        const shape=!node&&inside(p)&&[...(d.shapes||[])].reverse().find(sh=>nearShape(sh,p)),item=node||shape;
        // Empty space (including outside the diagram and room interiors) pans
        // the camera immediately; the user need not switch tools.
        if(!item){pan(ev);return;}
        const before=copy(d);s.selected=item.id;s.side='inspector';paintView();
        drag={id:ev.pointerId,item,shape:!!shape,origin:copy(item),point:p,before};canvas.dataset.gesture='move';
      }else{
        if(!inside(p))return;
        if((d.shapes||[]).length>=drawingLimit(s))return status('Drawing limit: '+drawingLimit(s)+' per view.');
        if(['Room','Dimension','Passage','Obstacle','Furniture'].includes(s.tool)&&(!d.scaled||s.key!=='visual'))return status('Enable the scaled floor layout in the Floor panel first.');
        const start=s.key==='visual'&&d.scaled&&s.tool!=='Text'?snapFloor(s,p,{type:s.tool}):p,preview=newMark(s.tool,start.x,start.y,start.x,start.y);drag={id:ev.pointerId,preview,point:start,before:copy(d)};
      }
      paintCanvas();
    });
    canvas.addEventListener('pointermove',ev=>{
      if(pointers.has(ev.pointerId))pointers.set(ev.pointerId,{x:ev.clientX,y:ev.clientY});
      if(pinch&&pointers.size>=2){const next=pair(),t=transform(s);s.camera.cx+=(pinch.x-next.x)/t.scale;s.camera.cy+=(pinch.y-next.y)/t.scale;zoomAt(s,next.dist/pinch.dist,next.x,next.y);pinch=next;return;}
      if(!s.editorOpen)return;
      if(!drag||drag.link){
        const anchor=hitPort(s,ev.clientX,ev.clientY,ev.pointerType==='touch'),old=s.hoverPort;
        s.hoverPort=anchor;canvas.dataset.gesture=anchor||s.portDraft?'link':'';
        if(s.portDraft){s.portDraft.point=coords(ev);drawViewport(s);}else if(old?.node!==anchor?.node||old?.port!==anchor?.port)drawViewport(s);
        return;
      }
      if(drag.id!==ev.pointerId)return;
      if(drag.pan){const t=transform(s);s.camera.cx=drag.cx+(drag.x-ev.clientX)/t.scale;s.camera.cy=drag.cy+(drag.y-ev.clientY)/t.scale;boundedCamera(s);drawViewport(s);return;}
      const pt=coords(ev),dx=pt.x-drag.point.x,dy=pt.y-drag.point.y;
      const d=s.drawings[s.key],type=drag.preview?.type||drag.item?.type,f=s.key==='visual'&&d.scaled&&(drag.preview||drag.resize||drag.item?.proposed||['Room','Passage','Obstacle','Furniture'].includes(type)||drag.item?.cadLayer)?M.floorGeometry(s.plan):null;
      const minX=f?f.x:10,maxX=f?f.x+f.w:990,minY=f?f.y:35,maxY=f?f.y+f.h:580;
      if(drag.preview){const q=f&&type!=='Text'?snapFloor(s,pt,{origin:{x:drag.preview.x1,y:drag.preview.y1},type}):pt;drag.preview.x2=Math.max(minX,Math.min(maxX,q.x));drag.preview.y2=Math.max(minY,Math.min(maxY,q.y));}
      else if(drag.resize){const h=drag.resize,o=drag.origin,v=drag.item,other={x:o[h.x==='x1'?'x2':'x1'],y:o[h.y==='y1'?'y2':'y1']},q=snapFloor(s,pt,{origin:other,type,exclude:v.id}),minimum=Math.max(.01,M.floorGeometry(s.plan).scale*.05);if(rectShape(v)&&(Math.abs(q.x-other.x)<minimum||Math.abs(q.y-other.y)<minimum)||!rectShape(v)&&Math.hypot(q.x-other.x,q.y-other.y)<minimum)return;v[h.x]=q.x;v[h.y]=q.y;}
      else if(drag.shape){const o=drag.origin,v=drag.item,ax=Math.max(minX-Math.min(o.x1,o.x2),Math.min(maxX-Math.max(o.x1,o.x2),dx)),ay=Math.max(minY-Math.min(o.y1,o.y2),Math.min(maxY-Math.max(o.y1,o.y2),dy));Object.assign(v,{x1:o.x1+ax,x2:o.x2+ax,y1:o.y1+ay,y2:o.y2+ay});}
      else {drag.item.x=clamp(drag.origin.x+dx,85,915);drag.item.y=clamp(drag.origin.y+dy,45,555);}
      paintCanvas();
    });
    canvas.addEventListener('pointerup',ev=>{
      pointers.delete(ev.pointerId);if(pinch){if(pointers.size<2)pinch=null;return;}
      if(!drag||drag.id!==ev.pointerId)return;
      const action=drag;drag=null;canvas.dataset.gesture='';if(action.pan)return;
      if(action.link){const target=hitPort(s,ev.clientX,ev.clientY,ev.pointerType==='touch'),draft=s.portDraft;
        if(draft&&target&&target.node!==draft.node)connectNodes(draft.node,target.node,'','Cable',draft.port,target.port);
        else if(draft){draft.point=coords(ev);drawViewport(s);}return;}
      const d=s.drawings[s.key];
      if(action.preview){
        const sh=action.preview;
        if(sh.type==='Passage'){
          const snap=(p,w)=>{const dx=w.x2-w.x1,dy=w.y2-w.y1,t=Math.max(0,Math.min(1,((p.x-w.x1)*dx+(p.y-w.y1)*dy)/(dx*dx+dy*dy||1)));return {x:w.x1+t*dx,y:w.y1+t*dy};};
          const p={x:sh.x1,y:sh.y1},q={x:sh.x2,y:sh.y2},matches=(d.shapes||[]).filter(w=>w.type==='Wall'&&!w.proposed).map(w=>{const a=snap(p,w),b=snap(q,w);return {a,b,da:Math.hypot(p.x-a.x,p.y-a.y),db:Math.hypot(q.x-b.x,q.y-b.y)};}).filter(m=>m.da<=12&&m.db<=12&&Math.hypot(m.a.x-m.b.x,m.a.y-m.b.y)>=.01*M.floorGeometry(s.plan).scale).sort((a,b)=>a.da+a.db-b.da-b.db);
          if(!matches.length){paintCanvas();return status('Draw both endpoints along the same confirmed wall. Zoom in for accuracy.');}
          const {a,b}=matches[0];Object.assign(sh,{x1:a.x,y1:a.y,x2:b.x,y2:b.y,label:'Approved passage'});
        }
        if(sh.type==='Dimension'&&Math.hypot(sh.x2-sh.x1,sh.y2-sh.y1)<1){paintCanvas();return status('Drag between two distinct points to measure distance.');}
        if(['Room','Obstacle','Furniture'].includes(sh.type)&&(Math.abs(sh.x2-sh.x1)<1||Math.abs(sh.y2-sh.y1)<1)){paintCanvas();return status('Drag a room with positive width and depth, or add one by dimensions in Floor.');}
        if(Math.hypot(sh.x2-sh.x1,sh.y2-sh.y1)<6&&!['Room','Dimension','Passage','Obstacle','Furniture'].includes(sh.type)){sh.x2=clamp(sh.x1+120,10,990);sh.y2=clamp(sh.y1+(sh.type==='Rectangle'?80:0),35,580);}
        marks(d).push(sh);s.selected=sh.id;s.side='inspector';s.tool='Select';
      }
      if(s.key==='visual'&&d.parametric&&action.item&&(action.resize||action.shape)&&['Wall','Room','Rectangle'].includes(action.item.type)&&(action.item.type!=='Rectangle'||action.item.roomUse)&&JSON.stringify(action.origin)!==JSON.stringify(action.item)){
        try{const update=M.linkedGeometry(s.plan,action.before,action.item.id,action.item);d.shapes=update.shapes;if(update.changed)status(update.changed+' linked drawings updated. Verify changed partitions, openings and equipment placement.');}
        catch(err){s.drawings[s.key]=action.before;paintView();return status(err.message);}
      }
      if(s.key==='visual'){try{M.reconcileBim(s.plan,d);}catch(err){s.drawings[s.key]=action.before;paintView();return status(err.message);}}
      if(JSON.stringify(action.before)!==JSON.stringify(d))remember(s,action.before);paintView();
    });
    canvas.addEventListener('pointerleave',()=>{if(!drag){s.hoverPort=null;canvas.dataset.gesture='';drawViewport(s);}});
    for(const event of ['pointercancel','lostpointercapture'])canvas.addEventListener(event,ev=>{pointers.delete(ev.pointerId);if(pointers.size<2)pinch=null;if(drag?.id!==ev.pointerId)return;cancel();paintView();});
  }
  function paintCanvas(){
    const s=current;try{E.diagram(scene,s.key,s.drawings[s.key],s.plan,s.key==='visual'?s.blueprint:null,s.editorOpen?s.selected:null,{transparent:true,glass:s.editorOpen,resolution:s.editorOpen?2:1,preview:drag?.preview,blueprintPlacement:s.blueprintPlacement,skipEngineering:!!(drag?.item||drag?.preview),wallCandidates:s.wallCandidates,cadPreview:s.cadPreview?.fits?s.cadPreview.shapes:[]});drawViewport(s);const preview=s.side==='reference'?$('#sp-engineering-preview'):s.side==='engineering'?$('#sp-floor-analysis-preview'):null;if(preview&&s.key==='visual'){const ctx=preview.getContext('2d');ctx.fillStyle=E.editorBackground;ctx.fillRect(0,0,preview.width,preview.height);ctx.drawImage(scene,0,0,preview.width,preview.height);}}catch(err){status('Diagram rendering unavailable: '+err.message);}
  }
  function paintView(){
    const s=current,v=s.key;
    host.querySelectorAll('[data-sp-view]').forEach(b=>{const active=b.dataset.spView===v;b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;});
    $('#sp-diagram').setAttribute('aria-labelledby','sp-view-'+v);
    $('#sp-board-name').textContent=M.diagramNames[v];
    $('#sp-view-note').textContent=v==='visual'?'Representative floor: '+s.plan.r.width+' m × '+(s.plan.r.area/s.plan.r.width).toFixed(2)+' m supplied envelope. '+(s.drawings.visual.scaled?'Room and dimension tools use a uniform metre scale.':'Legacy concept; enable the scale in Floor before measuring.')+' Verify measurements, device placement and coverage.':v==='logical'?'Logical security zones and allowed-flow concept. Confirm addressing, VLAN IDs and firewall rules with Sri Ranga.':'Equipment and connectivity by representative floor/site. Validate cable routes, uplinks, rack space and power.';
    $('#sp-cad').hidden=v!=='visual';renderCad(s);$('#sp-blueprint').hidden=v!=='visual';$('#sp-file-name').textContent=s.blueprintName||'No blueprint selected';$('#sp-remove-image').disabled=!s.blueprint;renderBlueprintPlacement(s);
    $('#sp-editor-toggle').textContent=s.editorOpen?'Finish editing':'Edit diagram';$('#sp-editor-toggle').setAttribute('aria-expanded',String(s.editorOpen));
    $('#sp-editor').hidden=$('#sp-editor-tools').hidden=$('#sp-grid-note').hidden=!s.editorOpen;
    $('#sp-designer').classList.toggle('editing',s.editorOpen);$('#sp-designer').dataset.view=v;$('#sp-canvas').dataset.tool=s.editorOpen?s.tool:'preview';if(!drag)$('#sp-canvas').dataset.gesture='';
    host.querySelectorAll('[data-sp-tool]').forEach(b=>{b.setAttribute('aria-pressed',String(b.dataset.spTool===s.tool));b.hidden=(['Room','Door','Window','Dimension','Passage','Obstacle','Furniture'].includes(b.dataset.spTool)&&v!=='visual')||(['Passage','Obstacle','Furniture'].includes(b.dataset.spTool)&&!s.drawings.visual.scaled);});
    host.querySelector('[data-sp-side=floor]').hidden=v!=='visual';host.querySelector('[data-sp-side=engineering]').hidden=v!=='visual';$('#sp-dxf').disabled=$('#sp-ifc').disabled=!s.drawings.visual.scaled;$('#sp-building-ifc').disabled=!s.drawings.visual.building?.floors.length;const three=$('#sp-3d');three.hidden=v!=='visual'||!s.drawings.visual.scaled||!s.drawings.visual.engineering?.route3d||!s.drawings.visual.engineering?.routing;if(!three.hidden){try{E.diagram3d($('#sp-3d-canvas'),s.drawings.visual,s.plan,{azimuth:s.azimuth});}catch(err){status('3D review unavailable: '+err.message);}}
    const buildingReview=$('#sp-building-review');if(buildingReview){const data=s.drawings.visual.building;if(s.buildingPreview!==data||s.buildingPreviewSignature!==JSON.stringify(data)||v!=='visual'){buildingReview.hidden=true;buildingReview.open=false;}}
    host.querySelector('.sp-floor-aids').hidden=v!=='visual'||!s.drawings.visual.scaled;$('#sp-snap').setAttribute('aria-pressed',String(s.snapEnabled));$('#sp-ortho').setAttribute('aria-pressed',String(s.ortho));$('#sp-3d-angle').value=s.azimuth;$('#sp-3d-value').textContent=s.azimuth+'°';$('#sp-tool-hint').textContent=s.tool+' — '+hint[s.tool]+(s.connectFrom?' Start selected.':'');
    $('#sp-undo').disabled=!hist(s).undo.length;$('#sp-redo').disabled=!hist(s).redo.length;
    paintCanvas();if(s.editorOpen)renderEditor();else syncAdvanced(s);
  }
  async function loadBlueprint(ev){
    const file=ev.target.files[0],s=current,token=++loadToken;if(!file)return;
    try{
      if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>8*1024*1024)throw Error('Choose a PNG, JPEG or WebP image under 8 MB.');
      // Read only raster formats; never SVG, HTML, PDF or data URI supplied by a project.
      const header=new Uint8Array(await file.slice(0,12).arrayBuffer());
      const valid=file.type==='image/png'?header.slice(0,8).join(',')==='137,80,78,71,13,10,26,10':file.type==='image/jpeg'?header[0]===255&&header[1]===216&&header[2]===255:String.fromCharCode(...header.slice(0,4))==='RIFF'&&String.fromCharCode(...header.slice(8,12))==='WEBP';
      if(!valid)throw Error('File signature does not match the image format.');
      const img=await createImageBitmap(file);
      try{if(token!==loadToken||current!==s)return;if(!img.width||!img.height||img.width*img.height>40e6)throw Error('Use an image under 40 megapixels.');
        const c=document.createElement('canvas'),ratio=Math.min(1,1800/Math.max(img.width,img.height));c.width=Math.max(1,Math.round(img.width*ratio));c.height=Math.max(1,Math.round(img.height*ratio));c.getContext('2d').drawImage(img,0,0,c.width,c.height);
        s.blueprint=c;s.blueprintSourceSize={width:img.width,height:img.height};s.blueprintName=file.name.slice(0,120);s.blueprintPlacement=null;s.wallCandidates=[];paintView();status('Reference blueprint loaded locally. Adjust nodes manually in the editor.');
      }finally{img.close();}
    }catch(err){if(token===loadToken)status('Blueprint could not be opened: '+err.message);}finally{ev.target.value='';}
  }
  async function loadCad(ev){
    const file=ev.target.files?.[0],s=current,token=++loadToken;if(!file)return;
    try{if(/\.dwg$/i.test(file.name))throw Error('Binary DWG requires a compatible CAD engine. Export ASCII DXF or simplified IFC4 in your CAD application.');if(!/\.(dxf|ifc)$/i.test(file.name)||file.size>2*1024*1024)throw Error('Choose an ASCII .dxf or IFC4 .ifc file no larger than 2 MB.');
      const parsed=/\.ifc$/i.test(file.name)?M.parseIfc(await file.text()):M.parseDxf(await file.text());if(token!==loadToken||current!==s)return;
      s.cadPending={parsed,name:file.name.slice(0,120),unit:parsed.units,left:0,top:0,replace:false,selected:Object.create(null)};
      s.cadPreview=null;paintView();status((parsed.format==='ifc'?'IFC4':'DXF')+' read locally. Select layers, confirm units, then preview.');
    }catch(err){if(token===loadToken&&current===s)status('CAD import: '+err.message);}
    finally{ev.target.value='';}
  }
  function renderCad(s){
    const el=$('#sp-cad-panel');if(!el)return;
    if(s.key!=='visual'){el.innerHTML='';return;}
    if(!s.drawings.visual.scaled){el.innerHTML='<p class="note">Enable metre scale in Floor before importing CAD geometry.</p>';$('#sp-cad-file').disabled=true;return;}
    $('#sp-cad-file').disabled=false;
    const pending=s.cadPending;if(!pending){el.innerHTML='';return;}
    const {parsed}=pending,roles=parsed.format==='ifc'?['Line','Wall','Room','Obstacle']:['Line','Wall','Passage','Window','Door'],option=(v,label,sel)=>'<option value="'+esc(v)+'"'+(v===sel?' selected':'')+'>'+esc(label)+'</option>';
    el.innerHTML='<h4>'+esc(pending.name)+'</h4><p class="note">'+parsed.parts.length+' editable segments / annotations · '+parsed.layers.length+' layers. '+(parsed.format==='ifc'?'Rectangular supported extrusions only. Select one storey; no full BIM object or metadata preservation.':'Curves are approximated by line segments. Text is plain; block transforms are flattened.')+' '+(parsed.units?'Header units: '+M.cadUnits[parsed.units].label+'.':'No supported units declared; choose the actual drawing units.')+'</p>'+
      (parsed.skipped.length?'<p class="sp-warning">Not imported: '+esc(parsed.skipped.map(v=>v.type+' × '+v.count).join('; ').slice(0,500))+'. Check the original CAD file before using the result.</p>':'')+
      '<form id="sp-cad-form" class="sp-reference-form"><div class="sp-fields"><label><span>Original drawing units</span><select name="unit" required>'+option('','Select original units',pending.unit)+Object.entries(M.cadUnits).map(([k,u])=>option(k,u.label,pending.unit)).join('')+'</select></label>'+metricField('left',pending.left,'From left (m)')+metricField('top',pending.top,'From top (m)')+'</div><div class="sp-reference-actions">'+button('sp-cad-all','Select all layers')+button('sp-cad-none','Clear layer selection')+'</div><div class="sp-cad-layers">'+parsed.layers.map((l,i)=>'<div class="sp-cad-layer"><label class="sp-cad-check"><input type="checkbox" data-cad-select="'+i+'" '+(Object.hasOwn(pending.selected,l.name)?'checked':'')+'><span>'+esc(l.name)+(l.storeyName?' · '+esc(l.storeyName):'')+' · '+l.count+'</span></label><label><span>Interpret as</span><select data-cad-role="'+i+'">'+roles.filter(k=>!l.role||k==='Line'||k===l.role).map(k=>option(k,k,pending.selected[l.name]||(l.role==='Obstacle'?'Line':l.role)||'Line')).join('')+'</select></label></div>').join('')+'</div><label class="sp-cad-check"><input type="checkbox" name="replace" '+(pending.replace?'checked':'')+'><span>Replace only previously imported CAD geometry</span></label><p class="note">Only classify verified layers as Wall or approved Passage. IFC proxies must be reviewed before use as physical obstacles. Placement uses the selected layer bounding box and preserves original scale; no automatic resizing. Other planner objects are retained.</p><div class="sp-reference-actions"><button type="submit" class="btn s">Preview selected geometry</button>'+button('sp-cad-add','Add editable geometry',true)+button('sp-cad-cancel','Discard CAD preview')+'</div></form><p id="sp-cad-preview-status" class="note"></p>';
    const form=$('#sp-cad-form'),add=$('#sp-cad-add'),message=$('#sp-cad-preview-status');
    function capture(){const data=new FormData(form);pending.unit=data.get('unit');pending.left=Number(data.get('left'));pending.top=Number(data.get('top'));pending.replace=data.has('replace');pending.selected=Object.create(null);parsed.layers.forEach((l,i)=>{if(form.querySelector('[data-cad-select="'+i+'"]').checked)pending.selected[l.name]=form.querySelector('[data-cad-role="'+i+'"]').value;});s.cadPreview=null;add.disabled=true;message.textContent='Preview again after changes.';paintCanvas();}
    form.addEventListener('change',capture);form.addEventListener('input',capture);
    for(const [id,value] of [['sp-cad-all',true],['sp-cad-none',false]])$('#'+id).addEventListener('click',()=>{form.querySelectorAll('[data-cad-select]').forEach(b=>b.checked=value);capture();});
    const show=()=>{const preview=s.cadPreview;add.disabled=!preview?.fits||!preview.shapes.length||preview.shapes.length+(s.drawings.visual.shapes||[]).filter(sh=>!pending.replace||!sh.cadLayer).length>M.shapeLimit;
      message.textContent=preview?preview.width.toFixed(3)+' × '+preview.depth.toFixed(3)+' m · '+(preview.fits?preview.shapes.length+' editable objects. '+(add.disabled?'Too many objects; select fewer layers (300 per floor).':'Orange CAD preview; confirm placement before adding.'):'Does not fit the existing floor dimensions. Adjust the placement or requirements; scale was not altered.'):'Select layers and preview to check actual dimensions.';};
    form.addEventListener('submit',ev=>{ev.preventDefault();capture();try{s.cadPreview=M.placeDxf(s.plan,parsed,{unit:pending.unit,left:pending.left,top:pending.top,layers:pending.selected});show();paintCanvas();}catch(err){status('CAD preview: '+err.message);}});
    add.addEventListener('click',()=>{const preview=s.cadPreview,d=s.drawings.visual;if(add.disabled||!preview?.fits||!preview.shapes.length)return;
      mutate(preview.shapes.length+' CAD objects imported as editable geometry.',()=>{if(pending.replace)d.shapes=(d.shapes||[]).filter(sh=>!sh.cadLayer);for(const sh of preview.shapes)marks(d).push({...sh,id:freshId(d)});s.cadPreview=null;s.cadPending=null;s.selected=null;clearConnection(s);});
    });
    $('#sp-cad-cancel').addEventListener('click',()=>{s.cadPending=null;s.cadPreview=null;paintView();status('CAD preview discarded.');});
    show();
  }
  // Tesseract.js 7.0.0 browser worker protocol (pinned, bundled worker and
  // LSTM-only core). Explicit URLs prevent CDN fallback; the worker owns
  // the raster and is terminated on success, failure, timeout or cancellation.
  async function embeddedOcr(image,progress,signal,language="eng"){
    const languages={eng:["eng"],kan:["kan","eng"],hin:["hin","eng"]};if(!Object.hasOwn(languages,language))throw Error("Unsupported local OCR language.");const langs=languages[language];
    if(typeof Worker!=='function'||typeof WebAssembly!=='object')throw Error('This browser cannot start the local OCR worker.');
    const base=new URL('/assets/store/',location.href),worker=new Worker(new URL('planner-ocr-worker-v7.js',base));
    let seq=0,active=null,closed=false;
    const close=err=>{if(closed)return;closed=true;worker.terminate();if(active){active.reject(err||Error('OCR cancelled.'));active=null;}};
    const timer=setTimeout(()=>close(Error('OCR exceeded its 60-second limit. Try a smaller, clearer reference.')),60000);
    const cancel=()=>close(Error('OCR cancelled.'));signal?.addEventListener('abort',cancel,{once:true});
    worker.onerror=()=>close(Error('The local OCR worker could not start. Verify the vendor assets and worker CSP.'));
    worker.onmessage=e=>{const m=e.data;if(!active||m.workerId!=='srs-ocr'||m.jobId!==active.id)return;if(m.status==='progress'){progress?.(String(m.data?.status||'Processing'),Number(m.data?.progress)||0);return;}const a=active;active=null;if(m.status==='resolve')a.resolve(m.data);else a.reject(Error('Local OCR engine failed. Try a clearer reference or import TSV.'));};
    const job=(action,payload)=>new Promise((resolve,reject)=>{if(closed)return reject(Error('OCR cancelled.'));const id='ocr'+(++seq);active={id,resolve,reject};try{worker.postMessage({workerId:'srs-ocr',jobId:id,action,payload});}catch(e){active=null;reject(e);}});
    try{
      if(signal?.aborted)throw Error('OCR cancelled.');
      const pixels=await new Promise((resolve,reject)=>image.toBlob(b=>b?resolve(b):reject(Error('Cannot read the raster.')),'image/png'));
      await job('load',{options:{lstmOnly:true,corePath:new URL('tesseract-core-lstm.js',base).href,logging:false}});
      await job('loadLanguage',{langs,options:{langPath:base.href,cacheMethod:'none',gzip:true,lstmOnly:true}});
      await job('initialize',{langs,oem:1,config:{}});
      await job('setParameters',{params:{tessedit_pageseg_mode:'11'}});
      const output=await job('recognize',{image:new Uint8Array(await pixels.arrayBuffer()),options:{},output:{text:true,tsv:true}});
      // Tesseract's API TSV may omit the CLI's header. Normalise only the
      // trusted local engine output; imported TSV remains strictly validated.
      let tsv=output?.tsv;
      if(typeof tsv==='string'&&/^1\t1\t/.test(tsv))tsv='level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n'+tsv;
      return M.parseOcrTsv(tsv,image.width,image.height);
    }finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);close();}
  }

  function renderSemanticOcr(s,el,placement){
    const image=s.blueprint,alignment=s.blueprintPlacement,board=s.drawings.visual,signature=JSON.stringify(board.shapes||[]),panel=document.createElement('div');panel.className='sp-candidate-panel';el.append(panel);
    panel.innerHTML='<h4>Blueprint text recognition</h4><p class="note">Recognise printed room names, equipment labels and dimension text. Review matched rooms or add text annotations. OCR never changes geometry, measured dimensions, equipment counts or cable approvals. Use a manually aligned image and trace or draw rooms first.</p><label><span>Printed blueprint language</span><select id="sp-ocr-language"><option value="eng">English</option><option value="kan">Kannada + English</option><option value="hin">Hindi + English</option></select></label>'+button('sp-ocr-local','Recognise text on this device')+'<p class="note">OCR runs in an isolated device-local worker. Only selected language models download from Sri Ranga on demand. The blueprint stays in your browser. Review all recognition; multilingual room classification is manual. Use TSV import as a fallback.</p><label><span>Import local OCR results (.tsv)</span><input id="sp-ocr-file" type="file" accept=".tsv,text/tab-separated-values,text/plain"></label><p class="note">Use the same original image: <code>tesseract blueprint.png blueprint -l eng --psm 11 tsv</code>. Select blueprint.tsv. The source dimensions must match.</p><div id="sp-ocr-results" aria-live="polite"></div>';
    const local=$('#sp-ocr-local'),file=$('#sp-ocr-file'),out=$('#sp-ocr-results'),language=$('#sp-ocr-language');language.value=s.ocrLanguage||'eng';language.addEventListener('change',()=>{s.ocrLanguage=language.value;serial++;out.textContent='';});local.disabled=!alignment||typeof Worker!=='function'||typeof WebAssembly!=='object';file.disabled=!alignment;
    let serial=0;
    const fresh=()=>current===s&&s.key==='visual'&&s.blueprint===image&&s.blueprintPlacement===alignment&&s.drawings.visual===board&&JSON.stringify(board.shapes||[])===signature&&panel.isConnected;
    function preview(lines,width,height,token){
      if(token!==serial||!fresh())return;
      const list=M.semanticOcr(lines,placement,width,height,board);
      out.innerHTML=list.length?'<p class="note">'+list.length+' recognised line(s). Select only reviewed text. Confidence may not reflect correctness.</p><div class="sp-ocr-list">'+list.map((r,i)=>'<div class="sp-programme-row"><label class="sp-cad-check"><input type="checkbox" data-sp-ocr="'+i+'"><span>'+esc(r.kind)+(r.confidence===null?'':' · '+Math.round(r.confidence)+'% OCR confidence')+'</span></label><label><span>Review text</span><input data-sp-ocr-text="'+i+'" maxlength="70" value="'+esc(r.text)+'"></label><span>'+esc(r.candidateRoomId&&r.kind!=='Dimension text'?'Inside '+r.roomLabel+' — review classification':'Add text annotation at detected position')+'</span>'+(r.candidateRoomId&&r.kind!=='Dimension text'?'<label><span>Apply as</span><select data-sp-ocr-use="'+i+'"><option value="">Text annotation only</option>'+M.roomUses.map(k=>'<option value="'+esc(k)+'" '+(r.roomId&&r.use===k?'selected':'')+'>'+esc(k)+'</option>').join('')+'</select></label>':'')+'</div>').join('')+'</div>'+button('sp-ocr-apply','Apply reviewed text',true)+button('sp-ocr-clear','Clear preview'):'<p class="note">No eligible text detected. Try a clearer blueprint or an OCR export.</p>';
      $('#sp-ocr-clear')?.addEventListener('click',()=>{serial++;out.textContent='';});
      $('#sp-ocr-apply')?.addEventListener('click',()=>{
        if(!fresh())return status('The floor or reference has changed. Recognise text again.');
        const chosen=[...out.querySelectorAll('[data-sp-ocr]:checked')].map(input=>{const i=+input.dataset.spOcr;const r=list[i],use=out.querySelector('[data-sp-ocr-use="'+i+'"]')?.value;return {...r,roomId:use?r.candidateRoomId:undefined,use,text:out.querySelector('[data-sp-ocr-text="'+i+'"]').value.trim()};});
        const matched=chosen.filter(r=>r.roomId),names=new Set(matched.map(r=>r.roomId));if(!chosen.length||chosen.some(r=>!r.text)||names.size!==matched.length)return status('Select text and at most one label for each matched room.');
        if(marks(board).length+chosen.filter(r=>!r.roomId).length>drawingLimit(s))return status('Drawing limit reached. Select fewer annotations.');
        mutate(chosen.length+' reviewed blueprint label(s) applied. Check all original measurements.',()=>{for(const r of chosen){if(r.roomId){const sh=marks(board).find(v=>v.id===r.roomId);sh.label=r.text;sh.roomUse=r.use;}else{const x=Math.max(10,Math.min(990,r.x)),y=Math.max(35,Math.min(580,r.y));marks(board).push({id:freshId(board),type:'Text',label:r.text,x1:x,y1:y,x2:x,y2:y});}}});
      });
    }
    local.addEventListener('click',async()=>{const token=++serial,controller=new AbortController();local.disabled=true;file.disabled=true;language.disabled=true;out.innerHTML='<p id="sp-ocr-progress" role="status">Preparing local OCR…</p>'+button('sp-ocr-cancel','Cancel recognition');$('#sp-ocr-cancel').addEventListener('click',()=>controller.abort());const stale=setInterval(()=>{if(!fresh()||token!==serial)controller.abort();},400);try{const lines=await embeddedOcr(image,(phase,ratio)=>{if(token===serial&&fresh()&&$('#sp-ocr-progress'))$('#sp-ocr-progress').textContent=phase+' · '+Math.round(Math.min(1,Math.max(0,ratio))*100)+'%';},controller.signal,language.value);preview(lines,image.width,image.height,token);}catch(err){if(token===serial&&fresh())out.textContent=err.message+' Import local TSV if needed.';}finally{clearInterval(stale);if(fresh()){local.disabled=false;file.disabled=false;language.disabled=false;}}});
    file.addEventListener('change',async()=>{const f=file.files?.[0],token=++serial;if(!f)return;try{if(!/\.tsv$/i.test(f.name)||f.size>2*1024*1024)throw Error('Choose a Tesseract TSV file under 2 MB.');const size=s.blueprintSourceSize||{width:image.width,height:image.height},text=await f.text();preview(M.parseOcrTsv(text,size.width,size.height),size.width,size.height,token);}catch(err){if(token===serial&&fresh())out.textContent=err.message;}finally{file.value='';}});
  }

  function renderBlueprintPlacement(s){
    const el=$('#sp-blueprint-placement');if(!el)return;
    if(s.key!=='visual'||!s.blueprint){el.innerHTML='';return;}
    if(!s.drawings.visual.scaled){el.innerHTML='<p class="note">Enable the metre scale in Floor before aligning a reference image.</p>';return;}
    const b=M.blueprintGeometry(s.plan,s.blueprint.width,s.blueprint.height,s.blueprintPlacement);
    el.innerHTML='<form class="sp-reference-form sp-fields" id="sp-reference-form">'+metricField('width',b.width,'Known image width (m)',true)+metricField('left',b.left,'From left (m)')+metricField('top',b.top,'From top (m)')+'<label><span>Image opacity (%)</span><input required type="number" name="opacity" min="10" max="100" step="1" value="'+Math.round(b.opacity*100)+'"></label><div class="sp-reference-actions"><button class="btn s" type="submit">Apply alignment</button>'+button('sp-reference-fit','Fit image')+'</div></form><p class="note">Image depth: '+b.depth.toFixed(2)+' m, aspect preserved. '+(s.blueprintPlacement?'Manually aligned using your supplied width.':'Approximate fit; supply the real image width to align.')+' Image and alignment are not saved in JSON.</p>';
    $('#sp-reference-form').addEventListener('submit',ev=>{ev.preventDefault();const v=Object.fromEntries(new FormData(ev.target)),placement={width:+v.width,left:+v.left,top:+v.top,opacity:+v.opacity/100};try{M.blueprintGeometry(s.plan,s.blueprint.width,s.blueprint.height,placement);s.blueprintPlacement=placement;s.wallCandidates=[];paintView();status('Reference image alignment applied. Verify the supplied measurements on site.');}catch(err){status('Image alignment: '+err.message);}});
    $('#sp-reference-fit').addEventListener('click',()=>{s.blueprintPlacement=null;s.wallCandidates=[];paintView();status('Reference image fitted to the floor envelope.');});
    const panel=document.createElement('div');panel.className='sp-candidate-panel';el.append(panel);
    panel.innerHTML='<h4>Recognise floor features</h4><p class="note">Use a manually aligned reference. The local multi-angle scan finds long strokes (including slanted walls); text, furniture and duplicate edges may appear. Review proposed walls, closed rectangular regions and possible opening gaps before accepting. A gap is only a reference line, never an approved Passage. Room names, materials and dimensions are not inferred.</p>'+'<div class="sp-fields"><label><span>Stroke sensitivity (30–225)</span><input id="sp-trace-threshold" type="number" min="30" max="225" value="'+(s.traceThreshold??125)+'"></label><label><span>Minimum stroke (% of span)</span><input id="sp-trace-length" type="number" min="6" max="50" value="'+(s.traceLength??12)+'"></label><label class="sp-cad-check"><input type="checkbox" id="sp-trace-invert" '+(s.traceInvert?'checked':'')+'><span>Light strokes on dark background</span></label></div>'+button('sp-detect-walls','Find candidate lines')+button('sp-detect-layout','Suggest rooms and openings')+(s.wallCandidates.length?'<div class="sp-candidate-list">'+s.wallCandidates.map((c,i)=>'<label><input type="checkbox" data-sp-candidate="'+i+'" '+(c.checked?'checked':'')+'><span>'+esc(c.label||c.type||'Wall')+' '+(i+1)+' · '+(c.type==='Room'?'Closed region':Math.abs(c.x2-c.x1)<1?'Vertical':Math.abs(c.y2-c.y1)<1?'Horizontal':'Angled')+' · '+(c.type==='Room'?M.roomSize(s.plan,c).width.toFixed(2)+' × '+M.roomSize(s.plan,c).depth.toFixed(2):(Math.hypot(c.x2-c.x1,c.y2-c.y1)/M.floorGeometry(s.plan).scale).toFixed(2))+' m</span></label>').join('')+'</div><div class="sp-reference-actions">'+button('sp-accept-walls','Add reviewed features',true)+button('sp-clear-walls','Clear preview')+'</div>':'');
    $('#sp-detect-walls').disabled=$('#sp-detect-layout').disabled=!s.blueprintPlacement;
    for(const [id,recognise] of [['sp-detect-walls',false],['sp-detect-layout',true]])$('#'+id).addEventListener('click',()=>{
      try{const c=document.createElement('canvas'),ratio=Math.min(1,640/Math.max(s.blueprint.width,s.blueprint.height));c.width=Math.max(2,Math.round(s.blueprint.width*ratio));c.height=Math.max(2,Math.round(s.blueprint.height*ratio));const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(s.blueprint,0,0,c.width,c.height);
        s.traceThreshold=+$('#sp-trace-threshold').value;s.traceLength=+$('#sp-trace-length').value;s.traceInvert=$('#sp-trace-invert').checked;
        s.wallCandidates=(recognise?M.recognizeLayout:M.detectWallCandidates)(g.getImageData(0,0,c.width,c.height).data,c.width,c.height,{threshold:s.traceThreshold,minFraction:s.traceLength/100,invert:s.traceInvert}).map(v=>({x1:b.x+v.x1*b.w,x2:b.x+v.x2*b.w,y1:b.y+v.y1*b.h,y2:b.y+v.y2*b.h,type:v.type||'Wall',label:v.label||'',checked:false}));
        paintView();status(s.wallCandidates.length?s.wallCandidates.length+' candidates found. Review numbered orange features before selecting.':'No candidates found. Trace walls manually with the Wall tool.');
      }catch(err){status('Candidate tracing failed: '+err.message);}
    });
    panel.querySelectorAll('[data-sp-candidate]').forEach(input=>input.addEventListener('change',()=>{s.wallCandidates[+input.dataset.spCandidate].checked=input.checked;paintCanvas();}));
    $('#sp-clear-walls')?.addEventListener('click',()=>{s.wallCandidates=[];paintView();status('Candidate preview cleared.');});
    $('#sp-accept-walls')?.addEventListener('click',()=>{
      const d=s.drawings.visual,selected=s.wallCandidates.filter(c=>c.checked);
      if(!selected.length)return status('Select the verified candidates first.');
      const near=(a,b)=>Math.hypot(a.x1-b.x1,a.y1-b.y1)+Math.hypot(a.x2-b.x2,a.y2-b.y2)<3||Math.hypot(a.x1-b.x2,a.y1-b.y2)+Math.hypot(a.x2-b.x1,a.y2-b.y1)<3;
      const list=[];for(const c of selected){if(c.type==='Room'&&!M.insideFloor(s.plan,c))continue;if(![...(d.shapes||[]),...list].some(w=>w.type===c.type&&near(c,w)))list.push(c);}
      if(!list.length)return status('Selected features already exist or are outside the scaled floor.');
      if((d.shapes||[]).length+list.length>drawingLimit(s))return status('Drawing limit reached. Select fewer candidates.');
      mutate(list.length+' reviewed feature(s) added. Verify positions and openings on site.',()=>{for(const {x1,x2,y1,y2,type,label} of list)marks(d).push({id:freshId(d),type,label,x1,x2,y1,y2});s.wallCandidates=[];});
    });
    renderSemanticOcr(s,el,b);

  }
  function metricField(key,value,label,positive=false){return '<label><span>'+label+'</span><input name="'+key+'" type="number" required min="'+(positive?'0.0001':'0')+'" step="any" value="'+Math.max(0,Number(value.toFixed(6)))+'"></label>';}
  async function loadCustomIcon(ev){
    const file=ev.target.files[0],s=current,key=s.key,token=++iconToken,d=s.drawings[key];if(!file)return;
    try{
      if((d.icons||[]).length>=M.iconLimit)throw Error('Remove an unused custom icon first.');
      if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>2*1024*1024)throw Error('Choose a PNG, JPEG or WebP image under 2 MB.');
      const header=new Uint8Array(await file.slice(0,12).arrayBuffer()),valid=file.type==='image/png'?header.slice(0,8).join(',')==='137,80,78,71,13,10,26,10':file.type==='image/jpeg'?header[0]===255&&header[1]===216&&header[2]===255:String.fromCharCode(...header.slice(0,4))==='RIFF'&&String.fromCharCode(...header.slice(8,12))==='WEBP';
      if(!valid)throw Error('File signature does not match the image format.');
      const img=await createImageBitmap(file);
      try{if(current!==s||s.key!==key||s.drawings[key]!==d||iconToken!==token)return;if(!img.width||!img.height||img.width*img.height>16e6)throw Error('Use an image under 16 megapixels.');
        const c=document.createElement('canvas');c.width=c.height=M.iconSide;const g=c.getContext('2d'),r=Math.min(c.width/img.width,c.height/img.height),w=img.width*r,h=img.height*r;g.drawImage(img,(c.width-w)/2,(c.height-h)/2,w,h);
        const pixels=btoa(String.fromCharCode(...g.getImageData(0,0,c.width,c.height).data)),name=file.name.replace(/\.[^.]+$/,'').trim().slice(0,70)||'Custom icon';
        if((d.icons||[]).length>=M.iconLimit)throw Error('Custom icon library is full.');
        mutate('Custom icon uploaded locally. Drag or tap to add it.',()=>{(d.icons||(d.icons=[])).push({id:freshId(d),name,pixels});s.paletteKind='custom';s.palettePage=Math.floor((d.icons.length-1)/9);s.side='components';});
      }finally{img.close();}
    }catch(err){if(current===s&&iconToken===token)status('Custom image could not be opened: '+err.message);}finally{ev.target.value='';}
  }
  function renderBim(s,d,el){
    const f=M.floorGeometry(s.plan),shapes=marks(d),walls=shapes.filter(q=>q.type==='Wall'),objects=shapes.filter(q=>['Wall','Obstacle'].includes(q.type)),selected=objects.find(q=>q.id===s.bimObject)||objects[0],openings=shapes.filter(q=>q.bim?.host),opening=openings.find(q=>q.id===s.bimOpening),host=walls.find(q=>q.id===(opening?.bim.host||s.bimHost))||walls[0],spec=opening?.bim,v=M.engineeringSettings(d.engineering),options=(items,id)=>items.map(q=>'<option value="'+esc(q.id)+'"'+(q.id===id?' selected':'')+'>'+esc((q.label||q.type)+' · '+q.id)+'</option>').join(''),number=(name,value,label,min,max)=>'<label><span>'+label+'</span><input type="number" step="any" name="'+name+'" min="'+min+'" max="'+max+'" required value="'+value+'"></label>';
    const rooms=M.bimRoomSchedule(s.plan,d);
    el.innerHTML='<div class="sp-advanced-head"><h4>Parametric BIM properties</h4>'+button('sp-bim-back','Floor')+'</div><p class="note">Typed walls, vertical obstacles, hosted door/window openings and room boundary schedules. Adjust dimensions on the board or in Properties. Openings stay attached to their selected wall. Use this panel to change their location or dimensions; they do not authorize cable penetrations.</p>'+
      (selected?'<h4>Wall / obstacle parameters</h4><label><span>Building object</span><select id="sp-bim-object">'+options(objects,selected.id)+'</select></label><form id="sp-bim-solid" class="fg"><label class="col-all"><span>Material (indicative)</span><select name="material">'+Object.entries(M.bimMaterials).map(([k,m])=>'<option value="'+k+'"'+((selected.bim?.material||'unspecified')===k?' selected':'')+'>'+esc(m.label)+'</option>').join('')+'</select></label>'+number('base',selected.bim?.base??0,'Base above floor (m)',0,20)+number('height',selected.height??v.ceilingHeight,'Object height (m)',.05,20)+(selected.type==='Wall'?number('thickness',selected.wallThickness||.1,'Thickness (m)',.01,2):'')+'<button class="btn s col-all" type="submit">Apply object parameters</button></form><p class="note">Wall material loss is an initial assumption; per-wall dB overrides in Properties take priority.</p>':'<p class="note">Draw a Wall or Obstacle first.</p>')+
      '<div class="sp-advanced-section"><h4>Wall-hosted openings</h4>'+(walls.length?'<label><span>Opening to edit</span><select id="sp-bim-opening"><option value="">Add new opening</option>'+options(openings,opening?.id)+'</select></label><form id="sp-bim-opening-form" class="fg"><label class="col-all"><span>Parent wall</span><select name="host">'+options(walls,host?.id)+'</select></label><label class="col-all"><span>Type</span><select name="type"><option value="Door" '+(opening?.type==='Door'?'selected':'')+'>Door</option><option value="Window" '+(opening?.type==='Window'?'selected':'')+'>Window</option></select></label><label class="col-all"><span>Name</span><input name="label" maxlength="70" value="'+esc(opening?.label||'')+'" placeholder="e.g. Meeting room door"></label>'+number('offset',spec?.offset??.2,'Offset from wall start (m)',0,100)+number('width',spec?.width??.9,'Opening width (m)',.05,100)+number('height',spec?.height??2.1,'Opening height (m)',.05,20)+number('sill',spec?.sill??0,'Sill above wall base (m)',0,20)+'<button class="btn s col-all" type="submit">'+(opening?'Update hosted opening':'Add hosted opening')+'</button></form>'+(opening?button('sp-bim-detach','Detach opening')+button('sp-bim-remove','Remove opening'):'')+'<p class="note">For doors, sill must be 0. Wall edits that would invalidate an opening are rejected. Remove or detach its hosted openings before deleting a wall.</p>':'<p class="note">Draw a wall before adding an opening.</p>')+'</div>'+
      '<div class="sp-advanced-section"><h4>Room boundary schedule</h4><p class="note">Wall coverage is derived from coincident geometry; incomplete boundaries indicate review, not surveyed enclosure.</p>'+rooms.map(r=>'<div class="sp-programme-row"><strong>'+esc(r.label||r.id)+'</strong><span>'+r.area.toFixed(2)+' m² · '+r.volume.toFixed(2)+' m³</span><span>'+r.sides.map(x=>x.side+' '+Math.round(x.covered*100)+'%').join(' · ')+'</span></div>').join('')+ '</div><div class="sp-advanced-section"><h4>3D BIM review</h4><label><span>View rotation (degrees)</span><input id="sp-bim-azimuth" type="range" min="0" max="360" value="45" step="5"></label><canvas id="sp-bim-preview" class="sp-building-canvas" role="img" aria-label="Isometric building geometry with hosted openings"></canvas><p class="note">Rotate the preview; edit the measured floor or object parameters to change geometry.</p></div>';
    const drawBim=()=>E.diagram3d($('#sp-bim-preview'),d,s.plan,{azimuth:+$('#sp-bim-azimuth').value});drawBim();$('#sp-bim-azimuth').addEventListener('input',drawBim);
    $('#sp-bim-back').addEventListener('click',()=>{if(!guardAdvanced(s))return;s.side='floor';renderEditor();el.scrollTop=0;});
    $('#sp-bim-object')?.addEventListener('change',ev=>{s.bimObject=ev.target.value;renderEditor();});
    $('#sp-bim-opening')?.addEventListener('change',ev=>{s.bimOpening=ev.target.value;renderEditor();});
    $('#sp-bim-solid')?.addEventListener('submit',ev=>{ev.preventDefault();const a=new FormData(ev.target);mutate('BIM object parameters updated. Review material and clearances.',()=>{selected.bim={material:String(a.get('material')),base:+a.get('base')};selected.height=+a.get('height');if(selected.type==='Wall'){selected.wallThickness=+a.get('thickness');}});});
    $('#sp-bim-opening-form')?.addEventListener('submit',ev=>{ev.preventDefault();const a=new FormData(ev.target),type=String(a.get('type')),parent=walls.find(q=>q.id===a.get('host')),cfg={host:parent.id,offset:+a.get('offset'),width:+a.get('width'),height:+a.get('height'),sill:+a.get('sill')};if(!opening&&shapes.length>=drawingLimit(s))return status('Drawing limit reached.');
      mutate('Hosted opening saved. It is not an approved cable passage.',()=>{const q=opening||{id:freshId(d),x1:parent.x1,y1:parent.y1,x2:parent.x2,y2:parent.y2};Object.assign(q,{type,label:String(a.get('label')).trim()||type,bim:cfg,proposed:true});if(type==='Door')q.doorSwing=q.doorSwing||1;else delete q.doorSwing;if(!opening)shapes.push(q);s.bimOpening=q.id;s.selected=q.id;s.bimHost=parent.id;});});
    $('#sp-bim-detach')?.addEventListener('click',()=>mutate('Opening detached from its wall; current geometry retained.',()=>{delete opening.bim;s.bimOpening='';}));
    $('#sp-bim-remove')?.addEventListener('click',()=>mutate('Hosted opening removed.',()=>{d.shapes=shapes.filter(q=>q!==opening);s.bimOpening='';s.selected=null;}));
  }

  function renderExchange(s,d,el){
    const section=document.createElement('section');section.className='sp-advanced-section';el.append(section);
    section.innerHTML='<h4>Whole-building IFC4 exchange</h4><p class="note">Import supported rectangular extrusions, hosted openings and storey elevations in one common coordinate system. Imported walls are proposed, not approved; the working board remains unchanged. Device symbols, route connectivity, approvals and arbitrary IFC geometry require separate review. Native binary DWG is not supported: export ASCII DXF or IFC4 from your licensed CAD application.</p><label><span>Building IFC4 file (up to 2 MB)</span><input id="sp-building-ifc-file" type="file" accept=".ifc"></label><form id="sp-building-ifc-placement" class="fg" hidden><label><span>IFC X at left edge (m)</span><input name="originX" type="number" step="any" required value="0"></label><label><span>IFC Y at bottom edge (m)</span><input name="originY" type="number" step="any" required value="0"></label><button class="btn s col-all" type="submit">Preview complete building</button></form><div id="sp-building-ifc-preview" aria-live="polite"></div>'+button('sp-building-ifc-apply','Replace saved building with reviewed IFC',true);
    let parsed=null,preview=null,serial=0;const form=$('#sp-building-ifc-placement'),file=$('#sp-building-ifc-file'),out=$('#sp-building-ifc-preview'),apply=$('#sp-building-ifc-apply');apply.disabled=true;
    file.addEventListener('change',async()=>{const f=file.files?.[0],token=++serial;parsed=preview=null;apply.disabled=true;form.hidden=true;out.textContent='';if(!f)return;
      try{if(!/\.ifc$/i.test(f.name)||f.size>2*1024*1024)throw Error('Choose an IFC4 STEP file under 2 MB.');const source=await f.text();if(token!==serial||current!==s||!section.isConnected)return;parsed=M.parseIfc(source,{multiStorey:true});form.hidden=false;out.textContent=parsed.storeys.length+' detected storeys · '+parsed.parts.length+' supported entities. Enter a common model origin and preview.';}
      catch(err){if(token===serial&&section.isConnected)out.textContent=err.message;}finally{file.value='';}});
    form.addEventListener('input',()=>{preview=null;apply.disabled=true;out.textContent='Preview again after changing the origin.';});
    form.addEventListener('submit',ev=>{ev.preventDefault();if(!parsed)return;try{const v=new FormData(form);preview=M.placeBuildingIfc(s.plan,parsed,{originX:+v.get('originX'),originY:+v.get('originY')});
      out.innerHTML='<p class="note">'+preview.objects+' editable objects across '+preview.building.floors.length+' storeys. No device or riser approvals imported.</p>'+preview.building.floors.map(l=>'<div class="sp-programme-row"><strong>'+esc(l.label)+'</strong><span>'+l.elevation.toFixed(2)+' m elevation · '+l.drawing.shapes.length+' drawings</span></div>').join('')+preview.warnings.slice(0,40).map(w=>'<p class="sp-warning">'+esc(w)+'</p>').join('')+(preview.warnings.length>40?'<p class="note">Additional omitted entities: '+(preview.warnings.length-40)+'</p>':'')+'<canvas id="sp-ifc-preview-canvas" class="sp-building-canvas" role="img" aria-label="Imported building geometry preview"></canvas>';E.building3d($('#sp-ifc-preview-canvas'),s.plan,preview.building);apply.disabled=!preview.objects;
      }catch(err){preview=null;apply.disabled=true;out.textContent=err.message;}});
    apply.addEventListener('click',()=>{if(!preview||apply.disabled)return;if(d.building?.floors.length&&!confirm('Replace the existing saved floors, risers, links and coordination objects? The working board is unchanged. Undo is available.'))return;const b=copy(preview.building);mutate('Reviewed IFC geometry saved as independent floor snapshots. Review imported assumptions before routing.',()=>{d.building=b;s.buildingFloor=b.floors[0].id;s.coordinationObject='';s.coordinationTray='';});});
  }
  function renderCoordination(s,d,el){
    const raw=d.building,f=M.floorGeometry(s.plan);if(!raw?.floors.length){s.side='building';return renderEditor();}
    const c=raw.coordination||{solids:[],trays:[]},solid=c.solids.find(v=>v.id===s.coordinationObject),tray=c.trays.find(v=>v.id===s.coordinationTray),link=raw.links.find(v=>v.id===s.coordinationLink)||raw.links[0],floor=raw.floors.find(v=>v.id===s.buildingFloor)||raw.floors[0],opts=(list,value,label=x=>x.label)=>list.map(v=>'<option value="'+esc(v.id)+'"'+(v.id===value?' selected':'')+'>'+esc(label(v))+'</option>').join(''),num=(name,v,label,min,max)=>'<label><span>'+label+'</span><input type="number" step="any" required min="'+min+'" max="'+max+'" name="'+name+'" value="'+v+'"></label>',floorField=v=>'<label class="col-all"><span>Storey</span><select name="floor">'+opts(raw.floors,v||floor.id)+'</select></label>',nameField=v=>'<label class="col-all"><span>Name</span><input name="label" required maxlength="70" value="'+esc(v||'')+'"></label>',linkLabel=l=>raw.floors.find(v=>v.id===l.from.floor).label+' / '+raw.floors.find(v=>v.id===l.from.floor).drawing.nodes.find(n=>n.id===l.from.node).label+' → '+raw.floors.find(v=>v.id===l.to.floor).label+' / '+raw.floors.find(v=>v.id===l.to.floor).drawing.nodes.find(n=>n.id===l.to.node).label;
    const sv=solid||{floor:floor.id,x:f.width/2,y:f.depth/2,base:.5,length:1,width:.4,height:.4,angle:0,rfLoss:0},tv=tray||{floor:floor.id,x1:f.width*.25,y1:f.depth/2,x2:f.width*.75,y2:f.depth/2,base:Math.min(2.5,floor.drawing.engineering.ceilingHeight-.1),widthMm:300,depthMm:50,fillLimit:40,links:[]},spec=link?M.cableSpec(link):null;
    el.innerHTML='<div class="sp-advanced-head"><h4>3D model coordination</h4>'+button('sp-coord-back','Building')+'</div><p class="note">Add measured service envelopes and tray sections at a specified storey and elevation. Edit each object parametrically; collision and cable feasibility are estimates, not construction approval. Default cable and fill assumptions must be replaced by manufacturer and project specifications.</p>'+
      '<div class="sp-advanced-section"><h4>MEP / structural solid</h4><label><span>Object to edit</span><select id="sp-coord-solid-select"><option value="">Add new solid</option>'+opts(c.solids,solid?.id)+'</select></label><form id="sp-coord-solid" class="fg">'+nameField(solid?.label)+floorField(sv.floor)+'<label class="col-all"><span>Discipline / envelope type</span><select name="kind">'+M.serviceKinds.map(k=>'<option'+(k===sv.kind?' selected':'')+'>'+esc(k)+'</option>').join('')+'</select></label>'+num('x',sv.x,'Centre from left (m)',0,f.width)+num('y',sv.y,'Centre from top (m)',0,f.depth)+num('base',sv.base,'Base above floor (m)',0,20)+num('height',sv.height,'Height (m)',.01,20)+num('length',sv.length,'Length (m)',.01,30000)+num('width',sv.width,'Width (m)',.01,30000)+num('angle',sv.angle,'Rotation (degrees)',-180,180)+num('rfLoss',sv.rfLoss,'Assumed RF loss (dB)',0,80)+'<button class="btn s col-all" type="submit">'+(solid?'Update solid':'Add solid')+'</button></form>'+(solid?button('sp-coord-solid-remove','Remove solid'):'')+'</div>'+
      '<div class="sp-advanced-section"><h4>Cable specification</h4>'+(link?'<label><span>Inter-floor connection</span><select id="sp-coord-link-select">'+opts(raw.links,link.id,linkLabel)+'</select></label><form id="sp-coord-cable" class="fg">'+num('diameterMm',spec.diameterMm,'Outer diameter (mm)',1,100)+num('bendMm',spec.bendMm,'Minimum bend radius (mm)',1,2000)+num('count',spec.count,'Parallel cables',1,1000)+'<button class="btn s col-all" type="submit">Save cable specification</button></form>':'<p class="note">Add an inter-floor connection in Building first.</p>')+'</div>'+
      '<div class="sp-advanced-section"><h4>Tray section / fill</h4><label><span>Tray to edit</span><select id="sp-coord-tray-select"><option value="">Add new tray</option>'+opts(c.trays,tray?.id)+'</select></label><form id="sp-coord-tray" class="fg">'+nameField(tray?.label)+floorField(tv.floor)+num('x1',tv.x1,'Start from left (m)',0,f.width)+num('y1',tv.y1,'Start from top (m)',0,f.depth)+num('x2',tv.x2,'End from left (m)',0,f.width)+num('y2',tv.y2,'End from top (m)',0,f.depth)+num('base',tv.base,'Base above floor (m)',0,20)+num('widthMm',tv.widthMm,'Usable width (mm)',10,3000)+num('depthMm',tv.depthMm,'Usable depth (mm)',10,1000)+num('fillLimit',tv.fillLimit,'Allowed fill (%)',1,100)+'<div class="col-all"><p class="note">Assign cable bundles explicitly. Unmatched or unresolved route geometry is flagged; fill is based on assigned cables.</p>'+raw.links.map(l=>'<label class="sp-cad-check"><input type="checkbox" name="links" value="'+esc(l.id)+'" '+(tv.links.includes(l.id)?'checked':'')+'><span>'+esc(linkLabel(l))+'</span></label>').join('')+'</div><button class="btn s col-all" type="submit">'+(tray?'Update tray':'Add tray')+'</button></form>'+(tray?button('sp-coord-tray-remove','Remove tray'):'')+'<div class="sp-advanced-section"><h4>Suggested tray assignments</h4><p class="note">Match existing resolved route segments to longitudinal tray sections and check remaining area capacity. Review before assigning. This does not move or reroute cables.</p>'+button('sp-coord-suggest','Preview tray matches')+'<div id="sp-coord-suggestions" aria-live="polite"></div></div></div>'+
      '<div class="sp-advanced-section"><h4>Coordination review</h4><form id="sp-coord-clearance" class="fg">'+num('clearanceMm',c.clearanceMm??0,'Minimum solid-to-solid clearance (mm)',0,2000)+'<button class="btn s col-all" type="submit">Save clearance</button></form><p class="note">Zero checks hard overlaps only. An entered distance adds a separate geometric near-miss check; use project and manufacturer clearances.</p>'+button('sp-coord-check','Check solid clashes, fill and bends',true)+'<div id="sp-coord-results" aria-live="polite"></div><label><span>3D view rotation (degrees)</span><input id="sp-coord-azimuth" type="range" min="0" max="360" step="5" value="45"></label><canvas id="sp-coord-canvas" class="sp-building-canvas" role="img" aria-label="Three-dimensional coordination object and tray preview"></canvas></div>';
    const save=(message,fn)=>{try{const draft=copy(raw);draft.coordination=draft.coordination||{solids:[],trays:[]};fn(draft);const b=M.buildingSettings(draft);M.coordinationPrisms(s.plan,b);mutate(message,()=>{d.building=b;});}catch(err){status(err.message);}};
    const newId=prefix=>{let id;const ids=new Set([...raw.floors,...raw.risers,...raw.links,...c.solids,...c.trays].map(o=>o.id));do{id=prefix+(++version);}while(ids.has(id));return id;};
    $('#sp-coord-back').addEventListener('click',()=>{if(!guardAdvanced(s))return;s.side='building';renderEditor();el.scrollTop=0;});
    for(const [id,key] of [['sp-coord-solid-select','coordinationObject'],['sp-coord-tray-select','coordinationTray'],['sp-coord-link-select','coordinationLink']])$('#'+id)?.addEventListener('change',ev=>{s[key]=ev.target.value;renderEditor();});
    $('#sp-coord-solid').addEventListener('submit',ev=>{ev.preventDefault();const v=new FormData(ev.target),id=solid?.id||newId('service'),o={id,floor:v.get('floor'),label:String(v.get('label')).trim(),kind:v.get('kind')};for(const k of ['x','y','base','height','length','width','angle','rfLoss'])o[k]=+v.get(k);save('Coordination solid saved.',b=>{b.coordination.solids=b.coordination.solids.filter(v=>v.id!==id);b.coordination.solids.push(o);s.coordinationObject=id;});});
    $('#sp-coord-solid-remove')?.addEventListener('click',()=>save('Solid removed.',b=>{b.coordination.solids=b.coordination.solids.filter(v=>v.id!==solid.id);s.coordinationObject='';}));
    $('#sp-coord-tray').addEventListener('submit',ev=>{ev.preventDefault();const v=new FormData(ev.target),id=tray?.id||newId('tray'),o={id,floor:v.get('floor'),label:String(v.get('label')).trim(),links:v.getAll('links')};for(const k of ['x1','y1','x2','y2','base','widthMm','depthMm','fillLimit'])o[k]=+v.get(k);save('Tray section saved.',b=>{b.coordination.trays=b.coordination.trays.filter(v=>v.id!==id);b.coordination.trays.push(o);s.coordinationTray=id;});});
    $('#sp-coord-tray-remove')?.addEventListener('click',()=>save('Tray removed.',b=>{b.coordination.trays=b.coordination.trays.filter(v=>v.id!==tray.id);s.coordinationTray='';}));
    $('#sp-coord-cable')?.addEventListener('submit',ev=>{ev.preventDefault();const v=new FormData(ev.target);save('Cable specification saved.',b=>Object.assign(b.links.find(l=>l.id===link.id),{diameterMm:+v.get('diameterMm'),bendMm:+v.get('bendMm'),count:+v.get('count')}));});
    $('#sp-coord-clearance').addEventListener('submit',ev=>{ev.preventDefault();const mm=+new FormData(ev.target).get('clearanceMm');save('Coordination clearance saved.',b=>{b.coordination.clearanceMm=mm;});});
    $('#sp-coord-suggest')?.addEventListener('click',()=>{const out=$('#sp-coord-suggestions');try{
      const result=M.suggestTrayAssignments(s.plan,raw),eligible=result.proposals.filter(v=>v.fits);
      out.innerHTML='<p class="note">'+result.proposals.length+' possible new matches · '+eligible.length+' within entered fill capacity · '+result.unresolved.length+' unresolved routes excluded.</p>'+result.proposals.map((v,i)=>'<div class="sp-programme-row"><label class="sp-cad-check"><input type="checkbox" data-sp-tray-match="'+i+'" '+(v.fits?'checked':'disabled')+'><span>'+esc(v.tray+' / '+v.link)+'</span></label><span>'+v.inside.toFixed(2)+' m along tray · '+v.fill.toFixed(1)+'% projected fill / '+v.limit+'% limit'+(v.assumed?' · assumed cable size':'')+(v.fits?'':v.diameterFits?' · insufficient capacity':' · cable diameter exceeds tray dimension')+'</span></div>').join('')+(eligible.length?button('sp-coord-assign','Apply selected assignments',true):'');
      $('#sp-coord-assign')?.addEventListener('click',()=>{const selected=[...out.querySelectorAll('[data-sp-tray-match]:checked')].map(e=>result.proposals[+e.dataset.spTrayMatch]).filter(v=>v?.fits);if(!selected.length)return status('Select at least one matching route.');if(!confirm('Assign the reviewed cable bundles to these trays? Route geometry is unchanged.'))return;save('Reviewed tray assignments saved.',b=>{for(const v of selected){const t=b.coordination.trays.find(t=>t.id===v.trayId);if(!t.links.includes(v.linkId))t.links.push(v.linkId);}});});
    }catch(err){out.textContent=err.message;}});
    let checked=false;const draw=()=>E.building3d($('#sp-coord-canvas'),s.plan,raw,{azimuth:+$('#sp-coord-azimuth').value,coordination:checked});draw();$('#sp-coord-azimuth').addEventListener('input',draw);
    $('#sp-coord-check').addEventListener('click',()=>{const out=$('#sp-coord-results');try{const a=M.coordinationAnalysis(s.plan,raw),clashes=M.buildingClashes(s.plan,raw);checked=true;draw();out.innerHTML='<p class="note">'+a.solids+' explicit service/tray solids · '+a.hard+' hard overlaps · '+a.clearance+' clearance shortfalls (target '+a.clearanceMm+' mm) · '+clashes.total+' route/device findings · '+clashes.unresolved+' unresolved routes. Zero findings is not clearance certification.</p>'+a.findings.map(v=>'<div class="sp-programme-row"><strong>'+esc(v.kind)+'</strong><span>'+esc(v.label+' / '+v.object)+(v.hard?'':' · '+v.clearanceMm.toFixed(1)+' mm actual / '+v.requiredMm+' mm required')+'</span></div>').join('')+a.trays.map(t=>'<div class="sp-programme-row"><strong>'+esc(t.label)+' · '+t.fill.toFixed(1)+'% fill / '+t.limit+'% limit</strong><span>'+esc(t.over?'Exceeds entered limit':t.assigned.length?'Within entered area limit':'No cable bundles assigned')+'; '+t.assigned.filter(l=>l.unresolved||l.inside<.01).length+' unresolved or unmatched assignment(s).</span></div>').join('')+a.bends.map(v=>'<div class="sp-programme-row"><strong>'+esc(v.label)+'</strong><span>'+esc(v.unresolved?'Unresolved route — bend not checked':v.feasible?'Geometric bend allowance fits straight segments':'Bend radius conflict on '+v.failed.length+' segment(s)')+(v.assumed?' · assumed cable values':'')+'</span></div>').join('');}catch(err){out.textContent=err.message;}});
  }
  function renderBuilding(s,d,el){
    const raw=d.building||{floors:[],risers:[],links:[]},f=M.floorGeometry(s.plan),label=(x)=>esc(x),floorOptions=raw.floors.map(v=>'<option value="'+esc(v.id)+'">'+esc(v.label)+' · '+v.elevation+' m</option>').join(''),endpointOptions=raw.floors.flatMap(v=>v.drawing.nodes.map(n=>'<option value="'+esc(v.id+'/'+n.id)+'">'+esc(v.label+' / '+n.label)+'</option>')).join('');
    const nextId=prefix=>{let id;do{id=prefix+(++version);}while([...raw.floors,...raw.risers,...raw.links].some(v=>v.id===id));return id;};
    function update(message,fn){try{const draft=copy(raw);fn(draft);const b=M.buildingSettings(draft);if(b.risers.some(r=>r.x>f.width||r.y>f.depth))throw Error('Riser must be within the common floor footprint.');M.coordinationPrisms(s.plan,b);mutate(message,()=>{d.building=b;});}catch(err){status(err.message);}}
    const selected=raw.floors.find(v=>v.id===s.buildingFloor)||raw.floors[0];
    el.innerHTML='<div class="sp-advanced-head"><h4>Multi-floor cable routing</h4>'+button('sp-building-back','Floor engineering')+'</div><p class="note">Save independently edited floor snapshots. Each uses the same '+f.width.toFixed(2)+' × '+f.depth.toFixed(2)+' m aligned footprint. Elevations are measured from a common datum. Edit a saved floor on the board, then explicitly update its snapshot. No private image or custom artwork is stored per floor.</p><h4>Storeys ('+raw.floors.length+'/'+M.buildingLimits.floors+')</h4><form id="sp-building-floor" class="fg"><label class="col-all"><span>Floor name</span><input name="label" maxlength="70" required placeholder="e.g. Ground floor"></label><label class="col-all"><span>Floor elevation (m)</span><input name="elevation" type="number" step="any" min="-30" max="150" required value="'+(raw.floors.length?Math.min(150,raw.floors.at(-1).elevation+raw.floors.at(-1).drawing.engineering.ceilingHeight+.3):0)+'"></label><button class="btn s col-all" type="submit" '+(raw.floors.length>=M.buildingLimits.floors?'disabled':'')+'>Save current board as new floor</button></form>'+
      (selected?'<div class="sp-advanced-section"><label><span>Saved floor</span><select id="sp-building-select">'+raw.floors.map(v=>'<option value="'+esc(v.id)+'" '+(v.id===selected.id?'selected':'')+'>'+esc(v.label)+' · '+v.elevation+' m</option>').join('')+'</select></label><p class="note">'+selected.drawing.nodes.length+' devices · '+selected.drawing.shapes.length+' drawings · tray '+selected.drawing.engineering.trayHeight+' m; ceiling '+selected.drawing.engineering.ceilingHeight+' m.</p><div class="sp-reference-actions">'+button('sp-building-load','Open in editor')+button('sp-building-replace','Update from board')+button('sp-building-remove','Remove floor')+'</div><form id="sp-building-level" class="fg"><label class="col-all"><span>Floor name</span><input name="label" required maxlength="70" value="'+esc(selected.label)+'"></label><label class="col-all"><span>Elevation (m)</span><input type="number" name="elevation" min="-30" max="150" required step="any" value="'+selected.elevation+'"></label><label><span>Slab thickness (m)</span><input name="slabThickness" type="number" min=".05" max="2" step="any" required value="'+(selected.slabThickness??.2)+'"></label><label><span>Slab loss (dB, assumed)</span><input name="slabLoss" type="number" min="0" max="80" step="any" required value="'+(selected.slabLoss??18)+'"></label><button class="btn s col-all" type="submit">Update floor details</button></form></div>':'')+
      '<div class="sp-advanced-section"><h4>Approved vertical risers</h4><p class="note">Enter the same measured X/Y position on adjacent levels. Confirm a permitted shaft or penetration. A riser is blocked if its column intersects a modeled wall or no-cable zone. No automatic penetration of slabs.</p>'+
      (raw.floors.length>=2?'<form id="sp-building-riser" class="fg"><label class="col-all"><span>Riser name</span><input name="label" required maxlength="70" placeholder="e.g. East IT shaft"></label><label><span>From floor</span><select name="from">'+floorOptions+'</select></label><label><span>To floor</span><select name="to">'+floorOptions+'</select></label>'+metricField('x',f.width/2,'From left (m)')+metricField('y',f.depth/2,'From top (m)')+'<label class="sp-cad-check col-all"><input type="checkbox" name="approved" required><span>I confirm this vertical transition is an approved cable opening.</span></label><button class="btn s col-all" type="submit" '+(raw.risers.length>=M.buildingLimits.risers?'disabled':'')+'>Add approved riser</button></form>':'<p class="note">Save at least two non-overlapping floors first.</p>')+
      raw.risers.map(r=>'<div class="sp-programme-row"><strong>'+esc(r.label)+'</strong><span>'+esc(raw.floors.find(v=>v.id===r.from).label+' → '+raw.floors.find(v=>v.id===r.to).label)+' · '+r.x.toFixed(2)+', '+r.y.toFixed(2)+' m</span><button class="btn o s" type="button" data-sp-remove-riser="'+esc(r.id)+'">Remove riser</button></div>').join('')+'</div>'+
      '<div class="sp-advanced-section"><h4>Inter-floor connections</h4>'+(raw.floors.length>=2?'<form id="sp-building-link" class="fg"><label class="col-all"><span>From component</span><select name="from" required><option value="">Select component</option>'+endpointOptions+'</select></label><label class="col-all"><span>To component</span><select name="to" required><option value="">Select component</option>'+endpointOptions+'</select></label><label class="col-all"><span>Cable type</span><select name="style"><option value="Fibre">Fibre</option><option value="Cable">Copper cable</option></select></label><button class="btn s col-all" type="submit" '+(raw.links.length>=M.buildingLimits.links?'disabled':'')+'>Add inter-floor connection</button></form>':'')+
      raw.links.map(l=>'<div class="sp-programme-row"><strong>'+esc(l.style+' · '+raw.floors.find(v=>v.id===l.from.floor).drawing.nodes.find(n=>n.id===l.from.node).label+' → '+raw.floors.find(v=>v.id===l.to.floor).drawing.nodes.find(n=>n.id===l.to.node).label)+'</strong><button class="btn o s" type="button" data-sp-remove-building-link="'+esc(l.id)+'">Remove connection</button></div>').join('')+(raw.links.length?button('sp-building-calculate','Calculate inter-floor routes',true)+'<div id="sp-building-results" aria-live="polite"></div>':'')+'</div>';
    if(raw.floors.length){const advanced=document.createElement('section');advanced.className='sp-advanced-section';advanced.innerHTML='<h4>Building RF propagation</h4><p class="note">Estimate strongest signal and overlapping-channel SINR across saved storeys, accounting for entered slab loss and wall material. Receiver plane is near 1.1 m above the selected floor. Verify actual RF with a site survey.</p><form id="sp-building-rf" class="fg"><label class="col-all"><span>Receiver floor</span><select name="floor">'+raw.floors.map(v=>'<option value="'+esc(v.id)+'" '+((raw.rfReview?.floor||selected?.id)===v.id?'selected':'')+'>'+esc(v.label)+'</option>').join('')+'</select></label><label class="col-all"><span>Band</span><select name="band">'+[['2.4','2.4 GHz'],['5','5 GHz'],['6','6 GHz']].map(([k,l])=>'<option value="'+k+'" '+((raw.rfReview?.band||'5')===k?'selected':'')+'>'+l+'</option>').join('')+'</select></label><label class="col-all"><span>RF method</span><select name="method"><option value="direct">Direct path</option><option value="paths" '+(raw.rfReview?.method==='paths'?'selected':'')+'>First-order reflection and edge diffraction</option></select></label><p class="note col-all">First-order study uses finite same-storey wall faces, one edge and assumed losses; bounded strongest path, not phase-coherent ray tracing.</p><button class="btn s col-all" type="submit">Analyse building RF</button></form><div id="sp-building-rf-results" aria-live="polite"></div><h4>3D collision review</h4><p class="note">Check estimated paths and equipment points against extruded walls, slabs, and elevated obstacles with the entered clearances. Hosted door/window openings do not approve cable penetrations.</p>'+button('sp-building-clash','Check model clashes')+'<div id="sp-building-clash-results" aria-live="polite"></div>';el.append(advanced);
      const showRf=(b)=>{const out=$('#sp-building-rf-results');if(!out||!b.rfReview)return;try{const a=M.buildingRf(s.plan,b,b.rfReview.floor,b.rfReview.band);out.innerHTML=a.coverage===null?'<p class="sp-warning">No eligible AP markers in the selected band.</p>':'<p class="note">'+a.aps+' eligible AP markers · '+a.coverage.toFixed(1)+'% sampled RSSI above target · '+a.sinrCoverage.toFixed(1)+'% assumed SINR above target · '+a.crossFloor.toFixed(1)+'% strongest from another floor.'+(a.method==='paths'?' '+a.alternativeShare.toFixed(1)+'% strongest via an alternative path.':'')+'</p><canvas class="sp-building-canvas" id="sp-building-rf-canvas" width="1000" height="600" role="img" aria-label="Selected floor multi-storey RF heatmap"></canvas><label><span>RF view</span><select id="sp-building-rf-view"><option value="signal">RSSI</option><option value="sinr">SINR</option><option value="source">Serving floor</option>'+(a.method==='paths'?'<option value="path">Strongest path type</option>':'')+'</select></label>';if(a.coverage!==null){const draw=view=>E.buildingRfView($('#sp-building-rf-canvas'),s.plan,b,a,view);draw('signal');$('#sp-building-rf-view').addEventListener('change',ev=>draw(ev.target.value));}}catch(err){out.textContent=err.message;}};
      $('#sp-building-rf').addEventListener('submit',ev=>{ev.preventDefault();const v=new FormData(ev.target);const review={floor:String(v.get('floor')),band:String(v.get('band')),method:String(v.get('method')||'direct')};try{M.buildingRf(s.plan,raw,review.floor,review.band,review.method);}catch(err){$('#sp-building-rf-results').textContent=err.message;return;}update('Building RF review selection saved.',b=>{b.rfReview=review;});showRf(s.drawings.visual.building);});
      $('#sp-building-clash').addEventListener('click',()=>{const out=$('#sp-building-clash-results');try{const a=M.buildingClashes(s.plan,raw);out.innerHTML='<p class="note">'+a.checked+' estimated inter-floor links checked · '+a.unresolved+' unresolved (not checked) · '+a.solids+' modeled solids · '+a.total+' finding(s). Zero findings is not construction certification.</p>'+a.findings.map(r=>'<div class="sp-programme-row"><strong>'+esc(r.kind)+'</strong><span>'+esc(r.label)+' · '+esc(r.object)+' · '+esc(raw.floors.find(f=>f.id===r.floor)?.label||r.floor)+'</span></div>').join('')+'<canvas id="sp-clash-canvas" class="sp-building-canvas" role="img" aria-label="3D route coordination findings"></canvas>';E.building3d($('#sp-clash-canvas'),s.plan,raw,{azimuth:s.azimuth,clashes:true});}catch(err){out.textContent=err.message;}});
    }
    if(raw.floors.length){const section=document.createElement('div');section.className='sp-advanced-section';section.innerHTML='<h4>MEP and cable coordination</h4><p class="note">Review editable 3D envelopes, tray fill and bend feasibility separately from automatic routing.</p>'+button('sp-coordination-open','Open 3D coordination',true);el.append(section);$('#sp-coordination-open').addEventListener('click',()=>{if(!guardAdvanced(s))return;s.side='coordination';renderEditor();el.scrollTop=0;});}
    renderExchange(s,d,el);
    $('#sp-building-back').addEventListener('click',()=>{if(!guardAdvanced(s))return;s.side='engineering';renderEditor();el.scrollTop=0;});
    $('#sp-building-floor').addEventListener('submit',ev=>{ev.preventDefault();const v=new FormData(ev.target);update('Floor snapshot saved. Check its elevation and routing geometry.',b=>{const id=nextId('floor');b.floors.push({id,label:String(v.get('label')).trim(),elevation:+v.get('elevation'),drawing:M.captureStorey(d)});s.buildingFloor=id;});});
    $('#sp-building-select')?.addEventListener('change',ev=>{s.buildingFloor=ev.target.value;renderEditor();});
    $('#sp-building-level')?.addEventListener('submit',ev=>{ev.preventDefault();const v=new FormData(ev.target);update('Floor details updated. Recalculate the routes.',b=>Object.assign(b.floors.find(x=>x.id===selected.id),{label:String(v.get('label')).trim(),elevation:+v.get('elevation'),slabThickness:+v.get('slabThickness'),slabLoss:+v.get('slabLoss')}));});
    $('#sp-building-load')?.addEventListener('click',()=>{if(!confirm('Replace the working floor board with this snapshot? Save current edits as a floor first. Private blueprint alignment will be cleared; undo restores drawing geometry only.'))return;mutate('Saved floor opened. Use Update from board to save changes back to this storey.',()=>{const snapshot=copy(selected.drawing);Object.assign(d,snapshot);if(!snapshot.parametric)delete d.parametric;s.blueprint=null;s.blueprintSourceSize=null;s.blueprintPlacement=null;s.blueprintName='';s.wallCandidates=[];s.cadPending=null;s.cadPreview=null;s.selected=null;clearConnection(s);s.side='floor';});});
    $('#sp-building-replace')?.addEventListener('click',()=>{if(!confirm('Replace the selected storey with the current board? Any inter-floor links whose components no longer exist must be removed first.'))return;update('Storey snapshot updated. Recalculate the routes.',b=>{b.floors.find(v=>v.id===selected.id).drawing=M.captureStorey(d);});});
    $('#sp-building-remove')?.addEventListener('click',()=>{if(!confirm('Remove this saved storey and its associated risers and inter-floor connections? Undo is available.'))return;update('Storey and associated connections removed.',b=>{b.floors=b.floors.filter(v=>v.id!==selected.id);if(b.rfReview?.floor===selected.id)delete b.rfReview;b.risers=b.risers.filter(v=>v.from!==selected.id&&v.to!==selected.id);b.links=b.links.filter(v=>v.from.floor!==selected.id&&v.to.floor!==selected.id);if(b.coordination){b.coordination.solids=b.coordination.solids.filter(o=>o.floor!==selected.id);b.coordination.trays=b.coordination.trays.filter(o=>o.floor!==selected.id).map(o=>({...o,links:o.links.filter(id=>b.links.some(l=>l.id===id))}));}});});
    $('#sp-building-riser')?.addEventListener('submit',ev=>{ev.preventDefault();const v=new FormData(ev.target);update('Approved riser added.',b=>b.risers.push({id:nextId('riser'),label:String(v.get('label')).trim(),from:v.get('from'),to:v.get('to'),x:+v.get('x'),y:+v.get('y'),approved:v.has('approved')}));});
    $('#sp-building-link')?.addEventListener('submit',ev=>{ev.preventDefault();const v=new FormData(ev.target),endpoint=k=>{const [floor,node]=String(v.get(k)).split('/');return {floor,node};};update('Inter-floor connection added.',b=>b.links.push({id:nextId('route'),from:endpoint('from'),to:endpoint('to'),style:v.get('style')}));});
    el.querySelectorAll('[data-sp-remove-riser]').forEach(b=>b.addEventListener('click',()=>update('Riser removed.',draft=>{draft.risers=draft.risers.filter(r=>r.id!==b.dataset.spRemoveRiser);})));
    el.querySelectorAll('[data-sp-remove-building-link]').forEach(b=>b.addEventListener('click',()=>update('Connection removed.',draft=>{draft.links=draft.links.filter(r=>r.id!==b.dataset.spRemoveBuildingLink);if(draft.coordination)for(const t of draft.coordination.trays)t.links=t.links.filter(id=>id!==b.dataset.spRemoveBuildingLink);})));
    $('#sp-building-calculate')?.addEventListener('click',()=>{
      const out=$('#sp-building-results');try{const a=M.buildingRoutes(s.plan,raw);out.innerHTML='<p class="note">'+a.routes.filter(r=>r.path).length+'/'+a.routes.length+' estimated · unresolved links excluded from totals. Draft single-building model; no verified penetrations or clash certification.</p>'+a.warnings.map(w=>'<p class="sp-warning">'+esc(w)+'</p>').join('')+a.routes.map(r=>'<div class="sp-programme-row"><strong>'+esc(r.from+' → '+r.to)+'</strong><span>'+esc(r.style)+' · '+(r.path?r.horizontal.toFixed(2)+' m planar + '+r.vertical.toFixed(2)+' m vertical; '+r.allowance.toFixed(2)+' m with allowance'+(r.review?' · copper review':''):esc(r.status))+'</span></div>').join('')+'<label><span>3D view rotation <output id="sp-building-angle-value">45°</output></span><input id="sp-building-angle" type="range" min="0" max="360" step="5" value="45"></label><canvas class="sp-building-canvas" id="sp-building-canvas" width="1000" height="600" role="img" aria-label="Multi-storey cable routing projection"></canvas>'+button('sp-building-wide','Open full-size 3D review');const render=angle=>E.building3d($('#sp-building-canvas'),s.plan,raw,{azimuth:angle});render(45);$('#sp-building-wide').addEventListener('click',()=>{const panel=$('#sp-building-review');s.buildingPreview=raw;s.buildingPreviewSignature=JSON.stringify(raw);panel.hidden=false;panel.open=true;$('#sp-review-controls').hidden=false;$('#sp-review-single').hidden=true;$('#sp-review-building').hidden=false;$('#sp-building-wide-angle').value='45';$('#sp-building-wide-angle-value').textContent='45°';E.building3d($('#sp-building-wide-canvas'),s.plan,raw);panel.scrollIntoView({block:'nearest',behavior:'smooth'});});$('#sp-building-angle').addEventListener('input',ev=>{$('#sp-building-angle-value').textContent=ev.target.value+'°';render(+ev.target.value);});}catch(err){out.textContent=err.message;}
    });
  }

  // The diagram inspector and engineering workbench have different layout needs.
  // Reparent only the existing task sections, preserving their bound controls,
  // model validation, history and asynchronous import handlers.
  const formSignature=form=>JSON.stringify([...new FormData(form)].map(([k,v])=>[k,typeof v==='string'?v:v.name]));
  function guardAdvanced(s){
    if(!isAdvanced(s))return true;
    const changed=[...$('#sp-advanced-controls').querySelectorAll('form[data-sp-baseline]')].some(f=>formSignature(f)!==f.dataset.spBaseline);
    const pending=$('#sp-building-ifc-apply');
    return !(changed||pending&&!pending.disabled)||confirm('Leave this engineering category? Unapplied form edits or building IFC preview will be discarded.');
  }
  function syncAdvanced(s){
    const show=isAdvanced(s),visual=s.key==='visual';$('#sp-workspace-switch').hidden=!visual;
    $('#sp-advanced-workspace').hidden=!show;$('#sp-designer').hidden=show;
    $('#sp-editor-tools').hidden=!s.editorOpen||show;$('#sp-editor-toggle').hidden=show;
    $('#sp-editor').hidden=!s.editorOpen||show;
    $('#sp-diagram-workspace').setAttribute('aria-pressed',String(!show));$('#sp-engineering-workspace').setAttribute('aria-pressed',String(show));
    $('#sp-eng-undo').disabled=!hist(s).undo.length;$('#sp-eng-redo').disabled=!hist(s).redo.length;
    $('#sp-reference-controls').hidden=true;$('#sp-review-controls').hidden=true;
    if(show){s.lastEngineeringSide=s.side;$('#sp-edit-controls').replaceChildren();}
    else{$('#sp-advanced-controls').replaceChildren();$('#sp-eng-task-nav').replaceChildren();}
    host.querySelectorAll('[data-sp-side]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.spSide===s.side)));
    const coordination=host.querySelector('[data-sp-side=coordination]');coordination.disabled=!s.drawings.visual.building?.floors.length;
    coordination.title=coordination.disabled?'Save or import a building storey first.':'';const category=$('#sp-mobile-eng-category');category.value=s.side;category.querySelector('option[value=coordination]').disabled=coordination.disabled;
  }
  const engPanel=(id,label)=>{const p=document.createElement('section');p.id='sp-eng-panel-'+id;p.className='sp-eng-task-panel';p.dataset.engPanel=id;p.setAttribute('role','tabpanel');p.setAttribute('aria-labelledby','sp-eng-tab-'+id);p.setAttribute('aria-label',label);return p;};
  const pageRecords=new WeakMap();
  function paginateEngineering(){
    const containers=host.querySelectorAll('#sp-advanced-workspace .sp-route-list,#sp-advanced-workspace .sp-office-summary,#sp-eng-panel-schedule .sp-advanced-section,#sp-coord-results,#sp-building-results,#sp-building-clash-results,#sp-channel-preview,#sp-ap-proposal,#sp-coord-suggestions,#sp-building-ifc-preview,#sp-advanced-workspace .sp-cad-layers,#sp-advanced-workspace .sp-ocr-list,#sp-advanced-workspace .sp-candidate-list');
    for(const container of containers){
      const items=[...container.children].filter(e=>e.matches('li:not(.sp-data-pages),.sp-programme-row,.sp-cad-layer,.sp-candidate-list > label'));
      const prior=pageRecords.get(container),size=8;if(prior?.bar.isConnected&&prior.items.length===items.length&&prior.items.every((e,i)=>e===items[i]))continue;
      if(prior?.bar.isConnected)prior.bar.remove();
      if(items.length<=size){for(const item of items)item.hidden=false;continue;}
      let page=0;const bar=document.createElement(container.tagName==='UL'?'li':'div');bar.className='sp-data-pages';bar.innerHTML='<button type="button" class="btn o s">Previous</button><span role="status" aria-live="polite"></span><button type="button" class="btn o s">Next</button>';
      const [prev,next]=bar.querySelectorAll('button'),label=bar.querySelector('span'),count=Math.ceil(items.length/size);
      const refresh=()=>{items.forEach((item,i)=>item.hidden=Math.floor(i/size)!==page);prev.disabled=page===0;next.disabled=page===count-1;label.textContent=(page*size+1)+'–'+Math.min((page+1)*size,items.length)+' of '+items.length;};
      prev.addEventListener('click',()=>{if(page>0){page--;refresh();}});next.addEventListener('click',()=>{if(page<count-1){page++;refresh();}});
      items.at(-1).after(bar);pageRecords.set(container,{items,bar});refresh();
    }
  }
  function taskTabs(s,tasks,onSelect){
    const nav=$('#sp-eng-task-nav'),mobile=$('#sp-mobile-eng-task'),key=s.side;$('#sp-mobile-task-field').hidden=false;mobile.innerHTML=tasks.map(([id,label])=>'<option value="'+id+'">'+esc(label)+'</option>').join('');
    const initial=tasks.some(t=>t[0]===s.engineeringTasks[key])?s.engineeringTasks[key]:tasks[0][0];
    nav.innerHTML=tasks.map(([id,label])=>'<button type="button" role="tab" id="sp-eng-tab-'+id+'" aria-controls="sp-eng-panel-'+id+'" data-eng-task="'+id+'">'+esc(label)+'</button>').join('');
    const choose=(id,focus=false)=>{s.engineeringTasks[key]=id;mobile.value=id;nav.querySelectorAll('[data-eng-task]').forEach(b=>{const active=b.dataset.engTask===id;b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;if(active&&focus)b.focus({preventScroll:true});});onSelect(id);};
    nav.querySelectorAll('[data-eng-task]').forEach(b=>b.addEventListener('click',()=>choose(b.dataset.engTask)));mobile.onchange=()=>choose(mobile.value);
    nav.onkeydown=ev=>{if(!['ArrowRight','ArrowLeft','ArrowUp','ArrowDown','Home','End'].includes(ev.key))return;ev.preventDefault();const i=tasks.findIndex(t=>t[0]===s.engineeringTasks[key]),n=ev.key==='Home'?0:ev.key==='End'?tasks.length-1:(i+(['ArrowRight','ArrowDown'].includes(ev.key)?1:-1)+tasks.length)%tasks.length;choose(tasks[n][0],true);};
    choose(initial);
  }
  const headingText=e=>e?.querySelector('h4')?.textContent||e?.textContent||'';
  function partition(s,el,tasks,assign,shared=()=>false){
    const elements=[...el.children],panels=new Map(tasks.map(([id,label])=>[id,engPanel(id,label)]));
    for(const e of elements){if(shared(e))continue;const id=assign(e);(panels.get(id)||panels.get(tasks[0][0])).append(e);}
    for(const p of panels.values())el.append(p);
    taskTabs(s,tasks,id=>{for(const [k,p] of panels)p.hidden=k!==id;if(s.side==='building'){$('#sp-review-controls').hidden=id!=='links'||$('#sp-building-review').hidden;$('#sp-review-single').hidden=true;$('#sp-review-building').hidden=false;}});
  }
  function organizeEngineering(s,el){
    const form=$('#sp-engineering-form');if(!form)return;
    const tasks=[['routing','Cable routing'],['height','Height & allowances'],['wireless','Wireless coverage'],['interference','RF interference'],['channel','Channel planning'],['placement','AP placement'],['results','Analysis results'],['3d','3D floor review']];
    const panes=new Map(tasks.map(([id,label])=>[id,engPanel(id,label)]));
    const routingNames=new Set(['routing','clearance','slack','copperLimit']),heightNames=new Set(['riseDrop','route3d','ceilingHeight','trayHeight','deviceHeight']),interferenceNames=new Set(['noiseFloor','snrTarget','interference','bandwidth','activity','sinrTarget','rfView']);
    const fields=Object.fromEntries(['routing','height','wireless','interference'].map(k=>[k,document.createElement('div')]));
    for(const [k,group] of Object.entries(fields)){group.className='fg sp-eng-fields';group.dataset.engFields=k;const title=document.createElement('h4');title.className='col-all';title.textContent={routing:'Cable routing settings',height:'Height and cable allowances',wireless:'Wireless coverage settings',interference:'RF interference and display'}[k];group.append(title);}
    const submit=form.querySelector('button[type=submit]'),common=form.querySelector('[name=useProposedWalls]')?.closest('label');
    for(const child of [...form.children]){if(child===submit||child===common)continue;const name=child.querySelector('[name]')?.name;fields[routingNames.has(name)?'routing':heightNames.has(name)?'height':interferenceNames.has(name)?'interference':'wireless'].append(child);}
    form.classList.remove('fg');form.append(...Object.values(fields),submit);
    // Keep the single settings form (and values) intact when switching tabs.
    const elements=[...el.children];let group='routing';
    for(const e of elements){
      if(e===form||e.id==='sp-building-open'||e===elements[0]||e===elements[2])continue;
      if(e.classList.contains('sp-engineering-results'))group='results';
      else if(e.tagName==='H4'&&e.textContent==='Channel planning')group='channel';
      else if(e.tagName==='H4'&&e.textContent==='AP placement suggestions')group='placement';
      panes.get(group).append(e);
    }
    if(panes.get('results').children.length){const figure=document.createElement('figure');figure.className='sp-analysis-figure';figure.innerHTML='<figcaption>Draft floor analysis · configured routing and RF layer</figcaption><canvas id="sp-floor-analysis-preview" width="1000" height="600" role="img" aria-label="Current engineering floor analysis preview"></canvas>';panes.get('results').prepend(figure);}
    if(!panes.get('results').children.length){const msg=document.createElement('p');msg.className='note';msg.textContent='Enable cable routing or wireless coverage, then apply settings to calculate the draft results.';panes.get('results').append(msg);}
    for(const p of panes.values())el.append(p);
    const formWrap=document.createElement('div');formWrap.className='sp-eng-settings';form.before(formWrap);formWrap.append(form);
    const review=$('#sp-3d');
    const disabled=document.createElement('p');disabled.className='note';disabled.textContent='Enable cable routing in Cable routing and height-aware routing in Height & allowances, then apply settings to generate the 3D review.';panes.get('3d').append(disabled);
    function choose(id){for(const [k,p] of panes)p.hidden=k!==id;if(fields[id]){panes.get(id).append(formWrap);formWrap.hidden=false;}else formWrap.hidden=true;for(const [k,g] of Object.entries(fields))g.hidden=k!==id;$('#sp-review-controls').hidden=id!=='3d';$('#sp-review-single').hidden=id!=='3d';$('#sp-review-building').hidden=true;disabled.hidden=!review.hidden;review.open=true;if(id==='results')paintCanvas();}
    taskTabs(s,tasks,choose);
    // Browser validation of an unsaved field in another tab must reveal it.
    form.addEventListener('invalid',ev=>{const group=ev.target.closest('[data-eng-fields]');if(group?.hidden)$('#sp-eng-tab-'+group.dataset.engFields)?.click();},true);
  }
  function organizeReference(s,el){
    const tasks=[['image','Image & alignment'],['features','Feature detection'],['text','Text recognition'],['cad','CAD floor']];
    el.innerHTML='<h4>Blueprint and CAD reference</h4><p class="note">Align a private reference, review proposed features and labels, or import editable CAD geometry. Use Diagram editor to adjust the actual plan.</p>';
    const panels=Object.fromEntries(tasks.map(([id,label])=>[id,engPanel(id,label)]));
    // The reference detail elements retain their original identity (file inputs
    // and in-flight recognition). Only change visibility, never clone them.
    const ref=$('#sp-reference-controls'),forms=$('#sp-reference-forms'),blue=$('#sp-blueprint'),cad=$('#sp-cad'),placement=$('#sp-blueprint-placement');
    ref.hidden=false;blue.open=cad.open=true;
    const blueIntro=[...blue.children].filter(e=>e!==placement&&e.tagName!=='SUMMARY'),parts=[...placement.children],feature=parts.find(e=>e.querySelector('#sp-detect-walls')),ocr=parts.find(e=>e.querySelector('#sp-ocr-local'));
    for(const [id,p] of Object.entries(panels)){p.classList.add('sp-reference-task');forms.append(p);}
    // Use a single live reference subtree for all three image tasks.
    panels.image.append(blue);panels.cad.append(cad);
    for(const id of ['features','text']){const msg=document.createElement('p');msg.className='note';msg.textContent='Choose a reference image, enable metre scale and apply alignment in Image & alignment first.';panels[id].append(msg);}
    function choose(id){
      for(const [k,p] of Object.entries(panels))p.hidden=k!==id;
      if(id!=='cad'){panels[id].append(blue);blue.hidden=false;for(const e of blueIntro)e.hidden=id!=='image';for(const e of parts)e.hidden=id==='image'?(e===feature||e===ocr):id==='features'?e!==feature:e!==ocr;const msg=panels[id].querySelector(':scope > p');if(msg)msg.hidden=!!(id==='features'?feature:ocr);}
      else cad.hidden=false;
      paintCanvas();
    }
    taskTabs(s,tasks,choose);
  }
  function organizeAdvanced(s,el){
    if(s.side==='reference'){organizeReference(s,el);return;}
    if(s.side==='engineering'){organizeEngineering(s,el);return;}
    const sharedItems=new Set([...el.children].slice(0,2).filter(e=>e.tagName==='P'||e.classList.contains('sp-advanced-head')));const shared=e=>sharedItems.has(e);
    if(s.side==='floor'){
      const programme=el.querySelector('.sp-office-summary'),regen=$('#sp-regenerate-floor'),regenNote=regen?.nextElementSibling,linked=el.querySelector('.sp-advanced-section');
      const tasks=[['rooms','Room dimensions'],['programme','Office programme'],['linked','Linked editing']];
      partition(s,el,tasks,e=>e===linked?'linked':e===programme||e===regen||e===regenNote?'programme':'rooms');
    }else if(s.side==='bim'){
      partition(s,el,[['objects','Wall & obstacle properties'],['openings','Hosted openings'],['schedule','Room schedule'],['3d','3D BIM review']],e=>e.classList.contains('sp-advanced-section')?({'Wall-hosted openings':'openings','Room boundary schedule':'schedule','3D BIM review':'3d'}[headingText(e)]||'objects'):'objects',shared);
    }else if(s.side==='building'){
      // RF and collision review used to share a long section. Separate them.
      const advanced=[...el.children].find(e=>e.querySelector('#sp-building-rf'));
      if(advanced){const start=[...advanced.children].find(e=>e.tagName==='H4'&&e.textContent==='3D collision review');if(start){const split=document.createElement('section');split.className='sp-advanced-section';for(let n=start;n;){const next=n.nextElementSibling;split.append(n);n=next;}advanced.after(split);}}
      partition(s,el,[['storeys','Storeys'],['risers','Vertical risers'],['links','Inter-floor links'],['rf','Building RF'],['clashes','Clash review'],['exchange','IFC exchange']],e=>({'Approved vertical risers':'risers','Inter-floor connections':'links','Building RF propagation':'rf','3D collision review':'clashes','MEP and cable coordination':'clashes','Whole-building IFC4 exchange':'exchange'}[e.classList.contains('sp-advanced-section')?headingText(e):'']||'storeys'),shared);
      // 3D wide review stays in the current task, not at the foot of the page.
      if(s.engineeringTasks.building==='links'&&!$('#sp-building-review').hidden)$('#sp-review-controls').hidden=false;
    }else if(s.side==='coordination'){
      partition(s,el,[['solids','Service solids'],['trays','Cable trays'],['specs','Cable specifications'],['review','Coordination review']],e=>({'MEP / structural solid':'solids','Tray section / fill':'trays','Cable specification':'specs','Coordination review':'review'}[headingText(e)]||'solids'),shared);
    }
  }
  function renderEditor(){
    const s=current;syncAdvanced(s);
    const side=s.side,el=isAdvanced(s)?$('#sp-advanced-controls'):$('#sp-edit-controls');
    // Return previously moved reference elements before re-creating task panels.
    const blue=$('#sp-blueprint'),cad=$('#sp-cad'),forms=$('#sp-reference-forms');
    forms.append(blue,cad);for(const p of forms.querySelectorAll(':scope > .sp-reference-task'))p.remove();
    el.replaceChildren();if(isAdvanced(s)){$('#sp-eng-task-nav').replaceChildren();$('#sp-mobile-task-field').hidden=true;}renderEditorBody();
    if(s.side===side&&isAdvanced(s)&&!$('#sp-advanced-scale'))organizeAdvanced(s,el);
    if(isAdvanced(s)){
      const intro=[...el.children].find(e=>e.tagName==='P'&&e.classList.contains('note')&&e.textContent.length>150);
      if(intro){const details=document.createElement('details');details.className='sp-eng-assumptions';details.innerHTML='<summary>Assumptions &amp; limitations</summary>';intro.before(details);details.append(intro);}
    }
    if(isAdvanced(s))for(const f of el.querySelectorAll('form'))f.dataset.spBaseline=formSignature(f);
  }
  function renderEditorBody(){
    const s=current,d=s.drawings[s.key],el=isAdvanced(s)?$('#sp-advanced-controls'):$('#sp-edit-controls'),item=getSelection(s,d),node=d.nodes.includes(item);
    if(s.side==='reference'&&s.key==='visual')return;

    const floor=s.key==='visual'&&d.scaled?M.floorGeometry(s.plan):null,measured=!!item&&!node&&['Room','Rectangle','Obstacle','Furniture'].includes(item.type)&&!!floor&&M.insideFloor(s.plan,item),metricSegment=!!item&&!node&&!measured&&!!floor&&[item.x1,item.x2].every(x=>x>=floor.x-1e-6&&x<=floor.x+floor.w+1e-6)&&[item.y1,item.y2].every(y=>y>=floor.y-1e-6&&y<=floor.y+floor.h+1e-6),f=measured||metricSegment?floor:null;
    const option=(v,label,selected)=>'<option value="'+esc(v)+'"'+(v===selected?' selected':'')+'>'+esc(label)+'</option>';
    const nodeOptions=(selected='')=>option('','Choose component',selected)+d.nodes.map(n=>option(n.id,n.label+' · '+n.type,selected)).join('');
    const types=(arr,selected)=>arr.map(t=>option(t,t,selected)).join('');
    const portOptions=selected=>option('','Automatic',selected||'')+M.portIds.map(p=>option(p,portLabels[p],selected)).join('');
    const field=(k,v,min,max,label=k.toUpperCase())=>'<label><span>'+label+'</span><input type="number" name="'+k+'" required min="'+min+'" max="'+max+'" step="1" value="'+Math.round(v)+'"></label>';
    if(s.side==='components'){
      const icons=d.icons||[],reusable=Object.entries(s.drawings).filter(([key])=>key!==s.key).flatMap(([key,view])=>(view.icons||[]).filter(a=>!icons.some(b=>b.name===a.name&&b.pixels===a.pixels)).map(asset=>({key,asset}))),built=['Internet','Firewall','Router','Switch','Access point','Client zone','Server','Camera','Rack',...M.nodeTypes.filter(t=>!['Room','Internet','Firewall','Router','Switch','Access point','Client zone','Server','Camera','Rack'].includes(t))];
      const entries=s.paletteKind==='custom'?icons.map(asset=>({type:'Other',asset,label:asset.name})):built.map(type=>({type,label:type}));
      const pageCount=Math.max(1,Math.ceil(entries.length/9));s.palettePage=Math.max(0,Math.min(pageCount-1,s.palettePage));
      const visible=entries.slice(s.palettePage*9,s.palettePage*9+9);
      el.innerHTML='<h4>Component library</h4><p class="note">Drag an icon onto the board, or tap to add. '+d.nodes.length+'/80 components.</p><div class="sp-library-actions">'+button('sp-insert-drawing','Insert drawing')+'</div><div class="sp-library-switch" role="group" aria-label="Icon library type">'+[['built-in','Built-in'],['custom','Custom ('+icons.length+')']].map(([k,label])=>'<button type="button" class="btn o s" data-sp-library="'+k+'" aria-pressed="'+(s.paletteKind===k)+'">'+label+'</button>').join('')+'</div><div class="sp-palette">'+visible.map((entry,i)=>'<button type="button" draggable="true" '+(entry.asset?'data-sp-custom="'+esc(entry.asset.id)+'"':'data-sp-add="'+esc(entry.type)+'"')+' title="'+esc(entry.label)+'" data-sp-index="'+i+'"><canvas width="48" height="48" aria-hidden="true"></canvas><span>'+esc(entry.label)+'</span></button>').join('')+(visible.length?'':'<p class="note sp-empty-icons">Upload a custom icon to begin.</p>')+'</div><div class="sp-palette-pages">'+button('sp-palette-prev','Previous')+'<span>Page '+(s.palettePage+1)+' of '+pageCount+'</span>'+button('sp-palette-next','Next')+'</div><label class="sp-icon-upload btn o s">Upload custom icon<input id="sp-custom-file" type="file" accept="image/png,image/jpeg,image/webp" aria-label="Upload custom icon"></label><p class="note">PNG, JPEG or WebP · 2 MB maximum · '+M.iconLimit+' per diagram. Icons are resized locally and saved in the project.</p>'+(s.paletteKind==='custom'&&reusable.length?'<label><span>Reuse artwork from another view</span><select id="sp-reuse-icon">'+reusable.map(({key,asset},i)=>option(String(i),M.diagramNames[key]+' · '+asset.name)).join('')+'</select></label>'+button('sp-copy-icon','Copy artwork to this view'):'')+(s.paletteKind==='custom'&&icons.length?'<label><span>Remove custom artwork</span><select id="sp-icon-remove">'+icons.map(a=>option(a.id,a.name)).join('')+'</select></label>'+button('sp-delete-icon','Remove from library'):'');
      el.querySelectorAll('[data-sp-library]').forEach(b=>b.addEventListener('click',()=>{s.paletteKind=b.dataset.spLibrary;s.palettePage=0;renderEditor();}));
      $('#sp-palette-prev').disabled=s.palettePage===0;$('#sp-palette-next').disabled=s.palettePage>=pageCount-1;
      $('#sp-palette-prev').addEventListener('click',()=>{s.palettePage--;renderEditor();});$('#sp-palette-next').addEventListener('click',()=>{s.palettePage++;renderEditor();});
      el.querySelectorAll('[data-sp-index]').forEach(b=>{
        const entry=visible[+b.dataset.spIndex],g=b.querySelector('canvas').getContext('2d');
        if(!E.customIcon(g,entry.asset,24,24,42))E.icon(g,entry.type,24,24,39);
        let touch=null,suppress=false;
        b.addEventListener('click',()=>{if(suppress){suppress=false;return;}addComponent(entry.type,null,entry.asset);$('#sp-object')?.focus();});
        b.addEventListener('dragstart',ev=>{paletteDrag={state:s,key:s.key,type:entry.type,asset:entry.asset};ev.dataTransfer.effectAllowed='copy';ev.dataTransfer.setData('text/plain',entry.label);});
        b.addEventListener('dragend',()=>{paletteDrag=null;$('#sp-diagram')?.classList.remove('sp-drop-ready');});
        b.addEventListener('pointerdown',ev=>{if(ev.pointerType!=='touch')return;touch={x:ev.clientX,y:ev.clientY,id:ev.pointerId};suppress=false;try{b.setPointerCapture(ev.pointerId);}catch{}});
        b.addEventListener('pointermove',ev=>{if(touch?.id===ev.pointerId&&Math.hypot(ev.clientX-touch.x,ev.clientY-touch.y)>10){suppress=true;$('#sp-diagram').classList.add('sp-drop-ready');}});
        b.addEventListener('pointerup',ev=>{if(touch?.id!==ev.pointerId)return;touch=null;$('#sp-diagram').classList.remove('sp-drop-ready');if(!suppress)return;const box=$('#sp-diagram').getBoundingClientRect(),p=worldPoint(s,ev.clientX,ev.clientY);if(ev.clientX>=box.left&&ev.clientX<=box.right&&ev.clientY>=box.top&&ev.clientY<=box.bottom&&p.x>=0&&p.x<=1000&&p.y>=0&&p.y<=600)addComponent(entry.type,p,entry.asset);});
        b.addEventListener('pointercancel',()=>{touch=null;$('#sp-diagram').classList.remove('sp-drop-ready');});
      });
      $('#sp-custom-file').addEventListener('change',loadCustomIcon);
      $('#sp-copy-icon')?.addEventListener('click',()=>{if(icons.length>=M.iconLimit)return status('Custom icon library is full.');const asset=reusable[+$('#sp-reuse-icon').value]?.asset;if(!asset)return;mutate('Artwork copied to this view.',()=>{(d.icons||(d.icons=[])).push({id:freshId(d),name:asset.name,pixels:asset.pixels});s.palettePage=Math.floor((d.icons.length-1)/9);});});
      $('#sp-delete-icon')?.addEventListener('click',()=>{const id=$('#sp-icon-remove').value;if(d.nodes.some(n=>n.iconId===id)&&!confirm('Remove this artwork? Components using it will keep their labels and use the standard icon.'))return;mutate('Custom artwork removed.',()=>{d.icons=icons.filter(a=>a.id!==id);d.nodes.forEach(n=>{if(n.iconId===id)delete n.iconId;});});});
      $('#sp-insert-drawing').addEventListener('click',()=>{s.side='drawings';renderEditor();$('#sp-edit-controls').scrollTop=0;});
      return;
    }
    if(s.side==='drawings'){
      const drawTypes=M.shapeTypes.filter(t=>t!=='Furniture'&&t!=='Room'&&t!=='Dimension'&&t!=='Passage'&&t!=='Obstacle'&&(s.key==='visual'||!['Door','Window'].includes(t)));
      el.innerHTML='<h4>Drawing tools</h4><p class="note">Choose a tool, then draw on the canvas. Insert a ready-made annotation using the form.</p><div class="sp-draw-choices" role="group" aria-label="Drawing tool shortcuts">'+tools.filter(t=>(!['Room','Door','Window','Dimension','Passage','Obstacle','Furniture'].includes(t)||s.key==='visual')&&(!['Passage','Obstacle','Furniture'].includes(t)||d.scaled)).map(t=>toolButton(t,'data-sp-draw="'+esc(t)+'" aria-pressed="'+(s.tool===t)+'"')).join('')+'</div><form id="sp-add-shape"><label><span>Shape type</span><select name="type">'+types(drawTypes,'Rectangle')+'</select></label><button type="submit" class="btn o s">Add drawing at centre</button></form>'+(s.key==='visual'?'<p class="note">For exact room measurements use Floor.</p>':'');
      el.querySelectorAll('[data-sp-draw]').forEach(b=>b.addEventListener('click',()=>{$('[data-sp-tool="'+b.dataset.spDraw+'"]').click();}));
      $('#sp-add-shape').addEventListener('submit',ev=>{ev.preventDefault();if((d.shapes||[]).length>=drawingLimit(s))return status('Drawing limit: '+drawingLimit(s)+' per view.');const type=new FormData(ev.target).get('type'),sh=newMark(type,420,250,580,type==='Rectangle'?350:250);mutate('Drawing added.',()=>{marks(d).push(sh);s.side='inspector';s.selected=sh.id;s.tool='Select';});$('#sp-object')?.focus();});
      return;
    }
    if(s.side==='floor'&&s.key==='visual'){
      const f=M.floorGeometry(s.plan),rooms=(d.shapes||[]).filter(sh=>['Room','Rectangle'].includes(sh.type)),overlaps=M.roomOverlaps(d),summary=M.layoutSummary(s.plan,d);
      el.innerHTML='<h4>Floor dimensions</h4><p class="note">Envelope: <strong>'+f.width+' × '+Number(f.depth.toFixed(2))+' m</strong> · '+s.plan.r.area+' m². Change floor area or width in Requirements to change the envelope. This is a user-supplied scale, not a survey.</p>'+(summary.rows.length?'<div class="sp-office-summary"><h4>Proposed office programme</h4><p class="note">Indicative allowances, not regulatory minimums. '+summary.proposedWalls+' proposed walls; confirm dimensions before design.</p>'+summary.rows.map(r=>'<div class="sp-programme-row"><strong>'+esc(r.label)+'</strong><span>'+r.width.toFixed(2)+' × '+r.depth.toFixed(2)+' m · '+r.area.toFixed(1)+' m²'+(r.target?' / '+r.target+' m² target':'')+'</span>'+(r.target&&r.area<r.target*.95?'<span class="sp-warning">Review space shortfall</span>':'')+'</div>').join('')+'</div>':'')+(d.scaled?button('sp-regenerate-floor','Rebuild proposed floor')+'<p class="note">Replaces floor drawings only; keeps devices and links. Undo is available.</p>':'')+(overlaps.length?'<p class="sp-warning">'+overlaps.length+' measured room overlap(s) to review: '+esc(overlaps.slice(0,3).map(pair=>pair.join(' / ')).join('; '))+'</p>':'')+(!d.scaled?'<p class="note">This saved project uses the original unscaled layout. Fit its approximate geometry to the new envelope before drawing measured rooms.</p>'+button('sp-enable-scale','Enable metre scale'):'<form id="sp-room-form" class="fg"><label class="col-all"><span>Room name</span><input name="label" required maxlength="70" placeholder="e.g. Meeting room"></label>'+metricField('left',0,'From left (m)')+metricField('top',0,'From top (m)')+metricField('width',Math.min(4,f.width),'Width (m)',true)+metricField('depth',Math.min(3,f.depth),'Depth (m)',true)+'<button type="submit" class="btn s col-all">Add measured room</button></form><h4>Rooms and estimated zones</h4><label><span>Select room or zone</span><select id="sp-room-list">'+option('','Choose a room')+rooms.map(sh=>{const a=M.roomSize(s.plan,sh);return option(sh.id,(sh.label||sh.type)+' · '+(sh.type==='Rectangle'?'≈ ':'')+a.width.toFixed(2)+' × '+a.depth.toFixed(2)+' m');}).join('')+'</select></label><p class="note">Use Room, Wall, Door, Window and Dimension tools on the board. Verify overlaps, entrances and measurements on site.</p>');
      if(d.scaled){const section=document.createElement('div');section.className='sp-advanced-section';section.innerHTML='<h4>Linked room and wall editing</h4><label class="sp-cad-check"><input id="sp-parametric" type="checkbox" '+(d.parametric?'checked':'')+'><span>Keep aligned room edges and partitions linked</span></label><p class="note">Moving a shared grid line adjusts aligned room edges, walls, doors and windows. External envelope edges stay locked. Modified walls become proposed; moved cable passages need approval again. Furniture and equipment stay where placed.</p>'+button('sp-bim-open','Parametric BIM properties');el.prepend(section);$('#sp-bim-open').addEventListener('click',()=>{if(!guardAdvanced(s))return;s.side='bim';renderEditor();el.scrollTop=0;});$('#sp-parametric').addEventListener('change',ev=>mutate('Linked floor editing '+(ev.target.checked?'enabled.':'disabled.'),()=>{if(ev.target.checked)d.parametric=true;else delete d.parametric;}));}
      $('#sp-regenerate-floor')?.addEventListener('click',()=>{if(!confirm('Replace all floor drawing annotations (including imported geometry) with the suggested office programme? Device positions, links and other views are retained.'))return;mutate('Proposed floor rebuilt. Verify dimensions and device locations.',()=>{d.shapes=M.officeLayout(s.plan).shapes;s.selected=null;s.cadPending=null;s.cadPreview=null;s.wallCandidates=[];clearConnection(s);});});
      $('#sp-enable-scale')?.addEventListener('click',()=>{mutate('Floor scale enabled; existing geometry is approximate.',()=>{const x=v=>f.x+Math.max(0,Math.min(1,(v-30)/940))*f.w,y=v=>f.y+Math.max(0,Math.min(1,(v-44)/512))*f.h;(d.shapes||[]).forEach(sh=>{if(sh.type==='Room')sh.type='Rectangle';Object.assign(sh,{x1:x(sh.x1),x2:x(sh.x2),y1:y(sh.y1),y2:y(sh.y2)});});d.nodes.forEach(n=>{n.x=clamp(x(n.x),85,915);n.y=clamp(y(n.y),45,555);});d.scaled=true;});});
      $('#sp-room-form')?.addEventListener('submit',ev=>{ev.preventDefault();if(marks(d).length>=drawingLimit(s))return status('Drawing limit: '+drawingLimit(s)+' per view.');const v=Object.fromEntries(new FormData(ev.target));try{const sh={id:freshId(d),type:'Room',label:v.label.trim()||'Room',...M.measuredRoom(s.plan,{left:+v.left,top:+v.top,width:+v.width,depth:+v.depth})};mutate('Measured room added.',()=>{marks(d).push(sh);s.selected=sh.id;s.side='inspector';s.tool='Select';});}catch(err){status(err.message);}});
      $('#sp-room-list')?.addEventListener('change',ev=>{if(!ev.target.value)return;s.selected=ev.target.value;s.side='inspector';paintView();});
      return;
    }
    if(s.side==='bim'&&s.key==='visual'&&d.scaled){renderBim(s,d,el);return;}
    if(['bim','building','coordination'].includes(s.side)&&!d.scaled){el.innerHTML='<h4>Metre scale required</h4><p class="note">Enable metre scale in Floor & rooms before using this engineering task.</p>'+button('sp-advanced-scale','Open floor settings');$('#sp-advanced-scale').addEventListener('click',()=>{s.side='floor';renderEditor();});return;}
    if(s.side==='coordination'&&s.key==='visual'&&d.scaled){renderCoordination(s,d,el);return;}
    if(s.side==='building'&&s.key==='visual'&&d.scaled){renderBuilding(s,d,el);return;}
    if(s.side==='engineering'&&s.key==='visual'){
      if(!d.scaled){el.innerHTML='<h4>Floor engineering</h4><p class="note">Enable metre scale in the Floor panel before using engineering tools.</p>'+button('sp-engineering-floor','Open Floor');$('#sp-engineering-floor').addEventListener('click',()=>{s.side='floor';renderEditor();});return;}
      const v=M.engineeringSettings(d.engineering),a=M.engineeringAnalysis(s.plan,d);
      const number=(name,label,min,max,step)=>'<label><span>'+label+'</span><input name="'+name+'" type="number" required min="'+min+'" max="'+max+'" step="'+step+'" value="'+v[name]+'"></label>';
      const toggle=(name,label)=>'<label class="sp-engineering-toggle col-all"><input name="'+name+'" type="checkbox" '+(v[name]?'checked':'')+'><span>'+label+'</span></label>';
      const range=(value)=>Number(value.toFixed(2));
      el.innerHTML='<h4>Floor engineering</h4>'+button('sp-building-open','Multi-floor cable routing')+'<p class="note">Optional single-floor draft estimates. Draw confirmed Wall segments and approved Passage openings. Proposed layout walls are excluded unless you enable them for draft analysis. Use Obstacle for blocked rectangular zones, Properties for material loss and wall thickness or AP power. Suggested rooms, doors and windows are not barriers. Verify with a survey.</p><form id="sp-engineering-form" class="fg">'+toggle('useProposedWalls','Include proposed walls in draft estimates')+toggle('routing','Estimate clear cable routes')+number('clearance','Wall clearance (m)',0,2,'any')+number('slack','Cable allowance (%)',0,100,'any')+number('copperLimit','Copper review limit (m)',1,1000,'any')+number('riseDrop','Extra rise/drop allowance (m)',0,50,'any')+toggle('route3d','Height-aware tray routing')+number('ceilingHeight','Ceiling height (m)',.5,20,'any')+number('trayHeight','Cable tray height (m)',0,20,'any')+number('deviceHeight','Default device height (m)',0,20,'any')+toggle('heatmap','Show indicative Wi-Fi coverage')+number('frequency','Default centre frequency (MHz)',2400,7125,'any')+number('eirp','Assumed EIRP (dBm)',-10,40,'any')+number('exponent','Indoor loss exponent',2,6,'any')+number('wallLoss','Loss per wall (dB)',0,40,'any')+number('target','Signal target (dBm)',-100,-30,'any')+number('heightDifference','AP/client height difference (m)',0,20,'any')+number('calibration','Calibration offset (dB)',-30,30,'any')+number('noiseFloor','Assumed noise floor (dBm)',-120,-40,'any')+number('snrTarget','SNR target (dB)',0,60,'any')+toggle('interference','Estimate overlapping-channel interference')+'<label><span>Default channel width (MHz)</span><select name="bandwidth">'+[20,40,80,160,320].map(k=>option(k,k,v.bandwidth)).join('')+'</select></label>'+number('activity','Default interferer activity (%)',0,100,'any')+number('sinrTarget','SINR target (dB)',-20,60,'any')+'<label class="col-all"><span>Heatmap view</span><select name="rfView">'+[['signal','Strongest signal (RSSI)'],['snr','Assumed signal-to-noise (SNR)'],['redundancy','Second AP signal (redundancy)'],['sinr','Overlapping-channel SINR (enable interference)']].map(([k,label])=>option(k,label,v.rfView)).join('')+'</select></label><button type="submit" class="btn s col-all">Apply engineering settings</button></form>'+
      (a?'<div class="sp-engineering-results"><h4>Draft results</h4><p class="note">'+a.wallCount+' analysed walls · '+a.proposedWallCount+' proposed ('+(v.useProposedWalls?'included':'excluded')+') · '+a.matchedPassages+'/'+a.passageCount+' aligned passages · '+a.obstacleCount+' no-cable zones.</p>'+(a.warning?'<p class="sp-warning">'+esc(a.warning)+'</p>':'')+(!a.wallCount?'<p class="sp-warning">No confirmed walls: open-floor assumption.</p>':'')+(a.passageCount!==a.matchedPassages?'<p class="sp-warning">Unmatched passages do not open walls.</p>':'')+
        (v.routing?'<h4>Cable routes</h4><p class="note">'+a.routes.filter(r=>r.path).length+'/'+a.routes.length+' clear estimates. Unresolved links are not drawn in routing mode. Planar tray route plus modeled vertical approaches when enabled, additional allowance and slack. Verify actual containment and installation.</p>'+['Cable','Fibre'].map(style=>'<p class="note"><strong>'+style+'</strong> · '+range(a.routes.filter(r=>r.path&&r.style===style).reduce((sum,r)=>sum+r.allowance,0))+' m with allowance (excludes unresolved)</p>').join('')+'<ul class="sp-route-list">'+a.routes.map(r=>'<li><strong>'+esc(r.from)+' → '+esc(r.to)+'</strong><span>'+esc(r.style)+' · '+(r.path?range(r.length)+' m planar · '+(r.vertical!==undefined?range(r.vertical)+' m vertical · ':'')+r.bends+' bends · '+range(r.allowance)+' m with allowance'+(r.review?' · review copper length':''):esc(r.status)+' · review required')+'</span></li>').join('')+'</ul>':'')+
        (a.rf?'<h4>Wireless coverage</h4><p class="note">'+a.rf.aps+'/'+a.rf.totalAPs+' AP markers inside floor. '+(a.rf.coverage===null?'Place an AP inside the floor to estimate.':a.rf.coverage.toFixed(1)+'% of sampled area meets the entered target. '+a.rf.snrCoverage.toFixed(1)+'% meets assumed SNR; '+(a.rf.sinrCoverage!==null?a.rf.sinrCoverage.toFixed(1)+'% meets assumed SINR; ':'')+a.rf.redundancy.toFixed(1)+'% meets target from at least two APs. Signal range '+range(a.rf.min)+' to '+range(a.rf.max)+' dBm.')+'</p><div class="sp-rf-legend"><span><i class="sp-rf-good"></i>At / above target</span><span><i class="sp-rf-mid"></i>Within 10 dB below</span><span><i class="sp-rf-low"></i>More than 10 dB below</span></div><p class="note">SINR estimates overlapping channel energy using AP centre frequencies, bandwidth and activity. Not a channel assignment, airtime contention, capacity, antenna or roaming model. Verify regulatory settings and measured RF on site.</p>':'')+'</div>':'')+'<h4>Channel planning</h4><p class="note">Enter only centre frequencies and widths permitted for your country, equipment and site. Review proposed assignments before applying. No automatic regulatory or capacity validation.</p><form id="sp-channel-form" class="fg"><label class="col-all"><span>Eligible centre frequencies (MHz, comma separated)</span><input name="centres" required maxlength="180" placeholder="Enter verified eligible frequencies"></label><label><span>Channel width (MHz)</span><select name="width">'+[20,40,80,160,320].map(k=>option(k,k,v.bandwidth)).join('')+'</select></label><button type="submit" class="btn s col-all">Preview channel assignments</button></form><div id="sp-channel-preview" aria-live="polite"></div><h4>AP placement suggestions</h4><p class="note">Reposition existing individual AP markers using indicative coverage and occupied-zone weighting. No devices are added or removed.</p>'+button('sp-ap-preview','Preview AP positions')+'<div id="sp-ap-proposal" aria-live="polite"></div>';
      $('#sp-building-open').addEventListener('click',()=>{if(!guardAdvanced(s))return;s.side='building';renderEditor();el.scrollTop=0;});
      $('#sp-ap-preview').addEventListener('click',()=>{const out=$('#sp-ap-proposal');try{const proposal=M.suggestApPlacement(s.plan,d);out.innerHTML='<p class="note">Sampled RSSI area at target: '+proposal.before.toFixed(1)+'% → '+proposal.after.toFixed(1)+'%. Occupied areas weighted; '+(proposal.usesProposed?'Proposed walls included. ':'Proposed walls excluded. ')+'No verified capacity or mounting locations.</p>'+proposal.assignments.map(p=>'<div class="sp-programme-row"><strong>'+esc(p.label)+'</strong><span>'+p.metres.x.toFixed(2)+' m from left · '+p.metres.y.toFixed(2)+' m from top</span></div>').join('')+button('sp-ap-apply','Apply proposed positions',true);$('#sp-ap-apply').addEventListener('click',()=>{if(!confirm('Move the existing physical AP markers to these unverified suggested positions? Links and equipment quantities are retained.'))return;mutate('Suggested AP positions applied. Verify mounting, coverage and cabling on site.',()=>{for(const p of proposal.assignments){const n=d.nodes.find(n=>n.id===p.id);n.x=p.x;n.y=p.y;}d.engineering=M.engineeringSettings({...v,heatmap:true});});});}catch(err){out.textContent=err.message;}});
      $('#sp-channel-form').addEventListener('submit',ev=>{ev.preventDefault();const data=new FormData(ev.target),out=$('#sp-channel-preview');try{const raw=String(data.get('centres')).split(',').map(v=>v.trim());if(raw.some(v=>!/^\d+$/.test(v)))throw Error('Enter unique whole MHz numbers separated by commas.');const proposal=M.suggestChannels(s.plan,d,raw.map(Number),+data.get('width'));out.innerHTML='<p class="note">Relative overlap score: '+proposal.before.toFixed(3)+' → '+proposal.after.toFixed(3)+' (lower is better; not measured performance).</p>'+proposal.assignments.map(p=>'<div class="sp-programme-row"><strong>'+esc(p.label)+'</strong><span>'+p.previous+' MHz / '+p.previousWidth+' MHz → '+p.frequency+' MHz / '+p.width+' MHz</span></div>').join('')+button('sp-channel-apply','Apply reviewed assignments',true);$('#sp-channel-apply').addEventListener('click',()=>{mutate('Reviewed channel assignments applied locally. Verify on site.',()=>{for(const p of proposal.assignments){const n=d.nodes.find(n=>n.id===p.id);n.rfFrequency=p.frequency;n.rfBandwidth=p.width;}d.engineering=M.engineeringSettings({...v,heatmap:true,interference:true,rfView:'sinr'});});});}catch(err){out.textContent=err.message;}});
      $('#sp-engineering-form').addEventListener('submit',ev=>{ev.preventDefault();const form=new FormData(ev.target),raw={};for(const k of Object.keys(v))raw[k]=typeof v[k]==='boolean'?form.has(k):k==='rfView'?form.get(k):+form.get(k);try{const config=M.engineeringSettings(raw);mutate('Engineering settings applied. Review all assumptions.',()=>{d.engineering=config;});}catch(err){status(err.message);}});
      return;
    }
    if(s.side==='inspector'){
      el.innerHTML='<h4>Object properties</h4><label><span>Select object</span><select id="sp-object">'+option('','Choose an object',s.selected||'')+d.nodes.map(n=>option(n.id,n.label+' · '+n.type,s.selected)).join('')+(d.shapes||[]).map(sh=>option(sh.id,(sh.label||sh.type)+(sh.cadLayer?' · '+sh.cadLayer:' · drawing'),s.selected)).join('')+'</select></label>'+
        (item?'<form id="sp-edit-item" class="fg"><label class="col-all"><span>Label</span><input name="label" '+(node?'required ':'')+'maxlength="70" value="'+esc(item.label)+'"></label><label class="col-all"><span>Type</span><select name="type">'+types(node?M.nodeTypes:measured?['Room','Rectangle','Obstacle','Furniture']:M.shapeTypes.filter(t=>t!=='Furniture'&&t!=='Room'&&t!=='Obstacle'&&((s.key==='visual'&&d.scaled)||!['Dimension','Passage'].includes(t))&&(s.key==='visual'||!['Door','Window'].includes(t))),item.type)+'</select></label>'+
        (node?field('x',item.x,85,915,'X position')+field('y',item.y,45,555,'Y position')+'<label class="col-all"><span>Icon artwork</span><select name="iconId">'+option('','Standard icon',item.iconId||'')+(d.icons||[]).map(a=>option(a.id,a.name,item.iconId)).join('')+'</select></label>':measured?metricField('left',(Math.min(item.x1,item.x2)-f.x)/f.scale,'From left (m)')+metricField('top',(Math.min(item.y1,item.y2)-f.y)/f.scale,'From top (m)')+metricField('width',M.roomSize(s.plan,item).width,'Width (m)',true)+metricField('depth',M.roomSize(s.plan,item).depth,'Depth (m)',true):metricSegment?metricField('mx1',(item.x1-f.x)/f.scale,'Start X (m)')+metricField('my1',(item.y1-f.y)/f.scale,'Start Y (m)')+metricField('mx2',(item.x2-f.x)/f.scale,'End X (m)')+metricField('my2',(item.y2-f.y)/f.scale,'End Y (m)'):field('x1',item.x1,10,990,'Start X')+field('y1',item.y1,35,580,'Start Y')+field('x2',item.x2,10,990,'End X')+field('y2',item.y2,35,580,'End Y'))+(measured&&item.type==='Rectangle'?'<p class="note col-all">This is a suggested zone. Choose Room and enter measured values to replace its estimated dimensions.</p>':'')+(floor&&node&&item.type==='Access point'?'<label class="col-all"><span>AP EIRP override (dBm, optional)</span><input name="rfEirp" type="number" min="-10" max="40" step="any" value="'+(item.rfEirp??'')+'" placeholder="Use engineering default"></label>':'')+(floor&&!node&&item.proposed&&item.type==='Wall'?'<label class="sp-cad-check col-all"><input type="checkbox" name="confirmWall"><span>Confirm this wall geometry for draft calculations</span></label>':'')+(floor&&!node&&item.type==='Furniture'?'<label class="col-all"><span>Furniture symbol</span><select name="furnitureKind">'+types(M.furnitureKinds,item.furnitureKind||'desk')+'</select></label>':'')+(floor&&!node&&item.type==='Door'?'<label><span>Door swing</span><select name="doorSwing">'+option('-1','Side A',String(item.doorSwing??-1))+option('1','Side B',String(item.doorSwing??-1))+'</select></label>':'')+(floor&&!node&&item.type==='Wall'?'<label><span>Wall loss (dB, optional)</span><input name="wallLossDb" type="number" min="0" max="40" step="any" value="'+(item.wallLossDb??'')+'" placeholder="Default"></label><label><span>Wall thickness (m, optional)</span><input name="wallThickness" type="number" min="0" max="2" step="any" value="'+(item.wallThickness??'')+'" placeholder="0"></label>':'')+(floor&&node?optionalNumber('mountHeight','Mount height (m)',0,20,item.mountHeight):'')+(floor&&node&&item.type==='Access point'?optionalNumber('rfFrequency','Channel centre (MHz)',2400,7125,item.rfFrequency)+optionalNumber('rfBandwidth','Channel width (20/40/80/160/320 MHz)',20,320,item.rfBandwidth)+optionalNumber('rfActivity','Interferer activity (%)',0,100,item.rfActivity):'')+(floor&&!node&&['Wall','Room','Obstacle'].includes(item.type)?optionalNumber('height','Height (m)',.01,20,item.height):'')+(!node&&item.cadLayer?'<p class="note col-all">Source CAD layer: '+esc(item.cadLayer)+'. Supported edited geometry is included in the CAD and IFC exports.</p>':'')+'<div class="col-all sp-inspector-actions"><button class="btn s" type="submit">Apply changes</button>'+button('sp-duplicate','Duplicate')+button('sp-delete','Remove object')+'</div></form>':'<p class="note">Select an icon or drawing on the board, or choose one from the list.</p>');
      $('#sp-object').addEventListener('change',ev=>{s.selected=ev.target.value||null;paintView();$('#sp-object').focus();});
      if(item){
        $('#sp-edit-item').addEventListener('submit',ev=>{ev.preventDefault();const data=Object.fromEntries(new FormData(ev.target)),label=data.label.trim();if(node&&!label)return status('Enter a component label.');
          try{let geometry;
            if(node)geometry={x:+data.x,y:+data.y};else if(measured)geometry=M.measuredRoom(s.plan,{left:+data.left,top:+data.top,width:+data.width,depth:+data.depth});
            else if(metricSegment){const nums=[+data.mx1,+data.my1,+data.mx2,+data.my2];if(!nums.every(Number.isFinite)||nums[0]<0||nums[2]<0||nums[1]<0||nums[3]<0||nums[0]>f.width+1e-6||nums[2]>f.width+1e-6||nums[1]>f.depth+1e-6||nums[3]>f.depth+1e-6)throw Error('Coordinates must be within the floor.');geometry={x1:f.x+Math.min(f.width,nums[0])*f.scale,y1:f.y+Math.min(f.depth,nums[1])*f.scale,x2:f.x+Math.min(f.width,nums[2])*f.scale,y2:f.y+Math.min(f.depth,nums[3])*f.scale};}
            else geometry={x1:+data.x1,y1:+data.y1,x2:+data.x2,y2:+data.y2};
            const overrides={};for(const [k,min,max] of [['rfEirp',-10,40],['wallLossDb',0,40],['wallThickness',0,2],['height',.01,20],['mountHeight',0,20],['rfFrequency',2400,7125],['rfBandwidth',20,320],['rfActivity',0,100]])if(data[k]!==undefined&&data[k]!==''){const n=+data[k];if(!Number.isFinite(n)||n<min||n>max)throw Error('Invalid '+k+' value.');if(k==='rfBandwidth'&&![20,40,80,160,320].includes(n))throw Error('Use a supported channel width.');overrides[k]=n;}
            const linked=floor&&d.parametric&&!node&&data.type===item.type&&(item.type==='Wall'||item.type==='Room'||item.type==='Rectangle'&&item.roomUse)?M.linkedGeometry(s.plan,d,item.id,geometry):null;
            mutate(linked&&linked.changed?linked.changed+' linked drawings updated. Review partitions, openings and equipment placement.':'Object updated.',()=>{if(linked){for(const sh of marks(d)){const next=linked.shapes.find(x=>x.id===sh.id);if(next)Object.assign(sh,next);}geometry=Object.fromEntries(['x1','x2','y1','y2'].map(k=>[k,item[k]]));}Object.assign(item,{type:data.type,label,...geometry});if(node){if(data.iconId)item.iconId=data.iconId;else delete item.iconId;for(const k of ['rfEirp','rfFrequency','rfBandwidth','rfActivity','mountHeight'])if((k==='mountHeight'||data.type==='Access point')&&overrides[k]!==undefined)item[k]=overrides[k];else delete item[k];}else{if(!['Room','Rectangle'].includes(data.type)){delete item.roomUse;delete item.targetArea;}if(data.type==='Furniture')item.furnitureKind=data.furnitureKind||item.furnitureKind||'desk';else delete item.furnitureKind;if(data.type==='Door')item.doorSwing=+(data.doorSwing||item.doorSwing||-1);else delete item.doorSwing;if(data.type==='Wall'&&data.confirmWall&&!linked?.changed)item.proposed=false;for(const k of ['wallLossDb','wallThickness','height'])if((k==='height'?['Wall','Room','Obstacle'].includes(data.type):data.type==='Wall')&&overrides[k]!==undefined)item[k]=overrides[k];else delete item[k];}});$('#sp-object').focus();}catch(err){status(err.message);}});
        $('#sp-delete').addEventListener('click',()=>{mutate('Object removed.',()=>{if(node){d.nodes=d.nodes.filter(n=>n.id!==item.id);d.links=d.links.filter(l=>l.from!==item.id&&l.to!==item.id);}else d.shapes=marks(d).filter(sh=>sh.id!==item.id);s.selected=null;clearConnection(s);});$('#sp-object').focus();});
        $('#sp-duplicate').addEventListener('click',()=>{if(node&&d.nodes.length>=80||!node&&marks(d).length>=drawingLimit(s))return status('Drawing limit reached.');const v={...item,id:freshId(d)};
          if(node){v.x=clamp(v.x+24,85,915);v.y=clamp(v.y+24,45,555);}else{const dx=Math.max(0,Math.min(20,(f?f.x+f.w:990)-Math.max(v.x1,v.x2))),dy=Math.max(0,Math.min(20,(f?f.y+f.h:580)-Math.max(v.y1,v.y2)));v.x1+=dx;v.x2+=dx;v.y1+=dy;v.y2+=dy;}
          mutate('Object duplicated.',()=>{(node?d.nodes:marks(d)).push(v);s.selected=v.id;});$('#sp-object').focus();});
      }
      return;
    }
    const pane=s.linkPane||(d.links.length?'edit':'add');
    const edgeIndex=Number.isInteger(s.linkIndex)&&s.linkIndex<d.links.length?s.linkIndex:-1,edge=d.links[edgeIndex],nodeName=id=>d.nodes.find(n=>n.id===id)?.label||'Component';
    el.innerHTML='<h4>Connections</h4><div class="sp-library-switch" role="group" aria-label="Connection panel"><button type="button" class="btn o s" data-sp-link-pane="edit" aria-pressed="'+(pane==='edit')+'">Edit links ('+d.links.length+')</button><button type="button" class="btn o s" data-sp-link-pane="add" aria-pressed="'+(pane==='add')+'">Add link</button></div><form id="sp-add-link" class="fg"'+(pane==='add'?'':' hidden')+'><label class="col-all"><span>From</span><select name="from" required>'+nodeOptions(s.connectFrom||'')+'</select></label><label class="col-all"><span>To</span><select name="to" required>'+nodeOptions()+'</select></label><label><span>From anchor</span><select name="fromPort">'+portOptions(s.portDraft?.port)+'</select></label><label><span>To anchor</span><select name="toPort">'+portOptions()+'</select></label><label class="col-all"><span>Connection type</span><select name="style">'+types(M.linkStyles,'Cable')+'</select></label><label class="col-all"><span>Label (optional)</span><input name="label" maxlength="40" placeholder="e.g. 10 Gb fibre"></label><button type="submit" class="btn s col-all">Add connection</button></form><section id="sp-existing-links"'+(pane==='edit'?'':' hidden')+'><label><span>Select connection</span><select id="sp-link-list">'+option('','Choose connection',edgeIndex<0?'':String(edgeIndex))+d.links.map((l,i)=>option(String(i),nodeName(l.from)+' ↔ '+nodeName(l.to)+(l.label?' · '+l.label:''),String(edgeIndex))).join('')+'</select></label>'+
      (edge?'<form id="sp-edit-link" class="fg"><label><span>From anchor</span><select name="fromPort">'+portOptions(edge.fromPort)+'</select></label><label><span>To anchor</span><select name="toPort">'+portOptions(edge.toPort)+'</select></label><label class="col-all"><span>Connection type</span><select name="style">'+types(M.linkStyles,edge.style||'Cable')+'</select></label><label class="col-all"><span>Connection label</span><input name="label" maxlength="40" value="'+esc(edge.label)+'"></label><div class="sp-inspector-actions col-all"><button class="btn s" type="submit">Apply changes</button>'+button('sp-delete-link','Remove link')+'</div></form>':'<p class="note">Choose a link to edit or remove it. Use Add link or the canvas handles to create a new connection.</p>')+'</section>';
    el.querySelectorAll('[data-sp-link-pane]').forEach(b=>b.addEventListener('click',()=>{s.linkPane=b.dataset.spLinkPane;renderEditor();$('#sp-edit-controls').scrollTop=0;}));
    $('#sp-add-link').addEventListener('submit',ev=>{ev.preventDefault();const data=Object.fromEntries(new FormData(ev.target));connectNodes(data.from,data.to,data.label,data.style,data.fromPort,data.toPort);});
    $('#sp-link-list').addEventListener('change',ev=>{s.linkIndex=ev.target.value===''?-1:+ev.target.value;renderEditor();$('#sp-link-list').focus();});
    if(edge){
      $('#sp-edit-link').addEventListener('submit',ev=>{ev.preventDefault();const data=Object.fromEntries(new FormData(ev.target));const proposed={...edge,fromPort:data.fromPort,toPort:data.toPort};if(d.links.some(l=>l!==edge&&M.linkKey(l)===M.linkKey(proposed)))return status('This exact connection already exists.');mutate('Connection updated.',()=>{edge.label=data.label;edge.style=data.style;for(const k of ['fromPort','toPort'])if(data[k])edge[k]=data[k];else delete edge[k];});$('#sp-link-list').focus();});
      $('#sp-delete-link').addEventListener('click',()=>{mutate('Connection removed.',()=>{d.links.splice(edgeIndex,1);s.linkIndex=-1;});$('#sp-link-list').focus();});
    }
  }
  function handoff(kind){
    const s=current;if(!s.plan||s.dirty)return;
    const p=s.plan,summary=('Preliminary solution plan (not a confirmed specification): '+M.modes[s.mode][0]+' — '+p.r.users+' users/site; '+p.r.sites+' site(s); '+p.metrics.map(m=>m.label+': '+m.value).join('; ')+'. Sri Ranga engineering review required.').slice(0,1400);
    if(kind==='review'){
      if(!confirm('Continue to My Account with the draft requirements? Download your editable project and PDF first if you want to keep them. The workspace is not automatically saved.'))return;
      // Explicit transfer between same-origin pages, not an API submission. Never transfer a blueprint or editor image.
      const fields=M.fields.filter(f=>['site',...M.groupMap[s.mode]].includes(f[6])).map(([k,label])=>label+': '+p.r[k]).join('\n');
      const description=[summary,p.r.description?'Customer context: '+p.r.description:'',fields,p.r.rooms?'Rooms: '+p.r.rooms:'','Total users across all sites: '+(p.r.users*p.r.sites)+'.','Attach the draft report separately after submission. All quantities and architecture subject to technical review.'].filter(Boolean).join('\n\n').slice(0,8000);
      try{
        if(sessionStorage.getItem('sr_solution_review_v1')&&!confirm('Replace the pending in-tab engineering review draft?'))return;
        sessionStorage.setItem('sr_solution_review_v1',JSON.stringify({version:1,created:Date.now(),title:(M.modes[s.mode][0]+(p.r.project?' — '+p.r.project:'')).slice(0,200),description,site_count:p.r.sites,user_count:p.r.users*p.r.sites<=100000?p.r.users*p.r.sites:null}));
      }catch{status('Could not prepare the account draft. Download the report and describe your requirement manually in My Account.');return;}
      location.href='/account/#requirements';return;
    }
    const field=document.querySelector(kind==='audit'?'#af [name=notes]':'#rf [name=notes]');
    if(field&&field.value.trim()&&!confirm('Append the preliminary sizing summary to your existing notes?'))return;
    if(field)field.value=(field.value.trim()?field.value.trim()+'\n\n':'')+summary;
    if(kind==='quote'){
      try{const previous=JSON.parse(localStorage.getItem('sr_plan')||'null');const text=previous&&typeof previous.text==='string'?previous.text+'\n'+summary:summary;localStorage.setItem('sr_plan',JSON.stringify({text:text.slice(-1500),t:Date.now()}));}catch{/* note field remains available */}
      location.hash='quote';
    }else location.hash='audit';
  }
  addEventListener('hashchange',renderRoute);renderRoute();
})();
