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
      if(id==='ports'?(sys?.profiles?.length||0)<2:['allocate','uplinks','aggregation','optical','resilience','bindings','spanning','routing','routepolicy','poe'].includes(id)&&!sys?.profiles?.length)return action('systems','profiles','Create port profiles');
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
    nav.append(controls,prerequisite);railHost(one(work,'.sp-eng-nav')).before(nav);
    const display=()=>{const tiles=s.engineeringNavigation==='tiles';work.dataset.spNavMode=tiles?'tiles':'compact';browse.textContent=tiles?'Use compact selectors':'Browse task tiles';browse.setAttribute('aria-pressed',String(tiles));};
    browse.addEventListener('click',()=>{s.engineeringNavigation=s.engineeringNavigation==='tiles'?'compact':'tiles';display();});
    navigation.querySelector('label span').textContent='Category';display();
  }
  const railHost=nav=>nav.parentElement?.classList.contains('sr-tab-rail')?nav.parentElement:nav;
  const clearTaskGroups=container=>{for(const e of all(container,':scope > .sp-ux-task-group,:scope > .sr-tab-rail > .sp-ux-task-group,:scope > .sp-ux-task-guide'))railHost(e).remove();};
  function taskTabs(s,tasks,onSelect,$){
    const nav=$('#sp-eng-task-nav'),mobile=$('#sp-mobile-eng-task'),key=s.side,anchor=railHost(nav),container=anchor.parentElement;
    clearTaskGroups(container);
    const assigned=new Set(),clusters=(groups[key]||[]).map(([label,ids])=>[label,ids.map(id=>tasks.find(t=>t[0]===id)).filter(Boolean).map(t=>{assigned.add(t[0]);return t;})]).filter(x=>x[1].length);
    const remaining=tasks.filter(t=>!assigned.has(t[0]));if(remaining.length)clusters.push([clusters.length?'Other tasks':'Tasks',remaining]);
    const byId=id=>clusters.findIndex(c=>c[1].some(t=>t[0]===id));
    $('#sp-mobile-task-field').hidden=false;mobile.replaceChildren();
    for(const [label,list] of clusters){const parent=clusters.length>1?doc.createElement('optgroup'):mobile;if(parent!==mobile){parent.label=label;mobile.append(parent);}for(const [id,name] of list){const option=make('option','',name);option.value=id;parent.append(option);}}
    const group=make('div','sp-ux-task-group');group.setAttribute('role','group');group.setAttribute('aria-label','Engineering task groups');
    anchor.before(group);group.hidden=clusters.length<=1;
    clusters.forEach(([name],i)=>{const b=make('button','',name);b.type='button';b.dataset.uxGroup=i;group.append(b);});
    const guide=make('div','sp-ux-task-guide'),guidetext=make('p'),next=make('button','btn o s sp-ux-next-task');next.type='button';next.hidden=true;guide.append(guidetext,next);anchor.after(guide);let nextAction=null;next.addEventListener('click',()=>{if(nextAction)openTask(container.closest('#solution-workspace'),nextAction.category,nextAction.task);});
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
  function clearTaskUI($){clearTaskGroups(railHost($('#sp-eng-task-nav')).parentElement);}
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
  function hitShapes(shapes,p,scale){
    const t=clamp(8/scale,3,22);
    return [...shapes].reverse().sort((a,b)=>(shapeLayer[b.type]??5)-(shapeLayer[a.type]??5)).filter(sh=>{
      const x=Math.min(sh.x1,sh.x2),y=Math.min(sh.y1,sh.y2),r=Math.max(sh.x1,sh.x2),b=Math.max(sh.y1,sh.y2);
      if(['Rectangle','Room','Obstacle','Furniture'].includes(sh.type)){const inBox=p.x>=x-t&&p.x<=r+t&&p.y>=y-t&&p.y<=b+t;return inBox&&(Math.min(Math.abs(p.x-x),Math.abs(p.x-r),Math.abs(p.y-y),Math.abs(p.y-b))<=t||p.y<=y+18);}
      if(sh.type==='Text')return Math.abs(p.y-sh.y1)<Math.max(12,t)&&p.x>=sh.x1-t&&p.x<sh.x1+210;
      const dx=sh.x2-sh.x1,dy=sh.y2-sh.y1,k=clamp(((p.x-sh.x1)*dx+(p.y-sh.y1)*dy)/(dx*dx+dy*dy||1),0,1);
      return Math.hypot(p.x-sh.x1-k*dx,p.y-sh.y1-k*dy)<=t;
    });
  }
  const hitShape=(shapes,p,scale)=>hitShapes(shapes,p,scale)[0];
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
    const item=selection(s),form=one(host,'#sp-edit-item');if(!form||!item||s.key!=='visual'||!s.drawings.visual.scaled)return;
    if(item.bim?.host){
      const info=make('div','sp-ux-details col-all'),edit=make('button','btn o s','Edit hosted opening dimensions');
      info.append(make('p','note','Wall-hosted · '+item.bim.width.toFixed(2)+' m wide · '+item.bim.offset.toFixed(2)+' m from wall start. Drag along the wall or edit exact dimensions and height.'),edit);edit.type='button';edit.id='sp-hosted-dimensions';
      for(const field of all(form,'[name=mx1],[name=my1],[name=mx2],[name=my2],[name=x1],[name=y1],[name=x2],[name=y2]'))field.readOnly=true;
      form.prepend(info);edit.addEventListener('click',()=>{s.bimOpening=item.id;s.bimHost=item.bim.host;one(host,'#sp-engineering-workspace').click();openTask(host,'bim','openings');});return;
    }
    if(!('x' in item))return;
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
  // Snap only a deliberate single-component drag. Align visible centres or
  // matching symbol edges; this is presentation, not physical clearance.
  // The tolerance is expressed in screen pixels, bounded in world units.
  function devicePosition(s,drag,p,scale,bypass=false){
    const item=drag.item,raw={x:clamp(drag.origin.x+p.x-drag.point.x,85,915),y:clamp(drag.origin.y+p.y-drag.point.y,45,555)};
    drag.guides=[];
    if(!drag.moved&&Math.hypot(p.x-drag.point.x,p.y-drag.point.y)*scale<4)return {x:drag.origin.x,y:drag.origin.y};
    drag.moved=true;if(!s.snapEnabled||bypass)return raw;
    const box=E.nodeBounds(s.key,item),tol=Math.min(18,8/Math.max(.01,scale)),d=s.drawings[s.key],result={...raw};
    for(const axis of ['x','y']){
      const other=axis==='x'?'y':'x',half=(axis==='x'?box.w:box.h)/2,otherHalf=(axis==='x'?box.h:box.w)/2,lo=axis==='x'?85:45,hi=axis==='x'?915:555;
      let best=null;
      const consider=(target,offset,from,to,label,priority)=>{
        const value=target-offset,distance=Math.abs(value-raw[axis]);
        if(value<lo||value>hi||distance>tol)return;
        if(!best||distance<best.distance-1e-6||Math.abs(distance-best.distance)<1e-6&&priority<best.priority)best={axis,value,target,from,to,label,distance,priority};
      };
      for(const n of d.nodes){
        if(n.id===item.id)continue;
        const b=E.nodeBounds(s.key,n),h=(axis==='x'?b.w:b.h)/2,oh=(axis==='x'?b.h:b.w)/2,from=Math.min(raw[other]-otherHalf,n[other]-oh),to=Math.max(raw[other]+otherHalf,n[other]+oh);
        // Ignore an alignment that would snap directly over another device.
        if(Math.abs(raw[other]-n[other])<otherHalf+oh)continue;
        consider(n[axis],0,from,to,'Centre aligned',0);
        for(const sign of [-1,1])consider(n[axis]+sign*h,sign*half,from,to,sign<0?'Leading edges aligned':'Trailing edges aligned',1);
      }
      // Room centre axes are meaningful to AP, camera and other placements,
      // but never force the icon to a room boundary or wall.
      if(s.key==='visual'&&d.scaled){
        for(const sh of d.shapes||[]){
          if(!isRoom(sh))continue;const [l,t,r,b]=roomBounds(sh);
          if(raw.x<l||raw.x>r||raw.y<t||raw.y>b)continue;
          const mid=axis==='x'?(l+r)/2:(t+b)/2;
          consider(mid,0,axis==='x'?t:l,axis==='x'?b:r,'Room centre aligned',2);
        }
      }
      if(best){result[axis]=best.value;drag.guides.push(best);}
    }
    // A two-axis snap can otherwise bring a previously clear symbol into an
    // overlap. Only reject the automatic correction, not deliberate placement.
    const intersects=(pos,n)=>{const b=E.nodeBounds(s.key,n);return Math.abs(pos.x-n.x)<(box.w+b.w)/2-1e-6&&Math.abs(pos.y-n.y)<(box.h+b.h)/2-1e-6;};
    if(d.nodes.some(n=>n.id!==item.id&&intersects(result,n)&&!intersects(raw,n))){drag.guides=[];return raw;}
    return result;
  }
  function deviceGuides(ctx,s,t,drag){
    const guides=drag?.guides;if(!guides?.length||!s.editorOpen)return;
    ctx.save();ctx.strokeStyle='#a56b0d';ctx.lineWidth=1.5;ctx.setLineDash([5,4]);
    for(const g of guides){
      const x=g.axis==='x',fixed=(x?t.x:t.y)+g.target*t.scale,offset=x?t.y:t.x,from=clamp(offset+g.from*t.scale-8,0,x?t.h:t.w),to=clamp(offset+g.to*t.scale+8,0,x?t.h:t.w);
      ctx.beginPath();ctx.moveTo(x?fixed:from,x?from:fixed);ctx.lineTo(x?fixed:to,x?to:fixed);ctx.stroke();
    }
    ctx.restore();
  }
  // All points remain in the existing 1000×600 world. Wall joins snap to
  // endpoints first, then interiors; orthogonal drawing seeks a real
  // intersection rather than pulling a wall away from its intended axis.
  const wallProjection=(wall,p)=>{
    const dx=wall.x2-wall.x1,dy=wall.y2-wall.y1,l=Math.hypot(dx,dy);
    const t=l?clamp(((p.x-wall.x1)*dx+(p.y-wall.y1)*dy)/(l*l),0,1):0;
    const q={x:wall.x1+dx*t,y:wall.y1+dy*t};
    return {...q,t,length:l,distance:Math.hypot(p.x-q.x,p.y-q.y)};
  };
  function snapFloor(s,p,{origin,type,exclude}={},scale=1){
    s.snapGuide=null;if(s.key!=='visual'||!s.drawings.visual.scaled)return p;
    const f=M.floorGeometry(s.plan),bound=q=>({x:clamp(q.x,f.x,f.x+f.w),y:clamp(q.y,f.y,f.y+f.h)});
    let q=bound(p);const axis=s.ortho&&origin&&type==='Wall'?(Math.abs(q.x-origin.x)>=Math.abs(q.y-origin.y)?'x':'y'):null,other=axis==='x'?'y':'x';
    if(axis)q[other]=origin[other];
    if(!s.snapEnabled)return q;
    // A screen-space magnet, capped in metres so zooming out cannot
    // silently pull a measured point across a room.
    const threshold=Math.min((type==='Wall'?10:9)/Math.max(.01,scale),f.scale*.55),d=s.drawings.visual,points=[],edges=[];
    const poly=(ps,corner,edge,closed=true)=>{
      points.push(...ps.map(p=>({...p,label:corner})));
      for(let i=1;i<ps.length+Number(closed);i++){const a=ps[i-1],b=ps[i%ps.length];edges.push({x1:a.x,y1:a.y,x2:b.x,y2:b.y,label:edge});}
    };
    for(const sh of d.shapes||[]){
      if(sh.id===exclude)continue;
      const {x1,y1,x2,y2}=sh;
      if(sh.type==='Wall')poly([{x:x1,y:y1},{x:x2,y:y2}],'Endpoint','Wall join',false);
      else if(['Room','Rectangle'].includes(sh.type))poly([{x:x1,y:y1},{x:x2,y:y1},{x:x2,y:y2},{x:x1,y:y2}],'Room corner','Room edge');
    }
    const precise=['Wall','Room','Rectangle','Dimension'].includes(type);
    if(precise){
      const outline=d.outline||[{x:0,y:0},{x:f.width,y:0},{x:f.width,y:f.depth},{x:0,y:f.depth}];
      poly(outline.map(p=>({x:f.x+p.x*f.scale,y:f.y+p.y*f.scale})),'Floor corner','Floor edge');
      if(type==='Dimension')points.push(...d.nodes.map(n=>({x:n.x,y:n.y,label:'Device centre'})));
    }
    const nearest=items=>{
      let best=null,dist=Infinity;
      for(const v of items){const b=bound(v),n=Math.hypot(v.x-q.x,v.y-q.y);
        if(n<=threshold&&n<dist-1e-8&&Math.hypot(v.x-b.x,v.y-b.y)<1e-7){best=v;dist=n;}}
      return best;
    };
    let found=nearest(axis?points.filter(v=>Math.abs(v[other]-origin[other])<1e-6):points);
    if(!found&&precise){
      const candidates=[];
      for(const w of edges){
        if(!axis||Math.abs(w[other+'1']-w[other+'2'])<1e-8&&Math.abs(w[other+'1']-origin[other])<1e-6)candidates.push({...wallProjection(w,q),label:w.label});
        else{const a=w[other+'1'],b=w[other+'2'],t=(origin[other]-a)/(b-a);if(t>=0&&t<=1)candidates.push({[axis]:w[axis+'1']+(w[axis+'2']-w[axis+'1'])*t,[other]:origin[other],label:w.label});}
      }
      found=nearest(candidates);
    }
    if(found){q=bound(found);s.snapGuide={point:q,label:found.label};}
    else{q=bound({x:f.x+Math.round((q.x-f.x)/f.scale*10)/10*f.scale,y:f.y+Math.round((q.y-f.y)/f.scale*10)/10*f.scale});if(axis)q[other]=origin[other];}
    return q;
  }
  const openingWall=(s,id)=>id&&(s.drawings.visual.shapes||[]).find(sh=>sh.type==='Wall'&&sh.id===id);
  const openingPoint=(s,w,metres)=>{
    const f=M.floorGeometry(s.plan),l=Math.hypot(w.x2-w.x1,w.y2-w.y1)/f.scale,t=l?clamp(metres/l,0,1):0;
    return {x:w.x1+(w.x2-w.x1)*t,y:w.y1+(w.y2-w.y1)*t};
  };
  function openingAlong(s,w,p){
    const f=M.floorGeometry(s.plan),v=wallProjection(w,p),l=v.length/f.scale,a=v.t*l;
    return s.snapEnabled?clamp(Math.round(a*20)/20,0,l):a;
  }
  function openingStart(s,p,scale){
    if(s.key!=='visual'||!s.drawings.visual.scaled||!s.snapEnabled||!['Door','Window'].includes(s.tool))return null;
    const f=M.floorGeometry(s.plan),near=(s.drawings.visual.shapes||[]).filter(sh=>sh.type==='Wall').map(w=>({w,...wallProjection(w,p)})).filter(v=>v.length>=.05*f.scale&&v.distance<=Math.min(14/scale,.65*f.scale)).sort((a,b)=>a.distance-b.distance)[0];
    if(!near)return null;s.snapGuide=null;const start=openingAlong(s,near.w,p);return {host:near.w.id,start,end:start,point:openingPoint(s,near.w,start)};
  }
  function openingDrag(s,g,p){
    const w=openingWall(s,g.host);if(!w)return p;g.end=openingAlong(s,w,p);return openingPoint(s,w,g.end);
  }
  function hostedSpec(s,sh,g){
    if(!g)return;
    const w=openingWall(s,g.host);if(!w)throw Error('The selected wall is no longer available.');
    const offset=Math.min(g.start,g.end),width=Math.abs(g.end-g.start);
    if(width<.05-1e-8)throw Error('Drag along the wall to create an opening at least 0.05 m wide.');
    const first=openingPoint(s,w,offset),last=openingPoint(s,w,offset+width);
    Object.assign(sh,{x1:first.x,y1:first.y,x2:last.x,y2:last.y,proposed:true,label:sh.type,bim:{host:w.id,offset,width:Math.max(.05,width),height:sh.type==='Door'?2.1:1.2,sill:sh.type==='Door'?0:.9}});
    if(sh.type==='Door')sh.doorSwing=-1;
    // Existing hosted-opening validation handles fit, height, offsets, and overlaps.
    M.hostedOpenings(s.plan,{...s.drawings.visual,shapes:[...(s.drawings.visual.shapes||[]),sh]});
  }
  function adjustHosted(s,g,p,dx,dy){
    const item=g.item,old=g.origin?.bim;if(s.key!=='visual'||!old?.host||(!g.resize&&!g.shape))return false;
    const w=openingWall(s,old.host);if(!w)return false;
    const f=M.floorGeometry(s.plan),limit=Math.hypot(w.x2-w.x1,w.y2-w.y1)/f.scale;
    let offset=old.offset,width=old.width;
    if(g.resize){
      const at=openingAlong(s,w,p),end=offset+width;
      if(g.resize.x==='x1'){offset=clamp(at,0,end-.05);width=end-offset;}
      else width=clamp(at,offset+.05,limit)-offset;
    }else offset=clamp(openingAlong(s,w,{x:g.origin.x1+dx,y:g.origin.y1+dy}),0,Math.max(0,limit-width));
    const a=openingPoint(s,w,offset),b=openingPoint(s,w,offset+width);Object.assign(item,{x1:a.x,y1:a.y,x2:b.x,y2:b.y,bim:{...old,offset,width:Math.max(.05,width)}});
    return true;
  }
  function snapOverlay(ctx,s,t,drag){
    if(!drag||s.key!=='visual'||!s.editorOpen)return;
    const wall=openingWall(s,drag.opening?.host||drag.item?.bim?.host);
    const xy=p=>({x:t.x+p.x*t.scale,y:t.y+p.y*t.scale});
    ctx.save();
    if(wall){const a=xy({x:wall.x1,y:wall.y1}),b=xy({x:wall.x2,y:wall.y2});ctx.strokeStyle='#b77c16';ctx.lineWidth=3;ctx.setLineDash([6,4]);ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();}
    else if(s.snapGuide&&(drag.preview||drag.resize)){const p=xy(s.snapGuide.point);ctx.strokeStyle='#a56b0d';ctx.lineWidth=2;ctx.setLineDash([]);ctx.beginPath();ctx.arc(p.x,p.y,6,0,Math.PI*2);ctx.stroke();ctx.font='600 11px Arial';ctx.fillStyle='#fff8e5';const w=ctx.measureText(s.snapGuide.label).width+12,x=clamp(p.x+9,0,Math.max(0,t.w-w)),y=clamp(p.y-22,0,t.h-18);ctx.fillRect(x,y,w,18);ctx.fillStyle='#674405';ctx.fillText(s.snapGuide.label,x+6,y+12);}
    ctx.restore();
  }
  function gestureHint(host,s,drag){
    const label=one(host,'#sp-ux-gesture');if(!label)return;
    const sh=drag?.preview||(drag?.resize||drag?.shape?drag.item:null),d=s.drawings[s.key];
    if(drag?.moved&&drag.item&&'x' in drag.item){const n=drag.item,f=s.key==='visual'&&d.scaled?M.floorGeometry(s.plan):null;label.hidden=false;label.textContent=(f?((n.x-f.x)/f.scale).toFixed(2)+' m left · '+((n.y-f.y)/f.scale).toFixed(2)+' m top':n.label||n.type)+(drag.guides?.length?' · '+[...new Set(drag.guides.map(g=>g.label))].join(' / '):'');return;}
    label.hidden=!sh||s.key!=='visual'||!d.scaled||!Number.isFinite(sh.x1);
    if(label.hidden)return;const f=M.floorGeometry(s.plan),x=Math.abs(sh.x2-sh.x1)/f.scale,y=Math.abs(sh.y2-sh.y1)/f.scale;
    label.textContent=(drag?.opening||sh.bim?.host?'Hosted ':'')+(s.roomPreset?.room[1]||sh.type)+' · '+(['Room','Rectangle','Obstacle','Furniture'].includes(sh.type)?x.toFixed(2)+' × '+y.toFixed(2)+' m · '+(x*y).toFixed(2)+' m²':Math.hypot(x,y).toFixed(2)+' m')+((drag?.preview||drag?.resize)&&s.snapGuide?' · '+s.snapGuide.label:'');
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
  // Consolidate the existing applied engineering reviews, not a new solver.
  // Each section is independently guarded and yielded so the dialog can paint
  // between expensive optional checks. Counts refer to review records, not
  // unique defects, compliance, or a certification of the design.
  const reviewLevels={attention:'Action needed',verify:'Verify',input:'Not configured'};
  function* designReview(plan,drawings){
    const d=drawings.visual,b=d.building,sys=b?.systems,np=sys?.networkPlan,c=b?.coordination,hasStoreys=!!b?.floors?.length;
    const task=(category,id,label)=>({category,id,label}),floor=task('floor','rooms','Room dimensions'),board={view:'visual',label:'Open floor editor'},wireless=task('engineering','wireless','Wireless settings'),routesTask=task('engineering','routing','Cable settings'),results=task('engineering','results','Floor results'),storeys=task('building','storeys','Saved storeys'),buildingLinks=task('building','links','Inter-floor links'),buildingRf=task('building','rf','Building RF'),clashes=task('building','clashes','Clash review');
    const advanced=(cat,id,label)=>hasStoreys?task(cat,id,label):storeys;
    const section=(id,title,summary)=>({id,title,summary,metrics:[],findings:[]});
    const add=(g,level,title,detail,action)=>g.findings.push({section:g.id,level,title:String(title),detail:String(detail),action});
    const metric=(g,label,value)=>g.metrics.push({label,value:String(value)});
    const check=(g,label,action,fn)=>{try{return fn();}catch(e){add(g,'verify',label+' unavailable',e?.message||'Review could not be calculated from the applied data.',action);return null;}};
    const issues=(g,rows,action,level='verify')=>{for(const row of rows||[])if(row.issues?.length)add(g,typeof level==='function'?level(row):level,row.label||row.id||'Review record',row.issues.join(' '),action);};
    const omitted=(g,total,rows,action)=>{if(total>rows.length)add(g,'verify','Additional findings not listed',total-rows.length+' more findings are recorded by the existing review; open the task for the available detailed results.',action);};
    const pct=v=>Number.isFinite(v)?v.toFixed(1)+'%':'Not estimated',metres=v=>Number.isFinite(v)?v.toFixed(1)+' m':'Not estimated';
    const lengthSummary=(g,paths)=>{for(const style of ['Cable','Fibre']){const rr=paths.filter(r=>r.path&&r.style===style);if(rr.length)metric(g,style+' with allowance',metres(rr.reduce((n,r)=>n+r.allowance,0)));}};
    const routeFindings=(g,paths,action)=>{const done=paths.filter(r=>r.path);metric(g,'Estimated paths',done.length+' / '+paths.length);lengthSummary(g,paths);
      for(const r of paths){const label=r.from+' → '+r.to;if(!r.path)add(g,'attention',label,r.status+'; no path or length is counted in totals.',action);else if(r.review)add(g,'attention',label,metres(r.allowance)+' with allowance; exceeds the entered copper review threshold. Review media and actual route.',action);}};
    let single=null,singleError=null;
    const singleFloor=()=>{if(singleError)throw singleError;if(single!==null)return single;try{single=M.engineeringAnalysis(plan,d)||false;return single;}catch(e){singleError=e;throw e;}};
    let buildingPaths=null,buildingError=null;
    const savedPaths=()=>{if(buildingError)throw buildingError;if(buildingPaths!==null)return buildingPaths;try{buildingPaths=b.links.length?M.buildingRoutes(plan,b):{routes:[],warnings:[]};return buildingPaths;}catch(e){buildingError=e;throw e;}};
    {
      const g=section('layout','Layout & assumptions','Current representative floor; measurements and proposed geometry are not surveyed.');
      metric(g,'Placed floor devices',d.nodes.length);metric(g,'Working floor',d.scaled?plan.r.width+' × '+(plan.r.area/plan.r.width).toFixed(2)+' m':'Unscaled concept');
      if(!d.scaled)add(g,'input','Floor scale not enabled','Set the measured envelope before relying on metre dimensions, RF estimates or cable lengths.',floor);
      if(!d.nodes.length)add(g,'input','No devices on working floor','If the blank floor is intentional, build it at your own pace; no device placement has been reviewed.',board);
      if(d.scaled)check(g,'Floor geometry',board,()=>{
        const f=M.floorGeometry(plan),inside=n=>n.x>=f.x-1e-6&&n.x<=f.x+f.w+1e-6&&n.y>=f.y-1e-6&&n.y<=f.y+f.h+1e-6&&M.outlineContains(d.outline,metrePoint(f,n)),outside=d.nodes.filter(n=>!inside(n));
        if(outside.length)add(g,'verify','Devices outside the floor outline',outside.length+' device(s): '+outside.slice(0,8).map(n=>n.label).join(', ')+(outside.length>8?' and more.':'.')+' Confirm intentional exterior mounting or reposition.',board);
        if(d.outline){const rooms=(d.shapes||[]).filter(isRoom),bad=rooms.filter(sh=>{const [l,t,r,b]=roomBounds(sh),pts=[[l,t],[r,t],[r,b],[l,b]].map(([x,y])=>metrePoint(f,{x,y}));return !pts.every((p,i)=>segmentWithin(d.outline,p,pts[(i+1)%4]));});if(bad.length)add(g,'verify','Spaces extend outside the floor outline',bad.length+' space(s): '+bad.slice(0,8).map(r=>r.label||r.type).join(', ')+'. Check measured room boundaries.',floor);}
        const proposed=(d.shapes||[]).filter(sh=>sh.type==='Wall'&&sh.proposed).length;if(proposed)add(g,'verify','Proposed walls need site confirmation',proposed+' proposed wall(s); confirm dimensions and material. Door/window marks do not authorize cable penetrations.',board);
      });
      yield g;
    }
    {
      const g=section('wireless','Wireless planning','Current floor RF estimate uses the entered signal, noise, wall and channel assumptions. It is not a measured survey.');
      const ap=d.nodes.filter(n=>n.type==='Access point').length,v=M.engineeringSettings(d.engineering);metric(g,'AP markers',ap);
      if(!d.scaled)add(g,'input','Measured floor required','Enable measured scale before RF analysis.',floor);
      else if(!v.heatmap){if(ap||plan.mode==='wireless')add(g,'input','Wireless prediction not run','Enable the optional coverage estimate and review its assumptions.',wireless);else metric(g,'Coverage','No AP markers / not run');}
      else check(g,'Wireless prediction',wireless,()=>{
        const a=singleFloor(),rf=a?.rf;if(a?.warning){add(g,'verify','Prediction unavailable',a.warning,wireless);return;}
        if(!rf||rf.coverage===null){add(g,'attention','Coverage not estimated','No eligible AP or sample area is available in the applied floor. Place APs inside the intended coverage area and review the outline.',board);return;}
        metric(g,'Sampled RSSI target',pct(rf.coverage)+' at '+v.target+' dBm');metric(g,'Assumed SNR target',pct(rf.snrCoverage));metric(g,'Second AP signal',pct(rf.redundancy));if(rf.sinrCoverage!==null)metric(g,'Assumed SINR target',pct(rf.sinrCoverage));else metric(g,'Interference','Not enabled');
        if(rf.aps<rf.totalAPs)add(g,'verify','AP placement outside sampled floor',rf.aps+' of '+rf.totalAPs+' AP markers are eligible. Confirm intended interior and exterior placement.',board);
        if(rf.coverage<99.999||rf.snrCoverage<99.999||rf.sinrCoverage!==null&&rf.sinrCoverage<99.999)add(g,'verify','Sampled areas below entered targets','RSSI '+pct(rf.coverage)+'; SNR '+pct(rf.snrCoverage)+(rf.sinrCoverage!==null?'; SINR '+pct(rf.sinrCoverage):'')+'. Review intended service areas and targets; not every area necessarily needs coverage.',results);
        if(!a.wallCount)add(g,'verify','Open-floor RF assumption','No wall segments are included in the calculation; enter or review walls and loss assumptions.',wireless);
      });
      yield g;
    }
    {
      const g=section('cable','Cable routing','Working floor paths only; lengths include entered allowances and exclude unresolved paths. No installation approval.');
      const wired=d.links.filter(l=>!['Wireless','VPN'].includes(l.style)).length,v=M.engineeringSettings(d.engineering);metric(g,'Modeled wired links',wired);
      if(!d.scaled)add(g,'input','Measured floor required','Enable measured scale before estimating cable paths.',floor);
      else if(!v.routing){if(wired)add(g,'input','Cable estimates not run','Enable the optional routing calculation and review clearance and length assumptions.',routesTask);else metric(g,'Path estimate','No modeled wired links');}
      else check(g,'Cable route calculation',routesTask,()=>{
        const a=singleFloor();if(!a)return;if(a.warning)add(g,'verify','Calculation limited',a.warning,routesTask);
        routeFindings(g,a.routes,results);
        if(!a.wallCount)add(g,'verify','Open-floor routing assumption','No walls are included. Check intended partitions, obstacles and approved passages.',routesTask);
        if(a.passageCount!==a.matchedPassages)add(g,'attention','Unaligned approved passages',a.matchedPassages+' of '+a.passageCount+' aligned; unmatched marks do not open walls.',board);
      });
      yield g;
    }
    {
      const g=section('building','Saved building & RF','Saved storeys only. Editing the working board does not update a storey until you use Update from board.');
      metric(g,'Saved storeys',(b?.floors?.length||0)+' / '+plan.r.floors+' declared');
      if(!hasStoreys)add(g,'input','Building review not configured','Optional for a representative floor; capture intended storeys for building-wide RF, cable or rack review.',storeys);
      else{
        if(b.floors.length<plan.r.floors)add(g,'verify','Not all declared storeys captured','Only '+b.floors.length+' saved storey(s) are included; capture the intended remaining floors before drawing building-wide conclusions.',storeys);
        if(b.links.length)check(g,'Inter-floor routing',buildingLinks,()=>{const a=savedPaths();routeFindings(g,a.routes,buildingLinks);for(const w of a.warnings||[])add(g,'verify','Building routing assumption / limit',w,buildingLinks);});
        else metric(g,'Inter-floor connections','None modeled');
        check(g,'Collision screening',clashes,()=>{const a=M.buildingClashes(plan,b,savedPaths().routes);metric(g,'Modeled clash findings',a.total);for(const r of a.findings)add(g,'attention',r.label,r.kind+' · '+r.object+' · '+(b.floors.find(f=>f.id===r.floor)?.label||r.floor),clashes);omitted(g,a.total,a.findings,clashes);});
        if(b.rfReview)check(g,'Building RF prediction',buildingRf,()=>{const a=M.buildingRf(plan,b,b.rfReview.floor,b.rfReview.band,b.rfReview.method);metric(g,'Saved-floor RSSI target',pct(a.coverage));metric(g,'Saved-floor SINR target',pct(a.sinrCoverage));if(a.coverage===null)add(g,'attention','Building RF not estimated','No eligible APs or floor samples for the saved frequency band.',buildingRf);else if(a.coverage<99.999||a.sinrCoverage<99.999)add(g,'verify','Saved-floor samples below target','RSSI '+pct(a.coverage)+'; SINR '+pct(a.sinrCoverage)+' for the selected storey and band. Review coverage assumptions.',buildingRf);});
        else metric(g,'Building RF','Not configured');
      }
      yield g;
    }
    {
      const g=section('installation','Containment & installation','Existing saved-model trays, fittings, separation, rack elevations and entered cable limits.');
      const coord=advanced('coordination','review','Coordination review'),trays=advanced('coordination','trays','Cable trays'),racks=advanced('coordination','racks','Rack elevations'),fittings=advanced('coordination','fittings','Tray fittings'),separation=advanced('coordination','segregation','Cable segregation'),pulling=advanced('coordination','pulling','Installation feasibility');
      metric(g,'Tray sections',c?.trays?.length||0);metric(g,'Racks',c?.racks?.length||0);
      if(!hasStoreys||!c&&!b.links.length)add(g,'input','Installation model not configured','Optional: add the measured storeys, containment and rack records relevant to this design.',hasStoreys?trays:storeys);
      else{
        if(c?.trays?.length||c?.solids?.length||b.links.length)check(g,'Containment screening',coord,()=>{const a=M.coordinationAnalysis(plan,b,savedPaths().routes);metric(g,'Coordination findings',a.total);for(const r of a.findings)add(g,r.hard?'attention':'verify',r.label,r.kind+' · '+r.object+(r.clearanceMm!==undefined?' · '+r.clearanceMm.toFixed(1)+' mm / '+r.requiredMm+' mm entered':' '),coord);omitted(g,a.total,a.findings,coord);for(const t of a.trays)if(t.over)add(g,'attention',t.label,t.fill.toFixed(1)+'% data fill exceeds '+t.limit+'% entered limit or no eligible data compartment.',trays);for(const r of a.bends)if(!r.unresolved&&!r.feasible)add(g,'attention',r.label,'Entered cable bend radius cannot fit one or more modeled segments.',coord);});
        if(c?.fittings?.length||c?.requireFittings)check(g,'Tray fitting review',fittings,()=>{const a=M.fittingReview(plan,b,savedPaths().routes);issues(g,a.rows,fittings,'attention');issues(g,a.routes,fittings);});
        if(c?.segregationMm!==undefined||c?.trays?.some(t=>t.use))check(g,'Separation screening',separation,()=>{const a=M.segregationReview(plan,b,savedPaths().routes);for(const r of a.rows)add(g,r.gapMm!==undefined?'attention':'verify',r.label,r.kind+' · '+r.detail,separation);omitted(g,a.total,a.rows,separation);});
        if(b.links.some(l=>l.pull))check(g,'Cable pulling screening',pulling,()=>{for(const r of M.pullingReview(plan,b,savedPaths().routes)){if(!r.forward){add(g,'verify',r.label,r.status,pulling);continue;}if(!r.forward.within||!r.reverse.within)add(g,'attention',r.label,'One or both modeled pull directions exceed an entered tension or sidewall limit.',pulling);}});
        for(const rack of c?.racks||[])check(g,rack.label,racks,()=>{const r=M.rackReview(rack);if(r.issues.length)add(g,'attention',rack.label,r.issues.join(' '),racks);for(const i of r.items)if(i.issues.length)add(g,i.endU>rack.capacityU||i.depthMm>rack.depthMm||i.issues.includes('Overlaps another equipment position.')?'attention':'verify',rack.label+' · '+i.label,i.issues.join(' '),racks);});
      }
      yield g;
    }
    {
      const g=section('power','Power & path resilience','Existing equipment port, PoE, PDU/UPS, thermal and physical outage reviews; not electrical approval or uptime assurance.');
      const profile=advanced('systems','profiles','Port profiles'),poe=advanced('systems','poe','PoE review'),feeds=advanced('systems','feeds','Power distribution'),ups=advanced('systems','ups','UPS runtime'),thermal=advanced('systems','thermal','Thermal review'),redundancy=advanced('systems','redundancy','Redundant power'),paths=advanced('systems','resilience','Network redundancy');
      metric(g,'Port profiles',sys?.profiles?.length||0);metric(g,'Port connections',sys?.connections?.length||0);
      if(!sys||!sys.profiles.length&&!sys.feeds.length&&!sys.ups.length&&!sys.thermal.length)add(g,'input','Equipment review not configured','Optional: enter relevant installed or proposed equipment profiles and rated limits.',profile);
      else check(g,'Equipment and power review',profile,()=>{const a=M.rackSystemsReview(b);
        issues(g,a.sources,poe,o=>o.requestedW>o.budgetW?'attention':'verify');issues(g,a.demands,poe,o=>!o.source?'attention':'verify');
        issues(g,a.feeds,feeds,o=>o.plannedW>o.maxW||o.va>o.maxVA||o.currentA>o.maxA?'attention':'verify');
        issues(g,a.ups,ups,o=>o.loadW>o.ratedW||o.loadVA>o.ratedVA||o.runtimeMin!==null&&o.runtimeMin<o.targetMin?'attention':'verify');
        issues(g,a.racks,thermal,o=>o.cfg&&(o.plannedHeatW>o.cfg.coolingW||o.outletC>o.cfg.maxOutletC)?'attention':'verify');
        issues(g,a.power.records,redundancy);if(a.unassigned.length)add(g,'verify','Rack equipment without modeled feed',a.unassigned.length+' item(s): '+a.unassigned.slice(0,8).map(o=>o.label).join(', ')+'. Verify power assignments.',feeds);
        if(a.missingUps.length)add(g,'verify','UPS rating missing',a.missingUps.join(', '),ups);
        for(const scenario of a.power.scenarios){if(scenario.lostLabels.length||scenario.feeds.some(f=>f.over)||scenario.ups.some(u=>u.over||u.short))add(g,'attention',scenario.label+' outage','Modeled lost loads: '+(scenario.lostLabels.join(', ')||'none')+'; surviving feeds or UPS may exceed entered limits. Review outage scenario.',redundancy);}
      });
      if(sys?.pathReviews?.length)for(const q of sys.pathReviews)check(g,q.label,paths,()=>{const a=M.networkPathReview(b,q);if(!a.baseline)add(g,'attention',q.label,'No modeled physical service path.',paths);else if(a.critical.length)add(g,'attention',q.label,a.critical.length+' of '+a.cases.length+' modeled outage cases lose the path. Review independent forwarding paths.',paths);});
      else metric(g,'Service path tests','Not configured');
      yield g;
    }
    {
      const g=section('network','Network architecture','Entered circuit capacity, VLAN/IP plans, optics, spanning-tree and routing intentions; no live configuration or security assurance.');
      const uplinks=advanced('systems','uplinks','Uplink capacity'),lag=advanced('systems','aggregation','Link aggregation'),vlan=advanced('systems','vlans','VLAN & IP planning'),bindings=advanced('systems','bindings','VLAN port assignments'),optics=advanced('systems','optical','Optical links'),stp=advanced('systems','spanning','Spanning tree'),gateway=advanced('systems','routing','Inter-VLAN gateways'),policy=advanced('systems','routepolicy','Routed transit & policy');
      if(!np)add(g,'input','Detailed network review not configured','Optional: review entered port profiles, uplink rates, VLAN addressing and policy intentions.',hasStoreys?advanced('systems','profiles','Port profiles'):storeys);
      else check(g,'Network architecture review',uplinks,()=>{const N=root.SriRangaNetworkPlanner,A=root.SriRangaAdvancedNetwork,targets=M.systemTargets(b),a=N.review(np,sys.profiles,sys.connections,targets);
        metric(g,'Modeled circuits',a.circuits.length);metric(g,'VLAN records',a.vlans.length);metric(g,'Aggregation groups',a.groups.length);
        issues(g,a.circuits,uplinks,o=>!o.inGroup&&o.rate&&o.rate.demandMbps>o.rate.mbps?'attention':'verify');for(const r of a.circuits)if(r.vlanWarning)add(g,'verify',r.label,r.vlanIssue,bindings);
        issues(g,a.groups,lag,o=>o.demandMbps>o.normal||o.demandMbps>o.failover||!o.failover?'attention':'verify');issues(g,a.vlans,vlan,o=>o.hosts>o.available?'attention':'verify');
        const x=A.context(np,sys.profiles,sys.connections,targets);
        for(const o of np.optics||[])check(g,'Optical link',optics,()=>issues(g,[A.opticalReview(o,x)],optics));
        for(const q of np.spanning||[])check(g,q.label,stp,()=>issues(g,[{...A.stpReview(q,x),label:q.label}],stp));
        if(np.routing)check(g,'Gateway and policy review',gateway,()=>{const a=A.routingReview(np.routing,x,np.spanning||[]);issues(g,a.gateways,gateway,o=>o.total&&o.reachable<o.total?'attention':'verify');issues(g,a.transits,policy);issues(g,a.policies,policy,o=>o.state.startsWith('Unresolved')?'attention':'verify');});
      });
      yield g;
    }
  }
  function setupDesignReview(host,s){
    one(host,'#sp-design-review-dialog')?.remove();
    const dialog=make('dialog','sp-workflow-dialog sp-design-review-dialog');dialog.id='sp-design-review-dialog';dialog.setAttribute('aria-labelledby','sp-design-review-title');
    dialog.innerHTML='<header class="sp-workflow-head"><div><h3 id="sp-design-review-title">Design review</h3><p class="note">Review applied settings and saved storeys. Findings are planning checks, not a professional survey or approval.</p></div><button type="button" class="btn o s" id="sp-dr-close" aria-label="Close design review">×</button></header><p class="sp-review-pending note" id="sp-dr-pending" hidden>Unapplied engineering edits are not included. Apply or discard them in their original task.</p><p class="sp-workflow-message" id="sp-dr-progress" role="status"></p><section id="sp-dr-body" hidden><div class="sp-dr-levels" role="group" aria-label="Filter findings"></div><div class="sp-dr-filter"><label><span>Review section</span><select id="sp-dr-category"><option value="">All sections</option></select></label><p class="note" id="sp-dr-scope"></p></div><div id="sp-dr-metrics" class="sp-dr-metrics"></div><p class="note" id="sp-dr-list-count" role="status"></p><div id="sp-dr-findings" class="sp-dr-findings"></div><div class="sp-dr-page"><button type="button" class="btn o s" id="sp-dr-prev">Previous</button><span id="sp-dr-page" class="note"></span><button type="button" class="btn o s" id="sp-dr-next">Next</button></div></section><div class="sp-workflow-actions"><button type="button" class="btn o" id="sp-dr-done">Return to plan</button></div>';
    host.append(dialog);const $=key=>one(dialog,'#sp-dr-'+key),levels=one(dialog,'.sp-dr-levels'),limit=8;
    let token=0,groups=[],filter='all',page=0,trigger=null;
    for(const [key,label] of [['all','All findings'],...Object.entries(reviewLevels)]){
      const b=make('button','btn o s sp-dr-level');b.type='button';b.dataset.level=key;b.append(make('strong','','0'),make('span','',label));levels.append(b);b.addEventListener('click',()=>{filter=key;page=0;render();});
    }
    function openAction(action){
      // Navigate through the existing guarded controls. A declined draft
      // confirmation leaves the review open; no settings are applied here.
      if(s.step!==2){one(host,'#sp-back-design').click();if(s.step!==2)return;}
      if(s.key!=='visual'){one(host,'[data-sp-view=visual]').click();if(s.key!=='visual')return;}
      if(action.view){
        if(!s.editorOpen)one(host,'#sp-editor-toggle').click();
        one(host,'#sp-diagram-workspace').click();if(one(host,'#sp-diagram-workspace').getAttribute('aria-pressed')!=='true')return;
        dismiss(false);one(host,'#sp-diagram').scrollIntoView?.({block:'nearest',behavior:'instant'});one(host,'#sp-diagram').focus({preventScroll:true});return;
      }
      one(host,'#sp-engineering-workspace').click();
      const target=one(host,'#sp-advanced-workspace [data-sp-side="'+action.category+'"]');
      if(!target||target.disabled){$('progress').textContent='This task is not available. Review its prerequisites first.';return;}
      target.click();if(target.getAttribute('aria-pressed')!=='true')return;
      const tab=one(host,'#sp-eng-tab-'+action.id);if(!tab){$('progress').textContent='This task is not available for the applied model.';return;}
      tab.click();if(tab.getAttribute('aria-selected')!=='true')return;
      dismiss(false);const work=one(host,'#sp-advanced-workspace');work.scrollIntoView?.({block:'start',behavior:'instant'});(work.dataset.spNavMode==='compact'?one(work,'#sp-mobile-eng-task'):tab).focus({preventScroll:true});
    }
    function render(){
      const cat=$('category').value,group=groups.find(g=>g.id===cat),allFind=groups.flatMap(g=>g.findings),scope=group?group.findings:allFind;
      const counts={all:scope.length,attention:0,verify:0,input:0};for(const r of scope)counts[r.level]++;
      for(const b of all(levels,'button')){const k=b.dataset.level;one(b,'strong').textContent=String(counts[k]);b.setAttribute('aria-pressed',String(k===filter));b.setAttribute('aria-label',one(b,'span').textContent+', '+counts[k]);}
      $('scope').textContent=group?group.summary:'Choose a section for its metrics. Multiple findings can refer to the same underlying issue; optional reviews are not mandatory for export.';
      $('metrics').replaceChildren();if(group)for(const m of group.metrics){const card=make('div','sp-dr-metric');card.append(make('span','',m.label),make('strong','',m.value));$('metrics').append(card);}
      const rank={attention:0,verify:1,input:2},rows=scope.filter(r=>filter==='all'||r.level===filter).sort((a,b)=>rank[a.level]-rank[b.level]);page=Math.max(0,Math.min(page,Math.ceil(rows.length/limit)-1));
      $('findings').replaceChildren();$('list-count').textContent=rows.length?'Showing '+(page*limit+1)+'–'+Math.min(rows.length,(page+1)*limit)+' of '+rows.length+' findings.':'No findings in this selection. This does not certify the design.';
      for(const r of rows.slice(page*limit,(page+1)*limit)){const row=make('article','sp-dr-finding'),info=make('div','sp-dr-info'),tag=make('span','sp-dr-tag sp-dr-'+r.level,reviewLevels[r.level]),section=groups.find(g=>g.id===r.section);
        info.append(make('div','sp-dr-finding-top'),make('strong','',r.title),make('p','note',r.detail));info.firstChild.append(tag,make('span','sp-dr-section',section.title));row.append(info);
        if(r.action){const b=make('button','btn o s',r.action.label);b.type='button';b.addEventListener('click',()=>openAction(r.action));row.append(b);} $('findings').append(row);
      }
      $('prev').disabled=page===0;$('next').disabled=(page+1)*limit>=rows.length;$('page').textContent='Page '+(page+1)+' of '+Math.max(1,Math.ceil(rows.length/limit));
    }
    function dismiss(focus=true){token++;closeDialog(dialog);if(focus&&trigger?.isConnected)trigger.focus({preventScroll:true});}
    $('close').addEventListener('click',()=>dismiss());$('done').addEventListener('click',()=>dismiss());dialog.addEventListener('cancel',ev=>{ev.preventDefault();dismiss();});
    $('category').addEventListener('change',()=>{filter='all';page=0;render();});$('prev').addEventListener('click',()=>{page--;render();});$('next').addEventListener('click',()=>{page++;render();});
    function launch(ev){
      if(s.dirty||!s.plan||!s.drawings)return;trigger=ev.currentTarget;groups=[];filter='all';page=0;$('category').replaceChildren();const opt=make('option','','All sections');opt.value='';$('category').append(opt);$('body').hidden=true;$('progress').textContent='Reviewing applied design…';
      $('pending').hidden=!all(host,'#sp-advanced-workspace form[data-sp-baseline]').some(f=>JSON.stringify([...new FormData(f)].map(([k,v])=>[k,typeof v==='string'?v:v.name]))!==f.dataset.spBaseline);
      openDialog(dialog);$('close').focus({preventScroll:true});const key=++token,plan=s.plan,drawings=s.drawings,iterator=designReview(plan,drawings);
      const run=()=>{if(key!==token||!dialog.open||!dialog.isConnected||s.plan!==plan||s.drawings!==drawings)return;try{const next=iterator.next();if(next.done){$('progress').textContent='Reviewed '+groups.length+' sections of the applied design.';$('body').hidden=false;render();return;}const g=next.value;groups.push(g);const o=make('option','',g.title);o.value=g.id;$('category').append(o);$('progress').textContent='Reviewed '+groups.length+' of 7 sections…';root.setTimeout(run,0);}catch(e){$('progress').textContent='Review interrupted: '+(e.message||'Could not finish calculation.')+'. Completed sections are shown.';$('body').hidden=false;render();}};
      root.setTimeout(run,0);
    }
    for(const [id,panel] of [['sp-design-review','#sp-design'],['sp-export-design-review','#sp-docs']]){
      const header=one(host,panel+' .sp-form-head'),actions=make('div','sp-dr-header-actions'),b=make('button','btn o','Review design');b.type='button';b.id=id;
      const existing=one(header,'#sp-editor-toggle');if(existing){existing.before(actions);actions.append(b,existing);}else{actions.append(b);header.append(actions);}b.addEventListener('click',launch);
    }
  }
  // Read-only locator: the last pointer selection records a world point,
  // not a new model object or a persistent edit. Preserve original hit order.
  function pickCandidates(s,p,scale){
    if(!p||!Number.isFinite(scale)||scale<=0)return [];
    const d=s.drawings[s.key],nodes=[...d.nodes].reverse().filter(n=>{const b=E.nodeBounds(s.key,n);return Math.abs(n.x-p.x)<=b.w/2&&Math.abs(n.y-p.y)<=b.h/2;});
    const shapes=d.shapes||[],hits=hitShapes(shapes,p,scale),interior=s.key==='visual'&&d.scaled?shapes.filter(sh=>['Room','Rectangle','Furniture','Obstacle'].includes(sh.type)&&p.x>=Math.min(sh.x1,sh.x2)&&p.x<=Math.max(sh.x1,sh.x2)&&p.y>=Math.min(sh.y1,sh.y2)&&p.y<=Math.max(sh.y1,sh.y2)):[];
    return [...new Set([...nodes,...hits,...interior])];
  }
  function rememberPick(s,p,scale){s.pickContext=p&&selection(s)?{key:s.key,drawing:s.drawings[s.key],point:{...p},scale}:null;}
  function recentCandidates(s){
    const c=s.pickContext;if(!c||c.key!==s.key||c.drawing!==s.drawings[s.key])return [];
    const hits=pickCandidates(s,c.point,c.scale);return hits.some(n=>n.id===s.selected)?hits:[];
  }
  function objectDetails(s,item){
    const node='x' in item,category=node?'devices':isRoom(item)?'spaces':['Wall','Door','Window','Passage','Obstacle','Furniture','Rectangle','Line'].includes(item.type)?'geometry':'annotations';
    const label=item.label||item.type,kind=item.type+(item.proposed?' · Proposed':''),f=s.key==='visual'&&s.drawings.visual.scaled?M.floorGeometry(s.plan):null;
    let dimensions='',position='';
    if(f){
      const metres=n=>n.toFixed(2)+' m',point=(x,y)=>metres((x-f.x)/f.scale)+' left / '+metres((y-f.y)/f.scale)+' top';
      if(node){position=point(item.x,item.y);if(Number.isFinite(item.mountHeight))dimensions='Mount '+metres(item.mountHeight);}
      else{
        position=point(Math.min(item.x1,item.x2),Math.min(item.y1,item.y2));
        const w=Math.abs(item.x2-item.x1)/f.scale,h=Math.abs(item.y2-item.y1)/f.scale;
        if(['Room','Rectangle','Obstacle','Furniture'].includes(item.type))dimensions=w.toFixed(2)+' × '+h.toFixed(2)+' m'+(isRoom(item)?' · '+(w*h).toFixed(2)+' m²':'');
        else if(item.type!=='Text')dimensions=Math.hypot(w,h).toFixed(2)+' m'+(item.type==='Door'||item.type==='Window'?' opening':' length')+(item.type==='Wall'&&Number.isFinite(item.wallThickness)?' · '+metres(item.wallThickness)+' thick':'');
      }
    }else position='Diagram: '+(node?item.x:Math.min(item.x1,item.x2)).toFixed(1)+', '+(node?item.y:Math.min(item.y1,item.y2)).toFixed(1);
    return {id:item.id,label,kind,category,dimensions,position,layer:item.cadLayer||'',roomUse:item.roomUse||''};
  }
  const pickerSignature=f=>JSON.stringify([...new FormData(f)].map(([k,v])=>[k,typeof v==='string'?v:v.name]));
  function objectBaseline(host){for(const f of all(host,'#sp-edit-controls form'))f.dataset.spPickerBaseline=pickerSignature(f);}
  function pickerDirty(host){return all(host,'#sp-edit-controls form[data-sp-picker-baseline]').some(f=>f.dataset.spPickerBaseline!==pickerSignature(f));}
  function setupObjectPicker(host,s,callbacks,trigger){
    const dialog=make('dialog','sp-workflow-dialog sp-object-picker');dialog.id='sp-object-picker';dialog.setAttribute('aria-labelledby','sp-picker-title');
    dialog.innerHTML='<header class="sp-workflow-head"><div><h3 id="sp-picker-title">Find an object</h3><p class="note" id="sp-picker-view"></p></div><button type="button" class="btn o s" id="sp-picker-close" aria-label="Close object finder">×</button></header><div class="sp-picker-filters"><label class="sp-picker-search"><span>Search objects</span><input id="sp-picker-query" type="search" maxlength="100" placeholder="Name, type or CAD layer" autocomplete="off"></label><label><span>Location</span><select id="sp-picker-scope"><option value="all">All objects</option><option value="near">At last tap</option></select></label><label><span>Object type</span><select id="sp-picker-category"><option value="">All types</option><option value="devices">Devices</option><option value="spaces">Rooms &amp; spaces</option><option value="geometry">Walls &amp; drawings</option><option value="annotations">Annotations</option></select></label></div><label class="sp-picker-focus"><input id="sp-picker-focus" type="checkbox"><span>Zoom to selected object</span></label><p class="note" id="sp-picker-count" role="status"></p><div class="sp-picker-results" id="sp-picker-results"></div><div class="sp-picker-pages"><button type="button" class="btn o s" id="sp-picker-prev">Previous</button><span class="note" id="sp-picker-page"></span><button type="button" class="btn o s" id="sp-picker-next">Next</button></div><p id="sp-picker-message" class="sp-workflow-message" role="status"></p><div class="sp-workflow-actions"><button type="button" class="btn o" id="sp-picker-done">Return to diagram</button></div>';
    one(host,'#sp-designer').after(dialog);
    const $=id=>one(dialog,'#sp-picker-'+id),limit=6;let records=[],near=new Set(),page=0,view=null,drawing=null;
    function dismiss(focus=true){closeDialog(dialog);if(focus&&trigger.isConnected)trigger.focus({preventScroll:true});}
    function choose(record){
      if(s.key!==view||s.drawings[s.key]!==drawing||!s.editorOpen||s.tool!=='Select'){ $('message').textContent='The active drawing changed. Close and reopen the finder.';return;}
      if(![...drawing.nodes,...(drawing.shapes||[])].some(n=>n.id===record.id)){ $('message').textContent='This object is no longer present. Reopen the finder.';return; }
      // Re-selecting the current inspector object need not rebuild its form.
      const same=s.selected===record.id&&s.side==='inspector',zoom=$('focus').checked;
      if(!same&&pickerDirty(host)&&!root.confirm('Select another object? Unapplied editor form changes will be discarded.')){ $('message').textContent='Selection unchanged. Apply or discard your edits first.';return; }
      dismiss(false);
      if(!same)callbacks.pick(record.id);
      if(zoom)callbacks.focusSelection();
      one(host,'#sp-diagram').scrollIntoView?.({block:'nearest',behavior:'instant'});trigger.focus({preventScroll:true});
    }
    function render(){
      const terms=$('query').value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean),category=$('category').value,scope=$('scope').value;
      const rows=records.filter(r=>(!category||r.category===category)&&(scope==='all'||near.has(r.id))&&terms.every(t=>[r.label,r.kind,r.layer,r.roomUse].join(' ').toLocaleLowerCase().includes(t)));
      const pages=Math.max(1,Math.ceil(rows.length/limit));page=clamp(page,0,pages-1);
      $('results').replaceChildren();$('count').textContent=rows.length?'Showing '+(page*limit+1)+'–'+Math.min((page+1)*limit,rows.length)+' of '+rows.length+' objects.':'No objects match the current filters.';
      for(const r of rows.slice(page*limit,(page+1)*limit)){
        const button=make('button','sp-picker-result');button.type='button';button.dataset.objectId=r.id;
        const summary=make('span','sp-picker-result-info');summary.append(make('strong','',r.label),make('span','sp-picker-kind',r.kind+(s.selected===r.id?' · Selected':'')),make('span','sp-picker-detail',[r.dimensions,r.position,r.layer?'CAD: '+r.layer:''].filter(Boolean).join(' · ')));
        const action=make('span','sp-picker-result-action',s.selected===r.id?'Locate':'Select');
        button.append(summary,action);button.setAttribute('aria-label','Select '+r.label+' · '+r.kind+(r.position?' · '+r.position:''));button.addEventListener('click',()=>choose(r));$('results').append(button);
      }
      $('prev').disabled=page===0;$('next').disabled=page>=pages-1;$('page').textContent='Page '+(page+1)+' of '+pages;$('message').textContent='';
    }
    trigger.addEventListener('click',()=>{
      if(!s.editorOpen||s.tool!=='Select')return;
      view=s.key;drawing=s.drawings[view];const hits=recentCandidates(s);near=new Set(hits.map(n=>n.id));
      records=[...drawing.nodes,...(drawing.shapes||[])].map(item=>objectDetails(s,item)).sort((a,b)=>a.label.localeCompare(b.label,undefined,{numeric:true})||a.kind.localeCompare(b.kind)||a.id.localeCompare(b.id));
      $('view').textContent=M.diagramNames[view]+' · '+records.length+' objects. Choosing an object does not edit the plan.';
      $('scope').options[1].textContent='At last tap ('+near.size+')';$('scope').options[1].disabled=!near.size;$('scope').value=near.size>1?'near':'all';$('query').value='';$('category').value='';$('focus').checked=$('scope').value==='all';page=0;render();openDialog(dialog);(root.matchMedia?.('(pointer: coarse)').matches?$('close'):$('query')).focus({preventScroll:true});
    });
    for(const id of ['query','scope','category'])$(id).addEventListener(id==='query'?'input':'change',()=>{if(id==='scope')$('focus').checked=$('scope').value==='all';page=0;render();});
    $('prev').addEventListener('click',()=>{page--;render();});$('next').addEventListener('click',()=>{page++;render();});$('close').addEventListener('click',()=>dismiss());$('done').addEventListener('click',()=>dismiss());
    dialog.addEventListener('cancel',ev=>{ev.preventDefault();dismiss();});
  }
  function setupDesign(host,s,callbacks){
    setupDesignReview(host,s);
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
    const label=make('span','sp-ux-selected-label');label.id='sp-selected-description';label.setAttribute('role','status');label.setAttribute('aria-live','polite');const buttons=make('div','sp-ux-selection-actions'),focus=make('button','btn o s','Focus'),props=make('button','btn o s','Properties'),links=make('button','btn o s','Links');
    focus.type=props.type=links.type='button';focus.setAttribute('aria-label','Focus selected object on diagram');props.setAttribute('aria-label','Open selected object properties');links.id='sp-selected-links';links.setAttribute('aria-label','Review links attached to selected device');
    for(const [button,glyph,label] of [[focus,'M8 3H3v5M16 3h5v5M21 16v5h-5M8 21H3v-5M10 12h4M12 10v4','Focus'],[props,'M4 6h16M4 12h16M4 18h16M8 3v6M16 9v6M11 15v6','Properties'],[links,'M9 15l6-6M8.5 17l-2 2a4 4 0 01-5.5-5.5l4-4a4 4 0 015.5 0M15.5 7l2-2a4 4 0 015.5 5.5l-4 4a4 4 0 01-5.5 0','Links']]){
      const symbol=svg.cloneNode(false),stroke=path.cloneNode(false);stroke.setAttribute('d',glyph);symbol.append(stroke);button.replaceChildren(symbol,make('span','sp-ux-selection-caption',label));button.title=button.getAttribute('aria-label');
    }
    const finder=make('button','sp-ux-pick-trigger');finder.type='button';finder.id='sp-find-object';finder.title='Find and select an object';finder.setAttribute('aria-label','Find and select an object');finder.setAttribute('aria-describedby',label.id);
    const findIcon=svg.cloneNode(false),findPath=path.cloneNode(false);findPath.setAttribute('d','M15.5 15.5L21 21M17 10a7 7 0 11-14 0 7 7 0 0114 0');findIcon.append(findPath);
    const finderText=make('span','sp-ux-pick-text');finderText.append(make('strong','sp-ux-pick-label','Find object'),label);finder.append(findIcon,finderText);
    buttons.append(focus,props,links);selected.append(finder,buttons);setupObjectPicker(host,s,callbacks,finder);links.addEventListener('click',()=>{const n=selection(s);if(!n||!('x' in n))return;s.linkFilter=n.id;s.linkIndex=-1;s.linkPane='edit';one(host,'[data-sp-side=connections]').click();one(host,'#sp-editor').scrollIntoView?.({block:'nearest',behavior:'instant'});one(host,'#sp-link-list')?.focus({preventScroll:true});});
    const placement=make('div','sp-ux-selection-actions sp-ux-placement-actions'),clearRoom=make('button','btn o s','Clear suggestions'),cancelRoom=make('button','btn o s','Cancel');clearRoom.type=cancelRoom.type='button';clearRoom.id='sp-placement-clear';cancelRoom.id='sp-placement-cancel';clearRoom.title='Clear only suggested geometry, with confirmation';cancelRoom.title='Cancel room placement';
    for(const [button,glyph,name] of [[clearRoom,'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7M14 10v7','Clear suggestions'],[cancelRoom,'M6 6l12 12M18 6L6 18','Cancel']]){const symbol=svg.cloneNode(false),stroke=path.cloneNode(false);stroke.setAttribute('d',glyph);symbol.append(stroke);button.replaceChildren(symbol,make('span','sp-ux-selection-caption',name));button.setAttribute('aria-label',button.title);}placement.append(clearRoom,cancelRoom);placement.hidden=true;selected.append(placement);context.after(selected);
    clearRoom.addEventListener('click',()=>one(host,'#sp-clear-suggested').click());cancelRoom.addEventListener('click',()=>one(toolbar,'[data-sp-tool=Select]').click());
    focus.addEventListener('click',()=>callbacks.focusSelection());props.addEventListener('click',()=>{one(host,'[data-sp-side=inspector]').click();one(host,'#sp-editor').scrollIntoView?.({block:'nearest',behavior:'instant'});one(host,'#sp-object')?.focus({preventScroll:true});});
    setupBatch(host,s,callbacks,selected);setupGroup(host,s,callbacks,selected);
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
    const selected=one(host,'#sp-ux-selected'),item=selection(s),fit=one(host,'#sp-fit');selected.hidden=!s.editorOpen;const finder=one(selected,'#sp-find-object');finder.disabled=s.tool!=='Select';finder.title='Find and select an object';const selectionActions=one(selected,'.sp-ux-selection-actions'),placement=one(selected,'.sp-ux-placement-actions');selectionActions.hidden=!!s.roomPreset;selectionActions.classList.toggle('sp-ux-no-selection',!item);for(const btn of all(selectionActions,'button'))btn.disabled=!item;const focusButton=one(selectionActions,'button'),focusLabel='Focus selected object on '+(s.key==='visual'?'floor':'diagram');focusButton.setAttribute('aria-label',focusLabel);focusButton.title=focusLabel;const links=one(selected,'#sp-selected-links'),isDevice=item&&'x' in item;links.hidden=!isDevice;const count=isDevice?s.drawings[s.key].links.filter(l=>l.from===item.id||l.to===item.id).length:0;one(links,'.sp-ux-selection-caption').textContent='Links ('+count+')';links.setAttribute('aria-label','Review '+count+' '+(count===1?'link':'links')+' attached to selected device');links.title=links.getAttribute('aria-label');placement.hidden=!s.roomPreset;one(placement,'#sp-placement-clear').disabled=one(build,'#sp-clear-suggested').disabled;
    const snap=one(host,'#sp-snap'),snapLabel=scaled?'Snap to floor grid, walls and device alignment':'Snap to device alignment';snap.title=snap.dataset.tooltip=snapLabel;snap.setAttribute('aria-label',snapLabel);
    const fitLabel=s.key==='visual'&&s.drawings.visual.scaled?'Fit floor plan':'Fit diagram';fit.title=fitLabel;fit.dataset.tooltip=fitLabel;fit.setAttribute('aria-label',fitLabel);
    if(!selected.hidden&&s.roomPreset){const [,name,w,h]=s.roomPreset.room,caption=one(selected,'.sp-ux-selected-label');caption.textContent=s.roomFeedback||'Place '+name+' · '+w+' × '+h+' m';caption.title=caption.textContent;}
    else if(!selected.hidden&&item){const record=objectDetails(s,item),size=[record.dimensions,record.position].filter(Boolean).join(' · '),text=record.label+(record.label!==item.type?' · '+record.kind:'')+(size?' · '+size:'');const caption=one(selected,'.sp-ux-selected-label');caption.textContent=text;caption.title=text;finder.title='Find and select another object · '+text;
    }else{const caption=one(selected,'.sp-ux-selected-label');caption.textContent=s.key==='visual'&&blankBoard(s.drawings.visual)?'Blank floor · choose Build floor to start.':'Select a device or drawing for its details.';caption.title='';}
    syncBatch(host,s);syncGroup(host,s);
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
  const hint={Group:'Select and arrange devices as a group.',Furniture:'Draw a scaled furniture footprint, then choose the symbol in Properties. Furniture is decorative, not a cable obstruction.',Obstacle:'Draw a solid rectangular no-cable zone within the floor. Routing avoids its area and clearance.',Passage:'Drag along a confirmed wall to mark a user-approved cable opening. The endpoints snap to the wall.',Room:'Draw a room within the scaled floor, then enter exact metre dimensions in Properties.',Door:'With Snap enabled, drag from a wall to attach a measured door. Away from a wall, draw a schematic symbol.',Window:'With Snap enabled, drag from a wall to attach a measured window. Away from a wall, draw a schematic symbol.',Dimension:'Drag between two points to measure distance on the scaled floor.',Pan:'Drag anywhere to move the canvas. Wheel or pinch to zoom.',Select:'Drag empty space to pan; tap to select or clear. Move devices with Snap alignment (Alt bypass); square handles resize, circular handles connect.',Connect:'Click an edge handle, then click another handle; or drag between the handles.',Rectangle:'Drag to draw a room or zone rectangle.',Wall:'Drag to draw a wall segment.',Line:'Drag to draw a line or cable route.',Text:'Click to place a text annotation; rename it in the inspector.'};
  const toolPaths={Select:'M5 3l13 10-6 1-3 6z',Group:'M3 3h6v6H3zM15 15h6v6h-6zM12 3h3m3 0h3v4m0 3v2M3 12v3m0 3v3h4m3 0h2',Pan:'M8 12V6a2 2 0 014 0v4-6a2 2 0 014 0v6-3a2 2 0 014 0v7a7 7 0 01-7 7h-1a6 6 0 01-5-3l-3-5a2 2 0 013-2l1 1',Connect:'M5 7h5m4 10h5M10 7v4a2 2 0 002 2h2v4M3 5h4v4H3zm14 10h4v4h-4z',Room:'M4 4h16v16H4zM4 12h7v8m0-8h3',Rectangle:'M4 5h16v14H4z',Wall:'M3 6h18v12H3zM3 12h18M9 6v6m6 0v6',Door:'M4 20V4h12v16M4 20l12-7v-9',Window:'M3 6h18v12H3zM3 10h18M3 14h18m9-8v12',Dimension:'M4 5v14m16-14v14M4 12h16m-12-3-4 3 4 3m8-6 4 3-4 3',Passage:'M3 6h5v12H3zm13 0h5v12h-5zM10 12h4',Obstacle:'M4 4h16v16H4zM4 9l5-5M4 15 15 4m-9 16L20 6m-8 14 8-8m-2 8 2-2',Line:'M4 19 20 5',Text:'M4 5h16m-8 0v14m-4 0h8',Furniture:'M4 5h16v9H4zM8 14v6m8-6v6M9 8h6v3H9z',Undo:'M9 5 4 10l5 5M4 10h10a6 6 0 0 1 6 6v2',Redo:'M15 5l5 5-5 5m5-5H10a6 6 0 0 0-6 6v2',Reset:'M4 12a8 8 0 1 0 2-6M4 4v6h6',Snap:'M4 3v9a8 8 0 0 0 16 0V3h-5v9a3 3 0 0 1-6 0V3z',Ortho:'M4 4v16h16M8 16v-5h5',Fit:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5'};
  const toolGlyph=t=>'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+toolPaths[t]+'"/></svg>';
  // Explicit local snapshots. Two object stores are committed together, so a
  // failed/quota-limited write cannot publish a revision without its payload.
  const projectDb='sri-ranga-planner-projects-v1',projectLimit=20,revisionLimit=30,projectBytes=1024*1024;
  let dbPromise;
  function openProjects(){
    if(!root.indexedDB)return Promise.reject(Error('Local project storage is unavailable in this browser. Download JSON instead.'));
    if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
      const req=root.indexedDB.open(projectDb,1);
      req.onupgradeneeded=()=>{const db=req.result;db.createObjectStore('projects',{keyPath:'id'});db.createObjectStore('revisions',{keyPath:'id'});};
      req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('Close other planner tabs and try again.'));
      req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>{db.close();dbPromise=null;};resolve(db);};
    }).catch(err=>{dbPromise=null;throw err;});
    return dbPromise;
  }
  async function projectTransaction(mode,run){
    const db=await openProjects();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(['projects','revisions'],mode),projects=tx.objectStore('projects'),revisions=tx.objectStore('revisions');let result,problem;
      const fail=err=>{problem=err;try{tx.abort();}catch{reject(err);}};
      const read=(req,fn)=>{req.onsuccess=()=>{try{fn(req.result);}catch(err){fail(err);}};};
      tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(problem||tx.error||Error('Project storage transaction was cancelled.'));
      try{run({projects,revisions,read,done:v=>result=v,fail});}catch(err){fail(err);}
    });
  }
  const localId=()=>root.crypto.randomUUID?.()||Array.from(root.crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
  const projectSignature=s=>JSON.stringify([s.plan?.r,s.drawings,s.notes,s.dirty?s.values:null]);
  const unsaved=s=>s.plan?(!s.localVersion||s.savedSignature!==projectSignature(s)):recoveryWork(s);
  function snapshot(s){
    if(!s.plan||s.dirty)throw Error('Generate or refresh the analysis before saving a version.');
    const data={version:1,mode:s.mode,requirements:s.plan.r,diagrams:s.drawings,notes:s.notes};
    const json=JSON.stringify(data,null,2),bytes=new TextEncoder().encode(json).length;
    if(bytes>projectBytes)throw Error('Project exceeds the 1 MB editable project limit. Remove unused custom icons or drawings.');
    M.importProject(JSON.parse(json));return {json,bytes,mode:s.mode,signature:projectSignature(s)};
  }
  function saveRevision(snap,ref,name,note){
    name=name.trim();note=note.trim();if(!name||name.length>120||note.length>160)throw Error('Enter a project name (up to 120 characters) and optional version note (up to 160).');
    const id=ref?.projectId||localId(),revisionId=localId(),saved=Date.now();
    return projectTransaction('readwrite',({projects,revisions,read,done})=>{
      const write=p=>{
        if(p.mode!==snap.mode)throw Error('This project belongs to a different solution.');
        if(p.versions.length>=revisionLimit)throw Error('This project has 30 saved versions. Delete an unneeded version or save as a new project.');
        const v={id:revisionId,number:p.next++,parent:ref?.number||null,saved,note,bytes:snap.bytes};
        p.name=name;p.updated=saved;p.versions.push(v);
        // add rather than put on the immutable revision store.
        revisions.add({id:revisionId,projectId:id,json:snap.json});projects.put(p);done({projectId:id,revisionId,number:v.number,name,parent:v.parent});
      };
      if(ref)read(projects.get(id),p=>{if(!p)throw Error('The saved project was deleted. Use Save as new project.');write(p);});
      else read(projects.count(),count=>{if(count>=projectLimit)throw Error('20 local projects are saved. Delete an unneeded project first.');write({id,name,mode:snap.mode,updated:saved,next:1,versions:[]});});
    });
  }
  const listProjects=()=>projectTransaction('readonly',({projects,read,done})=>read(projects.getAll(),p=>done(p.sort((a,b)=>b.updated-a.updated))));
  function readRevision(projectId,revisionId){
    return projectTransaction('readonly',({projects,revisions,read,done})=>read(projects.get(projectId),p=>{
      const v=p?.versions.find(x=>x.id===revisionId);if(!v)throw Error('This version no longer exists. Refresh My projects.');
      read(revisions.get(revisionId),r=>{if(!r||r.projectId!==projectId)throw Error('The saved revision is missing. Open another version.');done({data:M.importProject(JSON.parse(r.json)),ref:{projectId,revisionId,number:v.number,name:p.name,parent:v.parent}});});
    }));
  }
  function deleteRevision(projectId,revisionId){
    return projectTransaction('readwrite',({projects,revisions,read,done})=>read(projects.get(projectId),p=>{
      if(!p)throw Error('This project was already removed.');
      const targets=revisionId?p.versions.filter(v=>v.id===revisionId):p.versions;
      if(!targets.length)throw Error('This version was already removed.');
      for(const v of targets)revisions.delete(v.id);
      const ids=new Set(targets.map(v=>v.id));p.versions=p.versions.filter(v=>!ids.has(v.id));
      if(p.versions.length)projects.put(p);else projects.delete(p.id);done(true);
    }));
  }
  // Recovery is opt-in, isolated from immutable named versions. One bounded
  // record per solution, with a compare-and-swap transaction across tabs.
  const recoveryDb='sri-ranga-planner-recovery-v1';
  let recoveryPromise;
  function openRecovery(){
    if(!root.indexedDB)return Promise.reject(Error('Browser recovery storage unavailable.'));
    if(!recoveryPromise)recoveryPromise=new Promise((resolve,reject)=>{
      const r=root.indexedDB.open(recoveryDb,1);
      r.onupgradeneeded=()=>r.result.createObjectStore('drafts',{keyPath:'mode'});
      r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Close other planner tabs to enable recovery.'));
      r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>{db.close();recoveryPromise=null;};resolve(db);};
    }).catch(err=>{recoveryPromise=null;throw err;});
    return recoveryPromise;
  }
  async function recoveryTx(mode,expected,next,write=false){
    const db=await openRecovery();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('drafts',write?'readwrite':'readonly'),store=tx.objectStore('drafts'),r=store.get(mode);let result;
      r.onsuccess=()=>{
        const old=r.result||null;
        if(!write||((old?.id||null)!==expected)){result={record:old,conflict:write};return;}
        if(next)store.put(next);else store.delete(mode);result={record:next,conflict:false};
      };
      tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(tx.error||Error('Recovery write cancelled.'));
    });
  }
  const recoveryValues=(mode,raw)=>{
    const result=M.defaults(mode);
    if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid recovery requirements.');
    for(const k of Object.keys(result)){
      if(!Object.hasOwn(raw,k))continue;
      const v=raw[k],max=k==='description'?2000:k==='rooms'?400:k==='project'?120:32;
      if(!['string','number'].includes(typeof v)||String(v).length>max||typeof result[k]==='string'&&typeof v!=='string'||typeof v==='number'&&!Number.isFinite(v))throw Error('Invalid recovery field: '+k);
      result[k]=v;
    }
    return result;
  };
  function recoveryJson(s){
    const values=recoveryValues(s.mode,s.values),project=s.plan?{version:1,mode:s.mode,requirements:s.plan.r,diagrams:s.drawings,notes:s.notes}:null;
    const json=JSON.stringify({version:1,mode:s.mode,values,project,dirty:!!s.dirty,ref:s.localVersion?{projectId:s.localVersion.projectId,revisionId:s.localVersion.revisionId}:null});
    if(new TextEncoder().encode(json).length>projectBytes)throw Error('Recovery draft exceeds 1 MB. Save a smaller JSON backup.');
    return json;
  }
  const recoveryWork=s=>s.plan?unsaved(s):Object.entries(M.defaults(s.mode)).some(([k,v])=>String(s.values[k])!==String(v));
  const recoveryBindings=new WeakMap();
  function setupRecovery(host,s,callbacks,controls,privacy){
    recoveryBindings.get(host)?.abort();const controller=new root.AbortController();recoveryBindings.set(host,controller);const signal=controller.signal;
    const pref='sr_planner_recovery_v1_'+s.mode,box=make('div','sp-recovery-row'),message=make('span','sp-recovery-state'),resume=make('button','btn o s','Recover draft'),discard=make('button','btn o s','Discard draft');
    box.hidden=resume.hidden=discard.hidden=true;message.setAttribute('role','status');resume.type=discard.type='button';resume.id='sp-recover-draft';discard.id='sp-discard-draft';box.append(message,resume,discard);controls.append(box);
    const label=make('label','sp-recovery-opt'),check=make('input');check.type='checkbox';check.id='sp-draft-opt-in';label.append(check,make('span','','Keep a recovery draft for this solution on this browser'));privacy.append(label,make('p','note','Optional, local only. Stores requirements and applied plan changes, not private blueprint images or unconfirmed editing fields. Do not enable on a shared device.'));
    let enabled=false,initialized=false,busy=false,pending=null,owned=null,lastJson=null,timer=0,again=false;
    const active=()=>!signal.aborted&&callbacks.current(),show=(msg,record=null)=>{
      if(!active())return;box.hidden=!msg;message.textContent=msg;resume.hidden=discard.hidden=!record;resume.disabled=discard.disabled=busy;
    };
    const pendingMessage=()=>pending?'Recovery draft · '+new Date(pending.time).toLocaleString()+' · open or discard before recovery resumes.':'A recovery draft from another tab changed. Re-enable recovery to check again.';
    function schedule(){
      if(!active()||!enabled||!initialized||pending)return;
      root.clearTimeout(timer);timer=root.setTimeout(flush,350);
    }
    async function flush(){
      root.clearTimeout(timer);if(!active()||!enabled||!initialized||pending)return;
      if(!callbacks.stable()){schedule();return;}
      try{if(root.localStorage.getItem(pref)!=='yes'){enabled=check.checked=false;show('Recovery disabled on this browser.');return;}}catch(e){show('Recovery unavailable: '+projectError(e));return;}
      if(busy){again=true;return;}
      let json;try{json=recoveryWork(s)?recoveryJson(s):null;}catch(e){show('Recovery not updated: '+e.message);return;}
      if(json===lastJson&&(!json||owned))return;
      if(!json&&!owned)return;
      try{if(json&&s.plan)M.importProject(JSON.parse(json).project);}catch(e){show('Recovery not updated: '+e.message);return;}
      busy=true;
      try{
        const next=json?{mode:s.mode,id:localId(),time:Date.now(),json}:null;
        const result=await recoveryTx(s.mode,owned,next,true);
        if(!active()){if(!result.conflict)s.recoveryId=next?.id||null;return;}
        if(result.conflict){pending=result.record;owned=null;lastJson=null;if(!pending)initialized=false;show(pendingMessage(),pending);}
        else{owned=next?.id||null;s.recoveryId=owned;lastJson=json;show(next?'Recovery draft updated on this browser.':'Recovery draft cleared; saved version retained.');}
      }catch(e){show('Recovery not updated: '+projectError(e));}
      finally{busy=false;resume.disabled=discard.disabled=false;if(again){again=false;schedule();}}
    }
    async function initialize(){
      initialized=false;busy=true;check.disabled=true;
      try{
        const result=await recoveryTx(s.mode,null,null);
        if(!active())return;
        const r=result.record;
        if(r&&r.id===s.recoveryId){owned=r.id;lastJson=r.json;pending=null;}
        else{owned=null;lastJson=null;pending=r;}
        initialized=true;show(pending?pendingMessage():'Recovery enabled on this browser.',pending);
      }catch(e){show('Recovery unavailable: '+projectError(e));}
      finally{busy=false;check.disabled=false;if(active()&&enabled){if(pending)show(pendingMessage(),pending);else schedule();}}
    }
    try{enabled=root.localStorage.getItem(pref)==='yes';}catch{}
    check.checked=enabled;if(enabled)initialize();
    check.addEventListener('change',async()=>{
      if(busy){check.checked=enabled;return;}
      if(check.checked){
        try{root.localStorage.setItem(pref,'yes');enabled=true;await initialize();}catch(e){check.checked=enabled=false;show('Recovery unavailable: '+projectError(e));}
        return;
      }
      if((pending||owned)&&!root.confirm('Turn off recovery and remove this solution’s local recovery draft? Named versions will be kept.')){check.checked=true;return;}
      root.clearTimeout(timer);busy=true;check.disabled=true;
      try{
        const result=await recoveryTx(s.mode,pending?.id||owned,null,true);
        if(!active())return;
        if(result.conflict){pending=result.record;owned=null;check.checked=true;show(pendingMessage(),pending);return;}
        root.localStorage.removeItem(pref);enabled=false;pending=null;owned=null;s.recoveryId=null;lastJson=null;show('');
      }catch(e){check.checked=true;show('Could not turn off recovery: '+projectError(e),pending);}
      finally{busy=false;check.disabled=false;if(active()&&pending)show(pendingMessage(),pending);}
    });
    resume.addEventListener('click',async()=>{
      if(!pending||busy)return;busy=true;check.disabled=true;const record=pending;show('Checking recovery draft…',record);
      try{
        const r=(await recoveryTx(s.mode,null,null)).record;
        if(!r||r.id!==record.id){pending=r;show(pendingMessage(),pending);return;}
        if(typeof r.json!=='string'||new TextEncoder().encode(r.json).length>projectBytes)throw Error('Recovery draft too large.');
        const v=JSON.parse(r.json);if(v.version!==1||v.mode!==s.mode||typeof v.dirty!=='boolean')throw Error('Unsupported recovery draft.');
        const values=recoveryValues(s.mode,v.values),data=v.project?M.importProject(v.project):{plan:null,drawings:null,notes:''};
        if(data.plan?.mode&&data.plan.mode!==s.mode)throw Error('Recovery draft belongs to another solution.');
        let ref=null;if(v.ref&&data.plan){try{const base=await readRevision(v.ref.projectId,v.ref.revisionId);if(base.data.plan.mode===s.mode)ref=base.ref;}catch{/* recover as an unnamed project if the source revision is missing */}}
        if(active()&&callbacks.open(data,ref,{mode:s.mode,values,dirty:!!data.plan&&v.dirty,id:r.id})===false)show('Recovery cancelled.',pending);
      }catch(e){show('Cannot recover draft: '+projectError(e),pending);}
      finally{busy=false;check.disabled=false;resume.disabled=discard.disabled=false;}
    });
    discard.addEventListener('click',async()=>{
      if(!pending||busy||!root.confirm('Permanently discard this recovery draft? Saved named versions are unaffected.'))return;
      busy=true;check.disabled=true;show('Removing draft…',pending);
      try{
        const result=await recoveryTx(s.mode,pending.id,null,true);if(!active())return;
        pending=result.record;owned=null;lastJson=null;s.recoveryId=null;show(pending?pendingMessage():'Recovery draft discarded.',pending);
      }catch(e){show('Could not discard draft: '+projectError(e),pending);}
      finally{busy=false;check.disabled=false;resume.disabled=discard.disabled=false;schedule();}
    });
    root.addEventListener('pagehide',flush,{signal});doc.addEventListener('visibilitychange',()=>{if(doc.visibilityState==='hidden')flush();},{signal});
    s.flushRecovery=flush;return schedule;
  }
  const openDialog=d=>{if(d.showModal)d.showModal();else d.setAttribute('open','');};
  const closeDialog=d=>{if(d.close&&d.open)d.close();else d.removeAttribute('open');};
  const projectError=e=>e?.name==='QuotaExceededError'?'Browser storage is full. Download JSON and delete unneeded saved versions.':e?.message||'Local storage is unavailable. Download JSON to keep a copy.';
  // Read both immutable revisions from the same transaction. The comparison
  // never opens a version into the working plan or writes to project storage.
  function readComparison(projectId,first,second){
    if(!first||!second||first===second)return Promise.reject(Error('Choose two different saved versions.'));
    return projectTransaction('readonly',({projects,revisions,read,done})=>read(projects.get(projectId),p=>{
      const a=p?.versions.find(v=>v.id===first),b=p?.versions.find(v=>v.id===second);
      if(!a||!b)throw Error('A selected version no longer exists. Return to My projects to refresh.');
      const result={name:p.name,versions:[a,b],data:[]};
      for(const [i,v] of [a,b].entries())read(revisions.get(v.id),r=>{
        if(!r||r.projectId!==projectId)throw Error('A selected revision is missing.');
        const d=M.importProject(JSON.parse(r.json));if(d.plan.mode!==p.mode)throw Error('Saved revision belongs to another solution.');
        result.data[i]=d;if(result.data[0]&&result.data[1])done(result);
      });
    }));
  }
  const canonical=v=>v===undefined?'undefined':v&&typeof v==='object'?(Array.isArray(v)?'['+v.map(canonical).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}'):JSON.stringify(v);
  const equal=(a,b)=>canonical(a)===canonical(b);
  function compareRecords(before,after,key,normal=v=>v){
    const a=new Map(before.map(v=>[key(v),v])),b=new Map(after.map(v=>[key(v),v])),out=[];
    for(const [id,v] of a){const w=b.get(id);if(!w)out.push({id,status:'removed',before:v});else if(!equal(normal(v),normal(w)))out.push({id,status:'modified',before:v,after:w});}
    for(const [id,v] of b)if(!a.has(id))out.push({id,status:'added',after:v});
    return out;
  }
  const compareLink=l=>({label:l.label,style:l.style||'Automatic'}); // linkKey includes both endpoint anchors
  const compareLabel=(v,fallback)=>v?.label||v?.name||fallback;
  function versionChanges(a,b){
    const fields=[['project','Project name'],['description','Business needs'],['rooms','Room names'],...M.fields.map(([k,label])=>[k,label])];
    const requirements=fields.filter(([k])=>!equal(a.plan.r[k],b.plan.r[k])).map(([k,label])=>({label,before:a.plan.r[k],after:b.plan.r[k]}));
    const scope={};for(const key of Object.keys(M.diagramNames)){
      const x=a.drawings[key],y=b.drawings[key],nodes=compareRecords(x.nodes,y.nodes,n=>n.id),shapes=compareRecords(x.shapes||[],y.shapes||[],s=>s.id),links=compareRecords(x.links,y.links,M.linkKey,compareLink);
      const icons=compareRecords(x.icons||[],y.icons||[],n=>n.id);
      const properties=[['scaled','Measured scale'],['outline','Floor outline'],['parametric','Linked geometry'],['engineering','Engineering settings'],['building','Stored building, floors and systems']].filter(([k])=>!equal(x[k],y[k])).map(([key,label])=>({key,label}));
      scope[key]={nodes,shapes,links,icons,properties};
    }
    const bom=compareRecords(a.plan.bom,b.plan.bom,x=>x.name+'|'+x.unit);
    return {requirements,bom,notes:a.notes!==b.notes,scope};
  }
  const changeText={added:'Added',removed:'Removed',modified:'Modified'};
  const changeColor={added:'#23764b',removed:'#a04439',modified:'#a56b0d'};
  const changeCount=c=>{const t={added:0,removed:0,modified:0};for(const list of [c.nodes,c.shapes,c.links,c.icons])for(const v of list)t[v.status]++;return t;};
  function changeOverlay(canvas,key,drawing,change,side){
    const ctx=canvas.getContext('2d');ctx.save();ctx.lineWidth=3;
    const show=(r,fn)=>{const v=r[side];if(!v)return;ctx.strokeStyle=changeColor[r.status];ctx.setLineDash(r.status==='modified'?[8,4]:r.status==='removed'?[3,5]:[]);fn(v);};
    const nodes=new Map(drawing.nodes.map(n=>[n.id,n]));
    for(const r of change.links)show(r,l=>{const a=nodes.get(l.from),b=nodes.get(l.to);if(!a||!b)return;const route=E.edgeRoute(key,a,b,l,drawing.nodes);ctx.beginPath();ctx.moveTo(route[0].x,route[0].y);for(const p of route.slice(1))ctx.lineTo(p.x,p.y);ctx.stroke();});
    for(const r of change.shapes)show(r,v=>{const x=Math.min(v.x1,v.x2),y=Math.min(v.y1,v.y2),w=Math.abs(v.x2-v.x1),h=Math.abs(v.y2-v.y1);if(['Room','Rectangle','Furniture','Obstacle'].includes(v.type))ctx.strokeRect(x-2,y-2,w+4,h+4);else{ctx.beginPath();ctx.moveTo(v.x1,v.y1);ctx.lineTo(v.x2,v.y2);ctx.stroke();ctx.strokeRect(x-3,y-3,Math.max(6,w+6),Math.max(6,h+6));}});
    for(const r of change.nodes)show(r,n=>{const b=E.nodeBounds(key,n);ctx.strokeRect(n.x-b.w/2-4,n.y-b.h/2-4,b.w+8,b.h+8);});
    ctx.restore();
  }
  const fieldTitles={label:'Name',type:'Type',x:'X',y:'Y',x1:'Start X',y1:'Start Y',x2:'End X',y2:'End Y',style:'Connection type',iconId:'Icon',pixels:'Artwork',name:'Name',bim:'Hosted/BIM parameters',proposed:'Review status',doorSwing:'Door swing',roomUse:'Room use',rfEirp:'Transmit power',rfFrequency:'Frequency',rfBandwidth:'Channel width',rfActivity:'Activity',mountHeight:'Mount height',wallLossDb:'Wall loss',wallThickness:'Wall thickness',height:'Height',cadLayer:'CAD layer',furnitureKind:'Furniture type'};
  function recordChanges(r,kind,a,b){
    const old=r.before,newer=r.after,v=newer||old;
    if(kind==='links'){
      const d=newer?b:a,n=id=>d.nodes.find(x=>x.id===id)?.label||id;
      return {name:n(v.from)+' ↔ '+n(v.to)+(v.fromPort||v.toPort?' · '+(v.fromPort||'auto')+' / '+(v.toPort||'auto'):''),detail:r.status==='modified'?[...(old.style!==newer.style?['Connection type: '+(old.style||'Automatic')+' → '+(newer.style||'Automatic')]:[]),...(old.label!==newer.label?['Label: '+(old.label||'—')+' → '+(newer.label||'—')]:[])].join('; '):(v.style||'Automatic')+(v.label?' · '+v.label:'')};
    }
    const name=compareLabel(v,v.type||'Custom icon');
    const changed=old&&newer?Object.keys({...old,...newer}).filter(k=>!equal(old[k],newer[k])).map(k=>fieldTitles[k]||k):[];
    let detail=changed.join(', ');
    if(kind==='nodes'&&old&&newer&&(old.x!==newer.x||old.y!==newer.y))detail+=' · position ('+old.x.toFixed(1)+', '+old.y.toFixed(1)+') → ('+newer.x.toFixed(1)+', '+newer.y.toFixed(1)+')';
    return {name,detail:detail||v.type||'Custom icon'};
  }
  function setupComparison(host,back,current){
    const dialog=make('dialog','sp-workflow-dialog sp-compare-dialog');dialog.id='sp-compare-dialog';dialog.setAttribute('aria-labelledby','sp-compare-title');
    dialog.innerHTML='<header class="sp-workflow-head"><div><h3 id="sp-compare-title">Compare saved versions</h3><p class="note" id="sp-compare-name"></p></div><button type="button" class="btn o s" id="sp-compare-close" aria-label="Close version comparison">×</button></header><div class="sp-compare-selects"><label><span>Baseline</span><select id="sp-compare-before"></select></label><label><span>Comparison</span><select id="sp-compare-after"></select></label><button type="button" class="btn" id="sp-compare-run">Compare</button></div><p id="sp-compare-status" role="status" class="sp-workflow-message"></p><section id="sp-compare-result" hidden><div class="sp-compare-view"><label><span>Architecture view</span><select id="sp-compare-view"><option value="logical">Logical network</option><option value="physical">Physical infrastructure</option><option value="visual">Floor layout</option></select></label><p id="sp-compare-count" class="note"></p></div><div class="sp-compare-legend" aria-label="Change outlines"><span class="sp-compare-added">Added</span><span class="sp-compare-removed">Removed</span><span class="sp-compare-modified">Modified</span></div><div class="sp-compare-boards"><figure><figcaption id="sp-compare-caption-before"></figcaption><canvas id="sp-compare-canvas-before" role="img" aria-label="Baseline diagram with removed and modified markers"></canvas></figure><figure><figcaption id="sp-compare-caption-after"></figcaption><canvas id="sp-compare-canvas-after" role="img" aria-label="Comparison diagram with added and modified markers"></canvas></figure></div><p class="note">Read-only saved snapshots, matched by object ID and connection anchors. The floor diagram compares display geometry; predicted RF and cable routes are omitted. Room and device measurements may differ if the floor scale changed.</p><details class="sp-compare-detail" open><summary>Changes in this view</summary><div id="sp-compare-records"></div></details><details class="sp-compare-detail"><summary id="sp-compare-requirements-title">Requirements & notes</summary><div id="sp-compare-requirements"></div></details><details class="sp-compare-detail"><summary id="sp-compare-bom-title">Indicative equipment schedule</summary><div id="sp-compare-bom"></div></details></section><div class="sp-workflow-actions"><button type="button" class="btn o" id="sp-compare-back">Back to My projects</button></div>';
    host.append(dialog);const $=id=>one(dialog,'#sp-compare-'+id);let project=null,token=0,result=null,changes=null;
    const text=v=>v===undefined||v===''?'—':String(v);
    const item=(label,description,status)=>{const row=make('div','sp-compare-record');if(status)row.append(make('span','sp-compare-tag sp-compare-'+status,changeText[status]));row.append(make('strong','',label),make('span','sp-compare-change',description));return row;};
    function draw(){
      if(!result||!changes)return;const key=$('view').value,c=changes.scope[key],t=changeCount(c),[a,b]=result.data;
      $('count').textContent=t.added+' added · '+t.removed+' removed · '+t.modified+' modified'+(c.properties.length?' · '+c.properties.length+' model/settings changes':'');
      for(const [i,side] of ['before','after'].entries()){
        const d=result.data[i],v=result.versions[i],canvas=$('canvas-'+side);
        $('caption-'+side).textContent=(i?'Comparison':'Baseline')+' · v'+v.number+(v.note?' — '+v.note:'');
        E.diagram(canvas,key,d.drawings[key],d.plan,null,null,{skipEngineering:true});changeOverlay(canvas,key,d.drawings[key],c,side);
      }
      const records=$('records');records.replaceChildren();
      for(const kind of ['nodes','shapes','links','icons'])if(c[kind].length){
        records.append(make('h4','',({nodes:'Devices',shapes:'Drawings',links:'Connections',icons:'Custom icon library'})[kind]));
        for(const r of c[kind]){const line=recordChanges(r,kind,a.drawings[key],b.drawings[key]);records.append(item(line.name,line.detail,r.status));}
      }
      if(c.properties.length){records.append(make('h4','','Model and settings'));for(const v of c.properties)records.append(item(v.label,'Changed; review the corresponding saved engineering or building task.'));}
      if(!records.children.length)records.append(make('p','note','No changes in this view.'));
    }
    function metadata(){
      const [a,b]=result.data,requirements=$('requirements'),bom=$('bom');requirements.replaceChildren();bom.replaceChildren();
      $('requirements-title').textContent='Requirements & notes ('+(changes.requirements.length+Number(changes.notes))+')';
      $('bom-title').textContent='Indicative equipment schedule ('+changes.bom.length+')';
      for(const r of changes.requirements)requirements.append(item(r.label,text(r.before)+' → '+text(r.after)));
      if(changes.notes)requirements.append(item('Plan notes',text(a.notes)+' → '+text(b.notes)));
      if(!requirements.children.length)requirements.append(make('p','note','No requirement or note changes.'));
      const line=x=>x?x.qty+' '+x.unit+' · '+x.spec:'—';
      for(const r of changes.bom)bom.append(item((r.after||r.before).name,line(r.before)+' → '+line(r.after),r.status));
      if(!bom.children.length)bom.append(make('p','note','No equipment schedule changes.'));
    }
    function update(){token++;result=changes=null;$('result').hidden=true;$('run').disabled=$('before').value===$('after').value;$('status').textContent=$('run').disabled?'Choose different versions.':'';}
    async function load(){
      update();if($('run').disabled)return;const n=++token;const a=$('before').value,b=$('after').value;$('run').disabled=true;$('status').textContent='Loading saved snapshots…';
      try{const r=await readComparison(project.id,a,b);if(n!==token||!current()||!dialog.open)return;result=r;changes=versionChanges(...r.data);metadata();draw();$('result').hidden=false;$('status').textContent='Compared v'+r.versions[0].number+' with v'+r.versions[1].number+'. Your working plan is unchanged.';}
      catch(e){if(n===token&&current()){$('result').hidden=true;$('status').textContent='Comparison unavailable: '+projectError(e);}}
      finally{if(n===token&&current())$('run').disabled=$('before').value===$('after').value;}
    }
    function close(){token++;result=changes=null;$('result').hidden=true;$('records').replaceChildren();closeDialog(dialog);if(current())back();}
    $('close').addEventListener('click',close);$('back').addEventListener('click',close);dialog.addEventListener('cancel',ev=>{ev.preventDefault();close();});
    $('before').addEventListener('change',update);$('after').addEventListener('change',update);$('run').addEventListener('click',load);$('view').addEventListener('change',()=>{try{draw();}catch(e){$('status').textContent='Diagram unavailable: '+e.message;}});
    return (p,version)=>{
      if(!p||p.versions.length<2)return;project=p;$('name').textContent=p.name;const versions=p.versions.slice().reverse(),option=v=>{const o=make('option','','v'+v.number+(v.note?' — '+v.note:''));o.value=v.id;return o;};
      for(const side of ['before','after'])$(side).replaceChildren(...versions.map(option));
      $('after').value=version.id;$('before').value=(versions.find(v=>v.number<version.number)||versions.find(v=>v.id!==version.id)).id;
      $('view').value='logical';openDialog(dialog);dialog.scrollTop=0;$('close').focus({preventScroll:true});load();
    };
  }
  function projectHeader(host,s,callbacks){
    const top=one(host,'.sp-topbar'),file=one(top,'.sp-import-button'),privacy=one(top,'.sp-privacy');
    file.firstChild.textContent='Import JSON';one(privacy,'p').textContent='Save project stores applied plan data and custom icon pixels on this browser only. Private blueprint images are excluded. Do not save confidential plans on shared devices; download JSON for a portable backup.';
    const controls=make('div','sp-project-actions'),save=make('button','btn s','Save project'),library=make('button','btn o s','My projects'),indicator=make('span','sp-project-indicator');
    save.type=library.type='button';save.id='sp-save-project';library.id='sp-my-projects';indicator.id='sp-project-version';indicator.setAttribute('role','status');controls.append(save,library,file,indicator);top.append(controls,privacy);const scheduleRecovery=setupRecovery(host,s,callbacks,controls,privacy);
    const dialog=make('dialog','sp-workflow-dialog');dialog.id='sp-project-dialog';dialog.setAttribute('aria-labelledby','sp-project-dialog-title');
    dialog.innerHTML='<header class="sp-workflow-head"><h3 id="sp-project-dialog-title">Save project</h3><button type="button" class="btn o s" id="sp-project-close" aria-label="Close project manager">×</button></header><p class="note">Stored on this browser only. Download JSON for a backup or another device. Reference images and unapplied edits are not included.</p><form id="sp-project-save-form" class="sp-workflow-fields"><label><span>Project name</span><input id="sp-project-name" required maxlength="120"></label><label><span>Version note (optional)</span><input id="sp-project-note" maxlength="160" placeholder="e.g. Updated switch placement"></label><p id="sp-project-parent" class="note"></p><div class="sp-workflow-actions"><button type="submit" class="btn" id="sp-save-version">Save version</button><button type="button" class="btn o" id="sp-save-as-new">Save as new project</button></div></form><section id="sp-project-library" class="sp-workflow-fields" hidden><label><span>Saved project</span><select id="sp-project-list"></select></label><label><span>Version</span><select id="sp-version-list"></select></label><p id="sp-version-details" class="note"></p><div class="sp-workflow-actions"><button type="button" class="btn" id="sp-version-open">Open selected version</button><button type="button" class="btn o" id="sp-version-compare">Compare versions</button><button type="button" class="btn o" id="sp-version-delete">Delete version</button><button type="button" class="btn o" id="sp-project-delete">Delete project</button></div></section><p id="sp-project-message" class="sp-workflow-message" role="status" aria-live="polite"></p>';
    host.append(dialog);const $=id=>one(dialog,'#sp-'+id),form=$('project-save-form'),list=$('project-library'),message=$('project-message');let items=[],busy=false,opener=null;
    const valid=()=>dialog.isConnected&&callbacks.current(),say=t=>{message.textContent=t;};
    if(s.localVersion&&s.savedSignature===undefined)s.savedSignature=projectSignature(s);
    function update(){indicator.textContent=s.localVersion?s.localVersion.name+' · v'+s.localVersion.number+(unsaved(s)?' · Unsaved edits':' · Saved version'):(s.plan?'Unsaved project':recoveryWork(s)?'Unsaved requirements':'Not saved to this browser');callbacks.changed();scheduleRecovery();}
    s.updateProjectIndicator=update;
    function dismiss(){if(busy)return;closeDialog(dialog);opener?.focus({preventScroll:true});}
    function setBusy(value){busy=value;for(const b of all(dialog,'button,input,select'))b.disabled=value;if(!value&&list.hidden===false)renderVersions(false);}
    async function run(fn){if(busy)return;setBusy(true);say('Working…');try{await fn();}catch(e){if(valid())say(projectError(e));}finally{if(valid())setBusy(false);}}
    function choose(which){
      if(!valid()||busy)return;opener=which==='save'?save:library;
      form.hidden=which!=='save';list.hidden=which==='save';$('project-dialog-title').textContent=which==='save'?'Save project version':'My projects';say('');
      if(which==='save'){
        $('project-name').value=s.localVersion?.name||s.values.project||M.modes[s.mode][0];$('project-note').value='';
        $('project-parent').textContent=s.localVersion?'New revision based on v'+s.localVersion.number+'. Earlier versions remain unchanged.':'Creates a new project with version 1.';
        $('save-as-new').hidden=!s.localVersion;
      }
      openDialog(dialog);$('project-close').focus({preventScroll:true});
      if(which==='library')run(()=>refreshList());
    }
    async function saveNow(asNew){
      if(!callbacks.ready())throw Error('Finish the current drawing and apply any pending engineering changes before saving.');
      const snap=snapshot(s),ref=await saveRevision(snap,asNew?null:s.localVersion,$('project-name').value,$('project-note').value);
      if(!valid())return;s.localVersion=ref;s.savedSignature=snap.signature;update();say('Saved '+ref.name+' · version '+ref.number+'.');
      $('project-parent').textContent='New revision based on v'+ref.number+'. Earlier versions remain unchanged.';$('project-note').value='';$('save-as-new').hidden=false;
      callbacks.status('Project saved on this browser · version '+ref.number+'.');
    }
    const currentProject=()=>items.find(p=>p.id===$('project-list').value);
    const currentVersion=()=>currentProject()?.versions.find(v=>v.id===$('version-list').value);
    const option=(value,label)=>{const o=make('option','',label);o.value=value;return o;};
    const compare=setupComparison(host,()=>choose('library'),valid);
    $('version-compare').addEventListener('click',()=>{const p=currentProject(),v=currentVersion();if(!busy&&v&&p.versions.length>1){closeDialog(dialog);compare(p,v);}});
    function renderVersions(rebuild=true){
      const p=currentProject(),select=$('version-list'),prior=select.value;
      if(rebuild){select.replaceChildren(...(p?.versions||[]).slice().reverse().map(v=>option(v.id,'v'+v.number+(v.note?' — '+v.note:''))));if(p?.versions.some(v=>v.id===prior))select.value=prior;}
      const v=currentVersion();$('version-details').textContent=v?new Date(v.saved).toLocaleString()+' · '+(v.parent?'Based on v'+v.parent:'Initial version')+' · '+Math.ceil(v.bytes/1024)+' KB':items.length?'Choose a version.':'No local projects saved yet.';
      for(const id of ['version-open','version-delete','project-delete'])$(id).disabled=busy||!v;$('version-compare').disabled=busy||!v||p.versions.length<2;
    }
    async function refreshList(){
      const previous=$('project-list').value;items=await listProjects();if(!valid())return;
      $('project-list').replaceChildren(...items.map(p=>option(p.id,p.name+' · '+(M.modes[p.mode]?.[0]||p.mode))));
      if(items.some(p=>p.id===previous))$('project-list').value=previous;else if(items.some(p=>p.id===s.localVersion?.projectId))$('project-list').value=s.localVersion.projectId;
      renderVersions();say(items.length?'Choose a project and revision to open.':'Save a project to create your first version.');
    }
    save.addEventListener('click',()=>choose('save'));library.addEventListener('click',()=>choose('library'));$('project-close').addEventListener('click',dismiss);dialog.addEventListener('cancel',ev=>{ev.preventDefault();dismiss();});
    form.addEventListener('submit',ev=>{ev.preventDefault();if(form.reportValidity())run(()=>saveNow(false));});$('save-as-new').addEventListener('click',()=>{if(form.reportValidity())run(()=>saveNow(true));});
    $('project-list').addEventListener('change',()=>renderVersions());$('version-list').addEventListener('change',()=>renderVersions(false));
    $('version-open').addEventListener('click',()=>{const p=currentProject(),v=currentVersion();if(!p||!v)return;run(async()=>{const opened=await readRevision(p.id,v.id);if(valid()&&callbacks.open(opened.data,opened.ref)!==false)closeDialog(dialog);else say('Open cancelled.');});});
    const remove=whole=>{const p=currentProject(),v=currentVersion();if(!p||!v||!root.confirm(whole?'Permanently delete this local project and all its saved versions?':'Permanently delete version '+v.number+'?'))return;
      run(async()=>{await deleteRevision(p.id,whole?null:v.id);if(!valid())return;await refreshList();if(s.localVersion?.projectId===p.id){if(!items.some(x=>x.id===p.id))s.localVersion=null;else if(s.localVersion.revisionId===v.id)s.savedSignature=null;}update();say('Saved '+(whole?'project':'version')+' deleted.');});};
    $('version-delete').addEventListener('click',()=>remove(false));$('project-delete').addEventListener('click',()=>remove(true));update();
  }
  // Multi-link drafts are editor state, never part of the exported drawings.
  function beginBatch(s){
    const node=s.drawings[s.key].nodes.find(n=>n.id===s.selected);
    s.batch={source:node?{node:node.id,port:''}:null,targets:[]};
  }
  function pickBatch(s,start,end){
    if(!s.batch)beginBatch(s);const b=s.batch;
    const pick=a=>{
      if(!a)return;
      if(!b.source){b.source=a;return;}
      if(b.source.node===a.node){if(a.port)b.source={...a};return;}
      const i=b.targets.findIndex(t=>t.node===a.node);
      if(i>=0)b.targets.splice(i,1);else b.targets.push({...a});
    };
    pick(start);if(end&&end.node!==start.node)pick(end);
  }
  const batchTypeLabels={Cable:'Wired / Ethernet',Fibre:'Fibre optic',Wireless:'Wireless',VPN:'VPN tunnel'};
  function batchExisting(d,source,target){
    const candidate={from:source.node,to:target.node,fromPort:source.port,toPort:target.port};
    const pairs=d.links.map((l,i)=>({l,i})).filter(({l})=>l.from===candidate.from&&l.to===candidate.to||l.to===candidate.from&&l.from===candidate.to);
    const exact=pairs.find(({l})=>M.linkKey(l)===M.linkKey(candidate));
    if(exact)return exact;
    const automatic=pairs.find(({l})=>!l.fromPort&&!l.toPort);
    if(automatic&&source.port&&target.port)return automatic;
    if(!source.port&&!target.port&&pairs.length===1)return pairs[0];
    return !source.port&&!target.port&&pairs.length>1?{ambiguous:true}:null;
  }
  function batchLinks(d,b,choices){
    if(!b?.source||!d.nodes.some(n=>n.id===b.source.node))throw Error('Select a source device.');
    const links=d.links.map(l=>({...l})),ids=new Set(d.nodes.map(n=>n.id));let added=0,updated=0,skipped=0;
    for(const t of b.targets){
      const c=choices.get(t.node);if(!c||c.action==='skip'){skipped++;continue;}
      if(!ids.has(t.node)||t.node===b.source.node||!M.linkStyles.includes(c.style)||c.label.length>40||[b.source.port,t.port].some(p=>p&&!M.portIds.includes(p)))throw Error('One connection is invalid. Review the source, destination, type and label.');
      const old=batchExisting(d,b.source,t);
      if(old?.ambiguous)throw Error('Multiple links already exist for this pair. Select exact anchors or edit in the Links inspector.');
      if(old){
        const l=links[old.i];if(c.action!=='update')throw Error('Review the existing connection before updating it.');
        const next={...l,style:c.style,label:c.label};
        if(b.source.port&&t.port&&!l.fromPort&&!l.toPort){next.fromPort=l.from===b.source.node?b.source.port:t.port;next.toPort=l.from===b.source.node?t.port:b.source.port;}
        if(JSON.stringify(next)!==JSON.stringify(l)){links[old.i]=next;updated++;}else skipped++;
      }else{
        if(c.action!=='add')throw Error('A connection changed while reviewing. Reopen the review.');
        links.push({from:b.source.node,to:t.node,style:c.style,label:c.label,...(b.source.port?{fromPort:b.source.port}:{}),...(t.port?{toPort:t.port}:{})});added++;
      }
    }
    if(links.length>200)throw Error('Limit: 200 connections per diagram. No connections were applied.');
    if(new Set(links.map(M.linkKey)).size!==links.length)throw Error('Duplicate connection anchors. No connections were applied.');
    return {links,added,updated,skipped};
  }
  function batchOverlay(ctx,s,t){
    const b=s.batch;if(s.tool!=='Connect'||!b?.source)return;
    const d=s.drawings[s.key],node=id=>d.nodes.find(n=>n.id===id),source=node(b.source.node);if(!source)return;
    const xy=(n,p)=>{const q=p?E.nodePort(s.key,n,p):n;return {x:t.x+q.x*t.scale,y:t.y+q.y*t.scale};},a=xy(source,b.source.port);
    ctx.save();ctx.strokeStyle='#b77c16';ctx.lineWidth=2.2;ctx.setLineDash([5,4]);
    for(const target of b.targets){const n=node(target.node);if(!n)continue;const z=xy(n,target.port);ctx.strokeStyle={Cable:'#b77c16',Fibre:'#397b9b',Wireless:'#53754e',VPN:'#81528c'}[target.previewStyle]||'#b77c16';ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(z.x,z.y);ctx.stroke();}
    ctx.setLineDash([]);
    for(const id of [b.source.node,...b.targets.map(x=>x.node)]){const n=node(id);if(!n)continue;const p=xy(n,''),box=E.nodeBounds(s.key,n),w=box.w*t.scale+10,h=box.h*t.scale+10;ctx.strokeStyle=id===b.source.node?'#b77c16':'#37846a';ctx.lineWidth=2.5;ctx.strokeRect(p.x-w/2,p.y-h/2,w,h);}
    ctx.restore();
  }
  function syncBatch(host,s){
    const row=one(host,'#sp-ux-selected'),actions=one(row,'.sp-ux-batch-actions');if(!actions)return;
    const active=s.editorOpen&&s.tool==='Connect';actions.hidden=!active;if(!active)return;
    if(!s.batch)beginBatch(s);row.hidden=false;one(row,'.sp-ux-selection-actions').hidden=true;one(row,'.sp-ux-placement-actions').hidden=true;
    const b=s.batch,d=s.drawings[s.key],src=d.nodes.find(n=>n.id===b.source?.node),label=one(row,'.sp-ux-selected-label');
    label.textContent=src?src.label+' → '+b.targets.length+' selected · tap devices to toggle':'Tap a source device, then its destinations.';label.title=label.textContent;
    one(actions,'#sp-batch-review').textContent=b.targets.length?'Review ('+b.targets.length+')':'Choose devices';
    one(host,'#sp-tool-hint').textContent='Connect — tap a source and multiple destinations, then review connection types. Use Select handles for a quick cable.';
  }
  // Group selection is an editor-only overlay. Neither marquee nor move
  // previews modify the plan; a completed move/alignment is one history entry.
  const groupNodes=s=>s.drawings[s.key].nodes.filter(n=>(s.groupIds||[]).includes(n.id));
  function groupBegin(s,node,p){return {point:p,group:{node:node?.id||null,move:!!node&&(s.groupIds||[]).includes(node.id),end:p}};}
  function groupDelta(s,g,p){
    const nodes=groupNodes(s);if(!nodes.length)return {x:0,y:0};
    return {x:clamp(Math.round(p.x-g.point.x),85-Math.min(...nodes.map(n=>n.x)),915-Math.max(...nodes.map(n=>n.x))),
      y:clamp(Math.round(p.y-g.point.y),45-Math.min(...nodes.map(n=>n.y)),555-Math.max(...nodes.map(n=>n.y)))};
  }
  function groupFinish(s,g,p,scale,commit,refresh){
    const moved=Math.hypot(p.x-g.point.x,p.y-g.point.y)*scale>=4,ids=new Set(s.groupIds||[]);
    if(g.group.move&&moved){const delta=groupDelta(s,g,p);if(delta.x||delta.y)commit('Moved '+ids.size+' devices together.',()=>{for(const n of groupNodes(s)){n.x+=delta.x;n.y+=delta.y;}});else refresh();return;}
    if(g.group.node){if(ids.has(g.group.node))ids.delete(g.group.node);else ids.add(g.group.node);}
    else if(moved){ids.clear();for(const n of s.drawings[s.key].nodes)if(n.x>=Math.min(g.point.x,p.x)&&n.x<=Math.max(g.point.x,p.x)&&n.y>=Math.min(g.point.y,p.y)&&n.y<=Math.max(g.point.y,p.y))ids.add(n.id);}
    else ids.clear();
    s.groupIds=[...ids];s.selected=null;refresh();
  }
  function groupOverlay(ctx,s,t,drag){
    if(!s.editorOpen||s.tool!=='Group')return;
    const nodes=groupNodes(s),g=drag?.group,xy=p=>({x:t.x+p.x*t.scale,y:t.y+p.y*t.scale});
    ctx.save();ctx.strokeStyle='#a56b0d';ctx.lineWidth=2;
    function outline(n,delta={x:0,y:0}){const p=xy({x:n.x+delta.x,y:n.y+delta.y}),box=E.nodeBounds(s.key,n),w=box.w*t.scale+8,h=box.h*t.scale+8;ctx.strokeRect(p.x-w/2,p.y-h/2,w,h);}
    for(const n of nodes)outline(n);
    if(g?.move){const delta=groupDelta(s,drag,g.end);if(delta.x||delta.y){ctx.setLineDash([5,4]);for(const n of nodes)outline(n,delta);}}
    else if(g&&!g.node){const a=xy(drag.point),b=xy(g.end);ctx.setLineDash([5,3]);ctx.fillStyle='rgba(190,132,35,.10)';ctx.fillRect(a.x,a.y,b.x-a.x,b.y-a.y);ctx.strokeRect(a.x,a.y,b.x-a.x,b.y-a.y);}
    ctx.restore();
  }
  function groupArrangement(s,kind){
    const nodes=groupNodes(s),horizontal=['left','right','centreX','spaceX'].includes(kind),axis=horizontal?'x':'y',lo=horizontal?85:45,hi=horizontal?915:555;
    if(nodes.length<(kind.startsWith('space')?3:2))throw Error('Select '+(kind.startsWith('space')?'three':'two')+' or more devices.');
    const result=new Map();
    if(kind.startsWith('space')){
      const sorted=[...nodes].sort((a,b)=>a[axis]-b[axis]||a.id.localeCompare(b.id)),first=sorted[0][axis],last=sorted.at(-1)[axis];
      sorted.forEach((n,i)=>result.set(n.id,{[axis]:first+(last-first)*i/(sorted.length-1)}));
    }else{
      const offset=n=>{const b=E.nodeBounds(s.key,n),half=(horizontal?b.w:b.h)/2;return ['left','top'].includes(kind)?-half:['right','bottom'].includes(kind)?half:0;};
      const edges=nodes.map(n=>n[axis]+offset(n)),target=['left','top'].includes(kind)?Math.min(...edges):['right','bottom'].includes(kind)?Math.max(...edges):edges.reduce((a,b)=>a+b,0)/edges.length;
      const aligned=clamp(target,Math.max(...nodes.map(n=>lo+offset(n))),Math.min(...nodes.map(n=>hi+offset(n))));
      nodes.forEach(n=>result.set(n.id,{[axis]:aligned-offset(n)}));
    }
    return result;
  }
  function syncGroup(host,s){
    const row=one(host,'#sp-ux-selected'),actions=one(row,'.sp-ux-group-actions');if(!actions)return;
    const active=s.editorOpen&&s.tool==='Group';actions.hidden=!active;
    if(!active){s.groupIds=[];return;}
    s.groupIds=groupNodes(s).map(n=>n.id);s.selected=null;row.hidden=false;one(row,'.sp-ux-selection-actions').hidden=true;one(row,'.sp-ux-placement-actions').hidden=true;
    const label=one(row,'.sp-ux-selected-label');label.textContent=s.groupIds.length?s.groupIds.length+' devices selected · drag to move':'Tap devices or drag a selection box';label.title=label.textContent;
    one(host,'#sp-tool-hint').textContent='Group select — tap to toggle, drag empty space to box-select, drag a selected device to move the group.';
    one(actions,'#sp-group-review').textContent=s.groupIds.length?'Arrange ('+s.groupIds.length+')':'Choose devices';
    one(actions,'#sp-group-clear').disabled=!s.groupIds.length;
  }
  function setupGroup(host,s,callbacks,selected){
    const actions=make('div','sp-ux-selection-actions sp-ux-group-actions'),review=make('button','btn s','Choose devices'),clear=make('button','btn o s','Clear');
    actions.hidden=true;review.type=clear.type='button';review.id='sp-group-review';clear.id='sp-group-clear';actions.append(review,clear);selected.append(actions);
    const dialog=make('dialog','sp-workflow-dialog sp-group-dialog');dialog.id='sp-group-dialog';dialog.setAttribute('aria-labelledby','sp-group-title');
    dialog.innerHTML='<header class="sp-workflow-head"><h3 id="sp-group-title">Arrange devices</h3><button type="button" class="btn o s" id="sp-group-close" aria-label="Close device arrangement">×</button></header><p class="note">Select devices here or on the diagram. Align edges or centres, or space centres evenly. Connections, room geometry and equipment quantities stay unchanged.</p><div class="sp-group-checks" id="sp-group-devices" role="group" aria-label="Select devices"></div><div class="sp-workflow-actions"><button type="button" class="btn o s" id="sp-group-all">Select all</button><button type="button" class="btn o s" id="sp-group-none">Clear selection</button></div><div class="sp-group-arrange" role="group" aria-label="Arrange selected devices"></div><p id="sp-group-message" class="sp-workflow-message" role="status"></p><div class="sp-workflow-actions"><button type="button" class="btn" id="sp-group-done">Return to diagram</button></div>';
    one(host,'#sp-designer').after(dialog);const $=id=>one(dialog,'#sp-group-'+id),list=$('devices');
    const options=[['left','Align left'],['centreX','Align centres horizontally'],['right','Align right'],['top','Align top'],['centreY','Align centres vertically'],['bottom','Align bottom'],['spaceX','Space horizontally'],['spaceY','Space vertically']];
    const say=t=>$('message').textContent=t;
    function refresh(){
      const count=groupNodes(s).length;for(const b of all(dialog,'[data-sp-arrange]'))b.disabled=count<(b.dataset.spArrange.startsWith('space')?3:2);
      $('all').disabled=count===s.drawings[s.key].nodes.length;$('none').disabled=!count;say(count+' devices selected. Each arrangement can be undone.');syncGroup(host,s);
    }
    function render(){
      list.replaceChildren();for(const n of s.drawings[s.key].nodes){const l=make('label'),input=make('input');input.type='checkbox';input.checked=(s.groupIds||[]).includes(n.id);input.value=n.id;l.append(input,make('span','',n.label+' · '+n.type));list.append(l);
        input.addEventListener('change',()=>{const ids=new Set(s.groupIds||[]);if(input.checked)ids.add(n.id);else ids.delete(n.id);s.groupIds=[...ids];refresh();});}
      refresh();
    }
    for(const [kind,label] of options){const b=make('button','btn o s',label);b.type='button';b.dataset.spArrange=kind;one(dialog,'.sp-group-arrange').append(b);
      b.addEventListener('click',()=>{try{const changes=groupArrangement(s,kind);if(callbacks.commit(()=>{for(const n of groupNodes(s))Object.assign(n,changes.get(n.id));},label+' · '+changes.size+' devices.'))say(label+' applied. Undo is available in the editor.');}catch(e){say(e.message);}});}
    function dismiss(){closeDialog(dialog);callbacks.refresh();review.focus({preventScroll:true});}
    review.addEventListener('click',()=>{render();openDialog(dialog);$('close').focus({preventScroll:true});});
    clear.addEventListener('click',()=>{s.groupIds=[];callbacks.refresh();});
    $('all').addEventListener('click',()=>{s.groupIds=s.drawings[s.key].nodes.map(n=>n.id);render();});
    $('none').addEventListener('click',()=>{s.groupIds=[];render();});
    for(const id of ['close','done'])$(id).addEventListener('click',dismiss);dialog.addEventListener('cancel',ev=>{ev.preventDefault();dismiss();});
  }
  function setupBatch(host,s,callbacks,selected){
    const actions=make('div','sp-ux-selection-actions sp-ux-batch-actions'),review=make('button','btn s','Choose devices'),cancel=make('button','btn o s','Cancel');
    actions.hidden=true;review.type=cancel.type='button';review.id='sp-batch-review';cancel.id='sp-batch-cancel';actions.append(review,cancel);selected.append(actions);
    const dialog=make('dialog','sp-workflow-dialog sp-batch-dialog');dialog.id='sp-batch-dialog';dialog.setAttribute('aria-labelledby','sp-batch-title');
    dialog.innerHTML='<header class="sp-workflow-head"><div><h3 id="sp-batch-title">Review connections</h3><p class="note">Choose connection types before applying the batch.</p></div><button type="button" class="btn o s" id="sp-batch-close" aria-label="Close connection review">×</button></header><div class="sp-workflow-fields"><label><span>Source device</span><select id="sp-batch-source"></select></label><p id="sp-batch-source-anchor" class="note" hidden></p><div class="sp-batch-add"><label><span>Add destination</span><select id="sp-batch-destination"></select></label><button class="btn o s" type="button" id="sp-batch-add">Add</button></div><div class="sp-batch-add"><label><span>Default connection type</span><select id="sp-batch-default"></select></label><button class="btn o s" type="button" id="sp-batch-set-all">Apply to all</button></div></div><div id="sp-batch-targets" class="sp-batch-targets"></div><p class="note">Wired and fibre links can be used by the existing cable estimates. Wireless and VPN are logical associations, not physical cable runs.</p><p id="sp-batch-message" class="sp-workflow-message" role="status" aria-live="polite"></p><div class="sp-workflow-actions"><button class="btn o" type="button" id="sp-batch-more">Continue selecting</button><button class="btn" type="button" id="sp-batch-apply">Apply connections</button></div>';
    one(host,'#sp-designer').after(dialog);const $=id=>one(dialog,'#sp-batch-'+id),draft=()=>s.batch,drawing=()=>s.drawings[s.key],choices=new Map();let lastBatch=null;
    const option=(v,l)=>{const o=make('option','',l);o.value=v;return o;},typeOptions=()=>M.linkStyles.map(t=>option(t,batchTypeLabels[t]));
    $('default').append(...typeOptions());const say=t=>$('message').textContent=t;
    const dismiss=()=>{closeDialog(dialog);callbacks.refresh();review.focus({preventScroll:true});};
    function rowChoice(t){
      const d=drawing(),b=draft(),prev=choices.get(t.node),existing=batchExisting(d,b.source,t),signature=[b.source.node,b.source.port,t.port,existing?.i,existing?.ambiguous].join('|');
      if(prev?.signature===signature){t.previewStyle=prev.style;return prev;}
      const c={signature,action:existing?.ambiguous?'skip':existing?'update':'add',style:existing?.l?.style||$('default').value||'Cable',label:existing?.l?.label||''};choices.set(t.node,c);t.previewStyle=c.style;return c;
    }
    function render(){
      const b=draft(),d=drawing(),nodes=d.nodes,src=b.source?.node;
      $('source').replaceChildren(option('','Choose source…'),...nodes.map(n=>option(n.id,n.label)));$('source').value=src||'';$('source-anchor').hidden=!b.source?.port;$('source-anchor').textContent=b.source?.port?'Source anchor: '+b.source.port.toUpperCase():'';
      $('destination').replaceChildren(option('','Choose destination…'),...nodes.filter(n=>n.id!==src&&!b.targets.some(t=>t.node===n.id)).map(n=>option(n.id,n.label)));$('add').disabled=!src;
      const out=$('targets');out.replaceChildren();let applicable=0;
      for(const t of b.targets){
        const n=nodes.find(n=>n.id===t.node);if(!n)continue;
        const existing=batchExisting(d,b.source,t),c=rowChoice(t),row=make('article','sp-batch-target'),head=make('div','sp-batch-target-head'),title=make('strong','',n.label),remove=make('button','btn o s','Remove');remove.type='button';head.append(title,remove);row.append(head);
        const note=make('p','note',existing?.ambiguous?'Multiple existing links: choose exact anchors or skip.':(existing?'Existing connection · review before updating':'New connection')+(t.port?' · '+t.port.toUpperCase()+' anchor':''));row.append(note);
        const fields=make('div','sp-batch-fields'),label=(text,el)=>{const l=make('label');l.append(make('span','',text),el);return l;};
        const style=make('select');style.append(...typeOptions());style.value=c.style;const name=make('input');name.maxLength=40;name.value=c.label;name.placeholder='Optional';
        const action=make('select');action.append(option('skip','Skip'),...(!existing?.ambiguous?[option(existing?'update':'add',existing?'Update existing':'Add new')]:[]));action.value=c.action;
        const update=()=>{c.action=action.value;c.style=style.value;t.previewStyle=c.style;c.label=name.value;style.disabled=name.disabled=c.action==='skip';$('apply').disabled=!b.targets.some(x=>choices.get(x.node)?.action!=='skip');};
        style.addEventListener('change',update);name.addEventListener('input',update);action.addEventListener('change',update);style.disabled=name.disabled=c.action==='skip';if(c.action!=='skip')applicable++;
        fields.append(label('Action',action),label('Connection type',style),label('Label',name));row.append(fields);out.append(row);
        remove.addEventListener('click',()=>{b.targets=b.targets.filter(x=>x.node!==t.node);choices.delete(t.node);render();});
      }
      if(!b.targets.length)out.append(make('p','note','Select destinations on the canvas or add them above.'));
      $('apply').disabled=!applicable;$('set-all').disabled=!b.targets.length;
    }
    review.addEventListener('click',()=>{if(!draft())beginBatch(s);if(lastBatch!==draft()){choices.clear();$('default').value='Cable';lastBatch=draft();}for(const key of choices.keys())if(!draft().targets.some(t=>t.node===key))choices.delete(key);say('');render();openDialog(dialog);$('close').focus({preventScroll:true});});
    cancel.addEventListener('click',()=>one(host,'[data-sp-tool=Select]').click());
    $('close').addEventListener('click',dismiss);$('more').addEventListener('click',dismiss);dialog.addEventListener('cancel',ev=>{ev.preventDefault();dismiss();});
    $('source').addEventListener('change',()=>{const b=draft(),id=$('source').value;if(b.targets.length&&!root.confirm('Change the source and clear the selected destinations?')){$('source').value=b.source?.node||'';return;}b.source=id?{node:id,port:''}:null;b.targets=[];choices.clear();render();});
    $('add').addEventListener('click',()=>{const id=$('destination').value;if(id&&draft().source&&!draft().targets.some(t=>t.node===id)){draft().targets.push({node:id,port:''});render();}});
    $('set-all').addEventListener('click',()=>{for(const t of draft().targets){rowChoice(t).style=$('default').value;t.previewStyle=$('default').value;}render();});
    $('apply').addEventListener('click',()=>{
      try{const b=draft(),result=batchLinks(drawing(),b,choices);const msg=result.added+' added · '+result.updated+' updated · '+result.skipped+' unchanged/skipped.';
        if(callbacks.commit(()=>{drawing().links=result.links;s.batch=null;s.tool='Select';s.side='connections';s.linkPane='edit';s.linkIndex=-1;},msg)){choices.clear();closeDialog(dialog);one(host,'[data-sp-tool=Connect]').focus({preventScroll:true});}
      }catch(e){say(e.message);}
    });
  }
  root.SriRangaPlannerUX=Object.freeze({hint,toolGlyph,designReview,rememberPick,pickCandidates,objectBaseline,objectDetails,devicePosition,deviceGuides,snapFloor,openingStart,openingDrag,hostedSpec,adjustHosted,snapOverlay,groupBegin,groupFinish,groupOverlay,recoveryWork,projectHeader,unsaved,beginBatch,pickBatch,batchOverlay,syncBatch,requirements,reveal,requirementError,taskTabs,clearTaskUI,setupDesign,syncDesign,constructionPoint,prepareRoom,roomFeedback,clearSuggested,enhanceAdvanced,fitCamera,switchView,fitPending,suggestedPosition,hitShape,roomAt,floorHover,nodePosition,metricInspector,gestureHint,baseline,hasDraft});
})(globalThis);
