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
  const state=mode=>{if(!projects.has(mode))projects.set(mode,{mode,values:M.defaults(mode),plan:null,drawings:null,notes:'',key:'logical',selected:null,blueprint:null,blueprintName:'',dirty:false,edited:false});return projects.get(mode);};
  const status=message=>{$('#sp-status').textContent=message;if(typeof toast==='function')toast(message);};
  const input=(f,v)=>{const [key,label,min,max,step]=f; if(key==='ha')return '<label>Firewall availability<select name="ha"><option value="0"'+(!v?' selected':'')+'>Single appliance</option><option value="1"'+(v?' selected':'')+'>High availability pair</option></select></label>';return '<label>'+esc(label)+'<input required name="'+key+'" type="number" min="'+min+'" max="'+max+'" step="'+step+'" value="'+esc(v)+'"></label>';};
  function requirementForm(s){
    const keys=['site',...M.groupMap[s.mode]],v=s.values;
    return '<form id="sp-form" novalidate><div class="sp-form-head"><div><h3>1. Define your requirements</h3><p class="muted">Defaults are examples. Replace them with your actual requirements. Enter counts per site; duplicate-site sizing assumes identical sites.</p></div>'+button('sp-reset','Reset inputs')+'</div><div class="fg"><label>Project or business name (optional)<input name="project" maxlength="120" value="'+esc(v.project)+'" placeholder="e.g. Bengaluru office"></label><label class="col-all">Business needs / existing problems (optional)<textarea name="description" rows="3" maxlength="2000" placeholder="Current network, applications, downtime, budget or migration constraints">'+esc(v.description)+'</textarea></label><label class="col-all">Representative floor room names (comma-separated)<textarea name="rooms" rows="2" maxlength="400" placeholder="Reception, Work area, Meeting room, IT rack">'+esc(v.rooms)+'</textarea><span class="note">Room names create illustrative zones, not measured walls. Add a blueprint after generating the plan.</span></label></div>'+keys.map((key,i)=>'<details class="sp-group"'+(i<2?' open':'')+'><summary>'+M.groups[key]+'</summary><div class="fg">'+M.fields.filter(f=>f[6]===key).map(f=>input(f,v[f[0]])).join('')+'</div></details>').join('')+'<div class="sp-actions"><button class="btn" type="submit">Generate suggested plan</button><a class="btn o" href="#tools">Quick calculators</a></div></form>';
  }
  function renderRoute(){
    const mode=modeFromHash();if(!mode){current=null;drag=null;++loadToken;return;}
    if(current&&current.mode===mode)return;
    current=state(mode);drag=null;++loadToken;
    const s=current;
    host.innerHTML='<nav class="crumbs" aria-label="Breadcrumb"><a href="#home">Home</a><span aria-hidden="true">/</span><a href="#tools">Planning tools</a><span aria-hidden="true">/</span><span aria-current="page">Solutions</span></nav><div class="pg-hd sp-heading"><div><p class="kicker">Solution planning workspace</p><h2 tabindex="-1" id="sp-title">'+esc(M.modes[mode][0])+'</h2></div><p class="lead">'+esc(M.modes[mode][1])+'. Build a preliminary design, review the assumptions and tailor the plan before requesting a quote.</p></div><nav class="sp-mode-nav" aria-label="Choose a solution">'+Object.entries(M.modes).map(([k,m])=>'<a class="sp-mode'+(k===mode?' active':'')+'" href="#solution-'+k+'"'+(k===mode?' aria-current="page"':'')+'>'+esc(m[0])+'</a>').join('')+'</nav><div class="sp-privacy"><p><strong>Private by design.</strong> Requirements and blueprints stay in this browser tab until you choose a handoff or export. Download a project to keep it; closing or refreshing clears the workspace. Share only what you intend to disclose.</p><label class="sp-file">Open saved project (.json)<input id="sp-import" type="file" accept=".json,application/json"></label></div><p id="sp-status" class="sp-status" role="status" aria-live="polite"></p><div class="sp-work"><section class="card sp-requirements">'+requirementForm(s)+'</section><section class="card sp-preview" id="sp-result"></section></div><section id="sp-design" class="card sp-design" hidden></section><section id="sp-docs" class="card sp-docs" hidden></section>';
    bindForm();renderResult();if(s.plan)renderDesign();
  }
  function bindForm(){
    const f=$('#sp-form');
    const updateRequirements=()=>{
      const s=current;for(const [k,v] of new FormData(f))s.values[k]=v;
      s.dirty=!!s.plan;if(s.dirty){$('#sp-stale').hidden=false; $('#sp-export-controls').hidden=true;}
    };
    f.addEventListener('input',updateRequirements);f.addEventListener('change',updateRequirements);
    f.addEventListener('submit',ev=>{
      ev.preventDefault();const s=current;
      const invalid=[...f.elements].find(el=>typeof el.checkValidity==='function'&&!el.checkValidity());
      if(invalid){const group=invalid.closest('details');if(group)group.open=true;invalid.reportValidity();invalid.focus();status('Check the highlighted requirement field.');return;}
      let p;try{p=M.calculate(s.mode,{...s.values,...Object.fromEntries(new FormData(f))});}catch(err){status(err.message);return;}
      if(s.edited&&!confirm('Generating a new suggestion replaces your edited diagram nodes and connections. Continue?'))return;
      s.plan=p;s.values={...p.r};s.drawings=M.diagrams(p);s.selected=null;s.dirty=false;s.edited=false;s.key='logical';
      renderResult();renderDesign();status('Suggested plan generated. Review the analysis, then open the architecture editor or download your draft.');
      $('#sp-result').scrollIntoView?.({block:'start'});
    });
    $('#sp-reset').addEventListener('click',()=>{
      const s=current;if((s.plan||s.values.description)&&!confirm('Reset this solution’s requirements and plan? Download it first if you need a copy.'))return;
      ++loadToken;projects.delete(s.mode);current=null;renderRoute();status('Example requirements restored.');
    });
    $('#sp-import').addEventListener('change',async ev=>{
      const file=ev.target.files[0],token=++loadToken;if(!file)return;
      try{
        if(file.size>1024*1024)throw Error('Project file must be under 1 MB.');
        const data=M.importProject(JSON.parse(await file.text()));if(token!==loadToken)return;
        const mode=data.plan.mode, previous=projects.get(mode);
        if(previous&&(previous.plan||previous.values.description)&&!confirm('Replace the existing '+M.modes[mode][0]+' project with this saved draft?'))return;
        projects.set(mode,{mode,values:{...data.plan.r},plan:data.plan,drawings:data.drawings,notes:data.notes,key:'logical',selected:null,blueprint:null,blueprintName:'',dirty:false,edited:true});
        current=null;location.hash='solution-'+mode;renderRoute();status('Project opened. Re-select any private blueprint image to restore its background.');
      }catch(err){if(token===loadToken)status('Could not open project: '+err.message);}
      finally{ev.target.value='';}
    });
  }
  function list(items){return '<ul class="sp-list">'+items.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>';}
  function renderResult(){
    const s=current,el=$('#sp-result');
    if(!s.plan){el.innerHTML='<p class="kicker">Your planning output</p><h3>Start with a requirement</h3><p>Complete the fields and generate the suggested plan. You’ll receive the calculations, an indicative equipment schedule, risks, security controls and three editable architecture views.</p><div class="sp-flow"><div><strong>Requirements</strong><span>Site, workload and capacity</span></div><div><strong>Analysis</strong><span>Transparent sizing and constraints</span></div><div><strong>Design</strong><span>Logical, physical and floor concept</span></div><div><strong>Review</strong><span>Branded files and Sri Ranga review</span></div></div><p class="note">'+esc(M.disclaimer)+'</p>';return;}
    const p=s.plan;
    el.innerHTML='<p class="kicker">Preliminary solution • review required</p><h3>2. Analysis and recommendations</h3><p><strong>'+esc(p.r.project||M.modes[s.mode][0])+'</strong> · '+p.r.users+' users/site · '+p.r.sites+' site(s)</p><p class="sp-warning" id="sp-stale"'+(s.dirty?'':' hidden')+'>Inputs changed. Generate again before exporting or sharing. The displayed results reflect the last generated values.</p><div class="sp-metrics">'+p.metrics.map(m=>'<div class="sp-metric"><span>'+esc(m.label)+'</span><strong>'+esc(m.value)+'</strong><small>'+esc(m.detail)+'</small></div>').join('')+'</div><h4>Indicative equipment schedule (all sites)</h4><div class="tw sp-table"><table><thead><tr><th scope="col">Component</th><th scope="col">Qty</th><th scope="col">Selection guidance</th></tr></thead><tbody>'+p.bom.map(b=>'<tr><td>'+esc(b.name)+'</td><td>'+esc(b.qty)+' '+esc(b.unit)+'</td><td>'+esc(b.spec)+'</td></tr>').join('')+'</tbody></table></div><details class="sp-group" open><summary>Assumptions and validation risks</summary>'+list([...p.assumptions,...p.risks])+'</details><details class="sp-group"><summary>Security architecture</summary>'+list(p.security)+'</details><details class="sp-group"><summary>Implementation and acceptance checklist</summary><ol class="sp-list">'+p.actions.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ol></details><p class="note">'+esc(p.disclaimer)+'</p><a class="btn o" href="#products">Explore products (no automatic SKU selection)</a>';
  }
  function renderDesign(){
    const s=current;if(!s.plan)return;
    const d=$('#sp-design'),docs=$('#sp-docs');d.hidden=docs.hidden=false;
    d.innerHTML='<div class="sp-form-head"><div><p class="kicker">Concept architecture</p><h3>3. Review or customise your design</h3><p class="muted">Three independent views for a representative site. You can use the suggestion as-is or edit the layouts and connections.</p></div>'+button('sp-restore','Restore suggested diagrams')+'</div><div class="sp-viewbar" role="group" aria-label="Architecture view">'+Object.entries(M.diagramNames).map(([k,label])=>'<button type="button" class="btn '+(s.key===k?'':'o')+'" data-sp-view="'+k+'" aria-pressed="'+(s.key===k)+'">'+esc(label)+'</button>').join('')+'</div><p class="note" id="sp-view-note"></p><div class="sp-diagram-wrap"><canvas id="sp-canvas" width="1000" height="600" role="img" aria-label="Architecture diagram. The node and connection editor below provides the text alternative."></canvas></div><div id="sp-blueprint" class="sp-blueprint" hidden><div><h4>Optional reference blueprint</h4><p class="note">One representative floor, PNG/JPEG/WebP, up to 8 MB. The image remains in memory only and is not measured or analysed. Align device markers manually. PDF or CAD drawings must first be converted to an image.</p><label>Choose image<input id="sp-file" type="file" accept="image/png,image/jpeg,image/webp"></label><p id="sp-file-name" class="note">'+esc(s.blueprintName||'No blueprint selected')+'</p>'+button('sp-remove-image','Remove image')+'</div></div><details class="sp-group sp-editor" id="sp-editor"><summary>Optional diagram editor · move, add or connect components</summary><p class="note">Select an item in the drawing or list. Drag it, or use X/Y controls (diagram units). Edits change design annotations only; change requirements and regenerate for recalculated quantities. Connections do not apply real device configuration.</p><div id="sp-edit-controls"></div></details>';
    docs.innerHTML='<div><p class="kicker">Sri Ranga document format</p><h3>4. Save, export and request review</h3><p class="muted">PDF and Word include sizing, bill of materials, assumptions, security, acceptance plan and all three diagrams. Project JSON reopens your editable diagrams here; blueprint files are excluded from JSON.</p></div><label>Additional plan notes (optional)<textarea id="sp-notes" rows="3" maxlength="4000" placeholder="Add design decisions or customer review notes">'+esc(s.notes)+'</textarea></label><div class="sp-actions" id="sp-export-controls"'+(s.dirty?' hidden':'')+'>'+button('sp-pdf','Download PDF',true)+button('sp-docx','Download Word (.docx)')+button('sp-json','Save editable project (.json)')+button('sp-review','Continue to engineering review')+button('sp-audit','Book a network audit')+button('sp-quote','Add sizing to quote notes')+'</div><p class="note">PDF and Word embed your selected reference image if present. These are draft plans, not approved quotations. Review sensitive content before sharing. Engineering review opens My Account with a draft requirement; nothing is submitted until you confirm there. Quote notes contain only a compact sizing summary; diagrams are not transmitted automatically. Download the PDF to attach it in Requirements (5 MB file limit).</p>';
    $('#sp-notes').addEventListener('input',ev=>s.notes=ev.target.value);
    d.querySelectorAll('[data-sp-view]').forEach(b=>b.addEventListener('click',()=>{s.key=b.dataset.spView;s.selected=null;drag=null;paintView();}));
    $('#sp-restore').addEventListener('click',()=>{if(!confirm('Reset all three architecture diagrams to the generated suggestion?'))return;s.drawings=M.diagrams(s.plan);s.selected=null;s.edited=false;paintView();status('Suggested diagrams restored.');});
    $('#sp-file').addEventListener('change',loadBlueprint);
    $('#sp-remove-image').addEventListener('click',()=>{++loadToken;s.blueprint=null;s.blueprintName='';$('#sp-file').value='';paintView();status('Blueprint removed.');});
    for(const [id,fmt] of [['sp-pdf','pdf'],['sp-docx','docx'],['sp-json','json']])$('#'+id).addEventListener('click',()=>{if(s.dirty)return;try{E.exportFile(fmt,s.plan,s.drawings,s.notes,s.blueprint);status('Draft '+fmt.toUpperCase()+' download requested.');}catch(err){status('Export failed: '+err.message);}});
    $('#sp-review').addEventListener('click',()=>handoff('review'));
    $('#sp-audit').addEventListener('click',()=>handoff('audit'));
    $('#sp-quote').addEventListener('click',()=>handoff('quote'));
    const canvas=$('#sp-canvas');
    const coords=ev=>{const b=canvas.getBoundingClientRect();return {x:(ev.clientX-b.left)*1000/b.width,y:(ev.clientY-b.top)*600/b.height};};
    canvas.addEventListener('pointerdown',ev=>{
      if(!$('#sp-editor').open)return;
      const point=coords(ev),node=[...s.drawings[s.key].nodes].reverse().find(n=>Math.abs(n.x-point.x)<80&&Math.abs(n.y-point.y)<33);
      if(!node)return;s.selected=node.id;drag={id:ev.pointerId,node};try{canvas.setPointerCapture(ev.pointerId);}catch{/* fallback */}paintView();
    });
    canvas.addEventListener('pointermove',ev=>{
      if(!drag||drag.id!==ev.pointerId)return;const pt=coords(ev);drag.node.x=Math.max(85,Math.min(915,Math.round(pt.x)));drag.node.y=Math.max(45,Math.min(555,Math.round(pt.y)));s.edited=true;paintCanvas();
    });
    for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,()=>{if(drag){drag=null;paintView();}});
    paintView();
  }
  function paintCanvas(){
    const s=current;try{E.diagram($('#sp-canvas'),s.key,s.drawings[s.key],s.plan,s.key==='visual'?s.blueprint:null,s.selected);}catch(err){status('Diagram rendering unavailable: '+err.message);}
  }
  function paintView(){
    const s=current,v=s.key;
    host.querySelectorAll('[data-sp-view]').forEach(b=>{b.classList.toggle('o',b.dataset.spView!==v);b.setAttribute('aria-pressed',String(b.dataset.spView===v));});
    $('#sp-view-note').textContent=v==='visual'?'Representative floor concept: '+s.plan.r.width+' m × '+(s.plan.r.area/s.plan.r.width).toFixed(1)+' m estimated envelope; device markers may represent groups. Not a measured plan or RF heatmap.':v==='logical'?'Logical security zones and allowed-flow concept; confirm addressing, VLAN IDs and firewall rules with Sri Ranga.':'Equipment and connectivity by representative floor/site; cables, uplinks, rack space and power require a measured survey.';
    $('#sp-blueprint').hidden=v!=='visual';$('#sp-file-name').textContent=s.blueprintName||'No blueprint selected';$('#sp-remove-image').disabled=!s.blueprint;
    paintCanvas();renderEditor();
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
    const s=current,d=s.drawings[s.key],el=$('#sp-edit-controls'),node=d.nodes.find(n=>n.id===s.selected);
    const opts=(none=false)=> (none?'<option value="">Choose a component</option>':'')+d.nodes.map(n=>'<option value="'+esc(n.id)+'"'+(n.id===s.selected?' selected':'')+'>'+esc(n.type+' · '+n.label)+'</option>').join('');
    const types=selected=>M.nodeTypes.map(t=>'<option'+(t===selected?' selected':'')+'>'+esc(t)+'</option>').join('');
    el.innerHTML='<label>Diagram component<select id="sp-node">'+opts(true)+'</select></label>'+(node?'<form id="sp-edit-node" class="fg"><label>Label<input name="label" required maxlength="70" value="'+esc(node.label)+'"></label><label>Type<select name="type">'+types(node.type)+'</select></label><label>X (85–915)<input type="number" name="x" min="85" max="915" step="1" required value="'+Math.round(node.x)+'"></label><label>Y (45–555)<input type="number" name="y" min="45" max="555" step="1" required value="'+Math.round(node.y)+'"></label><div class="col-all sp-actions"><button class="btn s">Apply component edits</button>'+button('sp-delete-node','Remove selected component')+'</div></form>':'<p class="note">Select a component to move or edit it.</p>')+'<form id="sp-add-node" class="fg"><label>New component type<select name="type">'+types('Switch')+'</select></label><label>New component label<input name="label" maxlength="70" required placeholder="e.g. Distribution switch"></label><div class="col-all"><button class="btn o s">Add component</button></div></form><form id="sp-add-link" class="fg"><label>Connect from<select name="from" required>'+opts(true)+'</select></label><label>Connect to<select name="to" required>'+opts(true)+'</select></label><label>Connection label (optional)<input name="label" maxlength="40" placeholder="e.g. Fibre trunk"></label><div class="sp-actions"><button class="btn o s">Add connection</button></div></form><h4>Connections ('+d.links.length+')</h4><div class="sp-link-list">'+(d.links.length?d.links.map((l,i)=>'<div><span>'+esc(d.nodes.find(n=>n.id===l.from).label)+' ↔ '+esc(d.nodes.find(n=>n.id===l.to).label)+(l.label?' · '+esc(l.label):'')+'</span><button type="button" class="btn o s" data-sp-remove="'+i+'" aria-label="Remove connection '+(i+1)+'">Remove</button></div>').join(''):'<p class="note">No connections.</p>')+'</div>';
    const update=message=>{s.edited=true;paintView();status(message);};
    $('#sp-node').addEventListener('change',ev=>{s.selected=ev.target.value||null;paintView();$('#sp-node').focus();});
    if(node){
      $('#sp-edit-node').addEventListener('submit',ev=>{ev.preventDefault();const data=Object.fromEntries(new FormData(ev.target));if(!data.label.trim())return status('Enter a component label.');Object.assign(node,{type:data.type,label:data.label.trim(),x:+data.x,y:+data.y});update('Component updated.');$('#sp-node').focus();});
      $('#sp-delete-node').addEventListener('click',()=>{d.nodes=d.nodes.filter(n=>n.id!==s.selected);d.links=d.links.filter(l=>l.from!==s.selected&&l.to!==s.selected);s.selected=null;update('Component and its connections removed.');$('#sp-node').focus();});
    }
    $('#sp-add-node').addEventListener('submit',ev=>{ev.preventDefault();if(d.nodes.length>=80)return status('Limit: 80 components per diagram.');const data=Object.fromEntries(new FormData(ev.target));if(!data.label.trim())return status('Enter a component label.');let id;do{id='custom'+(++version);}while(d.nodes.some(n=>n.id===id));d.nodes.push({id,type:data.type,label:data.label.trim(),x:500,y:300});s.selected=id;update('Component added. Select a position or drag it.');$('#sp-node').focus();});
    $('#sp-add-link').addEventListener('submit',ev=>{ev.preventDefault();const l=Object.fromEntries(new FormData(ev.target));if(!l.from||!l.to||l.from===l.to)return status('Choose two different components.');if(d.links.length>=200)return status('Limit: 200 connections per diagram.');if(d.links.some(x=>x.from===l.from&&x.to===l.to||x.from===l.to&&x.to===l.from))return status('These components are already connected.');d.links.push(l);update('Connection added.');$('#sp-node').focus();});
    el.querySelectorAll('[data-sp-remove]').forEach(b=>b.addEventListener('click',()=>{d.links.splice(+b.dataset.spRemove,1);update('Connection removed.');$('#sp-node').focus();}));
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
