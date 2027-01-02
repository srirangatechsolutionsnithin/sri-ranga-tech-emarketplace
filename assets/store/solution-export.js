/* Local document and diagram exporter. The report is never sent to a server.
   Palette and identity mirror src/documents/pdf.js and issuer.js. */
(function(root){
  'use strict';
  const M=root.SriRangaPlanner;
  const C={green:'#103D27',gold:'#E9B82F',goldD:'#B8860B',cream:'#FBF3D5',maroon:'#6B1409',ink:'#1F2A22',muted:'#6B6B5E',line:'#E2D4A0',white:'#FFFFFF'};
  const footer='Contact: www.sri-ranga.com';
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function wrap(ctx,text,width){
    const lines=[];
    for(const para of String(text).split('\n')){
      let line='';for(const word of para.split(/\s+/)){
        // Break long unspaced strings, too; otherwise a user-entered identifier can clip.
        let chunk=word;if(line&&ctx.measureText(line+' '+chunk).width>width){lines.push(line);line='';}
        while(chunk&&ctx.measureText(chunk).width>width){
          let cut=1;while(cut<chunk.length&&ctx.measureText(chunk.slice(0,cut+1)).width<=width)cut++;
          lines.push(chunk.slice(0,cut));chunk=chunk.slice(cut);
        }
        line+=(line&&chunk?' ':'')+chunk;
      }lines.push(line);
    }return lines;
  }
  // Original line-art symbols: deliberately local (no icon fonts, remote assets or SVG uploads).
  const symbolColor=t=>['Firewall','Camera','Recorder','Sensor'].includes(t)?'#8A321F':['Server','Backup','Storage','Cloud'].includes(t)?'#315A72':C.green;
  function icon(ctx,type,x,y,size,color=symbolColor(type)){
    ctx.save();ctx.translate(x-size/2,y-size/2);ctx.scale(size/32,size/32);
    ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=1.8;ctx.lineCap='round';ctx.lineJoin='round';
    const line=(...p)=>{ctx.beginPath();ctx.moveTo(p[0],p[1]);for(let i=2;i<p.length;i+=2)ctx.lineTo(p[i],p[i+1]);ctx.stroke();};
    const box=(x,y,w,h,r=2)=>{ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.stroke();};
    const circle=(x,y,r)=>{ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.stroke();};
    const dot=(x,y,r=1)=>{ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();};
    const arc=(x,y,r,a,b)=>{ctx.beginPath();ctx.arc(x,y,r,a,b);ctx.stroke();};
    switch(type){
      case 'Internet':circle(16,16,12);arc(16,16,10,-Math.PI/2,Math.PI/2);arc(16,16,10,Math.PI/2,3*Math.PI/2);line(4,16,28,16);line(7,10,25,10);line(7,22,25,22);line(16,4,16,28);break;
      case 'Cloud':ctx.beginPath();ctx.moveTo(8,24);ctx.bezierCurveTo(0,23,2,13,9,13);ctx.bezierCurveTo(9,3,24,3,24,14);ctx.bezierCurveTo(34,15,32,24,25,24);ctx.closePath();ctx.stroke();break;
      case 'Firewall':line(16,3,27,7,26,18,22,24,16,29,10,24,6,18,5,7,16,3);line(11,15,15,19,22,11);break;
      case 'Router':box(3,15,26,12);line(7,15,7,5);line(25,15,25,5);dot(8,21);dot(12,21);line(19,21,25,21);break;
      case 'Switch':case 'Patch panel':box(2,9,28,14);for(let i=0;i<6;i++)box(5+i*4,13,2.5,5,.3);break;
      case 'Access point':arc(16,22,8,Math.PI*1.18,Math.PI*1.82);arc(16,22,14,Math.PI*1.18,Math.PI*1.82);arc(16,22,3,Math.PI*1.18,Math.PI*1.82);dot(16,24,1.8);break;
      case 'Server':case 'Recorder':case 'Storage':case 'Backup':box(4,5,24,9);box(4,18,24,9);dot(8,9.5);dot(8,22.5);line(15,9.5,24,9.5);line(15,22.5,24,22.5);if(type==='Backup'){arc(22,16,7,0,Math.PI*1.3);line(15,13,15,19,20,19);}break;
      case 'Rack':box(6,2,20,28);for(let y=7;y<26;y+=6){line(9,y,23,y);dot(11,y+2);};break;
      case 'UPS':box(5,4,22,24);line(18,8,11,17,18,17,14,24);break;
      case 'Camera':box(3,8,21,13);line(24,12,29,9,29,20,24,17);line(13,21,13,25,8,25);circle(9,14.5,2);break;
      case 'Desktop':case 'Client zone':box(3,4,26,18);line(16,22,16,27,9,27,23,27);break;
      case 'Laptop':box(5,5,22,17);line(5,22,2,27,30,27,27,22);break;
      case 'Printer':box(7,3,18,9);box(3,12,26,12);box(8,20,16,9);dot(24,16);break;
      case 'Phone':box(9,2,14,28,3);line(13,6,19,6);dot(16,26);break;
      case 'Sensor':circle(16,16,4);arc(16,16,9,0,Math.PI*2);arc(16,16,14,0,Math.PI*2);break;
      case 'Room':box(4,4,24,24,0);line(17,28,17,19,28,19);break;
      default:box(5,5,22,22,5);dot(16,16,3);break;
    }
    ctx.restore();
  }
  const iconCache=new WeakMap();
  function customIcon(ctx,asset,x,y,size){
    if(!asset)return false;
    let c=iconCache.get(asset);if(!c){c=document.createElement('canvas');c.width=c.height=M.iconSide;const g=c.getContext('2d'),image=g.createImageData(c.width,c.height);image.data.set(bytesFromURL(','+asset.pixels));g.putImageData(image,0,0);iconCache.set(asset,c);}
    ctx.drawImage(c,x-size/2,y-size/2,size,size);return true;
  }
  const editorBackground='#f6efdf';
  const nodeBounds=(key,n)=>key==='visual'?{w:n.type==='Room'?90:36,h:n.type==='Room'?40:36}:{w:146,h:72};
  // Eight perimeter anchors, with the corners sitting on the rounded outline.
  const normals={nw:[-1,-1],n:[0,-1],ne:[1,-1],e:[1,0],se:[1,1],s:[0,1],sw:[-1,1],w:[-1,0]};
  function nodePort(key,n,id){
    const [dx,dy]=normals[id]||[0,0],{w,h}=nodeBounds(key,n),inset=dx&&dy?2.4:0;
    return {x:n.x+dx*(w/2-inset),y:n.y+dy*(h/2-inset),dx,dy};
  }
  function nearestPort(key,n,p){return M.portIds.reduce((best,id)=>{const a=nodePort(key,n,id),distance=(a.x-p.x)**2+(a.y-p.y)**2;return !best||distance<best.distance?{id,distance}:best;},null).id;}
  // Explicit endpoints remain attached when either node moves. Route out of the
  // selected edges before joining; choose an inexpensive orthogonal detour
  // around the endpoint boxes rather than cutting straight through them.
  function baseEdgeRoute(key,a,b,edge){
    const ab=nodeBounds(key,a),bb=nodeBounds(key,b),dy=b.y-a.y,dx=b.x-a.x,horizontal=Math.abs(dy)<60&&Math.abs(dx)>0;
    if(!edge.fromPort&&!edge.toPort){
      const start=horizontal?{x:a.x+Math.sign(dx)*ab.w/2,y:a.y}:{x:a.x,y:a.y+Math.sign(dy||1)*ab.h/2},end=horizontal?{x:b.x-Math.sign(dx)*bb.w/2,y:b.y}:{x:b.x,y:b.y-Math.sign(dy||1)*bb.h/2};
      if(key==='visual')return [start,end];
      if(horizontal){const m=(start.x+end.x)/2;return [start,{x:m,y:start.y},{x:m,y:end.y},end];}
      const m=(start.y+end.y)/2;return [start,{x:start.x,y:m},{x:end.x,y:m},end];
    }
    const start=nodePort(key,a,edge.fromPort||nearestPort(key,a,b)),end=nodePort(key,b,edge.toPort||nearestPort(key,b,a));
    const limitX=x=>Math.max(2,Math.min(998,x)),limitY=y=>Math.max(2,Math.min(598,y));
    const stub=p=>({x:limitX(p.x+p.dx*14),y:limitY(p.y+p.dy*14)}),u=stub(start),v=stub(end);
    const boxes=[{x1:a.x-ab.w/2-2,x2:a.x+ab.w/2+2,y1:a.y-ab.h/2-2,y2:a.y+ab.h/2+2},{x1:b.x-bb.w/2-2,x2:b.x+bb.w/2+2,y1:b.y-bb.h/2-2,y2:b.y+bb.h/2+2}];
    const xs=[(u.x+v.x)/2,Math.min(...boxes.map(r=>r.x1))-12,Math.max(...boxes.map(r=>r.x2))+12].map(limitX),ys=[(u.y+v.y)/2,Math.min(...boxes.map(r=>r.y1))-12,Math.max(...boxes.map(r=>r.y2))+12].map(limitY);
    const candidates=[[u,{x:v.x,y:u.y},v],[u,{x:u.x,y:v.y},v],...xs.map(x=>[u,{x,y:u.y},{x,y:v.y},v]),...ys.map(y=>[u,{x:u.x,y},{x:v.x,y},v])];
    const crosses=(p,q,r)=>p.x===q.x?p.x>r.x1&&p.x<r.x2&&Math.max(p.y,q.y)>r.y1&&Math.min(p.y,q.y)<r.y2:p.y>r.y1&&p.y<r.y2&&Math.max(p.x,q.x)>r.x1&&Math.min(p.x,q.x)<r.x2;
    const cost=path=>path.slice(1).reduce((v,p,i)=>v+Math.hypot(p.x-path[i].x,p.y-path[i].y)+boxes.filter(r=>crosses(path[i],p,r)).length*10000,0);
    const best=candidates.reduce((x,y)=>cost(y)<cost(x)?y:x);
    return [start,...best,end];
  }
  // Schematic display routing, not a physical cable path or capacity model.
  // Preserve the original route if clear. When another symbol obstructs it,
  // try deterministic orthogonal corridors, preserving both endpoint anchors.
  const routeBox=(key,n,pad=6)=>{const {w,h}=nodeBounds(key,n);return {x1:n.x-w/2-pad,x2:n.x+w/2+pad,y1:n.y-h/2-pad,y2:n.y+h/2+pad};};
  function segmentHits(a,b,r){
    // Reject by bounds first (and handle orthogonal segments without
    // allocations). The padded rectangle's boundary is a usable corridor.
    const l=r.x1+1e-7,h=r.x2-1e-7,t=r.y1+1e-7,z=r.y2-1e-7;
    if(Math.max(a.x,b.x)<=l||Math.min(a.x,b.x)>=h||Math.max(a.y,b.y)<=t||Math.min(a.y,b.y)>=z)return false;
    const dx=b.x-a.x,dy=b.y-a.y;
    if(Math.abs(dx)<1e-8||Math.abs(dy)<1e-8)return true;
    const x1=(l-a.x)/dx,x2=(h-a.x)/dx,y1=(t-a.y)/dy,y2=(z-a.y)/dy;
    return Math.max(0,Math.min(x1,x2),Math.min(y1,y2))<Math.min(1,Math.max(x1,x2),Math.max(y1,y2));
  }
  function clearRoute(path,boxes){
    for(let i=1;i<path.length;i++)for(const r of boxes)if(segmentHits(path[i-1],path[i],r))return false;
    return true;
  }
  const routeLength=path=>path.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p.x-path[i].x,p.y-path[i].y),0);
  function edgeRoute(key,a,b,edge,nodes){
    const base=baseEdgeRoute(key,a,b,edge);
    if(key==='visual'||!nodes||nodes.length<3)return base;
    const other=nodes.filter(n=>n!==a&&n!==b&&(!a.id||n.id!==a.id)&&(!b.id||n.id!==b.id)).map(n=>routeBox(key,n));
    // Some unit callers supply anonymous objects. Identity remains sufficient.
    if(clearRoute(base,other))return base;
    const start=base[0],end=base.at(-1),limit=(n,max)=>Math.max(2,Math.min(max-2,n));
    const stub=(p,n)=>({x:limit(p.x+Math.sign(p.x-n.x)*14,1000),y:limit(p.y+Math.sign(p.y-n.y)*14,600)}),u=stub(start,a),v=stub(end,b);
    if(!clearRoute([start,u],other)||!clearRoute([v,end],other))return base;
    const boxes=[routeBox(key,a,2),routeBox(key,b,2),...other];
    // At most 164 candidate lanes per axis at the schema's 80-node cap;
    // only perform this work for a path obstructed by a different symbol.
    const lanes=(axis,max)=>{
      const min=axis+'1',high=axis+'2',mid=(u[axis]+v[axis])/2;
      return [...new Set([mid,2,max-2,...boxes.flatMap(r=>[limit(r[min],max),limit(r[high],max)])])].sort((x,y)=>Math.abs(x-mid)-Math.abs(y-mid)||x-y);
    };
    let best=null,bestCost=Infinity;
    const tryPath=middle=>{
      const cost=routeLength(middle)+middle.length*3;
      if(cost>=bestCost||!clearRoute(middle,boxes))return;best=middle;bestCost=cost;
    };
    tryPath([u,{x:v.x,y:u.y},v]);tryPath([u,{x:u.x,y:v.y},v]);
    for(const x of lanes('x',1000))tryPath([u,{x,y:u.y},{x,y:v.y},v]);
    for(const y of lanes('y',600))tryPath([u,{x:u.x,y},{x:v.x,y},v]);
    // No valid simple corridor: retain the existing schematic, rather than
    // inventing a physical route or silently removing the connection.
    if(!best)return base;
    const path=[start,...best,end];return path.filter((p,i)=>!i||Math.abs(p.x-path[i-1].x)>1e-7||Math.abs(p.y-path[i-1].y)>1e-7);
  }
  function routeMidpoint(route){
    const lengths=route.slice(1).map((p,i)=>Math.hypot(p.x-route[i].x,p.y-route[i].y)),total=lengths.reduce((a,b)=>a+b,0);let at=total/2;
    for(let i=0;i<lengths.length;i++){if(lengths[i]&&at<=lengths[i]){const a=route[i],b=route[i+1],t=at/lengths[i];return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};}at-=lengths[i];}
    return route[0];
  }
  // One deterministic, bounded label pass for every view. A congested
  // connection keeps its line and schedule entry instead of painting text
  // over another device or label. Never change the underlying route.
  const labelFree=(b,occupied,bounds)=>b.w>0&&b.h>0&&b.x>=bounds.x&&b.y>=bounds.y&&b.x+b.w<=bounds.x+bounds.w&&b.y+b.h<=bounds.y+bounds.h&&!occupied.some(r=>overlap(b,r));
  const labelFrame={x:3,y:28,w:994,h:542};
  const crossesLabel=(line,b)=>segmentHits(line[0],line[1],{x1:b.x-1,y1:b.y-1,x2:b.x+b.w+1,y2:b.y+b.h+1});
  function linkLabelLayout(ctx,key,drawing,records,reserved=[],selected=null,leaders=[]){
    ctx.save();ctx.font='12px "Google Sans", Arial, sans-serif';
    const occupied=[...reserved],labels=[];
    // Schematic cards and legacy unscaled marker captions are not part of
    // the architectural label pass, but still reserve their full area.
    if(!(key==='visual'&&drawing.scaled))for(const n of drawing.nodes){
      const {w,h}=nodeBounds(key,n);occupied.push({x:n.x-w/2-3,y:n.y-h/2-3,w:w+6,h:h+6});
      if(key==='visual')occupied.push({x:n.x-41,y:n.y+h/2,w:82,h:26});
    }
    const ordered=[...records].sort((a,b)=>Number(b.edge.from===selected||b.edge.to===selected)-Number(a.edge.from===selected||a.edge.to===selected));
    for(const r of ordered){
      const {edge,route}=r;if(!edge.label||route.length<2)continue;
      const segments=route.slice(1).map((b,i)=>({a:route[i],b,len:Math.hypot(b.x-route[i].x,b.y-route[i].y)})).filter(s=>s.len>12).sort((a,b)=>b.len-a.len).slice(0,8);
      const points=[routeMidpoint(route)];for(const {a,b} of segments)for(const t of [.5,.32,.68,.18,.82])points.push({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
      for(const max of [180,100,64]){
        const text=fitText(ctx,edge.label,max),w=ctx.measureText(text).width+10,h=18;if(!text)continue;
        const pos=points.map(p=>({x:p.x-w/2,y:p.y-h/2,w,h})).find(b=>labelFree(b,occupied,labelFrame)&&!leaders.some(line=>crossesLabel(line,b)));
        if(pos){occupied.push(pos);labels.push({...pos,text,index:r.index});break;}
      }
    }
    ctx.restore();return labels;
  }
  // Architectural presentation only; coordinates, anchors and engineering
  // inputs are untouched. Render what the customer has actually modelled.
  const floorColors={
    work:['#e3ece0','#47674d'],meeting:['#f1e3c5','#825f2b'],office:['#e9dfce','#71573c'],
    it:['#d7e6e8','#365b69'],reception:['#f3dfc9','#885733'],pantry:['#e6ead4','#66734b'],
    washroom:['#e1e9ed','#476978'],storage:['#e9e4d9','#756747'],focus:['#e5e4ed','#615a79'],
    other:['#f3ede1','#76644b'],circulation:['#f8f1df','#77674c'],flex:['#efede5','#746d5e']
  };
  const floorInk='#40382c',floorPaper='#faf6eb',floorGold='#b27418';
  const roomMark=sh=>sh.type==='Room'||sh.type==='Rectangle'&&!!sh.roomUse;
  const shapeBox=sh=>({x:Math.min(sh.x1,sh.x2),y:Math.min(sh.y1,sh.y2),w:Math.abs(sh.x2-sh.x1),h:Math.abs(sh.y2-sh.y1)});
  const tint=sh=>floorColors[sh.roomUse]||floorColors.other;
  const round=(ctx,x,y,w,h,r,fill,stroke,line=1)=>{if(w<=0||h<=0)return;ctx.beginPath();ctx.roundRect(x,y,w,h,Math.min(r,w/2,h/2));if(fill){ctx.fillStyle=fill;ctx.fill();}if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=line;ctx.stroke();}};
  const segment=(ctx,x1,y1,x2,y2,color,width=1)=>{ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();};
  function outlinePath(ctx,f,points){
    ctx.beginPath();points.forEach((p,i)=>(i?ctx.lineTo(f.x+p.x*f.scale,f.y+p.y*f.scale):ctx.moveTo(f.x+p.x*f.scale,f.y+p.y*f.scale)));ctx.closePath();
  }
  function outlineDimensionBoxes(ctx,f,points){
    ctx.font='600 11px "Google Sans", Arial, sans-serif';const boxes=[];
    const winding=Math.sign(points.reduce((sum,p,i)=>{const q=points[(i+1)%points.length];return sum+p.x*q.y-q.x*p.y;},0));
    for(let i=0;i<points.length;i++){
      const a=points[i],b=points[(i+1)%points.length],d=Math.hypot(a.x-b.x,a.y-b.y),label=d.toFixed(2)+' m',w=ctx.measureText(label).width+10;
      if(d*f.scale<w+14)continue;
      const x=f.x+(a.x+b.x)*f.scale/2+winding*(b.y-a.y)/d*16,y=f.y+(a.y+b.y)*f.scale/2-winding*(b.x-a.x)/d*16;
      boxes.push({x:x-w/2,y:y-9,w,h:18,label});
    }return boxes;
  }
  function outlineDimensions(ctx,f,points){
    ctx.save();ctx.textAlign='center';
    for(const b of outlineDimensionBoxes(ctx,f,points)){round(ctx,b.x,b.y,b.w,b.h,3,'#fcf8ec','#d7c29a',.8);ctx.fillStyle=floorInk;ctx.fillText(b.label,b.x+b.w/2,b.y+13);}
    ctx.restore();
  }
  function floorPlane(ctx,f,reference,outline){
    ctx.save();ctx.fillStyle=floorPaper;
    if(!reference){ctx.shadowColor='rgba(73,53,28,.23)';ctx.shadowBlur=14;ctx.shadowOffsetY=5;}
    if(outline){outlinePath(ctx,f,outline);ctx.fill();}else ctx.fillRect(f.x,f.y,f.w,f.h);ctx.shadowBlur=0;ctx.shadowOffsetY=0;
    ctx.strokeStyle='#c6ad81';ctx.lineWidth=1;if(outline)ctx.stroke();else ctx.strokeRect(f.x,f.y,f.w,f.h);ctx.restore();
  }
  function floorDimensions(ctx,f){
    // Real supplied envelope, not inferred dimensions or a north arrow.
    ctx.save();ctx.font='600 12px "Google Sans", Arial, sans-serif';ctx.textAlign='center';
    const annotate=(length,label)=>{segment(ctx,0,0,length,0,'#9c8054',1);for(const x of [0,length]){segment(ctx,x,-5,x,5,'#9c8054',1);segment(ctx,x-3,3,x+3,-3,'#9c8054',1.4);}const tw=ctx.measureText(label).width+12;round(ctx,(length-tw)/2,-9,tw,18,4,'#fcf8ec','#d7c29a',.8);ctx.fillStyle=floorInk;ctx.fillText(label,length/2,4);};
    ctx.save();ctx.translate(f.x,f.y-17);annotate(f.w,+f.width.toFixed(2)+' m');ctx.restore();
    ctx.save();ctx.translate(f.x-17,f.y+f.h);ctx.rotate(-Math.PI/2);annotate(f.h,+f.depth.toFixed(2)+' m');ctx.restore();ctx.restore();
  }
  function floorZone(ctx,sh,reference,emphasis){
    const b=shapeBox(sh),[fill,accent]=tint(sh);ctx.save();
    ctx.globalAlpha=reference?.22:emphasis==='network'?.54:1;ctx.fillStyle=fill;ctx.fillRect(b.x,b.y,b.w,b.h);
    // Unallocated space is explicitly hatched, not filled with invented objects.
    if(!reference&&sh.roomUse==='flex'&&b.w>15&&b.h>15){
      ctx.beginPath();ctx.rect(b.x,b.y,b.w,b.h);ctx.clip();ctx.strokeStyle='rgba(116,109,94,.12)';ctx.lineWidth=.75;ctx.beginPath();
      for(let t=-b.h;t<b.w;t+=18){ctx.moveTo(b.x+t,b.y);ctx.lineTo(b.x+t+b.h,b.y+b.h);}ctx.stroke();
    }
    ctx.restore();ctx.save();ctx.strokeStyle=accent;ctx.globalAlpha=reference?.45:.3;ctx.lineWidth=.75;ctx.strokeRect(b.x,b.y,b.w,b.h);ctx.restore();
  }
  function floorFurniture(ctx,sh,active,emphasis,reference){
    const {x,y,w,h}=shapeBox(sh);if(!w||!h)return;const portrait=h>w,W=Math.max(w,h),H=Math.min(w,h),kind=sh.furnitureKind;
    ctx.save();ctx.translate(x+w/2,y+h/2);if(portrait)ctx.rotate(Math.PI/2);ctx.translate(-W/2,-H/2);
    ctx.globalAlpha=active?1:emphasis==='network'?.30:reference?.68:1;
    const outline=active?floorGold:'#8e7754',unit=Math.min(W,H),stroke=Math.min(1.15,Math.max(.45,unit*.09));
    const seat=(cx,cy,r)=>{round(ctx,cx-r,cy-r,r*2,r*2,r*.66,'#c9d5c7','#7d897b',stroke);segment(ctx,cx-r*.5,cy+r*.65,cx+r*.5,cy+r*.65,'#899180',stroke);};
    const wood='#dec099',pale='#f2e0c6',blue='#bccdd1';
    if(kind==='desk'){
      round(ctx,0,1,W,H,2,'rgba(91,67,37,.16)',null);round(ctx,0,0,W,H,2,pale,outline,stroke);
      segment(ctx,W*.08,H*.88,W*.92,H*.88,'#c2a27c',stroke);
      round(ctx,W*.31,H*.10,W*.38,H*.34,1,'#56716f','#405958',stroke);round(ctx,W*.43,H*.42,W*.14,H*.13,.5,'#788b86',null);
      round(ctx,W*.29,H*.62,W*.42,H*.14,.5,'#e0d5c3','#a7957a',stroke*.7);seat(W/2,H+H*.43,Math.min(H*.34,W*.19));
    }else if(kind==='meeting'||kind==='table'){
      round(ctx,0,1,W,H,Math.min(4,H*.28),'rgba(91,67,37,.16)',null);round(ctx,0,0,W,H,Math.min(4,H*.28),wood,outline,stroke);
      round(ctx,W*.12,H*.14,W*.76,H*.72,Math.min(3,H*.2),'#efdcb9',null);segment(ctx,W/2,H*.14,W/2,H*.86,'#c9b28d',stroke);
      const count=Math.min(6,Math.max(2,Math.floor(W/Math.max(H*.73,1)))),r=Math.min(H*.21,W/count*.29);
      for(let i=0;i<count;i++){const cx=W*(i+.5)/count;seat(cx,-H*.23,r);seat(cx,H*1.23,r);}
    }else if(kind==='rack'){
      round(ctx,0,0,W,H,1.6,'#536a6e',active?floorGold:'#354b50',stroke);
      for(let i=1;i<4;i++)segment(ctx,W*i/4,H*.10,W*i/4,H*.90,'#a2babf',stroke);round(ctx,W*.06,H*.11,W*.10,H*.17,.5,'#d5e5d2',null);
    }else if(kind==='counter'||kind==='storage'){
      round(ctx,0,0,W,H,1.5,kind==='counter'?wood:'#d5d9cb',outline,stroke);
      const n=Math.min(6,Math.max(1,Math.round(W/Math.max(H,1))));for(let i=1;i<n;i++)segment(ctx,W*i/n,0,W*i/n,H,outline,stroke*.7);
      segment(ctx,W*.06,H*.78,W*.94,H*.78,'#f5eddb',stroke);
    }else if(kind==='seat'){
      round(ctx,0,0,W,H,H*.18,'#c7cfc1','#80907a',stroke);round(ctx,W*.09,H*.21,W*.82,H*.63,H*.15,'#e4e8db','#a5b19e',stroke*.7);segment(ctx,W*.5,H*.23,W*.5,H*.83,'#9ca895',stroke*.7);
    }else if(kind==='fixture'){
      round(ctx,0,0,W,H,H*.3,'#fdfcf6','#81999d',stroke);round(ctx,W*.22,H*.17,W*.62,H*.66,H*.28,blue,'#9db2b6',stroke*.7);
    }else round(ctx,0,0,W,H,1.5,pale,outline,stroke);
    if(active)round(ctx,-1,-1,W+2,H+2,2,null,floorGold,2);ctx.restore();
  }
  function floorMark(ctx,sh,f,active,reference,emphasis){
    const b=shapeBox(sh),{x,y,w,h}=b;ctx.save();
    if(roomMark(sh)){if(active)round(ctx,x,y,w,h,1,'rgba(233,184,47,.08)',floorGold,2.5);if(sh.type==='Room'&&!active){ctx.strokeStyle=tint(sh)[1];ctx.lineWidth=1.8;ctx.strokeRect(x,y,w,h);}ctx.restore();return true;}
    if(sh.type==='Furniture'){floorFurniture(ctx,sh,active,emphasis,reference);if(sh.label){ctx.font='11px "Google Sans", Arial, sans-serif';ctx.fillStyle=floorInk;ctx.fillText(sh.label,x+3,y-3,Math.max(20,w));}ctx.restore();return true;}
    if(sh.type==='Wall'){
      const thick=Math.max(4,Math.min(18,(sh.wallThickness||0)*f.scale)),base=sh.proposed?'#786c58':'#463e33';
      ctx.lineCap='square';ctx.globalAlpha=reference&&!active?.83:1;
      segment(ctx,sh.x1,sh.y1,sh.x2,sh.y2,active?'#cc8700':base,thick+1.5);
      segment(ctx,sh.x1,sh.y1,sh.x2,sh.y2,active?'#eac27c':sh.proposed?'#aa9a80':'#887c68',Math.max(1,thick*.39));
      if(sh.label){ctx.font='11px "Google Sans", Arial, sans-serif';ctx.fillStyle=floorInk;ctx.fillText(sh.label,Math.max(8,x+4),Math.max(35,y-7),210);}ctx.restore();return true;
    }
    if(sh.type==='Door'||sh.type==='Window'){
      const dx=sh.x2-sh.x1,dy=sh.y2-sh.y1,len=Math.hypot(dx,dy);if(len){ctx.translate(sh.x1,sh.y1);ctx.rotate(Math.atan2(dy,dx));
        if(sh.proposed){ctx.lineCap='butt';segment(ctx,0,0,len,0,floorPaper,Math.max(6,Math.min(20,f.scale*.20+2)));}
        const color=active?floorGold:sh.type==='Door'?'#9b7548':'#39778a';
        if(sh.type==='Door'){const swing=sh.doorSwing===1?1:-1;ctx.fillStyle='rgba(184,150,99,.12)';ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(len,0);ctx.arc(0,0,len,0,swing*Math.PI/2,swing<0);ctx.closePath();ctx.fill();ctx.strokeStyle=color;ctx.lineWidth=1.2;ctx.stroke();segment(ctx,0,0,0,swing*len,color,2.2);}
        else{round(ctx,0,-3,len,6,.8,'#dbe9e9',color,1.2);segment(ctx,0,0,len,0,color,.9);segment(ctx,len/2,-2.8,len/2,2.8,color,.9);}
        if(active)round(ctx,-1,-4,len+2,8,1,null,floorGold,1.8);
        if(sh.label){ctx.restore();ctx.save();ctx.font='11px "Google Sans", Arial, sans-serif';ctx.fillStyle=floorInk;ctx.fillText(sh.label,x+4,Math.max(35,y-7),210);}
      }ctx.restore();return true;
    }
    if(sh.type==='Obstacle'){
      ctx.fillStyle='rgba(150,75,52,.14)';ctx.fillRect(x,y,w,h);ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();ctx.strokeStyle='rgba(150,75,52,.40)';ctx.lineWidth=.8;ctx.beginPath();for(let t=-h;t<w;t+=9){ctx.moveTo(x+t,y);ctx.lineTo(x+t+h,y+h);}ctx.stroke();ctx.restore();
      ctx.save();ctx.strokeStyle=active?floorGold:'#9b422d';ctx.lineWidth=active?2.5:1.6;ctx.strokeRect(x,y,w,h);ctx.font='bold 11px "Google Sans", Arial, sans-serif';ctx.fillStyle='#773e2c';if(w>22&&h>15)ctx.fillText(sh.label||'Obstacle',x+4,y+13,w-8);if(w>48&&h>31){ctx.font='10px "Google Sans", Arial, sans-serif';ctx.fillText((w/f.scale).toFixed(2)+' × '+(h/f.scale).toFixed(2)+' m',x+4,y+26,w-8);}ctx.restore();return true;
    }
    ctx.restore();return false;
  }
  function fitText(ctx,label,width){
    let t=String(label||'');if(ctx.measureText(t).width<=width)return t;
    while(t.length&&ctx.measureText(t+'…').width>width)t=t.slice(0,-1);return t?t.trimEnd()+'…':'';
  }
  const overlap=(a,b,pad=2)=>a.x<b.x+b.w+pad&&a.x+a.w+pad>b.x&&a.y<b.y+b.h+pad&&a.y+a.h+pad>b.y;
  // Keep authored annotations and dimension markers in place. Reserve
  // their actual text footprints before placing optional automated labels.
  function floorAnnotationBoxes(ctx,drawing,marks,plan){
    ctx.save();const f=M.floorGeometry(plan),boxes=[];
    const add=(text,x,y,max,font,center=false)=>{ctx.font=font;const w=Math.min(max,ctx.measureText(String(text)).width);if(w>0)boxes.push({x:center?x-w/2:x,y:y-12,w,h:15});};
    ctx.font='600 12px "Google Sans", Arial, sans-serif';let w=ctx.measureText(+f.width.toFixed(2)+' m').width+12;boxes.push({x:f.x+(f.w-w)/2,y:f.y-26,w,h:18});
    w=ctx.measureText(+f.depth.toFixed(2)+' m').width+12;boxes.push({x:f.x-26,y:f.y+(f.h-w)/2,w:18,h:w});
    if(drawing.outline)boxes.push(...outlineDimensionBoxes(ctx,f,drawing.outline));
    const scaleM=[1,2,5,10,20,50].filter(n=>n*f.scale<=135).at(-1)||.5;
    boxes.push({x:20,y:537,w:Math.max(45,scaleM*f.scale+8),h:30});
    for(const sh of marks){
      if(roomMark(sh))continue;
      const {x,y,w,h}=shapeBox(sh);
      if(sh.type==='Obstacle'){
        if(w>22&&h>15)add(sh.label||'Obstacle',x+4,y+13,w-8,'bold 11px "Google Sans", Arial, sans-serif');
        if(w>48&&h>31)add((w/f.scale).toFixed(2)+' × '+(h/f.scale).toFixed(2)+' m',x+4,y+26,w-8,'10px "Google Sans", Arial, sans-serif');
        continue;
      }
      if(sh.type==='Dimension')add((Math.hypot(sh.x2-sh.x1,sh.y2-sh.y1)/f.scale).toFixed(2)+' m',(sh.x1+sh.x2)/2,(sh.y1+sh.y2)/2-7,Infinity,'bold 12px "Google Sans", Arial, sans-serif',true);
      if(sh.type==='Rectangle'&&w>45&&h>35){const z=M.roomSize(plan,sh);add('≈ '+z.width.toFixed(2)+' × '+z.depth.toFixed(2)+' m',x+7,y+30,Math.max(12,w-14),'11px "Google Sans", Arial, sans-serif');}
      if(!sh.label)continue;
      if(sh.type==='Furniture')add(sh.label,x+3,y-3,Math.max(20,w),'11px "Google Sans", Arial, sans-serif');
      else if(['Wall','Door','Window'].includes(sh.type))add(sh.label,sh.type==='Wall'?Math.max(8,x+4):x+4,Math.max(35,y-7),210,'11px "Google Sans", Arial, sans-serif');
      else {const rect=sh.type==='Rectangle',max=rect?Math.max(16,w-14):210;ctx.font='bold 12px "Google Sans", Arial, sans-serif';add(wrap(ctx,sh.label,max)[0],rect?x+7:Math.max(10,Math.min(780,x+4)),Math.max(38,rect?y+16:Math.min(575,y-5)),max,'bold 12px "Google Sans", Arial, sans-serif');}
    }
    ctx.restore();return boxes;
  }
  // Full text remains in properties and the document's Diagram schedules.
  function floorLabelLayout(ctx,drawing,marks,plan,selected){
    ctx.save();const rooms=[],devices=[],leaders=[],markers=drawing.nodes.map(n=>{const b=nodeBounds('visual',n);return {x:n.x-b.w/2-2,y:n.y-b.h/2-2,w:b.w+4,h:b.h+4,id:n.id};}),occupied=[...markers,...floorAnnotationBoxes(ctx,drawing,marks,plan)];
    const free=b=>labelFree(b,occupied,labelFrame)&&!leaders.some(line=>crossesLabel(line,b));
    const placeDevice=n=>{
      ctx.font='bold 11px "Google Sans", Arial, sans-serif';const bounds=nodeBounds('visual',n),raw=n.label||n.type,all=wrap(ctx,raw,96),lines=all.slice(0,2);if(all.length>2)lines[1]=fitText(ctx,lines[1]+'…',96);
      const compact=[fitText(ctx,raw,64)],variants=[lines,...(compact[0]&&compact.join()!==lines.join()?[compact]:[])];
      for(const variant of variants){
        const w=Math.max(...variant.map(t=>ctx.measureText(t).width))+10,h=variant.length*12+6,dx=bounds.w/2+5,dy=bounds.h/2+5;
        for(const gap of [0,14,28]){
          const x=dx+gap,y=dy+gap;
          const candidates=[{x:n.x-w/2,y:n.y+y},{x:n.x+x,y:n.y-h/2},{x:n.x-w/2,y:n.y-y-h},{x:n.x-x-w,y:n.y-h/2},{x:n.x+x,y:n.y+y},{x:n.x-x-w,y:n.y+y},{x:n.x+x,y:n.y-y-h},{x:n.x-x-w,y:n.y-y-h}].map(p=>({...p,w,h}));
          for(const [i,pos] of candidates.entries()){
            if(!free(pos))continue;
            // Leaders identify displaced labels without suggesting a cable.
            // Reject a displaced candidate if its leader crosses a marker
            // or established text box (excluding its own source marker).
            let leader=null;
            if(gap||i>=4){
              const end={x:Math.max(pos.x,Math.min(pos.x+w,n.x)),y:Math.max(pos.y,Math.min(pos.y+h,n.y))};
              const q=Math.max(Math.abs(end.x-n.x)/(bounds.w/2),Math.abs(end.y-n.y)/(bounds.h/2));
              const start={x:n.x+(end.x-n.x)/q,y:n.y+(end.y-n.y)/q};
              if(occupied.some(b=>b.id!==n.id&&segmentHits(start,end,{x1:b.x,y1:b.y,x2:b.x+b.w,y2:b.y+b.h})))continue;
              leader=[start,end];
            }
            occupied.push(pos);if(leader)leaders.push(leader);devices.push({...pos,id:n.id,lines:variant,color:symbolColor(n.type),active:n.id===selected,leader});return;
          }
        }
      }
    };
    const activeNode=drawing.nodes.find(n=>n.id===selected);if(activeNode)placeDevice(activeNode);
    const roomList=marks.filter(roomMark).sort((a,b)=>Number(b.id===selected)-Number(a.id===selected)||shapeBox(b).w*shapeBox(b).h-shapeBox(a).w*shapeBox(a).h);
    for(const sh of roomList){
      const b=shapeBox(sh),size=M.roomSize(plan,sh),available=b.w-10;if(available<19||b.h<18)continue;
      const font=available>=105?13:available>=55?11:10;ctx.font='bold '+font+'px "Google Sans", Arial, sans-serif';
      const full=sh.label||'Room',max=available-8;
      const generic={washroom:'WC',restroom:'WC',toilet:'WC','storage room':'Storage'},lower=full.toLowerCase(),short=Object.hasOwn(generic,lower)?generic[lower]:null;
      const line=fitText(ctx,short&&ctx.measureText(full).width>max?short:full,max);if(!line)continue;
      const nameLines=[line];if(line!==full&&b.h>=38){
        // Split on word boundaries only; very narrow rooms get a readable
        // abbreviation/ellipsis, never a broken word such as Washr/oom.
        const words=full.split(/\s+/);for(let i=1;i<words.length;i++){const a=words.slice(0,i).join(' '),b=words.slice(i).join(' ');if(ctx.measureText(a).width<=max&&ctx.measureText(b).width<=max){nameLines.splice(0,1,a,b);break;}}
      }
      let dimension='';
      ctx.font='10.5px "Google Sans", Arial, sans-serif';const dim=(sh.proposed?'≈ ':'')+(+size.width.toFixed(2))+' × '+(+size.depth.toFixed(2))+' m',area=(sh.proposed?'≈ ':'')+(+(size.width*size.depth).toFixed(1))+' m²';
      if(b.h>=nameLines.length*(font+1)+22)dimension=[dim,area].find(t=>ctx.measureText(t).width<=available-8)||'';
      // If the measured dimensions cannot fit, keep the room name
      // rather than dropping the entire label.
      for(const d of dimension?[dimension,'']:['']){
        ctx.font='bold '+font+'px "Google Sans", Arial, sans-serif';let w=Math.max(...nameLines.map(t=>ctx.measureText(t).width))+10;
        if(d){ctx.font='10.5px "Google Sans", Arial, sans-serif';w=Math.max(w,ctx.measureText(d).width+10);}
        const h=nameLines.length*(font+1)+(d?13:0)+6;if(w>b.w-10||h>b.h-10)continue;
        const xs=[b.x+5,b.x+b.w-w-5,b.x+(b.w-w)/2],ys=[b.y+5,b.y+b.h-h-5,b.y+(b.h-h)/2];
        const candidates=(sh.roomUse==='circulation'?[ys[2],ys[0],ys[1]]:ys).flatMap(y=>xs.map(x=>({x,y,w,h})));
        const pos=candidates.find(free);if(!pos)continue;occupied.push(pos);rooms.push({...pos,id:sh.id,lines:nameLines,font,dimension:d,accent:tint(sh)[1],active:sh.id===selected});break;
      }
    }
    for(const n of drawing.nodes)if(n!==activeNode)placeDevice(n);
    ctx.restore();return {rooms,devices,occupied,leaders};
  }
  function drawFloorRoomLabel(ctx,p){
    ctx.save();round(ctx,p.x,p.y,p.w,p.h,3,'rgba(255,253,246,.95)',p.active?floorGold:'rgba(116,99,73,.23)',p.active?1.4:.65);
    ctx.fillStyle=p.accent;ctx.fillRect(p.x+1,p.y+3,2,p.h-6);
    ctx.font='bold '+p.font+'px "Google Sans", Arial, sans-serif';ctx.fillStyle=floorInk;ctx.textAlign='left';p.lines.forEach((t,i)=>ctx.fillText(t,p.x+5,p.y+3+p.font+i*(p.font+1)));
    if(p.dimension){ctx.font='10.5px "Google Sans", Arial, sans-serif';ctx.fillStyle=p.accent;ctx.fillText(p.dimension,p.x+5,p.y+p.h-4);}ctx.restore();
  }
  function drawFloorDeviceLabel(ctx,p,emphasis){
    ctx.save();ctx.globalAlpha=emphasis==='floor'&&!p.active?.64:1;if(p.leader){ctx.setLineDash([2,2]);segment(ctx,p.leader[0].x,p.leader[0].y,p.leader[1].x,p.leader[1].y,p.active?floorGold:p.color,.8);ctx.setLineDash([]);}round(ctx,p.x,p.y,p.w,p.h,4,'rgba(255,253,247,.97)',p.active?floorGold:p.color,p.active?1.5:.8);
    ctx.font='bold 11px "Google Sans", Arial, sans-serif';ctx.textAlign='center';ctx.fillStyle=p.color;p.lines.forEach((t,i)=>ctx.fillText(t,p.x+p.w/2,p.y+12+i*12));ctx.restore();
  }
  function floorRfKey(a){
    if(!a?.rf?.cells.length)return [];
    const v=a.settings,metric=v.rfView==='sinr'&&v.interference?'SINR '+v.sinrTarget+' dB':v.rfView==='snr'?'SNR '+v.snrTarget+' dB':v.rfView==='redundancy'?'Second AP '+v.target+' dBm':'RSSI '+v.target+' dBm';
    return [['#208f55','At / above '+metric],['#e7a824','Within 10 dB below'],['#c5373e','More than 10 dB below']];
  }
  // Scale remains legible at any pan/zoom. The editor grid and this
  // viewport-only aid are never embedded in the exported diagrams.
  function floorViewportScale(ctx,plan,t){
    const px=M.floorGeometry(plan).scale*t.scale,limit=Math.min(110,t.w*.35)/px;if(!Number.isFinite(limit)||limit<=0||t.h<36)return;
    const unit=10**Math.floor(Math.log10(limit)),m=[5,2,1].map(v=>v*unit).find(v=>v<=limit)||unit*.5,len=m*px,x=12,y=t.h-31,label=Number(m.toPrecision(3))+' m';
    ctx.save();ctx.font='bold 11px "Google Sans", Arial, sans-serif';ctx.textAlign='left';
    round(ctx,x-5,y-3,Math.max(len,ctx.measureText(label).width)+14,28,4,'rgba(255,253,244,.94)','#cfb88b',.8);
    ctx.fillStyle=floorInk;ctx.fillText(label,x,y+9);segment(ctx,x,y+17,x+len,y+17,floorInk,1.5);segment(ctx,x,y+13,x,y+21,floorInk,1.2);segment(ctx,x+len,y+13,x+len,y+21,floorInk,1.2);ctx.restore();
  }
  function diagram(canvas,key,drawing,plan,blueprint,selected,options={}){
    const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas is unavailable.');
    const W=1000,H=600,res=options.resolution===2?2:1;canvas.width=W*res;canvas.height=H*res;ctx.scale(res,res);
    if(!options.transparent){ctx.fillStyle='#fffdf8';ctx.fillRect(0,0,W,H);}
    const engineering=key==='visual'&&!options.skipEngineering?M.engineeringAnalysis(plan,drawing):null;
    const styled=key==='visual'&&drawing.scaled,emphasis=styled&&['floor','network'].includes(options.emphasis)?options.emphasis:'combined';
    const f=styled?M.floorGeometry(plan):null;
    if(key==='visual'){
      const f=drawing.scaled?M.floorGeometry(plan):{x:30,y:44,w:940,h:512};
      if(styled)floorPlane(ctx,f,!!blueprint,drawing.outline);
      if(blueprint){const scale=Math.min(f.w/blueprint.width,f.h/blueprint.height),w=blueprint.width*scale,h=blueprint.height*scale,b=drawing.scaled?M.blueprintGeometry(plan,blueprint.width,blueprint.height,options.blueprintPlacement):{x:f.x+(f.w-w)/2,y:f.y+(f.h-h)/2,w,h,opacity:.66};ctx.globalAlpha=b.opacity;ctx.drawImage(blueprint,b.x,b.y,b.w,b.h);ctx.globalAlpha=1;}
      if(styled){for(const sh of drawing.shapes||[])if(roomMark(sh))floorZone(ctx,sh,!!blueprint,emphasis);if(options.preview&&roomMark(options.preview))floorZone(ctx,options.preview,!!blueprint,emphasis);
        // Continue the editor grid across the modelled floor under objects.
        // Preview/export use the same architectural fills without dots.
        if(options.floorGrid&&!options.grid){ctx.save();ctx.fillStyle='rgba(106,91,63,.14)';ctx.beginPath();for(let x=Math.ceil(f.x/20)*20;x<f.x+f.w;x+=20)for(let y=Math.ceil(f.y/20)*20;y<f.y+f.h;y+=20){ctx.moveTo(x+.8,y);ctx.arc(x,y,.8,0,Math.PI*2);}ctx.fill();ctx.restore();}
      }
      if(engineering?.rf?.cells.length){ctx.save();if(styled&&drawing.outline){outlinePath(ctx,f,drawing.outline);ctx.clip();}for(const c of engineering.rf.cells){ctx.fillStyle={target:'rgba(32,143,85,.26)',marginal:'rgba(231,168,36,.35)',weak:'rgba(197,55,62,.28)'}[c.level];ctx.fillRect(c.x,c.y,c.w+.1,c.h+.1);}ctx.restore();}
      if(styled)floorDimensions(ctx,f);else{ctx.strokeStyle='#a99564';ctx.lineWidth=2;ctx.strokeRect(f.x,f.y,f.w,f.h);}
    }
    // Draw zones and drawing annotations behind the cables and device symbols.
    const layer={Rectangle:0,Room:0,Furniture:1,Obstacle:1,Wall:2,Window:3,Door:3,Passage:4,Line:4,Dimension:5,Text:5};const marks=[...(drawing.shapes||[])].sort((a,b)=>(layer[a.type]??5)-(layer[b.type]??5));if(options.preview)marks.push(options.preview);
    for(const sh of marks){
      if(styled&&floorMark(ctx,sh,f,sh.id===selected,!!blueprint,emphasis))continue;
      const x=Math.min(sh.x1,sh.x2),y=Math.min(sh.y1,sh.y2),w=Math.abs(sh.x2-sh.x1),h=Math.abs(sh.y2-sh.y1);
      ctx.strokeStyle=selected===sh.id?'#CC8700':'#8B7751';ctx.fillStyle=selected===sh.id?'rgba(233,184,47,.15)':'rgba(240,233,211,.36)';ctx.lineWidth=selected===sh.id?3:1.5;
      const rect=['Rectangle','Room','Obstacle'].includes(sh.type),roomMark=sh.type==='Room'||sh.type==='Rectangle'&&!!sh.roomUse,scaled=key==='visual'&&drawing.scaled;
      if(sh.type==='Obstacle'){ctx.fillStyle='rgba(155,66,45,.20)';ctx.strokeStyle=selected===sh.id?'#CC8700':'#9b422d';ctx.lineWidth=2;}
      if(rect){if(sh.roomUse){const fills={work:'rgba(218,226,206,.28)',meeting:'rgba(235,216,171,.30)',it:'rgba(202,218,222,.35)',reception:'rgba(237,209,172,.28)',circulation:'rgba(255,250,235,.18)',flex:'rgba(233,224,200,.22)'};ctx.fillStyle=fills[sh.roomUse]||'rgba(235,226,205,.28)';ctx.strokeStyle=selected===sh.id?'#CC8700':'rgba(145,122,82,.45)';}
        ctx.fillRect(x,y,w,h);ctx.strokeRect(x,y,w,h);if(sh.type==='Room'){ctx.lineWidth=2.5;ctx.strokeRect(x,y,w,h);}}
      if(sh.type==='Furniture'){
        ctx.save();ctx.strokeStyle=selected===sh.id?'#CC8700':'#9b8865';ctx.fillStyle='rgba(255,253,244,.76)';ctx.lineWidth=selected===sh.id?2.5:1.2;ctx.fillRect(x,y,w,h);ctx.strokeRect(x,y,w,h);
        if(sh.furnitureKind==='desk'){const crossW=w>=h;ctx.fillStyle='rgba(150,176,170,.45)';if(crossW){ctx.fillRect(x+w*.33,y+h*.1,w*.34,h*.26);ctx.strokeRect(x+w*.33,y+h*.1,w*.34,h*.26);ctx.beginPath();ctx.arc(x+w/2,y+h+Math.min(h*.48,w*.19),Math.min(h*.3,w*.17),0,Math.PI*2);ctx.stroke();}else{ctx.fillRect(x+w*.1,y+h*.33,w*.26,h*.34);ctx.strokeRect(x+w*.1,y+h*.33,w*.26,h*.34);ctx.beginPath();ctx.arc(x+w+Math.min(w*.48,h*.19),y+h/2,Math.min(w*.3,h*.17),0,Math.PI*2);ctx.stroke();}}
        if(sh.furnitureKind==='meeting'||sh.furnitureKind==='table'){const horizontal=w>=h,span=horizontal?w:h,unit=Math.min(horizontal?h:w,span/3),chairs=Math.min(6,Math.max(2,Math.floor(span/Math.max(unit*.7,1))));for(let j=0;j<chairs;j++){const px=x+w*(j+.5)/chairs,py=y+h*(j+.5)/chairs,r=unit*.19;for(const sign of [-1,1]){ctx.beginPath();ctx.arc(horizontal?px:x+w*(sign<0?-.22:1.22),horizontal?y+h*(sign<0?-.22:1.22):py,r,0,Math.PI*2);ctx.stroke();}}}
        if(sh.furnitureKind==='rack'||sh.furnitureKind==='storage'){for(let j=1;j<=3;j++){ctx.beginPath();ctx.moveTo(x+w*.12,y+h*j/4);ctx.lineTo(x+w*.88,y+h*j/4);ctx.stroke();}}
        ctx.restore();
      }
      if(sh.type==='Door'||sh.type==='Window'){const dx=sh.x2-sh.x1,dy=sh.y2-sh.y1,len=Math.hypot(dx,dy);if(len>0){ctx.save();ctx.translate(sh.x1,sh.y1);ctx.rotate(Math.atan2(dy,dx));ctx.strokeStyle=sh.type==='Door'?'#947043':'#487b97';if(sh.proposed){ctx.strokeStyle='#fffdf4';ctx.lineWidth=scaled?Math.max(5,Math.min(12,M.floorGeometry(plan).scale*.22)):5;ctx.beginPath();ctx.moveTo(1,0);ctx.lineTo(len-1,0);ctx.stroke();ctx.strokeStyle=sh.type==='Door'?'#947043':'#487b97';}ctx.lineWidth=2;ctx.beginPath();if(sh.type==='Door'){const swing=sh.doorSwing===1?1:-1;ctx.moveTo(len,0);ctx.arc(0,0,len,0,swing*Math.PI/2,swing<0);ctx.lineTo(0,0);}else{ctx.moveTo(0,0);ctx.lineTo(len,0);ctx.moveTo(0,4);ctx.lineTo(len,4);ctx.moveTo(0,-4);ctx.lineTo(len,-4);}ctx.stroke();ctx.restore();}}
      if(sh.type==='Dimension'){const dx=sh.x2-sh.x1,dy=sh.y2-sh.y1,len=Math.hypot(dx,dy);if(len){ctx.save();ctx.translate(sh.x1,sh.y1);ctx.rotate(Math.atan2(dy,dx));ctx.beginPath();ctx.moveTo(0,-6);ctx.lineTo(0,6);ctx.moveTo(0,0);ctx.lineTo(len,0);ctx.moveTo(len,-6);ctx.lineTo(len,6);ctx.stroke();ctx.restore();}if(scaled){ctx.fillStyle=C.ink;ctx.font='bold 12px "Google Sans", Arial, sans-serif';ctx.textAlign='center';ctx.fillText((len/M.floorGeometry(plan).scale).toFixed(2)+' m',(sh.x1+sh.x2)/2,(sh.y1+sh.y2)/2-7);ctx.textAlign='left';}}
      if(rect&&!roomMark&&scaled&&w>45&&h>35){const size=M.roomSize(plan,sh);ctx.font='11px "Google Sans", Arial, sans-serif';ctx.fillStyle=C.muted;ctx.fillText((sh.type==='Rectangle'||sh.proposed?'≈ ':'')+size.width.toFixed(2)+' × '+size.depth.toFixed(2)+' m',x+7,y+30,Math.max(12,w-14));}
      if(sh.type==='Passage'){ctx.strokeStyle='#27815d';ctx.lineWidth=5;ctx.setLineDash([6,4]);ctx.beginPath();ctx.moveTo(sh.x1,sh.y1);ctx.lineTo(sh.x2,sh.y2);ctx.stroke();ctx.setLineDash([]);}
      if(sh.type==='Line'||sh.type==='Wall'){ctx.lineWidth=sh.type==='Wall'?Math.max(4,Math.min(18,(sh.wallThickness||0)*(scaled?M.floorGeometry(plan).scale:1))):2;if(sh.type==='Wall')ctx.strokeStyle=selected===sh.id?'#CC8700':sh.proposed?'#867457':'#514936';ctx.beginPath();ctx.moveTo(sh.x1,sh.y1);ctx.lineTo(sh.x2,sh.y2);ctx.stroke();}
      if(sh.label&&!roomMark){ctx.font='bold 12px "Google Sans", Arial, sans-serif';ctx.fillStyle=C.ink;ctx.textAlign='left';const limit=rect?Math.max(16,w-14):210;
        const tx=rect?x+7:Math.max(10,Math.min(780,x+4)),ty=rect?y+16:Math.min(575,y-5);
        ctx.fillText(wrap(ctx,sh.label,limit)[0],tx,Math.max(38,ty),limit);}
    }
    if(styled&&drawing.outline){ctx.save();outlinePath(ctx,f,drawing.outline);ctx.strokeStyle='#a37329';ctx.lineWidth=2;ctx.setLineDash([5,3]);ctx.stroke();ctx.restore();outlineDimensions(ctx,f,drawing.outline);}
    // Room labels sit above furniture, not behind it. Use a compact backing
    // and measured text width instead of horizontally compressing long names.
    for(const sh of styled?[]:marks.filter(roomMark)){
      const x=Math.min(sh.x1,sh.x2),y=Math.min(sh.y1,sh.y2),w=Math.abs(sh.x2-sh.x1),h=Math.abs(sh.y2-sh.y1),limit=w-14;
      if(limit<18||h<19)continue;ctx.save();ctx.textAlign='left';ctx.font='bold 12px "Google Sans", Arial, sans-serif';
      let name=sh.label||'Room';if(ctx.measureText(name).width>limit){while(name.length>1&&ctx.measureText(name+'…').width>limit)name=name.slice(0,-1);name+='…';}
      const scaled=key==='visual'&&drawing.scaled,size=scaled?M.roomSize(plan,sh):null,dim=size?(sh.type==='Rectangle'||sh.proposed?'≈ ':'')+size.width.toFixed(2)+' × '+size.depth.toFixed(2)+' m':'';
      let width=ctx.measureText(name).width;ctx.font='11px "Google Sans", Arial, sans-serif';const showDim=!!dim&&h>=39&&ctx.measureText(dim).width<=limit;if(showDim)width=Math.max(width,ctx.measureText(dim).width);
      ctx.fillStyle='rgba(255,253,248,.93)';ctx.fillRect(x+4,y+4,Math.min(w-8,width+6),showDim?31:17);
      ctx.font='bold 12px "Google Sans", Arial, sans-serif';ctx.fillStyle=C.ink;ctx.fillText(name,x+7,y+16,limit);
      if(showDim){ctx.font='11px "Google Sans", Arial, sans-serif';ctx.fillStyle=C.muted;ctx.fillText(dim,x+7,y+29,limit);}ctx.restore();
    }
    if(options.grid){ctx.fillStyle='rgba(106,91,63,.28)';for(let x=20;x<W;x+=20)for(let y=40;y<H;y+=20){ctx.beginPath();ctx.arc(x,y,1,0,Math.PI*2);ctx.fill();}}
    if(key==='visual'&&options.wallCandidates?.length){ctx.lineWidth=3;ctx.setLineDash([7,4]);for(const [i,c] of options.wallCandidates.entries()){ctx.strokeStyle=c.checked?'#27815d':'#a54d0b';ctx.beginPath();if(c.type==='Room')ctx.rect(c.x1,c.y1,c.x2-c.x1,c.y2-c.y1);else{ctx.moveTo(c.x1,c.y1);ctx.lineTo(c.x2,c.y2);}ctx.stroke();const x=(c.x1+c.x2)/2,y=(c.y1+c.y2)/2;ctx.font='bold 12px "Google Sans", Arial, sans-serif';ctx.fillStyle='#fffdf8';ctx.fillRect(x-11,y-17,22,16);ctx.fillStyle='#703b15';ctx.textAlign='center';ctx.fillText(String(i+1),x,y-5);ctx.textAlign='left';}ctx.setLineDash([]);}
    if(key==='visual'&&options.cadPreview?.length){ctx.save();ctx.strokeStyle='#bd6719';ctx.fillStyle='#9c510d';ctx.lineWidth=2.5;ctx.setLineDash([5,3]);ctx.font='11px "Google Sans", Arial, sans-serif';for(const sh of options.cadPreview){if(sh.type==='Text'){ctx.fillText(sh.label,sh.x1,sh.y1,200);continue;}ctx.beginPath();if(['Room','Obstacle'].includes(sh.type))ctx.rect(sh.x1,sh.y1,sh.x2-sh.x1,sh.y2-sh.y1);else{ctx.moveTo(sh.x1,sh.y1);ctx.lineTo(sh.x2,sh.y2);}ctx.stroke();}ctx.restore();}
    const labels=styled?floorLabelLayout(ctx,drawing,marks,plan,selected):null;
    const nodes=new Map(drawing.nodes.map(n=>[n.id,n])),focus=options.glass&&nodes.has(selected),records=[],routeMap=new Map((engineering?.routes||[]).map(r=>[r.index,r]));
    for(const [index,edge] of drawing.links.entries()){
      const a=nodes.get(edge.from),b=nodes.get(edge.to);if(!a||!b)continue;
      const routed=routeMap.get(index);
      if(routed&&!routed.path)continue; // unresolved links remain in the schedule, not misleading straight runs
      const route=routed?.path||edgeRoute(key,a,b,edge,drawing.nodes),incident=focus&&(edge.from===selected||edge.to===selected);records.push({index,edge,route,incident});
      ctx.strokeStyle=edge.style==='Fibre'?'#386D91':edge.style==='VPN'?'#81528C':edge.style==='Wireless'?'#64814F':'#9D8756';
      ctx.save();ctx.globalAlpha=focus&&!incident ? .33 : 1;if(styled){
        if(emphasis==='floor'&&!incident)ctx.globalAlpha=Math.min(ctx.globalAlpha,.36);
        ctx.strokeStyle=edge.style==='Fibre'?'#397b9b':edge.style==='VPN'?'#81528c':edge.style==='Wireless'?'#53754e':'#ac7826';
        ctx.lineJoin='round';ctx.lineCap='round';
        if(routed||edge.style){const color=ctx.strokeStyle;ctx.strokeStyle='rgba(255,253,242,.90)';ctx.lineWidth=routed?4.2:3.2;ctx.beginPath();ctx.moveTo(route[0].x,route[0].y);for(const pt of route.slice(1))ctx.lineTo(pt.x,pt.y);ctx.stroke();ctx.strokeStyle=color;}
      }
      ctx.lineWidth=(routed?2.5:styled?1.7:key==='visual'?1.4:2)+(incident?1.2:0);ctx.setLineDash(!routed&&(edge.style==='Wireless'||edge.style==='VPN'||key==='visual'&&!edge.style)?[6,4]:[]);
      ctx.beginPath();ctx.moveTo(route[0].x,route[0].y);for(const pt of route.slice(1))ctx.lineTo(pt.x,pt.y);ctx.stroke();ctx.setLineDash([]);
      ctx.restore();
    }
    const recordMap=new Map(records.map(r=>[r.index,r]));
    for(const l of linkLabelLayout(ctx,key,drawing,records,labels?.occupied||[],selected,labels?.leaders||[])){
      const {incident}=recordMap.get(l.index);ctx.save();ctx.globalAlpha=focus&&!incident ? .33 : styled&&emphasis==='floor'&&!incident ? .58 : 1;
      round(ctx,l.x,l.y,l.w,l.h,3,'#fffdf8','#d4c2a1',.65);ctx.fillStyle=C.ink;ctx.font='12px "Google Sans", Arial, sans-serif';ctx.textAlign='center';ctx.fillText(l.text,l.x+l.w/2,l.y+13);ctx.restore();
    }
    if(styled)for(const label of labels.rooms)drawFloorRoomLabel(ctx,label);
    for(const n of drawing.nodes){
      const {w,h}=nodeBounds(key,n),x=n.x-w/2,y=n.y-h/2,active=selected===n.id,color=symbolColor(n.type);
      if(styled){
        const asset=(drawing.icons||[]).find(a=>a.id===n.iconId);ctx.save();ctx.globalAlpha=emphasis==='floor'&&!active ? .65 : 1;
        const g=ctx.createLinearGradient(x,y,x+w,y+h);g.addColorStop(0,'rgba(255,255,255,.98)');g.addColorStop(1,'rgba(248,237,217,.87)');
        ctx.shadowColor=active?'rgba(187,117,24,.58)':'rgba(61,45,22,.24)';ctx.shadowBlur=active?11:5;ctx.shadowOffsetY=active?0:2;
        round(ctx,x,y,w,h,7,g,active?floorGold:color,active?2.7:1.45);ctx.shadowBlur=0;ctx.shadowOffsetY=0;
        round(ctx,x+3,y+3,w-6,h-6,5,null,'rgba(255,255,255,.88)',.9);
        const iconSize=options.viewport?20:24;if(!customIcon(ctx,asset,n.x,n.y-1,iconSize+1))icon(ctx,n.type,n.x,n.y-1,iconSize,color);
        round(ctx,n.x-6,y+h-4,12,2.3,1.1,color,null);
        ctx.restore();continue;
      }
      ctx.fillStyle=n.type==='Room'?'#F6EBCB':'#FFFFFF';ctx.strokeStyle=active?'#CC8700':'#CBB989';ctx.lineWidth=active?3:1.4;
      if(options.glass){const grad=ctx.createLinearGradient(x,y,x+w,y+h);grad.addColorStop(0,'rgba(255,255,255,.91)');grad.addColorStop(.5,'rgba(255,252,237,.55)');grad.addColorStop(1,'rgba(241,226,181,.62)');ctx.fillStyle=grad;ctx.shadowColor=active?'rgba(216,147,17,.65)':'rgba(177,138,43,.40)';ctx.shadowBlur=active?15:9;}
      ctx.beginPath();ctx.roundRect(x,y,w,h,8);ctx.fill();ctx.stroke();ctx.shadowBlur=0;
      const asset=(drawing.icons||[]).find(a=>a.id===n.iconId),drawIcon=(ix,iy,size)=>{if(!customIcon(ctx,asset,ix,iy,size))icon(ctx,n.type,ix,iy,size,color);};
      if(key==='visual'){
        drawIcon(n.x,n.y,options.viewport?20:24);ctx.textAlign='center';ctx.font='bold 10px "Google Sans", Arial, sans-serif';const label=wrap(ctx,n.label,74).slice(0,2);label.forEach((l,i)=>{const tw=Math.min(76,ctx.measureText(l).width);ctx.fillStyle='rgba(255,253,244,.86)';ctx.fillRect(n.x-tw/2-2,y+h+1+i*11,tw+4,12);ctx.fillStyle=C.ink;ctx.fillText(l,n.x,y+h+10+i*11,76);});
      }else{
        ctx.fillStyle=color;ctx.globalAlpha=.09;ctx.beginPath();ctx.roundRect(x+7,y+13,39,46,6);ctx.fill();ctx.globalAlpha=1;drawIcon(x+26.5,y+h/2,options.viewport?26:31);
        ctx.textAlign='left';ctx.fillStyle=color;ctx.font='bold 10px "Google Sans", Arial, sans-serif';ctx.fillText((asset?'CUSTOM ICON':n.type.toUpperCase()),x+53,y+18,w-61);
        ctx.font='bold 12px "Google Sans", Arial, sans-serif';ctx.fillStyle=C.ink;const lines=wrap(ctx,n.label,w-61);lines.slice(0,3).forEach((l,i)=>ctx.fillText(i===2&&lines.length>3?l.slice(0,-1)+'…':l,x+53,y+34+i*13,w-61));
      }
      ctx.textAlign='left';
    }
    if(styled)for(const label of labels.devices)drawFloorDeviceLabel(ctx,label,emphasis);
    if(!(styled&&options.viewport)){const keyItems=floorRfKey(engineering);if(keyItems.length){ctx.font='11px "Google Sans", Arial, sans-serif';let x=24;const y=590;for(const [color,label] of keyItems){ctx.fillStyle=color;ctx.fillRect(x,y-10,10,10);ctx.fillStyle=C.ink;ctx.fillText(label,x+15,y-1);x+=ctx.measureText(label).width+28;}}}
    if(styled&&options.viewport)return;
    ctx.fillStyle=C.muted;ctx.font='12px "Google Sans", Arial, sans-serif';
    ctx.fillText(key==='visual'?(blueprint?(options.blueprintPlacement&&drawing.scaled?'User-aligned reference · verify measurements':'Reference image not calibrated · manual placement'):drawing.scaled?(drawing.shapes||[]).some(s=>s.proposed)?'Proposed floor programme · verify dimensions and walls':'Scaled geometry from supplied envelope · verify measurements':'Illustrative zones · indicative placement · not to scale'):key==='logical'?'Logical topology · representative site':'Physical inventory and connectivity · representative site',20,20);
    ctx.textAlign='right';ctx.fillText('Sri Ranga Tech Solutions · preliminary',980,20);ctx.textAlign='left';if(key==='visual'&&drawing.scaled){const f=M.floorGeometry(plan),m=[1,2,5,10,20,50].filter(n=>n*f.scale<=135).at(-1)||.5,len=m*f.scale;ctx.strokeStyle='#8b7751';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(24,560);ctx.lineTo(24+len,560);ctx.moveTo(24,556);ctx.lineTo(24,565);ctx.moveTo(24+len,556);ctx.lineTo(24+len,565);ctx.stroke();ctx.fillStyle=C.ink;ctx.font='11px "Google Sans", Arial, sans-serif';ctx.fillText(m+' m',24,551);}
  }
  function report(plan,drawings,notes,blueprintPlacement){
    const {r}=plan, relevant=['site',...M.groupMap[plan.mode]];
    const requirements=M.fields.filter(f=>relevant.includes(f[6])).map(([k,label])=>[label,String(r[k])]);
    const rows=[
      ['Requirements', [['Project',r.project||M.modes[plan.mode][0]+' project'],['Customer context',r.description||'Not specified'],['Representative room labels',r.rooms||'Not specified'],...requirements]],
      ['Sizing and analysis',plan.metrics.map(m=>[m.label,m.value+' — '+m.detail])],
      ['Indicative bill of materials',plan.bom.map(b=>[b.name, b.qty+' '+b.unit+' — '+b.spec])],
      ['Security architecture',plan.security.map((x,i)=>[String(i+1),x])],
      ['Assumptions',plan.assumptions.map((x,i)=>[String(i+1),x])],
      ['Validation and open risks',plan.risks.map((x,i)=>[String(i+1),x])],
      ['Deployment and acceptance plan',plan.actions.map((x,i)=>[String(i+1),x])],
      ['Customer / engineer notes',[['Notes',notes||'No additional notes.'],['Diagram readability','Dense views may shorten or omit display labels to keep symbols and routes clear. Use the Diagram schedules for complete object and connection names.'],...(blueprintPlacement&&drawings.visual.scaled?[['Reference image alignment','User-supplied width '+blueprintPlacement.width+' m; offsets '+blueprintPlacement.left+' m, '+blueprintPlacement.top+' m; not surveyed.']]:[]),...M.roomOverlaps(drawings.visual).map(([a,b])=>['Room overlap to review',a+' / '+b])]],
      ...(drawings.visual.outline?[['Measured outline', [['Scope','User-defined draft footprint. Sizing still uses supplied bounding envelope; review actual occupied area, exterior walls, room and device positions. Outline is not a surveyed wall or certified slab.'],['Area and perimeter',((o)=>o.area.toFixed(2)+' m² · '+o.perimeter.toFixed(2)+' m')(M.floorOutline(drawings.visual.outline,plan))],...drawings.visual.outline.map((p,i,a)=>['Edge '+(i+1),p.x.toFixed(3)+', '+p.y.toFixed(3)+' m → '+a[(i+1)%a.length].x.toFixed(3)+', '+a[(i+1)%a.length].y.toFixed(3)+' m · '+Math.hypot(p.x-a[(i+1)%a.length].x,p.y-a[(i+1)%a.length].y).toFixed(3)+' m'])]]]:[]),
      ...layoutRows(plan,drawings.visual),
      ...bimRows(plan,drawings.visual),
      ...engineeringRows(plan,drawings.visual),
      ...buildingRows(plan,drawings.visual),
      ['Diagram schedules',Object.entries(drawings).flatMap(([key,d])=>d.nodes.map(n=>[M.diagramNames[key]+' / '+n.type,n.label+' (X '+Math.round(n.x)+', Y '+Math.round(n.y)+')'+(n.iconId?' — custom icon: '+(d.icons||[]).find(a=>a.id===n.iconId)?.name:'')]).concat(d.links.map(l=>[M.diagramNames[key]+' / connection',d.nodes.find(n=>n.id===l.from).label+' ↔ '+d.nodes.find(n=>n.id===l.to).label+(l.label?' — '+l.label:'')+(l.style?' ('+l.style+')':'')+(l.fromPort||l.toPort?' · '+(l.fromPort||'auto').toUpperCase()+' → '+(l.toPort||'auto').toUpperCase():'')])).concat((d.shapes||[]).map(sh=>[M.diagramNames[key]+' / '+sh.type,(sh.label||'Drawing annotation')+(key==='visual'&&d.scaled&&['Room','Rectangle'].includes(sh.type)?' — '+(sh.type==='Rectangle'?'estimated ':'')+M.roomSize(plan,sh).width.toFixed(2)+' × '+M.roomSize(plan,sh).depth.toFixed(2)+' m':key==='visual'&&d.scaled&&['Dimension','Wall','Door','Window'].includes(sh.type)?' — '+(Math.hypot(sh.x2-sh.x1,sh.y2-sh.y1)/M.floorGeometry(plan).scale).toFixed(2)+' m':'')])))],
    ];
    return {title:M.modes[plan.mode][0],date:new Date().toLocaleDateString('en-IN',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Asia/Kolkata'}).replaceAll('/','-'),rows,disclaimer:plan.disclaimer};
  }
  const encode=v=>new TextEncoder().encode(v);
  function bytesFromURL(url){const binary=atob(url.split(',')[1]);return Uint8Array.from(binary,c=>c.charCodeAt(0));}
  function combine(parts){const total=parts.reduce((a,b)=>a+b.length,0),out=new Uint8Array(total);let offset=0;for(const p of parts){out.set(p,offset);offset+=p.length;}return out;}
  function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
  function logoData(img=document.querySelector('.brand img'),size=180){
    if(!img||!img.complete||!img.naturalWidth)return '';
    try{const c=document.createElement('canvas');c.width=size;c.height=size;c.getContext('2d').drawImage(img,0,0,size,size);return c.toDataURL('image/png');}catch{return '';}
  }
  // The round Sri Ranga logo used on the controlled documents; falls back to the small logo in the page header if it cannot be loaded.
  function loadLogo(){return new Promise(done=>{const i=new Image(),fallback=()=>done(document.querySelector('.brand img')||null);i.onload=()=>done(i);i.onerror=fallback;i.src='/assets/store/report-logo.png';});}
  function diagramImages(plan,drawings,blueprint,blueprintPlacement){
    const images=Object.keys(M.diagramNames).map(k=>{const c=document.createElement('canvas');diagram(c,k,drawings[k],plan,k==='visual'?blueprint:null,null,{blueprintPlacement,resolution:k==='visual'?2:1});return {key:k,canvas:c,url:c.toDataURL('image/png')};});if(drawings.visual.engineering?.routing&&drawings.visual.engineering?.route3d&&drawings.visual.scaled){const c=document.createElement('canvas');diagram3d(c,drawings.visual,plan);images.push({key:'tray3d',title:'Height-aware cable review',canvas:c,url:c.toDataURL('image/png')});}if(drawings.visual.building?.floors.length){const c=document.createElement('canvas');building3d(c,plan,drawings.visual.building,{clashes:true,coordination:!!drawings.visual.building.coordination});images.push({key:'building3d',title:'Multi-floor cable routing review',canvas:c,url:c.toDataURL('image/png')});const cfg=drawings.visual.building.rfReview;if(cfg){try{const a=M.buildingRf(plan,drawings.visual.building,cfg.floor,cfg.band),rf=document.createElement('canvas');buildingRfView(rf,plan,drawings.visual.building,a);images.push({key:'buildingrf',title:'Multi-floor RF propagation review',canvas:rf,url:rf.toDataURL('image/png')});}catch(err){/* Report includes explicit unavailable reason. */}}}for(const [i,r] of (drawings.visual.building?.coordination?.racks||[]).entries()){const c=document.createElement('canvas');rackElevation(c,r);images.push({key:'rack'+i,title:'Rack elevation · '+r.label,canvas:c,url:c.toDataURL('image/png')});}return images;
  }
  const D={green:'#0F3B24',gold:'#E9B62E',darkGold:'#B07A0A',cream:'#FBF3D5',label:'#F6E7A3',paper:'#FFFDF5',maroon:'#6A1400',ink:'#2A1A10',muted:'#6E5B45',line:'#E2D4A0',white:'#FFFFFF'};
  const projectLabel=rep=>rep.rows[0]?.[1]?.find(r=>r[0]==='Project')?.[1]||rep.title+' project';
  const docMeta=rep=>[['Project',projectLabel(rep)],['Prepared date',rep.date],['Document status','DRAFT · Preliminary planning estimate'],['Prepared by',issuerFor(rep).displayName],...issuerReportRows(rep),['Review','Customer / Sri Ranga engineering verification required']];
  function htmlDoc(rep,images,logo){
    const sections=rep.rows.slice(0,-1).map(([name,rows])=>'<section><h2>'+esc(name)+'</h2>'+table(rows)+'</section>').join('');
    function table(rows){return '<table><tbody>'+rows.map(([a,b])=>'<tr><th scope="row">'+esc(a)+'</th><td>'+esc(b).replace(/\n/g,'<br>')+'</td></tr>').join('')+'</tbody></table>';}
    return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; img-src data:; style-src &apos;unsafe-inline&apos;; base-uri &apos;none&apos;"><title>'+esc(rep.title)+'</title><style>@page{size:A4;margin:21mm 16mm 18mm}*{box-sizing:border-box}body{font:10pt Calibri,Carlito,Arial,sans-serif;color:#2a1a10;margin:24px auto;max-width:790px;padding:0 18px;background:white}header,footer{display:flex;justify-content:space-between;align-items:center;gap:12px;background:#0f3b24;color:#fbf3d5;padding:7px 12px;border-bottom:3px solid #e9b62e}header strong{font:700 13pt Cambria,Caladea,Georgia,serif}header small{display:block;font-size:7pt;color:#e9b62e}header aside{text-align:right;font:10pt Cambria,Caladea,Georgia,serif}footer{font-size:8pt;border:0;border-top:2px solid #e9b62e}h1,h2{font-family:Cambria,Caladea,Georgia,serif;color:#6a1400}h1{font-size:24pt;margin:7px 0}h2{font-size:11.5pt;margin:16px 0 6px;break-after:avoid}table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:9pt}td,th{border:1px solid #e2d4a0;padding:5px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{width:29%;background:#f6e7a3;color:#6a1400}td{background:#fffdf5}td:nth-child(2){font-weight:normal}.cover{text-align:center;padding:24px 0 16px;border-bottom:2px solid #e9b62e;margin-bottom:8px}.cover img{width:70px;height:70px;object-fit:contain}.cover small{display:block;color:#b07a0a;font-size:8.5pt;font-weight:bold}.cover p{font:italic 10.5pt Cambria,Caladea,Georgia,serif;color:#6e5b45;margin:5px 0}p.notice{padding:8px;background:#fbf3d5;border:1px solid #e9b62e;font-size:9pt}section{margin:12px 0}img{max-width:100%;height:auto}figure{margin:18px 0;break-inside:avoid}figcaption{font-size:9pt;color:#6e5b45;margin-top:5px}@media(max-width:480px){body{padding:0 10px}header{align-items:flex-start;flex-direction:column}header aside{text-align:left}h1{font-size:20pt}}@media print{body{margin:0;padding:0}header,footer,th,td,.notice{print-color-adjust:exact;-webkit-print-color-adjust:exact}tr{break-inside:avoid}}</style></head><body><header><div><strong>SRI RANGA TECH SOLUTIONS</strong><small>NETWORKING &amp; SECURITY SOLUTIONS</small></div><aside>Preliminary solution plan<br><small>Draft · '+esc(rep.date)+'</small></aside></header><main contenteditable="true"><div class="cover">'+(logo?'<img alt="Sri Ranga logo" src="'+logo+'">':'')+'<small>ENGINEERING &amp; SOLUTION PLAN – DRAFT</small><h1>'+esc(rep.title)+'</h1><p>Requirement analysis, architecture and engineering schedules</p></div>'+table(docMeta(rep))+'<p class="notice">'+esc(rep.disclaimer)+'</p>'+sections+images.map(im=>'<figure><h2>'+esc(im.title||M.diagramNames[im.key])+'</h2><img alt="'+esc(im.title||M.diagramNames[im.key])+'" src="'+im.url+'"><figcaption>Concept only; validate placement and connections.</figcaption></figure>').join('')+'<section><h2>Diagram schedules</h2>'+table(rep.rows.at(-1)[1])+'</section></main><footer>'+footer+'<span>Draft · Not an issued quotation</span></footer></body></html>';
  }
  // Minimal PDF 1.4 encoder, one high-resolution JPEG per A4 page; no untrusted PDF operators.
  function pdfBytes(images){
    const parts=[],offsets=[0];let offset=0;
    const put=v=>{const b=typeof v==='string'?encode(v):v;parts.push(b);offset+=b.length;};
    const obj=(id,head,stream)=>{offsets[id]=offset;put(id+' 0 obj\n'+head);if(stream){put('\nstream\n');put(stream);put('\nendstream');}put('\nendobj\n');};
    put('%PDF-1.4\n');
    obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
    obj(2,'<< /Type /Pages /Count '+images.length+' /Kids ['+images.map((_,i)=>(3+3*i)+' 0 R').join(' ')+'] >>');
    images.forEach((im,i)=>{
      const p=3+3*i, data=im.data||bytesFromURL(im.toDataURL('image/jpeg',.93));
      obj(p,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im '+(p+1)+' 0 R >> >> /Contents '+(p+2)+' 0 R >>');
      obj(p+1,'<< /Type /XObject /Subtype /Image /Width '+im.width+' /Height '+im.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+data.length+' >>',data);
      const content=encode('q\n595.28 0 0 841.89 0 0 cm\n/Im Do\nQ\n');
      obj(p+2,'<< /Length '+content.length+' >>',content);
    });
    const start=offset;put('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');offsets.slice(1).forEach(o=>put(String(o).padStart(10,'0')+' 00000 n \n'));put('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');return combine(parts);
  }
  // Canvas coordinates are approximately two pixels per PDF point (A4).
  // Font aliases load the exact font files used by src/documents/pdf.js.
  const docFont=(size,serif=false,bold=false)=> (bold?'700 ':'400 ')+(size*2)+'px '+(serif?'"SRS Report Serif", Cambria, Caladea, Georgia, serif':'"SRS Report Sans", Calibri, Carlito, Arial, sans-serif');
  // Report structure shared by the PDF and Word exports: cover, document information, document control, contents, numbered sections, sign-off.
  // Mirrors the Sri Ranga controlled documents (e.g. SRTS-DOC-049): green cover with gold frame, green running header and footer,
  // maroon serif titles, cream label columns, green table header rows, "Page x of y".
  // Fetch only the issuer identity (never the project or customer data). Cache it in
  // memory once the page loads so the existing local exporter can work offline afterwards.
  const ISSUER_NAME='Sri Ranga Enterprises, trading as Sri Ranga Tech Solutions';
  let issuerCache=null,issuerPending=null;
  function loadDocumentIssuer(){
    if(issuerCache)return Promise.resolve(issuerCache);
    if(!issuerPending)issuerPending=fetch('/api/v1/document-issuer',{credentials:'omit',cache:'no-store'})
      .then(r=>{if(!r.ok)throw Error('Could not retrieve document issuer details. Try again when connected.');return r.json();})
      .then(v=>{if(v?.displayName!==ISSUER_NAME||!/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(v.gstin)||v.pan!==v.gstin.slice(2,12))throw Error('Document issuer details are unavailable. Please try again.');
        return issuerCache=Object.freeze({displayName:ISSUER_NAME,gstin:v.gstin,pan:v.pan});})
      .finally(()=>{issuerPending=null;});
    return issuerPending;
  }
  const issuerFor=rep=>rep.issuer||issuerCache||{displayName:ISSUER_NAME};
  const issuerReportRows=rep=>{const v=issuerFor(rep);return v.gstin&&v.pan?[['Issuer GSTIN',v.gstin],['Issuer PAN',v.pan]]:[];};
  const issuerTaxLine=rep=>{const v=issuerFor(rep);return v.gstin&&v.pan?'GSTIN: '+v.gstin+'  |  PAN: '+v.pan:'';};
  if(typeof root.fetch==='function'&&typeof root.document!=='undefined')loadDocumentIssuer().catch(()=>{});
  const ADDRESS='Bengaluru, Karnataka, India  |  www.sri-ranga.com';
  const SERVICES=['Networking  •  Cybersecurity  •  Firewall & UTM  •  Wireless','Surveillance  •  Server & Storage  •  AMC & Support'];
  const FOOT_NOTE='DRAFT DOCUMENT  |  Sri Ranga Tech Solutions  |  Preliminary planning estimate – verify before use';
  const HEADS={'Requirements':['Requirement','Value'],'Sizing and analysis':['Measure','Result'],'Indicative bill of materials':['Item','Quantity and specification'],'Customer / engineer notes':['Topic','Note']};
  const CONTROL_HEAD=['Version','Date','Description of change','Prepared by','Reviewed by'];
  const planRef=rep=>{let h=2166136261;for(const c of JSON.stringify(rep.rows)){h^=c.charCodeAt(0);h=Math.imul(h,16777619)>>>0;}return 'SRS-PLAN-'+rep.date.split('-').reverse().join('')+'-'+h.toString(16).toUpperCase().padStart(8,'0');};
  // Insight layer: turns the planner report rows into an executive summary, KPI tiles, findings, decision cards and a phased plan,
  // so both exports read as a narrative with supporting detail instead of a long list of tables.
  const TOPICS=[[/\bRF\b|Wi-Fi|roaming|coverage|interference/i,'Wireless'],[/\bPoE\b|\bUPS\b|power/i,'Power'],[/firewall|\bVPN\b|\bTLS\b|\bISP\b|\bWAN\b|failover/i,'Network edge'],[/\bRPO\b|\bRTO\b|backup|restore|storage|disk/i,'Data protection'],[/camera|bitrate|retention|recording/i,'Surveillance'],[/cabling|\blink\b|rack/i,'Cabling'],[/compute|vCPU|\bRAM\b|IOPS|workload/i,'Compute']];
  const topicOf=t=>(TOPICS.find(([re])=>re.test(t))||[0,'General'])[1];
  const firstSentence=t=>{const s=t.split(/(?<=[.;])\s/)[0].replace(/[.;]$/,'');return s.length>150?s.slice(0,147).replace(/\s+\S*$/,'')+'…':s;};
  const SIZE_FIRST=['Access switches','Wireless APs','Cabling points','Inspected WAN throughput','PoE floor budget','Recording capacity','Backup capacity','Compute envelope','Year 3 usable primary','VPN capacity','Raw primary disks','Peak camera ingress'];
  const GENERIC_HEAD=rows=>rows.length&&rows.every(r=>/^\d+$/.test(r[0]))?['No.','Statement']:['Item','Detail'];
  function model(rep,images){
    const get=name=>(rep.rows.find(r=>r[0]===name)||[name,[]])[1],ref=planRef(rep),project=projectLabel(rep);
    const req=get('Requirements'),kv=Object.fromEntries(req),metrics=get('Sizing and analysis').map(([label,v])=>{const i=v.indexOf(' — ');return {label,value:i<0?v:v.slice(0,i),detail:i<0?'':v.slice(i+3)};});
    const bom=get('Indicative bill of materials').map(([name,v])=>{const i=v.indexOf(' — ');return [name,i<0?v:v.slice(0,i),i<0?'':v.slice(i+3)];});
    const security=get('Security architecture').map(r=>r[1]),assumptions=get('Assumptions').map(r=>r[1]),risks=get('Validation and open risks').map(r=>r[1]),actions=get('Deployment and acceptance plan').map(r=>r[1]);
    const used=['Requirements','Sizing and analysis','Indicative bill of materials','Security architecture','Assumptions','Validation and open risks','Deployment and acceptance plan','Customer / engineer notes','Diagram schedules'];
    const extras=rep.rows.slice(0,-1).filter(([name])=>!used.includes(name));
    const order=['Executive summary','Requirements','Sizing and analysis',...(images.length?['Diagrams and views']:[]),'Indicative bill of materials','Security architecture','Validation and open risks','Deployment and acceptance plan','Assumptions','Customer / engineer notes',...extras.map(e=>e[0]),'Diagram schedules','Review and sign-off'];
    const at=name=>order.indexOf(name)+1;
    // Executive summary
    const pick=SIZE_FIRST.map(l=>metrics.find(x=>x.label===l)).filter(Boolean),tiles=(pick.length>=3?pick:metrics).slice(0,6);
    const num=k=>kv[k]!==undefined&&kv[k]!==''?kv[k]:null,users=num('Users per site'),sites=+num('Identical sites')||1,floors=num('Floors per site'),area=num('Area per floor (m²)'),reserve=num('Capacity reserve (%)');
    const scope=rep.title+(project===rep.title+' project'?'':' for '+project)+(users?': '+users+' user'+(users==='1'?'':'s')+' per site':'')+(sites>1?' across '+sites+' identical sites':'')+(floors&&area?', '+floors+' floor'+(floors==='1'?'':'s')+' of about '+area+' m²':'')+(reserve?', planned with a '+reserve+'% capacity reserve':'')+'.';
    const findings=[scope];
    if(tiles.length)findings.push('Headline sizing – '+tiles.slice(0,4).map(t=>t.label+' '+t.value).join('; ')+'. Every figure is a concept estimate with its reserve included; see section '+at('Sizing and analysis')+' for the basis of each.');
    if(security.length)findings.push('Security approach – '+firstSentence(security[0])+'. The full zone and access model is in section '+at('Security architecture')+'.');
    if(risks.length)findings.push('Most important item to validate ('+topicOf(risks[0])+') – '+firstSentence(risks[0])+'.');
    if(actions.length)findings.push('Recommended first step – '+firstSentence(actions[0])+'.');
    const topics=[...new Set(risks.map(topicOf))];
    const callout={title:'Decisions to confirm before procurement',lines:[...(topics.length?['Open validation areas: '+topics.join('  ·  ')+'.']:[]),'Each risk, why it matters and what to verify is listed in section '+at('Validation and open risks')+'; the phased verification and acceptance steps are in section '+at('Deployment and acceptance plan')+'.','This plan is not a quotation. Quantities, datasheets, interoperability and costs are confirmed by Sri Ranga engineering after the site review.']};
    const reqHead=req.slice(0,3),reqPairs=req.slice(3);
    const S={
      'Executive summary':[{t:'tiles',items:tiles},{t:'num',items:findings},{t:'callout',...callout}],
      'Requirements':[{t:'text',text:'These are the inputs the plan was sized from. Change any of them in the planner and export again to see the effect on every figure that follows.',muted:true},{t:'kv',rows:reqHead,head:['Project','Detail']},...(reqPairs.length?[{t:'pairs',rows:reqPairs}]:[])],
      'Sizing and analysis':[{t:'text',text:'Results are per site unless stated. Each tile gives the planning result and, beneath it, the rule that produced it.',muted:true},{t:'tiles',items:metrics}],
      'Diagrams and views':[{t:'figs'}],
      'Indicative bill of materials':[{t:'text',text:'Quantities are indicative planning allowances, not a quotation. Use the specification column as the checklist for the site survey.',muted:true},{t:'grid',head:['Item','Quantity','Specification and checks'],widths:[30,16,54],rows:bom,fill:[0],bold:[0,1]}],
      'Security architecture':[{t:'num',items:security}],
      'Validation and open risks':[{t:'text',text:'Items that could change the design or the cost. Resolve them during the site review, before the specification is frozen.',muted:true},{t:'cards',items:risks.map(text=>({tag:topicOf(text),text}))}],
      'Deployment and acceptance plan':[{t:'steps',items:actions.map(a=>{const i=a.indexOf(':');return i>0&&i<=34?{title:a.slice(0,i),text:a.slice(i+1).trim().replace(/^./,c=>c.toUpperCase())}:{title:'',text:a};})}],
      'Assumptions':[{t:'num',items:assumptions,small:true}],
      'Customer / engineer notes':[{t:'kv',rows:get('Customer / engineer notes'),head:['Topic','Note']}],
      ...Object.fromEntries(extras.map(([name,rows])=>[name,[{t:'kv',rows,head:HEADS[name]||GENERIC_HEAD(rows)}]])),
      'Diagram schedules':[{t:'text',text:'Complete object and connection names for every diagram, for engineers and installers.',muted:true},{t:'kv',rows:rep.rows.at(-1)[1],head:['Item','Detail']}],
      'Review and sign-off':[{t:'kv',head:['Role','Name / status'],rows:[['Prepared by','Sri Ranga Tech Solutions (website planner draft) · '+rep.date],['Reviewed by (Sri Ranga engineer)','[REVIEWER – TO BE CONFIRMED]'],['Customer acknowledgement','[TO BE CONFIRMED]']]}]
    };
    return {story:order.map(name=>({name,blocks:S[name]||[]})).filter(s=>s.blocks.length),sched:rep.rows.at(-1)[1],ref,project,
      get list(){return this.story.map(s=>s.name);},
      info:[['Document reference',ref],['Version','Draft – preliminary'],['Issue date',rep.date],['Document status','DRAFT · Preliminary planning estimate'],['Service Provider',issuerFor(rep).displayName],...issuerReportRows(rep),['Customer / project',project],['Review','Customer / Sri Ranga engineering verification required'],['Language / currency','English; Indian Rupees (INR)']],
      control:['Draft',rep.date,'First draft generated by the website planner','Sri Ranga Tech Solutions','[REVIEWER – TO BE CONFIRMED]']};
  }
  const caption=n=>'Figure '+n+' – Illustrative and unverified; confirm actual positions, quantities and connections.';
  // Two passes: the first only counts pages (so every footer can say "Page n of N"), the second draws and encodes them.
  function pdfPages(rep,images,logo){
    const m=model(rep,images),total=pdfBuild(m,rep,images,logo,0).length;
    return pdfBuild(m,rep,images,logo,total);
  }
  function pdfBuild(m,rep,images,logo,total){
    const counting=!total,W=1190,H=1684,left=91,right=W-91,bottom=H-114,pages=[],labelW=292,pad=9,lineH=23,haveLogo=!!(logo&&logo.complete&&logo.naturalWidth);let ctx,y,currentCanvas,open=null;   // open = header of the table being drawn, repeated after a page break
    const shared=counting?Object.assign(document.createElement('canvas'),{width:W,height:H}):null;
    const text=(s,x,z,font,color,max)=>{ctx.font=font;ctx.fillStyle=color;ctx.fillText(s,x,z,max);};
    // Letter-spaced capitals drawn character by character (works in every browser, unlike ctx.letterSpacing).
    function spaced(s,cx,z,font,color,gap){ctx.font=font;ctx.fillStyle=color;const w=[...s].map(c=>ctx.measureText(c).width),all=w.reduce((a,b)=>a+b,0)+gap*(w.length-1),was=ctx.textAlign;ctx.textAlign='left';let x=cx-all/2;[...s].forEach((c,i)=>{ctx.fillText(c,x,z);x+=w[i]+gap;});ctx.textAlign=was;}
    function flush(){if(!currentCanvas)return;pages.push({width:W,height:H,data:counting?null:bytesFromURL(currentCanvas.toDataURL('image/jpeg',.94))});if(!counting){currentCanvas.width=1;currentCanvas.height=1;}currentCanvas=null;}
    function fresh(){flush();currentCanvas=shared||document.createElement('canvas');currentCanvas.width=W;currentCanvas.height=H;ctx=currentCanvas.getContext('2d');ctx.fillStyle=D.white;ctx.fillRect(0,0,W,H);ctx.textAlign='left';}
    function cover(){
      fresh();ctx.fillStyle=D.green;ctx.fillRect(0,0,W,H);ctx.strokeStyle=D.gold;ctx.lineWidth=5;ctx.strokeRect(46,46,W-92,H-92);ctx.lineWidth=1.5;ctx.strokeRect(58,58,W-116,H-116);
      if(haveLogo){try{ctx.drawImage(logo,(W-470)/2,200,470,470);}catch{}}
      ctx.textAlign='center';text('SRI RANGA TECH SOLUTIONS',W/2,810,docFont(27,true,true),D.cream,right-left);
      spaced('NETWORKING & SECURITY SOLUTIONS',W/2,856,docFont(8.5),D.gold,9);
      ctx.fillStyle='rgba(251,243,213,.55)';ctx.fillRect(W/2-190,910,380,2);
      let z=985;ctx.font=docFont(23,true,true);for(const l of wrap(ctx,rep.title,right-left-120)){text(l,W/2,z,docFont(23,true,true),D.cream,right-left-120);z+=52;}
      z+=6;ctx.font=docFont(11);for(const l of wrap(ctx,'Prepared for '+m.project,right-left-160)){text(l,W/2,z,docFont(11),D.cream,right-left-160);z+=30;}
      text('Plan reference '+m.ref+'  |  Prepared '+rep.date,W/2,z+6,docFont(10),D.cream,right-left);z+=62;
      spaced('PRELIMINARY PLAN – DRAFT FOR VERIFICATION',W/2,z,docFont(9,false,true),D.gold,6);z+=54;
      text('Your Network, Always ON. Always Secure.',W/2,z,docFont(11),D.cream,right-left);
      SERVICES.forEach((s,i)=>text(s,W/2,H-232+i*30,docFont(9.5),D.gold,right-left));text(ADDRESS,W/2,H-150,docFont(9),D.white,right-left);text(issuerFor(rep).displayName,W/2,H-117,docFont(10,false,true),D.cream,right-left);text(issuerTaxLine(rep),W/2,H-88,docFont(9),D.cream,right-left);ctx.textAlign='left';
    }
    function page(){
      fresh();ctx.fillStyle=D.green;ctx.fillRect(left,34,right-left,60);ctx.fillRect(left,H-73,right-left,40);ctx.fillStyle=D.gold;ctx.fillRect(left,94,right-left,4);
      const tx=haveLogo?left+76:left+14;if(haveLogo){try{ctx.drawImage(logo,left+14,38,52,52);}catch{}}
      text('SRI RANGA TECH SOLUTIONS',tx,62,docFont(13,true,true),D.cream,640);text('NETWORKING & SECURITY SOLUTIONS',tx+2,82,docFont(7),D.gold,600);
      ctx.textAlign='right';text('Preliminary solution plan',right-14,58,docFont(10,true,true),D.cream,420);text(m.ref+'  |  Draft',right-14,82,docFont(8),D.gold,420);ctx.textAlign='left';
      text(FOOT_NOTE,left+12,H-47,docFont(8),D.cream,800);ctx.textAlign='right';text('Page '+(pages.length+1)+(total?' of '+total:''),right-12,H-47,docFont(8,false,true),D.cream,200);ctx.textAlign='left';y=170;if(open){const f=open;open=null;f();}
    }
    function need(n){if(y+n>bottom)page();}
    function section(label,min=220){ctx.font=docFont(11.5,false,true);const lines=wrap(ctx,label,right-left);need(lines.length*30+min);y+=10;for(const l of lines){text(l,left,y+25,docFont(11.5,false,true),D.green,right-left);y+=30;}ctx.fillStyle=D.gold;ctx.fillRect(left,y+2,64,3);y+=18;}
    function sub(s){ctx.font=docFont(11,true,true);const lines=wrap(ctx,s,right-left);need(lines.length*30+60);for(const l of lines){text(l,left,y+25,docFont(11,true,true),D.maroon,right-left);y+=30;}y+=8;}
    function para(s,color=D.ink,size=10){ctx.font=docFont(size);const lines=wrap(ctx,s,right-left);for(const l of lines){need(26);text(l,left,y+21,docFont(size),color,right-left);y+=26;}y+=12;}
    function head(a,b){const h=lineH+pad*2;need(h+lineH*2+pad*2);ctx.fillStyle=D.green;ctx.fillRect(left,y,right-left,h);text(a,left+pad,y+pad+17,docFont(9,false,true),D.white,labelW-pad*2);text(b,left+labelW+pad,y+pad+17,docFont(9,false,true),D.white,right-left-labelW-pad*2);y+=h;open=()=>head(a,b);}
    function row(a,b,index=0){
      ctx.font=docFont(9,false,true);const al=wrap(ctx,a,labelW-pad*2);ctx.font=docFont(9);const bl=wrap(ctx,b,right-left-labelW-pad*2);
      for(let start=0;start<Math.max(al.length,bl.length);){if(bottom-y<lineH+pad*2)page();const capacity=Math.max(1,Math.floor((bottom-y-pad*2)/lineH)),count=Math.min(capacity,Math.max(al.length,bl.length)-start),aa=al.slice(start,start+count),bb=bl.slice(start,start+count),h=Math.max(aa.length,bb.length)*lineH+pad*2;
        ctx.fillStyle=D.label;ctx.fillRect(left,y,labelW,h);ctx.fillStyle=index%2?D.white:D.paper;ctx.fillRect(left+labelW,y,right-left-labelW,h);ctx.strokeStyle=D.line;ctx.lineWidth=1;ctx.strokeRect(left,y,right-left,h);ctx.beginPath();ctx.moveTo(left+labelW,y);ctx.lineTo(left+labelW,y+h);ctx.stroke();
        if(!aa.length&&start)text('Continued',left+pad,y+pad+17,docFont(9,false,true),D.muted,labelW-pad*2);
        aa.forEach((l,i)=>text(l,left+pad,y+pad+17+i*lineH,docFont(9,false,true),D.maroon,labelW-pad*2));bb.forEach((l,i)=>text(l,left+labelW+pad,y+pad+17+i*lineH,docFont(9),D.ink,right-left-labelW-pad*2));y+=h;start+=count;
      }
    }
    function table(rows,labels){head(labels[0],labels[1]);rows.forEach(([a,b],i)=>row(a,b,i));open=null;y+=14;}
    // Document control: version history in five columns.
    function control(){
      const cols=[110,150,336,200,right-left-796],xs=cols.map((_,i)=>left+cols.slice(0,i).reduce((a,b)=>a+b,0)),h0=lineH+pad*2;
      need(h0+lineH*3+pad*2);ctx.fillStyle=D.green;ctx.fillRect(left,y,right-left,h0);CONTROL_HEAD.forEach((t,i)=>text(t,xs[i]+pad,y+pad+17,docFont(9,false,true),D.white,cols[i]-pad*2));y+=h0;
      const cells=m.control.map((t,i)=>{ctx.font=docFont(9);return wrap(ctx,t,cols[i]-pad*2);}),lines=Math.max(...cells.map(c=>c.length)),h=lines*lineH+pad*2;
      ctx.fillStyle=D.paper;ctx.fillRect(left,y,right-left,h);ctx.strokeStyle=D.line;ctx.lineWidth=1;ctx.strokeRect(left,y,right-left,h);cells.forEach((c,i)=>c.forEach((l,k)=>text(l,xs[i]+pad,y+pad+17+k*lineH,docFont(9),D.ink,cols[i]-pad*2)));y+=h+12;
    }

    const fitFont=(s,size,max,serif=true)=>{let z=size;ctx.font=docFont(z,serif,true);while(z>10&&ctx.measureText(s).width>max){z-=1;ctx.font=docFont(z,serif,true);}return z;};
    // KPI tiles: cream card, gold edge, small-caps label, large serif value, rule that produced it.
    function tiles(items,cols=3){
      const gap=18,w=(right-left-gap*(cols-1))/cols,inner=w-44,pd=16;
      for(let i=0;i<items.length;i+=cols){
        const row=items.slice(i,i+cols);ctx.font=docFont(8.5);const dl=row.map(t=>wrap(ctx,t.detail||'',inner).slice(0,4)),h=pd*2+14+50+14+Math.max(1,...dl.map(l=>l.length))*22;
        need(h+gap);
        row.forEach((t,k)=>{const x=left+k*(w+gap),z=fitFont(t.value,19,inner);ctx.fillStyle=D.paper;ctx.fillRect(x,y,w,h);ctx.strokeStyle=D.line;ctx.lineWidth=1;ctx.strokeRect(x,y,w,h);ctx.fillStyle=D.gold;ctx.fillRect(x,y,7,h);
          text(t.label.toUpperCase(),x+pd+10,y+pd+14,docFont(7.5,false,true),D.maroon,inner);text(t.value,x+pd+10,y+pd+14+44,docFont(z,true,true),D.green,inner);
          dl[k].forEach((l,j)=>text(l,x+pd+10,y+pd+14+44+30+j*22,docFont(8.5),D.muted,inner));});
        y+=h+gap;
      }
    }
    // Numbered paragraphs (1.1, 1.2 …) as in the Sri Ranga controlled documents.
    function numbered(items,sn,small){
      const size=small?9:10,step=small?24:26,tx=left+88;
      items.forEach((t,i)=>{ctx.font=docFont(size);const lines=wrap(ctx,t,right-tx);need(lines.length*step+14);text(sn+'.'+(i+1),left,y+step-5,docFont(size,false,true),D.green,80);lines.forEach((l,k)=>text(l,tx,y+step-5+k*step,docFont(size),small?D.muted:D.ink,right-tx));y+=lines.length*step+(small?6:12);});y+=8;
    }
    function callout(title,lines){
      ctx.font=docFont(9.5);const tx=left+34,w=right-tx-24,wrapped=lines.map(l=>wrap(ctx,l,w-24)),h=70+wrapped.reduce((a,l)=>a+l.length*26+8,0);
      need(h+16);ctx.fillStyle=D.label;ctx.fillRect(left,y,right-left,h);ctx.strokeStyle=D.gold;ctx.lineWidth=1.5;ctx.strokeRect(left,y,right-left,h);ctx.fillStyle=D.maroon;ctx.fillRect(left,y,10,h);
      text(title,tx,y+40,docFont(11.5,true,true),D.maroon,w);let z=y+74;wrapped.forEach(ls=>{ls.forEach((l,k)=>{if(!k)text('•',tx,z,docFont(9.5,false,true),D.maroon,20);text(l,tx+24,z,docFont(9.5),D.ink,w-24);z+=26;});z+=8;});y+=h+18;
    }
    // Decision cards: tag pill + statement on a cream card with a maroon edge.
    function cards(items){
      items.forEach((c,i)=>{ctx.font=docFont(9.5);const tx=left+30,w=right-tx-24,lines=wrap(ctx,c.text,w),h=lines.length*26+66;need(h+14);
        ctx.fillStyle=D.paper;ctx.fillRect(left,y,right-left,h);ctx.strokeStyle=D.line;ctx.lineWidth=1;ctx.strokeRect(left,y,right-left,h);ctx.fillStyle=D.maroon;ctx.fillRect(left,y,10,h);
        ctx.font=docFont(7.5,false,true);const tw=ctx.measureText(c.tag.toUpperCase()).width+28;round(ctx,tx,y+16,tw,30,15,D.green);text(c.tag.toUpperCase(),tx+14,y+36,docFont(7.5,false,true),D.cream,tw);
        ctx.textAlign='right';text('Item '+(i+1),right-18,y+36,docFont(8,false,true),D.muted,160);ctx.textAlign='left';lines.forEach((l,k)=>text(l,tx,y+76+k*26,docFont(9.5),D.ink,w));y+=h+14;});y+=6;
    }
    // Phased plan: numbered green markers joined by a gold line.
    function steps(items){
      const cx=left+32,tx=left+96,w=right-tx;
      items.forEach((s,i)=>{ctx.font=docFont(9.5);const lines=wrap(ctx,s.text,w),h=(s.title?34:0)+lines.length*26+26;need(h+4);
        if(i<items.length-1){ctx.fillStyle=D.gold;ctx.fillRect(cx-1.5,y+30,3,h-4);}
        ctx.beginPath();ctx.arc(cx,y+26,25,0,Math.PI*2);ctx.fillStyle=D.green;ctx.fill();ctx.lineWidth=3;ctx.strokeStyle=D.gold;ctx.stroke();ctx.textAlign='center';text(String(i+1),cx,y+35,docFont(14,true,true),D.cream,40);ctx.textAlign='left';
        let z=y+30;if(s.title){text(s.title,tx,z,docFont(11,true,true),D.maroon,w);z+=34;}lines.forEach((l,k)=>text(l,tx,z+k*26,docFont(9.5),D.ink,w));y+=h;});y+=10;
    }
    // Generic multi-column table (BOM, requirement pairs). Rows never split; the green header repeats on a new page.
    function gridTable(head,weights,rows,{fill=[],bold=[]}={}){
      const total=weights.reduce((a,b)=>a+b,0),ws=weights.map(x=>(right-left)*x/total),xs=ws.map((_,i)=>left+ws.slice(0,i).reduce((a,b)=>a+b,0)),h0=lineH+pad*2;
      const header=()=>{need(h0+lineH*3);ctx.fillStyle=D.green;ctx.fillRect(left,y,right-left,h0);head.forEach((t,i)=>text(t,xs[i]+pad,y+pad+17,docFont(9,false,true),D.white,ws[i]-pad*2));y+=h0;open=header;};
      if(head)header();
      rows.forEach((r,ri)=>{const cells=r.map((t,i)=>{ctx.font=docFont(9,false,bold.includes(i));return wrap(ctx,String(t),ws[i]-pad*2);}),h=Math.max(...cells.map(c=>c.length))*lineH+pad*2;
        if(y+h>bottom)page();
        r.forEach((_,i)=>{ctx.fillStyle=fill.includes(i)?D.label:ri%2?D.white:D.paper;ctx.fillRect(xs[i],y,ws[i],h);});ctx.strokeStyle=D.line;ctx.lineWidth=1;ctx.strokeRect(left,y,right-left,h);xs.slice(1).forEach(x=>{ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x,y+h);ctx.stroke();});
        cells.forEach((c,i)=>c.forEach((l,k)=>text(l,xs[i]+pad,y+pad+17+k*lineH,docFont(9,false,bold.includes(i)),fill.includes(i)?D.maroon:bold.includes(i)?D.green:D.ink,ws[i]-pad*2)));y+=h;});
      open=null;y+=16;
    }
    function figures(sn){let f=0;for(const im of images){f++;const aspect=im.canvas.width/im.canvas.height,w=Math.min(right-left,1050*aspect),h=w/aspect;need(h+146);sub(sn+'.'+f+'  '+(im.title||M.diagramNames[im.key]));ctx.drawImage(im.canvas,left+(right-left-w)/2,y,w,h);y+=h+10;para(caption(f),D.muted,9);}}
    function block(b,sn){
      if(b.t==='tiles')tiles(b.items);else if(b.t==='num')numbered(b.items,sn,b.small);else if(b.t==='callout')callout(b.title,b.lines);
      else if(b.t==='cards')cards(b.items);else if(b.t==='steps')steps(b.items);else if(b.t==='figs')figures(sn);
      else if(b.t==='text')para(b.text,b.muted?D.muted:D.ink,9.5);else if(b.t==='kv')table(b.rows,b.head);
      else if(b.t==='pairs'){gridTable(null,[27,23,27,23],b.rows.reduce((a,r,i)=>{if(i%2)a[a.length-1].push(...r);else a.push([...r]);return a;},[]).map(r=>[...r,...Array(4-r.length).fill('')]),{fill:[0,2],bold:[0,2]});}
      else if(b.t==='grid')gridTable(b.head,b.widths,b.rows,b);
    }
    cover();page();
    if(haveLogo){try{ctx.drawImage(logo,(W-170)/2,y,170,170);y+=170+16;}catch{}}
    ctx.textAlign='center';text('ENGINEERING & SOLUTION PLAN – DRAFT',W/2,y+16,docFont(8.5,false,true),D.darkGold,right-left);y+=34;
    ctx.font=docFont(24,true,true);for(const l of wrap(ctx,rep.title,right-left)){text(l,W/2,y+47,docFont(24,true,true),D.maroon,right-left);y+=55;}
    text('Requirement analysis, architecture and engineering schedules',W/2,y+20,docFont(10.5),D.muted,right-left);ctx.textAlign='left';y+=39;ctx.fillStyle=D.gold;ctx.fillRect(left,y,right-left,3);y+=22;
    m.info.forEach(([a,b],i)=>row(a,b,i));y+=18;
    ctx.font=docFont(9);{const lines=wrap(ctx,rep.disclaimer,right-left-32),h=lines.length*lineH+24;need(h+20);ctx.fillStyle=D.label;ctx.fillRect(left,y,right-left,h);ctx.strokeStyle=D.gold;ctx.lineWidth=1.5;ctx.strokeRect(left,y,right-left,h);lines.forEach((l,i)=>text(l,left+16,y+12+17+i*lineH,docFont(9),D.ink,right-left-32));y+=h+22;}
    sub('Document Control');control();
    sub('Contents');{const half=Math.ceil(m.list.length/2),colX=[left+8,left+(right-left)/2+8];m.list.forEach((n,i)=>{const c=i<half?0:1,r=i<half?i:i-half;text((i+1)+'.  '+n,colX[c],y+22+r*30,docFont(9.5),D.ink,(right-left)/2-24);});y+=half*30+22;}
    page();
    m.story.forEach((st,i)=>{section((i+1)+'.  '+st.name.toUpperCase(),st.blocks[0].t==='figs'?1000:220);st.blocks.forEach(b=>block(b,i+1));});
    flush();return pages;
  }
  // Downloadable .docx with editable paragraphs/tables and inline diagram images, using ZIP store (no runtime library).
  function crc32(data){let c=0xffffffff;for(const v of data){c^=v;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
  function zip(files){
    const local=[],central=[];let offset=0,centralSize=0;
    for(const [name,value] of Object.entries(files)){
      const n=encode(name),d=typeof value==='string'?encode(value):value,crc=crc32(d);
      const h=new Uint8Array(30),v=new DataView(h.buffer);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint32(14,crc,true);v.setUint32(18,d.length,true);v.setUint32(22,d.length,true);v.setUint16(26,n.length,true);
      local.push(h,n,d);
      const ch=new Uint8Array(46),cv=new DataView(ch.buffer);cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint32(16,crc,true);cv.setUint32(20,d.length,true);cv.setUint32(24,d.length,true);cv.setUint16(28,n.length,true);cv.setUint32(42,offset,true);central.push(ch,n);centralSize+=ch.length+n.length;offset+=h.length+n.length+d.length;
    }
    const end=new Uint8Array(22),ev=new DataView(end.buffer);ev.setUint32(0,0x06054b50,true);ev.setUint16(8,Object.keys(files).length,true);ev.setUint16(10,Object.keys(files).length,true);ev.setUint32(12,centralSize,true);ev.setUint32(16,offset,true);return combine([...local,...central,end]);
  }
  const xml=s=>esc(String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,''));
  function docx(rep,images,logo){
    const declaration='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',ns='http://schemas.openxmlformats.org/',w=ns+'wordprocessingml/2006/main',rel=ns+'officeDocument/2006/relationships/',width=10092,labelW=2927,m=model(rep,images);
    const color=k=>D[k].slice(1);
    const run=(text,{bold=false,col='ink',size=20,font='Calibri',italic=false,gap=0}={})=>'<w:r><w:rPr><w:rFonts w:ascii="'+font+'" w:hAnsi="'+font+'" w:cs="'+font+'" w:eastAsia="'+font+'"/>'+(bold?'<w:b/>':'')+(italic?'<w:i/>':'')+'<w:color w:val="'+color(col)+'"/>'+(gap?'<w:spacing w:val="'+gap+'"/>':'')+'<w:sz w:val="'+size+'"/><w:szCs w:val="'+size+'"/></w:rPr>'+String(text).split('\n').map((line,i)=>(i?'<w:br/>':'')+'<w:t xml:space="preserve">'+xml(line)+'</w:t>').join('')+'</w:r>';
    const p=(text,o={})=>'<w:p><w:pPr>'+(o.style?'<w:pStyle w:val="'+o.style+'"/>':'')+(o.keep?'<w:keepNext/><w:keepLines/>':'')+(o.rule?'<w:pBdr><w:bottom w:val="single" w:sz="18" w:space="6" w:color="'+color('gold')+'"/></w:pBdr>':'')+'<w:spacing w:before="'+(o.before??0)+'" w:after="'+(o.after??90)+'" w:line="250" w:lineRule="auto"/>'+(o.align?'<w:jc w:val="'+o.align+'"/>':'')+'</w:pPr>'+run(text,o)+'</w:p>';
    const heading=(label,n)=>p(n+'.  '+label.toUpperCase(),{bold:true,col:'green',size:25,style:'Heading1',before:300,after:100,keep:true});
    const sub=t=>p(t,{bold:true,col:'maroon',font:'Cambria',size:23,style:'Heading2',before:200,after:70,keep:true});
    const borders='<w:tblBorders>'+['top','left','bottom','right','insideH','insideV'].map(x=>'<w:'+x+' w:val="single" w:sz="4" w:color="'+color('line')+'"/>').join('')+'</w:tblBorders>';
    const cell=(body,wid,fill,extra='')=>'<w:tc><w:tcPr><w:tcW w:w="'+wid+'" w:type="dxa"/>'+(fill?'<w:shd w:val="clear" w:fill="'+color(fill)+'"/>':'')+extra+'<w:vAlign w:val="center"/></w:tcPr>'+body+'</w:tc>';
    const grid=(...a)=>'<w:tblGrid>'+a.map(x=>'<w:gridCol w:w="'+x+'"/>').join('')+'</w:tblGrid>';
    const tp=border=>'<w:tblPr><w:tblW w:w="'+width+'" w:type="dxa"/>'+border+'<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="65" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="65" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr>';
    // Table with an optional green header row (repeats on every page) and a cream label column.
    const gt=(widths,headRow,rows,labelFirst=true)=>'<w:tbl>'+tp(borders)+grid(...widths)+(headRow?'<w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>'+headRow.map((h,i)=>cell(p(h,{bold:true,col:'white',size:18,after:0}),widths[i],'green')).join('')+'</w:tr>':'')
      +rows.map((r,ri)=>'<w:tr><w:trPr><w:cantSplit/></w:trPr>'+r.map((v,i)=>cell(i===0&&labelFirst?p(v,{bold:true,col:'maroon',size:18,after:0}):p(v,{size:18,after:0}),widths[i],i===0&&labelFirst?'label':ri%2?'white':'paper')).join('')+'</w:tr>').join('')+'</w:tbl>';
    const two=[labelW,width-labelW];
    const pic=(id,cx,cy,o={})=>'<w:p><w:pPr>'+(o.cover?'':'<w:keepNext/>')+'<w:jc w:val="center"/><w:spacing w:before="'+(o.before??0)+'" w:after="'+(o.after??100)+'"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="'+cx+'" cy="'+cy+'"/><wp:docPr id="'+id+'" name="Plan image '+id+'"/><a:graphic><a:graphicData uri="'+ns+'drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="'+id+'" name="Plan image"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId'+(o.rid??id)+'"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'+cx+'" cy="'+cy+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
    const imgs=images.map(im=>im.url);if(logo)imgs.push(logo);const logoRid=imgs.length;
    const namespaces=' xmlns:w="'+w+'" xmlns:r="'+ns+'officeDocument/2006/relationships" xmlns:wp="'+ns+'drawingml/2006/wordprocessingDrawing" xmlns:a="'+ns+'drawingml/2006/main" xmlns:pic="'+ns+'drawingml/2006/picture"';
    // Running header: round logo beside the brand name (left), document title and reference (right) – as in the Sri Ranga documents.
    const hw=logo?[900,5750,width-6650]:[0,6650,width-6650];
    const header=declaration+'<w:hdr'+namespaces+'><w:tbl>'+tp('<w:tblBorders><w:bottom w:val="single" w:sz="18" w:color="'+color('gold')+'"/></w:tblBorders>')+grid(...hw.filter(x=>x))+'<w:tr>'+(logo?cell(pic(logoRid+300,500000,500000,{rid:logoRid,after:0,cover:true}),hw[0],'green'):'')+cell(p('SRI RANGA TECH SOLUTIONS',{font:'Cambria',bold:true,col:'cream',size:26,after:0})+p('NETWORKING & SECURITY SOLUTIONS',{col:'gold',size:14,after:0}),hw[1],'green')+cell(p('Preliminary solution plan',{font:'Cambria',bold:true,col:'cream',size:20,align:'right',after:0})+p(m.ref+'  |  Draft',{col:'gold',size:16,align:'right',after:0}),hw[2],'green')+'</w:tr></w:tbl><w:p><w:pPr><w:spacing w:after="0"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p></w:hdr>';
    const field=name=>'<w:fldSimple w:instr=" '+name+' "><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:color w:val="'+color('cream')+'"/><w:sz w:val="16"/></w:rPr><w:t>1</w:t></w:r></w:fldSimple>';
    const footRight='<w:p><w:pPr><w:spacing w:after="0"/><w:jc w:val="right"/></w:pPr>'+run('Page ',{col:'cream',size:16})+field('PAGE')+run(' of ',{col:'cream',size:16})+field('NUMPAGES')+'</w:p>';
    const foot=declaration+'<w:ftr'+namespaces+'><w:tbl>'+tp('<w:tblBorders><w:top w:val="single" w:sz="12" w:color="'+color('gold')+'"/></w:tblBorders>')+grid(7950,width-7950)+'<w:tr>'+cell(p(FOOT_NOTE,{col:'cream',size:16,after:0}),7950,'green')+cell(footRight,width-7950,'green')+'</w:tr></w:tbl><w:p><w:pPr><w:spacing w:after="0"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p></w:ftr>';
    const styles=declaration+'<w:styles xmlns:w="'+w+'"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="20"/><w:szCs w:val="20"/><w:color w:val="'+color('ink')+'"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="90" w:line="250" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:keepLines/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:b/><w:sz w:val="25"/><w:color w:val="'+color('green')+'"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:keepLines/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:rFonts w:ascii="Cambria" w:hAnsi="Cambria"/><w:b/><w:sz w:val="23"/><w:color w:val="'+color('maroon')+'"/></w:rPr></w:style></w:styles>';
    // Cover: one full-page green cell (zero margins) inside a gold double page border, like the Sri Ranga report covers. No header or footer on this section.
    const cc=(t,o)=>p(t,{align:'center',...o});
    const frameW=10706,frame=['top','left','bottom','right'].map(x=>'<w:'+x+' w:val="double" w:sz="12" w:space="0" w:color="'+color('gold')+'"/>').join('');
    const coverBody=(logo?pic(logoRid+100,3000000,3000000,{rid:logoRid,before:1700,after:0,cover:true}):'<w:p><w:pPr><w:spacing w:before="1700" w:after="0"/></w:pPr></w:p>')
      +cc('SRI RANGA TECH SOLUTIONS',{font:'Cambria',bold:true,col:'cream',size:52,before:500,after:60})+cc('NETWORKING & SECURITY SOLUTIONS',{col:'gold',size:17,gap:110,after:0})
      +cc(issuerFor(rep).displayName,{col:'cream',size:18,before:160,after:40})+(issuerTaxLine(rep)?cc(issuerTaxLine(rep),{col:'cream',size:17,after:0}):'')+cc('_______________',{col:'muted',size:18,before:80,after:0})
      +cc(rep.title,{font:'Cambria',bold:true,col:'cream',size:46,before:520,after:120})+cc('Prepared for '+m.project,{col:'cream',size:22,before:180,after:40})+cc('Plan reference '+m.ref+'  |  Prepared '+rep.date,{col:'cream',size:20,after:0})
      +cc('PRELIMINARY PLAN – DRAFT FOR VERIFICATION',{bold:true,col:'gold',size:18,gap:90,before:420,after:0})+cc('Your Network, Always ON. Always Secure.',{col:'cream',size:22,before:420,after:0})
      +SERVICES.map((s,i)=>cc(s,{col:'gold',size:19,before:i?40:1100,after:0})).join('')+cc(ADDRESS,{col:'white',size:18,before:300,after:0});
    const tiny='<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>';
    const framed='<w:tbl><w:tblPr><w:tblW w:w="'+frameW+'" w:type="dxa"/><w:tblBorders>'+frame+'</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="1000" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="1000" w:type="dxa"/></w:tblCellMar></w:tblPr>'+grid(frameW)+'<w:tr><w:trPr><w:trHeight w:val="15500" w:hRule="exact"/></w:trPr><w:tc><w:tcPr><w:tcW w:w="'+frameW+'" w:type="dxa"/></w:tcPr>'+coverBody+'</w:tc></w:tr></w:tbl>'+tiny;
    const coverCell='<w:tc><w:tcPr><w:tcW w:w="11906" w:type="dxa"/><w:shd w:val="clear" w:fill="'+color('green')+'"/><w:tcMar><w:top w:w="620" w:type="dxa"/><w:left w:w="600" w:type="dxa"/><w:right w:w="600" w:type="dxa"/></w:tcMar></w:tcPr>'+framed+'</w:tc>';
    const coverSection='<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="0" w:right="0" w:bottom="0" w:left="0" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:pPr></w:p>';
    const cover='<w:tbl><w:tblPr><w:tblW w:w="11906" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr>'+grid(11906)+'<w:tr><w:trPr><w:trHeight w:val="16790" w:hRule="exact"/></w:trPr>'+coverCell+'</w:tr></w:tbl>'+coverSection;
    const half=Math.ceil(m.list.length/2),contents='<w:tbl>'+tp('<w:tblBorders/>')+grid(width/2,width/2)+'<w:tr>'+[m.list.slice(0,half),m.list.slice(half)].map((col,c)=>cell(col.map((t,i)=>p((c*half+i+1)+'.  '+t,{size:19,after:30})).join('')||p('',{after:0}),width/2)).join('')+'</w:tr></w:tbl>';
    const notice='<w:tbl>'+tp('<w:tblBorders>'+['top','left','bottom','right'].map(x=>'<w:'+x+' w:val="single" w:sz="8" w:color="'+color('gold')+'"/>').join('')+'</w:tblBorders>')+grid(width)+'<w:tr>'+cell(p(rep.disclaimer,{size:18,after:0}),width,'label')+'</w:tr></w:tbl>';
    const titleBlock=(logo?pic(logoRid+200,1500000,1500000,{rid:logoRid,after:60}):'')+p('ENGINEERING & SOLUTION PLAN – DRAFT',{bold:true,col:'darkGold',size:17,align:'center',after:70,keep:true})+p(rep.title,{bold:true,col:'maroon',font:'Cambria',size:48,align:'center',keep:true})+p('Requirement analysis, architecture and engineering schedules',{italic:true,col:'muted',font:'Cambria',size:21,align:'center',after:120,keep:true,rule:true})+p('',{after:80});
    // Block renderers shared in structure with the PDF: KPI tiles, numbered paragraphs, callouts, decision cards, phased plan, tables.
    const sp=n=>'<w:p><w:pPr><w:spacing w:before="0" w:after="'+n+'" w:line="20" w:lineRule="exact"/></w:pPr></w:p>';
    const cx=(body,wid,{fill,borders,mar,top}={})=>'<w:tc><w:tcPr><w:tcW w:w="'+wid+'" w:type="dxa"/>'+(borders?'<w:tcBorders>'+borders+'</w:tcBorders>':'')+(fill?'<w:shd w:val="clear" w:fill="'+color(fill)+'"/>':'')+(mar?'<w:tcMar><w:top w:w="'+mar+'" w:type="dxa"/><w:left w:w="'+(mar+40)+'" w:type="dxa"/><w:bottom w:w="'+mar+'" w:type="dxa"/><w:right w:w="'+mar+'" w:type="dxa"/></w:tcMar>':'')+'<w:vAlign w:val="'+(top?'top':'center')+'"/></w:tcPr>'+body+'</w:tc>';
    const edge=(k,sz,c)=>'<w:'+k+' w:val="single" w:sz="'+sz+'" w:space="0" w:color="'+color(c)+'"/>';
    const frameB=(lead,c)=>edge('top',4,'line')+edge('left',lead,c)+edge('bottom',4,'line')+edge('right',4,'line');
    const noB='<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>';
    const tilesW=(items,cols=3)=>{const gap=140,cw=Math.floor((width-gap*(cols-1))/cols),ws=[];for(let i=0;i<cols;i++){if(i)ws.push(gap);ws.push(cw);}
      let out='';for(let i=0;i<items.length;i+=cols){const row=items.slice(i,i+cols);while(row.length<cols)row.push(null);
        out+='<w:tbl>'+tp(noB)+grid(...ws)+'<w:tr><w:trPr><w:cantSplit/></w:trPr>'+row.map((t,k)=>(k?cx('<w:p><w:pPr><w:spacing w:after="0"/></w:pPr></w:p>',gap):'')+(t?cx(p(t.label.toUpperCase(),{bold:true,col:'maroon',size:15,after:20,keep:true})+p(t.value,{bold:true,col:'green',font:'Cambria',size:t.value.length>16?26:36,after:30,keep:true})+p(t.detail||'',{col:'muted',size:16,after:0}),cw,{fill:'paper',borders:frameB(36,'gold'),mar:90,top:true}):cx(p('',{after:0}),cw))).join('')+'</w:tr></w:tbl>'+sp(140);}
      return out;};
    const numW=(items,sn,small)=>items.map((t,i)=>'<w:p><w:pPr><w:keepLines/><w:spacing w:before="0" w:after="'+(small?60:110)+'" w:line="250" w:lineRule="auto"/><w:ind w:left="760" w:hanging="760"/></w:pPr>'+run(sn+'.'+(i+1),{bold:true,col:'green',size:small?17:20})+'<w:r><w:tab/></w:r>'+run(t,{size:small?17:20,col:small?'muted':'ink'})+'</w:p>').join('')+sp(80);
    const calloutW=(title,lines)=>'<w:tbl>'+tp('<w:tblBorders>'+['top','left','bottom','right'].map(x=>edge(x,x==='left'?48:8,x==='left'?'maroon':'gold')).join('')+'</w:tblBorders>')+grid(width)+'<w:tr><w:trPr><w:cantSplit/></w:trPr>'+cx(p(title,{bold:true,col:'maroon',font:'Cambria',size:23,after:60,keep:true})+lines.map(l=>'<w:p><w:pPr><w:spacing w:before="0" w:after="60"/><w:ind w:left="300" w:hanging="300"/></w:pPr>'+run('•',{bold:true,col:'maroon',size:19})+'<w:r><w:tab/></w:r>'+run(l,{size:19})+'</w:p>').join(''),width,{fill:'label',mar:120,top:true})+'</w:tr></w:tbl>'+sp(140);
    const white='<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="single" w:sz="48" w:space="0" w:color="FFFFFF"/><w:insideV w:val="nil"/></w:tblBorders>';
    const cardsW=items=>'<w:tbl>'+tp(white)+grid(140,width-140)+items.map((c,i)=>'<w:tr><w:trPr><w:cantSplit/></w:trPr>'+cx(p('',{after:0}),140,{fill:'maroon'})+cx(p(c.tag.toUpperCase()+'   ·   Item '+(i+1),{bold:true,col:'green',size:15,after:40,keep:true})+p(c.text,{size:19,after:0}),width-140,{fill:'paper',mar:90,top:true})+'</w:tr>').join('')+'</w:tbl>'+sp(140);
    const stepsW=items=>'<w:tbl>'+tp(white)+grid(760,width-760)+items.map((st,i)=>'<w:tr><w:trPr><w:cantSplit/></w:trPr>'+cx(p(String(i+1),{bold:true,col:'cream',font:'Cambria',size:30,align:'center',after:0}),760,{fill:'green'})+cx((st.title?p(st.title,{bold:true,col:'maroon',font:'Cambria',size:22,after:30,keep:true}):'')+p(st.text,{size:19,after:0}),width-760,{fill:'paper',mar:90})+'</w:tr>').join('')+'</w:tbl>'+sp(140);
    // Multi-column table with a repeating green header; fill/bold choose label-style columns.
    const gx=(widths,head,rows,{fill=[],bold=[]}={})=>'<w:tbl>'+tp(borders)+grid(...widths)+(head?'<w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>'+head.map((h,i)=>cell(p(h,{bold:true,col:'white',size:18,after:0}),widths[i],'green')).join('')+'</w:tr>':'')
      +rows.map((r,ri)=>'<w:tr><w:trPr><w:cantSplit/></w:trPr>'+r.map((v,i)=>cell(p(v,{bold:bold.includes(i),col:fill.includes(i)?'maroon':bold.includes(i)?'green':'ink',size:18,after:0}),widths[i],fill.includes(i)?'label':ri%2?'white':'paper')).join('')+'</w:tr>').join('')+'</w:tbl>'+sp(120);
    const figsW=sn=>images.map((im,i)=>{const aspect=im.canvas?im.canvas.width/im.canvas.height:5/3;return sub(sn+'.'+(i+1)+'  '+(im.title||M.diagramNames[im.key]))+pic(i+1,Math.round(Math.min(6000000,6500000*aspect)),Math.round(Math.min(6500000,6000000/aspect)))+p(caption(i+1),{col:'muted',size:18,italic:true});}).join('');
    const blockW=(b,sn)=>b.t==='tiles'?tilesW(b.items):b.t==='num'?numW(b.items,sn,b.small):b.t==='callout'?calloutW(b.title,b.lines):b.t==='cards'?cardsW(b.items):b.t==='steps'?stepsW(b.items)
      :b.t==='figs'?figsW(sn):b.t==='text'?p(b.text,{col:b.muted?'muted':'ink',size:19,after:110}):b.t==='kv'?gt(two,b.head,b.rows)+p('',{after:60})
      :b.t==='pairs'?gx([2300,2746,2300,2746],null,b.rows.reduce((a,r,i)=>{if(i%2)a[a.length-1].push(...r);else a.push([...r]);return a;},[]).map(r=>[...r,...Array(4-r.length).fill('')]),{fill:[0,2],bold:[0,2]})
      :b.t==='grid'?gx(b.widths.map(x=>Math.round(width*x/100)),b.head,b.rows,b):'';
    const titleBody=titleBlock+gt(two,null,m.info)+p('',{after:120})+notice+sub('Document Control')+gt([1100,1500,3300,2100,2092],CONTROL_HEAD,[m.control],false)+sub('Contents')+contents+'<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    const body=titleBody+m.story.map((st,i)=>heading(st.name,i+1)+st.blocks.map(b=>blockW(b,i+1)).join('')).join('');
    const doc=declaration+'<w:document'+namespaces+'><w:body>'+cover+body+'<w:sectPr><w:headerReference w:type="default" r:id="rIdHeader"/><w:footerReference w:type="default" r:id="rIdFooter"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1701" w:right="907" w:bottom="1134" w:left="907" w:header="340" w:footer="397" w:gutter="0"/></w:sectPr></w:body></w:document>';
    const override=(part,type)=>'<Override PartName="/word/'+part+'.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.'+type+'+xml"/>';
    const relationship=(id,type,target)=>'<Relationship Id="'+id+'" Type="'+rel+type+'" Target="'+target+'"/>';
    const files={'[Content_Types].xml':declaration+'<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>'+override('document','document.main')+override('header1','header')+override('footer1','footer')+override('styles','styles')+'</Types>',
      '_rels/.rels':declaration+'<Relationships xmlns="'+ns+'package/2006/relationships">'+relationship('rId1','officeDocument','word/document.xml')+'</Relationships>',
      'word/document.xml':doc,'word/header1.xml':header,'word/footer1.xml':foot,'word/styles.xml':styles,...(logo?{'word/_rels/header1.xml.rels':declaration+'<Relationships xmlns="'+ns+'package/2006/relationships">'+relationship('rId'+logoRid,'image','media/image'+logoRid+'.png')+'</Relationships>'}:{}),'word/_rels/document.xml.rels':declaration+'<Relationships xmlns="'+ns+'package/2006/relationships">'+imgs.map((_,i)=>relationship('rId'+(i+1),'image','media/image'+(i+1)+'.png')).join('')+relationship('rIdHeader','header','header1.xml')+relationship('rIdFooter','footer','footer1.xml')+relationship('rIdStyles','styles','styles.xml')+'</Relationships>'};
    imgs.forEach((url,i)=>files['word/media/image'+(i+1)+'.png']=bytesFromURL(url));return zip(files);
  }
  // Editable, metre-based DXF exchange; no certificates, raster or editor chrome.
  function dxf(plan,drawing){
    if(!drawing.scaled)throw Error('Enable the metre scale in Floor before exporting DXF.');
    const f=M.floorGeometry(plan),a=M.engineeringAnalysis(plan,drawing),parts=[],pair=(k,v)=>parts.push(String(k),String(v)),section=name=>{pair(0,'SECTION');pair(2,name);},end=()=>pair(0,'ENDSEC');
    const layers={DRAFT_FLOOR:7,DRAFT_ROOM:8,DRAFT_WALL:7,DRAFT_PASSAGE:3,DRAFT_DOOR:30,DRAFT_WINDOW:4,DRAFT_OBSTACLE:1,PROPOSED_WALL:8,DRAFT_FURNITURE:8,DRAFT_ANNOTATION:8,DRAFT_DEVICE:5,DRAFT_CABLE:3,DRAFT_FIBRE:4,SCHEMATIC_LINK:9};
    const cadLayers=new Map();for(const sh of drawing.shapes||[])if(sh.cadLayer){
      const key=JSON.stringify([sh.type,sh.cadLayer]);if(cadLayers.has(key))continue;
      const base='CAD_'+sh.type.toUpperCase()+'_'+sh.cadLayer.replace(/[^A-Za-z0-9_ -]/g,'_').slice(0,55),used=new Set(Object.keys(layers).map(x=>x.toUpperCase()));let name=base,index=2;while(used.has(name.toUpperCase()))name=base+'_'+index++;
      layers[name]=sh.type==='Wall'?7:sh.type==='Passage'?3:8;cadLayers.set(key,name);
    }
    // R2000 header, metre INSUNITS; conservative LINE and TEXT entities.
    section('HEADER');pair(9,'$ACADVER');pair(1,'AC1015');pair(9,'$INSUNITS');pair(70,6);pair(9,'$MEASUREMENT');pair(70,1);pair(9,'$LUNITS');pair(70,2);end();
    section('TABLES');pair(0,'TABLE');pair(2,'LAYER');pair(5,'200');pair(100,'AcDbSymbolTable');pair(70,Object.keys(layers).length);for(const [name,color] of Object.entries(layers)){pair(0,'LAYER');pair(100,'AcDbSymbolTableRecord');pair(100,'AcDbLayerTableRecord');pair(2,name);pair(70,0);pair(62,color);pair(6,'CONTINUOUS');}pair(0,'ENDTAB');end();
    section('ENTITIES');
    const num=v=>Number(v.toFixed(6)),point=(k,x,y)=>{pair(k,num(x));pair(k+10,num(y));pair(k+20,0);},toM=p=>({x:(p.x-f.x)/f.scale,y:f.depth-(p.y-f.y)/f.scale});
    const entity=(type,layer)=>{pair(0,type);pair(100,'AcDbEntity');pair(8,layer);};
    const line=(layer,p,q)=>{entity('LINE',layer);pair(100,'AcDbLine');point(10,p.x,p.y);point(11,q.x,q.y);};
    const label=(layer,p,t)=>{const text=String(t).normalize('NFKD').replace(/[^\x20-\x7e]/g,' ').replace(/[\\{}]/g,' ').trim().slice(0,150);if(!text)return;entity('TEXT',layer);pair(100,'AcDbText');point(10,p.x,p.y);pair(40,Math.max(.05,Math.min(.25,f.width/100)));pair(1,text);pair(100,'AcDbText');};
    const rect=(layer,p,q)=>{const r={x:q.x,y:p.y},s={x:p.x,y:q.y};line(layer,p,r);line(layer,r,q);line(layer,q,s);line(layer,s,p);};
    if(drawing.outline){const p=drawing.outline.map(v=>({x:v.x,y:f.depth-v.y}));p.forEach((v,i)=>line('DRAFT_FLOOR',v,p[(i+1)%p.length]));}else rect('DRAFT_FLOOR',{x:0,y:0},{x:f.width,y:f.depth});
    label('DRAFT_ANNOTATION',{x:0,y:f.depth+Math.max(.1,f.depth*.02)},'SRI RANGA TECH SOLUTIONS - Preliminary engineering draft; verify on site');
    const map={Room:'DRAFT_ROOM',Rectangle:'DRAFT_ROOM',Wall:'DRAFT_WALL',Passage:'DRAFT_PASSAGE',Door:'DRAFT_DOOR',Window:'DRAFT_WINDOW',Obstacle:'DRAFT_OBSTACLE',Furniture:'DRAFT_FURNITURE'};
    for(const sh of drawing.shapes||[]){const p=toM({x:sh.x1,y:sh.y1}),q=toM({x:sh.x2,y:sh.y2}),layer=(sh.cadLayer&&cadLayers.get(JSON.stringify([sh.type,sh.cadLayer])))||(sh.type==='Wall'&&sh.proposed?'PROPOSED_WALL':map[sh.type])||'DRAFT_ANNOTATION';if(['Room','Rectangle','Obstacle','Furniture'].includes(sh.type))rect(layer,p,q);else if(sh.type!=='Text')line(layer,p,q);label(layer,p,sh.label|| (sh.type==='Dimension'?distanceLabel(p,q):''));}
    const nodes=new Map(drawing.nodes.map(n=>[n.id,n]));
    for(const n of drawing.nodes){const p=toM(n),r=Math.max(.04,Math.min(.2,f.width/150,f.depth/150));rect('DRAFT_DEVICE',{x:p.x-r,y:p.y-r},{x:p.x+r,y:p.y+r});label('DRAFT_DEVICE',{x:p.x+r,y:p.y+r},n.label);}
    for(let i=0;i<drawing.links.length;i++){const l=drawing.links[i],route=a?.routes.find(r=>r.index===i);if(a?.settings.routing&&l.style!=='Wireless'&&l.style!=='VPN'){if(route?.path){const path=route.path.map(toM),layer=route.style==='Fibre'?'DRAFT_FIBRE':'DRAFT_CABLE';for(let j=1;j<path.length;j++)line(layer,path[j-1],path[j]);}}else line('SCHEMATIC_LINK',toM(nodes.get(l.from)),toM(nodes.get(l.to)));}
    end();pair(0,'EOF');return parts.join('\r\n')+'\r\n';
  }
  // Native IFC4 draft coordination model, independent of the branded report.
  // Coordinates are metres in a single local storey, with explicit height.
  function ifc(plan,drawing,options={}){
    const multi=options.building===true,b=multi?M.buildingSettings(drawing.building):null;if(multi&&!b.floors.length)throw Error("Save at least one floor before exporting the building.");
    M.validateDiagrams({...M.diagrams(plan),visual:drawing});
    if(!drawing.scaled)throw Error('Enable the measured floor before exporting IFC.');
    const f=M.floorGeometry(plan),records=[],add=(type,...args)=>{records.push(type+'('+args.join(',')+');');return '#'+records.length;},num=n=>{if(!Number.isFinite(n))throw Error('Invalid IFC coordinate.');return n.toFixed(6);},list=a=>'('+a.join(',')+')',str=s=>"'"+String(s).replace(/[^\x20-\x7e]/g,'?').replace(/\\/g,'/').replace(/'/g,"''")+"'",guid=()=>{const a=new Uint8Array(22);if(globalThis.crypto?.getRandomValues)globalThis.crypto.getRandomValues(a);else for(let i=0;i<a.length;i++)a[i]=Math.floor(Math.random()*256);const chars='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';return str(chars[a[0]%4]+Array.from(a.slice(1),n=>chars[n%64]).join(''));};
    const point=(x,y,z)=>add('IFCCARTESIANPOINT',list([x,y,z].map(num))),dir=(x,y,z)=>add('IFCDIRECTION',list([x,y,z].map(num))),axis=(x,y,z,angle=0)=>add('IFCAXIS2PLACEMENT3D',point(x,y,z),dir(0,0,1),dir(Math.cos(angle),Math.sin(angle),0)),origin=axis(0,0,0),place=add('IFCLOCALPLACEMENT','$',origin),ctx=add('IFCGEOMETRICREPRESENTATIONCONTEXT','$',str('Model'),'3','0.00001',origin,'$'),unit=add('IFCSIUNIT','*','.LENGTHUNIT.','$','.METRE.'),units=add('IFCUNITASSIGNMENT',list([unit]));
    const project=add('IFCPROJECT',guid(),'$',str('Sri Ranga draft coordination'),'$','$','$','$',list([ctx]),units);
    const site=add('IFCSITE',guid(),'$',str('Site'),'$','$',place,'$','$','.ELEMENT.','$','$','$','$','$');
    const building=add('IFCBUILDING',guid(),'$',str('Representative building'),'$','$',place,'$','$','.ELEMENT.','$','$','$');
    const aggregate=(a,b)=>add('IFCRELAGGREGATES',guid(),'$','$','$',a,list(b));aggregate(project,[site]);aggregate(site,[building]);
    const levels=(multi?b.floors:[{id:'working',label:'Representative floor',elevation:0,drawing}]).map(l=>{const placement=multi?add('IFCLOCALPLACEMENT',place,axis(0,0,l.elevation)):place;return {...l,placement,entity:add('IFCBUILDINGSTOREY',guid(),'$',str(l.label),'$','$',placement,'$','$','.ELEMENT.',num(l.elevation))};});aggregate(building,levels.map(l=>l.entity));
    const materialRecords=new Map(),xy=(x,y)=>({x:(x-f.x)/f.scale,y:(f.y+f.h-y)/f.scale});
    const representation=(kind,identifier,item)=>add('IFCPRODUCTDEFINITIONSHAPE','$','$',list([add('IFCSHAPEREPRESENTATION',ctx,str(identifier),str(kind),list([item]))]));
    const box=(parent,x,y,z,angle,w,d,h)=>{const placement=add('IFCLOCALPLACEMENT',parent,axis(x,y,z,angle)),profile=add('IFCRECTANGLEPROFILEDEF','.AREA.','$','$',num(w),num(d)),solid=add('IFCEXTRUDEDAREASOLID',profile,origin,dir(0,0,1),num(h));return {placement,rep:representation('SweptSolid','Body',solid)};};
    let exported=0;const coordinated=multi?M.coordinationPrisms(plan,b):[];
    for(const level of levels){
    const drawing=level.drawing,v=M.engineeringSettings(drawing.engineering),floor=level.entity,children=[],spaces=[],hostRecords=new Map();
    for(const sh of drawing.shapes||[]){
      if(!['Wall','Room','Obstacle'].includes(sh.type)&&!(sh.type==='Rectangle'&&sh.roomUse))continue;
      const a=xy(sh.x1,sh.y1),b=xy(sh.x2,sh.y2),wall=sh.type==='Wall',w=wall?Math.hypot(b.x-a.x,b.y-a.y):Math.abs(b.x-a.x),d=wall?(sh.wallThickness||.1):Math.abs(b.y-a.y),height=sh.height??v.ceilingHeight;if(w<.0001||d<.0001)continue;
      const placement=add('IFCLOCALPLACEMENT',level.placement,axis((a.x+b.x)/2,(a.y+b.y)/2,sh.bim?.base??0,wall?Math.atan2(b.y-a.y,b.x-a.x):0)),profile=add('IFCRECTANGLEPROFILEDEF','.AREA.','$','$',num(w),num(d)),solid=add('IFCEXTRUDEDAREASOLID',profile,origin,dir(0,0,1),num(height)),rep=representation('SweptSolid','Body',solid),common=[guid(),'$',str((sh.proposed?'Proposed: ':'')+(sh.label||sh.type)),'$','$',placement,rep,'$'];
      if(sh.type==='Room'||sh.type==='Rectangle')spaces.push(add('IFCSPACE',...common.slice(0,7),'$','.ELEMENT.','.NOTDEFINED.','$'));
      else {const id=add(wall?'IFCWALL':'IFCBUILDINGELEMENTPROXY',...common,'.NOTDEFINED.');children.push(id);if(wall)hostRecords.set(sh.id,{id,shape:sh});
        if(sh.bim?.material){let m=materialRecords.get(sh.bim.material);if(!m){m=add('IFCMATERIAL',str(M.bimMaterials[sh.bim.material].label),'$',str('Indicative material'));materialRecords.set(sh.bim.material,m);}add('IFCRELASSOCIATESMATERIAL',guid(),'$','$','$',list([id]),m);}
      }
    }
    for(const o of M.hostedOpenings(plan,drawing)){const parent=hostRecords.get(o.host);if(!parent)continue;const a=xy(o.x1,o.y1),b=xy(o.x2,o.y2),w=o.bim.width,d=(parent.shape.wallThickness||.1)+.02,placement=add('IFCLOCALPLACEMENT',level.placement,axis((a.x+b.x)/2,(a.y+b.y)/2,o.base,Math.atan2(b.y-a.y,b.x-a.x))),profile=add('IFCRECTANGLEPROFILEDEF','.AREA.','$','$',num(w),num(d)),solid=add('IFCEXTRUDEDAREASOLID',profile,origin,dir(0,0,1),num(o.bim.height)),rep=representation('SweptSolid','Body',solid),opening=add('IFCOPENINGELEMENT',guid(),'$',str(o.label||o.type),'$',str('Proposed '+o.type+' opening'),placement,rep,'$','.OPENING.');add('IFCRELVOIDSELEMENT',guid(),'$','$','$',parent.id,opening);}
    const a=M.engineeringAnalysis(plan,drawing);
    for(const r of a?.routes||[])if(r.path3d){const points=r.path3d.map(p=>{const q=xy(p.x,p.y);return [q.x,q.y,p.z];}).filter((p,i,a)=>!i||p.some((v,j)=>Math.abs(v-a[i-1][j])>1e-8));if(points.length<2)continue;const line=add('IFCPOLYLINE',list(points.map(p=>point(...p)))),rep=representation('Curve3D','Axis',line);children.push(add('IFCCABLESEGMENT',guid(),'$',str(r.from+' - '+r.to),'$','$',level.placement,rep,'$','.NOTDEFINED.'));}
    if(multi){
      const slab=box(level.placement,f.width/2,f.depth/2,-level.slabThickness,0,f.width,f.depth,level.slabThickness);children.push(add('IFCSLAB',guid(),'$',str(level.label+' slab'),'$','$',slab.placement,slab.rep,'$','.BASESLAB.'));
      for(const p of coordinated.filter(p=>p.floor===level.id)){const q=box(level.placement,p.x,f.depth-p.y,p.z1-level.elevation,-Math.atan2(p.sn,p.cs),p.w,p.d,p.z2-p.z1);children.push(add('IFCBUILDINGELEMENTPROXY',guid(),'$',str(p.label),'$',str(p.type==='tray'?'SRS_TRAY':'SRS_SERVICE:'+p.discipline),q.placement,q.rep,'$','.NOTDEFINED.'));}
      for(const r of M.buildingRoutes(plan,b).routes.filter(r=>r.path&&r.path[0].floor===level.id)){const points=r.path.map(p=>[p.x,f.depth-p.y,p.z]).filter((p,i,a)=>!i||p.some((v,j)=>Math.abs(v-a[i-1][j])>1e-8));if(points.length<2)continue;const line=add('IFCPOLYLINE',list(points.map(p=>point(...p)))),rep=representation('Curve3D','Axis',line);children.push(add('IFCCABLESEGMENT',guid(),'$',str(r.from+' - '+r.to),'$','$',place,rep,'$','.NOTDEFINED.'));}
    }
    if(spaces.length)aggregate(floor,spaces);if(children.length)add('IFCRELCONTAINEDINSPATIALSTRUCTURE',guid(),'$','$','$',list(children),floor);exported+=children.length+spaces.length;
    }
    if(!exported)throw Error('Add measured rooms, walls, obstacles or calculated 3D cable routes first.');
    if(records.length>12000)throw Error('IFC coordination export exceeds the supported entity limit. Simplify the saved building.');
    return "ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('Sri Ranga draft; not surveyed'),'2;1');\nFILE_NAME('Sri-Ranga-draft.ifc','"+new Date().toISOString().slice(0,19)+"',('Sri Ranga Tech Solutions'),('Sri Ranga Tech Solutions'),'Sri Ranga Planner','Sri Ranga Planner','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n"+records.map((r,i)=>'#'+(i+1)+'='+r).join('\n')+'\nENDSEC;\nEND-ISO-10303-21;\n';
  }
  // Isometric projection of floor geometry and height-aware estimates. The 2D
  // editor remains the authoritative geometry; this is a read-only review image.
  function diagram3d(canvas,drawing,plan,options={}){
    const ctx=canvas.getContext('2d'),W=1000,H=600,res=options.resolution===2?2:1;canvas.width=W*res;canvas.height=H*res;ctx.scale(res,res);
    if(!options.transparent){ctx.fillStyle='#fffdf8';ctx.fillRect(0,0,W,H);}
    const f=M.floorGeometry(plan),v=M.engineeringSettings(drawing.engineering),a=M.engineeringAnalysis(plan,drawing),maxZ=Math.max(v.ceilingHeight,...(drawing.shapes||[]).map(s=>s.height||0),...drawing.nodes.map(n=>n.mountHeight??v.deviceHeight)),angle=(Number.isFinite(options.azimuth)?options.azimuth:45)*Math.PI/180,cs=Math.cos(angle),sn=Math.sin(angle),diag=Math.hypot(f.width,f.depth),extentX=Math.abs(cs)*f.width+Math.abs(sn)*f.depth,extentY=Math.abs(sn)*f.width+Math.abs(cs)*f.depth,q=Math.min(820/Math.max(extentX,1),460/(.64*extentY+1.1*maxZ)),project=(x,y,z=0)=>{const X=(x-f.x)/f.scale-f.width/2,Y=(y-f.y)/f.scale-f.depth/2;return{x:500+(X*cs-Y*sn)*q,y:70+((X*sn+Y*cs+extentY/2)*.64+(maxZ-z)*1.1)*q};};
    const poly=(pts,fill,stroke,width=1)=>{ctx.beginPath();ctx.moveTo(pts[0].x,pts[0].y);for(const p of pts.slice(1))ctx.lineTo(p.x,p.y);if(fill){ctx.closePath();ctx.fillStyle=fill;ctx.fill();}ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();};
    const corners=(x1,y1,x2,y2,z=0)=>[project(x1,y1,z),project(x2,y1,z),project(x2,y2,z),project(x1,y2,z)];
    poly(drawing.outline?drawing.outline.map(p=>project(f.x+p.x*f.scale,f.y+p.y*f.scale)):corners(f.x,f.y,f.x+f.w,f.y+f.h),'rgba(231,215,167,.36)','#a99564');
    for(const sh of drawing.shapes||[]){const h=sh.height??v.ceilingHeight;
      if(sh.type==='Room'||sh.type==='Rectangle'&&sh.roomUse)poly(corners(sh.x1,sh.y1,sh.x2,sh.y2),'rgba(238,215,155,.35)','#a99564');
      if(sh.type==='Wall')for(const p of wallPanels(plan,sh,drawing.shapes||[],h))poly([project(p.a.x,p.a.y,p.low),project(p.b.x,p.b.y,p.low),project(p.b.x,p.b.y,p.high),project(p.a.x,p.a.y,p.high)],'rgba(170,139,84,.32)','#9b8053');
      if(sh.type==='Obstacle'){const low=corners(sh.x1,sh.y1,sh.x2,sh.y2,sh.bim?.base??0),high=corners(sh.x1,sh.y1,sh.x2,sh.y2,(sh.bim?.base??0)+h);for(let i=0;i<4;i++)poly([low[i],low[(i+1)%4],high[(i+1)%4],high[i]],'rgba(155,66,45,.16)','#9b422d');poly(high,'rgba(155,66,45,.24)','#9b422d');}}
    for(const r of a?.routes||[])if(r.path3d)poly(r.path3d.map(p=>project(p.x,p.y,p.z)),null,r.style==='Fibre'?'#386d91':'#99700d',2.5);
    for(const n of drawing.nodes){const p=project(n.x,n.y,n.mountHeight??v.deviceHeight);ctx.fillStyle='#fffdf8';ctx.strokeStyle='#a99564';ctx.beginPath();ctx.arc(p.x,p.y,11,0,Math.PI*2);ctx.fill();ctx.stroke();icon(ctx,n.type,p.x,p.y,17,symbolColor(n.type));}
    ctx.font='bold 14px "Google Sans", Arial, sans-serif';ctx.fillStyle=C.ink;ctx.fillText('Sri Ranga · single-floor height and cable review',20,23);ctx.font='12px "Google Sans", Arial, sans-serif';ctx.fillText('Read-only projection · proposed walls are not surveyed · not clash-certified',20,42);ctx.fillText('Tray '+v.trayHeight+' m · ceiling '+v.ceilingHeight+' m · gold: copper · blue: fibre',20,588);
  }
  const distanceLabel=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y).toFixed(2)+' m';
  function building3d(canvas,plan,value,options={}){
    const a=M.buildingRoutes(plan,value),ctx=canvas.getContext('2d'),f=M.floorGeometry(plan);canvas.width=1000;canvas.height=600;ctx.fillStyle='#fffdf8';ctx.fillRect(0,0,1000,600);
    if(!a?.floors.length)return;
    const bottom=a.floors[0].elevation,top=Math.max(...a.floors.map(v=>v.elevation+v.drawing.engineering.ceilingHeight)),az=(Number.isFinite(options.azimuth)?options.azimuth:45)*Math.PI/180,cs=Math.cos(az),sn=Math.sin(az),ex=Math.abs(cs)*f.width+Math.abs(sn)*f.depth,ey=Math.abs(sn)*f.width+Math.abs(cs)*f.depth,scale=Math.min(760/Math.max(1,ex),485/Math.max(1,ey*.58+(top-bottom)*.95));
    const project=(x,y,z)=>{const X=x-f.width/2,Y=y-f.depth/2;return {x:500+(X*cs-Y*sn)*scale,y:55+((X*sn+Y*cs+ey/2)*.58+(top-z)*.95)*scale};};
    const poly=(pts,fill,stroke,width=1)=>{if(!pts.length)return;ctx.beginPath();ctx.moveTo(pts[0].x,pts[0].y);for(const p of pts.slice(1))ctx.lineTo(p.x,p.y);if(fill){ctx.closePath();ctx.fillStyle=fill;ctx.fill();}ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();};
    const metres=(x,y)=>[(x-f.x)/f.scale,(y-f.y)/f.scale],rect=(x1,y1,x2,y2,z)=>[project(x1,y1,z),project(x2,y1,z),project(x2,y2,z),project(x1,y2,z)];
    for(const floor of a.floors){
      const z=floor.elevation;poly(floor.drawing.outline?floor.drawing.outline.map(p=>project(p.x,p.y,z)):rect(0,0,f.width,f.depth,z),'rgba(234,220,181,.30)','#b49e71',1.5);
      for(const sh of floor.drawing.shapes||[]){
        const [x1,y1]=metres(sh.x1,sh.y1),[x2,y2]=metres(sh.x2,sh.y2),h=Math.min(floor.drawing.engineering.ceilingHeight,sh.height??floor.drawing.engineering.ceilingHeight);
        if(sh.type==='Room'||sh.type==='Rectangle'&&sh.roomUse)poly(rect(x1,y1,x2,y2,z),'rgba(224,207,165,.19)','#c9b78d');
        if(sh.type==='Wall')for(const p of wallPanels(plan,sh,floor.drawing.shapes||[],h)){const [a,b]=metres(p.a.x,p.a.y),[c,d]=metres(p.b.x,p.b.y);poly([project(a,b,z+p.low),project(c,d,z+p.low),project(c,d,z+p.high),project(a,b,z+p.high)],sh.proposed?'rgba(166,141,90,.07)':'rgba(166,141,90,.23)','#b6a67d');}
        if(sh.type==='Obstacle')poly(rect(x1,y1,x2,y2,z+(sh.bim?.base??0)+h),'rgba(155,66,45,.22)','#9b422d');
      }
      const p=project(0,0,z);ctx.font='bold 12px "Google Sans", Arial, sans-serif';ctx.fillStyle=C.ink;ctx.fillText(floor.label.slice(0,28)+' · '+z+' m',Math.max(12,Math.min(800,p.x+8)),p.y-5);
    }
    // Oriented solid envelopes and actual tray cross-section dimensions.
    for(const p of M.coordinationPrisms(plan,a)){const corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([u,v])=>({x:p.x+u*p.w/2*p.cs-v*p.d/2*p.sn,y:p.y+u*p.w/2*p.sn+v*p.d/2*p.cs})),low=corners.map(q=>project(q.x,q.y,p.z1)),high=corners.map(q=>project(q.x,q.y,p.z2)),stroke=p.type==='tray'?'#886819':'#486d79',fill=p.type==='tray'?'rgba(185,145,54,.22)':'rgba(72,109,121,.20)';for(let i=0;i<4;i++)poly([low[i],low[(i+1)%4],high[(i+1)%4],high[i]],fill,stroke);poly(high,fill,stroke);if(options.coordination){const q=project(p.x,p.y,p.z2);ctx.font='10px "Google Sans", Arial, sans-serif';ctx.fillStyle=C.ink;ctx.fillText(p.label.slice(0,24),q.x+3,q.y-4);}}
    if(a.coordination?.fittings?.length)for(const r of M.fittingReview(plan,value,a.routes).rows)for(const path of r.paths)poly(path.map(p=>project(p.x,p.y,p.z)),null,r.valid?'#81570b':'#ac3838',2);
    for(const r of a.routes)if(r.path){ctx.save();if(r.routeMode==='tray')ctx.setLineDash([8,4]);poly(r.path.map(p=>project(p.x,p.y,p.z)),null,r.style==='Fibre'?'#386d91':'#99700d',3);ctx.restore();}
    for(const floor of a.floors)for(const n of floor.drawing.nodes){const [x,y]=metres(n.x,n.y),p=project(x,y,floor.elevation+(n.mountHeight??floor.drawing.engineering.deviceHeight));ctx.fillStyle='#fffdf8';ctx.strokeStyle='#9c895d';ctx.beginPath();ctx.arc(p.x,p.y,6,0,Math.PI*2);ctx.fill();ctx.stroke();}
    if(options.clashes||options.coordination){const clash=M.buildingClashes(plan,value),findings=options.coordination?clash.findings.concat(M.coordinationAnalysis(plan,value).findings):clash.findings;for(const [i,r] of findings.slice(0,50).entries()){const p=project(r.point.x,r.point.y,r.point.z);ctx.fillStyle='#ac3838';ctx.beginPath();ctx.arc(p.x,p.y,8,0,Math.PI*2);ctx.fill();ctx.fillStyle='#fff';ctx.font='bold 10px "Google Sans", Arial, sans-serif';ctx.fillText(String(i+1),p.x-3,p.y+3);}}
    ctx.fillStyle=C.ink;ctx.font='bold 16px "Google Sans", Arial, sans-serif';ctx.fillText('Sri Ranga · multi-floor cable routing review',20,24);ctx.font='12px "Google Sans", Arial, sans-serif';ctx.fillText('Explicit saved levels and approved risers only · preliminary coordination, not clash-certified',20,42);
    ctx.fillText('Blue: fibre · gold: copper · dashed: tray network · '+a.routes.filter(r=>r.path).length+'/'+a.routes.length+' estimated links · unresolved links not shown',20,580);
    if(options.interactive){
      const handles=M.modelObjects(plan,a).filter(o=>o.floor===options.floor).map(o=>{const level=a.floors.find(f=>f.id===o.floor),p=project(o.x,o.y,level.elevation+o.z+o.offsetZ);return {key:o.key,label:o.label,x:p.x,y:p.y};});
      for(const h of handles){const active=h.key===options.selected;ctx.beginPath();ctx.arc(h.x,h.y,active?10:5,0,Math.PI*2);ctx.fillStyle=active?'#dfa632':'#fff9ea';ctx.strokeStyle=active?'#7c5013':'#9f8c60';ctx.lineWidth=active?3:1.5;ctx.fill();ctx.stroke();if(active){ctx.font='bold 12px "Google Sans", Arial, sans-serif';ctx.fillStyle=C.ink;ctx.fillText(h.label.slice(0,30),Math.max(12,Math.min(810,h.x+12)),h.y-8);}}
      const g=options.ghost,original=handles.find(h=>h.key===g?.key);if(original&&[g.x,g.y,g.z].every(Number.isFinite)){const level=a.floors.find(f=>f.id===g.floor),q=project(g.x,g.y,level.elevation+g.z+g.offsetZ);if(Math.hypot(q.x-original.x,q.y-original.y)>1){ctx.save();ctx.setLineDash([4,4]);poly([original,q],null,'#936b18',2);ctx.restore();ctx.beginPath();ctx.arc(q.x,q.y,12,0,Math.PI*2);ctx.strokeStyle='#936b18';ctx.lineWidth=3;ctx.stroke();ctx.fillStyle=C.ink;ctx.font='12px "Google Sans", Arial, sans-serif';ctx.fillText('Draft',q.x+14,q.y+3);}}
      return {handles,scale,cs,sn};
    }
  }
  function buildingRfView(canvas,plan,value,a,view='signal'){
    canvas.width=1000;canvas.height=600;const ctx=canvas.getContext('2d'),f=M.floorGeometry(plan),b=M.buildingSettings(value),level=b.floors.find(x=>x.id===a.floor),palette=['#527d75','#b68432','#547da6','#9777a6','#b86b52','#778847'];
    ctx.fillStyle='#fffdf8';ctx.fillRect(0,0,1000,600);
    for(const c of a.cells){const n=view==='sinr'?c.sinr:c.signal,target=view==='sinr'?a.sinrTarget:a.target;ctx.fillStyle=view==='path'?({direct:'#9fc8b0',reflection:'#8ca9cc',diffraction:'#ebcb83'}[c.pathMethod]||'#9fc8b0'):view==='source'?palette[b.floors.findIndex(v=>v.id===c.sourceFloor)%palette.length]:n>=target?'#9fc8b0':n>=target-10?'#ebcb83':'#dba39b';ctx.fillRect(c.x,c.y,c.w+.3,c.h+.3);}
    ctx.strokeStyle='#9b875c';ctx.lineWidth=2;ctx.strokeRect(f.x,f.y,f.w,f.h);
    for(const sh of level.drawing.shapes||[]){
      if(sh.type==='Wall'){ctx.strokeStyle=sh.proposed?'#9f8e6d':'#554635';ctx.lineWidth=sh.proposed?1.5:3;ctx.beginPath();ctx.moveTo(sh.x1,sh.y1);ctx.lineTo(sh.x2,sh.y2);ctx.stroke();}
      if(sh.type==='Room'||sh.type==='Rectangle'&&sh.roomUse){ctx.strokeStyle='#9f8e6d';ctx.lineWidth=.8;ctx.strokeRect(sh.x1,sh.y1,sh.x2-sh.x1,sh.y2-sh.y1);ctx.font='11px "Google Sans", Arial, sans-serif';ctx.fillStyle='#342d20';ctx.fillText(sh.label.slice(0,25),Math.min(sh.x1,sh.x2)+4,Math.min(sh.y1,sh.y2)+13);}
    }
    for(const n of level.drawing.nodes.filter(n=>n.type==='Access point')){ctx.fillStyle='#fffdf8';ctx.beginPath();ctx.arc(n.x,n.y,10,0,Math.PI*2);ctx.fill();icon(ctx,n.type,n.x,n.y,16,symbolColor(n.type));}
    ctx.font='bold 15px "Google Sans", Arial, sans-serif';ctx.fillStyle=C.ink;ctx.fillText('Sri Ranga · building RF · '+level.label+' · '+a.band+' GHz',20,24);ctx.font='12px "Google Sans", Arial, sans-serif';ctx.fillText('Receiver height '+a.receiverHeight.toFixed(2)+' m · '+(a.method==='paths'?'first-order strongest path estimate':'indicative direct-path wall and slab loss'),20,42);
    if(!a.cells.length){ctx.fillText('No eligible AP markers in selected band.',20,565);return;}
    if(view==='path'){ctx.fillText('Green: direct · blue: reflected · amber: diffracted · '+(a.alternativeShare||0).toFixed(1)+'% alternative strongest path',20,565);}
    else if(view==='source'){let x=20;for(const [i,l] of b.floors.entries()){ctx.fillStyle=palette[i];ctx.fillRect(x,555,12,12);ctx.fillStyle=C.ink;ctx.fillText(l.label.slice(0,16),x+16,565);x+=160;}}
    else{ctx.fillText((view==='sinr'?'SINR '+a.sinrCoverage.toFixed(1)+'% at target':'RSSI '+a.coverage.toFixed(1)+'% at target')+' · green meets target · amber within 10 dB · red below · '+a.crossFloor.toFixed(1)+'% served strongest by another floor',20,575);}
  }
  function bimRows(plan,drawing){
    const shapes=(drawing.shapes||[]).filter(s=>s.bim);if(!shapes.length)return [];
    const rows=[['Scope','Editable wall-hosted openings, typed solids and inferred rectilinear room boundary coverage. Verify all material, structural and clearance assumptions. Architectural openings do not approve cable penetration.']];
    for(const s of shapes){const b=s.bim;if(b.host)rows.push([s.label||s.id,s.type+' · host '+b.host+' · '+b.offset.toFixed(2)+' m offset, '+b.width.toFixed(2)+' × '+b.height.toFixed(2)+' m, sill '+b.sill.toFixed(2)+' m']);else rows.push([s.label||s.id,s.type+' · '+M.bimMaterials[b.material].label+' · base '+b.base+' m, height '+(s.height??M.engineeringSettings(drawing.engineering).ceilingHeight)+' m'+(s.type==='Wall'?', thickness '+(s.wallThickness||.1)+' m':'')]);}
    for(const r of M.bimRoomSchedule(plan,drawing))rows.push([r.label||r.id,r.area.toFixed(2)+' m² · '+r.volume.toFixed(2)+' m³ · '+r.sides.map(x=>x.side+' '+Math.round(x.covered*100)+'% wall coverage').join(', ')]);
    return [['BIM object and boundary schedule',rows]];
  }
  // Render visual wall panels separated by hosted openings. This does not
  // change engineering barriers: no cable passage authorization is assumed.
  function wallPanels(plan,sh,shapes,height){
    const f=M.floorGeometry(plan),length=Math.hypot(sh.x2-sh.x1,sh.y2-sh.y1)/f.scale,base=sh.bim?.base??0,openings=shapes.filter(o=>o.bim?.host===sh.id).map(o=>o.bim);
    if(length<1e-7)return [];
    const xs=[0,length,...openings.flatMap(o=>[o.offset,o.offset+o.width])].sort((a,b)=>a-b),zs=[0,height,...openings.flatMap(o=>[o.sill,o.sill+o.height])].sort((a,b)=>a-b),at=t=>({x:sh.x1+(sh.x2-sh.x1)*t/length,y:sh.y1+(sh.y2-sh.y1)*t/length}),result=[];
    for(let i=1;i<xs.length;i++)for(let j=1;j<zs.length;j++){const lo=xs[i-1],hi=xs[i],low=zs[j-1],high=zs[j],x=(lo+hi)/2,z=(low+high)/2;if(hi-lo<1e-6||high-low<1e-6||openings.some(o=>x>o.offset&&x<o.offset+o.width&&z>o.sill&&z<o.sill+o.height))continue;result.push({a:at(lo),b:at(hi),low:base+low,high:base+high});}
    return result;
  }

  function buildingRows(plan,drawing){
    const a=M.buildingRoutes(plan,drawing.building);if(!a?.floors.length)return [];
    const rows=[['Scope','Aligned common footprint; explicit saved storeys and adjacent approved risers. Preliminary tray-plane and vertical approach estimates. Snapshots do not track unsaved board edits. Working-floor DXF/IFC exclude building routes; separate building IFC export contains supported storeys and geometry. Verify true elevations, clearances, structural/fire penetrations and containment.']];
    for(const floor of a.floors){const v=floor.drawing.engineering;rows.push([floor.label,'Elevation '+floor.elevation+' m; ceiling '+v.ceilingHeight+' m; tray '+v.trayHeight+' m; slab '+floor.slabThickness+' m / '+floor.slabLoss+' dB assumed loss; '+floor.drawing.nodes.length+' components; proposed walls '+(v.useProposedWalls?'included':'excluded')]);}
    for(const r of a.risers)rows.push(['Approved riser · '+r.label,a.floors.find(v=>v.id===r.from).label+' ↔ '+a.floors.find(v=>v.id===r.to).label+'; '+r.x.toFixed(2)+' m from left, '+r.y.toFixed(2)+' m from top (user-confirmed, not independently verified).']);
    for(const w of a.warnings)rows.push(['Review',w]);
    for(const r of a.routes)rows.push([r.style+' · '+r.from+' → '+r.to+(r.routeMode==='tray'?' (tray network)':''),r.path?r.horizontal.toFixed(2)+' m horizontal + '+r.vertical.toFixed(2)+' m vertical; '+r.allowance.toFixed(2)+' m with endpoint-floor allowance'+(r.review?' — copper review required':'')+(r.trayIds?'; trays: '+r.trayIds.map(id=>a.coordination.trays.find(t=>t.id===id)?.label||id).join(' → '):''):r.status+' — no length assumed']);
    for(const style of ['Cable','Fibre'])rows.push([style+' inter-floor subtotal',a.routes.filter(r=>r.style===style&&r.path).reduce((n,r)=>n+r.allowance,0).toFixed(2)+' m (excludes unresolved; separate from indicative equipment BOM).']);
    const clash=M.buildingClashes(plan,drawing.building),checks=[['Scope',clash.checked+' resolved links checked, '+clash.unresolved+' unresolved links not checked; '+clash.solids+' solids; '+clash.total+' findings. Bounded segment/prism check only; no clash certification.'],...clash.findings.map(r=>[r.kind,r.label+' · '+r.object+' · '+(a.floors.find(f=>f.id===r.floor)?.label||r.floor)])];
    let rf=null,rfError='';if(drawing.building.rfReview)try{rf=M.buildingRf(plan,drawing.building,drawing.building.rfReview.floor,drawing.building.rfReview.band);}catch(err){rfError=err.message;}
    const coord=(drawing.building.coordination||a.links.some(l=>l.diameterMm!==undefined))?M.coordinationAnalysis(plan,drawing.building):null,coordRows=coord?[['Scope','Explicit measured service envelopes and tray sections. Fill is the sum of explicitly assigned bundles and resolved tray-network cable area, not a packing/fire/thermal certification. Connected routes require coincident endpoints and approved risers; fittings and leads require review. Bend fit is a tangent-length feasibility check, not an installed fitting.'],['Clearance review',coord.hard+' hard overlaps; '+coord.clearance+' clearance shortfalls against '+coord.clearanceMm+' mm entered distance.'],...coord.findings.map(r=>[r.kind,r.label+' / '+r.object+(r.hard?'':' — '+r.clearanceMm.toFixed(1)+' mm actual / '+r.requiredMm+' mm required')]),...coord.trays.map(t=>[t.label,(t.dataEligible?t.fill.toFixed(1)+'% area fill vs '+t.limit+'% entered capacity':'No eligible data compartment')+'; '+(t.over?'EXCEEDS LIMIT':'within entered limit')+'; '+t.assigned.filter(l=>l.unresolved||l.inside<.01).length+' unresolved/unmatched assignments; '+t.assigned.filter(l=>l.automatic).length+' resolved network assignments']),...coord.bends.map(v=>[v.label,v.unresolved?'Unresolved route':v.feasible?'Bend allowance fits modeled straight segments':'Bend conflict on '+v.failed.length+' segments'])]:[];
    return [['Multi-floor routing coordination',rows],['3D coordination clash review',checks],...(coord?[['MEP and cable containment review',coordRows]]:[]),...installationRows(plan,drawing.building),...rackSystemsRows(drawing.building),...(rfError?[['Building RF propagation',[['Review unavailable',rfError]]]]:[]),...(rf?[['Building RF propagation',[['Scope',a.floors.find(f=>f.id===rf.floor).label+' · '+rf.band+' GHz · '+rf.aps+' AP markers; '+(rf.method==='paths'?'first-order strongest direct/reflected/diffracted path':'direct path')+'; attenuation assumptions, not survey results.'],['Sampled coverage',rf.coverage===null?'No eligible APs':rf.coverage.toFixed(1)+'% RSSI at target; '+rf.sinrCoverage.toFixed(1)+'% SINR at target; '+rf.crossFloor.toFixed(1)+'% strongest AP from another floor']]]]:[])];
  }

  function rackSystemsRows(value){
    if(!value.systems)return [];const r=M.rackSystemsReview(value),f=(x,d=1)=>Number.isFinite(x)?x.toFixed(d):'Not estimated',issue=o=>o.issues.join(' ')||'No entered-limit conflict detected.';
    return [
      ['Rack port-to-port schedule',[['Scope','User-entered port profiles, compatible copper/fibre connections and measured link lengths. Passive patch panel front/rear ports are paired; not a verified live network or cable-test result.'],...r.profiles.map(o=>[o.label,o.used+'/'+o.ports+' ports used · '+o.copper+' copper, '+o.fibre+' fibre'+(o.kind==='Patch panel'?' with passive rear ports':'')]),...r.connections.map(c=>[c.label,c.fromLabel+' ↔ '+c.toLabel+' · '+c.medium+' · '+f(c.lengthM,2)+' m entered'])]],
      ['PoE budget and passive path review',[['Scope','PSE-side requested output, user-entered per-port and total rating, conversion efficiency; no PD negotiation, voltage-drop, cable heating or guaranteed delivery.'],...r.sources.map(o=>[o.label,o.used+'/'+o.ports+' PSE ports; '+f(o.requestedW)+' / '+o.budgetW+' W output, '+o.portW+' W/port; '+f(o.extraACW)+' W estimated additional AC input; '+issue(o)]),...r.demands.map(o=>[o.label,o.demandW+' W request; '+o.path.join(' → ')+'; '+issue(o)])]],
      ['Rack power distribution',[['Scope','Single-phase PDU feeds, own AC device watts (exclude downstream load and existing PoE), entered W/VA/A limits, voltage, PF and growth reserve. No electrical circuit, protection or installation approval.'],...r.feeds.map(o=>[o.label,f(o.loadW)+' W demand; '+f(o.plannedW)+' / '+o.maxW+' W planned; '+f(o.va)+' / '+o.maxVA+' VA; '+f(o.currentA,2)+' / '+o.maxA+' A; '+o.volts+' V, PF '+o.pf+', '+o.reservePct+'% reserve; '+issue(o)]),...r.unassigned.map(o=>['Unassigned · '+o.label,f(o.watts)+' W not included in a feed'])]],
      ['UPS runtime screening',[['Scope','Usable DC energy at expected condition × assumed conversion efficiency / planned output watts. Manufacturer runtime curves, battery condition, actual load, inrush and transfer constraints require verification.'],...r.ups.map(o=>[o.label,f(o.loadW)+' / '+o.ratedW+' W; '+f(o.loadVA)+' / '+o.ratedVA+' VA; '+o.usableWh+' Wh usable DC, '+o.efficiency+'% efficiency; '+f(o.runtimeMin)+' / '+o.targetMin+' min; '+issue(o)]),...r.missingUps.map(o=>[o,'Upstream UPS rating not entered'])]],
      ['Rack thermal screening',[['Scope','Own AC input plus PSE conversion loss and requested PoE energy delivered to in-rack PDs. Nominal steady-state, well-mixed air model; user-entered effective airflow and sensible cooling; not CFD or validated cooling design.'],...r.racks.map(o=>[o.label,f(o.loadW)+' W estimated AC input; '+f(o.heatW)+' W heat ('+f(o.btuH,0)+' BTU/h)'+(o.cfg?'; '+f(o.plannedHeatW)+' / '+o.cfg.coolingW+' W planned cooling; '+o.cfg.airflowM3h+' m³/h; '+f(o.outletC)+' / '+o.cfg.maxOutletC+' °C outlet':' ; thermal inputs not entered')+'; '+issue(o)])]],
      ...(r.power.records.length?[['Redundant A/B power and single-outage screening',[['Scope','Entered primary/secondary assignments. Normal share split; a surviving PDU carries full device demand. Single PDU/UPS outages only; independence and dual PSU require verification. No electrical approval.'],...r.power.records.map(o=>[o.label,o.primaryLabel+' '+o.primaryPct+'% / '+o.secondaryLabel+' '+(100-o.primaryPct)+'%; '+issue(o)]),...r.power.scenarios.flatMap(o=>[[o.kind.toUpperCase()+' outage · '+o.label,'Lost modeled loads: '+(o.lostLabels.join(', ')||'none')],...o.feeds.map(f=>[f.label,f.plannedW.toFixed(1)+' W · '+f.va.toFixed(1)+' VA · '+f.currentA.toFixed(2)+' A'+(f.over?' · OVER LIMIT':'')]),...o.ups.map(u=>[u.label,f(u.loadW)+' W · '+f(u.loadVA)+' VA · '+f(u.runtimeMin)+' min'+(u.unrated?' · rating missing':u.over?' · OVER LIMIT':u.short?' · runtime below target':'')])])]]]:[])
      ,...(value.systems.pathReviews?.length?[['Network physical path redundancy',[['Scope','Saved service-specific physical path tests use configured cables, paired passive patch ports and explicitly approved forwarding devices. Single cable, transit chassis and rack losses on the baseline path; no logical policy, STP/HA convergence, common duct or live service guarantee.'],...value.systems.pathReviews.flatMap(q=>{const a=M.networkPathReview(value,q);const survivors=a.cases.filter(c=>c.survives),critical=a.critical;return [[q.label,a.from+' → '+a.to+'; '+(a.baseline?'Baseline: '+a.baseline.labels.join(' → ')+'; '+a.baseline.cableLabels.join(' · '):'No modeled path')],['Outage screening',a.cases.length+' cases; '+critical.length+' lost paths; '+survivors.length+' surviving paths. Report lists up to 15 critical cases and 3 alternate examples; all cases in the planner.'],...critical.slice(0,15).map(c=>[c.kind+' outage · '+c.label,'Path lost']),...survivors.slice(0,3).map(c=>[c.kind+' outage · '+c.label,'Alternate: '+c.path.labels.join(' → ')+'; '+c.path.cableLabels.join(' · ')])];})]]]:[])
      ,...(value.systems.networkPlan?root.SriRangaNetworkPlanner.reportRows(value):[])
    ];
  }
  function installationRows(plan,value){
    const c=value.coordination||{},sections=[];
    if(c.fittings!==undefined||c.requireFittings){const r=M.fittingReview(plan,value);sections.push(['Parametric tray fitting schedule',[
      ['Scope','Measured tray-end centreline fittings, tangent lengths and swept-centreline review. Fittings do not add curved route geometry or change the BOM; optional fitting policy excludes unmatched same-floor junctions. Verify manufactured fitting dimensions and supports.'],
      ...r.rows.map(o=>[o.label+' · '+o.kind,o.labels.join(' / ')+'; '+o.radiusMm+' mm radius, '+o.lengthMm+' mm straight transition; '+o.pairs.map(p=>p.turn.toFixed(0)+'° / '+(Number.isFinite(p.tangentM)?p.tangentM.toFixed(2)+' m tangent':'invalid tangent')).join('; ')+'; '+(o.issues.join(' ')||'No modeled geometric issue')]),
      ...r.routes.map(o=>[o.label,(o.matched.length?'Matched: '+o.matched.join(', ')+'; ':'')+(o.issues.join(' ')||'No same-floor junction issue detected')])]]);}
    if(c.segregationMm!==undefined||c.trays?.some(t=>t.use)){const r=M.segregationReview(plan,value);sections.push(['Data and power segregation',[
      ['Scope',(r.configured?'Entered geometric separation '+r.requiredMm+' mm. ':'No distance entered. ')+'Data-only capacity; no electrical code, power loading, EMC or regulatory certification. '+r.total+' review items.'],
      ...(c.trays||[]).map(t=>[t.label,(t.use||'unclassified')+(t.use==='shared'?'; '+t.dataWidthMm+' mm data width; divider '+(t.dividerConfirmed?'confirmed by user':'unverified'):'')]),
      ...r.rows.map(o=>[o.label,o.kind+' · '+o.detail])]]);}
    if(c.racks?.length){sections.push(['Rack elevation & equipment schedule',[
      ['Scope','User-specified rack U, usable depth, static load and equipment power. Zero equipment inputs and manufacturer ratings require verification. No cooling, dynamic load, rail or power distribution certification.'],
      ...c.racks.flatMap(o=>{const r=M.rackReview(o);return [[o.label,r.used+'/'+o.capacityU+' U occupied, '+r.free+' U free / '+o.reserveU+' U reserve; '+r.kg.toFixed(1)+'/'+o.maxKg+' kg, '+r.watts+'/'+o.maxW+' W; '+(r.issues.join(' ')||'No entered rack budget conflict')],...r.items.map(i=>[o.label+' / '+i.label,i.kind+' · U '+i.startU+'–'+i.endU+'; '+i.depthMm+' mm, '+i.kg+' kg, '+i.watts+' W; '+(i.modelRef?i.modelRef.brand+' '+i.modelRef.model+' '+i.modelRef.revision+'; '+(M.equipmentLibrary.find(t=>t.id===i.modelRef.template)?.source||i.modelRef.reference||'Custom reference not entered')+'; entered configuration; verify before installation; ':'')+(i.issues.join(' ')||'No entered placement conflict')])];})]]);}
    if(value.links.some(l=>l.pull)){const r=M.pullingReview(plan,value),format=(d,o)=>d.peakN.toFixed(1)+' / '+o.limitN+' N tension; '+d.sidewallNPerM.toFixed(1)+' / '+o.sidewallLimit+' N/m sidewall; '+(d.within?'within entered screen':'EXCEEDS entered limit');sections.push(['Installation feasibility screening',[
      ['Scope','Indicative single-cable, directional, friction / gravity and assumed bend radius screening only. Actual fitting radii, cumulative multi-cable loading, reel, supports, pulling grip, dynamic loads and manufacturer installation requirements must be reviewed.'],
      ...r.map(o=>[o.label,o.forward?'Forward: '+format(o.forward,o)+'. Reverse: '+format(o.reverse,o)+'. Assumed radius '+o.radiusMm+' mm; '+o.count+' cable(s) in link (one at a time).':o.status])]]);}
    return sections;
  }
  // Scaled fitting detail and front elevations use the same branded document
  // palette as architecture drawings. The accompanying schedules are editable.
  function fittingView(canvas,plan,value,id){
    const result=M.fittingReview(plan,value),r=result.rows.find(v=>v.id===id),ctx=canvas.getContext('2d');canvas.width=1000;canvas.height=600;ctx.fillStyle='#fffdf8';ctx.fillRect(0,0,1000,600);ctx.fillStyle=C.ink;ctx.font='bold 20px "Google Sans", Arial, sans-serif';ctx.fillText((r?.label||'Fitting')+' · '+(r?.kind||''),24,32);
    if(!r?.point){ctx.font='16px "Google Sans", Arial, sans-serif';ctx.fillText('No common measured endpoint. Review tray placement.',24,60);return;}
    const trays=value.coordination.trays.filter(t=>r.trays.includes(t.id)),extent=Math.max(.5,...r.pairs.map(p=>Number.isFinite(p.tangentM)?p.tangentM:0))*1.45+Math.max(...trays.map(t=>t.widthMm))/1000,scale=Math.min(390/extent,240/extent),project=p=>({x:500+(p.x-r.point.x)*scale,y:310+(p.y-r.point.y)*scale});
    const line=(points,width,stroke)=>{if(!points.length)return;ctx.beginPath();const a=project(points[0]);ctx.moveTo(a.x,a.y);for(const p of points.slice(1)){const q=project(p);ctx.lineTo(q.x,q.y);}ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();};
    for(const t of trays){const p={x:t.x1,y:t.y1},q={x:t.x2,y:t.y2},other=Math.hypot(p.x-r.point.x,p.y-r.point.y)<1e-5?q:p,d=Math.hypot(other.x-r.point.x,other.y-r.point.y),k=Math.min(d,extent)/d,b={x:r.point.x+(other.x-r.point.x)*k,y:r.point.y+(other.y-r.point.y)*k};line([r.point,b],Math.max(2,t.widthMm/1000*scale),'#decda4');line([r.point,b],1,'#9e8650');const P=project(b);ctx.fillStyle=C.ink;ctx.font='14px "Google Sans", Arial, sans-serif';ctx.textAlign=P.x>500?'right':'left';ctx.fillText(t.label.slice(0,30),Math.max(20,Math.min(980,P.x)),Math.max(75,Math.min(545,P.y-10)));}ctx.textAlign='left';
    for(const path of r.paths)line(path,4,r.valid?'#8b650d':'#ac3838');const p=project(r.point);ctx.beginPath();ctx.arc(p.x,p.y,5,0,Math.PI*2);ctx.fillStyle='#9b6a21';ctx.fill();ctx.fillStyle=C.ink;ctx.font='14px "Google Sans", Arial, sans-serif';ctx.fillText(r.radiusMm+' mm centre radius · '+r.lengthMm+' mm straight transition · '+(r.valid?'No modeled geometry issue':'Review geometric issues'),24,575);
  }
  function rackElevation(canvas,rack){
    const r=M.rackReview(rack),ctx=canvas.getContext('2d'),h=Math.max(13,Math.min(32,580/rack.capacityU));canvas.width=760;canvas.height=Math.ceil(110+h*rack.capacityU);ctx.fillStyle='#fffdf8';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle=C.ink;ctx.font='bold 20px "Google Sans", Arial, sans-serif';ctx.fillText(rack.label.slice(0,52)+' · '+rack.capacityU+'U',24,30);ctx.font='13px "Google Sans", Arial, sans-serif';ctx.fillText('Front elevation · U1 at bottom · conflict positions in red',24,51);
    const left=115,width=530,top=65,y=u=>top+(rack.capacityU-u)*h;
    ctx.fillStyle='#e9dec3';ctx.fillRect(left-13,top-5,width+26,rack.capacityU*h+10);ctx.strokeStyle='#8b7751';ctx.lineWidth=2;ctx.strokeRect(left-13,top-5,width+26,rack.capacityU*h+10);
    for(let u=1;u<=rack.capacityU;u++){const slot=r.slots[u-1];ctx.fillStyle=slot.length>1?'#e8b3ab':slot.length?'#eee1bf':'#fffdf8';ctx.fillRect(left,y(u),width,h);ctx.strokeStyle='#c8b78b';ctx.lineWidth=.6;ctx.strokeRect(left,y(u),width,h);ctx.fillStyle=C.muted;ctx.font='11px "Google Sans", Arial, sans-serif';ctx.textAlign='right';ctx.fillText(String(u),left-18,y(u)+h*.77);}
    ctx.textAlign='left';for(const i of r.items){const low=Math.max(1,i.startU),high=Math.min(rack.capacityU,i.endU);if(low>high)continue;const a=y(high),height=(high-low+1)*h;ctx.strokeStyle=i.issues.length?'#ac3838':'#8b7751';ctx.lineWidth=2;ctx.strokeRect(left+3,a+1,width-6,height-2);if(!i.issues.some(v=>v.includes('Overlaps'))){ctx.fillStyle=C.ink;ctx.font=(height>=23?'bold 13':'11')+'px "Google Sans", Arial, sans-serif';ctx.fillText(i.label.slice(0,61)+' · '+i.units+'U',left+12,a+Math.min(height-2,Math.max(11,height/2+4)));}}
    ctx.fillStyle=C.ink;ctx.font='13px "Google Sans", Arial, sans-serif';ctx.fillText(r.used+' U used · '+r.free+' U free · '+r.kg.toFixed(1)+' kg · '+r.watts+' W',24,canvas.height-17);
  }
  function layoutRows(plan,drawing){
    const l=M.layoutSummary(plan,drawing);if(!l.rows.length)return [];
    return [['Indicative office programme', [['Scope','Planning allowances only; representative rectangular envelope, not surveyed dimensions or code minima. Furniture and door symbols are indicative. '+l.proposedWalls+' proposed walls are not confirmed.'],...l.rows.map(r=>[r.label,r.width.toFixed(2)+' × '+r.depth.toFixed(2)+' m; '+r.area.toFixed(1)+' m²'+(r.target?' vs '+r.target+' m² planning allowance'+(r.area<r.target*.95?' — review shortfall':''):'')+(r.proposed?' (proposed)':'')])]]];
  }
  function engineeringRows(plan,drawing){
    const a=M.engineeringAnalysis(plan,drawing),cad=(drawing.shapes||[]).filter(sh=>sh.cadLayer);if(!a)return cad.length?[['Imported CAD geometry',[['Scope',cad.length+' editable objects from '+new Set(cad.map(sh=>sh.cadLayer)).size+' source layer(s). Verify omitted entities, unit scale and converted curves against the original.']]]]:[];
    const s=a.settings,rows=[['Scope','One representative floor; planning estimates only. Explicit Wall and Obstacle marks block cable routing; only aligned user-approved Passage marks open walls. Rooms, doors, windows and other floors are not inferred. Optional height-aware tray routes use explicit/default heights only.'],['Geometry',a.wallCount+' wall segment(s); '+a.matchedPassages+'/'+a.passageCount+' passage(s) aligned; '+a.obstacleCount+' no-cable zone(s).']];
    if(a.warning)rows.push(['Review',a.warning]);if(a.proposedWallCount)rows.push(['Draft partitions',a.proposedWallCount+' proposed wall(s) '+(s.useProposedWalls?'included as unverified assumptions':'excluded until reviewed or enabled')+'.']);
    if(cad.length)rows.push(['CAD geometry',cad.length+' editable objects from '+new Set(cad.map(sh=>sh.cadLayer)).size+' source layer(s). Verify original units and omitted/approximated entities.']); 
    if(!a.wallCount)rows.push(['Review','No explicit wall segments: open-floor assumption only.']);
    if(a.passageCount!==a.matchedPassages)rows.push(['Review','Unmatched passage(s) do not create cable openings.']);
    if(s.routing){rows.push(['Cable assumptions',s.clearance+' m wall/obstacle clearance, '+s.riseDrop+' m rise/drop per link, '+s.slack+'% allowance, copper review threshold '+s.copperLimit+' m; distance-weighted grid and passage waypoints; '+(s.route3d?'tray '+s.trayHeight+' m, ceiling '+s.ceilingHeight+' m, device default '+s.deviceHeight+' m; vertical approaches modeled.':'no modeled elevation.')+' No verified containment, bend-radius or installation clearance.']);
      for(const r of a.routes)rows.push([r.style+' · '+r.from+' → '+r.to,r.path?r.length.toFixed(2)+' m planar, '+(r.vertical!==undefined?r.vertical.toFixed(2)+' m vertical, ':'')+r.bends+' bends / '+r.allowance.toFixed(2)+' m with allowance'+(r.review?' — copper length review required':''):r.status+' — manual routing review required']);
      for(const style of ['Cable','Fibre']){const good=a.routes.filter(r=>r.style===style&&r.path);rows.push([style+' subtotal',good.length+' estimated link(s), '+good.reduce((n,r)=>n+r.allowance,0).toFixed(2)+' m with allowance; excludes unresolved links.']);}
    }
    if(a.rf){rows.push(['RF assumptions',s.frequency+' MHz; '+s.eirp+' dBm assumed EIRP; indoor slope '+s.exponent+'; '+s.wallLoss+' dB per wall crossing; target '+s.target+' dBm; '+s.heightDifference+' m AP/client height difference, calibration '+s.calibration+' dB; assumed noise '+s.noiseFloor+' dBm and SNR target '+s.snrTarget+' dB. Heatmap '+s.rfView+'. Per-wall and AP overrides where supplied. '+(s.interference?'Indicative overlapping-channel SINR: default '+s.bandwidth+' MHz bandwidth, '+s.activity+'% interferer activity, target '+s.sinrTarget+' dB.':'Channel interference not modeled.')+' No capacity, roaming, antenna or measured performance.']);
      rows.push(['Estimated coverage',a.rf.aps+' / '+a.rf.totalAPs+' AP markers inside envelope; '+(a.rf.coverage===null?'no eligible AP — no estimate':a.rf.coverage.toFixed(1)+'% sampled floor at or above RSSI target; '+a.rf.snrCoverage.toFixed(1)+'% meets assumed SNR; '+(a.rf.sinrCoverage!==null?a.rf.sinrCoverage.toFixed(1)+'% meets assumed SINR; ':'')+a.rf.redundancy.toFixed(1)+'% meets target from at least two APs. Verify with predictive / on-site RF survey.')]);}
    for(const sh of drawing.shapes||[])if(sh.type==='Wall'&&(sh.wallLossDb!==undefined||sh.wallThickness!==undefined||sh.height!==undefined))rows.push(['Wall properties · '+(sh.label||sh.id),(sh.wallLossDb??s.wallLoss)+' dB loss; '+(sh.wallThickness??0)+' m thickness; height '+(sh.height??s.ceilingHeight)+' m.']);
    for(const n of drawing.nodes){if(n.type==='Access point'&&['rfEirp','rfFrequency','rfBandwidth','rfActivity'].some(k=>n[k]!==undefined))rows.push(['AP override · '+n.label,(n.rfEirp??s.eirp)+' dBm EIRP; '+(n.rfFrequency??s.frequency)+' MHz centre; '+(n.rfBandwidth??s.bandwidth)+' MHz width; '+(n.rfActivity??s.activity)+'% activity.']);if(n.mountHeight!==undefined)rows.push(['Mount height · '+n.label,n.mountHeight+' m']);}
    return [['Draft floor engineering',rows]];
  }
  async function loadReportFonts(){if(!document.fonts?.load)throw Error('This browser cannot load the report fonts. Download the editable Word document instead.');const faces=await Promise.all([document.fonts.load('400 20px "SRS Report Sans"'),document.fonts.load('700 18px "SRS Report Sans"'),document.fonts.load('700 48px "SRS Report Serif"')]);if(faces.some(a=>!a.length))throw Error('Sri Ranga report fonts could not be loaded. Please retry or download Word.');}
  function exportFilename(format,plan){
    const types={pdf:['Solution-Design-Report-Draft','pdf'],docx:['Editable-Solution-Design-Report-Draft','docx'],html:['Solution-Design-Report-Draft','html'],json:['Editable-Solution-Project','json'],dxf:['CAD-Floor-Plan-Draft','dxf'],ifc:['BIM-Floor-Coordination-Draft','ifc'],'building-ifc':['BIM-Building-Coordination-Draft','ifc']};
    if(!Object.hasOwn(types,format))throw Error('Unknown document format.');
    const part=(value,fallback)=>{const raw=String(value??'').normalize('NFKC').replace(/[^\p{L}\p{N}\p{M}]+/gu,'-').replace(/^-+|-+$/g,'');let safe='';for(const ch of raw){if(new TextEncoder().encode(safe+ch).length>65)break;safe+=ch;}return safe.replace(/-+$/g,'')||fallback;};
    const project=part(plan.r.project,'Untitled-Project'),mode=part(M.modes[plan.mode][0],'Solution'),date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const [purpose,ext]=types[format];return ['Sri-Ranga-Tech-Emarket',purpose,project,mode,date].join('_')+'.'+ext;
  }
  function exportFile(format,plan,drawings,notes,blueprint,blueprintPlacement){
    const filename=exportFilename(format,plan);
    if(format==='ifc'||format==='building-ifc'){download(new Blob([ifc(plan,drawings.visual,{building:format==='building-ifc'})],{type:'application/x-step'}),filename);return;}
    if(format==='dxf'){download(new Blob([dxf(plan,drawings.visual)],{type:'application/dxf'}),filename);return;}
    if(format==='json'){download(new Blob([JSON.stringify({version:1,mode:plan.mode,requirements:plan.r,diagrams:drawings,notes},null,2)],{type:'application/json'}),filename);return;}
    return loadDocumentIssuer().then(issuer=>{
    const rep={...report(plan,drawings,notes,blueprint?blueprintPlacement:null),issuer},images=diagramImages(plan,drawings,blueprint,blueprintPlacement),logo=logoData();
    if(format==='pdf')return Promise.all([loadReportFonts(),loadLogo()]).then(([,img])=>download(new Blob([pdfBytes(pdfPages(rep,images,img))],{type:'application/pdf'}),filename));
    else if(format==='docx')return loadLogo().then(img=>download(new Blob([docx(rep,images,logoData(img,360)||logo)],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}),filename));
    else if(format==='html')download(new Blob([htmlDoc(rep,images,logo)],{type:'text/html;charset=utf-8'}),filename);
    else throw Error('Unknown document format.');
    });
  }
  root.SriRangaPlanExport=Object.freeze({diagram,floorLabelLayout,linkLabelLayout,floorRfKey,floorViewportScale,icon,customIcon,nodeBounds,nodePort,nearestPort,edgeRoute,editorBackground,report,exportFile,exportFilename,loadDocumentIssuer,pdfBytes,docx,htmlDoc,dxf,ifc,diagram3d,engineeringRows,building3d,buildingRows,buildingRfView,installationRows,fittingView,rackElevation,rackSystemsRows});
})(globalThis);
