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
  function requirements(host){
    for(const p of all(host,'[data-sp-section]')){
      const key=p.dataset.spSection,grid=one(p,'.sp-fields'),context=one(p,'.sp-context'),note=one(p,':scope > .note');
      if(note)note.textContent=prompts[key];else one(p,'h4').after(make('p','note sp-ux-intro',prompts[key]));
      const fields=all(grid,':scope > label').map(l=>one(l,'[name]').name);
      assumptions(grid,fields.filter(k=>!essentials[key].includes(k)),'Review sizing assumptions');
      if(context){const d=details('Project notes & room names (optional)','sp-ux-details');context.before(d);d.append(make('p','note','Room names generate proposed spaces, not a surveyed floor. Add context if it helps describe your project.'),context);grid.after(d);}
      if(key==='site'){const dimensions=make('p','sp-ux-dimension note');grid.after(dimensions);
        const update=()=>{const a=Number(one(grid,'[name=area]').value),w=Number(one(grid,'[name=width]').value),depth=a/w;dimensions.textContent=Number.isFinite(depth)&&w>0&&a>0?'Proposed floor: '+w+' m × '+depth.toFixed(2)+' m. '+(depth<3||depth>250?'Adjust the area or width to keep depth within 3–250 m.':'Confirm these dimensions on site.'):'Enter actual area and width to estimate the floor depth.';};
        grid.addEventListener('input',update);grid.addEventListener('change',update);update();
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
    const guide=make('p','sp-ux-task-guide');nav.after(guide);
    nav.replaceChildren();
    for(const [id,name] of clusters.flatMap(c=>c[1])){const b=make('button','',name);b.type='button';b.id='sp-eng-tab-'+id;b.dataset.engTask=id;b.setAttribute('role','tab');b.setAttribute('aria-controls','sp-eng-panel-'+id);nav.append(b);}
    const choose=(id,focus=false)=>{const index=byId(id);if(index<0)return;s.engineeringTasks[key]=id;mobile.value=id;
      all(group,'button').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.uxGroup===index)));
      all(nav,'button').forEach(b=>{const active=b.dataset.engTask===id;b.hidden=byId(b.dataset.engTask)!==index;b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;if(active&&focus)b.focus({preventScroll:true});});
      guide.textContent=(key==='systems'&&id==='routing'?'Assign each VLAN to its intended L3 gateway and review modeled attachment paths.':guidance[id]||'Review the current project settings before applying changes.');
      onSelect(id);
    };
    all(nav,'button').forEach(b=>b.addEventListener('click',()=>choose(b.dataset.engTask)));
    all(group,'button').forEach(b=>b.addEventListener('click',()=>{const list=clusters[+b.dataset.uxGroup][1];choose(list.some(t=>t[0]===s.engineeringTasks[key])?s.engineeringTasks[key]:list[0][0]);}));
    mobile.onchange=()=>choose(mobile.value);
    nav.onkeydown=ev=>{if(!['ArrowRight','ArrowLeft','ArrowUp','ArrowDown','Home','End'].includes(ev.key))return;ev.preventDefault();const list=clusters[byId(s.engineeringTasks[key])][1],i=list.findIndex(t=>t[0]===s.engineeringTasks[key]),n=ev.key==='Home'?0:ev.key==='End'?list.length-1:(i+(['ArrowRight','ArrowDown'].includes(ev.key)?1:-1)+list.length)%list.length;choose(list[n][0],true);};
    choose(tasks.some(t=>t[0]===s.engineeringTasks[key])?s.engineeringTasks[key]:tasks[0][0]);
  }
  function clearTaskUI($){const nav=$('#sp-eng-task-nav');for(const e of all(nav.parentElement,':scope > .sp-ux-task-group,:scope > .sp-ux-task-guide'))e.remove();}
  function setupDesign(host){
    const toolbar=one(host,'.sp-toolbar'),extra=details('More tools','sp-ux-more-tools'),items=make('div','sp-ux-more-items');
    extra.append(items);const secondary=['Rectangle','Furniture','Dimension','Passage','Obstacle','Line','Text'];
    for(const name of secondary)items.append(one(toolbar,'[data-sp-tool="'+name+'"]'));
    const navigation=one(toolbar,'.sp-floor-aids');navigation.before(extra);
    const context=make('div','sp-ux-floor-context');context.id='sp-floor-context';context.hidden=true;
    const info=make('p','sp-ux-floor-info'),actions=make('label','sp-ux-floor-actions'),caption=make('span','','Floor actions'),select=doc.createElement('select');
    select.id='sp-floor-actions';select.setAttribute('aria-label','Open floor planning task');for(const [v,label] of [['','Choose a task…'],['floor/rooms','Room dimensions'],['reference/image','Import blueprint'],['reference/cad','Import CAD'],['engineering/wireless','Review Wi-Fi'],['engineering/routing','Review cable routes'],['building/storeys','Add building storeys']]){const o=make('option','',label);o.value=v;select.append(o);}
    actions.append(caption,select);context.append(info,actions);one(host,'.sp-board-top').after(context);
    select.addEventListener('change',()=>{const [category,task]=select.value.split('/');select.value='';if(!category)return;one(host,'#sp-engineering-workspace').click();const b=one(host,'[data-sp-side="'+category+'"]');b?.click();one(host,'#sp-eng-tab-'+task)?.click();one(host,'#sp-advanced-workspace').scrollIntoView?.({block:'start',behavior:'instant'});});
  }
  function syncDesign(host,s){
    const extra=one(host,'.sp-ux-more-tools'),context=one(host,'#sp-floor-context');if(!extra)return;
    const buttons=all(extra,'[data-sp-tool]');extra.hidden=buttons.every(b=>b.hidden);if(buttons.some(b=>!b.hidden&&b.dataset.spTool===s.tool))extra.open=true;
    for(const cluster of all(host,'.sp-toolbar > .sp-tool-cluster'))if(!cluster.classList.contains('sp-floor-aids')&&!cluster.classList.contains('sp-history-tools'))cluster.hidden=all(cluster,'button').every(b=>b.hidden);
    context.hidden=s.key!=='visual'||!s.editorOpen;
    if(!context.hidden){const d=s.drawings.visual,r=s.plan.r;one(context,'.sp-ux-floor-info').textContent=(d.scaled?r.width+' × '+(r.area/r.width).toFixed(2)+' m · '+d.shapes.filter(x=>x.type==='Room'||x.type==='Rectangle'&&x.roomUse).length+' spaces · proposed layout':'Unscaled concept · set metre scale before measuring');}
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
    for(const [id,remove] of [['sp-opt-form','sp-opt-remove'],['sp-stp-form','sp-stp-remove'],['sp-route-gateway-form','sp-route-gateway-remove']]){
      const form=one(el,'#'+id),removeButton=one(el,'#'+remove);if(!form||!removeButton)continue;
      const result=one(form.parentElement,':scope > .sp-network-results');if(!result||!result.children.length)continue;
      const d=details('Edit saved review settings','sp-ux-details sp-ux-saved-edit');form.before(result,d);d.append(form,removeButton);
    }
    // Reveal invalid controls before native validation attempts to focus them.
    if(!el.dataset.uxBound){el.dataset.uxBound='1';
      el.addEventListener('invalid',ev=>{const target=ev.target,panel=target.closest('[data-eng-panel]');if(panel?.hidden)one(host,'#sp-eng-tab-'+panel.dataset.engPanel)?.click();reveal(target);},true);
      el.addEventListener('submit',ev=>{const form=ev.target,others=all(el,'form[data-sp-baseline]').some(f=>f!==form&&signature(f)!==f.dataset.spBaseline);
        if(others&&!root.confirm('Applying these settings rebuilds the engineering review and discards other unapplied form edits. Continue?')){ev.preventDefault();ev.stopImmediatePropagation();}},true);
    }
  }
  root.SriRangaPlannerUX=Object.freeze({requirements,reveal,requirementError,taskTabs,clearTaskUI,setupDesign,syncDesign,enhanceAdvanced});
})(globalThis);
