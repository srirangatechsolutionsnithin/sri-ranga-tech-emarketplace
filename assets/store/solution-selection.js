/* Editor-only group selection and reviewed connection drafts. All drawing
   changes still pass through the workspace's existing validation/history. */
(function(root){
  'use strict';
  function create({M,E,one,all,make,clamp,openDialog,closeDialog,toolGlyph}){
    // Search matches every word across display name, device type and identifier.
    // Disambiguate identical labels without renaming equipment in the model.
    const matchesDevice=(n,query)=>query.trim().toLowerCase().split(/\s+/).every(q=>[n.label,n.type,n.id].join(' ').toLowerCase().includes(q));
    const deviceDetail=(n,nodes)=>n.type+(nodes.some(x=>x.id!==n.id&&x.label===n.label)?' · '+n.id:'');
    const deviceCaption=(n,nodes)=>n.label+' · '+deviceDetail(n,nodes);
    // Multi-link drafts are editor state, never part of the exported drawings.
    function beginBatch(s){
      const node=s.drawings[s.key].nodes.find(n=>n.id===s.selected);
      s.batch={source:node?{node:node.id,port:''}:null,targets:[]};
    }
    // For a selected group, retain its explicit membership across source
    // changes. The source can be a member or another device on the same board.
    function chooseSource(b,source){
      b.source=source?{...source}:null;
      b.targets=source?(b.members||[]).filter(id=>id!==source.node).map(node=>({node,port:''})):[];
    }
    function addTarget(b,target){
      if(!b.source||!target||target.node===b.source.node)return;
      const old=b.targets.find(t=>t.node===target.node);
      if(old){if(target.port)old.port=target.port;}else b.targets.push({...target});
      if(b.members&&!b.members.includes(target.node))b.members.push(target.node);
    }
    function removeTarget(b,id){
      b.targets=b.targets.filter(t=>t.node!==id);
      if(b.members)b.members=b.members.filter(v=>v!==id);
    }
    function pickBatch(s,start,end,dragged=false){
      if(!s.batch)beginBatch(s);const b=s.batch;
      if(!start)return false;
      if(dragged){
        // A drag adds or refines one destination; it never toggles a selected
        // destination off, changes the hub silently, or commits a link.
        if(!end||end.node===start.node)return false;
        if(!b.source)chooseSource(b,start);
        if(b.source.node===start.node){if(start.port)b.source={...start};addTarget(b,end);return true;}
        if(b.source.node===end.node){if(end.port)b.source={...end};addTarget(b,start);return true;}
        return false;
      }
      if(!b.source){chooseSource(b,start);return true;}
      if(b.source.node===start.node){if(start.port)b.source={...start};return true;}
      if(b.targets.some(t=>t.node===start.node))removeTarget(b,start.node);else addTarget(b,start);
      return true;
    }
    const batchTypeLabels={Cable:'Wired',Fibre:'Fibre optic',Wireless:'Wireless',VPN:'VPN tunnel'};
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
          // A generated link without a style is already wired. Do not
          // materialize the default merely by reviewing an unchanged link.
          const next={...l,label:c.label};
          if(c.style!==(l.style||'Cable'))next.style=c.style;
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
    function batchOverlay(ctx,s,t,drag){
      const b=s.batch;if(!s.editorOpen||s.tool!=='Connect'||!b)return;
      const d=s.drawings[s.key],node=id=>d.nodes.find(n=>n.id===id),source=node(b.source?.node);
      const xy=(n,p)=>{const q=p?E.nodePort(s.key,n,p):n;return {x:t.x+q.x*t.scale,y:t.y+q.y*t.scale};};
      ctx.save();ctx.strokeStyle='#b77c16';ctx.lineWidth=2.2;ctx.setLineDash([5,4]);
      if(source){const a=xy(source,b.source.port);
        for(const target of b.targets){if(target.previewSkip)continue;const n=node(target.node);if(!n)continue;const z=xy(n,target.port);ctx.strokeStyle={Cable:'#b77c16',Fibre:'#397b9b',Wireless:'#53754e',VPN:'#81528c'}[target.previewStyle]||'#b77c16';ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(z.x,z.y);ctx.stroke();}
      }
      // Draw the live rubber-band in the viewport only. It is never exported
      // and never creates a connection until the reviewed batch is applied.
      const moving=drag?.batchMoved&&drag.batch&&node(drag.batch.node),hover=drag?.batchHover&&node(drag.batchHover.node);
      const valid=moving&&hover&&moving.id!==hover.id&&(!source||source.id===moving.id||source.id===hover.id);
      if(moving&&drag.batchPoint){const a=xy(moving,drag.batch.port),z=valid?xy(hover,drag.batchHover.port):xy(drag.batchPoint,'');
        ctx.strokeStyle=valid?'#37846a':'#b77c16';ctx.lineWidth=2.5;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(z.x,z.y);ctx.stroke();
      }
      ctx.setLineDash([]);
      const ids=new Set(source?[source.id,...b.targets.map(x=>x.node)]:(b.members||[]));
      if(moving)ids.add(moving.id);if(valid)ids.add(hover.id);
      for(const id of ids){const n=node(id);if(!n)continue;const p=xy(n,''),box=E.nodeBounds(s.key,n),w=box.w*t.scale+8,h=box.h*t.scale+8;ctx.strokeStyle=id===source?.id||id===moving?.id?'#b77c16':'#37846a';ctx.lineWidth=2.2;ctx.strokeRect(p.x-w/2,p.y-h/2,w,h);}
      ctx.restore();
    }
    function syncBatch(host,s){
      const row=one(host,'#sp-ux-selected'),actions=one(row,'.sp-ux-batch-actions');if(!actions)return;
      const active=s.editorOpen&&s.tool==='Connect';actions.hidden=!active;if(!active)return;
      if(!s.batch)beginBatch(s);row.hidden=false;one(row,'.sp-ux-selection-actions').hidden=true;one(row,'.sp-ux-placement-actions').hidden=true;
      const b=s.batch,d=s.drawings[s.key],src=d.nodes.find(n=>n.id===b.source?.node),label=one(row,'.sp-ux-selected-label');
      label.textContent=src?src.label+' → '+b.targets.length+' selected':b.members?b.members.length+' selected · choose a source':'Tap or drag from a source device.';label.title=label.textContent;
      one(actions,'#sp-batch-review').textContent=b.targets.length?'Review ('+b.targets.length+')':b.members?'Choose source':'Choose devices';
      one(host,'#sp-tool-hint').textContent='Connect — tap to toggle destinations or drag from the source to add; review before applying.';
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
      one(host,'#sp-tool-hint').textContent='Group select — tap to toggle, box-select, move the group or link selected devices.';
      const arrange=one(actions,'#sp-group-review'),link=one(actions,'#sp-group-link'),count=s.groupIds.length;
      one(arrange,'.sp-group-caption').textContent=count?'Arrange ('+count+')':'Choose devices';arrange.title=arrange.getAttribute('aria-label')||'Arrange devices';
      one(link,'.sp-group-caption').textContent=count>1?'Link ('+count+')':'Link';link.disabled=count<2;link.title=count>1?'Link '+count+' selected devices':'Select at least two devices';link.setAttribute('aria-label',link.title);
      one(actions,'#sp-group-clear').disabled=!count;
    }
    function setupGroup(host,s,callbacks,selected){
      const actions=make('div','sp-ux-selection-actions sp-ux-group-actions'),review=make('button','btn o s'),link=make('button','btn s'),clear=make('button','btn o s');
      actions.hidden=true;review.type=link.type=clear.type='button';review.id='sp-group-review';link.id='sp-group-link';clear.id='sp-group-clear';
      review.innerHTML=toolGlyph('Group')+'<span class="sp-group-caption">Choose devices</span>';link.innerHTML=toolGlyph('Connect')+'<span class="sp-group-caption">Link</span>';clear.innerHTML='<span aria-hidden="true" class="sp-group-clear-glyph">×</span><span class="sp-group-caption">Clear</span>';
      review.setAttribute('aria-label','Choose or arrange devices');clear.setAttribute('aria-label','Clear device selection');clear.title='Clear device selection';actions.append(review,link,clear);selected.append(actions);
      const dialog=make('dialog','sp-workflow-dialog sp-group-dialog');dialog.id='sp-group-dialog';dialog.setAttribute('aria-labelledby','sp-group-title');
      dialog.innerHTML='<header class="sp-workflow-head"><h3 id="sp-group-title">Arrange devices</h3><button type="button" class="btn o s" id="sp-group-close" aria-label="Close device arrangement">×</button></header><p class="note">Select devices here or on the diagram. Align edges or centres, or space centres evenly. Connections, room geometry and equipment quantities stay unchanged.</p><div class="sp-selection-filter"><label><span>Find devices</span><input type="search" id="sp-group-search" aria-controls="sp-group-devices" placeholder="Name or device type" autocomplete="off"></label><label class="sp-selection-toggle"><input type="checkbox" id="sp-group-only"><span>Selected only</span></label></div><div id="sp-group-count" class="sp-selection-count" role="status"></div><div class="sp-group-checks" id="sp-group-devices" role="group" aria-label="Select devices"></div><div class="sp-workflow-actions"><button type="button" class="btn o s" id="sp-group-all">Select all</button><button type="button" class="btn o s" id="sp-group-none">Clear selection</button></div><div class="sp-group-arrange" role="group" aria-label="Arrange selected devices"></div><p id="sp-group-message" class="sp-workflow-message" role="status"></p><div class="sp-workflow-actions"><button type="button" class="btn o" id="sp-group-done">Return to diagram</button><button type="button" class="btn" id="sp-group-link-review">Link selected devices</button></div>';
      one(host,'#sp-designer').after(dialog);const $=id=>one(dialog,'#sp-group-'+id),list=$('devices');
      const options=[['left','Align left'],['centreX','Align centres horizontally'],['right','Align right'],['top','Align top'],['centreY','Align centres vertically'],['bottom','Align bottom'],['spaceX','Space horizontally'],['spaceY','Space vertically']];
      const say=t=>$('message').textContent=t;
      const visibleNodes=()=>s.drawings[s.key].nodes.filter(n=>matchesDevice(n,$('search').value)&&(!$('only').checked||(s.groupIds||[]).includes(n.id)));
      function refresh(){
        const count=groupNodes(s).length,shown=visibleNodes(),total=s.drawings[s.key].nodes.length;
        $('count').textContent=count+' selected · '+shown.length+' of '+total+' shown';
        $('all').textContent=$('search').value.trim()||$('only').checked?'Select shown':'Select all';for(const b of all(dialog,'[data-sp-arrange]'))b.disabled=count<(b.dataset.spArrange.startsWith('space')?3:2);
        $('all').disabled=shown.every(n=>(s.groupIds||[]).includes(n.id));$('none').disabled=!count;$('link-review').disabled=count<2;say(count+' devices selected. Each arrangement can be undone.');syncGroup(host,s);
      }
      function render(){
        const nodes=s.drawings[s.key].nodes,shown=visibleNodes();list.replaceChildren();
        for(const n of shown){const l=make('label'),input=make('input'),content=make('span','sp-selection-device');input.type='checkbox';input.checked=(s.groupIds||[]).includes(n.id);input.value=n.id;content.append(make('strong','',n.label),make('small','',deviceDetail(n,nodes)));l.append(input,content);list.append(l);
          input.addEventListener('change',()=>{const ids=new Set(s.groupIds||[]);if(input.checked)ids.add(n.id);else ids.delete(n.id);s.groupIds=[...ids];if($('only').checked&&!input.checked){render();(list.querySelector('input')||$('search')).focus({preventScroll:true});}else refresh();});}
        if(!shown.length)list.append(make('p','note sp-selection-empty',nodes.length?'No matching devices. Change the filters to see more.':'No devices on this diagram.'));
        refresh();
      }
      for(const [kind,label] of options){const b=make('button','btn o s',label);b.type='button';b.dataset.spArrange=kind;one(dialog,'.sp-group-arrange').append(b);
        b.addEventListener('click',()=>{try{const changes=groupArrangement(s,kind);if(callbacks.commit(()=>{for(const n of groupNodes(s))Object.assign(n,changes.get(n.id));},label+' · '+changes.size+' devices.'))say(label+' applied. Undo is available in the editor.');}catch(e){say(e.message);}});}
      function dismiss(){closeDialog(dialog);callbacks.refresh();review.focus({preventScroll:true});}
      review.addEventListener('click',()=>{$('search').value='';$('only').checked=false;render();openDialog(dialog);$('close').focus({preventScroll:true});});
      function linkGroup(){
        const members=groupNodes(s).map(n=>n.id);if(members.length<2)return;
        if(dialog.open)closeDialog(dialog);s.batch={source:null,targets:[],members};s.tool='Connect';s.selected=null;s.groupIds=[];s.portDraft=null;s.hoverPort=null;s.connectFrom=null;callbacks.refresh();one(host,'#sp-batch-review').click();
      }
      link.addEventListener('click',linkGroup);$('link-review').addEventListener('click',linkGroup);
      clear.addEventListener('click',()=>{s.groupIds=[];callbacks.refresh();});
      $('search').addEventListener('input',render);$('only').addEventListener('change',render);
      $('all').addEventListener('click',()=>{s.groupIds=[...new Set([...(s.groupIds||[]),...visibleNodes().map(n=>n.id)])];render();});
      $('none').addEventListener('click',()=>{s.groupIds=[];render();});
      for(const id of ['close','done'])$(id).addEventListener('click',dismiss);dialog.addEventListener('cancel',ev=>{ev.preventDefault();dismiss();});
    }
    function setupBatch(host,s,callbacks,selected){
      const actions=make('div','sp-ux-selection-actions sp-ux-batch-actions'),review=make('button','btn s','Choose devices'),cancel=make('button','btn o s','Cancel');
      actions.hidden=true;review.type=cancel.type='button';review.id='sp-batch-review';cancel.id='sp-batch-cancel';actions.append(review,cancel);selected.append(actions);
      const dialog=make('dialog','sp-workflow-dialog sp-batch-dialog');dialog.id='sp-batch-dialog';dialog.setAttribute('aria-labelledby','sp-batch-title');
      dialog.innerHTML='<header class="sp-workflow-head"><div><h3 id="sp-batch-title">Review connections</h3><p class="note">Choose connection types before applying the batch.</p></div><button type="button" class="btn o s" id="sp-batch-close" aria-label="Close connection review">×</button></header><div class="sp-workflow-fields"><label><span>Source device</span><select id="sp-batch-source"></select></label><p id="sp-batch-source-anchor" class="note" hidden></p><p id="sp-batch-group-note" class="note" hidden></p><label><span>Find destinations</span><input type="search" id="sp-batch-search" placeholder="Name or device type" autocomplete="off" aria-controls="sp-batch-destination"></label><div class="sp-batch-add"><label><span>Add destination</span><select id="sp-batch-destination"></select></label><button class="btn o s" type="button" id="sp-batch-add">Add</button></div><div class="sp-batch-add"><label><span>Default connection type</span><select id="sp-batch-default"></select></label><button class="btn o s" type="button" id="sp-batch-set-all">Apply to active</button></div></div><div id="sp-batch-targets" class="sp-batch-targets"></div><p class="note">Wired and fibre links can be used by the existing cable estimates. Wireless and VPN are logical associations, not physical cable runs.</p><p id="sp-batch-summary" class="sp-batch-summary" role="status"></p><p id="sp-batch-message" class="sp-workflow-message" role="status" aria-live="polite"></p><div class="sp-workflow-actions"><button class="btn o" type="button" id="sp-batch-more">Continue selecting</button><button class="btn" type="button" id="sp-batch-apply">Apply connections</button></div>';
      one(host,'#sp-designer').after(dialog);const $=id=>one(dialog,'#sp-batch-'+id),draft=()=>s.batch,drawing=()=>s.drawings[s.key],choices=new Map();let lastBatch=null;
      const option=(v,l)=>{const o=make('option','',l);o.value=v;return o;},typeOptions=()=>M.linkStyles.map(t=>option(t,batchTypeLabels[t]));
      $('default').append(...typeOptions());const say=t=>$('message').textContent=t;
      const dismiss=()=>{closeDialog(dialog);callbacks.refresh();review.focus({preventScroll:true});};
      function rowChoice(t){
        const d=drawing(),b=draft(),prev=choices.get(t.node),existing=batchExisting(d,b.source,t),signature=[b.source.node,b.source.port,t.port,existing?.i,existing?.ambiguous].join('|');
        if(prev?.signature===signature){t.previewStyle=prev.style;t.previewSkip=prev.action==='skip';return prev;}
        const c={signature,action:existing?.ambiguous?'skip':existing?'update':'add',style:existing?.l?.style||$('default').value||'Cable',label:existing?.l?.label||''};choices.set(t.node,c);t.previewStyle=c.style;t.previewSkip=c.action==='skip';return c;
      }
      function renderDestinations(){
        const b=draft(),nodes=drawing().nodes,select=$('destination'),previous=select.value;
        const available=nodes.filter(n=>n.id!==b.source?.node&&!b.targets.some(t=>t.node===n.id)&&matchesDevice(n,$('search').value));
        select.replaceChildren(option('',available.length?'Choose destination…':'No available matches'),...available.map(n=>option(n.id,deviceCaption(n,nodes))));
        if(available.some(n=>n.id===previous))select.value=previous;
        select.disabled=!b.source||!available.length;$('search').disabled=!b.source;
        $('add').disabled=!b.source||!select.value;
      }
      function updateSummary(){
        const b=draft(),active=b.targets.filter(t=>choices.get(t.node)?.action!=='skip').length;
        $('set-all').disabled=!active;$('apply').disabled=!active;
        if(!b.source||!b.targets.length){$('summary').textContent='Choose a source and destinations to review the batch.';return;}
        try{
          const result=batchLinks(drawing(),b,choices);
          $('summary').textContent=result.added+' new · '+result.updated+' updated · '+result.skipped+' unchanged/skipped. '+(result.added||result.updated?'Review, then apply as one undoable change.':'No drawing changes in this review.');
        }catch(e){$('summary').textContent=e.message;$('apply').disabled=true;}
      }
      function render(){
        const b=draft(),d=drawing(),nodes=d.nodes,src=b.source?.node,group=b.members;
        $('group-note').hidden=!group;$('group-note').textContent=group?group.length+' selected devices. Choose one source (or another device); the remaining selection becomes destinations.':'';
        const ordered=group?[...nodes].sort((a,z)=>Number(group.includes(z.id))-Number(group.includes(a.id))):nodes;
        $('source').replaceChildren(option('','Choose source…'),...ordered.map(n=>option(n.id,deviceCaption(n,nodes)+(group?.includes(n.id)?' · selected':''))));$('source').value=src||'';$('source-anchor').hidden=!b.source?.port;$('source-anchor').textContent=b.source?.port?'Source anchor: '+b.source.port.toUpperCase():'';
        renderDestinations();
        const out=$('targets');out.replaceChildren();
        for(const t of b.targets){
          const n=nodes.find(n=>n.id===t.node);if(!n)continue;
          const existing=batchExisting(d,b.source,t),c=rowChoice(t),row=make('article','sp-batch-target'),head=make('div','sp-batch-target-head'),title=make('strong','',deviceCaption(n,nodes)),remove=make('button','btn o s','Remove');remove.type='button';head.append(title,remove);row.append(head);
          const note=make('p','note',existing?.ambiguous?'Multiple existing links: choose exact anchors or skip.':(existing?'Existing connection · review before updating':'New connection')+(t.port?' · '+t.port.toUpperCase()+' anchor':''));row.append(note);
          const fields=make('div','sp-batch-fields'),label=(text,el)=>{const l=make('label');l.append(make('span','',text),el);return l;};
          const style=make('select');style.append(...typeOptions());style.value=c.style;const name=make('input');name.maxLength=40;name.value=c.label;name.placeholder='Optional';
          const action=make('select');action.append(option('skip','Skip'),...(!existing?.ambiguous?[option(existing?'update':'add',existing?'Update':'Add new')]:[]));action.value=c.action;
          const update=()=>{c.action=action.value;c.style=style.value;t.previewStyle=c.style;t.previewSkip=c.action==='skip';c.label=name.value;style.disabled=name.disabled=c.action==='skip';updateSummary();};
          style.addEventListener('change',update);name.addEventListener('input',update);action.addEventListener('change',update);style.disabled=name.disabled=c.action==='skip';
          fields.append(label('Action',action),label('Connection type',style),label('Label',name));row.append(fields);out.append(row);
          remove.addEventListener('click',()=>{removeTarget(b,t.node);choices.delete(t.node);render();});
        }
        if(!b.targets.length)out.append(make('p','note','Select destinations on the canvas or add them above.'));
        updateSummary();
      }
      review.addEventListener('click',()=>{if(!draft())beginBatch(s);if(lastBatch!==draft()){choices.clear();$('default').value='Cable';$('search').value='';lastBatch=draft();}for(const key of choices.keys())if(!draft().targets.some(t=>t.node===key))choices.delete(key);say('');render();openDialog(dialog);$('close').focus({preventScroll:true});});
      cancel.addEventListener('click',()=>one(host,'[data-sp-tool=Select]').click());
      $('close').addEventListener('click',dismiss);$('more').addEventListener('click',dismiss);dialog.addEventListener('cancel',ev=>{ev.preventDefault();dismiss();});
      $('source').addEventListener('change',()=>{const b=draft(),id=$('source').value;if(b.source?.node===id)return;if(b.targets.length&&!root.confirm(b.members?'Change the source and rebuild links for the selected group?':'Change the source and clear the selected destinations?')){$('source').value=b.source?.node||'';return;}chooseSource(b,id?{node:id,port:''}:null);choices.clear();render();});
      $('search').addEventListener('input',renderDestinations);$('destination').addEventListener('change',()=>{$('add').disabled=!draft().source||!$('destination').value;});
      $('add').addEventListener('click',()=>{const id=$('destination').value;if(id&&draft().source&&!draft().targets.some(t=>t.node===id)){addTarget(draft(),{node:id,port:''});render();}});
      $('set-all').addEventListener('click',()=>{for(const t of draft().targets){const c=rowChoice(t);if(c.action==='skip')continue;c.style=$('default').value;t.previewStyle=c.style;}render();});
      $('apply').addEventListener('click',()=>{
        try{const b=draft(),result=batchLinks(drawing(),b,choices);const msg=result.added+' added · '+result.updated+' updated · '+result.skipped+' unchanged/skipped.';
          if(callbacks.commit(()=>{drawing().links=result.links;s.batch=null;s.tool='Select';s.side='connections';s.linkPane='edit';s.linkIndex=-1;},msg)){choices.clear();closeDialog(dialog);one(host,'[data-sp-tool=Connect]').focus({preventScroll:true});}
        }catch(e){say(e.message);}
      });
    }
    return {beginBatch,pickBatch,batchOverlay,syncBatch,groupBegin,groupFinish,groupOverlay,syncGroup,setupGroup,setupBatch};
  }
  root.SriRangaSelectionUI=Object.freeze({create});
})(globalThis);
