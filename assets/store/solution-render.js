/* Editor-only render scheduling. The export renderer and the editable model
   stay authoritative; pointer events update geometry synchronously. */
(function(root){
  'use strict';
  function frameQueue({request,cancel,valid,render}){
    let pending=null;
    const same=(a,b)=>a.s===b.s&&a.key===b.key&&a.scene===b.scene;
    function clear(){const old=pending;pending=null;if(old)cancel?.(old.id);}
    function schedule(scope,full){
      if(!valid(scope))return;
      if(!request){render(scope,full);return;}
      if(pending&&!same(pending,scope))clear();
      if(pending){pending.full=pending.full||full;return;}
      const task={...scope,full};pending=task;
      task.id=request(()=>{if(pending!==task)return;pending=null;if(valid(task))render(task,task.full);});
    }
    // A deliberate UI action or gesture completion is synchronous and
    // invalidates the older callback, even if the browser already queued it.
    function immediate(scope,full){
      const refresh=full||!!(pending&&same(pending,scope)&&pending.full);clear();render(scope,refresh);
    }
    return {schedule,immediate,clear};
  }
  function create({M,E,UX,host,transform,shapeHandles,isAdvanced,status,getCurrent,getDrag,getScene}){
    const $=selector=>host.querySelector(selector),screenPoint=(p,t)=>({x:t.x+p.x*t.scale,y:t.y+p.y*t.scale});
    const scope=s=>({s,key:s?.key,scene:getScene()});
    const sameScope=t=>!!t.s&&t.s===getCurrent()&&t.scene===getScene()&&t.key===t.s.key;
    const queue=frameQueue({
      request:root.requestAnimationFrame?.bind(root),cancel:root.cancelAnimationFrame?.bind(root),
      valid:t=>sameScope(t)&&t.s.step===2&&!!t.scene,
      render:(t,full)=>{if(sameScope(t)&&t.scene){if(full)paint(t.s);else viewport(t.s);}}
    });
    // Font metrics affect caption placement. Refresh the current scene once
    // the initial web fonts resolve, without touching geometry or history.
    root.document?.fonts?.ready?.then(()=>{const s=getCurrent();if(s?.step===2&&getScene())queue.schedule(scope(s),true);});
    function viewport(s){
      const canvas=$('#sp-canvas'),scene=getScene(),drag=getDrag();if(!canvas||!scene)return;
      const t=transform(s),ratio=Math.min(2,globalThis.devicePixelRatio||1),w=Math.max(1,Math.round(t.w*ratio)),h=Math.max(1,Math.round(t.h*ratio));
      if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
      const ctx=canvas.getContext('2d');if(!ctx)return;ctx.setTransform(ratio,0,0,ratio,0,0);ctx.fillStyle=E.editorBackground;ctx.fillRect(0,0,t.w,t.h);
      if(s.editorOpen){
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
        for(const n of nodes){
          if(s.key==='visual'&&s.tool==='Select'&&s.selected!==n.id&&s.hoverPort?.node!==n.id&&draft?.node!==n.id)continue;
          for(const port of M.portIds){
            const p=screenPoint(E.nodePort(s.key,n,port),t);
            if(p.x<-8||p.x>t.w+8||p.y<-8||p.y>t.h+8)continue;
            const active=draft?.node===n.id&&draft.port===port||s.hoverPort?.node===n.id&&s.hoverPort.port===port;
            const radius=active?5.5:Math.max(2.5,Math.min(4,5*t.scale));ctx.fillStyle=active?'#c48719':'#fff8e5';ctx.strokeStyle=active?'#7c4b03':'#a18449';ctx.lineWidth=active?2:1.1;ctx.beginPath();ctx.arc(p.x,p.y,radius,0,Math.PI*2);ctx.fill();ctx.stroke();
          }
        }ctx.restore();
      }
      for(const h of shapeHandles(s)){const p=screenPoint(h.p,t);ctx.fillStyle='#fff8e5';ctx.strokeStyle='#a56b0d';ctx.lineWidth=1.8;ctx.fillRect(p.x-4.5,p.y-4.5,9,9);ctx.strokeRect(p.x-4.5,p.y-4.5,9,9);}
      UX.batchOverlay(ctx,s,t,drag);UX.groupOverlay(ctx,s,t,drag);UX.snapOverlay(ctx,s,t,drag);UX.deviceGuides(ctx,s,t,drag);
      if(s.key==='visual'&&s.drawings.visual.scaled)E.floorViewportScale(ctx,s.plan,t);
      const zoom=$('#sp-zoom'),value=Math.round(s.camera.zoom*100)+'%';if(zoom.textContent!==value)zoom.textContent=value;$('#sp-zoom-in').disabled=s.camera.zoom>=8;$('#sp-zoom-out').disabled=s.camera.zoom<=.75;
    }
    function paint(s){
      const scene=getScene(),drag=getDrag();if(!scene||!s?.drawings)return;
      UX.gestureHint(host,s,drag);
      try{
        E.diagram(scene,s.key,s.drawings[s.key],s.plan,s.key==='visual'?s.blueprint:null,s.editorOpen?s.selected:null,{
          transparent:true,glass:s.editorOpen,resolution:s.editorOpen||s.key==='visual'?2:1,emphasis:s.floorEmphasis,
          viewport:!isAdvanced(s),floorGrid:s.editorOpen&&!isAdvanced(s),preview:drag?.preview,blueprintPlacement:s.blueprintPlacement,
          skipEngineering:!!(drag?.item||drag?.preview),wallCandidates:s.wallCandidates,cadPreview:s.cadPreview?.fits?s.cadPreview.shapes:[]
        });
        viewport(s);
        const preview=s.side==='reference'?$('#sp-engineering-preview'):s.side==='engineering'?$('#sp-floor-analysis-preview'):null;
        if(preview&&s.key==='visual'){
          const ctx=preview.getContext('2d');ctx.fillStyle=E.editorBackground;ctx.fillRect(0,0,preview.width,preview.height);ctx.drawImage(scene,0,0,preview.width,preview.height);
        }
      }catch(err){status('Diagram rendering unavailable: '+err.message);}
    }
    return {paint:s=>queue.immediate(scope(s),true),viewport:s=>queue.immediate(scope(s),false),
      motion:(s,full=false)=>queue.schedule(scope(s),full),clear:queue.clear};
  }
  root.SriRangaPlannerRender=Object.freeze({create,frameQueue});
})(globalThis);
