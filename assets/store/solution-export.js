/* Local document and diagram exporter. The report is never sent to a server.
   Palette and identity mirror src/documents/pdf.js and issuer.js. */
(function(root){
  'use strict';
  const M=root.SriRangaPlanner;
  const C={green:'#103D27',gold:'#E9B82F',goldD:'#B8860B',cream:'#FBF3D5',maroon:'#6B1409',ink:'#1F2A22',muted:'#6B6B5E',line:'#E2D4A0',white:'#FFFFFF'};
  const footer='+91 81477 19129  |  nithin@sri-ranga.com  |  www.sri-ranga.com';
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
  function diagram(canvas,key,drawing,plan,blueprint,selected){
    const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas is unavailable.');
    const W=1000,H=600;canvas.width=W;canvas.height=H;
    ctx.fillStyle='#fffdf6';ctx.fillRect(0,0,W,H);
    if(key==='visual'){
      if(blueprint){const scale=Math.min(960/blueprint.width,540/blueprint.height),w=blueprint.width*scale,h=blueprint.height*scale;ctx.globalAlpha=.6;ctx.drawImage(blueprint,(W-w)/2,(H-h)/2,w,h);ctx.globalAlpha=1;}
      else {ctx.strokeStyle='#b8860b';ctx.lineWidth=3;ctx.strokeRect(25,38,950,540);}
      ctx.fillStyle=C.muted;ctx.font='15px Arial';ctx.fillText(blueprint?'Reference image • manually positioned, uncalibrated':'Concept arrangement • not to scale; room labels are placeholders',20,24);
    }else{
      ctx.strokeStyle='#ece5d2';ctx.lineWidth=1;for(let x=20;x<W;x+=40){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke();}for(let y=20;y<H;y+=40){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke();}
    }
    for(const edge of drawing.links){
      const a=drawing.nodes.find(n=>n.id===edge.from),b=drawing.nodes.find(n=>n.id===edge.to);if(!a||!b)continue;
      ctx.strokeStyle=key==='visual'?'#ad985e':'#8b6d35';ctx.lineWidth=key==='visual'?1.4:2.5;ctx.setLineDash(key==='visual'?[6,4]:[]);ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.setLineDash([]);
      if(edge.label){const x=(a.x+b.x)/2,y=(a.y+b.y)/2;ctx.font='13px Arial';const t=edge.label.slice(0,32),w=ctx.measureText(t).width;ctx.fillStyle='#fffdf6';ctx.fillRect(x-w/2-3,y-10,w+6,17);ctx.fillStyle=C.ink;ctx.textAlign='center';ctx.fillText(t,x,y+3);ctx.textAlign='left';}
    }
    for(const n of drawing.nodes){
      const room=n.type==='Room', marker=key==='visual'&&['Access point','Camera','Rack'].includes(n.type),w=room?166:marker?104:154,h=room?64:marker?48:62;
      ctx.fillStyle=room?'#f5e6a3':n.type==='Firewall'?'#6b1409':C.green;ctx.strokeStyle=selected===n.id?'#d98b00':C.goldD;ctx.lineWidth=selected===n.id?5:1.5;
      ctx.beginPath();ctx.roundRect(n.x-w/2,n.y-h/2,w,h,8);ctx.fill();ctx.stroke();
      ctx.textAlign='center';ctx.fillStyle=room?C.maroon:C.gold;ctx.font='bold 11px Arial';ctx.fillText(n.type.toUpperCase(),n.x,n.y-(marker?9:13));
      ctx.font=marker?'bold 12px Arial':'bold 14px Arial';ctx.fillStyle=room?C.ink:C.white;const lines=wrap(ctx,n.label,w-14);lines.slice(0,2).forEach((line,i)=>ctx.fillText(i===1&&lines.length>2?line.slice(0,Math.max(1,line.length-2))+'…':line,n.x,n.y+5+i*(marker?12:16)));ctx.textAlign='left';
    }
  }
  function report(plan,drawings,notes){
    const {r}=plan, relevant=['site',...M.groupMap[plan.mode]];
    const requirements=M.fields.filter(f=>relevant.includes(f[6])).map(([k,label])=>[label,String(r[k])]);
    const rows=[
      ['Requirements', [['Project',r.project||'Unnamed project'],['Customer context',r.description||'Not specified'],['Representative room labels',r.rooms||'Not specified'],...requirements]],
      ['Sizing and analysis',plan.metrics.map(m=>[m.label,m.value+' — '+m.detail])],
      ['Indicative bill of materials',plan.bom.map(b=>[b.name, b.qty+' '+b.unit+' — '+b.spec])],
      ['Security architecture',plan.security.map((x,i)=>[String(i+1),x])],
      ['Assumptions',plan.assumptions.map((x,i)=>[String(i+1),x])],
      ['Validation and open risks',plan.risks.map((x,i)=>[String(i+1),x])],
      ['Deployment and acceptance plan',plan.actions.map((x,i)=>[String(i+1),x])],
      ['Customer / engineer notes',[['Notes',notes||'No additional notes.']]],
      ['Diagram schedules',Object.entries(drawings).flatMap(([key,d])=>d.nodes.map(n=>[M.diagramNames[key]+' / '+n.type,n.label+' (X '+Math.round(n.x)+', Y '+Math.round(n.y)+')']).concat(d.links.map(l=>[M.diagramNames[key]+' / connection',d.nodes.find(n=>n.id===l.from).label+' ↔ '+d.nodes.find(n=>n.id===l.to).label+(l.label?' — '+l.label:'')])))],
    ];
    return {title:M.modes[plan.mode][0],date:new Date().toLocaleDateString('en-IN'),rows,disclaimer:plan.disclaimer};
  }
  const encoder=new TextEncoder();
  function bytesFromURL(url){const binary=atob(url.split(',')[1]);return Uint8Array.from(binary,c=>c.charCodeAt(0));}
  function combine(parts){const total=parts.reduce((a,b)=>a+b.length,0),out=new Uint8Array(total);let offset=0;for(const p of parts){out.set(p,offset);offset+=p.length;}return out;}
  function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
  function logoData(){
    const img=document.querySelector('.brand img');if(!img||!img.complete||!img.naturalWidth)return '';
    try{const c=document.createElement('canvas');c.width=180;c.height=180;c.getContext('2d').drawImage(img,0,0,180,180);return c.toDataURL('image/png');}catch{return '';}
  }
  function diagramImages(plan,drawings,blueprint){
    return Object.keys(M.diagramNames).map(k=>{const c=document.createElement('canvas');diagram(c,k,drawings[k],plan,k==='visual'?blueprint:null);return {key:k,canvas:c,url:c.toDataURL('image/png')};});
  }
  function htmlDoc(rep,images,logo){
    return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; img-src data:; style-src &apos;unsafe-inline&apos;; base-uri &apos;none&apos;"><title>'+esc(rep.title)+'</title><style>body{font:14px Calibri,Carlito,Arial,sans-serif;color:#1f2a22;margin:24px auto;max-width:900px;padding:0 18px}header,footer{background:#103d27;color:#fbf3d5;padding:18px;border-bottom:4px solid #e9b82f}header img{width:55px;float:left;margin-right:14px}h1,h2{font-family:Cambria,Caladea,Georgia,serif;color:#6b1409}header strong{font-size:19px}header small{display:block;color:#e9b82f}table{width:100%;border-collapse:collapse}td,th{border:1px solid #e2d4a0;padding:8px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{width:30%;background:#fbf3d5;color:#6b1409}section{margin:22px 0}img{max-width:100%}figure{margin:20px 0;break-inside:avoid}@media print{body{margin:0}header,footer,th{print-color-adjust:exact;-webkit-print-color-adjust:exact}tr{break-inside:avoid}}</style></head><body><header>'+(logo?'<img alt="Sri Ranga logo" src="'+logo+'">':'')+'<strong>SRI RANGA TECH SOLUTIONS</strong><small>NETWORKING &amp; SECURITY SOLUTIONS</small><p>PRELIMINARY SOLUTION PLAN | '+esc(rep.date)+'</p></header><main contenteditable="true"><h1>'+esc(rep.title)+'</h1><p>'+esc(rep.disclaimer)+'</p>'+rep.rows.slice(0,-1).map(([section,rows])=>'<section><h2>'+esc(section)+'</h2><table>'+rows.map(([a,b])=>'<tr><th>'+esc(a)+'</th><td>'+esc(b).replace(/\n/g,'<br>')+'</td></tr>').join('')+'</table></section>').join('')+images.map(im=>'<figure><h2>'+esc(M.diagramNames[im.key])+'</h2><img alt="'+esc(M.diagramNames[im.key])+'" src="'+im.url+'"><figcaption>Concept only; validate placement and connections.</figcaption></figure>').join('')+'<section><h2>Diagram schedules</h2><table>'+rep.rows.at(-1)[1].map(([a,b])=>'<tr><th>'+esc(a)+'</th><td>'+esc(b)+'</td></tr>').join('')+'</table></section></main><footer>'+footer+'</footer></body></html>';
  }
  // Minimal PDF 1.4 encoder, one high-resolution JPEG per A4 page; no untrusted PDF operators.
  function pdfBytes(images){
    const parts=[],offsets=[0];let offset=0;
    const put=v=>{const b=typeof v==='string'?encoder.encode(v):v;parts.push(b);offset+=b.length;};
    const obj=(id,head,stream)=>{offsets[id]=offset;put(id+' 0 obj\n'+head);if(stream){put('\nstream\n');put(stream);put('\nendstream');}put('\nendobj\n');};
    put('%PDF-1.4\n');
    obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
    obj(2,'<< /Type /Pages /Count '+images.length+' /Kids ['+images.map((_,i)=>(3+3*i)+' 0 R').join(' ')+'] >>');
    images.forEach((im,i)=>{
      const p=3+3*i, data=im.data||bytesFromURL(im.toDataURL('image/jpeg',.93));
      obj(p,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im '+(p+1)+' 0 R >> >> /Contents '+(p+2)+' 0 R >>');
      obj(p+1,'<< /Type /XObject /Subtype /Image /Width '+im.width+' /Height '+im.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+data.length+' >>',data);
      const content=encoder.encode('q\n595.28 0 0 841.89 0 0 cm\n/Im Do\nQ\n');
      obj(p+2,'<< /Length '+content.length+' >>',content);
    });
    const start=offset;put('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');offsets.slice(1).forEach(o=>put(String(o).padStart(10,'0')+' 00000 n \n'));put('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');return combine(parts);
  }
  function pdfPages(rep,images,logo){
    const W=1190,H=1684,left=80,right=W-80,bottom=1544,pages=[]; let ctx, y, currentCanvas;
    function page(){
      if(currentCanvas){pages.push({width:W,height:H,data:bytesFromURL(currentCanvas.toDataURL('image/jpeg',.93))});currentCanvas.width=1;currentCanvas.height=1;}
      const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;currentCanvas=canvas;ctx=canvas.getContext('2d');ctx.fillStyle=C.white;ctx.fillRect(0,0,W,H);
      ctx.fillStyle=C.green;ctx.fillRect(0,0,W,112);ctx.fillRect(0,H-70,W,70);ctx.fillStyle=C.gold;ctx.fillRect(0,112,W,5);ctx.fillRect(0,H-75,W,5);
      if(logo&&logo.complete&&logo.naturalWidth){try{ctx.save();ctx.beginPath();ctx.arc(109,56,38,0,Math.PI*2);ctx.clip();ctx.drawImage(logo,71,18,76,76);ctx.restore();}catch{/* text still identifies issuer */}}
      ctx.fillStyle=C.cream;ctx.font='bold 31px Georgia';ctx.fillText('SRI RANGA TECH SOLUTIONS',163,47);
      ctx.fillStyle=C.gold;ctx.font='17px Arial';ctx.fillText('NETWORKING & SECURITY SOLUTIONS',163,76);
      ctx.font='bold 20px Arial';ctx.textAlign='right';ctx.fillText('DRAFT PLAN',right,57);ctx.textAlign='left';
      ctx.fillStyle=C.cream;ctx.font='17px Arial';ctx.fillText(footer,left,H-28);ctx.textAlign='right';ctx.fillText('Page '+(pages.length+1),right,H-28);ctx.textAlign='left';y=152;
    }
    function need(n){if(y+n>bottom)page();}
    function heading(s){ctx.font='bold 33px Georgia';const lines=wrap(ctx,s,right-left);need(lines.length*42+50);ctx.font='bold 33px Georgia';ctx.fillStyle=C.maroon;for(const l of lines){ctx.fillText(l,left,y+32);y+=42;}y+=13;}
    function para(s){ctx.font='23px Arial';const lines=wrap(ctx,s,right-left);for(const l of lines){need(30);ctx.font='23px Arial';ctx.fillStyle=C.ink;ctx.fillText(l,left,y+23);y+=30;}y+=16;}
    function row(a,b){
      ctx.font='bold 22px Arial';const al=wrap(ctx,a,280);ctx.font='22px Arial';const bl=wrap(ctx,b,right-left-322);
      // Split long rows across pages rather than cropping context.
      for(let start=0;start<Math.max(al.length,bl.length);start+=22){
        const aa=al.slice(start,start+22),bb=bl.slice(start,start+22),h=Math.max(aa.length,bb.length)*29+22;need(h);
        ctx.fillStyle=C.cream;ctx.fillRect(left,y,310,h);ctx.strokeStyle=C.line;ctx.strokeRect(left,y,right-left,h);
        ctx.font='bold 22px Arial';ctx.fillStyle=C.maroon;aa.forEach((l,i)=>ctx.fillText(l,left+12,y+25+i*29));
        ctx.font='22px Arial';ctx.fillStyle=C.ink;bb.forEach((l,i)=>ctx.fillText(l,left+322,y+25+i*29));y+=h;
      }
    }
    page();heading(rep.title);para('Prepared '+rep.date+' | Preliminary concept — customer / Sri Ranga review required');para(rep.disclaimer);
    for(const [section,rows] of rep.rows.slice(0,-1)){heading(section);rows.forEach(([a,b])=>row(a,b));y+=18;}
    for(const im of images){need(780);heading(M.diagramNames[im.key]);ctx.drawImage(im.canvas,left,y,right-left,(right-left)*.6);y+=(right-left)*.6+15;para('Illustrative and unverified; confirm actual positions, quantities and connections.');}
    heading('Diagram schedules');rep.rows.at(-1)[1].forEach(([a,b])=>row(a,b));
    if(currentCanvas){pages.push({width:W,height:H,data:bytesFromURL(currentCanvas.toDataURL('image/jpeg',.93))});currentCanvas.width=1;currentCanvas.height=1;}
    return pages;
  }
  // Downloadable .docx with editable paragraphs/tables and inline diagram images, using ZIP store (no runtime library).
  function crc32(data){let c=0xffffffff;for(const v of data){c^=v;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
  function zip(files){
    const local=[],central=[];let offset=0,centralSize=0;
    for(const [name,value] of Object.entries(files)){
      const n=encoder.encode(name),d=typeof value==='string'?encoder.encode(value):value,crc=crc32(d);
      const h=new Uint8Array(30),v=new DataView(h.buffer);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint32(14,crc,true);v.setUint32(18,d.length,true);v.setUint32(22,d.length,true);v.setUint16(26,n.length,true);
      local.push(h,n,d);
      const ch=new Uint8Array(46),cv=new DataView(ch.buffer);cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint32(16,crc,true);cv.setUint32(20,d.length,true);cv.setUint32(24,d.length,true);cv.setUint16(28,n.length,true);cv.setUint32(42,offset,true);central.push(ch,n);centralSize+=ch.length+n.length;offset+=h.length+n.length+d.length;
    }
    const end=new Uint8Array(22),ev=new DataView(end.buffer);ev.setUint32(0,0x06054b50,true);ev.setUint16(8,Object.keys(files).length,true);ev.setUint16(10,Object.keys(files).length,true);ev.setUint32(12,centralSize,true);ev.setUint32(16,offset,true);return combine([...local,...central,end]);
  }
  const xml=s=>esc(String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,''));
  function docx(rep,images,logo){
    const declaration='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',ns='http://schemas.openxmlformats.org/',w='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const p=(text,bold=false,color='1F2A22',size=22,shade='')=>'<w:p><w:pPr><w:spacing w:after="100"/>'+(shade?'<w:shd w:fill="'+shade+'"/>':'')+'</w:pPr><w:r><w:rPr><w:rFonts w:ascii="Carlito" w:hAnsi="Carlito"/>'+(bold?'<w:b/>':'')+'<w:color w:val="'+color+'"/><w:sz w:val="'+size+'"/></w:rPr>'+String(text).split('\n').map((line,i)=>(i?'<w:br/>':'')+'<w:t xml:space="preserve">'+xml(line)+'</w:t>').join('')+'</w:r></w:p>';
    const title=t=>p(t,true,'6B1409',30),table=rows=>'<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>'+['top','left','bottom','right','insideH','insideV'].map(x=>'<w:'+x+' w:val="single" w:sz="4" w:color="E2D4A0"/>').join('')+'</w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="2800"/><w:gridCol w:w="6200"/></w:tblGrid>'+rows.map(([a,b])=>'<w:tr><w:tc><w:tcPr><w:tcW w:w="2800" w:type="dxa"/><w:shd w:fill="FBF3D5"/></w:tcPr>'+p(a,true,'6B1409')+'</w:tc><w:tc><w:tcPr><w:tcW w:w="6200" w:type="dxa"/></w:tcPr>'+p(b)+'</w:tc></w:tr>').join('')+'</w:tbl>';
    const pic=(id,cx,cy)=>'<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="'+cx+'" cy="'+cy+'"/><wp:docPr id="'+id+'" name="Plan image '+id+'"/><a:graphic><a:graphicData uri="'+ns+'drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="'+id+'" name="Plan image"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId'+id+'"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'+cx+'" cy="'+cy+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
    const imgs=images.map(im=>im.url);if(logo)imgs.push(logo);
    const doc=declaration+'<w:document xmlns:w="'+w+'" xmlns:r="'+ns+'officeDocument/2006/relationships" xmlns:wp="'+ns+'drawingml/2006/wordprocessingDrawing" xmlns:a="'+ns+'drawingml/2006/main" xmlns:pic="'+ns+'drawingml/2006/picture"><w:body>'+(logo?pic(imgs.length,600000,600000):'')+p('SRI RANGA TECH SOLUTIONS',true,'FBF3D5',34,'103D27')+p('NETWORKING & SECURITY SOLUTIONS | PRELIMINARY SOLUTION PLAN',true,'103D27',22,'F5E6A3')+title(rep.title)+p(rep.date)+p(rep.disclaimer)+rep.rows.slice(0,-1).map(([name,rows])=>title(name)+table(rows)).join('')+images.map((im,i)=>title(M.diagramNames[im.key])+pic(i+1,5400000,3240000)+p('Concept only; verify placement and connections.')).join('')+title('Diagram schedules')+table(rep.rows.at(-1)[1])+p(footer,true,'FBF3D5',18,'103D27')+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1000" w:right="1000" w:bottom="1000" w:left="1000"/></w:sectPr></w:body></w:document>';
    const files={'[Content_Types].xml':declaration+'<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      '_rels/.rels':declaration+'<Relationships xmlns="'+ns+'package/2006/relationships"><Relationship Id="rId1" Type="'+ns+'officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
      'word/document.xml':doc,'word/_rels/document.xml.rels':declaration+'<Relationships xmlns="'+ns+'package/2006/relationships">'+imgs.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+ns+'officeDocument/2006/relationships/image" Target="media/image'+(i+1)+'.png"/>').join('')+'</Relationships>'};
    imgs.forEach((url,i)=>files['word/media/image'+(i+1)+'.png']=bytesFromURL(url));return zip(files);
  }
  function exportFile(format,plan,drawings,notes,blueprint){
    const filename='Sri-Ranga-'+plan.mode+'-draft-plan';
    if(format==='json'){download(new Blob([JSON.stringify({version:1,mode:plan.mode,requirements:plan.r,diagrams:drawings,notes},null,2)],{type:'application/json'}),filename+'.json');return;}
    const rep=report(plan,drawings,notes),images=diagramImages(plan,drawings,blueprint),logo=logoData();
    if(format==='pdf')download(new Blob([pdfBytes(pdfPages(rep,images,document.querySelector('.brand img')))],{type:'application/pdf'}),filename+'.pdf');
    else if(format==='docx')download(new Blob([docx(rep,images,logo)],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}),filename+'.docx');
    else if(format==='html')download(new Blob([htmlDoc(rep,images,logo)],{type:'text/html;charset=utf-8'}),filename+'.html');
    else throw Error('Unknown document format.');
  }
  root.SriRangaPlanExport=Object.freeze({diagram,report,exportFile,pdfBytes,docx,htmlDoc});
})(globalThis);
