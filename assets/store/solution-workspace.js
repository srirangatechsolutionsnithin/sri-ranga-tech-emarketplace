/* Scoped storefront workspace. In-memory projects only; explicit download/import and quote-note handoff.
   No approval, product mutation, account access, payment or server-side file upload. */
(function(){
  'use strict';
  const M=globalThis.SriRangaPlanner,E=globalThis.SriRangaPlanExport,host=document.querySelector('#solution-workspace');
  if(!M||!E||!host)return;
  const $=s=>host.querySelector(s), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const button=(id,label,primary=false)=>'<button type="button" class="btn '+(primary?'':'o')+'" id="'+id+'">'+label+'</button>';
  const modeFromHash=()=>{const key=location.hash.slice(10);return location.hash.startsWith('#solution-')&&Object.hasOwn(M.modes,key)?key:null;};
  const projects=new Map();let current=null,version=0,drag=null,loadToken=0;
  const steps=['Requirements','Analysis','Design','Export & review'];
  const makeState=(mode,extra={})=>({mode,values:M.defaults(mode),plan:null,drawings:null,notes:'',key:'logical',selected:null,blueprint:null,blueprintName:'',dirty:false,edited:false,step:0,unlocked:0,group:'site',editorOpen:false,tool:'Select',side:'components',zoom:'fit',history:{},...extra});
  const state=mode=>{if(!projects.has(mode))projects.set(mode,makeState(mode));return projects.get(mode);};
  const status=message=>{const el=$('#sp-status');if(el)el.textContent=message;if(typeof toast==='function')toast(message);};
  const input=(f,v)=>{const [key,label,min,max,step]=f; if(key==='ha')return '<label><span>Firewall availability</span><select name="ha"><option value="0"'+(!Number(v)?' selected':'')+'>Single appliance</option><option value="1"'+(Number(v)?' selected':'')+'>High availability pair</option></select></label>';return '<label><span>'+esc(label)+'</span><input required name="'+key+'" type="number" min="'+min+'" max="'+max+'" step="'+step+'" value="'+esc(v)+'"></label>';};
  const groupKeys=s=>['site',...M.groupMap[s.mode]];
  function requirementForm(s){
    const keys=groupKeys(s),v=s.values;
    const site='<div class="fg sp-context"><label class="col-all"><span>Project or business name (optional)</span><input name="project" maxlength="120" value="'+esc(v.project)+'" placeholder="e.g. Bengaluru office"></label><label><span>Business needs / existing problems (optional)</span><textarea name="description" rows="3" maxlength="2000" placeholder="Current network, applications, downtime, budget or migration constraints">'+esc(v.description)+'</textarea></label><label><span>Representative room names (comma-separated)</span><textarea name="rooms" rows="3" maxlength="400" placeholder="Reception, work area, meeting room, IT rack">'+esc(v.rooms)+'</textarea></label></div>';
    return '<form id="sp-form" novalidate><div class="sp-form-head"><div><h3>Define your requirements</h3><p class="muted">Review each category. The values are examples; replace them with your actual site requirements.</p></div>'+button('sp-reset','Reset inputs')+'</div><div class="sp-category-bar" role="group" aria-label="Requirement categories">'+keys.map(k=>'<button type="button" data-sp-category="'+k+'" aria-pressed="'+(s.group===k)+'">'+esc(M.groups[k])+'</button>').join('')+'</div>'+keys.map(k=>'<section class="sp-field-card" data-sp-section="'+k+'"'+(s.group===k?'':' hidden')+'><h4>'+esc(M.groups[k])+'</h4>'+ (k==='site'?'<p class="note">Room names generate illustrative zones, not measured walls. Enter counts for one site; multiple sites assume identical requirements.</p>'+site:'')+'<div class="fg sp-fields">'+M.fields.filter(f=>f[6]===k).map(f=>input(f,v[f[0]])).join('')+'</div></section>').join('')+'<div class="sp-step-footer"><div class="sp-category-actions">'+button('sp-prev-category','Previous category')+button('sp-next-category','Next category')+'</div><button class="btn" type="submit">Continue to analysis</button></div></form>';
  }
  function selectCategory(k,focus=false){
    const s=current;if(!groupKeys(s).includes(k))return;s.group=k;
    host.querySelectorAll('[data-sp-section]').forEach(p=>p.hidden=p.dataset.spSection!==k);
    host.querySelectorAll('[data-sp-category]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.spCategory===k)));
    const keys=groupKeys(s),i=keys.indexOf(k);$('#sp-prev-category').disabled=i===0;$('#sp-next-category').disabled=i===keys.length-1;
    if(focus)host.querySelector('[data-sp-section="'+k+'"] input')?.focus();
  }
  function setStep(n,focus=true){
    const s=current;if(!s||n<0||n>s.unlocked||n>3)return;
    s.step=n;drag=null;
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
    const mode=modeFromHash();if(!mode){current=null;drag=null;++loadToken;return;}
    if(current&&current.mode===mode)return;
    current=state(mode);drag=null;++loadToken;
    const s=current;
    host.innerHTML='<div class="pg-hd sp-heading"><div><p class="kicker">Solution planning workspace</p><h2 tabindex="-1" id="sp-title">'+esc(M.modes[mode][0])+'</h2></div><p class="lead">'+esc(M.modes[mode][1])+'. Build and review a preliminary design before requesting a quote.</p></div><div class="sp-topbar"><p id="sp-progress" class="sp-progress"></p><label class="sp-import-button btn o s">Open saved project<input id="sp-import" type="file" accept=".json,application/json" aria-label="Open saved project (.json)"></label><details class="sp-privacy"><summary>Project privacy</summary><p>Requirements and blueprints remain in memory until you choose an export or handoff. Download your project before refreshing. Blueprint backgrounds are excluded from JSON.</p></details></div><div class="subtabs sp-steps" id="sp-steps" role="tablist" aria-label="Solution planning steps">'+steps.map((label,i)=>'<button type="button" role="tab" data-sp-step="'+i+'" id="sp-tab-'+i+'" aria-controls="sp-panel-'+i+'"><span class="st-n">'+(i+1)+'</span><span>'+label+'</span></button>').join('')+'</div><p id="sp-status" class="sp-status" role="status" aria-live="polite"></p><section role="tabpanel" aria-labelledby="sp-tab-0" id="sp-panel-0" data-sp-panel="0" class="card sp-requirements">'+requirementForm(s)+'</section><section role="tabpanel" aria-labelledby="sp-tab-1" id="sp-panel-1" data-sp-panel="1" class="card sp-preview" hidden><div id="sp-result"></div><div class="sp-step-footer">'+button('sp-back-requirements','Back to requirements')+button('sp-to-design','Continue to design',true)+'</div></section><section role="tabpanel" aria-labelledby="sp-tab-2" id="sp-panel-2" data-sp-panel="2" class="card sp-design" hidden><div id="sp-design"></div><div class="sp-step-footer">'+button('sp-back-analysis','Back to analysis')+button('sp-to-export','Continue to export',true)+'</div></section><section role="tabpanel" aria-labelledby="sp-tab-3" id="sp-panel-3" data-sp-panel="3" class="card sp-docs" hidden><div id="sp-docs"></div><div class="sp-step-footer">'+button('sp-back-design','Back to design')+'</div></section>';
    host.querySelectorAll('[data-sp-step]').forEach(b=>b.addEventListener('click',()=>setStep(+b.dataset.spStep)));
    $('#sp-steps').addEventListener('keydown',ev=>{
      if(!['ArrowRight','ArrowLeft','Home','End'].includes(ev.key))return;ev.preventDefault();
      const n=ev.key==='Home'?0:ev.key==='End'?s.unlocked:Math.max(0,Math.min(s.unlocked,s.step+(ev.key==='ArrowRight'?1:-1)));setStep(n);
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
      s.plan=p;s.values={...p.r};s.drawings=M.diagrams(p);s.selected=null;s.dirty=false;s.edited=false;s.key='logical';s.history={};s.tool='Select';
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
  const tools=['Select','Pan','Connect','Rectangle','Wall','Line','Text'];
  const hint={Pan:'Drag or swipe to pan a zoomed board.',Select:'Select and drag an icon or drawing. Use the inspector to edit its properties.',Connect:'Select a starting icon and then a second icon to create a connection.',Rectangle:'Drag to draw a room or zone rectangle.',Wall:'Drag to draw a wall segment.',Line:'Drag to draw a line or cable route.',Text:'Click to place a text annotation; rename it in the inspector.'};
  const copy=d=>JSON.parse(JSON.stringify(d));
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,Math.round(v)));
  const marks=d=>d.shapes||(d.shapes=[]);
  const hist=s=>s.history[s.key]||(s.history[s.key]={undo:[],redo:[]});
  function remember(s,before){const h=hist(s);h.undo.push(before);if(h.undo.length>30)h.undo.shift();h.redo=[];s.edited=true;}
  function mutate(message,fn){const s=current,before=copy(s.drawings[s.key]);fn();remember(s,before);paintView();status(message);}
  function historyMove(direction){const s=current,h=hist(s),from=h[direction],to=h[direction==='undo'?'redo':'undo'];if(!from.length)return;to.push(copy(s.drawings[s.key]));s.drawings[s.key]=from.pop();s.edited=true;s.selected=null;s.linkIndex=-1;s.connectFrom=null;paintView();status(direction==='undo'?'Change undone.':'Change restored.');}
  function freshId(d){let id;do{id='custom'+(++version);}while(d.nodes.some(x=>x.id===id)||(d.shapes||[]).some(x=>x.id===id));return id;}
  const getSelection=(s,d)=>d.nodes.find(n=>n.id===s.selected)||(d.shapes||[]).find(n=>n.id===s.selected);
  function addComponent(type){
    const s=current,d=s.drawings[s.key];if(d.nodes.length>=80)return status('Limit: 80 components per diagram.');
    const {w,h}=E.nodeBounds(s.key,{type});let pos;
    for(let y=85;y<=545&&!pos;y+=h+12)for(let x=85;x<=915;x+=w+12)if(!d.nodes.some(n=>{const b=E.nodeBounds(s.key,n);return Math.abs(n.x-x)<(w+b.w)/2+6&&Math.abs(n.y-y)<(h+b.h)/2+6;})){pos={x,y};break;}
    const id=freshId(d);mutate(type+' added.',()=>{d.nodes.push({id,type,label:type,...(pos||{x:500,y:300})});s.selected=id;s.side='inspector';s.tool='Select';});
  }
  function newMark(type,x,y,x2,y2){
    const s=current,d=s.drawings[s.key];
    return {id:freshId(d),type,label:type==='Rectangle'?'New zone':type==='Text'?'New annotation':'',x1:clamp(x,10,990),y1:clamp(y,35,580),x2:clamp(x2,10,990),y2:clamp(y2,35,580)};
  }
  const nearShape=(sh,p)=>{
    const x=Math.min(sh.x1,sh.x2),y=Math.min(sh.y1,sh.y2),r=Math.max(sh.x1,sh.x2),b=Math.max(sh.y1,sh.y2);
    if(sh.type==='Rectangle')return p.x>=x-5&&p.x<=r+5&&p.y>=y-5&&p.y<=b+5;
    if(sh.type==='Text')return Math.abs(p.y-sh.y1)<16&&p.x>=sh.x1-8&&p.x<sh.x1+210;
    const dx=sh.x2-sh.x1,dy=sh.y2-sh.y1,t=Math.max(0,Math.min(1,((p.x-sh.x1)*dx+(p.y-sh.y1)*dy)/(dx*dx+dy*dy||1)));
    return Math.hypot(p.x-sh.x1-t*dx,p.y-sh.y1-t*dy)<10;
  };
  function renderDesign(){
    const s=current;if(!s.plan)return;
    const d=$('#sp-design'),docs=$('#sp-docs');
    d.innerHTML='<div class="sp-form-head"><div><h3>Review your architecture</h3><p class="muted">Use the suggested plans or customise each independent view. Diagram changes are annotations, not recalculated equipment quantities.</p></div>'+button('sp-editor-toggle','Edit diagram',true)+'</div><div class="subtabs sp-viewbar" role="tablist" aria-label="Architecture views">'+Object.entries(M.diagramNames).map(([k,label])=>'<button type="button" role="tab" id="sp-view-'+k+'" aria-controls="sp-diagram" data-sp-view="'+k+'">'+esc(k==='logical'?'Logical network':k==='physical'?'Physical infrastructure':'Floor layout')+'</button>').join('')+'</div><p class="note" id="sp-view-note"></p><div class="sp-editor-tools" id="sp-editor-tools" hidden><div class="sp-toolbar" role="group" aria-label="Drawing tools">'+tools.map(t=>'<button class="btn o s" type="button" data-sp-tool="'+t+'" aria-pressed="false">'+esc(t)+'</button>').join('')+'<span class="sp-tool-divider" aria-hidden="true"></span>'+button('sp-undo','Undo')+button('sp-redo','Redo')+button('sp-restore','Reset diagrams')+'</div><p id="sp-tool-hint" class="note"></p></div><div class="sp-designer" id="sp-designer"><div class="sp-board"><div class="sp-board-top"><span id="sp-board-name"></span><label>Zoom<select id="sp-zoom"><option value="fit">Fit</option><option value="100">100%</option><option value="125">125%</option><option value="150">150%</option></select></label></div><div class="sp-diagram-wrap" id="sp-diagram" role="tabpanel" tabindex="0"><canvas id="sp-canvas" width="1000" height="600" role="img" aria-label="Architecture diagram. Use the component and connection inspector for an accessible text alternative."></canvas></div><p class="note" id="sp-grid-note" hidden>Editor dot grid is not included in downloaded diagrams.</p></div><aside class="sp-editor" id="sp-editor" hidden><div class="sp-inspector-tabs" role="group" aria-label="Design panels">'+[['components','Icons'],['inspector','Properties'],['connections','Links']].map(([key,label])=>'<button type="button" data-sp-side="'+key+'" aria-pressed="false">'+label+'</button>').join('')+'</div><div id="sp-edit-controls"></div></aside></div><details class="sp-group sp-blueprint" id="sp-blueprint" hidden><summary>Optional reference blueprint</summary><p class="note">PNG/JPEG/WebP, up to 8 MB. The image stays in memory and is not measured or analysed. Align devices manually; convert PDF/CAD to an image first.</p><label><span>Choose reference image</span><input id="sp-file" type="file" accept="image/png,image/jpeg,image/webp"></label><div class="sp-blueprint-row"><p id="sp-file-name" class="note">'+esc(s.blueprintName||'No blueprint selected')+'</p>'+button('sp-remove-image','Remove image')+'</div></details>';
    docs.innerHTML='<div class="sp-form-head"><div><h3>Save, export and request review</h3><p class="muted">Your preliminary sizing, assumptions, security, acceptance plan and all three diagrams are included in the branded report.</p></div></div><label class="sp-notes"><span>Additional plan notes (optional)</span><textarea id="sp-notes" rows="3" maxlength="4000" placeholder="Add design decisions or customer review notes">'+esc(s.notes)+'</textarea></label><div id="sp-export-controls"><h4>Download your plan</h4><div class="sp-export-grid">'+[['sp-pdf','PDF report','Share a draft with your team.'],['sp-docx','Word (.docx)','Editable report text and tables.'],['sp-json','Project (.json)','Reopen and edit all drawings in this planner.']].map(([id,label,desc])=>'<article class="sp-export-card"><h4>'+label+'</h4><p>'+desc+'</p>'+button(id,id==='sp-json'?'Save editable project':'Download '+(id==='sp-pdf'?'PDF':'Word'),id==='sp-pdf')+'</article>').join('')+'</div><h4>Next steps</h4><div class="sp-export-grid">'+[['sp-review','Engineering review','Open your account with a draft requirement.','Continue to review'],['sp-audit','Network audit','Arrange a site assessment.','Book an audit'],['sp-quote','Request a quotation','Add your sizing summary to quote notes.','Add sizing to quote notes']].map(([id,label,desc,cta])=>'<article class="sp-export-card"><h4>'+label+'</h4><p>'+desc+'</p>'+button(id,cta)+'</article>').join('')+'</div></div><p class="note">PDF and Word include the reference image if selected, without editing dots or selection outlines. JSON excludes blueprints. Reports are drafts, not quotations. Nothing is submitted automatically; review sensitive content before sharing. Use the existing Requirements attachment limit (5 MB).</p>';
    $('#sp-notes').addEventListener('input',ev=>s.notes=ev.target.value);
    d.querySelectorAll('[data-sp-view]').forEach(b=>b.addEventListener('click',()=>{s.key=b.dataset.spView;s.selected=null;s.linkIndex=-1;s.connectFrom=null;s.tool='Select';drag=null;paintView();}));
    d.querySelector('.sp-viewbar').addEventListener('keydown',ev=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(ev.key))return;ev.preventDefault();const keys=Object.keys(M.diagramNames),i=keys.indexOf(s.key),next=ev.key==='Home'?0:ev.key==='End'?keys.length-1:(i+(ev.key==='ArrowRight'?1:-1)+keys.length)%keys.length;$('#sp-view-'+keys[next]).click();$('#sp-view-'+keys[next]).focus();});
    $('#sp-editor-toggle').addEventListener('click',()=>{s.editorOpen=!s.editorOpen;if(s.editorOpen&&s.zoom==='fit'&&globalThis.matchMedia?.('(max-width: 48rem)')?.matches)s.zoom='100';s.tool='Select';s.connectFrom=null;s.selected=null;drag=null;paintView();});
    d.querySelectorAll('[data-sp-tool]').forEach(b=>b.addEventListener('click',()=>{s.tool=b.dataset.spTool;s.connectFrom=null;drag=null;paintView();}));
    d.querySelectorAll('[data-sp-side]').forEach(b=>b.addEventListener('click',()=>{s.side=b.dataset.spSide;renderEditor();}));
    $('#sp-undo').addEventListener('click',()=>historyMove('undo'));
    $('#sp-redo').addEventListener('click',()=>historyMove('redo'));
    $('#sp-restore').addEventListener('click',()=>{if(!confirm('Reset all three architecture diagrams to the generated suggestion?'))return;s.drawings=M.diagrams(s.plan);s.history={};s.selected=null;s.connectFrom=null;s.edited=false;paintView();status('Suggested diagrams restored.');});
    $('#sp-zoom').addEventListener('change',ev=>{s.zoom=ev.target.value;$('#sp-diagram').dataset.zoom=s.zoom;});
    $('#sp-file').addEventListener('change',loadBlueprint);
    $('#sp-remove-image').addEventListener('click',()=>{++loadToken;s.blueprint=null;s.blueprintName='';$('#sp-file').value='';paintView();status('Blueprint removed.');});
    for(const [id,fmt] of [['sp-pdf','pdf'],['sp-docx','docx'],['sp-json','json']])$('#'+id).addEventListener('click',()=>{if(s.dirty)return;try{E.exportFile(fmt,s.plan,s.drawings,s.notes,s.blueprint);status('Draft '+fmt.toUpperCase()+' download requested.');}catch(err){status('Export failed: '+err.message);}});
    $('#sp-review').addEventListener('click',()=>handoff('review'));
    $('#sp-audit').addEventListener('click',()=>handoff('audit'));
    $('#sp-quote').addEventListener('click',()=>handoff('quote'));
    bindCanvas(s);paintView();
  }
  function connectNodes(from,to,label='',style='Cable'){
    const s=current,d=s.drawings[s.key];
    if(!from||!to||from===to)return status('Choose two different components.');
    if(d.links.length>=200)return status('Limit: 200 connections per diagram.');
    if(d.links.some(x=>x.from===from&&x.to===to||x.from===to&&x.to===from))return status('These components are already connected.');
    mutate('Connection added.',()=>{d.links.push({from,to,label,style});s.connectFrom=null;s.side='connections';});
  }
  function bindCanvas(s){
    const canvas=$('#sp-canvas');
    const coords=ev=>{const b=canvas.getBoundingClientRect();return {x:(ev.clientX-b.left)*1000/b.width,y:(ev.clientY-b.top)*600/b.height};};
    canvas.addEventListener('pointerdown',ev=>{
      if(!s.editorOpen||ev.button!==0)return;
      const d=s.drawings[s.key],p=coords(ev);
      if(s.tool==='Pan'){if(ev.pointerType==='touch')return;const wrap=$('#sp-diagram');drag={id:ev.pointerId,pan:true,x:ev.clientX,y:ev.clientY,left:wrap.scrollLeft,top:wrap.scrollTop};try{canvas.setPointerCapture(ev.pointerId);}catch{}return;}
      const node=[...d.nodes].reverse().find(n=>{const b=E.nodeBounds(s.key,n);return Math.abs(n.x-p.x)<=b.w/2&&Math.abs(n.y-p.y)<=b.h/2;});
      if(s.tool==='Connect'){
        if(!node)return status('Select a component icon to connect it.');
        if(!s.connectFrom){s.connectFrom=node.id;s.selected=node.id;paintView();status('Connection start set. Choose the destination.');}else connectNodes(s.connectFrom,node.id);
        return;
      }
      const before=copy(d);
      if(s.tool==='Select'){
        const shape=!node&&[...(d.shapes||[])].reverse().find(sh=>nearShape(sh,p)),item=node||shape;
        s.selected=item?.id||null;s.side='inspector';paintView();
        if(!item)return;
        drag={id:ev.pointerId,item,shape:!!shape,origin:copy(item),point:p,before};
      }else{
        if((d.shapes||[]).length>=100)return status('Limit: 100 drawings per view.');
        const preview=newMark(s.tool,p.x,p.y,p.x,p.y);drag={id:ev.pointerId,preview,point:p,before};
      }
      try{canvas.setPointerCapture(ev.pointerId);}catch{/* keyboard inspector remains available */}
      paintCanvas();
    });
    canvas.addEventListener('pointermove',ev=>{
      if(!drag||drag.id!==ev.pointerId)return;
      if(drag.pan){const box=$('#sp-diagram');box.scrollLeft=drag.left+drag.x-ev.clientX;box.scrollTop=drag.top+drag.y-ev.clientY;return;}
      const pt=coords(ev),dx=pt.x-drag.point.x,dy=pt.y-drag.point.y;
      if(drag.preview){drag.preview.x2=clamp(pt.x,10,990);drag.preview.y2=clamp(pt.y,35,580);}
      else if(drag.shape){const o=drag.origin,v=drag.item,ax=clamp(dx,10-Math.min(o.x1,o.x2),990-Math.max(o.x1,o.x2)),ay=clamp(dy,35-Math.min(o.y1,o.y2),580-Math.max(o.y1,o.y2));Object.assign(v,{x1:o.x1+ax,x2:o.x2+ax,y1:o.y1+ay,y2:o.y2+ay});}
      else {drag.item.x=clamp(drag.origin.x+dx,85,915);drag.item.y=clamp(drag.origin.y+dy,45,555);}
      paintCanvas();
    });
    canvas.addEventListener('pointerup',ev=>{
      if(!drag||drag.id!==ev.pointerId)return;
      const action=drag;drag=null;if(action.pan)return;const d=s.drawings[s.key];
      if(action.preview){
        const sh=action.preview;if(Math.hypot(sh.x2-sh.x1,sh.y2-sh.y1)<6){sh.x2=clamp(sh.x1+120,10,990);sh.y2=clamp(sh.y1+(sh.type==='Rectangle'?80:0),35,580);}
        marks(d).push(sh);s.selected=sh.id;s.side='inspector';s.tool='Select';
      }
      if(JSON.stringify(action.before)!==JSON.stringify(d))remember(s,action.before);paintView();
    });
    for(const event of ['pointercancel','lostpointercapture'])canvas.addEventListener(event,()=>{if(!drag)return;if(drag.before)s.drawings[s.key]=drag.before;drag=null;paintView();});
  }
  function paintCanvas(){
    const s=current;try{E.diagram($('#sp-canvas'),s.key,s.drawings[s.key],s.plan,s.key==='visual'?s.blueprint:null,s.editorOpen?s.selected:null,{grid:s.editorOpen,preview:drag?.preview});}catch(err){status('Diagram rendering unavailable: '+err.message);}
  }
  function paintView(){
    const s=current,v=s.key;
    host.querySelectorAll('[data-sp-view]').forEach(b=>{const active=b.dataset.spView===v;b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;});
    $('#sp-diagram').setAttribute('aria-labelledby','sp-view-'+v);$('#sp-diagram').dataset.zoom=s.zoom;$('#sp-zoom').value=s.zoom;
    $('#sp-board-name').textContent=M.diagramNames[v];
    $('#sp-view-note').textContent=v==='visual'?'Representative floor concept: '+s.plan.r.width+' m × '+(s.plan.r.area/s.plan.r.width).toFixed(1)+' m estimated envelope. Zones and grouped markers are not a measured floor plan or RF heatmap.':v==='logical'?'Logical security zones and allowed-flow concept. Confirm addressing, VLAN IDs and firewall rules with Sri Ranga.':'Equipment and connectivity by representative floor/site. Validate cable routes, uplinks, rack space and power.';
    $('#sp-blueprint').hidden=v!=='visual';$('#sp-file-name').textContent=s.blueprintName||'No blueprint selected';$('#sp-remove-image').disabled=!s.blueprint;
    $('#sp-editor-toggle').textContent=s.editorOpen?'Finish editing':'Edit diagram';$('#sp-editor-toggle').setAttribute('aria-expanded',String(s.editorOpen));
    $('#sp-editor').hidden=$('#sp-editor-tools').hidden=$('#sp-grid-note').hidden=!s.editorOpen;
    $('#sp-designer').classList.toggle('editing',s.editorOpen);$('#sp-canvas').dataset.tool=s.editorOpen?s.tool:'preview';
    host.querySelectorAll('[data-sp-tool]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.spTool===s.tool)));
    $('#sp-tool-hint').textContent=hint[s.tool]+(s.connectFrom?' Start selected.':'');
    $('#sp-undo').disabled=!hist(s).undo.length;$('#sp-redo').disabled=!hist(s).redo.length;
    paintCanvas();if(s.editorOpen)renderEditor();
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
        s.blueprint=c;s.blueprintName=file.name.slice(0,120);paintView();status('Reference blueprint loaded locally. Adjust nodes manually in the editor.');
      }finally{img.close();}
    }catch(err){if(token===loadToken)status('Blueprint could not be opened: '+err.message);}finally{ev.target.value='';}
  }
  function renderEditor(){
    const s=current,d=s.drawings[s.key],el=$('#sp-edit-controls'),item=getSelection(s,d),node=d.nodes.includes(item);
    host.querySelectorAll('[data-sp-side]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.spSide===s.side)));
    const option=(v,label,selected)=>'<option value="'+esc(v)+'"'+(v===selected?' selected':'')+'>'+esc(label)+'</option>';
    const nodeOptions=(selected='')=>option('','Choose component',selected)+d.nodes.map(n=>option(n.id,n.label+' · '+n.type,selected)).join('');
    const types=(arr,selected)=>arr.map(t=>option(t,t,selected)).join('');
    const field=(k,v,min,max,label=k.toUpperCase())=>'<label><span>'+label+'</span><input type="number" name="'+k+'" required min="'+min+'" max="'+max+'" step="1" value="'+Math.round(v)+'"></label>';
    if(s.side==='components'){
      el.innerHTML='<h4>Component library</h4><p class="note">Add an icon, then rename, move or change its type. '+d.nodes.length+'/80 components.</p><div class="sp-palette">'+M.nodeTypes.filter(t=>t!=='Room').map(type=>'<button type="button" data-sp-add="'+esc(type)+'"><canvas width="32" height="32" aria-hidden="true"></canvas><span>'+esc(type)+'</span></button>').join('')+'</div><h4>Drawing annotations</h4><form id="sp-add-shape"><label><span>Shape type</span><select name="type">'+types(M.shapeTypes,'Rectangle')+'</select></label><button type="submit" class="btn o s">Add drawing at centre</button></form><p class="note">Or choose a drawing tool and draw directly on the board.</p>';
      el.querySelectorAll('[data-sp-add]').forEach(b=>{E.icon(b.querySelector('canvas').getContext('2d'),b.dataset.spAdd,16,16,29);b.addEventListener('click',()=>{addComponent(b.dataset.spAdd);$('#sp-object')?.focus();});});
      $('#sp-add-shape').addEventListener('submit',ev=>{ev.preventDefault();if((d.shapes||[]).length>=100)return status('Limit: 100 drawings per view.');const type=new FormData(ev.target).get('type'),sh=newMark(type,420,250,580,type==='Rectangle'?350:250);mutate('Drawing added.',()=>{marks(d).push(sh);s.side='inspector';s.selected=sh.id;s.tool='Select';});$('#sp-object')?.focus();});
      return;
    }
    if(s.side==='inspector'){
      el.innerHTML='<h4>Object properties</h4><label><span>Select object</span><select id="sp-object">'+option('','Choose an object',s.selected||'')+d.nodes.map(n=>option(n.id,n.label+' · '+n.type,s.selected)).join('')+(d.shapes||[]).map(sh=>option(sh.id,(sh.label||sh.type)+' · drawing',s.selected)).join('')+'</select></label>'+
        (item?'<form id="sp-edit-item" class="fg"><label class="col-all"><span>Label</span><input name="label" '+(node?'required ':'')+'maxlength="70" value="'+esc(item.label)+'"></label><label class="col-all"><span>Type</span><select name="type">'+types(node?M.nodeTypes:M.shapeTypes,item.type)+'</select></label>'+
        (node?field('x',item.x,85,915,'X position')+field('y',item.y,45,555,'Y position'):field('x1',item.x1,10,990,'Start X')+field('y1',item.y1,35,580,'Start Y')+field('x2',item.x2,10,990,'End X')+field('y2',item.y2,35,580,'End Y'))+'<div class="col-all sp-inspector-actions"><button class="btn s" type="submit">Apply changes</button>'+button('sp-duplicate','Duplicate')+button('sp-delete','Remove object')+'</div></form>':'<p class="note">Select an icon or drawing on the board, or choose one from the list.</p>');
      $('#sp-object').addEventListener('change',ev=>{s.selected=ev.target.value||null;paintView();$('#sp-object').focus();});
      if(item){
        $('#sp-edit-item').addEventListener('submit',ev=>{ev.preventDefault();const data=Object.fromEntries(new FormData(ev.target)),label=data.label.trim();if(node&&!label)return status('Enter a component label.');
          mutate('Object updated.',()=>Object.assign(item,{type:data.type,label,...(node?{x:+data.x,y:+data.y}:{x1:+data.x1,y1:+data.y1,x2:+data.x2,y2:+data.y2})}));$('#sp-object').focus();});
        $('#sp-delete').addEventListener('click',()=>{mutate('Object removed.',()=>{if(node){d.nodes=d.nodes.filter(n=>n.id!==item.id);d.links=d.links.filter(l=>l.from!==item.id&&l.to!==item.id);}else d.shapes=marks(d).filter(sh=>sh.id!==item.id);s.selected=null;s.connectFrom=null;});$('#sp-object').focus();});
        $('#sp-duplicate').addEventListener('click',()=>{if(node&&d.nodes.length>=80||!node&&marks(d).length>=100)return status('Drawing limit reached.');const v={...item,id:freshId(d)};
          if(node){v.x=clamp(v.x+24,85,915);v.y=clamp(v.y+24,45,555);}else{const dx=Math.min(20,990-Math.max(v.x1,v.x2)),dy=Math.min(20,580-Math.max(v.y1,v.y2));v.x1+=dx;v.x2+=dx;v.y1+=dy;v.y2+=dy;}
          mutate('Object duplicated.',()=>{(node?d.nodes:marks(d)).push(v);s.selected=v.id;});$('#sp-object').focus();});
      }
      return;
    }
    const edgeIndex=Number.isInteger(s.linkIndex)&&s.linkIndex<d.links.length?s.linkIndex:-1,edge=d.links[edgeIndex],nodeName=id=>d.nodes.find(n=>n.id===id)?.label||'Component';
    el.innerHTML='<h4>Connections</h4><form id="sp-add-link" class="fg"><label class="col-all"><span>From</span><select name="from" required>'+nodeOptions(s.connectFrom||'')+'</select></label><label class="col-all"><span>To</span><select name="to" required>'+nodeOptions()+'</select></label><label class="col-all"><span>Connection type</span><select name="style">'+types(M.linkStyles,'Cable')+'</select></label><label class="col-all"><span>Label (optional)</span><input name="label" maxlength="40" placeholder="e.g. 10 Gb fibre"></label><button type="submit" class="btn s col-all">Add connection</button></form><h4>Edit existing links ('+d.links.length+')</h4><label><span>Select connection</span><select id="sp-link-list">'+option('','Choose connection',edgeIndex<0?'':String(edgeIndex))+d.links.map((l,i)=>option(String(i),nodeName(l.from)+' ↔ '+nodeName(l.to)+(l.label?' · '+l.label:''),String(edgeIndex))).join('')+'</select></label>'+
      (edge?'<form id="sp-edit-link" class="fg"><label class="col-all"><span>Connection type</span><select name="style">'+types(M.linkStyles,edge.style||'Cable')+'</select></label><label class="col-all"><span>Connection label</span><input name="label" maxlength="40" value="'+esc(edge.label)+'"></label><div class="sp-inspector-actions col-all"><button class="btn s" type="submit">Apply changes</button>'+button('sp-delete-link','Remove link')+'</div></form>':'<p class="note">Choose a link to edit or remove it.</p>');
    $('#sp-add-link').addEventListener('submit',ev=>{ev.preventDefault();const data=Object.fromEntries(new FormData(ev.target));connectNodes(data.from,data.to,data.label,data.style);});
    $('#sp-link-list').addEventListener('change',ev=>{s.linkIndex=ev.target.value===''?-1:+ev.target.value;renderEditor();$('#sp-link-list').focus();});
    if(edge){
      $('#sp-edit-link').addEventListener('submit',ev=>{ev.preventDefault();const data=Object.fromEntries(new FormData(ev.target));mutate('Connection updated.',()=>Object.assign(edge,data));$('#sp-link-list').focus();});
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
