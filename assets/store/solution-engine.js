/* Public, offline planning model. No catalogue claims, credentials, network calls or approval decisions.
   All quantities are preliminary and scoped to identical sites unless noted. */
(function (root) {
  'use strict';
  const modes = {
    network: ['Network infrastructure builder', 'Switching, cabling, wireless and secure segmentation', 40],
    wireless: ['Wireless planning assistant', 'Coverage, concurrent devices and AP placement', 40],
    server: ['Server and storage sizing', 'Three-year compute, storage and backup capacity', 40],
    cctv: ['CCTV storage calculator', 'Camera capacity, recording retention and isolated surveillance', 40],
    firewall: ['Firewall selection assistant', 'Inspected throughput, VPN, WAN and security licensing', 40],
    small: ['Small office', 'Integrated network and security for a 10–25 user office', 15],
    growing: ['Growing business', 'Scalable architecture for a 25–100 user business', 60],
    enterprise: ['Enterprise or multi-site', 'Resilient architecture for 100+ users or multiple locations', 150]
  };
  // name, label, minimum, maximum, step, default, group
  const fields = [
    ['users','Users per site',1,5000,1,40,'site'], ['sites','Identical sites',1,100,1,1,'site'],
    ['floors','Floors per site',1,40,1,2,'site'], ['area','Area per floor (m²)',10,25000,1,400,'site'],
    ['width','Approx. floor width (m)',3,250,1,20,'site'],
    ['wired','Wired seats per site',0,5000,1,30,'network'], ['extra','Other wired devices per site',0,5000,1,5,'network'],
    ['growth','Capacity reserve (%)',0,100,1,25,'network'], ['apWatts','AP maximum power (W)',1,90,1,25,'wireless'],
    ['devices','Peak concurrent Wi-Fi devices per site',0,20000,1,80,'wireless'],
    ['coverage','Estimated coverage per AP (m²)',20,600,1,150,'wireless'],
    ['clients','Planning clients per AP',5,100,1,30,'wireless'],
    ['cameras','Cameras per site',0,2000,1,8,'cctv'], ['bitrate','Average measured/estimated Mbps per camera',0.1,100,0.1,4,'cctv'],
    ['duty','Recording activity (%)',1,100,1,100,'cctv'], ['days','Retention (days)',1,365,1,30,'cctv'],
    ['cameraWatts','Camera maximum power (W)',1,90,1,15,'cctv'],
    ['data','Live data per site (TB, decimal)',0,10000,0.1,4,'server'], ['annual','Annual data growth (%)',0,100,1,25,'server'],
    ['raid','Usable fraction of raw disks (%)',25,100,1,67,'server'], ['copies','Full backup equivalents',1,5,1,2,'server'],
    ['vcpu','Peak workload vCPU demand per site',1,4096,1,8,'server'], ['ram','Peak workload RAM (GB) per site',1,65536,1,32,'server'],
    ['rpo','Recovery point objective (hours)',1,168,1,24,'server'], ['rto','Recovery time objective (hours)',1,168,1,8,'server'],
    ['wan','Combined active WAN bandwidth per site (Mbps)',1,100000,1,200,'firewall'], ['links','WAN links per site',1,4,1,2,'firewall'],
    ['vpn','Peak remote VPN users per site',0,5000,1,10,'firewall'], ['vpnRate','Mbps per concurrent VPN user',1,1000,1,5,'firewall'],
    ['ha','Firewall HA pair (0 = no, 1 = yes)',0,1,1,0,'firewall']
  ];
  const names = ['project','description','rooms'];
  const groupMap = {network:['network','wireless','cctv','firewall'],wireless:['wireless','network','firewall'],server:['server','network','firewall'],cctv:['cctv','network','firewall'],firewall:['firewall','network'],small:['network','wireless','cctv','server','firewall'],growing:['network','wireless','cctv','server','firewall'],enterprise:['network','wireless','cctv','server','firewall']};
  const groups = {site:'Business and site',network:'Wired infrastructure',wireless:'Wireless capacity',server:'Compute and storage',cctv:'Surveillance',firewall:'Internet and security'};
  const defaults = mode => {
    if (!Object.hasOwn(modes,mode)) throw Error('Unknown solution');
    const u=modes[mode][2], enterprise=mode==='enterprise';
    return {...Object.fromEntries(fields.map(([k,,,,,v])=>[k,v])),users:u, wired:Math.ceil(u*.75),sites:enterprise?2:1,floors:mode==='small'?1:enterprise?3:2,area:mode==='small'?150:enterprise?800:400,width:mode==='small'?15:enterprise?40:20,cameras:groupMap[mode].includes('cctv')?(mode==='small'?4:enterprise?24:8):0,devices:groupMap[mode].includes('wireless')?u*2:0,ha:enterprise?1:0,wan:enterprise?1000:200,vpn:Math.ceil(u*.25),project:'',description:'',rooms:'Work area, Meeting room, IT rack, Reception'};
  };
  function normalize(mode, raw) {
    const base=defaults(mode), result={};
    if (!raw || typeof raw!=='object' || Array.isArray(raw)) throw Error('Enter valid requirements.');
    for(const [key,label,min,max,step] of fields){
      const value=Object.hasOwn(raw,key)?raw[key]:base[key];
      if(value===''||value===null||typeof value==='boolean'||!['number','string'].includes(typeof value)||!Number.isFinite(+value)||+value<min||+value>max||Math.abs((+value-min)/step-Math.round((+value-min)/step))>1e-6) throw Error(label+' must be between '+min+' and '+max+' (step '+step+').');
      result[key]=+value;
    }
    for(const k of names){const v=Object.hasOwn(raw,k)?raw[k]:base[k];if(typeof v!=='string'||v.length>(k==='description'?2000:k==='rooms'?400:120))throw Error('Check '+k+' length.');result[k]=v.trim();}
    if(result.wired>result.users)throw Error('Wired seats cannot exceed users; enter extra devices separately.');
    if(result.area/result.width<3||result.area/result.width>250)throw Error('Width and floor area imply a floor depth outside 3–250 m; adjust the dimensions.');
    if(result.vpn>result.users)throw Error('VPN users cannot exceed users per site.');
    if(mode==='cctv'&&!result.cameras)throw Error('Enter at least one camera for CCTV planning.');
    if(mode==='wireless'&&!result.devices)throw Error('Enter peak Wi-Fi device count.');
    return result;
  }
  const round=(n,p=1)=>+n.toFixed(p), up=n=>Math.ceil(n-1e-9);
  const disclaimer='Concept estimate only — not a surveyed design, RF heatmap, certified security assessment, final specification, quotation or approved solution. Sri Ranga must validate site measurements, datasheets, interoperability, regulations and costs before procurement or deployment.';
  function calculate(mode, raw){
    const r=normalize(mode,raw), g=groupMap[mode], has=k=>g.includes(k), growth=1+r.growth/100;
    // Ignore imported values for out-of-scope subsystems, just as the form does.
    if(!has('cctv'))r.cameras=0;if(!has('wireless'))r.devices=0;
    const coverage=has('wireless')&&r.devices?up(r.area/r.coverage):0, capacity=has('wireless')?up(r.devices*growth/r.floors/r.clients):0;
    const apFloor=Math.max(coverage,capacity), aps=apFloor*r.floors, cameraFloor=up(r.cameras/r.floors);
    const wiredFloor=up((r.wired+r.extra)*growth/r.floors), portsFloor=wiredFloor+apFloor+cameraFloor;
    // 24 nominal ports, 2 held for uplinks; separate floor distribution avoids pooled rounding under-sizing.
    const swFloor=Math.max(1,up(portsFloor/22)), switches=swFloor*r.floors, poeFloor=up((apFloor*r.apWatts+cameraFloor*r.cameraWatts)*1.25);
    const ports=portsFloor*r.floors, patch=up(portsFloor/24)*r.floors;
    const flow=up(r.wan*growth), vpn=up(r.vpn*r.vpnRate*growth);
    const live3=r.data*(1+r.annual/100)**3, usable=live3*growth, rawTB=usable/(r.raid/100), backupTB=live3*r.copies*growth;
    const cameraMbps=r.cameras*r.bitrate, videoTB=cameraMbps*86400*r.days*(r.duty/100)/8/1e6*1.2;
    const metrics=[], bom=[], assumptions=[], risks=[], actions=[], security=[
      'Separate staff, guest, management and any CCTV/server networks into VLANs; deny-by-default between zones and allow only required flows.',
      'Guest access: Internet only; management interfaces only from a restricted admin network with MFA where supported.',
      'Enable encrypted management, least privilege, configuration backups, centrally monitored logs, patching and recovery testing.'
    ];
    const metric=(label,value,detail)=>metrics.push({label,value:String(value),detail});
    const item=(name,qty,unit,spec)=>{if(qty>0)bom.push({name,qty:round(qty,2),unit,spec});};
    if(has('network')){
      metric('Access switches',switches*r.sites,'24-port concept; '+swFloor+' per floor, 22 endpoint ports each');
      metric('Cabling points',ports*r.sites,'Conservative floor rounding and '+r.growth+'% wired reserve');
      item('Managed access switch',switches*r.sites,'units','24-port nominal; individually verify uplinks, PoE ports and per-switch budget; '+poeFloor+' W aggregate minimum per floor.');
      item('Cat6 outlets and certified permanent links',ports*r.sites,'points','Measure routing; confirm media, distances, grounding and pathways.');
      item('24-port patch panel',patch*r.sites,'units','Allow spare rack space; verify copper/fibre uplink count.');
      item('Distribution / rack and UPS provision',r.floors*r.sites,'floor allowance','Confirm aggregation topology, actual rack units, redundant paths and UPS load/runtime.');
      assumptions.push('Wired endpoints, APs and cameras are distributed evenly across floors. Two switch ports per device are reserved for uplinks; actual topology and physical port counts require confirmation.');
      const subnet=hosts=>{let prefix=30;while(2**(32-prefix)-2<hosts&&prefix>8)prefix--;return '/'+prefix;};
      const staffHosts=up((r.wired+r.extra+r.devices)*growth),mgmtHosts=Math.max(2,aps+switches+4);
      security.push('Illustrative IPv4 subnet capacity per site: staff/client '+subnet(staffHosts)+' ('+staffHosts+' estimated addresses), management '+subnet(mgmtHosts)+(r.cameras?' and CCTV '+subnet(r.cameras+4):'')+'. Split guest or large broadcast domains as necessary. Allocate actual non-overlapping networks only after checking existing IP ranges, growth and DHCP requirements.');
      actions.push('Certify every installed link; verify VLAN isolation, uplink utilisation, failover and UPS runtime.');
    }
    if(has('wireless')){
      metric('Wireless APs',aps*r.sites,apFloor+' per floor: max('+coverage+' coverage, '+capacity+' capacity)');
      item('Managed Wi-Fi access point',aps*r.sites,'units','Indoor/outdoor rating, bands and channel plan based on survey; maximum power '+r.apWatts+' W.');
      assumptions.push('Wi-Fi coverage assumes '+r.coverage+' m²/AP and '+r.clients+' concurrent clients/AP; even device distribution and '+r.growth+'% capacity reserve.');
      risks.push('Walls, density, interference and roaming can materially change count. Perform predictive and on-site RF surveys; no measured heatmap is generated.');
      actions.push('Validate RSSI/SNR, channel utilisation, roaming and capacity using actual client workloads and a site survey.');
    }
    if(poeFloor){metric('PoE floor budget',poeFloor+' W','AP and camera maximum draw plus 25% margin; aggregate, not per switch');risks.push('Verify PoE standard and per-port power; distribute powered devices so no individual switch exceeds its rated budget.');}
    if(has('firewall')){
      metric('Inspected WAN throughput',flow+' Mbps','Minimum per site with security services enabled');
      metric('VPN capacity',vpn+' Mbps',r.vpn+' concurrent users/site; reserve included');
      item('Next-generation firewall',r.sites*(r.ha?2:1),'units',(r.ha?'HA pair; each node handles full site load. ':'')+'Verify threat inspection ≥ '+flow+' Mbps, VPN ≥ '+vpn+' Mbps and simultaneous traffic, sessions and interfaces.');
      item('Security/support subscription',r.sites*(r.ha?2:1),'entitlement allowance','IPS, malware/web protection, updates, reporting, VPN/HA entitlements as applicable; vendor quote required.');
      assumptions.push('WAN input is combined active throughput (not bandwidth per ISP). VPN capacity checked separately; validate overlap and encrypted traffic mix against OEM sizing.');
      risks.push('Marketing firewall throughput is not threat-inspection throughput. Check TLS inspection, session rates, VPN licensing, ISP SLA and actual failover configuration.');
      actions.push('Test WAN failover, approved VPN/MFA, firewall rules, recovery, updates and alert delivery.');
    }
    if(has('server')){
      metric('Year 3 usable primary',round(usable)+' TB/site','Data growth compounded three years plus reserve');
      metric('Raw primary disks',round(rawTB)+' TB/site','At '+r.raid+'% usable fraction; excludes exact drive rounding');
      metric('Backup capacity',round(backupTB)+' TB/site',r.copies+' full equivalents plus reserve');
      metric('Compute envelope',up(r.vcpu*growth)+' vCPU / '+up(r.ram*growth)+' GB/site','Peak requirement plus reserve, not a CPU model');
      item('Compute capacity',r.sites,'site allowance',up(r.vcpu*growth)+' vCPU and '+up(r.ram*growth)+' GB RAM/site; benchmark actual application and storage IOPS.');
      item('Raw primary disk capacity',Math.ceil(rawTB*100)/100*r.sites,'TB','Confirm RAID level, hot spares, drive size, filesystem overhead and failure-domain design.');
      item('Backup repository capacity',Math.ceil(backupTB*100)/100*r.sites,'TB','Independent copies; retention, compression and incremental change rates must be sized.');
      assumptions.push('Primary estimate uses decimal TB, user-selected usable fraction and compounded growth; backup estimate is full equivalents, not a deduplication guarantee.');
      risks.push('RPO '+r.rpo+' h / RTO '+r.rto+' h are targets, not guarantees. Validate application dependencies, licensing, restore throughput and offsite/immutable backup design.');
      security.push('Restrict server and backup networks; encrypt backups and maintain an offline or immutable copy with tested restore access.');
      actions.push('Benchmark CPU/RAM/IOPS, run backup and full restore tests, and verify RPO/RTO with the owner.');
    }
    if(has('cctv')&&r.cameras){
      metric('Recording capacity',round(videoTB)+' TB/site','Usable decimal TB at '+r.duty+'% activity, 20% headroom');
      metric('Peak camera ingress',round(cameraMbps)+' Mbps/site','All cameras recording simultaneously; duty does not reduce peak');
      item('IP camera',r.cameras*r.sites,'units','Confirm purpose, field of view, lighting, privacy and outdoor rating.');
      item('NVR / VMS recording channels',r.cameras*r.sites,'channels','Verify simultaneous bitrate, playback streams, codec and licences; select recorder count after design.');
      item('Usable surveillance disk capacity',Math.ceil(videoTB*100)/100*r.sites,'TB','Size raw drives after actual RAID, formatting and redundancy; do not use as raw capacity.');
      assumptions.push('Average bitrate supplied per camera; storage = Mbps × seconds × cameras × retention × duty / 8 / 1,000,000 × 1.20.');
      risks.push('Bitrate depends on camera, scene, codec and frame rate. Validate sample recordings; review camera placement, lawful retention and access controls.');
      security.push('No direct Internet exposure for cameras or recorder; restrict viewing to authorised users and isolate the CCTV VLAN.');
      actions.push('Verify each camera view, day/night sample bitrate, recording retention, playback, access restrictions and time synchronisation.');
    }
    if(r.sites>1){risks.push('All sites are assumed identical. For unequal sites create individual plans; survey inter-site latency, addressing, VPN/SD-WAN and failure domains.');security.push('Use non-overlapping site address space and authenticated site-to-site VPN or SD-WAN; document allowed inter-site flows.');}
    if(mode==='small'&&(r.users<10||r.users>25)||mode==='growing'&&(r.users<25||r.users>100)||mode==='enterprise'&&r.users<100&&r.sites===1) risks.push('User count is outside the selected business profile; sizing uses actual entered quantities rather than the profile label.');
    assumptions.unshift('Quantities across '+r.sites+' identical site(s); '+r.users+' users/site and '+r.floors+' floors/site. Floor plan and topology show representative site/floor, not every installed device.');
    if(r.description)risks.push('Free-text requirements are recorded verbatim for review; confirm they are reflected in the structured inputs. They are not interpreted as measurements or verified facts.');
    actions.unshift('Discovery: agree requirements, current assets, budget, business priorities and site authority; record exceptions.');
    actions.push('Review: obtain site-specific design, compatible OEM datasheets, itemised BOM, licence and lead-time validation, and customer approval before RFQ.');
    return {mode,r,metrics,bom,assumptions,risks,actions,security,counts:{aps,apFloor,switches,swFloor,portsFloor,cameraFloor},disclaimer};
  }
  const nodeTypes=['Internet','Firewall','Switch','Access point','Client zone','Server','Backup','Camera','Recorder','Rack','Room','Other','Router','Cloud','UPS','Desktop','Laptop','Printer','Phone','Storage','Sensor','Patch panel'];
  const shapeTypes=['Rectangle','Wall','Line','Text','Room','Door','Window','Dimension','Passage','Obstacle'];
  const iconSide=48,iconLimit=12;
  // One uniform world-unit-to-metre ratio, fitted inside the drawing's safe area.
  // The geometry is based on customer-entered width and area, not image recognition.
  function floorGeometry(plan){
    const width=plan.r.width,depth=plan.r.area/width,scale=Math.min(900/width,466/depth),w=width*scale,h=depth*scale;
    return {width,depth,scale,x:(1000-w)/2,y:(596-h)/2,w,h};
  }
  function insideFloor(plan,sh){const f=floorGeometry(plan);return [sh.x1,sh.x2].every(x=>x>=f.x-1e-6&&x<=f.x+f.w+1e-6)&&[sh.y1,sh.y2].every(y=>y>=f.y-1e-6&&y<=f.y+f.h+1e-6)&&sh.x1!==sh.x2&&sh.y1!==sh.y2;}
  function roomSize(plan,sh){const f=floorGeometry(plan);return {width:Math.abs(sh.x2-sh.x1)/f.scale,depth:Math.abs(sh.y2-sh.y1)/f.scale};}
  function measuredRoom(plan,{left,top,width,depth}){
    const f=floorGeometry(plan);if(![left,top,width,depth].every(Number.isFinite)||left<0||top<0||width<=0||depth<=0||left+width>f.width+1e-5||top+depth>f.depth+1e-5)throw Error('Room must fit inside the floor envelope and have positive dimensions.');
    return {x1:f.x+left*f.scale,y1:f.y+top*f.scale,x2:Math.min(f.x+f.w,f.x+(left+width)*f.scale),y2:Math.min(f.y+f.h,f.y+(top+depth)*f.scale)};
  }
  // A raster can be manually placed using a known full-image width; its
  // aspect is preserved. No geometry or scale is inferred from its pixels.
  function blueprintGeometry(plan,imageWidth,imageHeight,placement){
    if(![imageWidth,imageHeight].every(v=>Number.isFinite(v)&&v>0))throw Error('Invalid reference image dimensions.');
    const f=floorGeometry(plan),aspect=imageHeight/imageWidth;
    const width=placement?placement.width:Math.min(f.width,f.depth/aspect),depth=width*aspect;
    const left=placement?placement.left:(f.width-width)/2,top=placement?placement.top:(f.depth-depth)/2,opacity=placement?placement.opacity:.66;
    if(!Number.isFinite(opacity)||opacity<.1||opacity>1)throw Error('Image opacity must be between 10% and 100%.');
    const r=measuredRoom(plan,{left:Math.max(0,left),top:Math.max(0,top),width,depth});
    if(left< -1e-7||top< -1e-7)throw Error('Image must be inside the floor envelope.');
    return {x:r.x1,y:r.y1,w:r.x2-r.x1,h:r.y2-r.y1,left:Math.max(0,left),top:Math.max(0,top),width,depth,opacity};
  }
  function roomOverlaps(drawing){
    const rooms=(drawing.shapes||[]).filter(sh=>sh.type==='Room'),pairs=[];
    for(let i=0;i<rooms.length;i++)for(let j=i+1;j<rooms.length;j++){
      const a=rooms[i],b=rooms[j],w=Math.min(Math.max(a.x1,a.x2),Math.max(b.x1,b.x2))-Math.max(Math.min(a.x1,a.x2),Math.min(b.x1,b.x2)),h=Math.min(Math.max(a.y1,a.y2),Math.max(b.y1,b.y2))-Math.max(Math.min(a.y1,a.y2),Math.min(b.y1,b.y2));
      if(w>1e-6&&h>1e-6)pairs.push([a.label||a.id,b.label||b.id]);
    }return pairs;
  }
  // Optional draft engineering model. All calculations use one representative floor;
  // neither raster pixels nor suggested room rectangles are treated as surveyed walls.
  const engineeringDefaults=Object.freeze({routing:false,heatmap:false,clearance:.15,slack:15,copperLimit:90,frequency:5000,eirp:20,exponent:3,wallLoss:5,target:-67,riseDrop:0,heightDifference:0,calibration:0,noiseFloor:-95,snrTarget:25,rfView:'signal'});
  function engineeringSettings(value={}){
    if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid engineering settings.');
    const out={...engineeringDefaults},ranges={clearance:[0,2],slack:[0,100],copperLimit:[1,1000],frequency:[2400,6000],eirp:[-10,40],exponent:[2,6],wallLoss:[0,40],target:[-100,-30],riseDrop:[0,50],heightDifference:[0,20],calibration:[-30,30],noiseFloor:[-120,-40],snrTarget:[0,60]};
    for(const k of ['routing','heatmap'])if(Object.hasOwn(value,k)){if(typeof value[k]!=='boolean')throw Error('Invalid '+k+' setting.');out[k]=value[k];}
    for(const [k,[min,max]] of Object.entries(ranges))if(Object.hasOwn(value,k)){const n=value[k];if(typeof n!=='number'||!Number.isFinite(n)||n<min||n>max)throw Error('Invalid engineering value: '+k);out[k]=n;}
    if(Object.hasOwn(value,'rfView')){if(!['signal','snr','redundancy'].includes(value.rfView))throw Error('Invalid RF view.');out.rfView=value.rfView;}
    return out;
  }
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
  function pointSegmentDistance(p,a,b){const dx=b.x-a.x,dy=b.y-a.y,t=dx||dy?Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy))):0;return distance(p,{x:a.x+t*dx,y:a.y+t*dy});}
  function segmentDistance(a,b,c,d){
    const ab1=cross(a,b,c),ab2=cross(a,b,d),cd1=cross(c,d,a),cd2=cross(c,d,b);
    if(((ab1>0&&ab2<0)||(ab1<0&&ab2>0))&&((cd1>0&&cd2<0)||(cd1<0&&cd2>0)))return 0;
    return Math.min(pointSegmentDistance(a,c,d),pointSegmentDistance(b,c,d),pointSegmentDistance(c,a,b),pointSegmentDistance(d,a,b));
  }
  function engineeringWalls(plan,drawing){
    const f=floorGeometry(plan),toMetres=(x,y)=>({x:(x-f.x)/f.scale,y:(y-f.y)/f.scale}),segments=type=>(drawing.shapes||[]).filter(s=>s.type===type).map(s=>[toMetres(s.x1,s.y1),toMetres(s.x2,s.y2),s]).filter(([a,b])=>distance(a,b)>1e-5);
    const walls=segments('Wall'),passages=segments('Passage'),barriers=[],openings=[],used=new Set(),obstacles=segments('Obstacle').map(([a,b])=>({x1:Math.min(a.x,b.x),x2:Math.max(a.x,b.x),y1:Math.min(a.y,b.y),y2:Math.max(a.y,b.y)}));
    for(const [a,b,wall] of walls){
      const length=distance(a,b),dx=b.x-a.x,dy=b.y-a.y,at=t=>({x:a.x+t*dx,y:a.y+t*dy}),project=p=>((p.x-a.x)*dx+(p.y-a.y)*dy)/(length*length),cuts=[];
      passages.forEach(([p,q],i)=>{
        if(Math.abs(cross(a,b,p))/length>.05||Math.abs(cross(a,b,q))/length>.05)return;
        const lo=Math.max(0,Math.min(project(p),project(q))),hi=Math.min(1,Math.max(project(p),project(q)));
        if(hi-lo>1e-5){cuts.push([lo,hi]);used.add(i);}
      });
      const add=(lo,hi)=>{const c=at(lo),d=at(hi);barriers.push([c,d,wall]);};
      cuts.sort((x,y)=>x[0]-y[0]);let end=0;
      for(const [lo,hi] of cuts){if(lo>end+1e-7)add(end,lo);end=Math.max(end,hi);openings.push(at((lo+hi)/2));}
      if(end<1-1e-7)add(end,1);
    }
    return {walls,barriers,openings,obstacles,passages:passages.length,matched:used.size};
  }
  const boxesOverlap=(a,b,c,d,pad=0)=>Math.max(a.x,b.x)+pad>=Math.min(c.x,d.x)&&Math.min(a.x,b.x)-pad<=Math.max(c.x,d.x)&&Math.max(a.y,b.y)+pad>=Math.min(c.y,d.y)&&Math.min(a.y,b.y)-pad<=Math.max(c.y,d.y);
  function hitsRect(a,b,r,pad){
    let lo=0,hi=1;
    for(const [axis,min,max] of [['x',r.x1-pad,r.x2+pad],['y',r.y1-pad,r.y2+pad]]){
      const delta=b[axis]-a[axis];if(Math.abs(delta)<1e-10){if(a[axis]<min||a[axis]>max)return false;continue;}
      const t=(min-a[axis])/delta,u=(max-a[axis])/delta;lo=Math.max(lo,Math.min(t,u));hi=Math.min(hi,Math.max(t,u));if(lo>hi)return false;
    }
    return true;
  }
  function cableRoutes(plan,drawing,settings,wallData){
    const f=floorGeometry(plan),inside=p=>p.x>=-1e-7&&p.y>=-1e-7&&p.x<=f.width+1e-7&&p.y<=f.depth+1e-7,
      clear=(a,b)=>inside(a)&&inside(b)&&wallData.barriers.every(([c,d,wall])=>{const pad=settings.clearance+(wall.wallThickness||0)/2+1e-7;return !boxesOverlap(a,b,c,d,pad)||segmentDistance(a,b,c,d)>pad;})&&wallData.obstacles.every(r=>!hitsRect(a,b,r,settings.clearance+1e-7)),
      nodes=new Map(drawing.nodes.map(n=>[n.id,{x:(n.x-f.x)/f.scale,y:(n.y-f.y)/f.scale,label:n.label}]));
    // Distance-weighted A* on a bounded eight-neighbour grid, augmented by exact
    // passage midpoints (so small openings aren't necessarily lost to raster resolution).
    const step=Math.max(f.width,f.depth)/48,nx=Math.max(1,Math.ceil(f.width/step)),ny=Math.max(1,Math.ceil(f.depth/step)),cells=[];
    for(let y=0;y<ny;y++)for(let x=0;x<nx;x++)cells.push({x:(x+.5)*f.width/nx,y:(y+.5)*f.depth/ny});
    const gridSize=cells.length;
    for(const p of wallData.openings)if(clear(p,p)&&!cells.slice(gridSize).some(q=>distance(p,q)<1e-6))cells.push(p);
    const open=cells.map(p=>clear(p,p)),adj=cells.map(()=>[]);
    const add=(i,j)=>{if(open[i]&&open[j]&&clear(cells[i],cells[j])){const cost=distance(cells[i],cells[j]);adj[i].push([j,cost]);adj[j].push([i,cost]);}};
    for(let i=0;i<gridSize;i++){const x=i%nx,y=Math.floor(i/nx);for(const [dx,dy] of [[1,0],[0,1],[1,1],[-1,1]]){const xx=x+dx,yy=y+dy;if(xx>=0&&xx<nx&&yy>=0&&yy<ny)add(i,yy*nx+xx);}}
    for(let i=gridSize;i<cells.length;i++)for(let j=0;j<i;j++)if(distance(cells[i],cells[j])<=step*3)add(i,j);
    const terminalCache=new Map();
    function nearest(id,p){if(!terminalCache.has(id)){const options=cells.map((c,i)=>({i,d:distance(p,c)})).filter(v=>open[v.i]&&v.d<=step*3).sort((a,b)=>a.d-b.d).filter(v=>clear(p,cells[v.i])).slice(0,12);terminalCache.set(id,options);}return terminalCache.get(id);}
    const world=p=>({x:f.x+p.x*f.scale,y:f.y+p.y*f.scale});
    // Binary min heap with stale-distance skipping and Euclidean admissible heuristic.
    function search(starts,ends,b){
      const best=new Float64Array(cells.length);best.fill(Infinity);const prev=new Int32Array(cells.length);prev.fill(-2);const heap=[],endCost=new Map(ends.map(v=>[v.i,v.d]));
      const push=(i,g)=>{const item={i,g,f:g+distance(cells[i],b)};let k=heap.length;heap.push(item);while(k){const parent=(k-1)>>1;if(heap[parent].f<=item.f)break;heap[k]=heap[parent];k=parent;}heap[k]=item;};
      const pop=()=>{const out=heap[0],tail=heap.pop();if(heap.length){let k=0;while(k*2+1<heap.length){let child=k*2+1;if(child+1<heap.length&&heap[child+1].f<heap[child].f)child++;if(heap[child].f>=tail.f)break;heap[k]=heap[child];k=child;}heap[k]=tail;}return out;};
      for(const {i,d} of starts)if(d<best[i]){best[i]=d;prev[i]=-1;push(i,d);}
      let found=-1,cost=Infinity;
      while(heap.length){const {i,g,f:rank}=pop();if(g!==best[i])continue;if(rank>=cost)break;
        if(endCost.has(i)&&g+endCost.get(i)<cost){found=i;cost=g+endCost.get(i);}
        for(const [j,d] of adj[i])if(g+d<best[j]-1e-9){best[j]=g+d;prev[j]=i;push(j,best[j]);}
      }
      if(found<0)return null;const points=[];for(let i=found;i>=0;i=prev[i])points.push(cells[i]);return points.reverse();
    }
    return drawing.links.flatMap((l,index)=>{
      if(l.style==='Wireless'||l.style==='VPN')return [];
      const a=nodes.get(l.from),b=nodes.get(l.to),base={index,from:a.label,to:b.label,style:l.style||'Cable'};
      if(!inside(a)||!inside(b))return [{...base,status:'Outside floor'}];
      if(!clear(a,a)||!clear(b,b))return [{...base,status:'Endpoint too near wall or obstacle'}];
      let path;
      if(clear(a,b))path=[a,b];
      else{
        const points=search(nearest(l.from,a),nearest(l.to,b),b);
        if(!points)return [{...base,status:'No clear grid route'}];
        const raw=[a,...points,b];path=[a];
        for(let i=0;i<raw.length-1;){let j=raw.length-1;while(j>i+1&&!clear(raw[i],raw[j]))j--;path.push(raw[j]);i=j;}
      }
      const length=path.slice(1).reduce((sum,p,i)=>sum+distance(p,path[i]),0),total=length+settings.riseDrop,allowance=total*(1+settings.slack/100);
      return [{...base,status:'Estimated',length,total,allowance,bends:Math.max(0,path.length-2),review:base.style==='Cable'&&allowance>settings.copperLimit,path:path.map(world)}];
    });
  }
  function rfCoverage(plan,drawing,settings,wallData){
    const f=floorGeometry(plan),aps=drawing.nodes.filter(n=>n.type==='Access point').map(n=>({x:(n.x-f.x)/f.scale,y:(n.y-f.y)/f.scale,eirp:n.rfEirp??settings.eirp})).filter(p=>p.x>=0&&p.x<=f.width&&p.y>=0&&p.y<=f.depth);
    const totalAPs=drawing.nodes.filter(n=>n.type==='Access point').length;
    if(!aps.length)return {aps:0,totalAPs,cells:[],coverage:null,snrCoverage:null,redundancy:null};
    const sampleAxis=Math.max(12,Math.min(36,Math.floor(Math.sqrt(12000000/Math.max(1,aps.length*wallData.barriers.length))))),reference=32.4+20*Math.log10(settings.frequency)-60,step=Math.max(f.width,f.depth)/sampleAxis,nx=Math.max(1,Math.ceil(f.width/step)),ny=Math.max(1,Math.ceil(f.depth/step)),w=f.width/nx,h=f.depth/ny,cells=[];let covered=0,snrCovered=0,redundant=0,min=Infinity,max=-Infinity;
    for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
      const center={x:(x+.5)*w,y:(y+.5)*h};let signal=-Infinity,second=-Infinity;
      for(const a of aps){
        let loss=0;const crossed=new Set();
        for(const [c,d,wall] of wallData.barriers)if(!crossed.has(wall)&&boxesOverlap(a,center,c,d,1e-7)&&segmentDistance(a,center,c,d)<1e-7){crossed.add(wall);loss+=wall.wallLossDb??settings.wallLoss;}
        const dbm=a.eirp-reference-10*settings.exponent*Math.log10(Math.max(1,Math.hypot(distance(a,center),settings.heightDifference)))-loss+settings.calibration;
        if(dbm>signal){second=signal;signal=dbm;}else second=Math.max(second,dbm);
      }
      const snr=signal-settings.noiseFloor;if(signal>=settings.target)covered++;if(snr>=settings.snrTarget)snrCovered++;if(second>=settings.target)redundant++;
      min=Math.min(min,signal);max=Math.max(max,signal);
      const val=settings.rfView==='snr'?snr:settings.rfView==='redundancy'?second:signal,threshold=settings.rfView==='snr'?settings.snrTarget:settings.target;
      cells.push({x:f.x+x*w*f.scale,y:f.y+y*h*f.scale,w:w*f.scale,h:h*f.scale,signal,snr,second:Number.isFinite(second)?second:null,level:val>=threshold?'target':val>=threshold-10?'marginal':'weak'});
    }
    return {aps:aps.length,totalAPs,cells,coverage:100*covered/cells.length,snrCoverage:100*snrCovered/cells.length,redundancy:100*redundant/cells.length,min,max};
  }
  const engineeringCache=new WeakMap();
  function engineeringAnalysis(plan,drawing){
    if(!drawing.scaled||!drawing.engineering)return null;
    const settings=engineeringSettings(drawing.engineering);if(!settings.routing&&!settings.heatmap)return null;
    const signature=JSON.stringify([plan.r.width,plan.r.area,settings,drawing.nodes.map(({id,type,x,y,label,rfEirp})=>[id,type,x,y,label,rfEirp]),drawing.links,(drawing.shapes||[]).filter(s=>['Wall','Passage','Obstacle'].includes(s.type))]);
    const cached=engineeringCache.get(drawing);if(cached?.signature===signature)return cached.result;
    const walls=engineeringWalls(plan,drawing),complex=walls.barriers.length>600||walls.openings.length>300||walls.obstacles.length>100,warning=complex?'Engineering geometry is too complex for a reliable bounded browser calculation. Split the floor or reduce reviewed geometry.':null;
    const routes=settings.routing?(complex?drawing.links.flatMap((l,index)=>['Wireless','VPN'].includes(l.style)?[]:[{index,from:drawing.nodes.find(n=>n.id===l.from).label,to:drawing.nodes.find(n=>n.id===l.to).label,style:l.style||'Cable',status:'Geometry limit — review required'}]):cableRoutes(plan,drawing,settings,walls)):[],rf=settings.heatmap&&!complex?rfCoverage(plan,drawing,settings,walls):null;
    const result={settings,wallCount:walls.walls.length,obstacleCount:walls.obstacles.length,passageCount:walls.passages,matchedPassages:walls.matched,routes,rf,warning};engineeringCache.set(drawing,{signature,result});return result;
  }
  // Local multi-angle stroke tracing. User-selected sensitivity and polarity;
  // no semantic inference. Merge adjacent parallel raster runs, rank longest,
  // and leave all candidates unaccepted.
  function detectWallCandidates(rgba,width,height,options={}){
    if(!Number.isInteger(width)||!Number.isInteger(height)||width<2||height<2||width>640||height>640||rgba.length!==width*height*4)throw Error('Invalid candidate image size.');
    const threshold=options.threshold??125,minFraction=options.minFraction??.12,invert=options.invert??false;
    if(!Number.isFinite(threshold)||threshold<30||threshold>225||!Number.isFinite(minFraction)||minFraction<.06||minFraction>.5||typeof invert!=='boolean')throw Error('Invalid candidate sensitivity.');
    const dark=new Uint8Array(width*height);
    for(let i=0;i<dark.length;i++){const luminance=.2126*rgba[i*4]+.7152*rgba[i*4+1]+.0722*rgba[i*4+2];dark[i]=rgba[i*4+3]>160&&(invert?luminance>255-threshold:luminance<threshold)?1:0;}
    const lines=[],clamp=(v,max)=>Math.max(0,Math.min(max,v));
    for(const degrees of [0,90,15,30,45,60,75,105,120,135,150,165]){
      const angle=degrees*Math.PI/180,cs=Math.abs(Math.cos(angle))<1e-9?0:Math.cos(angle),sn=Math.abs(Math.sin(angle))<1e-9?0:Math.sin(angle);
      const corners=[[0,0],[width-1,0],[0,height-1],[width-1,height-1]],us=corners.map(([x,y])=>x*cs+y*sn),vs=corners.map(([x,y])=>-x*sn+y*cs),u0=Math.floor(Math.min(...us)),u1=Math.ceil(Math.max(...us)),v0=Math.floor(Math.min(...vs)),v1=Math.ceil(Math.max(...vs)),minimum=Math.max(12,Math.ceil((u1-u0+1)*minFraction)),merged=[];
      for(let v=v0;v<=v1;v++){
        let start=null,last=null,hits=0;
        const accept=()=>{if(start!==null&&last-start+1>=minimum&&hits/(last-start+1)>=.78){
          const match=merged.find(m=>v-m.last<=2&&Math.abs(start-m.start)<=5&&Math.abs(last-m.end)<=5);
          if(match){match.last=v;match.count++;}else merged.push({first:v,last:v,start,end:last,count:1});
        }start=last=null;hits=0;};
        for(let u=u0;u<=u1+1;u++){const x=Math.round(u*cs-v*sn),y=Math.round(u*sn+v*cs),on=u<=u1&&x>=0&&x<width&&y>=0&&y<height&&dark[y*width+x];if(on){if(start===null)start=u;last=u;hits++;}else if(start!==null&&(u-last>2||u===u1+1))accept();}
      }
      for(const m of merged){const v=(m.first+m.last)/2,p=u=>({x:clamp(u*cs-v*sn,width-1),y:clamp(u*sn+v*cs,height-1)}),a=p(m.start),b=p(m.end);lines.push({a,b,score:distance(a,b),angle:degrees});}
    }
    const ordered=lines.sort((a,b)=>b.score-a.score),out=[];
    for(const line of ordered){
      // Suppress shorter duplicates from neighbouring angle scans of the same stroke.
      if(out.some(q=>pointSegmentDistance(line.a,q.a,q.b)<=3&&pointSegmentDistance(line.b,q.a,q.b)<=3))continue;
      out.push(line);if(out.length===60)break;
    }
    return out.map(({a,b})=>({x1:a.x/(width-1),y1:a.y/(height-1),x2:b.x/(width-1),y2:b.y/(height-1)}));
  }
  // Bounded ASCII DXF 2D model-space interchange. Never execute, fetch, or load
  // external references. Curves are explicitly flattened to editable line segments.
  const cadUnits=Object.freeze({'1':{label:'Inches',metres:.0254},'2':{label:'Feet',metres:.3048},'4':{label:'Millimetres',metres:.001},'5':{label:'Centimetres',metres:.01},'6':{label:'Metres',metres:1}});
  const shapeLimit=300,cadLimit=3000;
  function parseDxf(source){
    if(typeof source!=='string'||source.length>2*1024*1024||source.includes('\0')||source.startsWith('AutoCAD Binary DXF'))throw Error('Use an ASCII DXF file under 2 MB (not binary DXF or DWG).');
    const rows=source.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').split('\n');if(rows.at(-1)==='')rows.pop();
    if(rows.length%2||rows.length>100000)throw Error('Invalid or too complex DXF group data.');
    const pairs=[];for(let i=0;i<rows.length;i+=2){const code=rows[i].trim();if(!/^-?\d{1,4}$/.test(code))throw Error('Invalid DXF group code.');pairs.push([+code,rows[i+1].trim()]);}
    const get=(record,k,def='')=>record.find(x=>x[0]===k)?.[1]??def;
    const num=(r,k,def=0)=>{const raw=get(r,k,String(def)),v=Number(raw);if(!raw||!Number.isFinite(v)||Math.abs(v)>1e12)throw Error('Invalid DXF coordinate or numeric value.');return v;};
    const point=(r,k)=>{if(get(r,k)===''||get(r,k+10)==='')throw Error('Missing required DXF point.');return {x:num(r,k),y:num(r,k+10)};};
    const plain=s=>String(s).replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,70);
    let section='',units='',eof=false,entities=[],blocks=new Map(),block=null;
    for(let i=0;i<pairs.length;){
      const [code,type]=pairs[i++];
      if(code===0&&type==='SECTION'){if(pairs[i]?.[0]!==2)throw Error('Invalid DXF section.');section=pairs[i++][1];continue;}
      if(code===0&&type==='ENDSEC'){section='';block=null;continue;}
      if(code===0&&type==='EOF'){eof=true;break;}
      if(section==='HEADER'&&code===9&&type==='$INSUNITS'){if(pairs[i]?.[0]===70)units=pairs[i][1];continue;}
      if(code!==0||!['ENTITIES','BLOCKS'].includes(section))continue;
      const record=[];while(i<pairs.length&&pairs[i][0]!==0)record.push(pairs[i++]);const entity={type,record};
      if(section==='ENTITIES')entities.push(entity);
      else if(type==='BLOCK'){const name=get(record,2).toUpperCase();block={base:point(record,10),entities:[],external:!!(num(record,70)&(4|8|16))};if(name&&!blocks.has(name))blocks.set(name,block);else block=null;}
      else if(type==='ENDBLK')block=null;else if(block)block.entities.push(entity);
    }
    if(!eof||!entities.length)throw Error('No readable DXF model-space entities.');
    const parts=[],skipped=Object.create(null),layers=new Map();
    let visits=0;
    function skip(type){const name=plain(type)||'Unknown',key=Object.hasOwn(skipped,name)||Object.keys(skipped).length<60?name:'Other unsupported';skipped[key]=(skipped[key]||0)+1;}
    function push(layer,kind,a,b,label=''){
      if(parts.length>=cadLimit)throw Error('DXF expands beyond 3,000 editable segments. Export a simpler floor or selected layers.');
      if(![a.x,a.y,b.x,b.y].every(v=>Number.isFinite(v)&&Math.abs(v)<=1e12))throw Error('Invalid transformed DXF coordinate.');
      if(kind==='Line'&&distance(a,b)<1e-9)return;
      if(!layers.has(layer)){if(layers.size>=80)throw Error('DXF has more than 80 layers. Export only the desired floor layers.');layers.set(layer,0);}
      layers.set(layer,layers.get(layer)+1);parts.push({layer,kind,x1:a.x,y1:a.y,x2:b.x,y2:b.y,label:plain(label)});
    }
    const identity=p=>p;
    function arcPoints(center,r,start,sweep){
      if(!(r>0)||!Number.isFinite(sweep))throw Error('Invalid DXF arc.');
      const n=Math.max(2,Math.min(36,Math.ceil(Math.abs(sweep)/(Math.PI/12))));
      return Array.from({length:n+1},(_,i)=>({x:center.x+r*Math.cos(start+sweep*i/n),y:center.y+r*Math.sin(start+sweep*i/n)}));
    }
    function polySegment(a,b,bulge){
      if(!bulge||distance(a,b)<1e-9)return [a,b];
      const chord=distance(a,b),theta=4*Math.atan(bulge),offset=chord*(1-bulge*bulge)/(4*bulge),
        center={x:(a.x+b.x)/2-(b.y-a.y)/chord*offset,y:(a.y+b.y)/2+(b.x-a.x)/chord*offset};
      const points=arcPoints(center,distance(center,a),Math.atan2(a.y-center.y,a.x-center.x),theta);points[0]=a;points[points.length-1]=b;return points;
    }
    function emitList(list,transform=identity,inherited='0',stack=[]){
      for(let i=0;i<list.length;i++){
        if(++visits>10000)throw Error('DXF entity expansion limit exceeded.');
        const {type,record:r}=list[i];if(num(r,67)!==0||get(r,410,'Model').toLowerCase()!=='model'){skip('Paper space');continue;}
        const rawLayer=get(r,8,'0')==='0'?inherited:get(r,8,'0');if(rawLayer.length>70||/[\u0000-\u001f\u007f]/.test(rawLayer)){skip('Layer name unsupported');continue;}const layer=rawLayer||'0';
        if(num(r,210)!==0||num(r,220)!==0||num(r,230,1)!==1){skip(type+' (non-planar)');continue;}
        const segment=(a,b)=>push(layer,'Line',transform(a),transform(b));
        const path=(ps,closed)=>{for(let j=0;j<ps.length-(closed?0:1);j++){const curve=polySegment(ps[j],ps[(j+1)%ps.length],ps[j].bulge||0);for(let k=1;k<curve.length;k++)segment(curve[k-1],curve[k]);}};
        if(type==='LINE'){if(Math.abs(num(r,30)-num(r,31))>1e-7){skip('LINE (3D)');continue;}segment(point(r,10),point(r,11));}
        else if(type==='LWPOLYLINE'){
          const ps=[];let p=null;for(const [k,v] of r){if(k===10){p={x:num([[k,v]],10),y:null,bulge:0};ps.push(p);}else if(p&&k===20)p.y=num([[k,v]],20);else if(p&&k===42)p.bulge=num([[k,v]],42);}
          if(ps.length<2||ps.some(v=>v.y===null))throw Error('Invalid DXF polyline.');path(ps,!!(num(r,70)&1));
        }else if(type==='POLYLINE'){
          const ps=[],flags=num(r,70);while(i+1<list.length&&list[i+1].type==='VERTEX'){const v=list[++i].record;if(++visits>10000)throw Error('DXF entity limit exceeded.');ps.push({...point(v,10),bulge:num(v,42)});}if(list[i+1]?.type==='SEQEND')i++;
          if(flags&(8|16|64)){skip('POLYLINE (3D/mesh)');continue;}if(ps.length>=2)path(ps,!!(flags&1));
        }else if(type==='ARC'||type==='CIRCLE'){
          const start=type==='CIRCLE'?0:num(r,50)*Math.PI/180,end=num(r,51)*Math.PI/180,sweep=type==='CIRCLE'?2*Math.PI:((end-start)%(2*Math.PI)+2*Math.PI)%(2*Math.PI);
          if(!sweep){skip(type+' (empty)');continue;}const ps=arcPoints(point(r,10),num(r,40),start,sweep);for(let j=1;j<ps.length;j++)segment(ps[j-1],ps[j]);
        }else if(type==='TEXT'||type==='MTEXT'){
          const label=r.filter(x=>x[0]===1||x[0]===3).map(x=>x[1]).join(' ').replace(/\\P/g,' ').replace(/[{}]/g,'');const p=transform(point(r,10));if(label)push(layer,'Text',p,p,label);
        }else if(type==='INSERT'){
          const name=get(r,2).toUpperCase(),b=blocks.get(name);if(!b||b.external||stack.includes(name)||stack.length>=4||num(r,70,1)!==1||num(r,71,1)!==1){skip('INSERT (unresolved/array/depth)');continue;}
          const p=point(r,10),sx=num(r,41,1),sy=num(r,42,1),theta=num(r,50)*Math.PI/180;if(!sx||!sy){skip('INSERT (zero scale)');continue;}
          emitList(b.entities,q=>{const x=(q.x-b.base.x)*sx,y=(q.y-b.base.y)*sy;return transform({x:p.x+x*Math.cos(theta)-y*Math.sin(theta),y:p.y+x*Math.sin(theta)+y*Math.cos(theta)});},layer,[...stack,name]);
        }else if(!['SEQEND','ATTRIB','VERTEX'].includes(type))skip(type);
      }
    }
    emitList(entities);
    if(!parts.length)throw Error('No supported 2D DXF geometry. Export model-space lines, polylines, curves or text.');
    return {units:Object.hasOwn(cadUnits,units)?units:'',parts,layers:[...layers].map(([name,count])=>({name,count})),skipped:Object.entries(skipped).map(([type,count])=>({type,count}))};
  }
  function placeDxf(plan,parsed,options){
    const unit=cadUnits[options.unit];if(!Object.hasOwn(cadUnits,options.unit)||!unit)throw Error('Select the original DXF units.');
    const selected=options.layers;if(!selected||typeof selected!=='object')throw Error('Select DXF layers.');
    const allowed=['Line','Wall','Passage','Window','Door'];
    const chosen=parsed.parts.filter(p=>Object.hasOwn(selected,p.layer)&&allowed.includes(selected[p.layer]));
    if(!chosen.length)throw Error('Select at least one layer.');
    const minX=Math.min(...chosen.flatMap(p=>[p.x1,p.x2])),maxX=Math.max(...chosen.flatMap(p=>[p.x1,p.x2])),minY=Math.min(...chosen.flatMap(p=>[p.y1,p.y2])),maxY=Math.max(...chosen.flatMap(p=>[p.y1,p.y2]));
    const width=(maxX-minX)*unit.metres,depth=(maxY-minY)*unit.metres,left=options.left,top=options.top,f=floorGeometry(plan);
    if(![left,top,width,depth].every(Number.isFinite)||left<0||top<0)throw Error('Invalid DXF placement.');
    const fits=left+width<=f.width+1e-6&&top+depth<=f.depth+1e-6;
    if(!fits)return {width,depth,fits,shapes:[]};
    const x=v=>f.x+(left+(v-minX)*unit.metres)*f.scale,y=v=>f.y+(top+(maxY-v)*unit.metres)*f.scale;
    return {width,depth,fits,shapes:chosen.map(p=>({type:p.kind==='Text'?'Text':selected[p.layer],label:p.label,x1:x(p.x1),y1:y(p.y1),x2:x(p.x2),y2:y(p.y2),cadLayer:p.layer}))};
  }
  const validIconPixels=v=>typeof v==='string'&&v.length===iconSide*iconSide*4/3*4&&/^[A-Za-z0-9+/]+$/.test(v);
  const linkStyles=['Cable','Fibre','Wireless','VPN'];
  const portIds=Object.freeze(['nw','n','ne','e','se','s','sw','w']);
  const linkKey=l=>l.from<l.to?l.from+':'+(l.fromPort||'auto')+'|'+l.to+':'+(l.toPort||'auto'):l.to+':'+(l.toPort||'auto')+'|'+l.from+':'+(l.fromPort||'auto');
  const diagramNames={logical:'Logical network and security',physical:'Physical infrastructure',visual:'Illustrative floor layout'};
  function diagrams(p){
    const {r,counts:c}=p, g=groupMap[p.mode], n=(id,type,label,x,y)=>({id,type,label,x,y}), l=(from,to,label='')=>({from,to,label});
    const logical={nodes:[n('wan','Internet',r.links+' WAN link(s)',500,65),n('fw','Firewall',r.ha?'Firewall HA pair':'NGFW / gateway',500,165),n('core','Switch','Managed distribution',500,265)],links:[l('wan','fw','WAN'),l('fw','core','Trunk / zones')]};
    const segments=[['staff','Client zone','Staff VLAN'],['guest','Client zone','Guest VLAN'],['mgmt','Client zone','Management VLAN']];
    if(g.includes('wireless')&&c.aps)segments.push(['ap','Access point',c.aps+' APs/site']);
    if(g.includes('server'))segments.push(['server','Server','Server / backup VLAN']);
    if(g.includes('cctv')&&r.cameras)segments.push(['cctv','Camera','CCTV VLAN / NVR']);
    segments.forEach(([id,type,label],i)=>{logical.nodes.push(n(id,type,label,90+i*(820/(segments.length-1)),405));logical.links.push(l('core',id));});
    if(r.sites>1){logical.nodes.push(n('branch','Cloud',(r.sites-1)+' other site(s)',155,165));logical.links.push(l('fw','branch','VPN / SD-WAN'));}
    if(g.includes('server')){logical.nodes.push(n('backup','Backup','Protected backup',logical.nodes.find(x=>x.id==='server').x,525));logical.links.push(l('server','backup','Restricted'));}
    if(g.includes('cctv')&&r.cameras){logical.nodes.push(n('recorder','Recorder','NVR / VMS',logical.nodes.find(x=>x.id==='cctv').x,525));logical.links.push(l('cctv','recorder','Recording'));}
    const physical={nodes:[n('edge','Firewall',r.ha?'2 firewalls / HA':'Firewall',500,80),n('rack','Rack','Main rack / UPS',500,180),n('floor','Switch',c.swFloor+' switches / floor',500,290),n('outlets','Client zone',c.portsFloor+' links/floor',145,400),n('uplink','Patch panel',r.floors+' floors / site',855,400)],links:[l('edge','rack'),l('rack','floor','Backbone'),l('floor','outlets','Cat6 / fibre'),l('floor','uplink','Repeat per floor')]};
    if(c.apFloor){physical.nodes.push(n('ap','Access point',c.apFloor+' APs/floor',340,480));physical.links.push(l('floor','ap','PoE'));}
    if(r.cameras&&g.includes('cctv')){physical.nodes.push(n('cam','Camera',c.cameraFloor+' cameras / floor',660,480));physical.links.push(l('floor','cam','PoE'));}
    if(g.includes('server')){physical.nodes.push(n('srv','Server','Compute + storage',160,180));physical.links.push(l('rack','srv'));}
    const rooms=r.rooms.split(/[,;\n]/).map(x=>x.trim()).filter(Boolean).slice(0,12);
    const visual={nodes:[],links:[],shapes:[],scaled:true};
    const floor=floorGeometry(p);
    // Illustrative zones, not inferred walls. Use a generous central corridor and
    // allocate markers in available slots rather than stacking boxes on room labels.
    const names=rooms.length?rooms:['Work area'], cols=names.length<=3?names.length:Math.min(4,Math.ceil(Math.sqrt(names.length))), rows=Math.ceil(names.length/cols);
    const gap=Math.min(20,floor.w/(cols*5),floor.h/(rows*5)), cellH=(floor.h-(rows-1)*gap)/rows;
    const slots=[];
    names.forEach((label,i)=>{
      const row=Math.floor(i/cols),columns=Math.min(cols,names.length-row*cols),cellW=(floor.w-(columns-1)*gap)/columns;
      const x=floor.x+(i%cols)*(cellW+gap),y=floor.y+row*(cellH+gap);
      visual.shapes.push({id:'room'+i,type:'Rectangle',label:label.slice(0,70),x1:x,y1:y,x2:x+cellW,y2:y+cellH});
      const inset=Math.min(42,cellH/3),nx=Math.max(1,Math.floor(cellW/92)),ny=Math.max(1,Math.floor((cellH-inset)/65));
      for(let j=0;j<ny;j++)for(let k=0;k<nx;k++)slots.push({x:x+(k+.5)*cellW/nx,y:y+inset+(j+.5)*(cellH-inset)/ny,room:i});
    });
    // Spread equipment across zones as a concept only. Very dense plans use
    // grouped AP/camera symbols; the BOM remains the authoritative sizing.
    const groups=names.map((_,i)=>slots.filter(x=>x.room===i));
    const itRoom=names.findIndex(label=>/\b(it|rack|server|equipment|network)\b/i.test(label)), reserved=groups[itRoom>=0?itRoom:0].splice(0,1+Number(g.includes('firewall'))+Number(g.includes('server')));
    const ordered=[...reserved];for(let row=0;row<Math.max(...groups.map(g=>g.length));row++)for(const group of groups)if(group[row])ordered.push(group[row]);
    const devices=[['rack','Rack','IT rack']];
    if(g.includes('firewall'))devices.push(['fw','Firewall','Firewall']);
    if(g.includes('server'))devices.push(['server','Server','Server']);
    const available=Math.max(2,ordered.length-devices.length), apCount=c.apFloor?Math.min(c.apFloor,12,Math.max(1,Math.floor(available*(r.cameras&&g.includes('cctv')?.6:1)))):0;
    const camCount=r.cameras&&g.includes('cctv')?Math.min(c.cameraFloor,8,Math.max(1,available-apCount)):0;
    for(let i=0;i<apCount;i++)devices.push(['ap'+i,'Access point',i===apCount-1&&c.apFloor>apCount?'AP ×'+(c.apFloor-apCount+1):'AP '+(i+1)]);
    for(let i=0;i<camCount;i++)devices.push(['cam'+i,'Camera',i===camCount-1&&c.cameraFloor>camCount?'Cam ×'+(c.cameraFloor-camCount+1):'Cam '+(i+1)]);
    devices.forEach(([id,type,label],i)=>{
      // For 12 very small zones, one marker per zone is still sufficient.
      const pos=ordered[i]||{x:110+(i%9)*95,y:Math.min(545,380+Math.floor(i/9)*65)};
      visual.nodes.push(n(id,type,label,Math.round(Math.max(85,Math.min(915,pos.x))),Math.round(Math.max(45,Math.min(555,pos.y)))));
      if(i)visual.links.push(l('rack',id));
    });
    return {logical,physical,visual};
  }
  const idOK=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,40}$/.test(v);
  function validateDiagrams(data){
    if(!data||typeof data!=='object')throw Error('Missing diagrams.');
    const result={};
    for(const key of Object.keys(diagramNames)){
      const d=data[key];if(!d||!Array.isArray(d.nodes)||!Array.isArray(d.links)||d.nodes.length>80||d.links.length>200)throw Error('Invalid diagram size.');
      const ids=new Set();
      if(d.scaled!==undefined&&(key!=='visual'||d.scaled!==true))throw Error('Invalid floor scale.');
      const icons=d.icons===undefined?undefined:d.icons;
      if(icons!==undefined&&(!Array.isArray(icons)||icons.length>iconLimit))throw Error('Invalid custom icon library.');
      const iconIds=new Set();
      const custom=icons?.map(v=>{if(!v||!idOK(v.id)||iconIds.has(v.id)||typeof v.name!=='string'||!v.name.trim()||v.name.length>70||!validIconPixels(v.pixels))throw Error('Invalid custom icon.');iconIds.add(v.id);return {id:v.id,name:v.name,pixels:v.pixels};});
      const nodes=d.nodes.map(v=>{
        if(!v||!idOK(v.id)||ids.has(v.id)||!nodeTypes.includes(v.type)||typeof v.label!=='string'||!v.label.trim()||v.label.length>70||typeof v.x!=='number'||typeof v.y!=='number'||!Number.isFinite(v.x)||!Number.isFinite(v.y)||v.x<85||v.x>915||v.y<45||v.y>555)throw Error('Invalid diagram node.');
        if(v.iconId!==undefined&&!iconIds.has(v.iconId))throw Error('Unknown custom icon.');
        if(v.rfEirp!==undefined&&(key!=='visual'||v.type!=='Access point'||typeof v.rfEirp!=='number'||!Number.isFinite(v.rfEirp)||v.rfEirp< -10||v.rfEirp>40))throw Error('Invalid access point EIRP.');
        ids.add(v.id);return {id:v.id,type:v.type,label:v.label,x:v.x,y:v.y,...(v.rfEirp!==undefined?{rfEirp:v.rfEirp}:{}),...(v.iconId?{iconId:v.iconId}:{})};
      });
      const seen=new Set();
      const links=d.links.map(v=>{if(!v||!ids.has(v.from)||!ids.has(v.to)||v.from===v.to||typeof v.label!=='string'||v.label.length>40)throw Error('Invalid diagram connection.');
        const k=linkKey(v);if(seen.has(k))throw Error('Duplicate connection.');seen.add(k);if(v.style!==undefined&&!linkStyles.includes(v.style))throw Error('Invalid connection style.');if([v.fromPort,v.toPort].some(port=>port!==undefined&&!portIds.includes(port)))throw Error('Invalid connection anchor.');return {from:v.from,to:v.to,label:v.label,...(v.style?{style:v.style}:{}),...(v.fromPort?{fromPort:v.fromPort}:{}),...(v.toPort?{toPort:v.toPort}:{})};});
      const shapes=d.shapes===undefined?undefined:d.shapes;
      if(shapes!==undefined&&(!Array.isArray(shapes)||shapes.length>(key==='visual'?shapeLimit:100)))throw Error('Invalid drawing size.');
      const marks=shapes?.map(v=>{
        if(!v||!idOK(v.id)||ids.has(v.id)||!shapeTypes.includes(v.type)||typeof v.label!=='string'||v.label.length>70||
          !['x1','x2','y1','y2'].every(k=>typeof v[k]==='number'&&Number.isFinite(v[k])&&v[k]>=(k[0]==='x'?10:35)&&v[k]<=(k[0]==='x'?990:580)))throw Error('Invalid drawing shape.');
        if(['Room','Dimension','Passage','Obstacle'].includes(v.type)&&(key!=='visual'||!d.scaled))throw Error('Measured drawings require a scaled floor.');
        if(v.cadLayer!==undefined&&(key!=='visual'||!d.scaled||typeof v.cadLayer!=='string'||!v.cadLayer.trim()||v.cadLayer.length>70||/[\u0000-\u001f\u007f]/.test(v.cadLayer)))throw Error('Invalid CAD layer.');
        for(const [k,max] of [['wallLossDb',40],['wallThickness',2]])if(v[k]!==undefined&&(key!=='visual'||v.type!=='Wall'||typeof v[k]!=='number'||!Number.isFinite(v[k])||v[k]<0||v[k]>max))throw Error('Invalid wall properties.');
        ids.add(v.id);return {id:v.id,type:v.type,label:v.label,x1:v.x1,y1:v.y1,x2:v.x2,y2:v.y2,...(v.cadLayer!==undefined?{cadLayer:v.cadLayer}:{}),...(v.wallLossDb!==undefined?{wallLossDb:v.wallLossDb}:{}),...(v.wallThickness!==undefined?{wallThickness:v.wallThickness}:{})};
      });
      if(d.engineering!==undefined&&(key!=='visual'||!d.scaled))throw Error('Engineering tools require a scaled floor.');
      result[key]={nodes,links,...(d.engineering!==undefined?{engineering:engineeringSettings(d.engineering)}:{}),...(marks?{shapes:marks}:{}),...(d.scaled?{scaled:true}:{}),...(custom?{icons:custom}:{})};
    }
    return result;
  }
  function importProject(v){
    if(!v||v.version!==1||!Object.hasOwn(modes,v.mode))throw Error('Unsupported project format.');
    const plan=calculate(v.mode,v.requirements), drawings=validateDiagrams(v.diagrams);
    const floor=drawings.visual;if(floor.scaled){for(const sh of floor.shapes||[])if(['Room','Obstacle'].includes(sh.type)&&!insideFloor(plan,sh))throw Error('Room is outside the scaled floor or has no area.');}
    const notes=v.notes??'';if(typeof notes!=='string'||notes.length>4000)throw Error('Invalid notes.');
    // Private blueprints are omitted. Custom icons are bounded raw RGBA pixels, never URLs or executable image markup.
    return {plan,drawings,notes};
  }
  root.SriRangaPlanner=Object.freeze({modes,fields,groups,groupMap,defaults,normalize,calculate,diagrams,validateDiagrams,importProject,nodeTypes,shapeTypes,linkStyles,portIds,linkKey,diagramNames,disclaimer,floorGeometry,insideFloor,roomSize,measuredRoom,blueprintGeometry,roomOverlaps,iconSide,iconLimit,validIconPixels,engineeringSettings,engineeringAnalysis,detectWallCandidates,parseDxf,placeDxf,cadUnits,shapeLimit});
})(globalThis);
