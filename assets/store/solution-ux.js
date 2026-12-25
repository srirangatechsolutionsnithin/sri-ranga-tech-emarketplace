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
    const choose=(id,focus=false)=>{const index=byId(id);if(index<0)return;s.engineeringTasks[key]=id;mobile.value=id;
      all(group,'button').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.uxGroup===index)));
      all(nav,'button').forEach(b=>{const active=b.dataset.engTask===id;b.hidden=byId(b.dataset.engTask)!==index;b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;if(active&&focus)b.focus({preventScroll:true});});
      guidetext.textContent=(key==='systems'&&id==='routing'?'Assign each VLAN to its intended L3 gateway and review modeled attachment paths.':guidance[id]||'Review the current project settings before applying changes.');
      nextAction=nextTask(s,id);next.hidden=!nextAction;next.textContent=nextAction?.label||'';onSelect(id);
    };
    all(nav,'button').forEach(b=>b.addEventListener('click',()=>choose(b.dataset.engTask)));
    all(group,'button').forEach(b=>b.addEventListener('click',()=>{const list=clusters[+b.dataset.uxGroup][1];choose(list.some(t=>t[0]===s.engineeringTasks[key])?s.engineeringTasks[key]:list[0][0]);}));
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
    if(!p||!s.editorOpen||s.key!=='visual'||!s.drawings.visual.scaled||s.tool!=='Select'){card.hidden=true;return;}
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
  function constructionPoint(s,p){
    if(!s.roomPreset)return true;const f=M.floorGeometry(s.plan);
    return p.x>=f.x-1e-6&&p.x<=f.x+f.w+1e-6&&p.y>=f.y-1e-6&&p.y<=f.y+f.h+1e-6;
  }
  function prepareRoom(s,sh,tap,id){
    const preset=s.roomPreset;if(!preset||s.key!=='visual'||sh.type!=='Room')return [];
    const d=s.drawings.visual,f=M.floorGeometry(s.plan),[use,label,w,h]=preset.room;
    let [x,y,X,Y]=roomBounds(sh);
    if(tap){
      if(w>f.width||h>f.depth)throw Error('This starting size is larger than the floor. Drag a smaller room or select another room.');
      x=Math.max(f.x,Math.min(x,f.x+f.w-w*f.scale));y=Math.max(f.y,Math.min(y,f.y+f.h-h*f.scale));X=x+w*f.scale;Y=y+h*f.scale;
    }
    const geometry=M.measuredRoom(s.plan,{left:Math.max(0,(x-f.x)/f.scale),top:Math.max(0,(y-f.y)/f.scale),width:(X-x)/f.scale,depth:(Y-y)/f.scale});
    if(X-x<1||Y-y<1)throw Error('Drag a room with a positive width and depth.');
    // Prevent accidental overlapping of real rooms, including generated rectangles.
    const overlap=(d.shapes||[]).find(r=>{if(r.type!=='Room'&&!(r.type==='Rectangle'&&r.roomUse))return false;const [a,b,A,B]=roomBounds(r);return Math.min(X,A)-Math.max(x,a)>1e-5&&Math.min(Y,B)-Math.max(y,b)>1e-5;});
    if(overlap)throw Error('Room overlaps '+(overlap.label||'another space')+'. Choose free space or clear the suggested layout first.');
    Object.assign(sh,geometry,{label,roomUse:use});
    const walls=[];
    if(preset.walls){
      const eps=1e-5;
      // Subtract all coincident wall coverage, including partially shared edges.
      // Draft partitions are proposed (excluded from confirmed-wall routing by default).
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
    if((d.shapes||[]).length+1+walls.length>M.shapeLimit)throw Error('This room and its walls exceed the floor drawing limit. Remove unused drawings first.');
    return walls;
  }
  const paletteBindings=new WeakMap();
  function floatingPalette(toolbar,panel,items,signal,closePeers){
    const trigger=one(panel,'summary');let pinned=false,timer=0,hover=false;
    panel.classList.add('sp-ux-floating');items.classList.add('sp-ux-float-panel');
    function close(focus=false){root.clearTimeout(timer);pinned=false;panel.open=false;trigger.setAttribute('aria-expanded','false');if(focus)trigger.focus({preventScroll:true});}
    function open(){root.clearTimeout(timer);if(panel.hidden||panel.open)return;closePeers(panel);panel.open=true;trigger.setAttribute('aria-expanded','true');panel.dataset.placement='above';delete panel.dataset.height;
      const header=doc.querySelector('header'),top=Math.max(0,header?.getBoundingClientRect().bottom||0)+8;
      const rect=items.getBoundingClientRect(),above=rect.bottom-top;
      if(rect.height>above){
        panel.dataset.placement='below';const below=root.innerHeight-8-items.getBoundingClientRect().top;
        if(rect.height>below){const available=Math.max(above,below);panel.dataset.placement=above>=below?'above':'below';
          if(available>=80)panel.dataset.height=String(Math.floor(Math.min(600,available)/40)*40);
          else panel.dataset.placement='floating';
        }
      }
    }
    function away(){root.clearTimeout(timer);if(!pinned)timer=root.setTimeout(()=>close(),240);}
    for(const el of [trigger,items]){
      el.addEventListener('pointerenter',ev=>{if(ev.pointerType==='mouse'){hover=true;open();}},{signal});
      el.addEventListener('pointerleave',ev=>{if(ev.pointerType==='mouse'&&!panel.contains(ev.relatedTarget)){hover=false;away();}},{signal});
    }
    trigger.setAttribute('aria-expanded','false');
    trigger.addEventListener('click',ev=>{ev.preventDefault();if(panel.open&&pinned)close();else{pinned=ev.detail===0||!hover;open();}},{signal});
    panel.addEventListener('keydown',ev=>{if(ev.key==='Escape'&&panel.open){ev.stopPropagation();close(true);}},{signal});
    panel.addEventListener('focusout',ev=>{if(ev.relatedTarget&&!panel.contains(ev.relatedTarget))close();},{signal});
    doc.addEventListener('pointerdown',ev=>{if(!panel.contains(ev.target))close();},{signal});root.addEventListener('resize',()=>close(),{signal});
    panel.addEventListener('toggle',()=>{if(!panel.open)trigger.setAttribute('aria-expanded','false');},{signal});
    return {close,open};
  }
  function setupConstruction(host,s,toolbar,extra,items,callbacks){
    paletteBindings.get(host)?.abort();const controller=new root.AbortController();paletteBindings.set(host,controller);const signal=controller.signal;
    const build=details('Build floor','sp-ux-build'),body=make('div','sp-ux-build-items'),heading=make('strong','','Place a room'),intro=make('p','note','Choose a room, then tap the plan to place it or drag to size.');
    const panelHead=make('div','sp-ux-palette-head'),dismiss=make('button','btn o s','×');dismiss.type='button';dismiss.setAttribute('aria-label','Close build floor palette');panelHead.append(heading,dismiss);build.append(body);body.append(panelHead,intro);
    build.hidden=true;extra.after(build);
    const grid=make('div','sp-ux-room-presets'),walls=make('label','sp-ux-wall-choice'),checkbox=doc.createElement('input');checkbox.type='checkbox';checkbox.id='sp-build-walls';
    walls.append(checkbox,make('span','','Add draft perimeter walls (120 mm, 3 m high)'));body.append(walls,grid);
    const clear=make('button','btn o s sp-ux-clear-suggested','Clear suggested floor');clear.type='button';clear.id='sp-clear-suggested';body.append(clear,make('p','note','Starting dimensions and draft walls are editable assumptions. Add openings and verify measurements before installation.'));
    let moreMenu,buildMenu;
    const closePeers=panel=>{if(panel!==extra)moreMenu?.close();if(panel!==build)buildMenu?.close();};
    moreMenu=floatingPalette(toolbar,extra,items,signal,closePeers);buildMenu=floatingPalette(toolbar,build,body,signal,closePeers);dismiss.addEventListener('click',()=>buildMenu.close(true),{signal});
    items.addEventListener('click',ev=>{if(ev.target.closest('[data-sp-tool]'))moreMenu.close(true);},{signal});
    for(const room of roomPresets){
      const btn=make('button','sp-ux-room-preset');btn.type='button';btn.dataset.spRoom=room[0];btn.append(make('span','',room[1]),make('small','',room[2]+' × '+room[3]+' m'));
      btn.addEventListener('click',()=>{const tool=one(toolbar,'[data-sp-tool=Room]');tool.click();s.roomPreset={room,walls:checkbox.checked};callbacks.refresh();buildMenu.close(true);},{signal});grid.append(btn);
    }
    clear.addEventListener('click',()=>{
      if(!suggestedGeometry(s.drawings.visual).length)return;
      if(!root.confirm('Clear the remaining generated floor rooms, partitions, openings and furniture? Changes to still-suggested objects may be removed. Your custom drawings, imports, devices, links and saved storeys stay. You can undo.'))return;
      buildMenu.close(true);callbacks.clear();
    },{signal});
  }
  function setupDesign(host,s,callbacks){
    const toolbar=one(host,'.sp-toolbar'),extra=details('More tools','sp-ux-more-tools'),items=make('div','sp-ux-more-items');
    extra.append(items);const secondary=['Rectangle','Furniture','Dimension','Passage','Obstacle','Line','Text'];
    for(const name of secondary)items.append(one(toolbar,'[data-sp-tool="'+name+'"]'));
    const navigation=one(toolbar,'.sp-floor-aids');navigation.before(extra);setupConstruction(host,s,toolbar,extra,items,callbacks);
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
    const label=make('p','sp-ux-selected-label'),buttons=make('div','sp-ux-selection-actions'),focus=make('button','btn o s','Focus'),props=make('button','btn o s','Properties');
    focus.type=props.type='button';focus.setAttribute('aria-label','Focus selected object on floor');props.setAttribute('aria-label','Open selected object properties');buttons.append(focus,props);selected.append(label,buttons);context.after(selected);
    focus.addEventListener('click',()=>callbacks.focusSelection());props.addEventListener('click',()=>{one(host,'[data-sp-side=inspector]').click();one(host,'#sp-editor').scrollIntoView?.({block:'nearest',behavior:'instant'});one(host,'#sp-object')?.focus({preventScroll:true});});
    const live=make('p','sp-ux-gesture');live.id='sp-ux-gesture';live.hidden=true;
    const hover=make('div','sp-ux-floor-hover');hover.id='sp-floor-hover';hover.hidden=true;hover.setAttribute('aria-hidden','true');hover.append(make('strong'),make('span'));one(host,'#sp-diagram').append(live,hover);
    const back=make('button','btn o s sp-ux-board-return','Back to diagram');back.type='button';one(host,'#sp-edit-controls').before(back);back.addEventListener('click',()=>{one(host,'#sp-diagram').scrollIntoView?.({block:'center',behavior:'instant'});one(host,'#sp-diagram').focus({preventScroll:true});});
    const draft=make('p','sp-ux-draft');draft.id='sp-ux-draft';draft.hidden=true;draft.setAttribute('role','status');one(host,'#sp-eng-status').after(draft);
  }
  function syncDesign(host,s){
    const extra=one(host,'.sp-ux-more-tools'),context=one(host,'#sp-floor-context');if(!extra)return;
    const buttons=all(extra,'[data-sp-tool]'),active=buttons.find(b=>!b.hidden&&b.dataset.spTool===s.tool);extra.hidden=buttons.every(b=>b.hidden);extra.dataset.active=String(!!active);one(extra,'summary').title=active?'More tools · '+s.tool+' active':'More tools';
    const build=one(host,'.sp-ux-build');build.hidden=s.key!=='visual'||!s.drawings.visual.scaled;
    if(!s.editorOpen||build.hidden||s.tool!=='Room')s.roomPreset=null;
    if(build.hidden||!s.editorOpen||one(host,'#sp-advanced-workspace').hidden===false){build.open=false;extra.open=false;}
    build.dataset.active=String(!!s.roomPreset);one(build,'summary').title=s.roomPreset?'Building '+s.roomPreset.room[1]:'Build floor visually';
    one(build,'#sp-clear-suggested').disabled=!suggestedGeometry(s.drawings.visual).length;
    if(s.roomPreset){const [,label,w,h]=s.roomPreset.room;one(host,'#sp-tool-hint').textContent=label+' — Tap to place '+w+' × '+h+' m; drag to size. Select any other tool to cancel.'+(s.roomPreset.walls?' Draft walls enabled.':'');}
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
    if(!context.hidden){const d=s.drawings.visual,r=s.plan.r;one(context,'.sp-ux-floor-info').textContent=(d.scaled?r.width+' × '+(r.area/r.width).toFixed(2)+' m · '+(d.shapes||[]).filter(x=>x.type==='Room'||x.type==='Rectangle'&&x.roomUse).length+' spaces · '+((d.shapes||[]).some(generated)?'proposed layout':'custom layout'):'Unscaled concept · set metre scale before measuring');}
    const selected=one(host,'#sp-ux-selected'),item=selection(s),fit=one(host,'#sp-fit');selected.hidden=context.hidden;const selectionActions=one(selected,'.sp-ux-selection-actions');selectionActions.classList.toggle('sp-ux-no-selection',!item);for(const btn of all(selectionActions,'button'))btn.disabled=!item;
    const fitLabel=s.key==='visual'&&s.drawings.visual.scaled?'Fit floor plan':'Fit diagram';fit.title=fitLabel;fit.dataset.tooltip=fitLabel;fit.setAttribute('aria-label',fitLabel);
    if(!selected.hidden&&item){const f=s.drawings.visual.scaled?M.floorGeometry(s.plan):null;let size='';if(f){if('x' in item)size=' · '+((item.x-f.x)/f.scale).toFixed(2)+' m left / '+((item.y-f.y)/f.scale).toFixed(2)+' m top';else if(Number.isFinite(item.x1)){const x=Math.abs(item.x2-item.x1)/f.scale,y=Math.abs(item.y2-item.y1)/f.scale;size=' · '+(['Room','Rectangle','Obstacle','Furniture'].includes(item.type)?x.toFixed(2)+' × '+y.toFixed(2)+' m':Math.hypot(x,y).toFixed(2)+' m');}}
      const text=(item.label&&item.label!==item.type?item.label+' · '+item.type:item.type)+size;const caption=one(selected,'.sp-ux-selected-label');caption.textContent=text;caption.title=text;
    }else{const caption=one(selected,'.sp-ux-selected-label');caption.textContent='Select a device or drawing for its details.';caption.title='';}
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
  root.SriRangaPlannerUX=Object.freeze({requirements,reveal,requirementError,taskTabs,clearTaskUI,setupDesign,syncDesign,constructionPoint,prepareRoom,clearSuggested,enhanceAdvanced,fitCamera,switchView,fitPending,suggestedPosition,hitShape,roomAt,floorHover,nodePosition,metricInspector,gestureHint,baseline,hasDraft});
})(globalThis);
