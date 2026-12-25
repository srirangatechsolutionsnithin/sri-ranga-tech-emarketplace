/* Presentation-only refinements. Keep the existing inputs, saved schema,
   validation, calculation and export paths; never clone live form controls. */
(function(root){
  'use strict';
  const doc=root.document,one=(p,s)=>p.querySelector(s),all=(p,s)=>[...p.querySelectorAll(s)];
  const make=(tag,cls,text)=>{const e=doc.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e;};
  const essentials={site:['users','sites','floors','area','width'],network:['wired','extra'],wireless:['devices'],cctv:['cameras','days'],server:['data'],firewall:['wan','links','vpn','ha']};
  const prompts={site:'Start with one representative site. Enter the actual floor area and width; the depth is calculated. Identical sites share these assumptions.',network:'Count wired staff seats and other wired devices, excluding access points and cameras counted separately.',wireless:'Estimate the maximum devices connected at the same time, including visitors and mobile devices.',cctv:'Choose the camera count and the number of days recordings must be kept.',server:'Start with the live data you need to store. Review workload and recovery targets below before procurement.',firewall:'Enter your internet capacity, remote users and redundancy needs.'};
  const groups={
    systems:[['Equipment & racks',['library','placement','profiles','rackfaces']],['Connectivity',['ports','allocate','uplinks','aggregation','optical','resilience']],['Segmentation & routing',['vlans','bindings','spanning','routing','routepolicy']],['Power & environment',['poe','feeds','redundancy','ups','thermal']]],
    coordination:[['Pathways & separation',['solids','trays','fittings','segregation']],['Cables & installation',['specs','network','racks','pulling','review']]],
    building:[['Building & routes',['storeys','risers','links','exchange']],['Model & verification',['rf','clashes','model']]],
    engineering:[['Cable routes',['routing','height','results','3d']],['Wireless',['wireless','interference','channel','placement']]]
  };
  const guidance={
    rooms:'Check the metre scale, then adjust room dimensions in the diagram or room inspector.',
    programme:'Review proposed office spaces before replacing the existing floor layout.',
    linked:'Link aligned walls and rooms when you need to resize adjacent spaces together.',
    image:'Import a reference image, then align it to known measurements.',
    features:'Review each detected feature before applying it to the editable plan.',
    text:'Review recognized room labels and dimensions; recognition is not a measurement.',
    cad:'Import supported DXF or IFC geometry, select layers and confirm units before applying.',
    storeys:'Capture the representative floor as a storey, then add or import other storeys.',
    risers:'Define approved vertical cable paths between the saved storeys.',
    links:'Connect endpoints through the saved floor and riser model.',
    rf:'Review predictive signal paths across saved storeys; validate with a site survey.',
    model:'Inspect and adjust existing model objects in the interactive 3D view.',
    clashes:'Screen proposed cable and service intersections; confirm clearances on site.',
    exchange:'Preview and validate supported IFC building geometry before applying.',
    routing:'Set cable routing assumptions, apply them, then inspect Analysis results.',
    height:'Set mounting and pathway heights to estimate vertical cable allowances.',
    wireless:'Set intended coverage and signal assumptions, then apply. Review the predicted layer.',
    interference:'Review channel interference using planning assumptions, not measured spectrum.',
    channel:'Compare suggested channels, then review and apply only suitable assignments.',
    placement:'Review suggested AP placement against room use, obstacles and site requirements.',
    results:'Review the current applied cable and RF results; unresolved routes need inspection.',
    '3d':'Inspect route lengths and height assumptions in the current projected model.',
    solids:'Add known structural or service obstacles before checking cable routes.',
    trays:'Define actual tray dimensions, fill and connected sections.',
    fittings:'Review tray transitions and bend feasibility using actual fitting dimensions.',
    segregation:'Check separation and segregation against the selected project requirements.',
    specs:'Set cable diameter and bend properties from the selected cable datasheet.',
    network:'Review which connected tray sections can carry each modeled route.',
    racks:'Review installed rack positions, unit capacity and equipment elevations.',
    pulling:'Check draft installation constraints; confirm installation method with the contractor.',
    review:'Review coordination findings after defining cable pathways and equipment.',
    library:'Choose an existing equipment template; confirm the exact SKU and datasheet.',
    profiles:'Create or verify the port and power profile for each installed device.',
    rackfaces:'Inspect the front and rear port layout; compare to the actual equipment.',
    ports:'Connect declared device ports and patch-panel paths before reviewing links.',
    allocate:'Review suggested free ports before applying the allocation.',
    uplinks:'Review estimated demand against the modeled link speed and capacity.',
    aggregation:'Group compatible parallel links; verify both peers support the selected mode.',
    optical:'Select a complete fibre circuit and check both endpoint optics and the loss budget.',
    resilience:'Review the modeled alternate paths and single points of failure.',
    vlans:'Define intended network segments and non-overlapping IPv4 subnets.',
    bindings:'Assign VLANs and access/trunk behavior to the declared device ports.',
    spanning:'Choose the protocol and participating switch links; review the forwarding topology.',
    routepolicy:'Review explicit routed transit and least-privilege policy intent; nothing configures live devices.',
    poe:'Review powered-device demand and switch port and total budgets.',
    feeds:'Assign equipment power feeds to declared PDUs and UPS units.',
    redundancy:'Review A/B feeds and common failure points before claiming resilience.',
    ups:'Estimate runtime with the entered load and battery assumptions.',
    thermal:'Review estimated heat load and available cooling; verify actual equipment and room conditions.'
  };
  function details(title,cls){
    const d=make('details',cls),summary=make('summary','',title);d.append(summary);return d;
  }
  function assumptions(grid,names,title){
    const labels=all(grid,':scope > label').filter(l=>names.includes(one(l,'[name]')?.name));if(!labels.length)return;
    const d=details(title,'sp-ux-details'),summary=one(d,'summary'),body=make('div','fg sp-ux-detail-fields'),snapshot=make('p','sp-ux-values');
    d.append(snapshot,body);grid.append(d);body.append(...labels);
    const refresh=()=>{snapshot.textContent=labels.map(l=>{const el=one(l,'[name]');return (one(l,'span')?.textContent||el.name)+': '+(el.selectedOptions?.[0]?.textContent??(el.value||'Not specified'));}).join(' · ');summary.textContent=title+' ('+labels.length+')';};
    refresh();d.addEventListener('input',refresh);d.addEventListener('change',refresh);return d;
  }
  // Optional floor-envelope sketch. A preview does not change requirements;
  // applying updates the original width/area controls together.
  function footprintSketch(grid,anchor){
    const panel=details('Sketch floor size visually','sp-ux-details sp-ux-footprint'),canvas=make('canvas','sp-ux-footprint-canvas'),caption=make('p','note'),apply=make('button','btn o s','Apply floor size');
    apply.type='button';apply.id='sp-footprint-apply';canvas.id='sp-footprint-canvas';canvas.width=420;canvas.height=210;canvas.tabIndex=0;canvas.setAttribute('role','group');
    const area=one(grid,'[name=area]'),width=one(grid,'[name=width]'),ctx=canvas.getContext('2d');if(!ctx)return;
    let w=20,a=400,k=1,drag=null;const ox=28,oy=26;
    const valid=()=>Number.isFinite(w)&&Number.isFinite(a)&&w>=3&&w<=250&&a>=10&&a<=25000&&a/w>=3&&a/w<=250;
    function draw(rescale=false){
      const depth=a/w;if(rescale)k=valid()?Math.min(230/w,120/depth):1;
      const css=root.getComputedStyle(canvas),ink=css.color,accent=css.getPropertyValue('--saffron').trim()||'#c88a23';
      ctx.clearRect(0,0,420,210);
      if(valid()){
        const X=ox+w*k,Y=oy+depth*k;ctx.fillStyle=accent;ctx.globalAlpha=.13;ctx.fillRect(ox,oy,w*k,depth*k);ctx.globalAlpha=1;ctx.strokeStyle=accent;ctx.lineWidth=2;ctx.strokeRect(ox,oy,w*k,depth*k);
        ctx.fillStyle=ink;ctx.font='12px sans-serif';ctx.textAlign='center';ctx.fillText(w+' m',(ox+X)/2,oy-9);ctx.textAlign='left';ctx.fillText(depth.toFixed(2)+' m',X+9,(oy+Y)/2);
        ctx.fillStyle=accent;ctx.fillRect(X-7,Y-7,14,14);ctx.strokeStyle=ink;ctx.strokeRect(X-7,Y-7,14,14);
      }
      const text=valid()?w+' × '+depth.toFixed(2)+' m · '+a+' m²':'Enter a valid floor width and area to begin.';
      caption.textContent=text;canvas.setAttribute('aria-label','Floor size sketch: '+text+'. Use arrow keys to adjust width and depth in metres.');apply.disabled=!valid()||(+width.value===w&&+area.value===a);
    }
    function read(){w=+width.value;a=+area.value;draw(true);}
    function resize(nextW,nextDepth){w=Math.max(3,Math.min(250,Math.round(nextW)));const d=Math.max(3,Math.min(250,nextDepth,25000/w));a=Math.max(10,Math.min(25000,Math.round(w*d)));draw();}
    const coords=ev=>{const b=canvas.getBoundingClientRect();return {x:(ev.clientX-b.left)*420/b.width,y:(ev.clientY-b.top)*210/b.height};};
    canvas.addEventListener('pointerdown',ev=>{if(ev.button!==0||!valid())return;const p=coords(ev),X=ox+w*k,Y=oy+a/w*k;if(Math.abs(p.x-X)>18||Math.abs(p.y-Y)>18)return;ev.preventDefault();drag={id:ev.pointerId,x:p.x,y:p.y,w,d:a/w,k};canvas.setPointerCapture?.(ev.pointerId);});
    canvas.addEventListener('pointermove',ev=>{if(drag?.id!==ev.pointerId)return;const p=coords(ev);resize(drag.w+(p.x-drag.x)/drag.k,drag.d+(p.y-drag.y)/drag.k);});
    for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,ev=>{if(drag?.id===ev.pointerId){if(type!=='pointerup'){w=drag.w;a=Math.round(w*drag.d);}drag=null;draw(true);}});
    canvas.addEventListener('keydown',ev=>{if(!valid()||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(ev.key))return;ev.preventDefault();const step=ev.shiftKey?5:1;resize(w+(ev.key==='ArrowRight'?step:ev.key==='ArrowLeft'?-step:0),a/w+(ev.key==='ArrowDown'?step:ev.key==='ArrowUp'?-step:0));draw(true);});
    apply.addEventListener('click',()=>{if(!valid())return;width.value=String(w);area.value=String(a);area.dispatchEvent(new root.Event('change',{bubbles:true}));read();});
    for(const input of [area,width]){input.addEventListener('input',read);input.addEventListener('change',read);}
    panel.addEventListener('toggle',()=>{if(panel.open)read();else drag=null;});
    panel.append(make('p','note','Drag the gold corner, or use the arrow keys on the sketch. Apply to update the actual sizing inputs above; verify against site measurements.'),canvas,caption,apply);anchor.after(panel);read();
  }
  function requirements(host){
    for(const p of all(host,'[data-sp-section]')){
      const key=p.dataset.spSection,grid=one(p,'.sp-fields'),context=one(p,'.sp-context'),note=one(p,':scope > .note');
      if(note)note.textContent=prompts[key];else one(p,'h4').after(make('p','note sp-ux-intro',prompts[key]));
      const fields=all(grid,':scope > label').map(l=>one(l,'[name]').name);
      assumptions(grid,fields.filter(k=>!essentials[key].includes(k)),'Review sizing assumptions');
      if(context){const d=details('Project notes & room names (optional)','sp-ux-details');context.before(d);d.append(make('p','note','Room names generate proposed spaces, not a surveyed floor. Add context if it helps describe your project.'),context);grid.after(d);}
      if(key==='site'){const dimensions=make('p','sp-ux-dimension note');grid.after(dimensions);
        const update=()=>{const a=Number(one(grid,'[name=area]').value),w=Number(one(grid,'[name=width]').value),depth=a/w;dimensions.textContent=Number.isFinite(depth)&&w>0&&a>0?'Proposed floor: '+w+' m × '+depth.toFixed(2)+' m. '+(depth<3||depth>250?'Adjust the area or width to keep depth within 3–250 m.':'Confirm these dimensions on site.'):'Enter actual area and width to estimate the floor depth.';};
        grid.addEventListener('input',update);grid.addEventListener('change',update);update();footprintSketch(grid,dimensions);
        const box=make('div','sp-ux-count-suggestion'),explain=make('p','note'),apply=make('button','btn o s','Use example device counts');apply.type='button';box.hidden=true;box.append(explain,apply);dimensions.after(box);
        const form=one(host,'#sp-form'),users=one(grid,'[name=users]');let usersEdited=false;
        users.addEventListener('input',()=>{usersEdited=true;});users.addEventListener('change',()=>{usersEdited=true;});
        const suggestions=()=>[['wired',Math.ceil(+users.value*.75),'wired seats'],['devices',+users.value*2,'Wi-Fi devices'],['vpn',Math.ceil(+users.value*.25),'VPN users']].filter(([k])=>one(form,'[name="'+k+'"]'));
        const review=()=>{const n=Number(users.value);box.hidden=!Number.isInteger(n)||n<1||n>5000||!usersEdited||suggestions().every(([k,v])=>Number(one(form,'[name="'+k+'"]').value)===v);explain.textContent='Optional example for '+n+' users: '+suggestions().map(([,v,label])=>v+' '+label).join(' · ')+'. Applying replaces just these counts; review them for your site.';};
        apply.addEventListener('click',()=>{for(const [k,v] of suggestions()){const el=one(form,'[name="'+k+'"]');el.value=String(v);el.dispatchEvent(new Event('change',{bubbles:true}));}review();});
        form.addEventListener('input',review);form.addEventListener('change',review);review();
      }
    }
    const header=one(host,'#sp-form .sp-form-head .muted');header.textContent='Change the example values to match your site. Review the editable sizing assumptions in each category before generating the plan.';
  }
  function reveal(el){for(let p=el.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;}
  function requirementError(host,message){
    const key=/wired seats/i.test(message)?'wired':/floor depth/i.test(message)?'width':/vpn users/i.test(message)?'vpn':/at least one camera/i.test(message)?'cameras':/peak wi-fi device count/i.test(message)?'devices':null;
    const field=key&&one(host,'#sp-form [name="'+key+'"]');if(field){const cat=field.closest('[data-sp-section]').dataset.spSection;one(host,'[data-sp-category="'+cat+'"]').click();reveal(field);field.focus({preventScroll:true});}return !!field;
  }
  // Navigate using existing guarded category/task transitions. If a category
  // change was refused because of a draft, never activate a same-ID task in the
  // previous category.
  function openTask(host,category,task){
    const target=one(host,'#sp-advanced-workspace [data-sp-side="'+category+'"]');if(!target||target.disabled)return;
    target.click();if(target.getAttribute('aria-pressed')!=='true')return;
    const tab=one(host,'#sp-eng-tab-'+task);tab?.click();one(host,'#sp-advanced-workspace').scrollIntoView?.({block:'start',behavior:'instant'});
  }
  function nextTask(s,id){
    const d=s.drawings.visual,b=d.building,sys=b?.systems,np=sys?.networkPlan,c=b?.coordination,hasStoreys=!!b?.floors?.length,p=s.side;
    const action=(category,task,label)=>({category,task,label});
    if(p==='floor'){if(!d.scaled)return null;return id==='rooms'?action('reference','image','Align a blueprint'):id==='programme'?action('floor','rooms','Check room dimensions'):action('bim','objects','Review BIM properties');}
    if(p==='reference')return id==='cad'?action('floor','rooms','Review floor dimensions'):id==='image'?action('reference','features','Review detected features'):action('reference','image','Check image alignment');
    if(p==='engineering'){if(id==='routing'||id==='height'||id==='wireless'||id==='interference')return action('engineering','results','Review applied results');if(id==='results'&&!hasStoreys)return action('building','storeys','Save a building storey');return null;}
    if(p==='building'){
      if(!hasStoreys&&id!=='storeys')return action('building','storeys','Save a building storey');
      if(id==='storeys')return hasStoreys?action('coordination','racks','Review rack elevations'):null;
      if(id==='risers')return action('building','links','Review inter-floor links');if(id==='links')return action('coordination','network','Review tray routes');return null;
    }
    if(p==='coordination'){if(!hasStoreys)return action('building','storeys','Save a building storey');if(id==='racks')return action('systems','library','Select equipment');if(id==='network'&&!c?.trays?.length)return action('coordination','trays','Define tray sections');if(id==='pulling')return action('coordination','specs','Review cable specifications');return null;}
    if(p==='systems'){
      if(['library','placement','rackfaces','feeds','thermal'].includes(id)&&!c?.racks?.length)return action('coordination','racks','Define rack elevations');
      if(['ports','allocate','uplinks','aggregation','optical','resilience','bindings','spanning','routing','routepolicy','poe'].includes(id)&&!sys?.profiles?.length)return action('systems','profiles','Create port profiles');
      if(['uplinks','aggregation','optical','resilience','spanning'].includes(id)&&!sys?.connections?.length)return action('systems','ports','Connect device ports');
      if(['bindings','routing','routepolicy'].includes(id)&&!np?.vlans?.length)return action('systems','vlans','Define VLANs and subnets');
      if(['routing','routepolicy'].includes(id)&&!np?.bindings?.length)return action('systems','bindings','Assign VLANs to ports');
      const map={library:['profiles','Review device port profiles'],profiles:['ports','Connect device ports'],ports:['allocate','Review available ports'],allocate:['uplinks','Review uplink capacity'],uplinks:['aggregation','Review link aggregation'],vlans:['bindings','Assign VLANs to ports'],bindings:['routing','Review L3 gateways'],routing:['routepolicy','Review transit and policy'],feeds:['redundancy','Review redundant feeds'],redundancy:['ups','Review UPS runtime']};
      if(map[id])return action('systems',...map[id]);
    }
    return null;
  }
  function setupEngineeringNavigator(host,s){
    const work=one(host,'#sp-advanced-workspace'),navigation=one(work,'.sp-eng-mobile-navigation'),nav=make('div','sp-ux-engineering-navigation');
    const controls=make('div','sp-ux-engineering-switch'),heading=make('strong','','Choose an engineering task'),browse=make('button','btn o s','Browse task tiles');
    browse.type='button';browse.id='sp-eng-browse-tasks';browse.setAttribute('aria-controls','sp-eng-task-nav');controls.append(heading,browse);
    const prerequisite=make('div','sp-ux-engineering-prerequisite'),caption=make('p','note','Save a storey to unlock MEP, rack and network tasks.'),start=make('button','btn o s','Save a storey');
    start.type='button';start.id='sp-eng-storey-shortcut';start.addEventListener('click',()=>openTask(host,'building','storeys'));prerequisite.id='sp-eng-prerequisite';prerequisite.append(caption,start);
    nav.append(controls,prerequisite);one(work,'.sp-eng-nav').before(nav);
    const display=()=>{const tiles=s.engineeringNavigation==='tiles';work.dataset.spNavMode=tiles?'tiles':'compact';browse.textContent=tiles?'Use compact selectors':'Browse task tiles';browse.setAttribute('aria-pressed',String(tiles));};
    browse.addEventListener('click',()=>{s.engineeringNavigation=s.engineeringNavigation==='tiles'?'compact':'tiles';display();});
    navigation.querySelector('label span').textContent='Category';display();
  }
  function taskTabs(s,tasks,onSelect,$){
    const nav=$('#sp-eng-task-nav'),mobile=$('#sp-mobile-eng-task'),key=s.side,container=nav.parentElement;
    for(const e of all(container,':scope > .sp-ux-task-group,:scope > .sp-ux-task-guide'))e.remove();
    const assigned=new Set(),clusters=(groups[key]||[]).map(([label,ids])=>[label,ids.map(id=>tasks.find(t=>t[0]===id)).filter(Boolean).map(t=>{assigned.add(t[0]);return t;})]).filter(x=>x[1].length);
    const remaining=tasks.filter(t=>!assigned.has(t[0]));if(remaining.length)clusters.push([clusters.length?'Other tasks':'Tasks',remaining]);
    const byId=id=>clusters.findIndex(c=>c[1].some(t=>t[0]===id));
    $('#sp-mobile-task-field').hidden=false;mobile.replaceChildren();
    for(const [label,list] of clusters){const parent=clusters.length>1?doc.createElement('optgroup'):mobile;if(parent!==mobile){parent.label=label;mobile.append(parent);}for(const [id,name] of list){const option=make('option','',name);option.value=id;parent.append(option);}}
    const group=make('div','sp-ux-task-group');group.setAttribute('role','group');group.setAttribute('aria-label','Engineering task groups');
    nav.before(group);group.hidden=clusters.length<=1;
    clusters.forEach(([name],i)=>{const b=make('button','',name);b.type='button';b.dataset.uxGroup=i;group.append(b);});
    const guide=make('div','sp-ux-task-guide'),guidetext=make('p'),next=make('button','btn o s sp-ux-next-task');next.type='button';next.hidden=true;guide.append(guidetext,next);nav.after(guide);let nextAction=null;next.addEventListener('click',()=>{if(nextAction)openTask(container.closest('#solution-workspace'),nextAction.category,nextAction.task);});
    nav.replaceChildren();
    for(const [id,name] of clusters.flatMap(c=>c[1])){const b=make('button','',name);b.type='button';b.id='sp-eng-tab-'+id;b.dataset.engTask=id;b.setAttribute('role','tab');b.setAttribute('aria-controls','sp-eng-panel-'+id);nav.append(b);}
    const remembered=(s.engineeringGroupTasks||={})[key]||={};
    const choose=(id,focus=false)=>{const index=byId(id);if(index<0)return;s.engineeringTasks[key]=id;remembered[index]=id;mobile.value=id;
      all(group,'button').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.uxGroup===index)));
      all(nav,'button').forEach(b=>{const active=b.dataset.engTask===id;b.hidden=byId(b.dataset.engTask)!==index;b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;if(active&&focus)b.focus({preventScroll:true});});
      guidetext.textContent=(key==='systems'&&id==='routing'?'Assign each VLAN to its intended L3 gateway and review modeled attachment paths.':guidance[id]||'Review the current project settings before applying changes.');
      nextAction=nextTask(s,id);next.hidden=!nextAction;next.textContent=nextAction?.label||'';onSelect(id);
    };
    all(nav,'button').forEach(b=>b.addEventListener('click',()=>choose(b.dataset.engTask)));
    all(group,'button').forEach(b=>b.addEventListener('click',()=>{const list=clusters[+b.dataset.uxGroup][1];choose(list.some(t=>t[0]===remembered[+b.dataset.uxGroup])?remembered[+b.dataset.uxGroup]:list[0][0]);}));
    mobile.onchange=()=>choose(mobile.value);
    nav.onkeydown=ev=>{if(!['ArrowRight','ArrowLeft','ArrowUp','ArrowDown','Home','End'].includes(ev.key))return;ev.preventDefault();const list=clusters[byId(s.engineeringTasks[key])][1],i=list.findIndex(t=>t[0]===s.engineeringTasks[key]),n=ev.key==='Home'?0:ev.key==='End'?list.length-1:(i+(['ArrowRight','ArrowDown'].includes(ev.key)?1:-1)+list.length)%list.length;choose(list[n][0],true);};
    choose(tasks.some(t=>t[0]===s.engineeringTasks[key])?s.engineeringTasks[key]:tasks[0][0]);
  }
  function clearTaskUI($){const nav=$('#sp-eng-task-nav');for(const e of all(nav.parentElement,':scope > .sp-ux-task-group,:scope > .sp-ux-task-guide'))e.remove();}
  const M=root.SriRangaPlanner,E=root.SriRangaPlanExport;
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
  const defaultCamera=()=>({zoom:1,cx:500,cy:300});
  const selection=s=>s.drawings[s.key].nodes.find(n=>n.id===s.selected)||(s.drawings[s.key].shapes||[]).find(n=>n.id===s.selected);
  function bounds(key,item){
    if('x' in item){const b=E.nodeBounds(key,item);return {x:item.x-b.w/2,y:item.y-b.h/2,w:b.w,h:b.h+16};}
    const text=item.type==='Text';return {x:Math.min(item.x1,item.x2),y:Math.min(item.y1,item.y2),w:Math.max(text?130:1,Math.abs(item.x2-item.x1)),h:Math.max(text?24:1,Math.abs(item.y2-item.y1))};
  }
  function fitCamera(s,board,onlySelected=false){
    const d=s.drawings[s.key],selected=selection(s);
    if(!onlySelected&&(s.key!=='visual'||!d.scaled)){s.camera=defaultCamera();return;}
    if(onlySelected&&!selected)return;
    const envelope=M.floorGeometry(s.plan),frame={x:envelope.x-28,y:envelope.y-26,w:envelope.w+32,h:envelope.h+30};
    const boxes=onlySelected?[bounds(s.key,selected)]:[frame,...d.nodes.map(n=>bounds(s.key,n)),...(d.shapes||[]).map(n=>bounds(s.key,n))];
    if(s.key==='visual'&&d.scaled){const ctx=doc.createElement('canvas').getContext('2d');if(ctx){const labels=E.floorLabelLayout(ctx,d,d.shapes||[],s.plan,null),allLabels=[...labels.rooms,...labels.devices];boxes.push(...(onlySelected?allLabels.filter(l=>l.id===selected.id):allLabels));}}
    const minX=Math.min(...boxes.map(b=>b.x)),minY=Math.min(...boxes.map(b=>b.y)),maxX=Math.max(...boxes.map(b=>b.x+b.w)),maxY=Math.max(...boxes.map(b=>b.y+b.h));
    const rect=board.getBoundingClientRect(),w=rect.width||1000,h=rect.height||600,base=Math.min(w/1000,h/600),pad=Math.min(32,w*.075,h*.075);
    s.camera={cx:clamp((minX+maxX)/2,0,1000),cy:clamp((minY+maxY)/2,0,600),zoom:clamp(Math.min((w-2*pad)/Math.max(24,maxX-minX),(h-2*pad)/Math.max(24,maxY-minY))/base,.75,8)};
  }
  function switchView(s,next){
    if(next===s.key)return;s.viewCameras||={};s.viewCameras[s.key]={...s.camera};s.key=next;
    s.camera=s.viewCameras[next]?{...s.viewCameras[next]}:defaultCamera();s.fitPending=next==='visual'&&!s.viewCameras[next];
  }
  function fitPending(s,board){if(s.fitPending&&s.key==='visual'){s.fitPending=false;fitCamera(s,board);}}
  function suggestedPosition(s,type){
    const d=s.drawings[s.key],b=E.nodeBounds(s.key,{type}),f=s.key==='visual'&&d.scaled?M.floorGeometry(s.plan):null;
    const minX=f?Math.max(85,f.x+b.w/2):85,maxX=f?Math.min(915,f.x+f.w-b.w/2):915,minY=f?Math.max(45,f.y+b.h/2):85,maxY=f?Math.min(555,f.y+f.h-b.h/2):545;
    const fits=(x,y)=>!d.nodes.some(n=>{const nbox=E.nodeBounds(s.key,n);return Math.abs(n.x-x)<(b.w+nbox.w)/2+6&&Math.abs(n.y-y)<(b.h+nbox.h)/2+6;});
    for(let y=minY;y<=maxY+1e-8;y+=b.h+12)for(let x=minX;x<=maxX+1e-8;x+=b.w+12)if(fits(x,y))return {x,y};
    // Very narrow / already occupied floor: do not silently place on an
    // existing icon. The user can still drag or tap a deliberate location.
    if(f){const x=clamp(f.x+f.w/2,85,915),y=clamp(f.y+f.h/2,45,555);return fits(x,y)?{x,y}:null;}
    return {x:500,y:300};
  }
  const shapeLayer={Rectangle:0,Room:0,Furniture:1,Obstacle:1,Wall:2,Window:3,Door:3,Passage:4,Line:4,Dimension:5,Text:5};
  function hitShape(shapes,p,scale){
    const t=clamp(8/scale,3,22);
    return [...shapes].reverse().sort((a,b)=>(shapeLayer[b.type]??5)-(shapeLayer[a.type]??5)).find(sh=>{
      const x=Math.min(sh.x1,sh.x2),y=Math.min(sh.y1,sh.y2),r=Math.max(sh.x1,sh.x2),b=Math.max(sh.y1,sh.y2);
      if(['Rectangle','Room','Obstacle','Furniture'].includes(sh.type)){const inBox=p.x>=x-t&&p.x<=r+t&&p.y>=y-t&&p.y<=b+t;return inBox&&(Math.min(Math.abs(p.x-x),Math.abs(p.x-r),Math.abs(p.y-y),Math.abs(p.y-b))<=t||p.y<=y+18);}
      if(sh.type==='Text')return Math.abs(p.y-sh.y1)<Math.max(12,t)&&p.x>=sh.x1-t&&p.x<sh.x1+210;
      const dx=sh.x2-sh.x1,dy=sh.y2-sh.y1,k=clamp(((p.x-sh.x1)*dx+(p.y-sh.y1)*dy)/(dx*dx+dy*dy||1),0,1);
      return Math.hypot(p.x-sh.x1-k*dx,p.y-sh.y1-k*dy)<=t;
    });
  }
  function roomAt(s,p){
    if(s.key!=='visual'||!s.drawings.visual.scaled)return null;
    return (s.drawings.visual.shapes||[]).filter(sh=>sh.type==='Room'||sh.type==='Rectangle'&&sh.roomUse).filter(sh=>p.x>=Math.min(sh.x1,sh.x2)&&p.x<=Math.max(sh.x1,sh.x2)&&p.y>=Math.min(sh.y1,sh.y2)&&p.y<=Math.max(sh.y1,sh.y2)).sort((a,b)=>Math.abs((a.x2-a.x1)*(a.y2-a.y1))-Math.abs((b.x2-b.x1)*(b.y2-b.y1)))[0]||null;
  }
  function floorHover(host,s,p){
    const card=one(host,'#sp-floor-hover');if(!card)return;
    if(!p||!s.editorOpen||s.key!=='visual'||!s.drawings.visual.scaled||(s.tool!=='Select'&&!s.roomPreset)){card.hidden=true;return;}
    if(s.roomPreset){const zone=roomAt(s,p);one(card,'strong').textContent=s.roomPreset.room[1];one(card,'span').textContent=zone?(generated(zone)&&zone.roomUse==='flex'?'Flexible space · tap to place or drag':generated(zone)&&zone.roomUse!=='circulation'?'Tap to repurpose '+(zone.label||'suggested room')+' with confirmation':'Occupied · choose a free area'):'Tap to place or drag to size';card.hidden=!constructionPoint(s,p);return;}
    const node=[...s.drawings.visual.nodes].reverse().find(n=>{const b=E.nodeBounds('visual',n);return Math.abs(n.x-p.x)<=b.w/2&&Math.abs(n.y-p.y)<=b.h/2;}),room=node?null:roomAt(s,p),item=node||room;
    if(!item){card.hidden=true;return;}const f=M.floorGeometry(s.plan),name=one(card,'strong'),detail=one(card,'span');name.textContent=item.label||item.type;
    detail.textContent=node?item.type+' · '+((node.x-f.x)/f.scale).toFixed(2)+' m left / '+((node.y-f.y)/f.scale).toFixed(2)+' m top':(room.proposed?'Proposed · ':'')+(Math.abs(room.x2-room.x1)/f.scale).toFixed(2)+' × '+(Math.abs(room.y2-room.y1)/f.scale).toFixed(2)+' m';
    card.hidden=false;
  }
  function nodePosition(data){
    const x=Number(data.x),y=Number(data.y);if(data.x===''||data.y===''||!Number.isFinite(x)||!Number.isFinite(y)||x<85||x>915||y<45||y>555)throw Error('Component position is outside the supported drawing bounds.');
    return {x,y};
  }
  function metricInspector(host,s){
    const item=selection(s),form=one(host,'#sp-edit-item');if(!form||!item||!('x' in item)||s.key!=='visual'||!s.drawings.visual.scaled)return;
    const f=M.floorGeometry(s.plan),raws=['x','y'].map(k=>one(form,'[name="'+k+'"]'));if(raws.some(x=>!x))return;
    const d=details('Diagram coordinates','sp-ux-details sp-ux-raw-coords'),grid=make('div','fg'),row=make('div','sp-ux-metric-grid col-all'),note=make('p','note col-all','Positions are measured from the supplied floor’s left and top edges. Negative or out-of-floor positions represent exterior equipment.');
    raws[0].closest('label').before(row,note,d);d.append(grid);
    const fields=raws.map((raw,i)=>{
      const base=i?f.y:f.x,lo=(+raw.min-base)/f.scale,hi=(+raw.max-base)/f.scale,axis=i?'y':'x',label=make('label'),caption=make('span','',i?'From top (m)':'From left (m)'),input=doc.createElement('input');
      raw.step='any';raw.value=String(item[axis]);grid.append(raw.closest('label'));
      input.name=i?'floorTopM':'floorLeftM';input.type='number';input.required=true;input.step='any';input.min=String(lo);input.max=String(hi);label.append(caption,input);row.append(label);
      const show=()=>{const n=(Number(raw.value)-base)/f.scale;input.value=raw.value!==''&&Number.isFinite(n)?String(clamp(+n.toFixed(4),lo,hi)):'';};
      const apply=()=>{if(!input.checkValidity())return;raw.value=String(clamp(base+Number(input.value)*f.scale,+raw.min,+raw.max));};
      input.addEventListener('input',apply);input.addEventListener('change',apply);raw.addEventListener('input',show);raw.addEventListener('change',show);show();return input;
    });
    form.addEventListener('invalid',ev=>reveal(ev.target),true);form.addEventListener('submit',ev=>{const invalid=fields.find(v=>!v.checkValidity());if(invalid){ev.preventDefault();ev.stopImmediatePropagation();invalid.reportValidity();invalid.focus();}},true);
  }
  function gestureHint(host,s,drag){
    const label=one(host,'#sp-ux-gesture');if(!label)return;
    const sh=drag?.preview||(drag?.resize||drag?.shape?drag.item:null),d=s.drawings[s.key];label.hidden=!sh||s.key!=='visual'||!d.scaled||!Number.isFinite(sh.x1);
    if(label.hidden)return;const f=M.floorGeometry(s.plan),x=Math.abs(sh.x2-sh.x1)/f.scale,y=Math.abs(sh.y2-sh.y1)/f.scale;
    label.textContent=(s.roomPreset?.room[1]||sh.type)+' · '+(['Room','Rectangle','Obstacle','Furniture'].includes(sh.type)?x.toFixed(2)+' × '+y.toFixed(2)+' m · '+(x*y).toFixed(2)+' m²':Math.hypot(x,y).toFixed(2)+' m');
  }
  // Construction is an editor-only choice; the existing room schema and history remain authoritative.
  const roomPresets=[
    ['work','Work area',6,5],['meeting','Meeting room',4,5],['office','Private office',3,4],
    ['it','IT / server room',2,3],['reception','Reception',3,4],['pantry','Pantry',3,3],
    ['washroom','Washroom',2,2],['storage','Storage',2,3],['focus','Focus room',2,3],['other','Custom room',3,3]
  ];
  const roomBounds=sh=>[Math.min(sh.x1,sh.x2),Math.min(sh.y1,sh.y2),Math.max(sh.x1,sh.x2),Math.max(sh.y1,sh.y2)];
  const generated=sh=>sh.proposed===true&&/^(?:room\d+|proposed-(?:wall|door|window|furniture)-\d+)$/.test(sh.id)&&!sh.cadLayer&&!sh.bim;
  function suggestedGeometry(d){
    // A user-created, hosted opening must never lose its host.
    const protectedWalls=new Set((d.shapes||[]).filter(sh=>!generated(sh)&&sh.bim?.host).map(sh=>sh.bim.host));
    return (d.shapes||[]).filter(sh=>generated(sh)&&!protectedWalls.has(sh.id));
  }
  function clearSuggested(s){
    const d=s.drawings.visual,ids=new Set(suggestedGeometry(d).map(sh=>sh.id));
    d.shapes=d.shapes.filter(sh=>!ids.has(sh.id));if(ids.has(s.selected))s.selected=null;
  }
  const blankBoard=d=>!d.nodes.length&&!d.links.length&&!(d.shapes||[]).length&&!d.outline;
  function blankFloor(s){
    const d=s.drawings.visual;
    d.nodes=[];d.links=[];d.shapes=[];delete d.outline;delete d.parametric;
    if(d.engineering)d.engineering={...d.engineering,heatmap:false};
    s.selected=null;s.linkIndex=-1;s.linkPane=null;s.connectFrom=null;s.portDraft=null;s.hoverPort=null;
    s.roomPreset=null;s.roomFeedback='';s.tool='Select';
  }
  function constructionPoint(s,p){
    if(!s.roomPreset)return true;const f=M.floorGeometry(s.plan);
    return p.x>=f.x-1e-6&&p.x<=f.x+f.w+1e-6&&p.y>=f.y-1e-6&&p.y<=f.y+f.h+1e-6&&M.outlineContains(s.drawings.visual.outline,metrePoint(f,p));
  }
  const isRoom=sh=>sh.type==='Room'||sh.type==='Rectangle'&&!!sh.roomUse;
  const fitsBox=(a,b)=>a[0]>=b[0]-1e-5&&a[1]>=b[1]-1e-5&&a[2]<=b[2]+1e-5&&a[3]<=b[3]+1e-5;
  const overlaps=(a,b)=>Math.min(a[2],b[2])-Math.max(a[0],b[0])>1e-5&&Math.min(a[3],b[3])-Math.max(a[1],b[1])>1e-5;
  function flexRemainder(d,zone,a,f){
    const [x,y,X,Y]=roomBounds(zone),[l,t,r,b]=a,parts=[[x,y,X,t],[x,b,X,Y],[x,t,l,b],[r,t,X,b]],ids=new Set([...d.nodes,...d.shapes,...(d.icons||[])].map(sh=>sh.id));let next=1000;
    return parts.filter(p=>p[2]-p[0]>=.01*f.scale&&p[3]-p[1]>=.01*f.scale).map(([x1,y1,x2,y2])=>{
      let id;do{id='room'+next++;}while(ids.has(id));ids.add(id);return {id,type:'Rectangle',label:'Flexible / unallocated',roomUse:'flex',targetArea:0,proposed:true,x1,y1,x2,y2};
    });
  }
  function prepareRoom(s,sh,tap,id,point){
    const preset=s.roomPreset;if(!preset||s.key!=='visual'||sh.type!=='Room')return [];
    const d=s.drawings.visual,f=M.floorGeometry(s.plan),[use,label,w,h]=preset.room,rooms=(d.shapes||[]).filter(isRoom);
    const hit=tap?roomAt(s,point||{x:sh.x1,y:sh.y1}):null;
    let [x,y,X,Y]=roomBounds(sh),replace=null,repurpose=false;
    if(tap){
      if(hit&&(!generated(hit)||hit.roomUse==='circulation'))throw Error('Room overlaps '+(hit.label||'an occupied space')+'. Choose flexible space or edit the existing room.');
      if(hit&&hit.roomUse!=='flex'){
        replace=hit;repurpose=true;[x,y,X,Y]=roomBounds(hit);
      }else{
        const [a,b,A,B]=hit?roomBounds(hit):[f.x,f.y,f.x+f.w,f.y+f.h];
        if(w*f.scale>A-a+1e-5||h*f.scale>B-b+1e-5)throw Error('The '+w+' × '+h+' m template does not fit here. Drag a smaller room inside the available space.');
        x=Math.max(a,Math.min(x,A-w*f.scale));y=Math.max(b,Math.min(y,B-h*f.scale));X=x+w*f.scale;Y=y+h*f.scale;
      }
    }
    const geometry=M.measuredRoom(s.plan,{left:Math.max(0,(x-f.x)/f.scale),top:Math.max(0,(y-f.y)/f.scale),width:(X-x)/f.scale,depth:(Y-y)/f.scale});
    if(d.outline){const corners=[[x,y],[X,y],[X,Y],[x,Y]].map(([x,y])=>metrePoint(f,{x,y}));if(!corners.every((p,i)=>segmentWithin(d.outline,p,corners[(i+1)%4])))throw Error('Room must fit inside the saved floor outline.');}
    if(X-x<1||Y-y<1)throw Error('Drag a room with a positive width and depth.');
    const box=[x,y,X,Y];
    // Treat only an unedited, generated flexible zone as reusable space.
    // A real room, circulation area or imported/custom zone remains protected.
    if(!replace)replace=rooms.find(r=>generated(r)&&r.roomUse==='flex'&&fitsBox(box,roomBounds(r)))||null;
    const overlap=rooms.find(r=>r!==replace&&overlaps(box,roomBounds(r)));
    if(overlap)throw Error('Room overlaps '+(overlap.label||'another space')+'. Choose free space or clear the suggested layout first.');
    const remaining=replace&&!repurpose?flexRemainder(d,replace,box,f):[],walls=[];
    if(preset.walls){
      const eps=1e-5;
      for(const [horizontal,fixed,start,end] of [[true,y,x,X],[false,X,y,Y],[true,Y,x,X],[false,x,y,Y]]){
        let gaps=[[start,end]];
        for(const wall of d.shapes||[]){
          if(wall.type!=='Wall')continue;
          const a=horizontal?wall.y1:wall.x1,b=horizontal?wall.y2:wall.x2;
          if(Math.abs(a-fixed)>eps||Math.abs(b-fixed)>eps)continue;
          const lo=Math.min(horizontal?wall.x1:wall.y1,horizontal?wall.x2:wall.y2),hi=Math.max(horizontal?wall.x1:wall.y1,horizontal?wall.x2:wall.y2);
          gaps=gaps.flatMap(([a,b])=>hi<=a+eps||lo>=b-eps?[[a,b]]:[[a,Math.max(a,lo)],[Math.min(b,hi),b]].filter(([u,v])=>v-u>eps));
        }
        for(const [a,b] of gaps)walls.push({id:id(),type:'Wall',label:'',x1:horizontal?a:fixed,y1:horizontal?fixed:a,x2:horizontal?b:fixed,y2:horizontal?fixed:b,wallThickness:.12,height:3,proposed:true});
      }
    }
    if(d.shapes.length+(replace?-1:0)+remaining.length+1+walls.length>M.shapeLimit)throw Error('This room and its walls exceed the floor drawing limit. Remove unused drawings first.');
    if(repurpose&&!root.confirm('Change suggested '+(replace.label||'room')+' to '+label+' using its existing '+((X-x)/f.scale).toFixed(2)+' × '+((Y-y)/f.scale).toFixed(2)+' m footprint? Walls, openings, furniture and devices remain for review. Undo is available.'))throw Error('Room placement cancelled. Choose another point or clear suggested floor.');
    // All checks and confirmation precede mutation; pointer history restores
    // the original drawing on BIM reconciliation failure or Undo.
    Object.assign(sh,geometry,{label,roomUse:use,...(repurpose?{proposed:true}:{})});
    if(replace)d.shapes.splice(d.shapes.indexOf(replace),1,...remaining);
    return walls;
  }
  function roomFeedback(host,s,message){
    if(!s?.roomPreset)return;s.roomFeedback=message;
    const el=one(host,'#sp-ux-selected .sp-ux-selected-label');if(el){el.textContent=message;el.title=message;}
  }
  // A small, focused precision drawing workbench. Drafts never modify the live drawing
  // until Apply; use existing shape IDs, BIM validation, history and export paths.
  const metrePoint=(f,p)=>({x:(p.x-f.x)/f.scale,y:(p.y-f.y)/f.scale});
  const worldPoint=(f,p)=>({x:f.x+p.x*f.scale,y:f.y+p.y*f.scale});
  const length=(a,b)=>Math.hypot(b.x-a.x,b.y-a.y);
  function segmentWithin(outline,a,b){
    if(!outline)return true;
    if(!M.outlineContains(outline,a)||!M.outlineContains(outline,b))return false;
    // Test intervals separated by intersections, including oblique concave edges.
    const dx=b.x-a.x,dy=b.y-a.y,ts=[0,1];
    for(let i=0;i<outline.length;i++){
      const p=outline[i],q=outline[(i+1)%outline.length],ex=q.x-p.x,ey=q.y-p.y,den=dx*ey-dy*ex;
      if(Math.abs(den)<1e-10)continue;
      const t=((p.x-a.x)*ey-(p.y-a.y)*ex)/den,u=((p.x-a.x)*dy-(p.y-a.y)*dx)/den;
      if(t>0&&t<1&&u>=-1e-8&&u<=1+1e-8)ts.push(t);
    }
    ts.sort((x,y)=>x-y);return ts.slice(1).every((t,i)=>M.outlineContains(outline,{x:a.x+dx*(t+ts[i])/2,y:a.y+dy*(t+ts[i])/2}));
  }
  function perimeterSegments(points,shapes,f){
    const result=[],eps=1e-6;
    for(let i=0;i<points.length;i++){
      const a=points[i],b=points[(i+1)%points.length],n=length(a,b),ux=(b.x-a.x)/n,uy=(b.y-a.y)/n;
      let gaps=[[0,n]];
      for(const sh of shapes){
        if(sh.type!=='Wall')continue;
        const p=metrePoint(f,{x:sh.x1,y:sh.y1}),q=metrePoint(f,{x:sh.x2,y:sh.y2});
        if([p,q].some(v=>Math.abs((v.x-a.x)*uy-(v.y-a.y)*ux)>eps))continue;
        const proj=v=>(v.x-a.x)*ux+(v.y-a.y)*uy,lo=Math.min(proj(p),proj(q)),hi=Math.max(proj(p),proj(q));
        gaps=gaps.flatMap(([l,r])=>hi<=l+eps||lo>=r-eps?[[l,r]]:[[l,Math.max(l,lo)],[Math.min(r,hi),r]].filter(([u,v])=>v-u>eps));
      }
      for(const [l,r] of gaps)result.push([{x:a.x+l*ux,y:a.y+l*uy},{x:a.x+r*ux,y:a.y+r*uy}]);
    }return result;
  }
  function setupPrecision(host,s,callbacks,launcher,closePalette){
    const dialog=make('dialog','sp-precision');dialog.id='sp-precision';dialog.setAttribute('aria-labelledby','sp-precision-title');
    dialog.innerHTML='<div class="sp-precision-heading"><div><h3 id="sp-precision-title">Precision floor drawing</h3><p class="note">Draw directly, then refine measurements in metres.</p></div><button type="button" class="btn o s" id="sp-precision-close" aria-label="Close precision drawing">×</button></div><div class="subtabs sp-precision-tabs" role="group" aria-label="Drawing task"><button type="button" data-sp-precision="outline">Floor outline</button><button type="button" data-sp-precision="wall">Wall</button><button type="button" data-sp-precision="door">Door</button></div><div class="sp-precision-layout"><section class="sp-precision-board"><div class="sp-precision-board-head"><p class="note" id="sp-precision-instruction"></p><label class="sp-ux-wall-choice"><input type="checkbox" id="sp-precision-snap"><span>0.1 m snap</span></label></div><canvas id="sp-precision-canvas" width="1000" height="600" role="img" aria-label="Measured floor drawing preview. Use exact coordinate controls as an alternative."></canvas><div class="sp-precision-board-foot"><output id="sp-precision-measure"></output><div role="group" aria-label="Preview zoom"><button type="button" class="btn o s" id="sp-precision-minus" aria-label="Zoom preview out">−</button><button type="button" class="btn o s" id="sp-precision-plus" aria-label="Zoom preview in">+</button><button type="button" class="btn o s" id="sp-precision-pan" aria-pressed="false">Pan</button><button type="button" class="btn o s" id="sp-precision-fit">Fit</button></div></div></section><section class="sp-precision-controls"><div id="sp-precision-object" hidden><label><span id="sp-precision-object-label">Existing drawing</span><select id="sp-precision-existing"></select></label></div><div id="sp-precision-points"><label><span>Corner / endpoint</span><select id="sp-precision-index"></select></label><div class="sp-precision-fields"><label><span>X from left (m)</span><input id="sp-precision-x" type="number" min="0" step="any"></label><label><span>Y from top (m)</span><input id="sp-precision-y" type="number" min="0" step="any"></label></div><button type="button" class="btn o s" id="sp-precision-point">Set exact point</button><details class="sp-precision-polar"><summary>Length and angle</summary><p class="note">From preceding point; 0° right, 90° down.</p><div class="sp-precision-fields"><label><span>Length (m)</span><input id="sp-precision-length" type="number" min="0.01" step="any" value="3"></label><label><span>Angle (°)</span><input id="sp-precision-angle" type="number" step="any" value="0"></label></div><button type="button" class="btn o s" id="sp-precision-vector">Set by length</button></details><div class="sp-precision-actions"><button type="button" class="btn o s" id="sp-precision-back">Remove point</button><button type="button" class="btn o s" id="sp-precision-new">Start fresh</button></div></div><div id="sp-precision-outline-options"><label class="sp-ux-wall-choice"><input type="checkbox" id="sp-precision-perimeter"><span>Add draft perimeter walls (120 mm, 3 m high)</span></label><label class="sp-ux-wall-choice"><input type="checkbox" id="sp-precision-clear"><span>Clear remaining suggested rooms and walls when applied</span></label><button type="button" class="btn o s" id="sp-precision-remove">Remove saved outline only</button></div><div id="sp-precision-wall-options" hidden><label><span>Wall label (optional)</span><input id="sp-precision-wall-label" maxlength="70"></label><div class="sp-precision-fields"><label><span>Thickness (m)</span><input id="sp-precision-thickness" type="number" min="0.01" max="2" step="any" value="0.12"></label><label><span>Height (m)</span><input id="sp-precision-wall-height" type="number" min="0.05" max="20" step="any" value="3"></label></div></div><div id="sp-precision-door-options" hidden><label><span>Host wall</span><select id="sp-precision-host"></select></label><div class="sp-precision-fields"><label><span>Offset from wall start (m)</span><input id="sp-precision-offset" type="number" min="0" step="any" value="0"></label><label><span>Door width (m)</span><input id="sp-precision-door-width" type="number" min="0.05" step="any" value="0.9"></label><label><span>Door height (m)</span><input id="sp-precision-door-height" type="number" min="0.05" step="any" value="2.1"></label><label><span>Swing</span><select id="sp-precision-swing"><option value="-1">Side A</option><option value="1">Side B</option></select></label></div><label><span>Door label</span><input id="sp-precision-door-label" maxlength="70" value="Door"></label></div><p class="note" id="sp-precision-note"></p></section></div><div class="sp-precision-footer"><p id="sp-precision-status" role="status" aria-live="polite"></p><button type="button" class="btn o" id="sp-precision-cancel">Cancel</button><button type="button" class="btn" id="sp-precision-apply">Apply drawing</button></div>';
    one(host,'#sp-designer').after(dialog);
    const $=id=>one(dialog,'#sp-precision-'+id),canvas=$('canvas'),ctx=canvas.getContext('2d'),base=doc.createElement('canvas');
    let mode='outline',pts=[],index=0,record='',f=null,zoom=1,fitZoom=1,center={x:500,y:300},cursor=null,pan=false,drag=null,dirty=false,pendingInput='';
    const drawing=()=>s.drawings.visual,marks=()=>drawing().shapes||[],walls=()=>marks().filter(sh=>sh.type==='Wall'&&Math.hypot(sh.x2-sh.x1,sh.y2-sh.y1)/f.scale>=.05);
    const val=k=>{const el=$(k);return el.value.trim()===''?NaN:Number(el.value);},field=(k,v)=>$(k).value=String(v),error=t=>$('status').textContent=t;
    const option=(value,title)=>{const o=make('option','',title);o.value=value;return o;};
    const wallEnds=w=>[metrePoint(f,{x:w.x1,y:w.y1}),metrePoint(f,{x:w.x2,y:w.y2})],hostWall=()=>walls().find(w=>w.id===$('host').value);
    const checkPoint=p=>{if(![p.x,p.y].every(Number.isFinite)||p.x<0||p.y<0||p.x>f.width+1e-7||p.y>f.depth+1e-7)throw Error('Point must be inside the supplied measurement envelope.');return {x:Math.min(f.width,p.x),y:Math.min(f.depth,p.y)};};
    const targetPoint=()=>pts[index],screen=p=>{const w=worldPoint(f,p);return {x:canvas.width/2+(w.x-center.x)*zoom,y:canvas.height/2+(w.y-center.y)*zoom};};
    function pointFields(){
      pendingInput='';
      const list=$('index');list.replaceChildren();
      for(let i=0;i<pts.length;i++)list.append(option(String(i),(mode==='wall'?(i?'End':'Start'):'Corner '+(i+1))+' · '+pts[i].x.toFixed(3)+', '+pts[i].y.toFixed(3)+' m'));
      if(mode==='outline'&&pts.length<48||mode==='wall'&&pts.length<2)list.append(option(String(pts.length),mode==='wall'?(pts.length?'Set end':'Set start'):'Add next corner'));
      index=Math.min(index,mode==='wall'?Math.min(1,pts.length):Math.min(47,pts.length));list.value=String(index);
      const p=targetPoint();if(p){field('x',+p.x.toFixed(3));field('y',+p.y.toFixed(3));}else{$('x').value='';$('y').value='';}
      $('back').disabled=!pts.length;$('vector').disabled=index<1||!pts[index-1];$('remove').disabled=!drawing().outline;
    }
    function baseImage(){
      const d=mode==='outline'?{...drawing(),outline:undefined}:drawing();
      E.diagram(base,'visual',d,s.plan,s.blueprint,null,{emphasis:'floor',skipEngineering:true,blueprintPlacement:s.blueprintPlacement,viewport:true});
    }
    function line(a,b,color='#b47b19',width=2,dash=[]){
      ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash(dash);ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.setLineDash([]);
    }
    function label(p,text){ctx.font='bold 13px Arial';const w=ctx.measureText(text).width+10;ctx.fillStyle='#fff9ea';ctx.fillRect(p.x-w/2,p.y-11,w,22);ctx.strokeStyle='#c5a56c';ctx.lineWidth=.8;ctx.strokeRect(p.x-w/2,p.y-11,w,22);ctx.fillStyle='#59380c';ctx.textAlign='center';ctx.fillText(text,p.x,p.y+4);}
    function edge(a,b,closed=false){const p=screen(a),q=screen(b);line(p,q,'#b47b19',3,closed?[7,4]:[]);if(length(p,q)>65)label({x:(p.x+q.x)/2,y:(p.y+q.y)/2-13},length(a,b).toFixed(3)+' m');}
    function doorDraft(){
      const wall=hostWall();if(!wall)throw Error('Select or tap a wall first.');
      const [a,b]=wallEnds(wall),total=length(a,b),offset=val('offset'),width=val('door-width'),height=val('door-height');
      if(![offset,width,height].every(Number.isFinite)||offset<0||width<.05||height<.05||offset+width>total+1e-6||height>(wall.height??M.engineeringSettings(drawing().engineering).ceilingHeight)+1e-6)throw Error('Door offset, width and height must fit within the host wall.');
      const at=t=>({x:a.x+(b.x-a.x)*t/total,y:a.y+(b.y-a.y)*t/total});
      return {wall,a:at(offset),b:at(offset+width),bim:{host:wall.id,offset,width,height,sill:0},swing:val('swing')};
    }
    function draw(){
      if(!ctx||!f)return;ctx.clearRect(0,0,canvas.width,canvas.height);ctx.fillStyle=E.editorBackground;ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(base,canvas.width/2-center.x*zoom,canvas.height/2-center.y*zoom,1000*zoom,600*zoom);
      const a=screen({x:0,y:0}),b=screen({x:f.width,y:f.depth});ctx.strokeStyle='#ad9570';ctx.lineWidth=1;ctx.setLineDash([5,4]);ctx.strokeRect(a.x,a.y,b.x-a.x,b.y-a.y);ctx.setLineDash([]);
      let info='';
      if(mode==='door'){
        const wall=hostWall();if(wall){const [p,q]=wallEnds(wall);line(screen(p),screen(q),'#c28a28',5);info='Host wall '+length(p,q).toFixed(3)+' m';
          try{const d=doorDraft(),A=screen(d.a),B=screen(d.b),n=length(A,B),angle=Math.atan2(B.y-A.y,B.x-A.x);line(A,B,'#fff7df',9);ctx.save();ctx.translate(A.x,A.y);ctx.rotate(angle);ctx.strokeStyle='#845516';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(n,0);ctx.arc(0,0,n,0,d.swing*Math.PI/2,d.swing<0);ctx.lineTo(0,0);ctx.stroke();ctx.restore();label({x:(A.x+B.x)/2,y:(A.y+B.y)/2-14},d.bim.width.toFixed(3)+' m');info+=' · door '+d.bim.width.toFixed(3)+' m';}catch{/* invalid draft remains unapplied */}
        }else info='Choose a wall to host the door.';
      }else{
        if(mode==='outline'&&pts.length>=3){ctx.beginPath();pts.forEach((p,i)=>{const q=screen(p);i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y);});ctx.closePath();ctx.fillStyle='rgba(199,138,30,.13)';ctx.fill();edge(pts[pts.length-1],pts[0],true);}
        for(let i=1;i<pts.length;i++)edge(pts[i-1],pts[i]);
        if(cursor&&pts.length&&index===pts.length)edge(pts[pts.length-1],cursor,true);
        pts.forEach((p,i)=>{const q=screen(p);ctx.fillStyle=i===index?'#b47b19':'#fff8e8';ctx.strokeStyle='#845516';ctx.lineWidth=2;ctx.beginPath();ctx.arc(q.x,q.y,8,0,Math.PI*2);ctx.fill();ctx.stroke();label({x:q.x+15,y:q.y+15},String(i+1));});
        info=pts.length+' '+(mode==='outline'?(pts.length===1?'corner':'corners'):(pts.length===1?'endpoint':'endpoints'));
        if(mode==='outline'&&pts.length>=3){try{const m=M.floorOutline(pts,s.plan);info+=' · '+m.area.toFixed(2)+' m² · '+m.perimeter.toFixed(2)+' m perimeter';}catch(e){info+=' · '+e.message;}}
        if(mode==='wall'&&pts.length===2)info+=' · '+length(pts[0],pts[1]).toFixed(3)+' m';
      }
      $('measure').textContent=info;$('minus').disabled=zoom<=fitZoom;$('plus').disabled=zoom>=fitZoom*4;
    }
    function setPoint(p){p=checkPoint(p);if(mode==='door')return;error('');if(index>=pts.length){if(pts.length>=(mode==='wall'?2:48))throw Error('Drawing point limit reached.');pts.push(p);index=mode==='wall'?Math.min(pts.length,1):Math.min(47,pts.length);}else pts[index]=p;dirty=true;pointFields();draw();}
    function canvasPoint(ev){const b=canvas.getBoundingClientRect(),x=(ev.clientX-b.left-canvas.clientLeft)*canvas.width/(canvas.clientWidth||b.width||canvas.width),y=(ev.clientY-b.top-canvas.clientTop)*canvas.height/(canvas.clientHeight||b.height||canvas.height);return metrePoint(f,{x:center.x+(x-canvas.width/2)/zoom,y:center.y+(y-canvas.height/2)/zoom});}
    function fit(){center={x:f.x+f.w/2,y:f.y+f.h/2};fitZoom=Math.min(canvas.width*.84/f.w,canvas.height*.84/f.h);zoom=fitZoom;draw();}
    function setPan(v){pan=v;drag=null;cursor=null;$('pan').setAttribute('aria-pressed',String(v));canvas.classList.toggle('is-panning',v);draw();}
    function discard(){return !(dirty||pendingInput)||root.confirm('Discard unapplied drawing changes?');}
    function pickWall(p){
      let best=null;for(const w of walls()){const [a,b]=wallEnds(w),n=length(a,b),t=clamp(((p.x-a.x)*(b.x-a.x)+(p.y-a.y)*(b.y-a.y))/(n*n),0,1),q={x:a.x+t*(b.x-a.x),y:a.y+t*(b.y-a.y)},dist=length(p,q);if(!best||dist<best.dist)best={w,dist,offset:t*n,total:n};}
      const tolerance=Math.max(.08,15/(Math.min(canvas.getBoundingClientRect().width||1000,1000)/1000*f.scale*zoom));
      if(!best||best.dist>tolerance)throw Error('Tap close to a drawn wall, or choose one in the host wall list.');
      $('host').value=best.w.id;field('offset',+Math.max(0,Math.min(best.offset,best.total-(val('door-width')||.9))).toFixed(3));dirty=true;error('');draw();
    }
    function loadRecord(){
      dirty=false;record=$('existing').value;const sh=marks().find(v=>v.id===record);
      if(mode==='wall'){pts=sh?wallEnds(sh):[];index=pts.length?0:0;field('wall-label',sh?.label||'');field('thickness',sh?.wallThickness||.12);field('wall-height',sh?.height||M.engineeringSettings(drawing().engineering).ceilingHeight);pointFields();}
      if(mode==='door'){if(sh?.bim){$('host').value=sh.bim.host;field('offset',sh.bim.offset);field('door-width',sh.bim.width);field('door-height',sh.bim.height);field('swing',sh.doorSwing??-1);field('door-label',sh.label);}else{field('offset',0);field('door-width',.9);field('door-height',2.1);field('swing',-1);field('door-label','Door');}}
      error('');draw();
    }
    function choose(next){
      dirty=false;mode=next;record='';pts=mode==='outline'?(drawing().outline||[]).map(p=>({...p})):[];index=pts.length<48?pts.length:0;cursor=null;zoom=1;center={x:500,y:300};
      for(const b of all(dialog,'[data-sp-precision]'))b.setAttribute('aria-pressed',String(b.dataset.spPrecision===mode));
      $('points').hidden=mode==='door';$('object').hidden=mode==='outline';$('outline-options').hidden=mode!=='outline';$('wall-options').hidden=mode!=='wall';$('door-options').hidden=mode!=='door';
      $('instruction').textContent=mode==='outline'?'Tap each corner in order. Select a corner to refine it.':mode==='wall'?'Tap the start and end of the wall, or enter exact coordinates.':'Tap a wall to choose its host and starting offset.';
      $('note').textContent=mode==='outline'?'The footprint is a measured boundary, not a surveyed exterior wall. Sizing still uses the Requirements envelope. Existing geometry stays unless you choose to clear suggestions.':mode==='wall'?'Draft walls are excluded from confirmed-wall analysis until reviewed. Hosted doors are kept aligned.':'Doors stay attached to their host wall. A door is not an approved cable penetration.';
      $('apply').textContent=mode==='outline'?'Apply outline':mode==='wall'?'Apply wall':'Apply door';
      $('x').max=String(f.width);$('y').max=String(f.depth);
      $('existing').replaceChildren(option('',mode==='wall'?'New wall':'New door'));
      if(mode==='wall')for(const [i,w] of walls().entries())$('existing').append(option(w.id,(w.label||'Wall '+(i+1))+' · '+length(...wallEnds(w)).toFixed(2)+' m'));
      if(mode==='door'){ $('host').replaceChildren(option('','Choose host wall'));for(const [i,w] of walls().entries())$('host').append(option(w.id,(w.label||'Wall '+(i+1))+' · '+length(...wallEnds(w)).toFixed(2)+' m'));for(const [i,sh] of marks().filter(v=>v.type==='Door'&&v.bim?.host).entries())$('existing').append(option(sh.id,sh.label||'Hosted door '+(i+1))); }
      $('object-label').textContent=mode==='wall'?'Wall to edit':'Door to edit';$('perimeter').checked=false;$('clear').checked=false;
      baseImage();pointFields();if(mode!=='outline')loadRecord();else error('');fit();setPan(false);
    }
    function makeWall(id,a,b,properties={}){const p=worldPoint(f,a),q=worldPoint(f,b);return {id,type:'Wall',label:'',x1:p.x,y1:p.y,x2:q.x,y2:q.y,wallThickness:.12,height:3,proposed:true,...properties};}
    function apply(){
      try{
        if(mode!=='door'&&pendingInput)throw Error(pendingInput==='vector'?'Set by length to confirm the entered length and angle before applying.':'Set exact point to confirm the entered coordinates before applying.');
        const d=JSON.parse(JSON.stringify(drawing()));d.shapes||=[];let selected=null;
        if(mode==='outline'){
          const outline=M.floorOutline(pts,s.plan);d.outline=outline.points;
          if($('clear').checked){const ids=new Set(suggestedGeometry(d).map(sh=>sh.id));d.shapes=d.shapes.filter(sh=>!ids.has(sh.id));}
          if($('perimeter').checked)for(const [a,b] of perimeterSegments(d.outline,d.shapes,f))d.shapes.push(makeWall(callbacks.id(),a,b));
        }else if(mode==='wall'){
          if(pts.length!==2||length(pts[0],pts[1])<.01)throw Error('Set two distinct wall endpoints at least 0.01 m apart.');
          if(!segmentWithin(d.outline,pts[0],pts[1]))throw Error('Wall must stay within the saved outline. Adjust the endpoints first.');
          const thickness=val('thickness'),height=val('wall-height');if(![thickness,height].every(Number.isFinite)||thickness<.01||thickness>2||height<.05||height>20)throw Error('Enter a valid wall thickness and height.');
          const previous=d.shapes.find(sh=>sh.id===record),next=makeWall(previous?.id||callbacks.id(),pts[0],pts[1],{label:$('wall-label').value.trim(),wallThickness:thickness,height});
          if(previous){const geometry={x1:next.x1,y1:next.y1,x2:next.x2,y2:next.y2};if(d.parametric)d.shapes=M.linkedGeometry(s.plan,d,record,geometry).shapes;Object.assign(d.shapes.find(sh=>sh.id===record),{...(d.parametric?{}:geometry),label:next.label,wallThickness:thickness,height});}else d.shapes.push(next);selected=next.id;
        }else{
          const v=doorDraft(),p=worldPoint(f,v.a),q=worldPoint(f,v.b),previous=d.shapes.find(sh=>sh.id===record);
          const next={id:previous?.id||callbacks.id(),type:'Door',label:$('door-label').value.trim()||'Door',x1:p.x,y1:p.y,x2:q.x,y2:q.y,bim:v.bim,doorSwing:v.swing,proposed:true};
          if(previous)Object.assign(previous,next);else d.shapes.push(next);selected=next.id;
        }
        if(d.shapes.length>M.shapeLimit)throw Error('Drawing limit reached; simplify the existing floor.');
        M.reconcileBim(s.plan,d);M.validateDiagrams({...s.drawings,visual:d});
        if(callbacks.commit(()=>{s.drawings.visual=d;s.selected=selected;s.roomPreset=null;s.tool='Select';if(selected)s.side='inspector';})){dirty=false;dismiss();}
      }catch(e){error(e.message);}
    }
    function dismiss(){if(dialog.close&&dialog.open)dialog.close();else dialog.removeAttribute('open');launcher.closest('details')?.querySelector('summary')?.focus({preventScroll:true});}
    function open(){if(s.key!=='visual'||!drawing().scaled||!s.editorOpen)return;closePalette();f=M.floorGeometry(s.plan);const narrow=root.matchMedia?.('(max-width: 700px)').matches;canvas.width=narrow?700:1000;canvas.height=narrow?640:600;$('snap').checked=s.snapEnabled;choose('outline');if(dialog.showModal)dialog.showModal();else dialog.setAttribute('open','');dialog.scrollTop=0;$('close').focus({preventScroll:true});}
    launcher.addEventListener('click',open);
    for(const b of all(dialog,'[data-sp-precision]'))b.addEventListener('click',()=>{if(b.dataset.spPrecision!==mode&&discard())choose(b.dataset.spPrecision);});
    $('existing').addEventListener('change',()=>{if(discard())loadRecord();else $('existing').value=record;});$('host').addEventListener('change',()=>{dirty=true;field('offset',0);error('');draw();});$('index').addEventListener('change',()=>{if(pendingInput&&!root.confirm('Discard the unconfirmed point values?')){$('index').value=String(index);return;}index=val('index');pointFields();draw();});
    $('point').addEventListener('click',()=>{try{setPoint({x:val('x'),y:val('y')});}catch(e){error(e.message);}});
    $('vector').addEventListener('click',()=>{try{const p=pts[index-1],n=val('length'),a=val('angle')*Math.PI/180;if(!p||!Number.isFinite(n)||n<.01||!Number.isFinite(a))throw Error('Choose a preceding point and a positive length and angle.');setPoint({x:+(p.x+n*Math.cos(a)).toFixed(6),y:+(p.y+n*Math.sin(a)).toFixed(6)});}catch(e){error(e.message);}});
    for(const [keys,kind,action] of [[['x','y'],'point','point'],[['length','angle'],'vector','vector']])for(const k of keys){
      $(k).addEventListener('input',()=>{pendingInput=kind;error('');});
      $(k).addEventListener('keydown',ev=>{if(ev.key==='Enter'){ev.preventDefault();$(action).click();}});
    }
    $('back').addEventListener('click',()=>{if(pts.length){pts.splice(Math.min(index,pts.length-1),1);dirty=true;index=pts.length;pointFields();draw();error('');}});
    $('new').addEventListener('click',()=>{dirty=true;pts=[];index=0;pointFields();draw();error('');});
    $('remove').addEventListener('click',()=>{if(drawing().outline&&root.confirm('Remove the saved outline? Walls and other geometry remain; undo is available.')){if(callbacks.commit(()=>{delete drawing().outline;}))dismiss();}});
    for(const k of ['offset','door-width','door-height','swing','door-label','wall-label','wall-height','thickness','perimeter','clear'])$(k).addEventListener('input',()=>{dirty=true;error('');draw();});
    canvas.addEventListener('pointerdown',ev=>{if(pan){drag={x:ev.clientX,y:ev.clientY,id:ev.pointerId};canvas.setPointerCapture?.(ev.pointerId);}});
    for(const name of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(name,()=>{drag=null;});
    canvas.addEventListener('pointermove',ev=>{if(pan){if(drag&&drag.id===ev.pointerId){center.x=clamp(center.x-(ev.clientX-drag.x)*canvas.width/(canvas.clientWidth||canvas.width)/zoom,f.x,f.x+f.w);center.y=clamp(center.y-(ev.clientY-drag.y)*canvas.height/(canvas.clientHeight||canvas.height)/zoom,f.y,f.y+f.h);drag.x=ev.clientX;drag.y=ev.clientY;draw();}return;}if(mode==='door'||ev.pointerType!=='mouse')return;const p=canvasPoint(ev);cursor=p.x>=0&&p.y>=0&&p.x<=f.width&&p.y<=f.depth?p:null;draw();});
    canvas.addEventListener('pointerleave',()=>{cursor=null;draw();});
    canvas.addEventListener('click',ev=>{if(pan)return;if(pendingInput&&!root.confirm('Discard the unconfirmed point values?'))return;try{let p=canvasPoint(ev);if(mode==='door'){pickWall(p);return;}p=checkPoint(p);const nearest=pts.findIndex(v=>length(screen(v),screen(p))<11);if(nearest>=0){index=nearest;pointFields();draw();return;}if($('snap').checked)p={x:Math.min(f.width,Math.round(p.x*10)/10),y:Math.min(f.depth,Math.round(p.y*10)/10)};else p={x:Math.min(f.width,+p.x.toFixed(3)),y:Math.min(f.depth,+p.y.toFixed(3))};setPoint(p);}catch(e){error(e.message);}});
    const zoomBy=factor=>{zoom=clamp(zoom*factor,fitZoom,fitZoom*4);if(zoom===fitZoom)fit();else draw();};
    $('plus').addEventListener('click',()=>zoomBy(1.5));$('minus').addEventListener('click',()=>zoomBy(1/1.5));$('fit').addEventListener('click',fit);$('pan').addEventListener('click',()=>setPan(!pan));
    $('apply').addEventListener('click',apply);$('close').addEventListener('click',()=>{if(discard())dismiss();});$('cancel').addEventListener('click',dismiss);dialog.addEventListener('cancel',ev=>{ev.preventDefault();if(discard())dismiss();});
  }
  const paletteBindings=new WeakMap();
  function floatingPalette(panel,items,signal,closePeers){
    const trigger=one(panel,'summary');let pinned=false,timer=0;
    panel.classList.add('sp-ux-floating');items.classList.add('sp-ux-float-panel');
    trigger.setAttribute('aria-controls',items.id);trigger.setAttribute('aria-expanded','false');
    function close(focus=false){root.clearTimeout(timer);pinned=false;panel.open=false;trigger.setAttribute('aria-expanded','false');if(focus)trigger.focus({preventScroll:true});}
    function position(){
      panel.dataset.placement='above';delete panel.dataset.height;
      const visual=root.visualViewport,header=doc.querySelector('header'),top=Math.max(visual?.offsetTop||0,header?.getBoundingClientRect().bottom||0)+6,screenBottom=(visual?visual.offsetTop+visual.height:root.innerHeight)-6;
      const triggerRect=trigger.getBoundingClientRect(),toast=doc.querySelector('#toast.on')?.getBoundingClientRect();
      const bottom=toast&&toast.top>triggerRect.bottom+6?Math.min(screenBottom,toast.top-6):screenBottom;
      // Do not leave a palette floating over unrelated content after its trigger scrolls offscreen.
      if(triggerRect.height&&(triggerRect.bottom<=top||triggerRect.top>=bottom)){close();return;}
      const rect=items.getBoundingClientRect(),above=rect.bottom-top;
      panel.dataset.placement='below';const below=bottom-items.getBoundingClientRect().top;
      const touch=root.innerWidth<=760||root.matchMedia?.('(pointer: coarse)').matches;
      if(touch&&rect.height<=below)panel.dataset.placement='below';
      else if(rect.height<=above)panel.dataset.placement='above';
      else if(rect.height<=below)panel.dataset.placement='below';
      else{const available=Math.max(above,below);panel.dataset.placement=above>=below?'above':'below';
        if(available>=120)panel.dataset.height=String(Math.floor(Math.min(600,available)/40)*40);
        else panel.dataset.placement='floating';
      }
    }
    function open(){root.clearTimeout(timer);if(panel.hidden)return;if(!panel.open){closePeers(panel);panel.open=true;trigger.setAttribute('aria-expanded','true');}position();}
    function away(){root.clearTimeout(timer);if(!pinned)timer=root.setTimeout(()=>{if(!items.contains(doc.activeElement))close();},220);}
    for(const el of [trigger,items]){
      el.addEventListener('pointerenter',ev=>{if(ev.pointerType==='mouse'&&!root.matchMedia?.('(pointer: coarse)').matches){root.clearTimeout(timer);if(!panel.open)open();}},{signal});
      el.addEventListener('pointerleave',ev=>{if(ev.pointerType==='mouse'&&!panel.contains(ev.relatedTarget))away();},{signal});
    }
    // A mouse hover is transient; clicking/tapping or using the keyboard pins it.
    trigger.addEventListener('click',ev=>{ev.preventDefault();if(panel.open&&pinned)close();else{pinned=true;open();}},{signal});
    panel.addEventListener('keydown',ev=>{if(ev.key==='Escape'&&panel.open){ev.stopPropagation();close(true);}},{signal});
    panel.addEventListener('focusout',ev=>{if(ev.relatedTarget&&!panel.contains(ev.relatedTarget))close();},{signal});
    doc.addEventListener('pointerdown',ev=>{if(!panel.contains(ev.target))close();},{signal});
    const relocate=()=>{if(panel.open)position();};root.addEventListener('resize',relocate,{signal});root.addEventListener('scroll',relocate,{signal,passive:true});root.visualViewport?.addEventListener('resize',relocate,{signal});root.visualViewport?.addEventListener('scroll',relocate,{signal});
    panel.addEventListener('toggle',()=>{if(!panel.open){pinned=false;trigger.setAttribute('aria-expanded','false');}},{signal});
    return {close,open,position};
  }
  function paletteHeader(label){
    const head=make('div','sp-ux-palette-head'),title=make('strong','sp-ux-palette-title',label),dismiss=make('button','btn o s sp-ux-palette-dismiss','×');dismiss.type='button';dismiss.setAttribute('aria-label','Close '+label.toLowerCase()+' palette');head.append(title,dismiss);return {head,dismiss};
  }
  function setupConstruction(host,s,toolbar,extra,items,callbacks){
    paletteBindings.get(host)?.abort();const controller=new root.AbortController();paletteBindings.set(host,controller);const signal=controller.signal;
    const moreHead=paletteHeader('More tools'),moreGrid=make('div','sp-ux-more-grid');
    items.id='sp-more-palette';items.setAttribute('role','group');items.setAttribute('aria-label','Additional drawing tools');moreGrid.append(...items.children);items.append(moreHead.head,moreGrid);
    const build=details('Build floor','sp-ux-build'),body=make('div','sp-ux-build-items'),buildHead=paletteHeader('Build floor');
    body.id='sp-build-palette';body.setAttribute('role','group');body.setAttribute('aria-label','Floor construction options');build.append(body);body.append(buildHead.head);buildHead.head.classList.add('sp-ux-build-head');
    const precision=make('button','btn o s sp-ux-precision-launch');precision.type='button';precision.id='sp-open-precision';precision.append(make('span','sp-ux-precision-name','Draw outline, walls & doors'),make('small','','Exact measurements'));buildHead.head.replaceChildren(precision,buildHead.dismiss);
    build.hidden=true;extra.after(build);
    const groups=make('div','sp-ux-room-groups');groups.setAttribute('role','group');groups.setAttribute('aria-label','Room template category');
    const grid=make('div','sp-ux-room-presets');grid.id='sp-room-presets';grid.setAttribute('role','group');grid.setAttribute('aria-label','Room templates');
    const categoryFor=id=>['work','meeting','office','reception','focus'].includes(id)?'office':'facilities';
    const categoryButtons=[];
    let category='office',moreMenu,buildMenu;
    const chooseRooms=key=>{
      category=key;
      for(const b of categoryButtons)b.setAttribute('aria-pressed',String(b.dataset.spRoomGroup===key));
      for(const b of all(grid,'[data-sp-room]'))b.hidden=categoryFor(b.dataset.spRoom)!==key;
      if(build.open)buildMenu?.position();
    };
    for(const [key,label] of [['office','Office spaces'],['facilities','Facilities & custom']]){
      const b=make('button','sp-ux-room-group',label);b.type='button';b.dataset.spRoomGroup=key;b.setAttribute('aria-controls',grid.id);b.addEventListener('click',()=>chooseRooms(key),{signal});categoryButtons.push(b);groups.append(b);
    }
    const walls=make('label','sp-ux-wall-choice'),checkbox=doc.createElement('input');checkbox.type='checkbox';checkbox.id='sp-build-walls';
    const wallText=make('span','sp-ux-wall-text');wallText.append(make('span','','Draft perimeter walls'),make('small','','120 mm · 3 m high'));walls.append(checkbox,wallText);
    const clear=make('button','btn o s sp-ux-clear-suggested','Clear suggested floor');clear.type='button';clear.id='sp-clear-suggested';
    const blank=make('button','btn o s sp-ux-blank-floor','Start blank floor');blank.type='button';blank.id='sp-start-blank';
    const starts=make('div','sp-ux-floor-start-actions');starts.append(clear,blank);
    const footer=make('div','sp-ux-build-footer');footer.append(walls,starts);
    const hint=make('p','sp-ux-palette-hint','Tap to place · drag to size.');hint.title='Template dimensions are editable starting assumptions. Verify measurements before installation.';body.append(groups,grid,hint,footer);
    const closePeers=panel=>{if(panel!==extra)moreMenu?.close();if(panel!==build)buildMenu?.close();};
    moreMenu=floatingPalette(extra,items,signal,closePeers);buildMenu=floatingPalette(build,body,signal,closePeers);
    moreHead.dismiss.addEventListener('click',()=>moreMenu.close(true),{signal});buildHead.dismiss.addEventListener('click',()=>buildMenu.close(true),{signal});setupPrecision(host,s,callbacks,precision,()=>buildMenu.close());
    items.addEventListener('click',ev=>{if(ev.target.closest('[data-sp-tool]'))moreMenu.close(true);},{signal});
    for(const room of roomPresets){
      const btn=make('button','sp-ux-room-preset');btn.type='button';btn.dataset.spRoom=room[0];btn.append(make('span','',room[1]),make('small','',room[2]+' × '+room[3]+' m'));
      btn.setAttribute('aria-pressed','false');
      btn.addEventListener('click',()=>{const tool=one(toolbar,'[data-sp-tool=Room]');tool.click();s.roomPreset={room,walls:checkbox.checked};s.roomFeedback='';callbacks.refresh();buildMenu.close(true);},{signal});grid.append(btn);
    }
    chooseRooms(category);
    blank.addEventListener('click',()=>{
      if(blankBoard(s.drawings.visual))return;
      if(!root.confirm('Start a blank working floor? All drawings, devices, links and the custom outline on this floor board will be removed. Requirements, other diagrams, saved storeys, engineering settings and reference uploads stay. Undo restores the working floor.'))return;
      buildMenu.close(true);
      callbacks.commit(()=>blankFloor(s),'Blank floor ready. Choose a room template or draw an outline in Build floor.');
    },{signal});
    clear.addEventListener('click',()=>{
      if(!suggestedGeometry(s.drawings.visual).length)return;
      if(!root.confirm('Clear the remaining generated floor rooms, partitions, openings and furniture? Changes to still-suggested objects may be removed. Your custom drawings, imports, devices, links and saved storeys stay. You can undo.'))return;
      buildMenu.close(true);s.roomFeedback='';callbacks.clear();
    },{signal});
  }
  function setupDesign(host,s,callbacks){
    const toolbar=one(host,'.sp-toolbar'),extra=details('More tools','sp-ux-more-tools'),items=make('div','sp-ux-more-items');
    extra.append(items);const secondary=['Rectangle','Furniture','Dimension','Passage','Obstacle','Line','Text'];
    for(const name of secondary){const btn=one(toolbar,'[data-sp-tool="'+name+'"]');btn.append(make('span','sp-ux-tool-caption',name==='Dimension'?'Measure':name));items.append(btn);}
    const navigation=one(toolbar,'.sp-floor-aids'),palettes=make('div','sp-ux-palette-cluster');navigation.before(palettes);palettes.append(extra);setupConstruction(host,s,toolbar,extra,items,callbacks);setupEngineeringNavigator(host,s);
    const context=make('div','sp-ux-floor-context');context.id='sp-floor-context';context.hidden=true;
    const info=make('p','sp-ux-floor-info'),actions=make('label','sp-ux-floor-actions'),caption=make('span','','Floor actions'),select=doc.createElement('select');
    select.id='sp-floor-actions';select.setAttribute('aria-label','Open floor planning task');for(const [v,label] of [['','Choose a task…'],['floor/rooms','Room dimensions'],['reference/image','Import blueprint'],['reference/cad','Import CAD'],['engineering/wireless','Review Wi-Fi'],['engineering/routing','Review cable routes'],['building/storeys','Add building storeys']]){const o=make('option','',label);o.value=v;select.append(o);}
    const options=make('div','sp-ux-view-options'),viewLabel=make('label','sp-ux-floor-actions'),viewCaption=make('span','','View'),view=doc.createElement('select');
    view.id='sp-floor-emphasis';view.setAttribute('aria-label','Floor plan visual emphasis');
    for(const [value,title] of [['combined','Floor & network'],['floor','Floor details'],['network','Network details']]){const o=make('option','',title);o.value=value;view.append(o);}
    viewLabel.append(viewCaption,view);actions.append(caption,select);options.append(viewLabel,actions);context.append(info,options);one(host,'.sp-board-top').after(context);
    view.addEventListener('change',()=>callbacks.emphasis(view.value));
    const expand=make('button','btn o s sp-icon-tool sp-ux-expand');expand.id='sp-floor-expand';expand.type='button';expand.hidden=true;
    const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg'),path=doc.createElementNS('http://www.w3.org/2000/svg','path');
    for(const [k,v] of Object.entries({viewBox:'0 0 24 24',width:'19',height:'19',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(k,v);
    svg.append(path);expand.append(svg);one(host,'.sp-zoom-controls').append(expand);
    const designer=one(host,'#sp-designer');
    expand.addEventListener('click',()=>{const expanded=!designer.classList.contains('sp-floor-expanded');callbacks.expand(expanded);});
    const legend=make('div','sp-ux-floor-legend');legend.id='sp-floor-legend';legend.hidden=true;
    for(const [cls,title] of [['network','Network & Wi-Fi'],['security','Security & CCTV'],['compute','Compute & storage'],['unallocated','Unallocated space']]){const entry=make('span','sp-ux-legend-item'),swatch=make('i','sp-ux-legend-swatch '+cls);swatch.setAttribute('aria-hidden','true');entry.append(swatch,doc.createTextNode(title));legend.append(entry);}
    const rf=make('div','sp-ux-rf-key');rf.id='sp-floor-rf-key';rf.hidden=true;one(host,'#sp-grid-note').after(legend,rf);
    select.addEventListener('change',()=>{const [category,task]=select.value.split('/');select.value='';if(!category)return;one(host,'#sp-engineering-workspace').click();openTask(host,category,task);});
    const selected=make('div','sp-ux-selected');selected.id='sp-ux-selected';selected.hidden=true;
    const label=make('p','sp-ux-selected-label');label.setAttribute('role','status');label.setAttribute('aria-live','polite');const buttons=make('div','sp-ux-selection-actions'),focus=make('button','btn o s','Focus'),props=make('button','btn o s','Properties');
    focus.type=props.type='button';focus.setAttribute('aria-label','Focus selected object on floor');props.setAttribute('aria-label','Open selected object properties');
    for(const [button,glyph,label] of [[focus,'M8 3H3v5M16 3h5v5M21 16v5h-5M8 21H3v-5M10 12h4M12 10v4','Focus'],[props,'M4 6h16M4 12h16M4 18h16M8 3v6M16 9v6M11 15v6','Properties']]){
      const symbol=svg.cloneNode(false),stroke=path.cloneNode(false);stroke.setAttribute('d',glyph);symbol.append(stroke);button.replaceChildren(symbol,make('span','sp-ux-selection-caption',label));button.title=button.getAttribute('aria-label');
    }
    buttons.append(focus,props);selected.append(label,buttons);
    const placement=make('div','sp-ux-selection-actions sp-ux-placement-actions'),clearRoom=make('button','btn o s','Clear suggestions'),cancelRoom=make('button','btn o s','Cancel');clearRoom.type=cancelRoom.type='button';clearRoom.id='sp-placement-clear';cancelRoom.id='sp-placement-cancel';clearRoom.title='Clear only suggested geometry, with confirmation';cancelRoom.title='Cancel room placement';
    for(const [button,glyph,name] of [[clearRoom,'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7M14 10v7','Clear suggestions'],[cancelRoom,'M6 6l12 12M18 6L6 18','Cancel']]){const symbol=svg.cloneNode(false),stroke=path.cloneNode(false);stroke.setAttribute('d',glyph);symbol.append(stroke);button.replaceChildren(symbol,make('span','sp-ux-selection-caption',name));button.setAttribute('aria-label',button.title);}placement.append(clearRoom,cancelRoom);placement.hidden=true;selected.append(placement);context.after(selected);
    clearRoom.addEventListener('click',()=>one(host,'#sp-clear-suggested').click());cancelRoom.addEventListener('click',()=>one(toolbar,'[data-sp-tool=Select]').click());
    focus.addEventListener('click',()=>callbacks.focusSelection());props.addEventListener('click',()=>{one(host,'[data-sp-side=inspector]').click();one(host,'#sp-editor').scrollIntoView?.({block:'nearest',behavior:'instant'});one(host,'#sp-object')?.focus({preventScroll:true});});
    const live=make('p','sp-ux-gesture');live.id='sp-ux-gesture';live.hidden=true;
    const hover=make('div','sp-ux-floor-hover');hover.id='sp-floor-hover';hover.hidden=true;hover.setAttribute('aria-hidden','true');hover.append(make('strong'),make('span'));one(host,'#sp-diagram').append(live,hover);
    const back=make('button','btn o s sp-ux-board-return','Back to diagram');back.type='button';one(host,'#sp-edit-controls').before(back);back.addEventListener('click',()=>{one(host,'#sp-diagram').scrollIntoView?.({block:'center',behavior:'instant'});one(host,'#sp-diagram').focus({preventScroll:true});});
    const draft=make('p','sp-ux-draft');draft.id='sp-ux-draft';draft.hidden=true;draft.setAttribute('role','status');one(host,'#sp-eng-status').after(draft);
  }
  function syncDesign(host,s){
    const extra=one(host,'.sp-ux-more-tools'),context=one(host,'#sp-floor-context');if(!extra)return;one(host,'#sp-eng-prerequisite').hidden=!!s.drawings.visual.building?.floors?.length;
    const buttons=all(extra,'[data-sp-tool]'),active=buttons.find(b=>!b.hidden&&b.dataset.spTool===s.tool);extra.hidden=buttons.every(b=>b.hidden);extra.dataset.active=String(!!active);one(extra,'summary').title=active?'More tools · '+s.tool+' active':'More tools';
    const build=one(host,'.sp-ux-build');build.hidden=s.key!=='visual'||!s.drawings.visual.scaled;
    if(!s.editorOpen||build.hidden||s.tool!=='Room')s.roomPreset=null;
    if(build.hidden||!s.editorOpen||one(host,'#sp-advanced-workspace').hidden===false){build.open=false;extra.open=false;}
    build.dataset.active=String(!!s.roomPreset);one(build,'summary').title=s.roomPreset?'Building '+s.roomPreset.room[1]:'Build floor visually';
    for(const b of all(build,'[data-sp-room]'))b.setAttribute('aria-pressed',String(s.roomPreset?.room[0]===b.dataset.spRoom));
    one(build,'#sp-clear-suggested').disabled=!suggestedGeometry(s.drawings.visual).length;
    one(build,'#sp-start-blank').disabled=blankBoard(s.drawings.visual);
    if(s.roomPreset){const [,label,w,h]=s.roomPreset.room;one(host,'#sp-tool-hint').textContent=label+' — Tap flexible/free space for '+w+' × '+h+' m, or drag within it. Tap a suggested room to repurpose its existing footprint. Select another tool to cancel.'+(s.roomPreset.walls?' Draft walls enabled.':'');}
    for(const cluster of all(host,'.sp-toolbar > .sp-tool-cluster'))if(!cluster.classList.contains('sp-floor-aids')&&!cluster.classList.contains('sp-history-tools'))cluster.hidden=all(cluster,'button').every(b=>b.hidden);
    context.hidden=s.key!=='visual'||!s.editorOpen;
    const scaled=s.key==='visual'&&s.drawings.visual.scaled,designer=one(host,'#sp-designer'),expand=one(host,'#sp-floor-expand');
    designer.classList.toggle('sp-floor-expanded',scaled&&!!s.floorExpanded);
    expand.hidden=!scaled;const exp=scaled&&!!s.floorExpanded,expLabel=exp?'Restore split view':'Expand floor canvas';expand.setAttribute('aria-pressed',String(exp));expand.setAttribute('aria-label',expLabel);expand.dataset.tooltip=expand.title=expLabel;
    one(expand,'path').setAttribute('d',exp?'M4 4l6 6M10 4v6H4M20 20l-6-6M14 20v-6h6':'M14 4h6v6m0-6-7 7M10 20H4v-6m0 6 7-7');
    one(host,'#sp-floor-emphasis').value=s.floorEmphasis||'combined';one(host,'#sp-floor-emphasis').disabled=!scaled;one(host,'#sp-floor-legend').hidden=!scaled;floorHover(host,s,null);
    const rf=one(host,'#sp-floor-rf-key');rf.replaceChildren();rf.hidden=true;
    if(scaled&&s.drawings.visual.engineering?.heatmap){
      let items=[];try{items=E.floorRfKey(M.engineeringAnalysis(s.plan,s.drawings.visual));}catch{/* The analysis workspace reports its existing errors. */}
      if(items.length){rf.hidden=false;rf.append(make('strong','','Predicted RF'));for(const [i,[,label]] of items.entries()){const entry=make('span','sp-ux-legend-item'),swatch=make('i','sp-ux-legend-swatch rf-'+i);swatch.setAttribute('aria-hidden','true');entry.append(swatch,doc.createTextNode(label));rf.append(entry);}}
    }
    if(!context.hidden){
      const d=s.drawings.visual,r=s.plan.r,rooms=(d.shapes||[]).filter(x=>x.type==='Room'||x.type==='Rectangle'&&x.roomUse);let outline='';
      if(d.scaled&&d.outline){const f=M.floorGeometry(s.plan),outside=d.nodes.filter(n=>!M.outlineContains(d.outline,metrePoint(f,n))).length,roomOutside=rooms.filter(sh=>{const p=[[sh.x1,sh.y1],[sh.x2,sh.y1],[sh.x2,sh.y2],[sh.x1,sh.y2]].map(([x,y])=>metrePoint(f,{x,y}));return !p.every((v,i)=>segmentWithin(d.outline,v,p[(i+1)%4]));}).length;outline=M.floorOutline(d.outline,s.plan).area.toFixed(2)+' m² outline · '+(outside||roomOutside?outside+' devices / '+roomOutside+' rooms outside — review · ':'');}
      one(context,'.sp-ux-floor-info').textContent=d.scaled?outline+r.width+' × '+(r.area/r.width).toFixed(2)+' m'+(d.outline?' envelope':'')+' · '+rooms.length+' spaces · '+(blankBoard(d)?'blank floor':(d.shapes||[]).some(generated)?'proposed layout':'custom layout'):'Unscaled concept · set metre scale before measuring';
    }
    const selected=one(host,'#sp-ux-selected'),item=selection(s),fit=one(host,'#sp-fit');selected.hidden=context.hidden;const selectionActions=one(selected,'.sp-ux-selection-actions'),placement=one(selected,'.sp-ux-placement-actions');selectionActions.hidden=!!s.roomPreset;selectionActions.classList.toggle('sp-ux-no-selection',!item);for(const btn of all(selectionActions,'button'))btn.disabled=!item;placement.hidden=!s.roomPreset;one(placement,'#sp-placement-clear').disabled=one(build,'#sp-clear-suggested').disabled;
    const fitLabel=s.key==='visual'&&s.drawings.visual.scaled?'Fit floor plan':'Fit diagram';fit.title=fitLabel;fit.dataset.tooltip=fitLabel;fit.setAttribute('aria-label',fitLabel);
    if(!selected.hidden&&s.roomPreset){const [,name,w,h]=s.roomPreset.room,caption=one(selected,'.sp-ux-selected-label');caption.textContent=s.roomFeedback||'Place '+name+' · '+w+' × '+h+' m';caption.title=caption.textContent;}
    else if(!selected.hidden&&item){const f=s.drawings.visual.scaled?M.floorGeometry(s.plan):null;let size='';if(f){if('x' in item)size=' · '+((item.x-f.x)/f.scale).toFixed(2)+' m left / '+((item.y-f.y)/f.scale).toFixed(2)+' m top';else if(Number.isFinite(item.x1)){const x=Math.abs(item.x2-item.x1)/f.scale,y=Math.abs(item.y2-item.y1)/f.scale;size=' · '+(['Room','Rectangle','Obstacle','Furniture'].includes(item.type)?x.toFixed(2)+' × '+y.toFixed(2)+' m':Math.hypot(x,y).toFixed(2)+' m');}}
      const text=(item.label&&item.label!==item.type?item.label+' · '+item.type:item.type)+size;const caption=one(selected,'.sp-ux-selected-label');caption.textContent=text;caption.title=text;
    }else{const caption=one(selected,'.sp-ux-selected-label');caption.textContent=blankBoard(s.drawings.visual)?'Blank floor · choose Build floor to start.':'Select a device or drawing for its details.';caption.title='';}
  }
  function dirtyForms(host,signature){return all(host,'#sp-advanced-workspace form[data-sp-baseline]').filter(f=>signature(f)!==f.dataset.spBaseline);}
  function hasDraft(host,signature){return dirtyForms(host,signature).length>0;}
  function markDrafts(host,signature){
    const marker=one(host,'#sp-ux-draft');if(!marker)return;const dirty=dirtyForms(host,signature);
    marker.hidden=!dirty.length;marker.textContent=dirty.length?'Unapplied changes in '+dirty.length+' '+(dirty.length===1?'form':'forms')+' · Apply changes before switching records or categories.':'';
  }
  const recordIds=new Set(['sp-system-profile','sp-system-connection','sp-system-feed','sp-system-ups','sp-system-thermal','sp-net-circuit','sp-net-group','sp-net-anchor','sp-net-vlan','sp-net-profile','sp-net-port','sp-path-record','sp-redundancy-target','sp-opt-circuit','sp-stp-review','sp-route-vlan','sp-route-transit','sp-route-transit-edge','sp-route-policy','sp-bim-object','sp-bim-opening','sp-coord-solid-select','sp-coord-tray-select','sp-coord-link-select','sp-fitting-select','sp-rack-select','sp-rack-item-select','sp-pull-link-select','sp-building-select','sp-room-list']);
  function baseline(host,signature){
    const work=one(host,'#sp-advanced-workspace');for(const f of all(work,'form'))f.dataset.spBaseline=signature(f);
    for(const select of all(work,'select'))if(recordIds.has(select.id))select.dataset.spPrevious=select.value;
    markDrafts(host,signature);
    if(work.dataset.spDraftBound)return;work.dataset.spDraftBound='1';
    work.addEventListener('change',ev=>{const t=ev.target;if(!recordIds.has(t.id)||t.dataset.spPrevious===undefined)return;const chosen=t.value,previous=t.dataset.spPrevious;if(chosen===previous)return;
      t.value=previous;const dirty=hasDraft(host,signature);t.value=chosen;
      if(dirty&&!root.confirm('Switch this record? Unapplied engineering form edits will be discarded.')){t.value=previous;ev.stopImmediatePropagation();markDrafts(host,signature);return;}t.dataset.spPrevious=chosen;
    },true);
    work.addEventListener('input',()=>markDrafts(host,signature));work.addEventListener('change',()=>markDrafts(host,signature));
    work.addEventListener('invalid',ev=>{const t=ev.target,panel=t.closest('[data-eng-panel]');if(panel?.hidden)one(host,'#sp-eng-tab-'+panel.dataset.engPanel)?.click();reveal(t);},true);
    work.addEventListener('submit',ev=>{const form=ev.target;if(dirtyForms(host,signature).some(f=>f!==form)&&!root.confirm('Applying these settings rebuilds the engineering review and discards other unapplied form edits. Continue?')){ev.preventDefault();ev.stopImmediatePropagation();}},true);
    work.addEventListener('click',ev=>{const btn=ev.target.closest('button');if(!btn||btn.type==='submit'||!(/-(apply|remove|add|load|replace|save)$/.test(btn.id)||[...btn.attributes].some(a=>a.name.startsWith('data-sp-remove-'))))return;
      const active=btn.closest('[data-eng-panel]');if(active&&dirtyForms(host,signature).some(f=>f.closest('[data-eng-panel]')!==active||!f.contains(btn))&&!root.confirm('This action can rebuild the workspace and discard unapplied edits in other tasks. Continue?')){ev.preventDefault();ev.stopImmediatePropagation();}
    },true);
  }
  function enhanceAdvanced(el,host,signature){
    for(const [id,names,title] of [['sp-opt-form',['attenuation','connectorDb','spliceDb','otherDb','reserveDb','minLossDb'],'Optical loss & reserve assumptions'],['sp-stp-form',['instance','region','revision','vlans'],'MST region & instance settings']]){
      const form=one(el,'#'+id);if(!form)continue;const d=assumptions(form,names,title);if(!d)continue;
      // Keep advanced inputs before submit, never place the disclosure after Save.
      const anchor=one(form,':scope > fieldset')||one(form,'button[type=submit]');if(anchor)anchor.before(d);
      if(id==='sp-stp-form'){const mode=one(form,'[name=mode]');const update=()=>{if(mode.value==='mstp')d.open=true;};mode.addEventListener('change',update);update();}
    }
    // Once a review is saved, present its findings before the long edit
    // form. New records still start with visible inputs, and the existing
    // select/submit/remove handlers and data remain attached.
    for(const [id,remove,resultId] of [['sp-opt-form','sp-opt-remove'],['sp-stp-form','sp-stp-remove'],['sp-route-gateway-form','sp-route-gateway-remove'],['sp-system-profile-form','sp-system-profile-remove','sp-profile-results'],['sp-system-port-form','sp-system-connection-remove','sp-port-results'],['sp-system-feed-form','sp-system-feed-remove','sp-feed-results'],['sp-system-ups-form','sp-system-ups-remove','sp-ups-results'],['sp-system-thermal-form','sp-system-thermal-remove','sp-thermal-results'],['sp-net-rate-form','sp-net-rate-remove'],['sp-net-group-form','sp-net-group-remove'],['sp-net-vlan-form','sp-net-vlan-remove']]){
      const form=one(el,'#'+id),removeButton=one(el,'#'+remove);if(!form||!removeButton)continue;
      const result=one(form.parentElement,resultId?':scope > #'+resultId:':scope > .sp-network-results');if(!result||!result.children.length)continue;
      const d=details('Edit saved review settings','sp-ux-details sp-ux-saved-edit');form.before(result,d);d.append(form,removeButton);
    }
  }
  root.SriRangaPlannerUX=Object.freeze({requirements,reveal,requirementError,taskTabs,clearTaskUI,setupDesign,syncDesign,constructionPoint,prepareRoom,roomFeedback,clearSuggested,enhanceAdvanced,fitCamera,switchView,fitPending,suggestedPosition,hitShape,roomAt,floorHover,nodePosition,metricInspector,gestureHint,baseline,hasDraft});
})(globalThis);
