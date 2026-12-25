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
    return {...Object.fromEntries(fields.map(([k,,,,,v])=>[k,v])),users:u, wired:Math.ceil(u*.75),sites:enterprise?2:1,floors:mode==='small'?1:enterprise?3:2,area:mode==='small'?150:enterprise?800:400,width:mode==='small'?15:enterprise?40:20,cameras:groupMap[mode].includes('cctv')?(mode==='small'?4:enterprise?24:8):0,devices:groupMap[mode].includes('wireless')?u*2:0,ha:enterprise?1:0,wan:enterprise?1000:200,vpn:Math.ceil(u*.25),project:'',description:'',rooms:mode==='small'?'Work area, Meeting room, IT rack, Reception':'Work area, Meeting room, IT rack, Reception, Manager office, Pantry, Washroom, Storage'};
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
  const shapeTypes=['Rectangle','Wall','Line','Text','Room','Door','Window','Dimension','Passage','Obstacle','Furniture'];
  const iconSide=48,iconLimit=12;
  // One uniform world-unit-to-metre ratio, fitted inside the drawing's safe area.
  // The geometry is based on customer-entered width and area, not image recognition.
  function floorGeometry(plan){
    const width=plan.r.width,depth=plan.r.area/width,scale=Math.min(900/width,466/depth),w=width*scale,h=depth*scale;
    return {width,depth,scale,x:(1000-w)/2,y:(596-h)/2,w,h};
  }
  // A measured, simple polygon in floor-local metres, independent of sizing inputs.
  function floorOutline(points,plan){
    const f=plan?floorGeometry(plan):{width:250,depth:250};
    if(!Array.isArray(points)||points.length<3||points.length>48)throw Error('An outline needs 3–48 distinct corners.');
    const p=points.map(v=>{if(!v||![v.x,v.y].every(Number.isFinite)||v.x<0||v.y<0||v.x>f.width+1e-7||v.y>f.depth+1e-7)throw Error('Outline corners must be inside the measured floor envelope.');return {x:v.x,y:v.y};});
    let area=0,perimeter=0;
    for(let i=0;i<p.length;i++){
      const a=p[i],b=p[(i+1)%p.length],c=p[(i+2)%p.length],len=distance(a,b);
      if(len<.01)throw Error('Each outline edge must be at least 0.01 m.');
      if(Math.abs(cross(a,b,c))<1e-8&&(b.x-a.x)*(c.x-b.x)+(b.y-a.y)*(c.y-b.y)<0)throw Error('Outline edges must not double back.');
      for(let j=i+2;j<p.length;j++){if(i===0&&j===p.length-1)continue;if(segmentDistance(a,b,p[j],p[(j+1)%p.length])<1e-7)throw Error('Outline edges must not cross or touch other edges.');}
      area+=a.x*b.y-b.x*a.y;perimeter+=len;
    }
    area=Math.abs(area)/2;if(area<.01)throw Error('Outline must enclose a positive area.');
    return {points:p,area,perimeter};
  }
  function outlineContains(points,p){
    if(!points)return true;let inside=false;
    for(let i=0,j=points.length-1;i<points.length;j=i++){
      const a=points[j],b=points[i];if(pointSegmentDistance(p,a,b)<1e-7)return true;
      if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)inside=!inside;
    }return inside;
  }
  function outlineRoute(points,a,b,pad){
    return !points||points.every((p,i)=>segmentDistance(a,b,p,points[(i+1)%points.length])>pad+1e-7);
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
  const engineeringDefaults=Object.freeze({routing:false,heatmap:false,useProposedWalls:false,clearance:.15,slack:15,copperLimit:90,frequency:5000,eirp:20,exponent:3,wallLoss:5,target:-67,riseDrop:0,heightDifference:0,calibration:0,noiseFloor:-95,snrTarget:25,interference:false,bandwidth:20,activity:50,sinrTarget:20,route3d:false,ceilingHeight:3,trayHeight:2.7,deviceHeight:1,rfView:'signal'});
  function engineeringSettings(value={}){
    if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid engineering settings.');
    const out={...engineeringDefaults},ranges={clearance:[0,2],slack:[0,100],copperLimit:[1,1000],frequency:[2400,7125],eirp:[-10,40],exponent:[2,6],wallLoss:[0,40],target:[-100,-30],riseDrop:[0,50],heightDifference:[0,20],calibration:[-30,30],noiseFloor:[-120,-40],snrTarget:[0,60],activity:[0,100],sinrTarget:[-20,60],ceilingHeight:[.5,20],trayHeight:[0,20],deviceHeight:[0,20]};
    for(const k of ['routing','heatmap','interference','route3d','useProposedWalls'])if(Object.hasOwn(value,k)){if(typeof value[k]!=='boolean')throw Error('Invalid '+k+' setting.');out[k]=value[k];}
    for(const [k,[min,max]] of Object.entries(ranges))if(Object.hasOwn(value,k)){const n=value[k];if(typeof n!=='number'||!Number.isFinite(n)||n<min||n>max)throw Error('Invalid engineering value: '+k);out[k]=n;}
    if(Object.hasOwn(value,'bandwidth')){if(![20,40,80,160,320].includes(value.bandwidth))throw Error('Invalid channel bandwidth.');out.bandwidth=value.bandwidth;}
    if(out.route3d&&(out.trayHeight>out.ceilingHeight||out.deviceHeight>out.ceilingHeight))throw Error('Tray and default device height must not exceed the ceiling.');
    if(Object.hasOwn(value,'rfView')){if(!['signal','snr','redundancy','sinr'].includes(value.rfView))throw Error('Invalid RF view.');out.rfView=value.rfView;}if(out.rfView==='sinr'&&!out.interference)throw Error('Enable interference to select the SINR heatmap.');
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
  function engineeringWalls(plan,drawing,settings=engineeringSettings(drawing.engineering)){
    const f=floorGeometry(plan),toMetres=(x,y)=>({x:(x-f.x)/f.scale,y:(y-f.y)/f.scale}),segments=type=>(drawing.shapes||[]).filter(s=>s.type===type&&(!s.proposed||settings.useProposedWalls)).map(s=>[toMetres(s.x1,s.y1),toMetres(s.x2,s.y2),s]).filter(([a,b])=>distance(a,b)>1e-5);
    const walls=segments('Wall'),passages=segments('Passage'),barriers=[],openings=[],used=new Set(),obstacles=segments('Obstacle').map(([a,b,shape])=>({x1:Math.min(a.x,b.x),x2:Math.max(a.x,b.x),y1:Math.min(a.y,b.y),y2:Math.max(a.y,b.y),height:shape.height,base:shape.bim?.base??0,id:shape.id,label:shape.label}));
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
    const f=floorGeometry(plan),inside=p=>p.x>=-1e-7&&p.y>=-1e-7&&p.x<=f.width+1e-7&&p.y<=f.depth+1e-7&&outlineContains(drawing.outline,p),
      wallAt=z=>settings.route3d?wallData.barriers.filter(([, ,w])=>z+settings.clearance>=(w.bim?.base??0)&&z<=(w.bim?.base??0)+(w.height??settings.ceilingHeight)+settings.clearance):wallData.barriers,obstacleAt=z=>settings.route3d?wallData.obstacles.filter(r=>z+settings.clearance>=(r.base??0)&&z<=(r.base??0)+(r.height??settings.ceilingHeight)+settings.clearance):wallData.obstacles,trayWalls=wallAt(settings.trayHeight),trayObstacles=obstacleAt(settings.trayHeight),clearAt=(a,b,z=settings.trayHeight)=>inside(a)&&inside(b)&&outlineRoute(drawing.outline,a,b,settings.clearance)&&(z===settings.trayHeight?trayWalls:wallAt(z)).every(([c,d,wall])=>{const pad=settings.clearance+(wall.wallThickness||0)/2+1e-7;return !boxesOverlap(a,b,c,d,pad)||segmentDistance(a,b,c,d)>pad;})&&(z===settings.trayHeight?trayObstacles:obstacleAt(z)).every(r=>!hitsRect(a,b,r,settings.clearance+1e-7)),
      clear=(a,b)=>clearAt(a,b,settings.trayHeight),nodes=new Map(drawing.nodes.map(n=>[n.id,{x:(n.x-f.x)/f.scale,y:(n.y-f.y)/f.scale,label:n.label,z:n.mountHeight??settings.deviceHeight}]));
    const clearColumn=(p,z)=>{const lo=Math.min(z,settings.trayHeight)-settings.clearance,hi=Math.max(z,settings.trayHeight)+settings.clearance;
      return wallData.barriers.every(([a,b,w])=>hi<(w.bim?.base??0)||lo>(w.bim?.base??0)+(w.height??settings.ceilingHeight)||pointSegmentDistance(p,a,b)>settings.clearance+(w.wallThickness||0)/2+1e-7)&&wallData.obstacles.every(o=>hi<(o.base??0)||lo>(o.base??0)+(o.height??settings.ceilingHeight)||!hitsRect(p,p,o,settings.clearance+1e-7));};
    // Distance-weighted A* on a bounded eight-neighbour grid, augmented by exact
    // passage midpoints (so small openings aren't necessarily lost to raster resolution).
    const step=Math.max(f.width,f.depth)/(settings.buildingGrid?32:48),nx=Math.max(1,Math.ceil(f.width/step)),ny=Math.max(1,Math.ceil(f.depth/step)),cells=[];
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
      if(settings.route3d&&[a,b].some(p=>p.z>settings.ceilingHeight||!clearColumn(p,p.z)))return [{...base,status:'Vertical approach blocked or above ceiling'}];
      if(!clear(a,a)||!clear(b,b))return [{...base,status:'Endpoint too near wall or obstacle'}];
      let path;
      if(clear(a,b))path=[a,b];
      else{
        const points=search(nearest(l.from,a),nearest(l.to,b),b);
        if(!points)return [{...base,status:'No clear grid route'}];
        const raw=[a,...points,b];path=[a];
        for(let i=0;i<raw.length-1;){let j=raw.length-1;while(j>i+1&&!clear(raw[i],raw[j]))j--;path.push(raw[j]);i=j;}
      }
      const length=path.slice(1).reduce((sum,p,i)=>sum+distance(p,path[i]),0),vertical=settings.route3d?Math.abs(a.z-settings.trayHeight)+Math.abs(b.z-settings.trayHeight):0,total=length+vertical+settings.riseDrop,allowance=total*(1+settings.slack/100);
      return [{...base,status:'Estimated',length,total,allowance,bends:Math.max(0,path.length-2),review:base.style==='Cable'&&allowance>settings.copperLimit,path:path.map(world),...(settings.route3d?{vertical,path3d:[{...world(a),z:a.z},...path.map(p=>({...world(p),z:settings.trayHeight})),{...world(b),z:b.z}]}:{})}];
    });
  }
  function rfCoverage(plan,drawing,settings,wallData){
    const f=floorGeometry(plan),aps=drawing.nodes.filter(n=>n.type==='Access point').map(n=>({x:(n.x-f.x)/f.scale,y:(n.y-f.y)/f.scale,eirp:n.rfEirp??settings.eirp,frequency:n.rfFrequency??settings.frequency,bandwidth:n.rfBandwidth??settings.bandwidth,activity:n.rfActivity??settings.activity})).filter(p=>p.x>=0&&p.x<=f.width&&p.y>=0&&p.y<=f.depth&&outlineContains(drawing.outline,p));
    const totalAPs=drawing.nodes.filter(n=>n.type==='Access point').length;
    if(!aps.length)return {aps:0,totalAPs,cells:[],coverage:null,snrCoverage:null,sinrCoverage:null,redundancy:null};
    const sampleAxis=Math.max(12,Math.min(36,Math.floor(Math.sqrt(12000000/Math.max(1,aps.length*wallData.barriers.length))))),step=Math.max(f.width,f.depth)/sampleAxis,nx=Math.max(1,Math.ceil(f.width/step)),ny=Math.max(1,Math.ceil(f.depth/step)),w=f.width/nx,h=f.depth/ny,cells=[];let covered=0,snrCovered=0,sinrCovered=0,redundant=0,min=Infinity,max=-Infinity;
    for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
      const center={x:(x+.5)*w,y:(y+.5)*h};if(!outlineContains(drawing.outline,center))continue;let signal=-Infinity,second=-Infinity,serving=null;const powers=[];
      for(const a of aps){
        let loss=0;const crossed=new Set();
        for(const [c,d,wall] of wallData.barriers)if(!crossed.has(wall)&&boxesOverlap(a,center,c,d,1e-7)&&segmentDistance(a,center,c,d)<1e-7){crossed.add(wall);loss+=wall.wallLossDb??(wall.bim?bimMaterials[wall.bim.material].loss:settings.wallLoss);}
        const dbm=a.eirp-(32.4+20*Math.log10(settings.interference?a.frequency:settings.frequency)-60)-10*settings.exponent*Math.log10(Math.max(1,Math.hypot(distance(a,center),settings.heightDifference)))-loss+settings.calibration;
        powers.push({a,dbm});if(dbm>signal){second=signal;signal=dbm;serving=a;}else second=Math.max(second,dbm);
      }
      const snr=signal-settings.noiseFloor;
      let sinr=null;
      if(settings.interference){let interference=10**(settings.noiseFloor/10);for(const {a,dbm} of powers){if(a===serving)continue;const overlap=Math.max(0,Math.min(a.frequency+a.bandwidth/2,serving.frequency+serving.bandwidth/2)-Math.max(a.frequency-a.bandwidth/2,serving.frequency-serving.bandwidth/2));interference+=10**(dbm/10)*overlap/a.bandwidth*a.activity/100;}sinr=signal-10*Math.log10(interference);if(sinr>=settings.sinrTarget)sinrCovered++;}
      if(signal>=settings.target)covered++;if(snr>=settings.snrTarget)snrCovered++;if(second>=settings.target)redundant++;
      min=Math.min(min,signal);max=Math.max(max,signal);
      const val=settings.rfView==='sinr'&&settings.interference?sinr:settings.rfView==='snr'?snr:settings.rfView==='redundancy'?second:signal,threshold=settings.rfView==='sinr'&&settings.interference?settings.sinrTarget:settings.rfView==='snr'?settings.snrTarget:settings.target;
      cells.push({x:f.x+x*w*f.scale,y:f.y+y*h*f.scale,w:w*f.scale,h:h*f.scale,signal,snr,sinr,second:Number.isFinite(second)?second:null,level:val>=threshold?'target':val>=threshold-10?'marginal':'weak'});
    }
    if(!cells.length)return {aps:aps.length,totalAPs,cells,coverage:null,snrCoverage:null,sinrCoverage:null,redundancy:null};
    return {aps:aps.length,totalAPs,cells,coverage:100*covered/cells.length,snrCoverage:100*snrCovered/cells.length,sinrCoverage:settings.interference?100*sinrCovered/cells.length:null,redundancy:100*redundant/cells.length,min,max};
  }
  // Deterministic, bounded channel reuse recommendation. Only user-supplied
  // eligible centre frequencies are considered; no regulatory/capability claims.
  // Scores use mutual received power proxy and fractional spectral overlap.
  function suggestChannels(plan,drawing,centres,width=20){
    if(!drawing.scaled)throw Error('Enable metre scale before channel planning.');
    if(!Array.isArray(centres)||centres.length<1||centres.length>24||!centres.every(v=>Number.isInteger(v)&&v>=2400&&v<=7125)||new Set(centres).size!==centres.length)throw Error('Enter 1–24 unique eligible centre frequencies in MHz.');
    if(![20,40,80,160,320].includes(width))throw Error('Select a valid channel width.');
    const settings=engineeringSettings(drawing.engineering),f=floorGeometry(plan),walls=engineeringWalls(plan,drawing,settings),aps=drawing.nodes.filter(n=>n.type==='Access point');
    if(!aps.length||aps.length>24)throw Error('Channel planning requires 1–24 individual AP markers.');
    if(aps.some(n=>/×\s*\d+/.test(n.label)))throw Error('Expand grouped AP markers into individual physical APs before planning channels.');
    if(walls.barriers.length>600)throw Error('Simplify reviewed geometry before channel planning.');
    const nodes=aps.map(n=>({id:n.id,label:n.label,x:(n.x-f.x)/f.scale,y:(n.y-f.y)/f.scale,previous:n.rfFrequency??settings.frequency,previousWidth:n.rfBandwidth??settings.bandwidth,eirp:n.rfEirp??settings.eirp,activity:n.rfActivity??settings.activity}));
    if(nodes.some(n=>n.x<0||n.x>f.width||n.y<0||n.y>f.depth))throw Error('Place all AP markers within the floor envelope.');
    const weights=nodes.map((a,i)=>nodes.map((b,j)=>{if(i===j)return 0;const crossed=new Set();let loss=0;
      for(const [c,d,wall] of walls.barriers)if(!crossed.has(wall)&&boxesOverlap(a,b,c,d,1e-7)&&segmentDistance(a,b,c,d)<1e-7){crossed.add(wall);loss+=wall.wallLossDb??(wall.bim?bimMaterials[wall.bim.material].loss:settings.wallLoss);}
      return (10**(a.eirp/10)*a.activity/100+10**(b.eirp/10)*b.activity/100)*10**(-loss/10)/Math.max(1,distance(a,b))**settings.exponent;
    }));
    const overlap=(a,aw,b,bw)=>Math.max(0,Math.min(a+aw/2,b+bw/2)-Math.max(a-aw/2,b-bw/2))/Math.min(aw,bw);
    const candidate=[...centres].sort((a,b)=>a-b),order=nodes.map((_,i)=>i).sort((i,j)=>weights[j].reduce((a,b)=>a+b,0)-weights[i].reduce((a,b)=>a+b,0)||i-j),assigned=nodes.map(()=>null);
    for(const i of order){const cost=c=>assigned.reduce((s,v,j)=>s+(v===null?0:weights[i][j]*overlap(c,width,v,width)),0);assigned[i]=candidate.reduce((best,c)=>cost(c)<cost(best)-1e-10?c:best,candidate[0]);}
    // Coordinate descent never worsens the current recommendation score.
    for(let pass=0;pass<4;pass++)for(const i of order){const cost=c=>assigned.reduce((s,v,j)=>s+weights[i][j]*overlap(c,width,v,width),0);assigned[i]=candidate.reduce((best,c)=>cost(c)<cost(best)-1e-10?c:best,assigned[i]);}
    const calc=(frequencies,widths)=>nodes.reduce((s,_,i)=>s+nodes.slice(i+1).reduce((t,_,k)=>{const j=i+k+1;return t+weights[i][j]*overlap(frequencies[i],widths[i],frequencies[j],widths[j]);},0),0);
    const before=calc(nodes.map(n=>n.previous),nodes.map(n=>n.previousWidth)),after=calc(assigned,nodes.map(()=>width));
    // Do not auto-apply; user sees the exact proposal and may discard it.
    return {assignments:nodes.map((n,i)=>({id:n.id,label:n.label,previous:n.previous,previousWidth:n.previousWidth,frequency:assigned[i],width})),before,after,eligible:candidate,width,usesProposed:settings.useProposedWalls};
  }
  // Single-floor AP placement recommendation, fixed marker count. Candidate
  // positions and evaluation points are bounded; use a greedy max-coverage
  // score over occupied zones, without inventing antenna, capacity or survey data.
  function suggestApPlacement(plan,drawing){
    if(!drawing.scaled)throw Error('Enable metre scale before AP planning.');
    const f=floorGeometry(plan),v=engineeringSettings(drawing.engineering),w=engineeringWalls(plan,drawing,v),aps=drawing.nodes.filter(n=>n.type==='Access point');
    if(!aps.length||aps.length>24||aps.some(n=>/×\s*\d+/.test(n.label)))throw Error('Use 1–24 individual, ungrouped physical AP markers.');
    if(w.barriers.length>300||w.obstacles.length>100)throw Error('Simplify the floor geometry before suggesting AP locations.');
    const metres=n=>({x:(n.x-f.x)/f.scale,y:(n.y-f.y)/f.scale}),world=p=>({x:f.x+p.x*f.scale,y:f.y+p.y*f.scale}),within=p=>p.x>=0&&p.y>=0&&p.x<=f.width&&p.y<=f.depth&&outlineContains(drawing.outline,p);
    if(aps.some(n=>!within(metres(n))))throw Error('Place all existing AP markers within the floor first.');
    const rooms=(drawing.shapes||[]).filter(sh=>['Rectangle','Room'].includes(sh.type)&&['work','meeting','office','reception','focus'].includes(sh.roomUse)),weight=p=>{const q=world(p);return rooms.some(r=>q.x>=Math.min(r.x1,r.x2)&&q.x<=Math.max(r.x1,r.x2)&&q.y>=Math.min(r.y1,r.y2)&&q.y<=Math.max(r.y1,r.y2))?2:1;};
    const step=Math.max(f.width,f.depth)/12,nx=Math.max(2,Math.ceil(f.width/step)),ny=Math.max(2,Math.ceil(f.depth/step)),points=[];
    for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){const p={x:(x+.5)*f.width/nx,y:(y+.5)*f.depth/ny};if(within(p))points.push({...p,weight:weight(p)});}
    const clear=p=>{const q=world(p);return q.x>=85&&q.x<=915&&q.y>=45&&q.y<=555&&w.barriers.every(([a,b,wall])=>pointSegmentDistance(p,a,b)>.35+(wall.wallThickness||0)/2)&&w.obstacles.every(r=>!hitsRect(p,p,r,.35));};
    const candidates=points.filter(clear);if(candidates.length<aps.length)throw Error('Not enough clear candidate mounting locations; review the floor or move APs manually.');
    const losses=(p,q)=>{let loss=0;const seen=new Set();for(const [a,b,wall] of w.barriers)if(!seen.has(wall)&&boxesOverlap(p,q,a,b,1e-7)&&segmentDistance(p,q,a,b)<1e-7){seen.add(wall);loss+=wall.wallLossDb??(wall.bim?bimMaterials[wall.bim.material].loss:v.wallLoss);}return loss+10*v.exponent*Math.log10(Math.max(1,Math.hypot(distance(p,q),v.heightDifference)));};
    const pathLoss=candidates.map(p=>points.map(q=>losses(p,q))),reference=n=>(n.rfEirp??v.eirp)-(32.4+20*Math.log10(v.interference?n.rfFrequency??v.frequency:v.frequency)-60)+v.calibration;
    const quality=s=>Math.max(0,Math.min(1,(s-v.target+20)/20)),score=signals=>signals.reduce((s,dbm,i)=>s+points[i].weight*quality(dbm),0),coverage=signals=>100*signals.filter(x=>x>=v.target).length/points.length;
    const before=points.map(p=>Math.max(...aps.map(n=>reference(n)-losses(metres(n),p)))),best=points.map(()=>-Infinity),picked=new Set(),assignments=[];
    for(const n of [...aps].sort((a,b)=>reference(b)-reference(a)||a.id.localeCompare(b.id))){
      const ref=reference(n);let index=-1,rank=-Infinity;
      for(let i=0;i<candidates.length;i++){if(picked.has(i))continue;const local=score(best.map((v,j)=>Math.max(v,ref-pathLoss[i][j])));if(local>rank+1e-8){index=i;rank=local;}}
      const p=candidates[index];picked.add(index);for(let j=0;j<best.length;j++)best[j]=Math.max(best[j],ref-pathLoss[index][j]);assignments.push({id:n.id,label:n.label,metres:p,...world(p)});
    }
    return {assignments,before:coverage(before),after:coverage(best),scoreBefore:score(before),scoreAfter:score(best),usesProposed:v.useProposedWalls};
  }
  const engineeringCache=new WeakMap();
  function engineeringAnalysis(plan,drawing){
    if(!drawing.scaled||!drawing.engineering)return null;
    const settings=engineeringSettings(drawing.engineering);if(!settings.routing&&!settings.heatmap)return null;
    const signature=JSON.stringify([plan.r.width,plan.r.area,drawing.outline,settings,drawing.nodes.map(({id,type,x,y,label,rfEirp,rfFrequency,rfBandwidth,rfActivity,mountHeight})=>[id,type,x,y,label,rfEirp,rfFrequency,rfBandwidth,rfActivity,mountHeight]),drawing.links,(drawing.shapes||[]).filter(s=>['Wall','Passage','Obstacle'].includes(s.type))]);
    const cached=engineeringCache.get(drawing);if(cached?.signature===signature)return cached.result;
    const walls=engineeringWalls(plan,drawing,settings),complex=walls.barriers.length>600||walls.openings.length>300||walls.obstacles.length>100,warning=complex?'Engineering geometry is too complex for a reliable bounded browser calculation. Split the floor or reduce reviewed geometry.':null;
    const routes=settings.routing?(complex?drawing.links.flatMap((l,index)=>['Wireless','VPN'].includes(l.style)?[]:[{index,from:drawing.nodes.find(n=>n.id===l.from).label,to:drawing.nodes.find(n=>n.id===l.to).label,style:l.style||'Cable',status:'Geometry limit — review required'}]):cableRoutes(plan,drawing,settings,walls)):[],rf=settings.heatmap&&!complex?rfCoverage(plan,drawing,settings,walls):null;
    const result={settings,proposedWallCount:(drawing.shapes||[]).filter(s=>s.type==='Wall'&&s.proposed).length,wallCount:walls.walls.length,obstacleCount:walls.obstacles.length,passageCount:walls.passages,matchedPassages:walls.matched,routes,rf,warning};engineeringCache.set(drawing,{signature,result});return result;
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
  // Local geometry classification; no inferred room identity, material or approved penetration.
  function recognizeLayout(rgba,width,height,options={}){
    const walls=detectWallCandidates(rgba,width,height,options),threshold=options.threshold??125,invert=options.invert??false,n=width*height,mask=new Uint8Array(n),queue=new Int32Array(n),rooms=[];
    for(let i=0;i<n;i++){const l=.2126*rgba[i*4]+.7152*rgba[i*4+1]+.0722*rgba[i*4+2];mask[i]=rgba[i*4+3]>160&&(invert?l>255-threshold:l<threshold)?1:0;}
    for(let i=0;i<n;i++)if(mask[i]===0){let head=0,tail=1,x1=width,y1=height,x2=0,y2=0,border=false;queue[0]=i;mask[i]=2;
      while(head<tail){const k=queue[head++],x=k%width,y=Math.floor(k/width);x1=Math.min(x1,x);x2=Math.max(x2,x);y1=Math.min(y1,y);y2=Math.max(y2,y);if(!x||!y||x===width-1||y===height-1)border=true;
        for(const j of [x?k-1:-1,x<width-1?k+1:-1,y?k-width:-1,y<height-1?k+width:-1])if(j>=0&&mask[j]===0){mask[j]=2;queue[tail++]=j;}}
      const box=(x2-x1+1)*(y2-y1+1);
      if(!border&&tail>=Math.max(100,n*.003)&&tail/box>=.78&&x2-x1>=8&&y2-y1>=8)rooms.push({type:'Room',x1:x1/(width-1),y1:y1/(height-1),x2:x2/(width-1),y2:y2/(height-1),score:tail});
    }
    const openings=[],px=p=>({x:p.x*(width-1),y:p.y*(height-1)}),span=Math.min(width,height);
    for(let i=0;i<walls.length;i++)for(let j=i+1;j<walls.length;j++){
      const a=walls[i],b=walls[j],a1=px({x:a.x1,y:a.y1}),a2=px({x:a.x2,y:a.y2}),b1=px({x:b.x1,y:b.y1}),b2=px({x:b.x2,y:b.y2});
      if(distance(a1,a2)<8||distance(b1,b2)<8||Math.abs(cross(a1,a2,b1))/distance(a1,a2)>2||Math.abs(cross(a1,a2,b2))/distance(a1,a2)>2)continue;
      for(const [p,q,r,t] of [[a1,b1,a2,b2],[a1,b2,a2,b1],[a2,b1,a1,b2],[a2,b2,a1,b1]]){
        const gap=distance(p,q);if(gap<Math.max(4,span*.012)||gap>span*.12||(r.x-p.x)*(q.x-p.x)+(r.y-p.y)*(q.y-p.y)>=0||(t.x-q.x)*(p.x-q.x)+(t.y-q.y)*(p.y-q.y)>=0)continue;
        if(openings.some(o=>distance(px({x:o.x1,y:o.y1}),p)<3&&distance(px({x:o.x2,y:o.y2}),q)<3))continue;
        openings.push({type:'Line',x1:p.x/(width-1),y1:p.y/(height-1),x2:q.x/(width-1),y2:q.y/(height-1),label:'Possible opening — verify'});break;
      }
      if(openings.length>=20)break;
    }
    return [...walls.map(w=>({...w,type:'Wall'})),...rooms.sort((a,b)=>b.score-a.score).slice(0,30),...openings.slice(0,20)].map(({score,...v})=>v);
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
  // IFC4 coordination subset. Rectangular vertical extrusions only. No external
  // references, mesh approximation, guessed units, or silent storey combination.
  function parseIfc(source,options={}){
    const multi=options.multiStorey===true;
    if(typeof source!=='string'||source.length>2*1024*1024||!/^\s*ISO-10303-21;/i.test(source)||! /FILE_SCHEMA\s*\(\s*\(\s*'IFC4'\s*\)\s*\)/i.test(source))throw Error('Use a plain IFC4 STEP file (up to 2 MB). IFC2X3, IFC4X3 and binary formats are not supported.');
    const re=/\s+|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|#\d+|\.[A-Z_][A-Z_0-9]*\.|[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?|[A-Z_][A-Z_0-9]*|[(),;=*$-]/igy;
    const tokens=[];let match,pos=0;
    while(pos<source.length){re.lastIndex=pos;match=re.exec(source);if(!match)throw Error('Unsupported IFC STEP token.');pos=re.lastIndex;const t=match[0];if(!/^\s|^\/\*/.test(t))tokens.push(t);if(tokens.length>220000)throw Error('IFC token limit exceeded.');}
    const data=tokens.findIndex((v,i)=>v.toUpperCase()==='DATA'&&tokens[i+1]===';');if(data<0)throw Error('Missing IFC DATA section.');
    let posn=data+2;const entities=new Map();
    const read=(depth=0)=>{if(depth>16)throw Error('IFC nesting limit.');const t=tokens[posn++];if(!t)throw Error('Unexpected IFC end.');
      if(t==='('){const arr=[];if(tokens[posn]!==')')while(true){arr.push(read(depth+1));if(tokens[posn]!==',')break;posn++;}if(tokens[posn++]!==')')throw Error('Invalid IFC list.');return arr;}
      if(t.startsWith("'"))return t.slice(1,-1).replace(/''/g,"'");
      if(t==='$'||t==='*')return null;if(t[0]==='#'||t[0]==='.'&&/[A-Z]/i.test(t[1]))return t.toUpperCase();
      if(/^[+-]?(?:\d|\.\d)/.test(t)){const n=Number(t);if(!Number.isFinite(n))throw Error('Invalid IFC number.');return n;}
      if(/^[A-Z_]/i.test(t)&&tokens[posn]==='(')return {typed:t.toUpperCase(),args:read(depth+1)};
      throw Error('Unsupported IFC value.');
    };
    while(tokens[posn]?.toUpperCase()!=='ENDSEC'){const id=tokens[posn++],eq=tokens[posn++],type=tokens[posn++]?.toUpperCase();if(!/^#\d+$/.test(id||'')||eq!=='='||!type||entities.has(id))throw Error('Invalid IFC entity.');const a=read();if(!Array.isArray(a)||tokens[posn++]!==';')throw Error('Invalid IFC entity arguments.');entities.set(id,{type,a});if(entities.size>12000)throw Error('IFC entity limit exceeded.');}
    const get=(id,type)=>{const v=entities.get(id);if(!v||type&&v.type!==type)throw Error('Unsupported IFC representation or reference.');return v.a;};
    const projects=[...entities.values()].filter(e=>e.type==='IFCPROJECT');if(projects.length!==1)throw Error('IFC must contain one project with declared SI length units.');
    const units=get(projects[0].a[8],'IFCUNITASSIGNMENT')[0],lengths=units.map(id=>entities.get(id)).filter(e=>e?.a[1]==='.LENGTHUNIT.');
    if(lengths.length!==1||lengths[0].type!=='IFCSIUNIT'||lengths[0].a[3]!=='.METRE.')throw Error('IFC length units must be metres, centimetres or millimetres.');
    const prefix=lengths[0].a[2],factor=prefix===null?1:prefix==='.MILLI.'?.001:prefix==='.CENTI.'?.01:0;if(!factor)throw Error('Unsupported IFC length unit.');
    const identity={x:0,y:0,z:0,c:1,s:0},combine=(a,b)=>({x:a.x+a.c*b.x-a.s*b.y,y:a.y+a.s*b.x+a.c*b.y,z:a.z+b.z,c:a.c*b.c-a.s*b.s,s:a.s*b.c+a.c*b.s});
    const point=id=>{const a=get(id,'IFCCARTESIANPOINT')[0];if(!Array.isArray(a)||a.length<2||a.length>3||!a.every(Number.isFinite))throw Error('Unsupported point.');return a;};
    const direction=id=>{const a=get(id,'IFCDIRECTION')[0];if(!Array.isArray(a)||a.length<2||a.length>3||!a.every(Number.isFinite))throw Error('Unsupported direction.');return a;};
    const axis=id=>{if(id===null)return identity;const e=entities.get(id);if(!e||!['IFCAXIS2PLACEMENT3D','IFCAXIS2PLACEMENT2D'].includes(e.type))throw Error('Unsupported axis.');const a=e.a,p=point(a[0]),z=e.type.endsWith('3D')&&a[1]?direction(a[1]):[0,0,1],r=(e.type.endsWith('3D')?a[2]:a[1]),d=r?direction(r):[1,0,0],l=Math.hypot(d[0],d[1]);if(Math.abs(z[0])+Math.abs(z[1])>1e-7||!(z[2]>0)||Math.abs(d[2]||0)>1e-7||l<1e-8)throw Error('Tilted placement unsupported.');return {x:p[0],y:p[1],z:p[2]||0,c:d[0]/l,s:d[1]/l};};
    const placement=(id,depth=0)=>{if(id===null)return identity;if(depth>12)throw Error('IFC placement depth exceeded.');const a=get(id,'IFCLOCALPLACEMENT');return combine(placement(a[0],depth+1),axis(a[1]));};
    const storeys=new Map([...entities].filter(([,e])=>e.type==='IFCBUILDINGSTOREY')),parents=new Map();
    for(const e of entities.values()){if(e.type==='IFCRELCONTAINEDINSPATIALSTRUCTURE'&&Array.isArray(e.a[4]))for(const id of e.a[4])parents.set(id,e.a[5]);if(e.type==='IFCRELAGGREGATES'&&Array.isArray(e.a[5]))for(const id of e.a[5])parents.set(id,e.a[4]);}
    function storey(id){for(let i=0;i<12&&id;i++){if(storeys.has(id))return id;id=parents.get(id);}return 'Unassigned';}
    const parts=[],skipped=new Map(),layers=new Map(),classMap={IFCWALL:'Wall',IFCWALLSTANDARDCASE:'Wall',IFCSPACE:'Room',IFCBUILDINGELEMENTPROXY:'Obstacle'},voidHosts=new Map(),materials=new Map();
    if(multi){
      Object.assign(classMap,{IFCOPENINGELEMENT:'Opening',IFCSLAB:'Slab',IFCDUCTSEGMENT:'Service',IFCPIPESEGMENT:'Service',IFCCABLECARRIERSEGMENT:'Service',IFCBEAM:'Service',IFCCOLUMN:'Service'});
      for(const e of entities.values()){
        if(e.type==='IFCRELVOIDSELEMENT'){voidHosts.set(e.a[5],e.a[4]);parents.set(e.a[5],e.a[4]);}
        if(e.type==='IFCRELASSOCIATESMATERIAL'&&Array.isArray(e.a[4])&&entities.get(e.a[5])?.type==='IFCMATERIAL')for(const id of e.a[4])materials.set(id,entities.get(e.a[5]).a[0]);
      }
    }
    const clean=s=>String(s??'').replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,70);
    for(const [id,e] of entities){
      if(!Object.hasOwn(classMap,e.type)){if(/^IFC(DOOR|WINDOW|SLAB|COLUMN|BEAM|CABLE|DISTRIBUTION|FURNISHING|FURNITURE|ROOF|STAIR)/.test(e.type)&&e.a[0]&&e.a[6])skipped.set(e.type,(skipped.get(e.type)||0)+1);continue;}
      try{
        const shape=get(e.a[6],'IFCPRODUCTDEFINITIONSHAPE'),reps=shape[2].map(id=>get(id,'IFCSHAPEREPRESENTATION')),body=reps.find(a=>a[1]==='Body');
        if(!body||body[2]!=='SweptSolid'||body[3].length!==1)throw Error('Unsupported body.');
        const solid=get(body[3][0],'IFCEXTRUDEDAREASOLID'),profile=get(solid[0],'IFCRECTANGLEPROFILEDEF'),dir=direction(solid[2]),height=solid[3]*factor,w=profile[3]*factor,d=profile[4]*factor;
        if(profile[0]!=='.AREA.'||Math.abs(dir[0])+Math.abs(dir[1])>1e-7||!(dir[2]>0)||![w,d,height].every(v=>Number.isFinite(v)&&v>0)||height>20)throw Error('Unsupported extrusion.');
        const pose=combine(combine(placement(e.a[5]),axis(solid[1])),axis(profile[2])),sid=storey(id);
        // Only objects starting at the chosen storey datum are supported.
        const elevation=sid==='Unassigned'?0:placement(storeys.get(sid).a[5]).z;
        const base=(pose.z-elevation)*factor;if(!multi&&Math.abs(base)>.005)throw Error('Elevated or below-floor element.');
        if(multi&&(sid==='Unassigned'||base<-.005&&e.type!=='IFCSLAB'))throw Error('Unassigned or below-floor element.');
        const xy=(x,y)=>({x:pose.x*factor+pose.c*x-pose.s*y,y:pose.y*factor+pose.s*x+pose.c*y}),corners=[xy(-w/2,-d/2),xy(w/2,-d/2),xy(w/2,d/2),xy(-w/2,d/2)],bounds={x1:Math.min(...corners.map(p=>p.x)),y1:Math.min(...corners.map(p=>p.y)),x2:Math.max(...corners.map(p=>p.x)),y2:Math.max(...corners.map(p=>p.y))};
        let kind=classMap[e.type],serviceKind;
        if(multi&&e.type==='IFCBUILDINGELEMENTPROXY'&&typeof e.a[4]==='string'&&e.a[4].startsWith('SRS_SERVICE:')){kind='Service';serviceKind=e.a[4].slice(12);}
        if(multi&&e.type==='IFCBUILDINGELEMENTPROXY'&&e.a[4]==='SRS_TRAY')kind='Tray';
        if(kind==='Service'&&!serviceKind)serviceKind=({IFCDUCTSEGMENT:'HVAC duct',IFCPIPESEGMENT:'Pipe envelope',IFCCABLECARRIERSEGMENT:'Electrical containment',IFCBEAM:'Structural beam',IFCCOLUMN:'Structural beam'})[e.type]||'Generic solid';
        let coords=bounds,wallThickness;
        if(kind==='Wall'){wallThickness=Math.min(w,d);if(wallThickness>2)throw Error('Unsupported wall thickness.');const a=w>=d?xy(-w/2,0):xy(0,-d/2),b=w>=d?xy(w/2,0):xy(0,d/2);coords={x1:a.x,y1:a.y,x2:b.x,y2:b.y};}
        else if((!multi||['Room','Obstacle','Slab'].includes(kind))&&Math.abs(pose.c*pose.s)>1e-7)throw Error('Rotated room or obstacle unsupported.');
        const layer=clean('IFC '+sid+' / '+kind),label=clean(e.a[2]||kind);
        parts.push({...coords,bounds,kind,layer,label,height,wallThickness,storey:sid,...(multi?{entity:id,base,center:{x:pose.x*factor,y:pose.y*factor},length:w,width:d,angle:Math.atan2(pose.s,pose.c),host:voidHosts.get(id),material:materials.get(id),serviceKind,openingType:typeof e.a[4]==='string'&&e.a[4].includes('Window')?'Window':'Door'}:{})});layers.set(layer,{name:layer,count:(layers.get(layer)?.count||0)+1,role:kind,storey:sid,storeyName:clean(storeys.get(sid)?.a[2]||sid)});
        }catch(err){skipped.set(e.type,(skipped.get(e.type)||0)+1);}
      if(parts.length>3000)throw Error('IFC geometry limit exceeded.');
    }
    if(parts.length>3000)throw Error('IFC geometry limit exceeded.');
    if(!parts.length)throw Error('No supported rectangular, vertical, storey-aligned IFC4 wall/space/proxy extrusions. Export simplified coordination geometry.');
    return {format:'ifc',units:'6',parts,layers:[...layers.values()],skipped:[...skipped].map(([type,count])=>({type,count})),...(multi?{storeys:[...storeys].map(([id,e])=>({id,label:clean(e.a[2]||id),elevation:placement(e.a[5]).z*factor})).sort((a,b)=>a.elevation-b.elevation)}:{})};
  }
  // Building exchange keeps a single explicit coordinate origin for all
  // storeys. No per-floor normalization, rescaling, or automatic approvals.
  function placeBuildingIfc(plan,parsed,options={}){
    if(parsed?.format!=='ifc'||!Array.isArray(parsed.storeys)||!parsed.storeys.length||parsed.storeys.length>buildingLimits.floors)throw Error('Choose an IFC4 file with 1–6 explicitly assigned storeys.');
    const f=floorGeometry(plan),originX=options.originX??0,originY=options.originY??0;if(![originX,originY].every(Number.isFinite))throw Error('Enter finite IFC origin coordinates.');
    const local=(x,y)=>({x:x-originX,y:f.depth-(y-originY)}),canvas=p=>({x:f.x+p.x*f.scale,y:f.y+p.y*f.scale}),inBounds=p=>p.x>=-1e-5&&p.y>=-1e-5&&p.x<=f.width+1e-5&&p.y<=f.depth+1e-5,at=(x,y)=>canvas(local(x,y)),warnings=[],coordination={solids:[],trays:[]},floors=[];
    const reject=(name)=>{throw Error(name+': outside the shared floor footprint. Adjust the measured footprint or IFC origin.');};
    for(const [i,level] of parsed.storeys.entries()){
      const id='ifc-floor-'+(i+1),all=parsed.parts.filter(p=>p.storey===level.id),shapes=[],hostMap=new Map(),gap=(parsed.storeys[i+1]?.elevation??(level.elevation+20.05))-level.elevation;
      const modelTop=Math.max(.5,...all.filter(p=>p.kind!=='Slab').map(p=>Math.max(0,p.base)+p.height)),ceilingHeight=Math.max(modelTop,Math.min(3,gap-.05));
      if(ceilingHeight>20||gap<ceilingHeight+.05-1e-6)throw Error(level.label+': incompatible storey heights. Check elevations and extrusions.');
      const engineering=engineeringSettings({routing:true,route3d:true,ceilingHeight,trayHeight:Math.min(2.7,ceilingHeight),deviceHeight:Math.min(2.4,ceilingHeight)}),slabs=all.filter(p=>p.kind==='Slab'),slab=slabs.find(p=>Math.abs(p.base+p.height)<.005&&p.height>=.05&&p.height<=2);
      if(slabs.length&&!slab)warnings.push(level.label+': slab geometry omitted; default thickness used.');
      for(const p of all.filter(p=>p.kind!=='Opening'&&p.kind!=='Slab')){
        const a=at(p.x1,p.y1),b=at(p.x2,p.y2),ref='ifc-'+p.entity.slice(1),base=Math.max(0,p.base),material=Object.keys(bimMaterials).find(k=>bimMaterials[k].label===p.material)||'unspecified';
        if(p.kind==='Service'||p.kind==='Tray'){
          const center=local(p.center.x,p.center.y),angle=-p.angle*180/Math.PI;
          if(p.kind==='Tray'){const rad=angle*Math.PI/180,dx=Math.cos(rad)*p.length/2,dy=Math.sin(rad)*p.length/2;coordination.trays.push({id:ref,floor:id,label:p.label,x1:center.x-dx,y1:center.y-dy,x2:center.x+dx,y2:center.y+dy,base,widthMm:p.width*1000,depthMm:p.height*1000,fillLimit:40,links:[]});}
          else coordination.solids.push({id:ref,floor:id,label:p.label,kind:serviceKinds.includes(p.serviceKind)?p.serviceKind:'Generic solid',x:center.x,y:center.y,base,length:p.length,width:p.width,height:p.height,angle,rfLoss:0});
          continue;
        }
        if(!inBounds(local(p.x1,p.y1))||!inBounds(local(p.x2,p.y2)))reject(p.label);
        const sh={id:ref,type:p.kind,label:p.label,x1:a.x,y1:a.y,x2:b.x,y2:b.y,height:p.height,proposed:true};
        if(p.kind==='Room'||p.kind==='Obstacle'){sh.x1=Math.min(a.x,b.x);sh.x2=Math.max(a.x,b.x);sh.y1=Math.min(a.y,b.y);sh.y2=Math.max(a.y,b.y);}
        if(p.kind==='Room'){if(base>.005){warnings.push(p.label+': elevated room omitted.');continue;}sh.roomUse='other';}
        else sh.bim={material,base};
        if(p.kind==='Wall'){sh.wallThickness=p.wallThickness;hostMap.set(p.entity,sh);}
        shapes.push(sh);
      }
      for(const p of all.filter(p=>p.kind==='Opening')){
        const wall=hostMap.get(p.host);if(!wall){warnings.push(p.label+': unsupported or missing opening host.');continue;}
        const dx=wall.x2-wall.x1,dy=wall.y2-wall.y1,len=Math.hypot(dx,dy),q=at(p.center.x,p.center.y),projection=((q.x-wall.x1)*dx+(q.y-wall.y1)*dy)/len/f.scale,width=p.length,sill=p.base-(wall.bim?.base??0),offset=projection-width/2,perp=Math.abs((q.x-wall.x1)*dy-(q.y-wall.y1)*dx)/len/f.scale;
        const align=Math.abs((dx*Math.cos(-p.angle)+dy*Math.sin(-p.angle))/len);
        if(offset<-.002||offset+width>len/f.scale+.002||sill<-.002||sill+p.height>wall.height+.002||perp>.025||align<.999){warnings.push(p.label+': opening does not fit the supported wall profile.');continue;}
        const shape={id:'ifc-'+p.entity.slice(1),type:sill>.002||p.openingType==='Window'?'Window':'Door',label:p.label,x1:wall.x1,y1:wall.y1,x2:wall.x2,y2:wall.y2,proposed:true,bim:{host:wall.id,offset:Math.max(0,offset),width:Math.min(width,len/f.scale-Math.max(0,offset)),height:Math.min(p.height,wall.height-Math.max(0,sill)),sill:Math.max(0,sill)}};
        shapes.push(shape);try{hostedOpenings(plan,{scaled:true,nodes:[],links:[],shapes,engineering});}catch(err){shapes.pop();warnings.push(p.label+': '+err.message);}
      }
      if(shapes.length>180)throw Error(level.label+': exceeds 180 editable drawings; simplify the IFC file.');
      const drawing={scaled:true,nodes:[],links:[],shapes,engineering};reconcileBim(plan,drawing);
      floors.push({id,label:level.label||id,elevation:level.elevation,slabThickness:slab?.height??.2,slabLoss:18,drawing});
    }
    const building=buildingSettings({floors,risers:[],links:[],coordination});coordinationPrisms(plan,building);
    return {building,warnings:[...parsed.skipped.map(r=>r.type+' × '+r.count+' omitted'),...warnings],objects:floors.reduce((n,l)=>n+l.drawing.shapes.length,0)+coordination.solids.length+coordination.trays.length};
  }
  function placeDxf(plan,parsed,options){
    const unit=cadUnits[options.unit];if(!Object.hasOwn(cadUnits,options.unit)||!unit)throw Error('Select the original DXF units.');
    const selected=options.layers;if(!selected||typeof selected!=='object')throw Error('Select DXF layers.');
    const allowed=parsed.format==='ifc'?['Line','Wall','Room','Obstacle']:['Line','Wall','Passage','Window','Door'];
    const chosen=parsed.parts.filter(p=>Object.hasOwn(selected,p.layer)&&allowed.includes(selected[p.layer]));
    if(!chosen.length)throw Error('Select at least one layer.');
    if(parsed.format==='ifc'&&(options.unit!=='6'||new Set(chosen.map(p=>p.storey)).size!==1))throw Error('IFC units are metres; select geometry from only one storey.');
    if(parsed.format==='ifc'&&chosen.some(p=>selected[p.layer]!=='Line'&&selected[p.layer]!==p.kind))throw Error('IFC objects must retain their recognised role or become reference lines.');
    const minX=Math.min(...chosen.flatMap(p=>[p.bounds?.x1??p.x1,p.bounds?.x2??p.x2])),maxX=Math.max(...chosen.flatMap(p=>[p.bounds?.x1??p.x1,p.bounds?.x2??p.x2])),minY=Math.min(...chosen.flatMap(p=>[p.bounds?.y1??p.y1,p.bounds?.y2??p.y2])),maxY=Math.max(...chosen.flatMap(p=>[p.bounds?.y1??p.y1,p.bounds?.y2??p.y2]));
    const width=(maxX-minX)*unit.metres,depth=(maxY-minY)*unit.metres,left=options.left,top=options.top,f=floorGeometry(plan);
    if(![left,top,width,depth].every(Number.isFinite)||left<0||top<0)throw Error('Invalid DXF placement.');
    const fits=left+width<=f.width+1e-6&&top+depth<=f.depth+1e-6;
    if(!fits)return {width,depth,fits,shapes:[]};
    const x=v=>f.x+(left+(v-minX)*unit.metres)*f.scale,y=v=>f.y+(top+(maxY-v)*unit.metres)*f.scale;
    return {width,depth,fits,shapes:chosen.map(p=>({type:p.kind==='Text'?'Text':selected[p.layer],label:p.label,x1:x(p.x1),y1:y(p.y1),x2:x(p.x2),y2:y(p.y2),cadLayer:p.layer,...(parsed.format==='ifc'&&selected[p.layer]!=='Line'?{height:p.height,...(p.kind==='Wall'?{wallThickness:p.wallThickness}:{})}:{})}))};
  }
  const validIconPixels=v=>typeof v==='string'&&v.length===iconSide*iconSide*4/3*4&&/^[A-Za-z0-9+/]+$/.test(v);
  const linkStyles=['Cable','Fibre','Wireless','VPN'];
  const portIds=Object.freeze(['nw','n','ne','e','se','s','sw','w']);
  const linkKey=l=>l.from<l.to?l.from+':'+(l.fromPort||'auto')+'|'+l.to+':'+(l.toPort||'auto'):l.to+':'+(l.toPort||'auto')+'|'+l.from+':'+(l.fromPort||'auto');
  const diagramNames={logical:'Logical network and security',physical:'Physical infrastructure',visual:'Illustrative floor layout'};
  // Planning allowances, not building-code minima. Approximate reference ranges:
  // UniSA Space Management & Planning Guidelines (6 m² open workstation,
  // 12 m² enclosed office / small meeting, 24 m² medium meeting), scaled by
  // representative users per floor. No legal occupancy/egress claim.
  const roomUses=['work','meeting','office','it','reception','pantry','washroom','storage','focus','other','circulation','flex'];
  const furnitureKinds=['desk','meeting','rack','counter','table','storage','seat','fixture'];
  function officeProgram(plan){
    const r=plan.r,names=r.rooms.split(/[,;\n]/).map(x=>x.trim()).filter(Boolean).slice(0,12);if(!names.length)names.push('Work area');
    const classify=label=>/\b(rack|server|network|it|telecom|mdf|idf)\b/i.test(label)?'it':/\b(meeting|conference|training|boardroom|board room|collaboration)\b/i.test(label)?'meeting':/\b(reception|waiting|lobby|entrance)\b/i.test(label)?'reception':/\b(pantry|cafeteria|break|kitchen|cafe)\b/i.test(label)?'pantry':/\b(toilet|washroom|restroom|wc)\b/i.test(label)?'washroom':/\b(store|storage|utility|print)\b/i.test(label)?'storage':/\b(focus|quiet|phone booth)\b/i.test(label)?'focus':/\b(manager|director|cabin|executive|private|office)\b/i.test(label)&&!/\b(open|work|staff)\b/i.test(label)?'office':/\b(work|staff|desk|workspace|workstation|open|operations|cubicle|employee|office)\b/i.test(label)?'work':'other';
    const users=Math.ceil(r.users/r.floors),workCount=names.filter(n=>classify(n)==='work').length,workSeats=Math.max(1,Math.ceil(users/Math.max(1,workCount)));
    return names.map((label,i)=>{const use=classify(label),target={work:Math.max(12,6*workSeats),meeting:users>35?24:12,office:12,it:users>50?12:6,reception:users>40?18:12,pantry:12,washroom:8,storage:8,focus:6,other:12}[use];return {label:label.slice(0,70),use,target,seats:use==='work'?workSeats:use==='meeting'?(target===24?10:6):0,index:i};});
  }
  function officeLayout(plan){
    const f=floorGeometry(plan),program=officeProgram(plan),transposed=f.depth>f.width,L=Math.max(f.width,f.depth),D=Math.min(f.width,f.depth),shapes=[],zones=[],slots=[],seq={wall:0,door:0,window:0,furn:0};
    const point=(u,v)=>({x:f.x+(transposed?v:u)*f.scale,y:f.y+(transposed?u:v)*f.scale}),rect=(u,v,w,h)=>{const a=point(u,v),b=point(u+w,v+h);return{x1:a.x,y1:a.y,x2:b.x,y2:b.y};};
    const line=(type,u,v,U,V,extra={})=>{if(Math.hypot(U-u,V-v)<.05)return;shapes.push({id:'proposed-'+type.toLowerCase()+'-'+(++seq[type.toLowerCase()]),type,label:'',...rect(u,v,U-u,V-v),proposed:true,...extra});};
    const wall=(u,v,U,V,ext=false)=>line('Wall',u,v,U,V,{wallThickness:ext?.2:.12,height:3});
    const furniture=(kind,u,v,w,h)=>{if(shapes.length>=250||w<.3||h<.3)return;shapes.push({id:'proposed-furniture-'+(++seq.furn),type:'Furniture',label:'',furnitureKind:kind,proposed:true,...rect(u,v,w,h)});};
    // Furnish only where a symbol of credible physical size fits. Desks use
    // individual 1.4 × 0.7 m top and have separate 0.85 m chair/aisle allocation.
    function furnish(zone){
      const {u,v,w,h,use,seats}=zone,margin=.45;
      if(w<1.3||h<1.3)return;
      if(use==='work'){
        const nx=Math.floor((w-2*margin)/1.65),ny=Math.floor((h-2*margin)/1.9),count=Math.min(60,seats,nx*ny),cols=Math.min(nx,Math.max(1,Math.ceil(Math.sqrt(count*w/Math.max(h,1))))),rows=Math.ceil(count/Math.max(cols,1));
        if(rows<=ny)for(let i=0;i<count;i++)furniture('desk',u+(w-cols*1.65)/2+(i%cols)*1.65,v+(h-rows*1.9)/2+Math.floor(i/cols)*1.9,1.4,.7);else for(let i=0;i<count;i++)furniture('desk',u+margin+(i%nx)*1.65,v+margin+Math.floor(i/nx)*1.9,1.4,.7);
      }else if(use==='meeting'){
        if(w>=2.8&&h>=2.5)furniture('meeting',u+(w-Math.min(w-1.6,3.6))/2,v+(h-1.1)/2,Math.min(w-1.6,3.6),1.1);
      }else if(use==='office'||use==='focus'){if(w>=2&&h>=2)furniture('desk',u+.35,v+.5,Math.min(1.4,w-.7),.7);}
      else if(use==='it'){for(let i=0;i<Math.min(3,Math.floor((w-.6)/.75));i++)if(h>=1.6)furniture('rack',u+.3+i*.75,v+.3,.6,.85);}
      else if(use==='reception'){if(w>=2.2&&h>=2.4){furniture('counter',u+.4,v+.4,Math.min(2.4,w-.8),.65);furniture('seat',u+.4,v+h-1,Math.min(2.2,w-.8),.6);}}
      else if(use==='pantry'){if(w>=2&&h>=2){furniture('counter',u+.35,v+.35,w-.7,.6);if(h>3&&w>2.6)furniture('table',u+.8,v+1.5,Math.min(2,w-1.6),.85);}}
      else if(use==='storage'){if(w>=1.5&&h>=1.7)furniture('storage',u+.35,v+.35,w-.7,.5);}
      else if(use==='washroom'){if(w>=1.8&&h>=2)furniture('fixture',u+.4,v+.4,.65,.7);}
    }
    function addZone(p,u,v,w,h){
      if(w<.05||h<.05)return;
      const z={...p,u,v,w,h};zones.push(z);shapes.push({id:'room'+p.index,type:'Rectangle',label:p.label,roomUse:p.use,targetArea:p.target,proposed:true,...rect(u,v,w,h)});
      if(p.use!=='circulation'&&p.use!=='flex'){
        const r=rect(u,v,w,h),x=Math.min(r.x1,r.x2),y=Math.min(r.y1,r.y2),cw=Math.abs(r.x2-r.x1),ch=Math.abs(r.y2-r.y1),top=Math.min(28,ch*.25),nx=Math.max(1,Math.floor(cw/56)),ny=Math.max(1,Math.floor((ch-top)/47));
        for(let j=0;j<ny;j++)for(let k=0;k<nx;k++)slots.push({x:x+(k+.5)*cw/nx,y:y+top+(j+.5)*(ch-top)/ny,room:p.index});
      }
    }
    // One centre spine, unequal bands based on room demand. No shrinkage of
    // envelope or fake extra capacity. Narrow sites explicitly flag allowances.
    const corridor=program.length>1?Math.min(1.5,D*.28):0,available=D-corridor;
    const a=[],b=[];const work=program.filter(p=>p.use==='work');const support=program.filter(p=>p.use!=='work');
    if(work.length&&support.length){a.push(...work);b.push(...support);}else{
      for(const p of [...program].sort((x,y)=>y.target-x.target||x.index-y.index)){const sum=q=>q.reduce((n,p)=>n+p.target,0);(sum(a)<=sum(b)?a:b).push(p);}
    }
    const sum=q=>q.reduce((n,p)=>n+p.target,0),minBand=Math.min(3,available*.42);
    let aDepth=b.length?Math.max(minBand,Math.min(available-minBand,available*sum(a)/(sum(a)+sum(b)))):available;
    // With adequate space, choose a support band near the square-root of its
    // typical allowance, rather than stretching every private room into a
    // narrow strip just because the supplied floor is large.
    if(work.length&&support.length&&sum(a)+sum(b)<=available*L){
      const bIdeal=Math.max(minBand,3,Math.sqrt(sum(b)/b.length),sum(b)/L);
      if(bIdeal<=available-Math.max(minBand,sum(a)/L))aDepth=available-bIdeal;
    }
    const bDepth=available-aDepth;
    const pack=(band,v,h,edge,offset)=>{if(!band.length||h<.05)return;
      const desired=band.map(p=>Math.max(Math.min(2,L/band.length),p.target/h)),total=desired.reduce((n,v)=>n+v,0),factor=Math.min(1,L/total),used=total*factor,remaining=L-used,workAt=support.length&&remaining>=.05?-1:band.findIndex(p=>p.use==='work');
      // Spare space in mixed programmes is identified as flexible expansion,
      // not automatically added to the already adequately sized work area.
      let u=0;
      for(let i=0;i<band.length;i++){const p=band[i],w=desired[i]*factor+(workAt===i?remaining:0);addZone(p,u,v,w,h);if(i||u>1e-6)wall(u,v,u,v+h);
        if(corridor){const length=Math.min(.9,w*.45,h*.45),start=u+(w-length)/2;line('Door',start,edge,start+length,edge,{doorSwing:offset});}
        if(['work','meeting','office','reception'].includes(p.use)&&w>=2){const ext=edge===v?v+h:v,ww=Math.min(2.4,w*.55);line('Window',u+(w-ww)/2,ext,u+(w+ww)/2,ext);}
        u+=w;}
      if(workAt<0&&remaining>.05){if(u>0)wall(u,v,u,v+h);addZone({label:'Flexible / unallocated',use:'flex',target:0,index:offset===-1?13:14},u,v,remaining,h);}
    };
    pack(a,0,aDepth,aDepth,-1);
    if(corridor){addZone({label:'Circulation',use:'circulation',target:0,index:12},0,aDepth,L,corridor);pack(b,aDepth+corridor,bDepth,aDepth+corridor,1);wall(0,aDepth,L,aDepth);wall(0,aDepth+corridor,L,aDepth+corridor);line('Door',0,aDepth+(corridor-Math.min(.9,corridor*.75))/2,0,aDepth+(corridor+Math.min(.9,corridor*.75))/2,{doorSwing:1});}
    else line('Door',0,D*.4,0,D*.6,{doorSwing:1});
    wall(0,0,L,0,true);wall(L,0,L,D,true);wall(L,D,0,D,true);wall(0,D,0,0,true);
    // Render-order separation: zones, furniture, walls and architectural
    // openings. Geometry remains independently editable; door gaps are NOT
    // cable penetrations. Proposed walls are not engineering inputs by default.
    for(const z of zones)furnish(z);
    const order={Rectangle:0,Furniture:1,Wall:2,Window:3,Door:4};
    shapes.sort((a,b)=>order[a.type]-order[b.type]);
    return {shapes,slots,program,zones,shortfall:zones.filter(z=>z.target>0&&z.w*z.h<z.target*.95).map(z=>z.label),corridor};
  }
  function layoutSummary(plan,drawing){
    const rooms=(drawing.shapes||[]).filter(s=>['Rectangle','Room'].includes(s.type)&&s.roomUse),rows=rooms.map(s=>{const d=roomSize(plan,s);return {label:s.label,use:s.roomUse,width:d.width,depth:d.depth,area:d.width*d.depth,target:s.targetArea??0,proposed:!!s.proposed};});
    return {rows,shortfall:rows.filter(r=>r.target>0&&r.area<r.target*.95),proposedWalls:(drawing.shapes||[]).filter(s=>s.type==='Wall'&&s.proposed).length};
  }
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
    const layout=officeLayout(p),visual={nodes:[],links:[],shapes:layout.shapes,scaled:true},names=layout.program.map(p=>p.label),slots=layout.slots,floor=floorGeometry(p);
    // Spread equipment across zones as a concept only. Very dense plans use
    // grouped AP/camera symbols; the BOM remains the authoritative sizing.
    const itRoom=layout.program.findIndex(p=>p.use==='it'),rackZone=layout.shapes.find(sh=>sh.type==='Rectangle'&&sh.roomUse==='it')||layout.shapes.find(sh=>sh.type==='Rectangle'&&sh.roomUse!=='circulation'),reservedCount=1+Number(g.includes('firewall'))+Number(g.includes('server'));
    const reserved=Array.from({length:reservedCount},(_,i)=>{const x1=Math.min(rackZone.x1,rackZone.x2),x2=Math.max(rackZone.x1,rackZone.x2),y1=Math.min(rackZone.y1,rackZone.y2),y2=Math.max(rackZone.y1,rackZone.y2),wide=x2-x1>=y2-y1;return {x:x1+(x2-x1)*(wide?(i+.5)/reservedCount:.5),y:y1+(y2-y1)*(wide?.65:(i+.5)/reservedCount)};});
    const remaining=slots.filter(q=>q.room!==itRoom),ordered=[...reserved];
    // Farthest-first distribution avoids allocating APs and cameras along a
    // single edge just because the room slots were enumerated row-major.
    while(remaining.length&&ordered.length<reservedCount+24){let best=0,rank=-1;for(let i=0;i<remaining.length;i++){const p=remaining[i],dist=Math.min(...ordered.map(q=>Math.hypot(p.x-q.x,p.y-q.y)));if(dist>rank){rank=dist;best=i;}}ordered.push(remaining.splice(best,1)[0]);}
    const devices=[['rack','Rack','IT rack']];
    if(g.includes('firewall'))devices.push(['fw','Firewall','Firewall']);
    if(g.includes('server'))devices.push(['server','Server','Server']);
    const available=Math.max(2,ordered.length-devices.length), apCount=c.apFloor?Math.min(c.apFloor,12,Math.max(1,Math.floor(available*(r.cameras&&g.includes('cctv')?.6:1)))):0;
    const camCount=r.cameras&&g.includes('cctv')?Math.min(c.cameraFloor,8,Math.max(1,available-apCount)):0;
    for(let i=0;i<apCount;i++)devices.push(['ap'+i,'Access point',i===apCount-1&&c.apFloor>apCount?'AP ×'+(c.apFloor-apCount+1):'AP '+(i+1)]);
    for(let i=0;i<camCount;i++)devices.push(['cam'+i,'Camera',i===camCount-1&&c.cameraFloor>camCount?'Cam ×'+(c.cameraFloor-camCount+1):'Cam '+(i+1)]);
    devices.forEach(([id,type,label],i)=>{
      // For 12 very small zones, one marker per zone is still sufficient.
      const pos=ordered[i]||{x:floor.x+floor.w*(.15+.7*((i%5)+.5)/5),y:floor.y+floor.h*(.2+.6*((Math.floor(i/5)%3)+.5)/3)};
      visual.nodes.push(n(id,type,label,Math.round(Math.max(85,Math.min(915,pos.x))),Math.round(Math.max(45,Math.min(555,pos.y)))));
      if(i)visual.links.push(l('rack',id));
    });
    return {logical,physical,visual};
  }
  const idOK=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,40}$/.test(v);
  // Explicit shared-grid editing for rectangular room programmes and
  // orthogonal partitions. Preserve ordering, lock the envelope, and never
  // transfer confirmation to an altered wall or cable penetration.
  function linkedGeometry(plan,drawing,id,geometry){
    const f=floorGeometry(plan),shapes=drawing.shapes||[],item=shapes.find(s=>s.id===id),isRoom=s=>s.type==='Room'||s.type==='Rectangle'&&s.roomUse,linked=s=>isRoom(s)||['Wall','Door','Window','Passage','Dimension'].includes(s.type),eps=1e-5;
    if(!drawing.scaled||!item||!(isRoom(item)||item.type==='Wall'))throw Error('Choose a measured room, programme zone or orthogonal wall.');
    if(![item.x1,item.x2].every(x=>x>=f.x-eps&&x<=f.x+f.w+eps)||![item.y1,item.y2].every(y=>y>=f.y-eps&&y<=f.y+f.h+eps))throw Error('Linked geometry must be inside the supplied floor envelope.');
    const orth=s=>Math.abs(s.x1-s.x2)<eps||Math.abs(s.y1-s.y2)<eps;
    if(item.type==='Wall'&&(!orth(item)||!orth(geometry)||(Math.abs(item.x1-item.x2)<eps)!==(Math.abs(geometry.x1-geometry.x2)<eps)))throw Error('Linked walls must stay orthogonal. Turn linked editing off for free geometry.');
    const bounds={x:[f.x,f.x+f.w],y:[f.y,f.y+f.h]},maps={};
    for(const axis of ['x','y']){
      const [lo,hi]=bounds[axis],a=axis+'1',b=axis+'2',old=[item[a],item[b]],next=[geometry[a],geometry[b]],lines=[lo,hi];
      for(const sh of shapes)if(isRoom(sh)||sh.type==='Wall'&&orth(sh)){lines.push(sh[a],sh[b]);}
      if(isRoom(item)){old.sort((a,b)=>a-b);next.sort((a,b)=>a-b);}
      const changed=[];
      if(Math.abs(old[0]-old[1])<eps&&Math.abs(next[0]-next[1])>eps)throw Error('A shared grid line cannot split. Move both wall endpoints together.');
      for(let i=0;i<2;i++){
        if(!Number.isFinite(next[i])||next[i]<lo-eps||next[i]>hi+eps)throw Error('Linked geometry must remain in the floor envelope.');
        const existing=changed.find(p=>Math.abs(p.old-old[i])<eps);
        if(existing&&Math.abs(existing.next-next[i])>eps)throw Error('A shared grid line cannot split. Move both wall endpoints together.');
        if(Math.abs(next[i]-old[i])>eps){if(Math.abs(old[i]-lo)<eps||Math.abs(old[i]-hi)<eps)throw Error('External envelope edges are locked. Change floor dimensions in Requirements.');changed.push({old:old[i],next:next[i]});}
      }
      const all=lines.filter(x=>x>=lo-eps&&x<=hi+eps).sort((a,b)=>a-b).filter((x,i,ar)=>!i||x-ar[i-1]>eps).map(x=>({old:x,next:changed.find(c=>Math.abs(c.old-x)<eps)?.next??x}));
      for(let i=1;i<all.length;i++)if(all[i].next-all[i-1].next<Math.min(all[i].old-all[i-1].old,.1*f.scale)-eps)throw Error('Shared grid lines would cross or collapse. Move a smaller distance or turn linked editing off.');
      maps[axis]=x=>{if(x<lo-eps||x>hi+eps)return x;let i=0;while(i<all.length-2&&x>all[i+1].old)i++;const u=all[i],v=all[i+1];return u.next+(x-u.old)*(v.next-u.next)/(v.old-u.old||1);};
    }
    let count=0,passages=0;
    const result=shapes.map(s=>{
      if(!linked(s))return {...s};
      const q={...s,x1:maps.x(s.x1),x2:maps.x(s.x2),y1:maps.y(s.y1),y2:maps.y(s.y2)};
      if(['x1','x2','y1','y2'].some(k=>Math.abs(q[k]-s[k])>eps)){
        count++;if(s.type==='Wall'||isRoom(s))q.proposed=true;
        if(s.type==='Passage'){q.type='Line';q.label='Cable opening — review again';q.proposed=true;passages++;}
      }
      return q;
    });
    return {shapes:result,changed:count,passages};
  }

  // Recognised lines from local OCR only. Parse bounded Tesseract TSV word
  // coordinates, group by line, and preserve confidence and source position.
  function parseOcrTsv(source,width,height){
    if(typeof source!=='string'||source.length>2*1024*1024||!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0)throw Error('Invalid OCR file or image dimensions.');
    const rows=source.replace(/^\uFEFF/,'').replace(/\r/g,'').split('\n');
    if(rows.length>6000||rows.shift()?.trim()!=='level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext')throw Error('Use a Tesseract TSV export of this same single image.');
    const groups=new Map();let page=false;
    for(const line of rows){if(!line.trim())continue;const v=line.split('\t');if(v.length<12||v.slice(0,11).some(x=>!x.trim()||!Number.isFinite(+x)))throw Error('Malformed OCR TSV row.');
      const [level,number,block,par,row,word,x,y,w,h,conf]=v.slice(0,11).map(Number);
      if(number!==1)throw Error('Only a single image is supported.');
      if(level===1){if(page||x!==0||y!==0||w!==width||h!==height)throw Error('OCR image size does not match the selected blueprint. Use the original unmodified image.');page=true;}
      if(level!==5)continue;
      if(x<0||y<0||w<=0||h<=0||x+w>width||y+h>height||conf<0||conf>100)continue;
      const t=v.slice(11).join(' ').trim().replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,70);if(!t)continue;
      const key=[block,par,row].join('/'),g=groups.get(key)||[];g.push({word,x,y,w,h,conf,t});groups.set(key,g);
    }
    if(!page)throw Error('OCR TSV is missing its image-size record.');
    return [...groups.values()].slice(0,250).map(g=>{g.sort((a,b)=>a.word-b.word);const x=Math.min(...g.map(v=>v.x)),y=Math.min(...g.map(v=>v.y)),r=Math.max(...g.map(v=>v.x+v.w)),b=Math.max(...g.map(v=>v.y+v.h));return {text:g.map(v=>v.t).join(' ').slice(0,70),confidence:g.reduce((s,v)=>s+v.conf,0)/g.length,x,y,w:r-x,h:b-y};});
  }
  function semanticOcr(lines,placement,width,height,drawing){
    if(!Array.isArray(lines)||lines.length>250||![width,height,placement.x,placement.y,placement.w,placement.h].every(Number.isFinite)||width<=0||height<=0||placement.w<=0||placement.h<=0)throw Error('Invalid OCR result.');
    const rooms=(drawing.shapes||[]).filter(s=>s.type==='Room'||s.type==='Rectangle'&&s.roomUse);
    return lines.flatMap(l=>{
      if(!l||typeof l.text!=='string'||![l.x,l.y,l.w,l.h].every(Number.isFinite)||l.x<0||l.y<0||l.w<=0||l.h<=0||l.x+l.w>width+1||l.y+l.h>height+1)return [];
      const text=l.text.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,70);if(!text)return [];
      const p={x:placement.x+(l.x+l.w/2)*placement.w/width,y:placement.y+(l.y+l.h/2)*placement.h/height};
      const roomMatches=rooms.filter(s=>p.x>Math.min(s.x1,s.x2)&&p.x<Math.max(s.x1,s.x2)&&p.y>Math.min(s.y1,s.y2)&&p.y<Math.max(s.y1,s.y2));
      const unit=/\b\d+(?:\.\d+)?\s*(?:mm|cm|m|ft|feet|inch|inches)\b|\b\d+(?:\.\d+)?\s*[x×]\s*\d/i.test(text);
      const rules=[['it',/\b(server|telecom|mdf|idf|rack|it room|network room)\b/i],['meeting',/\b(meeting|conference|boardroom|training)\b/i],['work',/\b(workstation|work area|open office|operations|workspace|staff|desks)\b/i],['reception',/\b(reception|waiting|lobby)\b/i],['office',/\b(office|manager|director|cabin)\b/i],['pantry',/\b(pantry|kitchen|break room)\b/i],['washroom',/\b(wc|toilet|washroom|restroom)\b/i],['storage',/\b(store|storage|utility)\b/i],['circulation',/\b(corridor|hallway|circulation)\b/i],['focus',/\b(focus|quiet room|phone booth)\b/i]];
      const use=rules.find(([,re])=>re.test(text))?.[0];const kind=unit?'Dimension text':use?'Room label':/\b(ap\d*|camera|switch|router|cctv|ups|patch panel)\b/i.test(text)?'Equipment label':'Annotation';
      return [{text,kind,use:kind==='Room label'?use:undefined,roomId:kind==='Room label'&&roomMatches.length===1?roomMatches[0].id:undefined,candidateRoomId:roomMatches.length===1?roomMatches[0].id:undefined,roomLabel:roomMatches.length===1?roomMatches[0].label:undefined,confidence:Number.isFinite(l.confidence)?Math.max(0,Math.min(100,l.confidence)):null,...p}];
    });
  }

  // A building is a set of explicit same-footprint storey snapshots. The
  // drawing board remains the working floor; saved levels never mutate it.
  const buildingLimits=Object.freeze({floors:6,risers:6,links:24});
  // Optional, measured coordination objects use a common building datum.
  // They are not purchased devices and never modify equipment sizing.
  const serviceKinds=Object.freeze(['HVAC duct','Pipe envelope','Electrical containment','Structural beam','Equipment envelope','Generic solid']);
  function coordinationSettings(value,byId,ids,linkIds){
    if(!value||typeof value!=='object'||Array.isArray(value)||!Array.isArray(value.solids)||!Array.isArray(value.trays)||value.solids.length>80||value.trays.length>40)throw Error('Invalid or excessive coordination objects (80 solids, 40 trays maximum).');
    const common=o=>{if(!o||!idOK(o.id)||ids.has(o.id)||!byId.has(o.floor)||typeof o.label!=='string'||!o.label.trim()||o.label.length>70)throw Error('Invalid coordination object or floor.');ids.add(o.id);return {id:o.id,floor:o.floor,label:o.label};};
    const num=(o,k,min,max)=>{const n=o[k];if(typeof n!=='number'||!Number.isFinite(n)||n<min||n>max)throw Error('Invalid coordination '+k+'.');return n;};
    const solids=value.solids.map(o=>{const a=common(o),ceiling=byId.get(o.floor).drawing.engineering.ceilingHeight;if(!serviceKinds.includes(o.kind))throw Error('Invalid service discipline.');
      const x=num(o,'x',0,30000),y=num(o,'y',0,30000),base=num(o,'base',0,ceiling),length=num(o,'length',.01,30000),width=num(o,'width',.01,30000),height=num(o,'height',.01,20),angle=num(o,'angle',-180,180),rfLoss=num(o,'rfLoss',0,80);
      if(base+height>ceiling+1e-7)throw Error('Solid extends above its storey ceiling.');return {...a,kind:o.kind,x,y,base,length,width,height,angle,rfLoss};});
    const trays=value.trays.map(o=>{const a=common(o),ceiling=byId.get(o.floor).drawing.engineering.ceilingHeight,x1=num(o,'x1',0,30000),y1=num(o,'y1',0,30000),x2=num(o,'x2',0,30000),y2=num(o,'y2',0,30000),base=num(o,'base',0,ceiling),widthMm=num(o,'widthMm',10,3000),depthMm=num(o,'depthMm',10,1000),fillLimit=num(o,'fillLimit',1,100);
      if(Math.hypot(x2-x1,y2-y1)<.05||base+depthMm/1000>ceiling+1e-7)throw Error('Invalid tray length or vertical extent.');
      if(!Array.isArray(o.links)||o.links.length>24||new Set(o.links).size!==o.links.length||o.links.some(k=>!linkIds.has(k)))throw Error('Tray assignments must reference distinct existing inter-floor links.');
      const extra={};if(o.use!==undefined){if(!['unclassified','data','power','shared'].includes(o.use))throw Error('Invalid tray service classification.');extra.use=o.use;}
      if(o.use==='shared'){extra.dataWidthMm=num(o,'dataWidthMm',1,widthMm-1);if(typeof o.dividerConfirmed!=='boolean')throw Error('Confirm or mark the divider unverified.');extra.dividerConfirmed=o.dividerConfirmed;}
      return {...a,x1,y1,x2,y2,base,widthMm,depthMm,fillLimit,links:[...o.links],...extra};});
    const clearanceMm=value.clearanceMm===undefined?undefined:num(value,'clearanceMm',0,2000);
    const segregationMm=value.segregationMm===undefined?undefined:num(value,'segregationMm',0,5000);
    if(value.requireFittings!==undefined&&typeof value.requireFittings!=='boolean')throw Error('Invalid fitting routing policy.');
    const fittings=value.fittings===undefined?undefined:validatedFittings(value.fittings,trays,ids);
    const racks=value.racks===undefined?undefined:validatedRacks(value.racks,byId,ids);
    return {solids,trays,...(clearanceMm===undefined?{}:{clearanceMm}),...(segregationMm===undefined?{}:{segregationMm}),...(fittings===undefined?{}:{fittings}),...(value.requireFittings===true?{requireFittings:true}:{}),...(racks===undefined?{}:{racks})};
  }
  // Optional fabrication data. Values are manufacturer/project inputs, not
  // regulatory defaults. The model remains backwards compatible.
  const fittingKinds=Object.freeze(['Coupler','Elbow','Reducer','Tee']);
  const rackKinds=Object.freeze(['Switch','Patch panel','Router','Firewall','Server','Storage','UPS','PDU','Cable manager','Blank panel','Other']);
  function installNumber(o,k,min,max,integer=false){const x=o[k];if(typeof x!=='number'||!Number.isFinite(x)||x<min||x>max||(integer&&!Number.isInteger(x)))throw Error('Invalid installation '+k+'.');return x;}
  function installId(o,ids){if(!o||!idOK(o.id)||ids.has(o.id)||typeof o.label!=='string'||!o.label.trim()||o.label.length>70)throw Error('Invalid installation record.');ids.add(o.id);}
  function validatedFittings(value,trays,ids){
    if(!Array.isArray(value)||value.length>40)throw Error('At most 40 tray fittings are supported.');
    const keys=new Set();return value.map(o=>{installId(o,ids);if(!fittingKinds.includes(o.kind)||!Array.isArray(o.trays)||o.trays.length!==(o.kind==='Tee'?3:2)||new Set(o.trays).size!==o.trays.length||o.trays.some(id=>!trays.some(t=>t.id===id)))throw Error('Select distinct existing tray sections for the fitting.');
      const key=[...o.trays].sort().join('|');if(keys.has(key))throw Error('A fitting already uses these tray sections.');keys.add(key);
      return {id:o.id,label:o.label,kind:o.kind,trays:[...o.trays],radiusMm:installNumber(o,'radiusMm',1,3000),lengthMm:installNumber(o,'lengthMm',1,3000)};});
  }
  // Engineering seed library. Values are model/revision-specific; null means
  // not verified for this configuration and must be entered by the planner.
  // Only dedicated data interfaces are modeled, not management/console ports.
  const equipmentLibrary=Object.freeze([
    ['cisco-9200l-24t','Cisco','C9200L-24T-4X','Fixed uplinks','Switch',1,329,4.35,null,24,4,0,0,0,'Chassis depth incl. PSU; published mass with one PSU. Enter installed mass and measured/verified AC load.','https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9200-series-switches/nb-06-cat9200-ser-data-sheet-cte-en.html'],
    ['hpe-jl682a','HPE Networking Instant On','JL682A','1930 24G','Switch',1,221.5,2.41,22.6,24,4,0,0,0,'24 GbE and four SFP/SFP+ data slots; verify transceivers and deployed AC load.','https://instant-on.hpe.com/files/DS_AIO_1930SwitchSeries.pdf'],
    ['tpl-sg3428xmp-v1','TP-Link Omada','TL-SG3428XMP','V1','Switch',1,330,null,34.4,24,4,24,30,384,'Own-input figure at 110 V without PDs; verify installed mass, power conversion and regional hardware revision.','https://www.tp-link.com/us/business-networking/omada-switch-access-plus/tl-sg3428xmp/v1/'],
    ['dlink-1210-28p-me','D-Link','DGS-1210-28P/ME','Rev B','Switch',1,210,3.34,28.7,24,4,24,30,193,'24 copper PoE+ and four SFP; base consumption excludes PoE. Verify regional revision and connector clearance.','https://support.dlink.com/resource/products/DGS-1210-ME-SERIES/REVB/DGS-1210-ME-SERIES_REVB_DATASHEET_1.02_EN_US.pdf'],
    ['ubi-usw-24-poe','Ubiquiti','USW-24-POE','Standard 24 PoE','Switch',1,200,3.1,25,24,2,16,30,95,'Mass with brackets. First 16 copper ports PoE+; conservative 30 W port allowance, verify rack rail depth and revision.','https://techspecs.ui.com/unifi/switching/usw-24-poe'],
    ['ubi-usw-pro-24','Ubiquiti','USW-Pro-24-POE','Pro 24 PoE','Switch',1,285,4.4,50,24,2,24,30,400,'16 PoE+ and 8 PoE++; uniform 30 W limit is intentionally conservative; individual PoE++ class not modeled. Verify rack rail depth.','https://techspecs.ui.com/unifi/switching/usw-pro-24-poe'],
    ['forti-fg100f','Fortinet','FG-100F','Fixed interfaces','Firewall',1,254,3.29,null,15,2,0,0,0,'Conservative subset: 22 RJ45 minus four shared interfaces, two HA and one management; 2 dedicated SFP+ only. Shared-media pairs and exact role assignments need review; enter verified AC load.','https://www.fortinet.com/content/dam/fortinet/assets/data-sheets/ja_jp/FGT100F_DS.pdf'],
    ['sophos-xgs2100','Sophos','XGS 2100','Fixed interfaces','Firewall',1,null,null,null,8,2,0,0,0,'Eight GE copper and two SFP data interfaces, no optional modules or management port. Enter verified installed dimensions, mass and AC load.','https://www.sophos.com/en-us/products/next-gen-firewall/xgs-1u-distributed-edge-firewalls']
  ].map(([id,brand,model,revision,kind,units,depthMm,kg,watts,copper,fibre,poePorts,portW,budgetW,detail,source])=>Object.freeze({id,brand,model,revision,kind,units,depthMm,kg,watts,copper,fibre,poePorts,portW,budgetW,detail,source})));
  function equipmentRef(v){
    if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid equipment manufacturer reference.');
    const field=(k,max,required=true)=>{const x=v[k]??'';if(typeof x!=='string'||x.length>max||required&&!x.trim())throw Error('Invalid equipment '+k+'.');return x.trim();};
    const brand=field('brand',60),model=field('model',70),revision=field('revision',60,false),template=field('template',40,false),reference=field('reference',160,false);
    if(template&&!equipmentLibrary.some(t=>t.id===template&&t.brand===brand&&t.model===model))throw Error('Manufacturer template does not match the selected model.');
    return {brand,model,revision,template,reference};
  }
  // Bounded, deterministic placement. Existing IDs and connectivity remain
  // unchanged. Fixed U positions are never moved. No partial layout is applied.
  function suggestRackPlacement(value,rackId,fixed=[],addition=null){
    const b=buildingSettings(value),rack=b.coordination?.racks?.find(r=>r.id===rackId);
    if(!rack||!Array.isArray(fixed)||new Set(fixed).size!==fixed.length||fixed.some(id=>!rack.items.some(i=>i.id===id)))throw Error('Choose a rack and valid fixed equipment.');
    if(addition){if(rack.items.some(i=>i.id===addition.id))throw Error('Choose a new equipment identifier.');rack.items.push({...addition,startU:1});}
    const checked=buildingSettings(b),r=checked.coordination.racks.find(r=>r.id===rackId),items=r.items,slots=Array(r.capacityU+1).fill(false),issues=[];
    const ownW=items.reduce((n,i)=>n+i.watts,0),loadW=rackSystemsReview(checked).racks.find(o=>o.id===r.id)?.loadW??ownW;
    if(items.reduce((n,i)=>n+i.units,0)>r.capacityU-r.reserveU)issues.push('Equipment height and reserved U exceed rack capacity.');
    if(items.reduce((n,i)=>n+i.kg,0)>r.maxKg)issues.push('Entered equipment mass exceeds rack load budget.');
    if(loadW>r.maxW)issues.push('Entered AC demand (including traced PoE) exceeds rack power budget.');
    for(const i of items)if(i.depthMm>r.depthMm)issues.push(i.label+': exceeds usable equipment depth.');
    const fits=(i,u)=>u>=1&&u+i.units-1<=r.capacityU&&!slots.slice(u,u+i.units).some(Boolean),occupy=(i,u)=>{for(let k=u;k<u+i.units;k++)slots[k]=true;};
    for(const i of items.filter(i=>fixed.includes(i.id))){if(!fits(i,i.startU))issues.push(i.label+': fixed position overlaps or is outside the rack.');else occupy(i,i.startU);}
    const position=new Map(),heavy=i=>['UPS','Server','Storage'].includes(i.kind)||i.kg>=10,network=i=>['Switch','Patch panel','Router','Firewall','Cable manager'].includes(i.kind);
    for(const i of items.filter(i=>!fixed.includes(i.id)).sort((a,c)=>Number(c.kind==='UPS')-Number(a.kind==='UPS')||Number(heavy(c))-Number(heavy(a))||c.units-a.units||c.kg-a.kg||a.id.localeCompare(c.id))){
      let candidates=Array.from({length:Math.max(0,r.capacityU-i.units+1)},(_,k)=>k+1);
      if(network(i)&&!heavy(i))candidates.reverse();
      const u=candidates.find(k=>fits(i,k));if(u===undefined){issues.push(i.label+': no contiguous free U block under this placement policy.');continue;}occupy(i,u);position.set(i.id,u);
    }
    const proposed={...r,items:items.map(i=>({...i,startU:position.get(i.id)??i.startU}))},rows=proposed.items.map(i=>({id:i.id,label:i.label,from:addition?.id===i.id?null:items.find(o=>o.id===i.id).startU,to:i.startU,units:i.units,fixed:fixed.includes(i.id)}));
    return {valid:!issues.length,issues,rack:issues.length?null:proposed,rows:issues.length?[]:rows,loadW,warnings:items.filter(i=>!i.kg||!i.depthMm||!i.watts&&['Switch','Router','Firewall','Server','Storage','UPS'].includes(i.kind)).map(i=>i.label+': verify missing physical/input ratings.')};
  }
  const forwardingKinds=['Switch','Router','Firewall'];
  function validatePathReviews(rows,profiles,targets,ids){
    if(!Array.isArray(rows)||rows.length>20)throw Error('At most 20 saved network path reviews are supported.');
    return rows.map(o=>{installId(o,ids);const isEndpoint=id=>profiles.has(id)&&targets.get(profiles.get(id).target).kind!=='Patch panel';
      if(!isEndpoint(o.from)||!isEndpoint(o.to)||o.from===o.to||!Array.isArray(o.transit)||o.transit.length>98||new Set(o.transit).size!==o.transit.length||o.transit.some(id=>id===o.from||id===o.to||!profiles.has(id)||!forwardingKinds.includes(targets.get(profiles.get(id).target).kind)))throw Error('Choose distinct active endpoints and explicitly permitted forwarding equipment.');
      return {id:o.id,label:o.label,from:o.from,to:o.to,transit:[...o.transit]};});
  }
  // Port-level physical graph: no implicit bridging of unrelated patch-panel
  // pairs, non-transit endpoint devices, or unapproved firewalls/switches.
  function networkPathReview(value,review){
    const b=buildingSettings(value),s=b.systems;if(!s)throw Error('Configure port profiles first.');
    const p=new Map(s.profiles.map(o=>[o.id,o])),t=new Map(systemTargets(b).map(o=>[o.key,o])),q=validatePathReviews([{...review,id:review.id||'preview',label:review.label||'Path preview'}],p,t,new Set())[0],allowed=new Set([q.from,q.to,...q.transit]),adj=new Map(),owner=k=>k.split('/')[0],port=e=>e.profile+'/'+e.port,hub=id=>id+'/*',name=id=>t.get(p.get(id).target).label,rack=id=>t.get(p.get(id).target).rack;
    const connect=(a,c,cable='')=>{if(!adj.has(a))adj.set(a,[]);if(!adj.has(c))adj.set(c,[]);adj.get(a).push({node:c,cable});adj.get(c).push({node:a,cable});};
    const paired={C:'B',F:'R',B:'C',R:'F'};
    for(const c of s.connections){connect(port(c.from),port(c.to),c.id);for(const e of [c.from,c.to]){const id=e.profile,kind=t.get(p.get(id).target).kind;if(kind==='Patch panel'){const peer=id+'/'+paired[e.port[0]]+e.port.slice(1);if(!adj.get(port(e))?.some(x=>x.node===peer))connect(port(e),peer);}else if(allowed.has(id)&&!adj.get(port(e))?.some(x=>x.node===hub(id)))connect(port(e),hub(id));}}
    const start=hub(q.from),end=hub(q.to),find=(caseType='',failed='')=>{
      const blocked=k=>caseType==='device'&&owner(k)===failed||caseType==='rack'&&rack(owner(k))===failed;
      if(blocked(start)||blocked(end))return null;
      const queue=[start],prev=new Map([[start,null]]);
      for(let i=0;i<queue.length;i++){const a=queue[i];if(a===end)break;for(const e of adj.get(a)||[]){if(blocked(e.node)||caseType==='cable'&&e.cable===failed||prev.has(e.node))continue;prev.set(e.node,{from:a,cable:e.cable});queue.push(e.node);}}
      if(!prev.has(end))return null;const nodes=[],cables=[];for(let k=end;k;){nodes.unshift(k);const step=prev.get(k);if(step?.cable)cables.unshift(step.cable);k=step?.from;}
      const devices=nodes.map(owner).filter((v,i,a)=>i===0||v!==a[i-1]);return {devices,cables,labels:devices.map(name),cableLabels:cables.map(id=>{const c=s.connections.find(o=>o.id===id);return c.label+' ('+name(c.from.profile)+' / '+c.from.port+' ↔ '+name(c.to.profile)+' / '+c.to.port+')';})};
    };
    const baseline=find(),cases=[];if(baseline){
      const test=(kind,id,label)=>{const path=find(kind,id);cases.push({kind,id,label,survives:!!path,path});};
      for(const id of baseline.cables)test('cable',id,s.connections.find(c=>c.id===id).label);
      for(const id of new Set(baseline.devices.slice(1,-1)))test('device',id,name(id));
      for(const id of new Set(baseline.devices.map(rack).filter(Boolean)))test('rack',id,b.coordination.racks.find(o=>o.id===id).label);
    }
    return {label:q.label,from:name(q.from),to:name(q.to),baseline,cases,cableResilient:!!baseline&&cases.filter(c=>c.kind==='cable').every(c=>c.survives),deviceResilient:!baseline?false:cases.some(c=>c.kind==='device')?cases.filter(c=>c.kind==='device').every(c=>c.survives):null,rackResilient:!baseline?false:cases.some(c=>c.kind==='rack')?cases.filter(c=>c.kind==='rack').every(c=>c.survives):null,critical:cases.filter(c=>!c.survives)};
  }
  function validatedRacks(value,byId,ids){
    if(!Array.isArray(value)||value.length>12)throw Error('At most 12 rack elevations are supported.');
    const markers=new Set();return value.map(o=>{installId(o,ids);const key=o.floor+'/'+o.node;if(!byId.get(o.floor)?.drawing.nodes.some(n=>n.id===o.node&&n.type==='Rack')||markers.has(key))throw Error('Select a distinct Rack component on a saved floor.');markers.add(key);
      if(!Array.isArray(o.items)||o.items.length>60)throw Error('At most 60 rack devices are supported per rack.');
      return {id:o.id,label:o.label,floor:o.floor,node:o.node,capacityU:installNumber(o,'capacityU',1,60,true),depthMm:installNumber(o,'depthMm',50,2000),maxKg:installNumber(o,'maxKg',1,2000),maxW:installNumber(o,'maxW',1,50000),reserveU:installNumber(o,'reserveU',0,60,true),items:o.items.map(i=>{installId(i,ids);if(!rackKinds.includes(i.kind))throw Error('Invalid rack equipment type.');return {id:i.id,label:i.label,kind:i.kind,startU:installNumber(i,'startU',1,60,true),units:installNumber(i,'units',1,60,true),depthMm:installNumber(i,'depthMm',0,2000),kg:installNumber(i,'kg',0,500),watts:installNumber(i,'watts',0,50000),...(i.modelRef===undefined?{}:{modelRef:equipmentRef(i.modelRef)})};})};});
  }
  function pullSettings(v){if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid pulling inputs.');return {kgM:installNumber(v,'kgM',.001,20),friction:installNumber(v,'friction',0,1),startN:installNumber(v,'startN',0,100000),limitN:installNumber(v,'limitN',1,100000),sidewallLimit:installNumber(v,'sidewallLimit',1,1000000)};}
  function trayDataWidth(t){return t.use==='power'||t.use==='shared'&&!t.dividerConfirmed?0:t.use==='shared'?t.dataWidthMm:t.widthMm;}
  function trayDataCapacity(t){return trayDataWidth(t)*t.depthMm;}
  function powerEnvelope(p,c){return p.type==='service'&&p.discipline==='Electrical containment'||p.type==='tray'&&c.trays.find(t=>t.id===p.id)?.use==='power';}
  function separationBlocked(t,prisms,c){if(c?.segregationMm===undefined)return false;if(!['data','shared'].includes(t.use))return true;const a=prisms.find(p=>p.id===t.id);return prisms.some(p=>p.floor===a.floor&&p.id!==a.id&&powerEnvelope(p,c)&&(prismOverlap(a,p)||prismDistance(a,p)*1000<c.segregationMm-1e-6));}

  function coordinationPrisms(plan,b){
    const f=floorGeometry(plan),byId=new Map(b.floors.map(v=>[v.id,v])),items=[];
    const add=(o,x,y,w,d,z1,z2,angle,type,loss=0)=>{const cs=Math.cos(angle),sn=Math.sin(angle),ex=(Math.abs(cs)*w+Math.abs(sn)*d)/2,ey=(Math.abs(sn)*w+Math.abs(cs)*d)/2;
      if(x-ex< -1e-6||y-ey< -1e-6||x+ex>f.width+1e-6||y+ey>f.depth+1e-6)throw Error(o.label+': rotated envelope exceeds the measured floor.');
      items.push({floor:o.floor,id:o.id,label:o.label,type,discipline:o.kind||'Cable tray',x,y,w,d,cs,sn,z1,z2,loss});};
    for(const o of b.coordination?.solids||[]){const z=byId.get(o.floor).elevation+o.base;add(o,o.x,o.y,o.length,o.width,z,z+o.height,o.angle*Math.PI/180,'service',o.rfLoss);}
    for(const o of b.coordination?.trays||[]){const z=byId.get(o.floor).elevation+o.base;add(o,(o.x1+o.x2)/2,(o.y1+o.y2)/2,Math.hypot(o.x2-o.x1,o.y2-o.y1),o.widthMm/1000,z,z+o.depthMm/1000,Math.atan2(o.y2-o.y1,o.x2-o.x1),'tray');}
    return items;
  }
  // Strict intersection of two upright oriented rectangular prisms using the
  // four separating axes in XY and the vertical interval. Touching faces are
  // not hard clashes. The review point is the midpoint of the overlap of their
  // bounding centres, not a computed mesh intersection centroid.
  function prismOverlap(a,b){
    if(Math.min(a.z2,b.z2)-Math.max(a.z1,b.z1)<=1e-7)return false;
    const axes=[[a.cs,a.sn],[-a.sn,a.cs],[b.cs,b.sn],[-b.sn,b.cs]],r=(s,x,y)=>(Math.abs(s.cs*x+s.sn*y)*s.w+Math.abs(-s.sn*x+s.cs*y)*s.d)/2;
    return axes.every(([x,y])=>r(a,x,y)+r(b,x,y)-Math.abs((a.x-b.x)*x+(a.y-b.y)*y)>1e-7);
  }
  // Exact Euclidean surface distance for upright rectangular prisms: the
  // Cartesian product of a convex XY rectangle and its vertical interval.
  // The XY separation is the minimum vertex-to-edge distance when disjoint.
  function prismDistance(a,b){
    const axes=[[a.cs,a.sn],[-a.sn,a.cs],[b.cs,b.sn],[-b.sn,b.cs]],r=(s,x,y)=>(Math.abs(s.cs*x+s.sn*y)*s.w+Math.abs(-s.sn*x+s.cs*y)*s.d)/2;
    const xyOverlap=axes.every(([x,y])=>Math.abs((a.x-b.x)*x+(a.y-b.y)*y)<=r(a,x,y)+r(b,x,y)+1e-9);
    const pts=o=>[[-1,-1],[1,-1],[1,1],[-1,1]].map(([u,v])=>({x:o.x+u*o.w/2*o.cs-v*o.d/2*o.sn,y:o.y+u*o.w/2*o.sn+v*o.d/2*o.cs}));
    let xy=0;
    if(!xyOverlap){xy=Infinity;const au=pts(a),bu=pts(b);const distanceTo=(p,x,y)=>{const dx=y.x-x.x,dy=y.y-x.y,t=Math.max(0,Math.min(1,((p.x-x.x)*dx+(p.y-x.y)*dy)/(dx*dx+dy*dy||1)));return Math.hypot(p.x-x.x-t*dx,p.y-x.y-t*dy);};
      for(const [from,to] of [[au,bu],[bu,au]])for(const p of from)for(let i=0;i<4;i++)xy=Math.min(xy,distanceTo(p,to[i],to[(i+1)%4]));}
    return Math.hypot(xy,Math.max(0,a.z1-b.z2,b.z1-a.z2));
  }
  function cableSpec(link){return {diameterMm:link.diameterMm??(link.style==='Fibre'?6:7),bendMm:link.bendMm??(link.style==='Fibre'?60:28),count:link.count??1,assumed:link.diameterMm===undefined||link.bendMm===undefined};}
  // Circular-arc tangent geometry: the requested radius at each turn consumes
  // R*tan(turn/2) from BOTH straight segments. Adjacent bends share a segment.
  // This is a feasibility upper bound, not a guarantee of actual tray fittings.
  function bendReview(path,radiusMm){
    const pts=path.filter((p,i)=>!i||Math.hypot(p.x-path[i-1].x,p.y-path[i-1].y,p.z-path[i-1].z)>1e-7),len=pts.slice(1).map((p,i)=>Math.hypot(p.x-pts[i].x,p.y-pts[i].y,p.z-pts[i].z)),need=pts.map(()=>0),bends=[];
    for(let i=1;i<pts.length-1;i++){const a=pts[i-1],b=pts[i],c=pts[i+1],u=[b.x-a.x,b.y-a.y,b.z-a.z],v=[c.x-b.x,c.y-b.y,c.z-b.z],angle=Math.acos(Math.max(-1,Math.min(1,u.reduce((n,x,j)=>n+x*v[j],0)/(len[i-1]*len[i]))));
      if(angle<1e-6)continue;need[i]=radiusMm/1000*Math.tan(angle/2);bends.push({index:i,angle:angle*180/Math.PI,requiredMm:radiusMm,availableMm:1000*Math.min(len[i-1],len[i])/Math.tan(angle/2)});}
    const failed=[];for(let i=0;i<len.length;i++)if(need[i]+need[i+1]>len[i]+1e-7)failed.push(i);
    return {bends,failed,feasible:!failed.length};
  }
  function coordinationAnalysis(plan,value,paths){
    const b=buildingSettings(value),prisms=coordinationPrisms(plan,b),all=buildingSolids(plan,b),routes=paths??buildingRoutes(plan,value).routes,byRoute=new Map(routes.map(r=>[r.id,r])),byLink=new Map(b.links.map(l=>[l.id,l])),findings=[];
    const clearanceMm=b.coordination?.clearanceMm??0,seen=new Map();
    const compare=(a,c,explicit)=>{
      if(a.id===c.id&&a.floor===c.floor)return;
      const hard=prismOverlap(a,c),gap=hard?0:clearanceMm?prismDistance(a,c):Infinity;
      if(!hard&&gap*1000>=clearanceMm-1e-6)return;
      const kind=hard?(explicit?'Service / containment overlap':'Solid coordination overlap'):'Clearance shortfall',key=a.floor+'/'+a.id+'/'+c.floor+'/'+c.id,prior=seen.get(key);
      // A wall may be split at openings. Keep one worst finding per object pair.
      if(prior&&(prior.hard||!hard&&prior.clearanceMm<=gap*1000))return;
      const row={floor:a.floor,route:a.id,label:a.label,object:c.label,kind,hard,...(!hard?{clearanceMm:gap*1000,requiredMm:clearanceMm}:{}),point:{x:(a.x+c.x)/2,y:(a.y+c.y)/2,z:(Math.max(a.z1,c.z1)+Math.min(a.z2,c.z2))/2}};
      seen.set(key,row);
    };
    for(const a of prisms)for(const c of all)if(c.type!=='service')compare(a,c,false);
    for(let i=0;i<prisms.length;i++)for(let j=0;j<i;j++)compare(prisms[i],prisms[j],true);
    findings.push(...[...seen.values()].sort((a,b)=>Number(b.hard)-Number(a.hard)||(a.clearanceMm??0)-(b.clearanceMm??0)));
    const bends=b.links.map(l=>{const r=byRoute.get(l.id),spec=cableSpec(l);return {id:l.id,label:r?.from?r.from+' → '+r.to:l.id,...spec,...(r?.path?bendReview(r.path,spec.bendMm):{unresolved:true})};});
    const trays=(b.coordination?.trays||[]).map(o=>{const p=prisms.find(s=>s.id===o.id),automatic=routes.filter(r=>r.path&&r.trayIds?.includes(o.id)).map(r=>r.id),assigned=[...new Set([...o.links,...automatic])].map(id=>{const spec=cableSpec(byLink.get(id)),r=byRoute.get(id);let inside=0;
      if(r?.path)for(let i=1;i<r.path.length;i++){const a=r.path[i-1],c=r.path[i],hit=segmentSolid(a,c,p,0,true);if(hit)inside+=(hit.end-hit.t)*Math.hypot(a.x-c.x,a.y-c.y,a.z-c.z);}
      return {id,...spec,area:Math.PI*spec.diameterMm**2/4*spec.count,inside,unresolved:!r?.path,automatic:automatic.includes(id)};});
      const area=assigned.reduce((n,l)=>n+l.area,0),capacity=trayDataCapacity(o),fill=capacity?100*area/capacity:0;return {id:o.id,label:o.label,floor:o.floor,assigned,area,capacity,fill,limit:o.fillLimit,over:!capacity?area>0:fill>o.fillLimit+1e-7,...(o.use?{use:o.use}:{}),dataEligible:capacity>0};});
    return {solids:prisms.length,findings:findings.slice(0,200),total:findings.length,hard:findings.filter(v=>v.hard).length,clearance:findings.filter(v=>!v.hard).length,clearanceMm,bends,trays};
  }
  function suggestTrayAssignments(plan,value,paths){
    const b=buildingSettings(value),routes=paths??buildingRoutes(plan,value).routes,prisms=coordinationPrisms(plan,b),byLink=new Map(b.links.map(l=>[l.id,l])),trays=b.coordination?.trays||[];
    if(!Array.isArray(routes)||routes.length>100||routes.some(r=>r.path&&(!Array.isArray(r.path)||r.path.length>300||r.path.some(p=>![p.x,p.y,p.z].every(Number.isFinite)))))throw Error('Too much or invalid 3D route geometry to review.');
    const proposals=[],unresolved=[],capacity=new Map(trays.map(t=>[t.id,[...new Set([...t.links,...routes.filter(r=>r.path&&r.trayIds?.includes(t.id)).map(r=>r.id)])].reduce((sum,id)=>{const spec=cableSpec(byLink.get(id));return sum+Math.PI*spec.diameterMm**2/4*spec.count;},0)]));
    for(const l of b.links){const route=routes.find(r=>r.id===l.id),spec=cableSpec(l),area=Math.PI*spec.diameterMm**2/4*spec.count;if(!route?.path){unresolved.push(l.id);continue;}if(l.routeMode==='tray')continue;
      for(const t of trays){if(t.links.includes(l.id)||!trayDataCapacity(t)||separationBlocked(t,prisms,b.coordination))continue;
        const p=prisms.find(p=>p.id===t.id&&p.type==='tray');let inside=0;
        for(let i=1;i<route.path.length;i++){const a=route.path[i-1],c=route.path[i],length=Math.hypot(a.x-c.x,a.y-c.y,a.z-c.z);if(length<1e-7)continue;
          // Only longitudinal, near-horizontal sections count; a cross-over
          // or perpendicular tray crossing does not imply containment.
          if(Math.abs(c.z-a.z)>1e-5||Math.abs((c.x-a.x)*p.cs+(c.y-a.y)*p.sn)/length<.995)continue;
          const hit=segmentSolid(a,c,p,0,true);if(hit)inside+=(hit.end-hit.t)*length;}
        if(inside<.1)continue;
        const old=capacity.get(t.id),fill=100*(old+area)/trayDataCapacity(t),diameterFits=spec.diameterMm<=Math.min(trayDataWidth(t),t.depthMm),fits=diameterFits&&fill<=t.fillLimit+1e-7;
        if(fits)capacity.set(t.id,old+area);
        proposals.push({trayId:t.id,tray:t.label,linkId:l.id,link:route.from+' → '+route.to,inside,fill,limit:t.fillLimit,fits,diameterFits,assumed:spec.assumed});
      }}
    return {proposals,unresolved};
  }
  function buildingSettings(value){
    if(!value||typeof value!=='object'||Array.isArray(value)||!Array.isArray(value.floors)||!Array.isArray(value.risers)||!Array.isArray(value.links)||value.floors.length>buildingLimits.floors||value.risers.length>buildingLimits.risers||value.links.length>buildingLimits.links)throw Error('Invalid building routing data.');
    const ids=new Set(),textOK=t=>typeof t==='string'&&t.trim()&&t.length<=70;
    const floors=value.floors.map(v=>{
      if(!v||!idOK(v.id)||ids.has(v.id)||!textOK(v.label)||!Number.isFinite(v.elevation)||v.elevation< -30||v.elevation>150||!v.drawing||v.drawing.building!==undefined||v.drawing.scaled!==true||v.drawing.icons?.length||v.drawing.nodes?.length>60||v.drawing.shapes?.length>180)throw Error('Invalid saved floor snapshot.');
      const drawing=validateDiagrams({logical:{nodes:[],links:[]},physical:{nodes:[],links:[]},visual:v.drawing}).visual;
      drawing.shapes=drawing.shapes||[];
      if(drawing.nodes.some(n=>n.iconId))throw Error('Building snapshots use standard device symbols.');
      drawing.engineering=engineeringSettings({...drawing.engineering,routing:true,route3d:true,heatmap:false});
      const slabThickness=v.slabThickness??.2,slabLoss=v.slabLoss??18;
      if(!Number.isFinite(slabThickness)||slabThickness<.05||slabThickness>2||!Number.isFinite(slabLoss)||slabLoss<0||slabLoss>80)throw Error('Invalid slab thickness or attenuation.');
      ids.add(v.id);return {id:v.id,label:v.label,elevation:v.elevation,slabThickness,slabLoss,drawing};
    }).sort((a,b)=>a.elevation-b.elevation||a.id.localeCompare(b.id));
    for(let i=1;i<floors.length;i++)if(floors[i].elevation<floors[i-1].elevation+floors[i-1].drawing.engineering.ceilingHeight+.05)throw Error('Floor elevations overlap the preceding ceiling; enter measured levels.');
    const byId=new Map(floors.map(f=>[f.id,f])),risers=value.risers.map(r=>{
      if(!r||!idOK(r.id)||ids.has(r.id)||!textOK(r.label)||!byId.has(r.from)||!byId.has(r.to)||r.from===r.to||![r.x,r.y].every(Number.isFinite)||r.x<0||r.y<0||r.x>30000||r.y>30000||r.approved!==true)throw Error('Invalid or unapproved vertical riser.');
      if(Math.abs(floors.findIndex(f=>f.id===r.from)-floors.findIndex(f=>f.id===r.to))!==1)throw Error('A riser must connect adjacent saved floors. Approve each storey transition separately.');
      ids.add(r.id);return {id:r.id,label:r.label,from:r.from,to:r.to,x:r.x,y:r.y,approved:true};
    });
    const endpoint=p=>{if(!p||!byId.has(p.floor)||!byId.get(p.floor).drawing.nodes.some(n=>n.id===p.node))throw Error('Unknown building route endpoint.');return {floor:p.floor,node:p.node};},seen=new Set();
    const links=value.links.map(l=>{if(!l||!idOK(l.id)||ids.has(l.id)||!['Cable','Fibre'].includes(l.style))throw Error('Invalid building cable.');const from=endpoint(l.from),to=endpoint(l.to),key=[from.floor+'/'+from.node,to.floor+'/'+to.node].sort().join('|');if(from.floor===to.floor||seen.has(key))throw Error('Select different floors and unique endpoint pairs.');seen.add(key);ids.add(l.id);const extra={};for(const [k,min,max] of [['diameterMm',1,100],['bendMm',1,2000],['count',1,1000]])if(l[k]!==undefined){if(!Number.isFinite(l[k])||l[k]<min||l[k]>max||k==='count'&&!Number.isInteger(l[k]))throw Error('Invalid cable specification.');extra[k]=l[k];}if(l.routeMode!==undefined){if(!['open','tray'].includes(l.routeMode))throw Error('Invalid cable route mode.');extra.routeMode=l.routeMode;}
      if(l.maxLeadM!==undefined){if(!Number.isFinite(l.maxLeadM)||l.maxLeadM<0||l.maxLeadM>30)throw Error('Maximum tray access lead must be between 0 and 30 m.');extra.maxLeadM=l.maxLeadM;}
      if(l.pull!==undefined)extra.pull=pullSettings(l.pull);return {id:l.id,from,to,style:l.style,...extra};});
    const rfReview=value.rfReview;if(rfReview!==undefined&&(!rfReview||!byId.has(rfReview.floor)||!['2.4','5','6'].includes(rfReview.band)||rfReview.method!==undefined&&!['direct','paths'].includes(rfReview.method)))throw Error('Invalid building RF review selection.');
    const coordination=value.coordination===undefined?undefined:coordinationSettings(value.coordination,byId,ids,new Set(links.map(l=>l.id)));
    const systems=value.systems===undefined?undefined:systemsSettings(value.systems,{floors,coordination},ids);
    return {floors,risers,links,...(coordination?{coordination}:{}),...(systems?{systems}:{}),...(rfReview?{rfReview:{floor:rfReview.floor,band:rfReview.band,...(rfReview.method?{method:rfReview.method}:{})}}:{})};
  }
  // Optional rack connectivity and power records. The saved building remains
  // the sole geometry source; identifiers refer only to its existing objects.
  function systemTargets(value){
    const rows=[];for(const r of value.coordination?.racks||[])for(const i of r.items)rows.push({key:'rack/'+r.id+'/'+i.id,label:r.label+' / '+i.label,kind:i.kind,rack:r.id,watts:i.watts,...(i.modelRef?{modelRef:i.modelRef}:{})});
    for(const f of value.floors)for(const n of f.drawing.nodes)if(!['Room','Rack','Client zone','Internet','Cloud'].includes(n.type))rows.push({key:'node/'+f.id+'/'+n.id,label:f.label+' / '+n.label,kind:n.type});
    return rows;
  }
  function profilePorts(p,target){
    const ports=[];for(let i=1;i<=p.copper;i++)ports.push('C'+i);for(let i=1;i<=p.fibre;i++)ports.push('F'+i);
    if(target?.kind==='Patch panel'){for(let i=1;i<=p.copper;i++)ports.push('B'+i);for(let i=1;i<=p.fibre;i++)ports.push('R'+i);}return ports;
  }
  const medium=port=>['C','B'].includes(port[0])?'copper':'fibre';
  function systemsSettings(v,building,ids){
    if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid rack systems data.');
    for(const [k,limit] of [['profiles',100],['connections',240],['feeds',24],['ups',12],['thermal',12]])if(!Array.isArray(v[k])||v[k].length>limit)throw Error('Invalid or excessive '+k+' records (maximum '+limit+').');
    const targets=new Map(systemTargets(building).map(t=>[t.key,t])),unique=new Set(),rackIds=new Set((building.coordination?.racks||[]).map(r=>r.id)),n=installNumber;
    const profiles=v.profiles.map(p=>{if(!p||!idOK(p.id)||ids.has(p.id)||!targets.has(p.target)||unique.has(p.target))throw Error('Select a distinct existing equipment or floor device for the port profile.');ids.add(p.id);unique.add(p.target);
      const copper=n(p,'copper',0,96,true),fibre=n(p,'fibre',0,48,true),poePorts=n(p,'poePorts',0,copper,true),portW=n(p,'portW',0,150),budgetW=n(p,'budgetW',0,20000),efficiency=n(p,'efficiency',1,100),demandW=n(p,'demandW',0,150),inputPort=n(p,'inputPort',0,copper,true);
      if(!copper&&!fibre||poePorts&&(!portW||!budgetW)||demandW&&(!inputPort||poePorts)||!demandW&&inputPort||targets.get(p.target).kind==='Patch panel'&&(poePorts||demandW))throw Error('Invalid port, PSE or PD configuration. Patch panels are passive; enter one PD input or PSE ports.');
      return {id:p.id,target:p.target,copper,fibre,poePorts,portW,budgetW,efficiency,demandW,inputPort};});
    const profileMap=new Map(profiles.map(p=>[p.id,p])),occupied=new Set(),endpoint=e=>{const p=profileMap.get(e?.profile);if(!p||typeof e.port!=='string'||!profilePorts(p,targets.get(p.target)).includes(e.port))throw Error('A connection references a missing equipment port.');const key=e.profile+'/'+e.port;if(occupied.has(key))throw Error('A physical port already has a connection.');occupied.add(key);return {profile:e.profile,port:e.port};};
    const connections=v.connections.map(c=>{installId(c,ids);const from=endpoint(c.from),to=endpoint(c.to);if(from.profile===to.profile||medium(from.port)!==medium(to.port))throw Error('Connect compatible copper or fibre ports on distinct devices.');return {id:c.id,label:c.label,from,to,lengthM:n(c,'lengthM',0,30000)};});
    unique.clear();const allocated=new Set(),feeds=v.feeds.map(f=>{installId(f,ids);const pdu=targets.get(f.pdu),ups=f.ups?targets.get(f.ups):null;if(pdu?.kind!=='PDU'||!pdu.rack||unique.has(f.pdu)||f.ups&&(ups?.kind!=='UPS'||ups.rack!==pdu.rack))throw Error('Select a distinct rack PDU and optional UPS in the same rack.');unique.add(f.pdu);
      if(!Array.isArray(f.devices)||f.devices.length>60||f.devices.some(k=>{const t=targets.get(k);if(!t||t.rack!==pdu.rack||['PDU','UPS'].includes(t.kind)||allocated.has(k))return true;allocated.add(k);return false;}))throw Error('Assign distinct equipment in the PDU rack to one feed only.');
      return {id:f.id,label:f.label,pdu:f.pdu,ups:f.ups||'',devices:[...f.devices],volts:n(f,'volts',1,1000),maxA:n(f,'maxA',.1,1000),maxW:n(f,'maxW',1,100000),maxVA:n(f,'maxVA',1,100000),pf:n(f,'pf',.1,1),reservePct:n(f,'reservePct',0,100)};});
    unique.clear();const ups=v.ups.map(u=>{if(targets.get(u?.target)?.kind!=='UPS'||!targets.get(u.target).rack||unique.has(u.target))throw Error('Select a distinct rack UPS.');unique.add(u.target);return {target:u.target,ratedW:n(u,'ratedW',1,100000),ratedVA:n(u,'ratedVA',1,100000),usableWh:n(u,'usableWh',1,1000000),efficiency:n(u,'efficiency',1,100),targetMin:n(u,'targetMin',1,1440)};});
    unique.clear();const thermal=v.thermal.map(t=>{if(!rackIds.has(t?.rack)||unique.has(t.rack))throw Error('Select a distinct rack for thermal analysis.');unique.add(t.rack);const ambientC=n(t,'ambientC',-10,60),maxOutletC=n(t,'maxOutletC',-9,90);if(maxOutletC<=ambientC)throw Error('Outlet temperature limit must exceed inlet temperature.');return {rack:t.rack,ambientC,maxOutletC,airflowM3h:n(t,'airflowM3h',1,100000),coolingW:n(t,'coolingW',1,100000),reservePct:n(t,'reservePct',0,100)};});
    const redundancy=v.redundancy===undefined?undefined:(()=>{if(!Array.isArray(v.redundancy)||v.redundancy.length>120)throw Error('Invalid redundant power records (maximum 120).');const fm=new Map(feeds.map(f=>[f.id,f]));unique.clear();return v.redundancy.map(r=>{const a=fm.get(r?.primary),b=fm.get(r?.secondary),t=targets.get(r?.target);if(!a||!b||a===b||!t?.rack||!a.devices.includes(r.target)||targets.get(b.pdu).rack!==t.rack||unique.has(r.target)||typeof r.independent!=='boolean')throw Error('Select one existing primary assignment and a distinct same-rack secondary feed per device.');unique.add(r.target);return {target:r.target,primary:r.primary,secondary:r.secondary,primaryPct:n(r,'primaryPct',0,100),independent:r.independent};});})();
    const pathReviews=v.pathReviews===undefined?undefined:validatePathReviews(v.pathReviews,profileMap,targets,ids);
    const networkPlan=v.networkPlan===undefined?undefined:root.SriRangaNetworkPlanner.validate(v.networkPlan,profiles,connections,[...targets.values()]);
    return {profiles,connections,feeds,ups,thermal,...(networkPlan===undefined?{}:{networkPlan}),...(redundancy===undefined?{}:{redundancy}),...(pathReviews===undefined?{}:{pathReviews})};
  }
  // On explicit parent deletion or type change, remove orphaned dependent
  // records. Import and new saves still use strict validation, never pruning.
  function pruneSystems(b){
    if(!b.systems)return;const s=b.systems,t=new Map(systemTargets(b).map(t=>[t.key,t])),racks=new Set((b.coordination?.racks||[]).map(r=>r.id));
    s.profiles=s.profiles.filter(p=>t.has(p.target)&&!(t.get(p.target).kind==='Patch panel'&&(p.poePorts||p.demandW)));
    const profiles=new Map(s.profiles.map(p=>[p.id,p]));s.connections=s.connections.filter(c=>[c.from,c.to].every(e=>profiles.has(e.profile)&&profilePorts(profiles.get(e.profile),t.get(profiles.get(e.profile).target)).includes(e.port)));
    if(s.networkPlan)s.networkPlan=root.SriRangaNetworkPlanner.prune(s.networkPlan,s.profiles,s.connections,[...t.values()]);
    if(s.pathReviews)s.pathReviews=s.pathReviews.filter(o=>[o.from,o.to].every(id=>profiles.has(id)&&t.get(profiles.get(id).target).kind!=='Patch panel')).map(o=>({...o,transit:o.transit.filter(id=>profiles.has(id)&&forwardingKinds.includes(t.get(profiles.get(id).target).kind))}));
    s.feeds=s.feeds.filter(f=>t.get(f.pdu)?.kind==='PDU').map(f=>({...f,ups:t.get(f.ups)?.kind==='UPS'&&t.get(f.ups).rack===t.get(f.pdu).rack?f.ups:'',devices:f.devices.filter(k=>t.get(k)?.rack===t.get(f.pdu).rack&&!['UPS','PDU'].includes(t.get(k)?.kind))}));
    s.ups=s.ups.filter(u=>t.get(u.target)?.kind==='UPS');s.thermal=s.thermal.filter(o=>racks.has(o.rack));if(s.redundancy){const fm=new Map(s.feeds.map(f=>[f.id,f]));s.redundancy=s.redundancy.filter(r=>fm.get(r.primary)?.devices.includes(r.target)&&fm.has(r.secondary)&&t.get(fm.get(r.secondary).pdu)?.rack===t.get(r.target)?.rack);}
  }
  function rackSystemsReview(value){
    const b=buildingSettings(value),s=b.systems||{profiles:[],connections:[],feeds:[],ups:[],thermal:[]},targets=new Map(systemTargets(b).map(t=>[t.key,t])),profiles=new Map(s.profiles.map(p=>[p.id,p])),peer=new Map(),key=e=>e.profile+'/'+e.port,
      portLabel=e=>targets.get(profiles.get(e.profile).target).label+' / '+e.port;
    for(const c of s.connections){peer.set(key(c.from),c.to);peer.set(key(c.to),c.from);}
    const sources=s.profiles.filter(p=>p.poePorts).map(p=>({id:p.id,target:p.target,label:targets.get(p.target).label,ports:p.poePorts,used:0,requestedW:0,portW:p.portW,budgetW:p.budgetW,extraACW:0,efficiency:p.efficiency,issues:[]}));
    const sourceMap=new Map(sources.map(p=>[p.id,p])),demands=[];
    for(const p of s.profiles.filter(p=>p.demandW)){const start={profile:p.id,port:'C'+p.inputPort},row={id:p.id,target:p.target,label:targets.get(p.target).label,demandW:p.demandW,path:[portLabel(start)],issues:[],source:null};demands.push(row);
      let at=start,seen=new Set(),found=null;
      while(at){const k=key(at);if(seen.has(k)){row.issues.push('Passive patch loop detected.');break;}seen.add(k);const next=peer.get(k);if(!next){row.issues.push('Unconnected port in PoE path.');break;}row.path.push(portLabel(next));
        const q=profiles.get(next.profile),t=targets.get(q.target);if(t.kind==='Patch panel'){const map={C:'B',B:'C',F:'R',R:'F'};at={profile:next.profile,port:map[next.port[0]]+next.port.slice(1)};row.path.push(portLabel(at));continue;}
        if(next.port[0]==='C'&&+next.port.slice(1)<=q.poePorts){found={q,next};break;}row.issues.push('Path ends at a port without configured PSE output.');break;
      }
      if(!found)continue;const source=sourceMap.get(found.q.id);row.source=source.id;row.sourcePort=found.next.port;source.used++;source.requestedW+=row.demandW;
      if(row.demandW>source.portW){row.issues.push('Requested PSE output exceeds entered per-port limit.');source.issues.push(found.next.port+' exceeds entered port limit.');}
    }
    for(const o of sources){o.extraACW=o.requestedW/(o.efficiency/100);if(o.requestedW>o.budgetW)o.issues.push('Total requested PoE output exceeds entered switch budget.');}
    for(const d of demands){const o=sourceMap.get(d.source);if(o&&o.requestedW>o.budgetW)d.issues.push('Source PoE budget exceeded.');}
    const extra=new Map(sources.map(o=>[o.target,o.extraACW])),watts=k=>(targets.get(k)?.watts||0)+(extra.get(k)||0);
    const power=powerScenarios(s,targets,watts),feeds=s.feeds.map(f=>{const pdu=targets.get(f.pdu),{loadW,plannedW,va,currentA}=power.normal.feeds.find(o=>o.id===f.id),issues=[],devices=f.devices.concat((s.redundancy||[]).filter(r=>r.secondary===f.id).map(r=>r.target));
      if(plannedW>f.maxW)issues.push('Planned watts exceed entered PDU limit.');if(va>f.maxVA)issues.push('Planned VA exceed entered PDU limit.');if(currentA>f.maxA)issues.push('Planned current exceeds entered PDU limit.');
      for(const k of devices){const p=s.profiles.find(p=>p.target===k);if(p?.demandW&&targets.get(k).watts)issues.push(targets.get(k).label+': verify non-PoE AC load is not double counted.');}
      if(demands.some(d=>!d.source)||devices.some(k=>sources.some(o=>o.target===k&&o.issues.length)))issues.push('PoE allocation has unresolved or over-budget requirements; power estimate is incomplete or not feasible.');
      if(devices.some(k=>['Switch','Router','Firewall','Server','Storage'].includes(targets.get(k).kind)&&!targets.get(k).watts&&!demands.some(d=>d.target===k&&d.source)))issues.push('One or more active equipment AC inputs are not verified.');
      const worstW=Math.max(plannedW,...power.scenarios.flatMap(o=>o.feeds.filter(v=>v.id===f.id).map(v=>v.plannedW)));if(power.scenarios.some(o=>o.feeds.some(v=>v.id===f.id&&v.over)))issues.push('Surviving feed overloaded in a single-feed outage.');return {...f,rack:pdu.rack,loadW,plannedW,va,currentA,worstW,issues};});
    const assigned=new Set(feeds.flatMap(f=>f.devices)),unassigned=[...targets.values()].filter(t=>t.rack&&!['PDU','UPS'].includes(t.kind)&&(!['Patch panel','Blank panel','Cable manager'].includes(t.kind)||t.watts>0)&&!assigned.has(t.key)).map(t=>({label:t.label,watts:watts(t.key)}));
    const ups=s.ups.map(u=>{const load=feeds.filter(f=>f.ups===u.target),w=load.reduce((n,f)=>n+f.plannedW,0),va=load.reduce((n,f)=>n+f.va,0),issues=[];
      if(!load.length)issues.push('No PDU feed assigned to this UPS.');if(w>u.ratedW||va>u.ratedVA)issues.push('Planned load exceeds entered UPS W or VA rating.');
      if(load.some(f=>f.issues.length))issues.push('Associated feed has unresolved limits or load review.');
      const runtimeMin=w>0&&w<=u.ratedW&&va<=u.ratedVA?u.usableWh*u.efficiency/100/w*60:null;if(runtimeMin!==null&&runtimeMin<u.targetMin)issues.push('Estimated runtime below entered target.');
      const cases=power.scenarios.flatMap(o=>o.ups.filter(v=>v.target===u.target)),worstW=Math.max(w,...cases.map(v=>v.loadW));if(cases.some(v=>v.over||v.short))issues.push('Surviving UPS overload or runtime shortfall in an outage.');return {...u,label:targets.get(u.target).label,loadW:w,loadVA:va,runtimeMin,worstW,issues};});
    const missingUps=feeds.filter(f=>f.ups&&!s.ups.some(u=>u.target===f.ups)).map(f=>f.label);
    const rackReviews=(b.coordination?.racks||[]).map(r=>{const keys=[...targets.values()].filter(t=>t.rack===r.id),baseW=keys.reduce((n,t)=>n+t.watts,0),localSources=sources.filter(o=>targets.get(o.target).rack===r.id),localDemand=demands.filter(d=>targets.get(d.target).rack===r.id&&d.source),poeAC=localSources.reduce((n,o)=>n+o.extraACW,0),poeOutput=localSources.reduce((n,o)=>n+o.requestedW,0),poeIn=localDemand.reduce((n,d)=>n+d.demandW,0),heatW=baseW+poeAC-poeOutput+poeIn,loadW=baseW+poeAC;
      const issues=[];if(loadW>r.maxW)issues.push('Configured AC estimate exceeds entered rack power budget.');if(localSources.some(o=>o.issues.length)||demands.some(d=>!d.source||targets.get(d.target).rack===r.id&&d.issues.length))issues.push('PoE path or budget review remains; heat may be incomplete.');if(keys.some(t=>['Switch','Router','Firewall','Server','Storage','UPS'].includes(t.kind)&&!t.watts&&!demands.some(d=>d.target===t.key&&d.source)))issues.push('One or more active equipment AC or UPS overhead inputs are not verified.');if(demands.some(d=>targets.get(d.target).rack===r.id&&targets.get(d.target).watts))issues.push('Verify PD watts are non-PoE AC load, not duplicate PoE output.');
      const cfg=s.thermal.find(t=>t.rack===r.id),plannedHeatW=cfg?heatW*(1+cfg.reservePct/100):null,outletC=cfg?cfg.ambientC+plannedHeatW/(1.2*1005*cfg.airflowM3h/3600):null;
      if(cfg){if(plannedHeatW>cfg.coolingW)issues.push('Planned heat exceeds entered sensible cooling allocation.');if(outletC>cfg.maxOutletC)issues.push('Screened outlet temperature exceeds entered limit.');}
      return {id:r.id,label:r.label,baseW,loadW,poeAC,poeOutput,poeIn,heatW,btuH:heatW*3.412141633,cfg,plannedHeatW,outletC,issues};});
    const connections=s.connections.map(c=>({...c,fromLabel:portLabel(c.from),toLabel:portLabel(c.to),medium:medium(c.from.port)}));
    return {profiles:s.profiles.map(p=>({...p,label:targets.get(p.target).label,kind:targets.get(p.target).kind,used:profilePorts(p,targets.get(p.target)).filter(port=>peer.has(key({profile:p.id,port}))).length,ports:profilePorts(p,targets.get(p.target)).length})),connections,sources,demands,feeds,unassigned,ups,missingUps,racks:rackReviews,power};
  }
  // Deterministic, explicit-target allocator. The preview is advisory; only the
  // normal project validator and history transaction may commit cable records.
  function suggestPortAllocation(value,options){
    const b=buildingSettings(value),s=b.systems;if(!s)throw Error('Add port profiles first.');
    const map=new Map(s.profiles.map(p=>[p.id,p])),targets=new Map(systemTargets(b).map(t=>[t.key,t])),source=map.get(options?.source),panel=options?.panel?map.get(options.panel):null,kind=options?.kind;
    if(!source||targets.get(source.target).kind==='Patch panel'||!['poe','copper','fibre'].includes(kind)||kind==='poe'&&!source.poePorts||options.panel&&(!panel||targets.get(panel.target).kind!=='Patch panel'||panel.id===source.id)||!Array.isArray(options.targets)||!options.targets.length||options.targets.length>100||new Set(options.targets).size!==options.targets.length||options.targets.some(id=>!map.has(id)||id===source.id||targets.get(map.get(id).target).kind==='Patch panel'))throw Error('Choose a valid source, optional passive panel and distinct destination profiles.');
    const used=new Set(s.connections.flatMap(c=>[c.from,c.to].map(e=>e.profile+'/'+e.port))),free=(p,port)=>!used.has(p.id+'/'+port),occupy=(p,port)=>used.add(p.id+'/'+port),pfx=kind==='fibre'?'F':'C',rear=pfx==='F'?'R':'B',num=p=>pfx==='F'?p.fibre:p.copper,range=(from,to)=>Array.from({length:Math.max(0,to-from+1)},(_,i)=>from+i);
    const review=rackSystemsReview(b),existing=review.sources.find(o=>o.id===source.id),rows=[],links=[];let budget=existing?Math.max(0,existing.budgetW-existing.requestedW):0;
    const requested=options.targets.map(id=>map.get(id)).sort((a,c)=>(kind==='poe'?c.demandW-a.demandW:0)||(a.id<c.id?-1:a.id>c.id?1:0));
    for(const dst of requested){
      const label=targets.get(dst.target).label,entry={target:dst.id,label,links:[],reason:''};rows.push(entry);
      const fail=reason=>{entry.reason=reason;};
      if(kind==='poe'&&(!dst.demandW||!dst.inputPort)){fail('No configured PD input or request.');continue;}
      if(kind==='poe'&&(dst.demandW>source.portW||dst.demandW>budget)){fail('Insufficient entered per-port or remaining PoE budget.');continue;}
      const dPorts=kind==='poe'?[dst.inputPort]:range(1,num(dst)).filter(i=>pfx==='F'||i!==dst.inputPort&&i>dst.poePorts),dp=dPorts.find(i=>free(dst,pfx+i));
      const sp=(kind==='poe'?range(1,source.poePorts):range(pfx==='C'?source.poePorts+1:1,num(source))).find(i=>free(source,pfx+i)&&(pfx!=='C'||kind==='poe'||i!==source.inputPort));
      const pp=panel?range(1,num(panel)).find(i=>free(panel,pfx+i)&&free(panel,rear+i)):undefined;
      if(dp===undefined){fail('No eligible free destination port.');continue;}
      if(sp===undefined){fail('No eligible free source port.');continue;}
      if(panel&&pp===undefined){fail('No free paired front/rear panel ports.');continue;}
      if(s.connections.length+links.length+(panel?2:1)>240){fail('Connection record limit reached.');continue;}
      const link=(a,ap,c,cp)=>{occupy(a,ap);occupy(c,cp);const item={from:{profile:a.id,port:ap},to:{profile:c.id,port:cp},label:'Suggested '+a.id.slice(0,24)+' '+ap+' – '+c.id.slice(0,24)+' '+cp,lengthM:0};entry.links.push(item);links.push(item);};
      if(panel){link(source,pfx+sp,panel,pfx+pp);link(panel,rear+pp,dst,pfx+dp);}else link(source,pfx+sp,dst,pfx+dp);
      if(kind==='poe')budget-=dst.demandW;
    }
    return {rows,links,remainingW:kind==='poe'?budget:null};
  }
  // Single PDU and upstream UPS outage screens. Normal A/B sharing is explicit,
  // but a surviving feed takes 100% of the entered equipment demand.
  function powerScenarios(s,targets,watts){
    const pairs=s.redundancy||[],pairMap=new Map(pairs.map(p=>[p.target,p])),feedMap=new Map(s.feeds.map(f=>[f.id,f])),upsMap=new Map(s.ups.map(u=>[u.target,u]));
    const primary=s.feeds.flatMap(f=>f.devices.map(target=>({target,primary:f.id,pair:pairMap.get(target)})));
    const calc=(failed,kind)=>{
      const active=f=>kind==='pdu'?f.id!==failed:kind==='ups'?f.ups!==failed:true,
        totals=new Map(s.feeds.filter(active).map(f=>[f.id,watts(f.pdu)])),lost=[];
      const put=(id,w)=>totals.set(id,totals.get(id)+w);
      for(const row of primary){const a=totals.has(row.primary),b=row.pair&&totals.has(row.pair.secondary),w=watts(row.target);
        if(a&&b){put(row.primary,w*row.pair.primaryPct/100);put(row.pair.secondary,w*(1-row.pair.primaryPct/100));}
        else if(a)put(row.primary,w);else if(b)put(row.pair.secondary,w);else lost.push(row.target);
      }
      const feeds=s.feeds.filter(active).map(f=>{const loadW=totals.get(f.id),plannedW=loadW*(1+f.reservePct/100),va=plannedW/f.pf,currentA=va/f.volts;return {id:f.id,label:f.label,loadW,plannedW,va,currentA,over:plannedW>f.maxW||va>f.maxVA||currentA>f.maxA};});
      const upsIds=[...new Set(s.feeds.filter(active).map(f=>f.ups).filter(Boolean))];
      const ups=upsIds.map(target=>{const members=feeds.filter(f=>feedMap.get(f.id).ups===target),loadW=members.reduce((n,f)=>n+f.plannedW,0),loadVA=members.reduce((n,f)=>n+f.va,0),u=upsMap.get(target),over=!!u&&(loadW>u.ratedW||loadVA>u.ratedVA),runtimeMin=u&&loadW>0&&!over?u.usableWh*u.efficiency/100/loadW*60:null;return {target,label:targets.get(target).label,loadW,loadVA,over,unrated:!u,runtimeMin,short:runtimeMin!==null&&runtimeMin<u.targetMin};});
      return {kind,failed,label:kind==='pdu'?feedMap.get(failed).label:kind==='ups'?targets.get(failed).label:'Normal',feeds,ups,lost,lostLabels:lost.map(k=>targets.get(k).label)};
    };
    const normal=calc('','normal'),scenarios=pairs.length?[...s.feeds.map(f=>calc(f.id,'pdu')),...new Set(s.feeds.map(f=>f.ups).filter(Boolean))].map(x=>typeof x==='string'?calc(x,'ups'):x):[];
    const records=pairs.map(p=>{const a=feedMap.get(p.primary),b=feedMap.get(p.secondary),issues=[];if(!p.independent)issues.push('Independent upstream circuits and dual-PSU capability not confirmed.');if(a.ups&&a.ups===b.ups)issues.push('Both feeds share an upstream UPS (common failure point).');if(!watts(p.target))issues.push('Equipment input watts not verified.');return {...p,label:targets.get(p.target).label,primaryLabel:a.label,secondaryLabel:b.label,issues};});
    return {normal,scenarios,records};
  }
  function modelObjects(plan,b){
    const f=floorGeometry(plan),out=[];
    for(const floor of b.floors)for(const n of floor.drawing.nodes)out.push({key:'node/'+floor.id+'/'+n.id,label:n.label,kind:n.type,floor:floor.id,x:(n.x-f.x)/f.scale,y:(n.y-f.y)/f.scale,z:n.mountHeight??floor.drawing.engineering.deviceHeight,offsetZ:0,angle:0,rotate:false});
    for(const o of b.coordination?.solids||[])out.push({key:'solid/'+o.id,label:o.label,kind:o.kind,floor:o.floor,x:o.x,y:o.y,z:o.base,offsetZ:o.height/2,angle:o.angle,rotate:true});
    for(const o of b.coordination?.trays||[])out.push({key:'tray/'+o.id,label:o.label,kind:'Cable tray',floor:o.floor,x:(o.x1+o.x2)/2,y:(o.y1+o.y2)/2,z:o.base,offsetZ:o.depthMm/2000,angle:Math.atan2(o.y2-o.y1,o.x2-o.x1)*180/Math.PI,rotate:true});
    return out;
  }
  function moveModelObject(plan,value,key,position){
    const b=buildingSettings(value),f=floorGeometry(plan),o=modelObjects(plan,b).find(o=>o.key===key);if(!o||!position||![position.x,position.y,position.z,position.angle].every(Number.isFinite)||position.x<0||position.x>f.width||position.y<0||position.y>f.depth||position.z<0||position.angle< -180||position.angle>180)throw Error('Enter a valid position within the measured floor and rotation ±180°.');
    const floor=b.floors.find(v=>v.id===o.floor);if(position.z>floor.drawing.engineering.ceilingHeight)throw Error('Position exceeds the saved storey ceiling.');
    const [kind,id,node]=key.split('/');
    if(kind==='node'){const n=floor.drawing.nodes.find(n=>n.id===node);n.x=f.x+position.x*f.scale;n.y=f.y+position.y*f.scale;n.mountHeight=position.z;}
    else if(kind==='solid'){const t=b.coordination.solids.find(t=>t.id===id);Object.assign(t,{x:position.x,y:position.y,base:position.z,angle:position.angle});}
    else{const t=b.coordination.trays.find(t=>t.id===id),half=Math.hypot(t.x2-t.x1,t.y2-t.y1)/2,angle=position.angle*Math.PI/180,dx=half*Math.cos(angle),dy=half*Math.sin(angle);Object.assign(t,{x1:position.x-dx,y1:position.y-dy,x2:position.x+dx,y2:position.y+dy,base:position.z});}
    const result=buildingSettings(b);coordinationPrisms(plan,result);return result;
  }
  // Fittings are parametric same-level junctions, not arbitrary native CAD
  // solids. Derive tangent centreline arcs from measured tray endpoints.
  function fittingJunction(tables){
    if(!tables.length||tables.some(t=>t.floor!==tables[0].floor))return null;
    const ends=t=>[{x:t.x1,y:t.y1,z:t.base+t.depthMm/2000},{x:t.x2,y:t.y2,z:t.base+t.depthMm/2000}],same=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<1e-6;
    const p=ends(tables[0]).find(p=>tables.every(t=>ends(t).some(q=>same(p,q))));if(!p)return null;
    return {point:{...p,floor:tables[0].floor},arms:tables.map(t=>{const q=ends(t).find(q=>!same(p,q)),length=Math.hypot(q.x-p.x,q.y-p.y);return {id:t.id,length,u:{x:(q.x-p.x)/length,y:(q.y-p.y)/length},width:t.widthMm,depth:t.depthMm};})};
  }
  function fittingPair(p,a,b,radius,length){
    const phi=Math.acos(Math.max(-1,Math.min(1,a.u.x*b.u.x+a.u.y*b.u.y))),turn=Math.PI-phi;
    if(phi<1e-5)return {turn:180,tangent:Infinity,path:[]};
    const at=(arm,t)=>({...p,x:p.x+arm.u.x*t,y:p.y+arm.u.y*t});
    if(turn<1e-5)return {turn:0,tangent:length/2,path:[at(a,length/2),at(b,length/2)]};
    const t=radius/Math.tan(phi/2),norm=Math.hypot(a.u.x+b.u.x,a.u.y+b.u.y),c={x:p.x+(a.u.x+b.u.x)/norm*radius/Math.sin(phi/2),y:p.y+(a.u.y+b.u.y)/norm*radius/Math.sin(phi/2)};
    const A=at(a,t),B=at(b,t),start=Math.atan2(A.y-c.y,A.x-c.x),end=Math.atan2(B.y-c.y,B.x-c.x),delta=Math.atan2(Math.sin(end-start),Math.cos(end-start));
    return {turn:turn*180/Math.PI,tangent:t,path:Array.from({length:17},(_,i)=>({...p,x:c.x+radius*Math.cos(start+delta*i/16),y:c.y+radius*Math.sin(start+delta*i/16)}))};
  }
  function fittingReview(plan,value,paths){
    const b=buildingSettings(value),trays=b.coordination?.trays||[],saved=b.coordination?.fittings||[],f=floorGeometry(plan),floorMap=new Map(b.floors.map(o=>[o.id,o])),solids=buildingSolids(plan,b),rows=[],used=new Map(),pairs=new Map();
    for(const o of saved){
      const tables=o.trays.map(id=>trays.find(t=>t.id===id)),j=fittingJunction(tables),row={...o,labels:tables.map(t=>t.label),issues:[],paths:[],pairs:[],valid:false};rows.push(row);
      if(!j){row.issues.push('Sections do not share a same-storey, same-elevation endpoint.');continue;}
      const {point,arms}=j;point.z+=floorMap.get(point.floor).elevation;row.point=point;const costs=new Map(),radius=o.radiusMm/1000,length=o.lengthMm/1000;
      for(let i=0;i<arms.length;i++)for(let k=i+1;k<arms.length;k++){
        const a=arms[i],c=arms[k],pair=fittingPair(point,a,c,radius,length),key=[a.id,c.id].sort().join('|');row.pairs.push({key,turn:pair.turn,tangentM:pair.tangent});if(!pairs.has(key))pairs.set(key,[]);pairs.get(key).push(row);
        if(!Number.isFinite(pair.tangent)){row.issues.push('Overlapping / reversed arms do not form a supported junction.');continue;}
        if(o.kind==='Elbow'&&pair.turn<.01||['Coupler','Reducer'].includes(o.kind)&&pair.turn>=.01)row.issues.push('Tray angle does not match fitting type.');
        if(o.kind==='Coupler'&&(a.width!==c.width||a.depth!==c.depth))row.issues.push('Use a reducer for unequal straight sections.');
        if(o.kind==='Reducer'&&a.width===c.width&&a.depth===c.depth)row.issues.push('Reducer requires different cross-sections.');
        if(pair.turn>=.01&&o.radiusMm<=Math.max(a.width,c.width)/2)row.issues.push('Centreline radius is not greater than half the wider tray.');
        for(const arm of [a,c])costs.set(arm.id,Math.max(costs.get(arm.id)||0,pair.tangent));
        const pad=Math.max(a.width,c.width,a.depth,c.depth)/2000+floorMap.get(point.floor).drawing.engineering.clearance;
        if(pair.path.some(p=>p.x-pad<0||p.y-pad<0||p.x+pad>f.width||p.y+pad>f.depth)||pair.path.slice(1).some((p,i)=>solids.some(s=>segmentSolid(pair.path[i],p,s,pad))))row.issues.push('Fitting swept-centreline clearance requires review.');
        row.paths.push(pair.path);
      }
      if(o.kind==='Tee'&&row.pairs.filter(p=>p.turn<.01).length!==1)row.issues.push('Tee needs one straight through pair and one distinct branch.');
      for(const arm of arms){const cost=costs.get(arm.id)||0;if(cost>arm.length+1e-7)row.issues.push('Insufficient straight length on '+trays.find(t=>t.id===arm.id).label+'.');if(!used.has(arm.id))used.set(arm.id,[]);used.get(arm.id).push({row,cost,length:arm.length,point});}
    }
    for(const records of used.values()){
      if(records.length<2)continue;
      if(records.some((r,i)=>records.slice(i+1).some(q=>Math.hypot(r.point.x-q.point.x,r.point.y-q.point.y)<1e-6)))for(const r of records)r.row.issues.push('Multiple fittings occupy the same tray end.');
      if(records.reduce((n,r)=>n+r.cost,0)>records[0].length+1e-7)for(const r of records)r.row.issues.push('Opposite fittings exceed shared straight tray length.');
    }
    for(const row of rows){row.issues=[...new Set(row.issues)];row.valid=!row.issues.length;}
    const routes=(paths??buildingRoutes(plan,value).routes).filter(r=>r.path&&r.trayIds?.length).map(r=>{
      const link=b.links.find(l=>l.id===r.id),issues=[],matched=[];for(let i=1;i<r.trayIds.length;i++){
        const a=trays.find(t=>t.id===r.trayIds[i-1]),c=trays.find(t=>t.id===r.trayIds[i]);if(!a||!c||a.floor!==c.floor)continue;
        const key=[a.id,c.id].sort().join('|'),opts=pairs.get(key)||[],fitting=opts.find(v=>v.valid);
        if(!fitting){issues.push(a.label+' → '+c.label+': '+(opts.length?'review modeled fitting':'no modeled fitting'));continue;}
        matched.push(fitting.label);const pair=fitting.pairs.find(p=>p.key===key);if(pair.turn>.01&&fitting.radiusMm-Math.max(a.widthMm,c.widthMm)/2<cableSpec(link).bendMm)issues.push(fitting.label+': inside-edge radius below cable bend input.');
      }return {id:r.id,label:r.from+' → '+r.to,matched,issues};
    });return {rows,routes};
  }
  // Explicit segregation policy: data vs measured power envelopes only, not
  // electrical code compliance or live voltage / electromagnetic analysis.
  function segregationReview(plan,value,paths){
    const b=buildingSettings(value),c=b.coordination||{trays:[],solids:[]},prisms=coordinationPrisms(plan,b),routes=paths??buildingRoutes(plan,value).routes,required=c.segregationMm,rows=[];
    for(const t of c.trays){const ids=[...new Set([...t.links,...routes.filter(r=>r.path&&r.trayIds?.includes(t.id)).map(r=>r.id)])],name=t.label,issues=[];
      if(!t.use||t.use==='unclassified'){if(required!==undefined||ids.length)issues.push('Tray service classification not verified.');}
      if(t.use==='power'&&ids.length)issues.push('Data cables assigned to a power-only tray.');
      if(t.use==='shared'&&!t.dividerConfirmed)issues.push('Shared containment divider is not confirmed; data routing excluded.');
      if(t.use==='shared'&&t.dividerConfirmed)issues.push('Confirm installed divider specification, power loading and project separation; only data compartment capacity is modeled.');
      if(issues.length)rows.push({label:name,detail:issues.join(' '),kind:'Classification / compartment'});
    }
    const power=prisms.filter(p=>powerEnvelope(p,c));
    if(required!==undefined)for(const t of c.trays.filter(t=>t.use==='data'||t.use==='shared')){
      const a=prisms.find(p=>p.id===t.id);for(const p of power){if(p.floor!==a.floor||p.id===a.id)continue;const gap=prismDistance(a,p)*1000;if(gap<required-1e-6||prismOverlap(a,p))rows.push({label:t.label+' / '+p.label,detail:gap.toFixed(1)+' mm geometric separation; '+required+' mm entered minimum.',kind:'Separation review',gapMm:gap,requiredMm:required});}
    }
    return {configured:required!==undefined,requiredMm:required,rows:rows.slice(0,200),total:rows.length};
  }
  function rackReview(rack){
    const slots=Array.from({length:rack.capacityU},()=>[]),issues=[],items=rack.items.map(i=>({...i,endU:i.startU+i.units-1,issues:[]}));
    for(const i of items){if(i.endU>rack.capacityU)i.issues.push('Exceeds rack U capacity.');if(i.depthMm>rack.depthMm)i.issues.push('Exceeds usable rack depth.');if(!i.depthMm||!i.kg)i.issues.push('Depth or mass not verified.');if(!i.watts&&['Switch','Router','Firewall','Server','Storage','UPS'].includes(i.kind))i.issues.push('Active equipment power not verified.');for(let u=i.startU;u<=Math.min(i.endU,rack.capacityU);u++)slots[u-1].push(i.id);}
    const overlaps=new Set(slots.filter(s=>s.length>1).flat());for(const i of items)if(overlaps.has(i.id))i.issues.push('Overlaps another equipment position.');
    const used=slots.filter(s=>s.length).length,free=rack.capacityU-used,kg=items.reduce((n,i)=>n+i.kg,0),watts=items.reduce((n,i)=>n+i.watts,0);
    if(free<rack.reserveU)issues.push('Free U below entered reserve.');if(kg>rack.maxKg)issues.push('Equipment mass above entered rack load.');if(watts>rack.maxW)issues.push('Entered equipment power above rack budget.');
    return {items,slots,used,free,kg,watts,issues};
  }
  // Indicative single-cable / pull direction screening. The capstan factor is
  // applied after each straight segment; no reel, pulling grip or bundle model.
  function pullingReview(plan,value,paths){
    const b=buildingSettings(value),routes=paths??buildingRoutes(plan,value).routes;
    const direction=(path,v,radius)=>{
      const pts=path.filter((p,i)=>!i||Math.hypot(p.x-path[i-1].x,p.y-path[i-1].y,p.z-path[i-1].z)>1e-7);
      let force=v.startN,peak=force,sidewall=0;const bends=[];
      for(let i=1;i<pts.length;i++){const a=pts[i-1],p=pts[i],h=Math.hypot(p.x-a.x,p.y-a.y),dz=p.z-a.z;force+=v.kgM*9.80665*(v.friction*h+Math.max(0,dz));peak=Math.max(peak,force);
        if(i===pts.length-1)continue;const q=pts[i+1],u=[p.x-a.x,p.y-a.y,p.z-a.z],w=[q.x-p.x,q.y-p.y,q.z-p.z],turn=Math.acos(Math.max(-1,Math.min(1,u.reduce((n,x,j)=>n+x*w[j],0)/(Math.hypot(...u)*Math.hypot(...w)))));if(turn<1e-6)continue;
        force=Math.min(1e12,force*Math.exp(v.friction*turn));peak=Math.max(peak,force);sidewall=Math.max(sidewall,force/(radius/1000));bends.push(turn*180/Math.PI);
      }return {peakN:peak,sidewallNPerM:sidewall,bends:bends.length,within:peak<=v.limitN&&sidewall<=v.sidewallLimit};
    };
    return b.links.map(l=>{const r=routes.find(r=>r.id===l.id),label=r?.from?r.from+' → '+r.to:l.id;if(!l.pull||!r?.path)return {id:l.id,label,status:!l.pull?'Manufacturer pulling inputs not entered':'Route unresolved'};
      const radius=cableSpec(l).bendMm,forward=direction(r.path,l.pull,radius),reverse=direction([...r.path].reverse(),l.pull,radius);
      return {id:l.id,label,status:'Indicative single-cable screening',forward,reverse,limitN:l.pull.limitN,sidewallLimit:l.pull.sidewallLimit,radiusMm:radius,count:cableSpec(l).count};
    });
  }
  function captureStorey(drawing){
    if(!drawing.scaled)throw Error('Enable floor scale first.');
    if(drawing.nodes.length>60||(drawing.shapes||[]).length>shapeLimit)throw Error('Simplify the working floor before capturing it (60 devices maximum).');
    // Keep routing geometry, rooms, furniture and annotations up to the
    // snapshot limit; never capture private reference pixels/custom icon art.
    const shapes=drawing.shapes||[];
    if(shapes.length>180)throw Error('Simplify floor geometry to 180 drawings before saving a storey.');
    return {scaled:true,nodes:drawing.nodes.map(({iconId,...n})=>({...n})),links:drawing.links.map(l=>({...l})),shapes:shapes.map(s=>({...s})),engineering:engineeringSettings({...drawing.engineering,routing:true,route3d:true,heatmap:false}),...(drawing.parametric?{parametric:true}:{}),...(drawing.outline?{outline:drawing.outline.map(p=>({...p}))}:{})};
  }
  // Explicit connected tray routing. The network consists only of coincident
  // section ends and user-approved adjacent-level risers. No mid-span crossing
  // or unapproved penetration is inferred. Keep route geometry derived from the
  // measured model, not from cached/untrusted imported path coordinates.
  function trayNetworkRoutes(plan,b){
    const results=new Map(),links=b.links.filter(l=>l.routeMode==='tray');if(!links.length)return results;
    const f=floorGeometry(plan),floors=new Map(b.floors.map(v=>[v.id,v])),trays=b.coordination?.trays||[],prisms=coordinationPrisms(plan,b),solids=buildingSolids(plan,b),specs=new Map(b.links.map(l=>[l.id,cableSpec(l)]));
    const area=id=>{const q=specs.get(id);return Math.PI*q.diameterMm**2/4*q.count;};
    const fittingPolicy=b.coordination?.requireFittings?fittingReview(plan,b,[]).rows.filter(r=>r.valid):null;
    const fittingOK=(parts,spec)=>!fittingPolicy||parts.every((e,i)=>{const prev=parts[i-1];if(e.kind!=='tray'||prev?.kind!=='tray')return true;const key=[e.id,prev.id].sort().join('|'),a=trays.find(t=>t.id===e.id),c=trays.find(t=>t.id===prev.id);return fittingPolicy.some(f=>f.pairs.some(p=>p.key===key&&(p.turn<.01||f.radiusMm-Math.max(a.widthMm,c.widthMm)/2>=spec.bendMm)));});
    const reserved=new Map(trays.map(t=>[t.id,new Set(t.links)])),distance3=(a,c)=>Math.hypot(c.x-a.x,c.y-a.y,c.z-a.z),same=(a,c)=>a.floor===c.floor&&distance3(a,c)<1e-6;
    const compact=path=>path.filter((p,i)=>!i||distance3(p,path[i-1])>1e-7),length=path=>path.slice(1).reduce((n,p,i)=>n+distance3(p,path[i]),0);
    function simplify(points){const out=[];for(const p of compact(points)){out.push(p);while(out.length>=3){const [a,c,d]=out.slice(-3);if(a.floor!==c.floor||c.floor!==d.floor)break;const u=[c.x-a.x,c.y-a.y,c.z-a.z],v=[d.x-c.x,d.y-c.y,d.z-c.z];if(u.reduce((n,x,i)=>n+x*v[i],0)/(distance3(a,c)*distance3(c,d))<1-1e-9)break;out.splice(out.length-2,1);}}return out;}

    const point=(floor,x,y,z)=>({floor,x,y,z}),within=p=>p.x>=-1e-7&&p.y>=-1e-7&&p.x<=f.width+1e-7&&p.y<=f.depth+1e-7;
    const terminal=e=>{const floor=floors.get(e.floor),n=floor.drawing.nodes.find(n=>n.id===e.node);return point(floor.id,(n.x-f.x)/f.scale,(n.y-f.y)/f.scale,floor.elevation+(n.mountHeight??floor.drawing.engineering.deviceHeight));};
    // Device lead and containment centerlines avoid modeled solid geometry
    // using floor clearance plus the cable radius. Slabs are exempted only for
    // the matching approved vertical rise at the configured tray elevations.
    const clear=(path,spec,approvedSlab=null)=>path.every(within)&&path.slice(1).every((c,i)=>solids.every(o=>{
      if(o.type==='slab'&&o.floor===approvedSlab)return true;
      const pad=o.type==='slab'?0:floors.get(o.floor).drawing.engineering.clearance+spec.diameterMm/2000;
      return !segmentSolid(path[i],c,o,pad);
    }));
    const envelopeClear=t=>{const p=prisms.find(v=>v.type==='tray'&&v.id===t.id);return !solids.some(o=>prismOverlap(p,o));};
    for(const l of links){
      const fromFloor=floors.get(l.from.floor),toFloor=floors.get(l.to.floor),from=terminal(l.from),to=terminal(l.to),spec=specs.get(l.id),maxLead=l.maxLeadM??5;
      const base={id:l.id,style:l.style,from:fromFloor.label+' / '+fromFloor.drawing.nodes.find(n=>n.id===l.from.node).label,to:toFloor.label+' / '+toFloor.drawing.nodes.find(n=>n.id===l.to.node).label,routeMode:'tray'};
      const vertices=[],adj=[],trayEdges=[],edgeSeq={n:0};
      const node=p=>{let i=vertices.findIndex(v=>same(v,p));if(i<0){i=vertices.length;vertices.push(p);adj.push([]);}return i;};
      const edge=(a,c,path,kind,id)=>{if(a===c)return;const p=compact(path),cost=length(p),key=edgeSeq.n++;adj[a].push({to:c,path:p,cost,kind,id,key});adj[c].push({to:a,path:[...p].reverse(),cost,kind,id,key});};
      for(const t of trays){
        const ids=reserved.get(t.id),used=[...ids].reduce((n,id)=>n+area(id),0)+(ids.has(l.id)?0:area(l.id));
        if(spec.diameterMm>Math.min(trayDataWidth(t),t.depthMm)||used>trayDataCapacity(t)*t.fillLimit/100+1e-7||!envelopeClear(t)||separationBlocked(t,prisms,b.coordination))continue;
        const floor=floors.get(t.floor),z=floor.elevation+t.base+t.depthMm/2000,a=point(t.floor,t.x1,t.y1,z),c=point(t.floor,t.x2,t.y2,z);
        if(!clear([a,c],spec))continue;
        const u=node(a),v=node(c);edge(u,v,[a,c],'tray',t.id);trayEdges.push(t.id);
      }
      if(!trayEdges.length){results.set(l.id,{...base,status:'No eligible tray section (capacity, dimensions, segregation or solid interference)'});continue;}
      const count=vertices.length;
      for(const r of b.risers){
        const A=floors.get(r.from),B=floors.get(r.to),low=A.elevation<B.elevation?A:B,high=low===A?B:A,
          p=point(low.id,r.x,r.y,low.elevation+low.drawing.engineering.trayHeight),q=point(high.id,r.x,r.y,high.elevation+high.drawing.engineering.trayHeight);
        const a=vertices.findIndex(v=>same(v,p)),c=vertices.findIndex(v=>same(v,q));
        if(a<0||c<0||!clear([p,q],spec,high.id))continue;
        // Preserve the existing conservative rule that a shaft column must be
        // outside walls/services over its whole storey, even if its segment
        // would pass above or below a modeled obstruction.
        const blocked=solids.some(o=>o.type!=='slab'&&(o.floor===low.id||o.floor===high.id)&&segmentSolid({x:r.x,y:r.y,z:o.z1},{x:r.x,y:r.y,z:o.z2},o,floors.get(o.floor).drawing.engineering.clearance+spec.diameterMm/2000));
        if(!blocked)edge(a,c,[p,q],'riser',r.id);
      }
      // Separate device terminals, even when exactly coincident with a tray.
      const start=vertices.length;vertices.push(from);adj.push([]);const finish=vertices.length;vertices.push(to);adj.push([]);
      for(const [key,p] of [[start,from],[finish,to]])for(let i=0;i<count;i++){
        const c=vertices[i];if(c.floor!==p.floor)continue;
        for(const path of [[p,point(p.floor,p.x,p.y,c.z),c],[p,point(p.floor,c.x,c.y,p.z),c]]){
          const points=compact(path),d=length(points);if(d>maxLead+1e-7||!clear(points,spec))continue;
          edge(key,i,points,'lead',null);
        }
      }
      // Bounded shortest path plus at most 16 single-edge exclusions to
      // try alternatives if the first route has an infeasible shared bend.
      function shortest(excluded=-1){
        const best=new Map([[start,0]]),prev=new Map(),queue=new Set(vertices.map((_,i)=>i));
        while(queue.size){let u=-1,d=Infinity;for(const v of queue)if((best.get(v)??Infinity)<d){u=v;d=best.get(v);}if(u<0||u===finish)break;queue.delete(u);
          for(const e of adj[u])if(e.key!==excluded&&queue.has(e.to)&&d+e.cost<(best.get(e.to)??Infinity)-1e-9){best.set(e.to,d+e.cost);prev.set(e.to,{u,e});}}
        if(!best.has(finish))return null;const parts=[];for(let k=finish;k!==start;){const p=prev.get(k);if(!p)return null;parts.unshift(p.e);k=p.u;}
        const path=simplify(parts.flatMap(p=>p.path)),ids=[...new Set(parts.filter(p=>p.kind==='tray').map(p=>p.id))];
        return {parts,path,ids,cost:best.get(finish),feasible:ids.length>0&&path.length<=300&&bendReview(path,spec.bendMm).feasible&&fittingOK(parts,spec)};
      }
      const first=shortest(),candidates=first?[first]:[];
      if(first&&!first.feasible)for(const e of first.parts.slice(0,16)){const alternate=shortest(e.key);if(alternate)candidates.push(alternate);}
      const route=candidates.filter(c=>c.feasible).sort((a,c)=>a.cost-c.cost)[0];
      if(!route){results.set(l.id,{...base,status:first?'Bounded candidates have no permitted tray traversal, fitting or feasible bend allowance':'No connected tray route through approved risers within access lead limit'});continue;}
      for(const id of route.ids)reserved.get(id).add(l.id);
      const path=route.path,horizontal=path.slice(1).reduce((n,p,i)=>n+Math.hypot(p.x-path[i].x,p.y-path[i].y),0),vertical=path.slice(1).reduce((n,p,i)=>n+Math.abs(p.z-path[i].z),0);
      const a=fromFloor.drawing.engineering,c=toFloor.drawing.engineering,allowance=(horizontal+vertical+Math.max(a.riseDrop,c.riseDrop))*(1+Math.max(a.slack,c.slack)/100);
      results.set(l.id,{...base,status:'Estimated connected tray route',path,horizontal,vertical,allowance,review:l.style==='Cable'&&allowance>Math.min(a.copperLimit,c.copperLimit),trayIds:route.ids,risers:[...new Set(route.parts.filter(p=>p.kind==='riser').map(p=>p.id))]});
    }
    return results;
  }
  // Build a small graph of approved riser ends and actual device terminals.
  // Reuse the existing height-aware floor A* solver for each pair on a floor.
  const buildingCache=new WeakMap();
  function buildingRoutes(plan,value){
    if(!value)return null;const signature=JSON.stringify([plan.r.width,plan.r.area,value]),cached=buildingCache.get(value);if(cached?.signature===signature)return cached.result;
    const b=buildingSettings(value),f=floorGeometry(plan),floors=new Map(b.floors.map(v=>[v.id,v])),result={...b,routes:[],warnings:[]};
    const trayRoutes=trayNetworkRoutes(plan,b),openLinks=b.links.filter(l=>l.routeMode!=='tray'),vertices=new Map(),edges=new Map(),at=(x,y)=>({x:f.x+x*f.scale,y:f.y+y*f.scale}),within=p=>p.x>=0&&p.y>=0&&p.x<=f.width&&p.y<=f.depth;
    function addVertex(key,floor,node,kind,label){vertices.set(key,{key,floor,node,kind,label});edges.set(key,[]);}
    function edge(a,b,cost,path){edges.get(a).push({to:b,cost,path});edges.get(b).push({to:a,cost,path:[...path].reverse()});}
    const riseKey=(r,id)=>'r/'+r.id+'/'+id,devKey=p=>'d/'+p.floor+'/'+p.node;
    for(const r of b.risers){if(!within(r)){result.warnings.push(r.label+': outside floor envelope.');continue;}
      for(const id of [r.from,r.to]){const floor=floors.get(id),v=floor.drawing.engineering;addVertex(riseKey(r,id),id,{...at(r.x,r.y),mountHeight:v.trayHeight},'riser',r.label);}
    }
    for(const l of openLinks)for(const p of [l.from,l.to])if(!vertices.has(devKey(p))){const n=floors.get(p.floor).drawing.nodes.find(n=>n.id===p.node);addVertex(devKey(p),p.floor,n,'device',n.label);}
    const validRiserEnds=new Set(),servicePrisms=coordinationPrisms(plan,b).filter(p=>p.type==='service');
    for(const floor of b.floors){
      const v=floor.drawing.engineering,items=[...vertices.values()].filter(p=>p.floor===floor.id),nodes=items.map((p,i)=>({...p.node,id:'b'+i,label:p.label,type:'Other'})),links=[],pairs=[];
      if(items.length>20){result.warnings.push(floor.label+': too many routing terminals; reduce links.');continue;}
      const original=floor.drawing,wallData=engineeringWalls(plan,original,v);
      for(const p of servicePrisms.filter(p=>p.floor===floor.id)){const ex=(Math.abs(p.cs)*p.w+Math.abs(p.sn)*p.d)/2,ey=(Math.abs(p.sn)*p.w+Math.abs(p.cs)*p.d)/2;wallData.obstacles.push({id:p.id,label:p.label,x1:p.x-ex,y1:p.y-ey,x2:p.x+ex,y2:p.y+ey,base:p.z1-floor.elevation,height:p.z2-p.z1});}
      if(wallData.barriers.length>180||wallData.obstacles.length>60||wallData.openings.length>100){result.warnings.push(floor.label+': geometry exceeds building routing limit.');continue;}
      // Check the whole vertical approach in the riser's own floor, not only
      // tray height. A wall/obstacle intersecting its column blocks the riser.
      for(const p of items.filter(p=>p.kind==='riser')){
        const point={x:(p.node.x-f.x)/f.scale,y:(p.node.y-f.y)/f.scale};
        if(outlineContains(original.outline,point)&&outlineRoute(original.outline,point,point,v.clearance)&&wallData.barriers.every(([a,c,w])=>pointSegmentDistance(point,a,c)>v.clearance+(w.wallThickness||0)/2+1e-7)&&wallData.obstacles.every(o=>!hitsRect(point,point,o,v.clearance+1e-7)))validRiserEnds.add(p.key);
        else result.warnings.push(floor.label+' / '+p.label+': riser column is outside the usable outline or intersects a known wall or obstacle.');
      }
      if(!wallData.walls.length)result.warnings.push(floor.label+': no reviewed walls included; open-floor assumption.');
      for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++){const a=items[i],c=items[j];if(a.kind==='device'&&c.kind==='device'||a.kind==='riser'&&!validRiserEnds.has(a.key)||c.kind==='riser'&&!validRiserEnds.has(c.key))continue;links.push({from:nodes[i].id,to:nodes[j].id,style:'Fibre',label:''});pairs.push([a.key,c.key]);}
      if(!links.length)continue;
      const local={...original,nodes,links},settings={...v,slack:0,riseDrop:0,buildingGrid:true};
      for(const p of cableRoutes(plan,local,settings,wallData))if(p.path3d){const [a,c]=pairs[p.index],path=p.path3d.map(q=>({x:(q.x-f.x)/f.scale,y:(q.y-f.y)/f.scale,z:q.z+floor.elevation,floor:floor.id}));edge(a,c,p.total,path);}
    }
    for(const r of b.risers){const a=riseKey(r,r.from),c=riseKey(r,r.to);if(!validRiserEnds.has(a)||!validRiserEnds.has(c))continue;const A=floors.get(r.from),B=floors.get(r.to),z1=A.elevation+A.drawing.engineering.trayHeight,z2=B.elevation+B.drawing.engineering.trayHeight;edge(a,c,Math.abs(z2-z1),[{x:r.x,y:r.y,z:z1,floor:A.id},{x:r.x,y:r.y,z:z2,floor:B.id}]);}
    for(const l of b.links){
      if(l.routeMode==='tray'){result.routes.push(trayRoutes.get(l.id));continue;}
      const start=devKey(l.from),finish=devKey(l.to),best=new Map([[start,0]]),prev=new Map(),queue=new Set(vertices.keys()),a=floors.get(l.from.floor),c=floors.get(l.to.floor),base={id:l.id,from:a.label+' / '+vertices.get(start).label,to:c.label+' / '+vertices.get(finish).label,style:l.style};
      while(queue.size){let u=null,d=Infinity;for(const k of queue)if((best.get(k)??Infinity)<d){u=k;d=best.get(k);}if(u===null||u===finish)break;queue.delete(u);if(u!==start&&vertices.get(u).kind==='device')continue;for(const e of edges.get(u))if(queue.has(e.to)&&d+e.cost<(best.get(e.to)??Infinity)){best.set(e.to,d+e.cost);prev.set(e.to,{u,e});}}
      if(!best.has(finish)){result.routes.push({...base,status:'No clear route through approved adjacent-storey risers'});continue;}
      const paths=[];for(let k=finish;k!==start;){const p=prev.get(k);paths.unshift(p.e.path);k=p.u;}
      const path=paths.flatMap((p,i)=>i?p.slice(1):p),horizontal=path.slice(1).reduce((n,p,i)=>n+Math.hypot(p.x-path[i].x,p.y-path[i].y),0),vertical=path.slice(1).reduce((n,p,i)=>n+Math.abs(p.z-path[i].z),0),slack=Math.max(a.drawing.engineering.slack,c.drawing.engineering.slack),extra=Math.max(a.drawing.engineering.riseDrop,c.drawing.engineering.riseDrop),allowance=(horizontal+vertical+extra)*(1+slack/100),limit=Math.min(a.drawing.engineering.copperLimit,c.drawing.engineering.copperLimit);
      result.routes.push({...base,status:'Estimated',path,horizontal,vertical,allowance,review:l.style==='Cable'&&allowance>limit});
    }
    buildingCache.set(value,{signature,result});return result;
  }

  // Typed, editable BIM subset. Hosts are stable drawing IDs, dimensions are
  // in metres; attached openings regenerate from their parent wall.
  const bimMaterials=Object.freeze({unspecified:{label:'Unspecified',loss:5},drywall:{label:'Drywall (assumed)',loss:3},glass:{label:'Glass (assumed)',loss:4},brick:{label:'Brick (assumed)',loss:10},concrete:{label:'Concrete (assumed)',loss:18},metal:{label:'Metal partition (assumed)',loss:30}});
  function bimProps(type,value){
    if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid BIM object properties.');
    if(type==='Wall'||type==='Obstacle'){
      const material=value.material??'unspecified',base=value.base??0;
      if(!Object.hasOwn(bimMaterials,material)||!Number.isFinite(base)||base<0||base>20)throw Error('Invalid material or base elevation.');
      return {material,base};
    }
    if(['Door','Window'].includes(type)){
      const {host,offset,width,height,sill}=value;
      if(!idOK(host)||![offset,width,height,sill].every(Number.isFinite)||offset<0||width<.05||height<.05||sill<0||width>100||height>20||sill>20||type==='Door'&&sill!==0)throw Error('Invalid hosted opening dimensions.');
      return {host,offset,width,height,sill};
    }
    throw Error('This object type does not support BIM parameters.');
  }
  function hostedOpenings(plan,drawing){
    const f=floorGeometry(plan),settings=engineeringSettings(drawing.engineering),shapes=drawing.shapes||[],hosts=new Map(shapes.filter(s=>s.type==='Wall').map(s=>[s.id,s])),byHost=new Map(),result=[];
    for(const shape of shapes)if(shape.bim){
      const spec=bimProps(shape.type,shape.bim);
      if(['Wall','Obstacle'].includes(shape.type)){
        if(spec.base+(shape.height??settings.ceilingHeight)>settings.ceilingHeight+1e-6)throw Error((shape.label||shape.type)+': base plus height exceeds the floor ceiling.');
        continue;
      }
      const wall=hosts.get(spec.host);if(!wall)throw Error('Hosted opening requires its parent wall. Remove the opening before removing or reclassifying the wall.');
      const dx=wall.x2-wall.x1,dy=wall.y2-wall.y1,length=Math.hypot(dx,dy)/f.scale,z=wall.bim?.base??0,H=wall.height??settings.ceilingHeight;
      if(length<.05||spec.offset+spec.width>length+1e-6||spec.sill+spec.height>H+1e-6)throw Error('Hosted opening does not fit the wall length or height. Edit its parameters first.');
      const group=byHost.get(wall.id)||[];if(group.length>=24)throw Error("Limit each wall to 24 hosted openings.");
      if(group.some(o=>Math.min(o.offset+o.width,spec.offset+spec.width)-Math.max(o.offset,spec.offset)>1e-6&&Math.min(o.sill+o.height,spec.sill+spec.height)-Math.max(o.sill,spec.sill)>1e-6))throw Error('Hosted openings overlap on the same wall.');
      group.push(spec);byHost.set(wall.id,group);
      const point=t=>({x:wall.x1+dx*t/length,y:wall.y1+dy*t/length}),a=point(spec.offset),b=point(spec.offset+spec.width);
      if(![a.x,b.x].every(x=>x>=f.x-1e-6&&x<=f.x+f.w+1e-6)||![a.y,b.y].every(y=>y>=f.y-1e-6&&y<=f.y+f.h+1e-6))throw Error('Hosted opening is outside the scaled floor.');
      result.push({id:shape.id,host:wall.id,label:shape.label,type:shape.type,bim:spec,base:z+spec.sill,x1:a.x,y1:a.y,x2:b.x,y2:b.y,proposed:true});
    }
    return result;
  }
  function reconcileBim(plan,drawing){
    if(!drawing.scaled||!(drawing.shapes||[]).some(s=>s.bim))return;
    const updates=hostedOpenings(plan,drawing);
    for(const o of updates){const s=drawing.shapes.find(s=>s.id===o.id);Object.assign(s,{x1:o.x1,y1:o.y1,x2:o.x2,y2:o.y2,proposed:true});}
  }
  function bimRoomSchedule(plan,drawing){
    const f=floorGeometry(plan),walls=(drawing.shapes||[]).filter(s=>s.type==='Wall'),tol=.05*f.scale;
    return (drawing.shapes||[]).filter(s=>s.type==='Room'||s.type==='Rectangle'&&s.roomUse).map(r=>{
      const x=Math.min(r.x1,r.x2),X=Math.max(r.x1,r.x2),y=Math.min(r.y1,r.y2),Y=Math.max(r.y1,r.y2);
      const sides=[['North','y',y,x,X],['South','y',Y,x,X],['West','x',x,y,Y],['East','x',X,y,Y]].map(([side,axis,v,a,b])=>{
        const other=axis==='x'?'y':'x',intervals=walls.filter(w=>Math.abs(w[axis+'1']-v)<=tol&&Math.abs(w[axis+'2']-v)<=tol).map(w=>({id:w.id,lo:Math.max(a,Math.min(w[other+'1'],w[other+'2'])),hi:Math.min(b,Math.max(w[other+'1'],w[other+'2']))})).filter(w=>w.hi>w.lo+1e-6).sort((a,b)=>a.lo-b.lo);
        let end=a,covered=0;for(const q of intervals){covered+=Math.max(0,q.hi-Math.max(end,q.lo));end=Math.max(end,q.hi);}
        return {side,ids:intervals.map(q=>q.id),covered:Math.min(1,covered/(b-a||1))};
      });
      const d=roomSize(plan,r);return {id:r.id,label:r.label,width:d.width,depth:d.depth,area:d.width*d.depth,volume:d.width*d.depth*(r.height??engineeringSettings(drawing.engineering).ceilingHeight),sides};
    });
  }
  // Segment vs oriented rectangular prism: rotate into the wall's XY axis,
  // then use a bounded three-axis slab intersection. Coordinates in metres.
  function segmentSolid(a,b,s,pad=0,entry=false){
    const transform=p=>{const dx=p.x-s.x,dy=p.y-s.y;return {x:dx*s.cs+dy*s.sn,y:-dx*s.sn+dy*s.cs,z:p.z};},A=transform(a),B=transform(b);
    let lo=0,hi=1;
    for(const [axis,min,max] of [['x',-s.w/2-pad,s.w/2+pad],['y',-s.d/2-pad,s.d/2+pad],['z',s.z1-pad,s.z2+pad]]){
      const d=B[axis]-A[axis];if(Math.abs(d)<1e-10){if(A[axis]<min||A[axis]>max)return false;continue;}
      const u=(min-A[axis])/d,v=(max-A[axis])/d;lo=Math.max(lo,Math.min(u,v));hi=Math.min(hi,Math.max(u,v));if(lo>hi)return false;
    }
    return entry?{t:lo,end:hi}:true;
  }
  function buildingSolids(plan,b){
    const solids=[],f=floorGeometry(plan);
    for(const level of b.floors){
      const v=level.drawing.engineering,wd=engineeringWalls(plan,level.drawing,v),z=level.elevation;
      for(const [a,c,w] of wd.barriers){const length=distance(a,c);if(length<1e-5)continue;const base=w.bim?.base??0,H=w.height??v.ceilingHeight;solids.push({floor:level.id,id:w.id,label:w.label||'Wall',type:'wall',x:(a.x+c.x)/2,y:(a.y+c.y)/2,cs:(c.x-a.x)/length,sn:(c.y-a.y)/length,w:length,d:w.wallThickness||.1,z1:z+base,z2:z+base+H,loss:w.wallLossDb??(w.bim?bimMaterials[w.bim.material].loss:v.wallLoss)});}
      for(const o of wd.obstacles){const base=o.base??0,H=o.height??v.ceilingHeight;solids.push({floor:level.id,id:o.id,label:o.label||'Obstacle',type:'obstacle',x:(o.x1+o.x2)/2,y:(o.y1+o.y2)/2,cs:1,sn:0,w:o.x2-o.x1,d:o.y2-o.y1,z1:z+base,z2:z+base+H,loss:0});}
      solids.push({floor:level.id,id:'slab-'+level.id,label:level.label+' slab',type:'slab',x:f.width/2,y:f.depth/2,cs:1,sn:0,w:f.width,d:f.depth,z1:z-level.slabThickness,z2:z,loss:level.slabLoss});
    }
    solids.push(...coordinationPrisms(plan,b).filter(p=>p.type==='service'));
    if(solids.length>1200)throw Error('Building geometry exceeds the 3D analysis limit. Simplify the model.');
    return solids;
  }
  // Bounded first-order path study. Direct power remains the baseline; the
  // strongest alternative is reported, not phase-coherent summation. Specular
  // reflection on finite, vertical wall faces and a single edge detour use
  // user-entered attenuation with explicit additional loss assumptions.
  function rfPathStudy(a,p,solids,settings,advanced=false){
    const len=(u,v)=>Math.hypot(u.x-v.x,u.y-v.y,u.z-v.z),key=s=>s.floor+'/'+s.id;
    const losses=(u,v,ignore)=>{let loss=0;const seen=new Set();for(const s of solids){const k=key(s);if(k===ignore||seen.has(k)||!segmentSolid(u,v,s))continue;seen.add(k);loss+=s.loss;}return loss;};
    const power=(dist,loss)=>a.eirp-(32.4+20*Math.log10(a.freq)-60)-10*settings.exponent*Math.log10(Math.max(1,dist))-loss+settings.calibration;
    const directDistance=len(a,p),direct=power(directDistance,losses(a,p));let best={signal:direct,method:'direct',direct};
    if(!advanced)return best;
    const walls=solids.filter(s=>s.type==='wall'&&s.loss>0&&s.floor===a.floor).sort((s,t)=>Math.hypot(s.x-a.x,s.y-a.y)+Math.hypot(s.x-p.x,s.y-p.y)-Math.hypot(t.x-a.x,t.y-a.y)-Math.hypot(t.x-p.x,t.y-p.y)).slice(0,6);
    const candidate=(point,s,method,extra)=>{const d=len(a,point)+len(point,p);if(d<directDistance-1e-6)return;
      const signal=power(d,losses(a,point,key(s))+losses(point,p,key(s))+extra);
      if(signal>best.signal)best={signal,method,direct};};
    for(const s of walls){
      const normal={x:-s.sn,y:s.cs},dot=q=>(q.x-s.x)*normal.x+(q.y-s.y)*normal.y,along=q=>(q.x-s.x)*s.cs+(q.y-s.y)*s.sn,sa=dot(a),sp=dot(p);
      // Reflect from the same physical face. A mirrored source defines a ray
      // to the receiver; bounce point must lie on the finite wall surface.
      for(const face of [-s.d/2,s.d/2])if((sa-face)*(sp-face)>0&&(sa-face)*face>0){
        const image={x:a.x-2*(sa-face)*normal.x,y:a.y-2*(sa-face)*normal.y,z:a.z},t=(face-dot(image))/(sp-dot(image));
        const q={x:image.x+(p.x-image.x)*t,y:image.y+(p.y-image.y)*t,z:image.z+(p.z-image.z)*t};
        if(t>0&&t<1&&Math.abs(along(q))<=s.w/2&&q.z>=s.z1&&q.z<=s.z2)candidate(q,s,'reflection',12);
      }
      if(!segmentSolid(a,p,s))continue;
      // One finite vertical edge, slightly outside the wall footprint.
      for(const side of [-1,1]){
        const q={x:s.x+side*(s.w/2+.05)*s.cs,y:s.y+side*(s.w/2+.05)*s.sn,z:0},ab=Math.hypot(q.x-a.x,q.y-a.y),bc=Math.hypot(q.x-p.x,q.y-p.y);
        q.z=Math.max(s.z1,Math.min(s.z2,a.z+(p.z-a.z)*ab/Math.max(1e-8,ab+bc)));
        // Do not excuse a path that actually passes through this wall body.
        if(segmentSolid(a,q,s)||segmentSolid(q,p,s))continue;
        const excess=Math.max(0,len(a,q)+len(q,p)-directDistance),lambda=299.792458/a.freq,v=Math.sqrt(4*excess/lambda);
        const loss=6.9+20*Math.log10(Math.sqrt((v-.1)**2+1)+v-.1);
        candidate(q,s,'diffraction',Math.max(0,loss));
      }
    }
    return best;
  }
  function buildingRf(plan,value,floorId,band='5',method=value?.rfReview?.method||'direct'){
    const b=buildingSettings(value),floor=b.floors.find(x=>x.id===floorId);
    if(!floor||!['2.4','5','6'].includes(band)||!['direct','paths'].includes(method))throw Error('Choose a saved storey and frequency band.');
    const f=floorGeometry(plan),v=floor.drawing.engineering,solids=buildingSolids(plan,b).filter(s=>s.type!=='obstacle'),freqBand=n=>n<3000?'2.4':n<5925?'5':'6',aps=[];
    for(const level of b.floors)for(const n of level.drawing.nodes)if(n.type==='Access point'){
      const s=level.drawing.engineering,freq=n.rfFrequency??s.frequency,point={x:(n.x-f.x)/f.scale,y:(n.y-f.y)/f.scale,z:level.elevation+(n.mountHeight??s.deviceHeight)};
      if(freqBand(freq)!==band||point.x<0||point.x>f.width||point.y<0||point.y>f.depth||!outlineContains(level.drawing.outline,point)||point.z>level.elevation+s.ceilingHeight)continue;
      aps.push({...point,id:n.id,label:n.label,floor:level.id,freq,eirp:n.rfEirp??s.eirp,width:n.rfBandwidth??s.bandwidth,activity:(n.rfActivity??s.activity)/100});
    }
    if(!aps.length)return {floor:floorId,band,aps:0,cells:[],coverage:null,sinrCoverage:null,crossFloor:0,receiverHeight:Math.min(1.1,v.ceilingHeight-.05)};
    if(aps.length>60)throw Error('Limit building RF analysis to 60 eligible AP markers.');
    const advanced=method==='paths';if(advanced&&(aps.length>24||solids.length>100))throw Error('First-order path study supports up to 24 APs and 100 solids. Use direct-path review for a larger building.');
    const res=Math.max(6,Math.min(advanced?10:18,Math.floor(Math.sqrt(1800000/Math.max(1,aps.length*solids.length))))),step=Math.max(f.width,f.depth)/res,nx=Math.max(1,Math.ceil(f.width/step)),ny=Math.max(1,Math.ceil(f.depth/step)),w=f.width/nx,h=f.depth/ny,cells=[],receiverHeight=Math.min(1.1,v.ceilingHeight-.05);
    let good=0,quality=0,crossFloor=0;
    for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
      const p={x:(x+.5)*w,y:(y+.5)*h,z:floor.elevation+receiverHeight};if(!outlineContains(floor.drawing.outline,p))continue;
      const powers=aps.map(a=>{
        const result=rfPathStudy(a,p,solids,v,advanced);return {a,...result};
      }).sort((a,b)=>b.signal-a.signal);
      const strongest=powers[0],linear=db=>10**(db/10),overlap=(a,b)=>Math.max(0,Math.min(a.freq+a.width/2,b.freq+b.width/2)-Math.max(a.freq-a.width/2,b.freq-b.width/2))/b.width;
      const noise=linear(v.noiseFloor)+powers.slice(1).reduce((sum,t)=>sum+linear(t.signal)*overlap(strongest.a,t.a)*t.a.activity,0),sinr=strongest.signal-10*Math.log10(noise);
      if(strongest.signal>=v.target)good++;if(sinr>=v.sinrTarget)quality++;if(strongest.a.floor!==floorId)crossFloor++;
      cells.push({x:f.x+x*w*f.scale,y:f.y+y*h*f.scale,w:w*f.scale,h:h*f.scale,signal:strongest.signal,sinr,sourceFloor:strongest.a.floor,pathMethod:strongest.method,directSignal:strongest.direct});
    }
    if(!cells.length)return {floor:floorId,band,method,aps:aps.length,cells,coverage:null,sinrCoverage:null,crossFloor:0,receiverHeight};
    return {floor:floorId,band,method,aps:aps.length,cells,alternativeShare:100*cells.filter(c=>c.pathMethod!=='direct').length/cells.length,coverage:100*good/cells.length,sinrCoverage:100*quality/cells.length,crossFloor:100*crossFloor/cells.length,receiverHeight,target:v.target,sinrTarget:v.sinrTarget};
  }
  // Audit actual estimated or supplied 3D paths against physical prisms and
  // floor slabs. A slab is exempt ONLY for a matching approved riser column.
  // This is separate from the route search; never discard reported clashes.
  function buildingClashes(plan,value,paths){
    const b=buildingSettings(value),solids=buildingSolids(plan,b),routes=paths??buildingRoutes(plan,value).routes,findings=[],seen=new Set(),floors=new Map(b.floors.map(f=>[f.id,f]));
    const add=(r,s,point,kind)=>{const key=r.id+'/'+s.floor+'/'+s.id+'/'+kind;if(seen.has(key))return;seen.add(key);findings.push({route:r.id,label:r.from&&r.to?r.from+' → '+r.to:r.label||r.id,floor:s.floor,object:s.label,kind,point});};
    const approved=(a,c,slab)=>Math.hypot(a.x-c.x,a.y-c.y)<1e-5&&b.risers.some(r=>{
      if(Math.hypot(a.x-r.x,a.y-r.y)>1e-5)return false;
      const low=floors.get(r.from),high=floors.get(r.to),upper=low.elevation>high.elevation?low:high;
      const z1=low.elevation+low.drawing.engineering.trayHeight,z2=high.elevation+high.drawing.engineering.trayHeight;
      return upper.id===slab.floor&&Math.min(a.z,c.z)>=Math.min(z1,z2)-1e-5&&Math.max(a.z,c.z)<=Math.max(z1,z2)+1e-5;
    });
    if(!Array.isArray(routes)||routes.length>100||routes.some(r=>r.path&&(!Array.isArray(r.path)||r.path.length>300||r.path.some(p=>![p.x,p.y,p.z].every(Number.isFinite)))))throw Error('Too much or invalid 3D route geometry to check.');
    for(const r of routes)if(r.path)for(let i=1;i<r.path.length;i++){
      const a=r.path[i-1],c=r.path[i];
      for(const s of solids){const clearance=s.type==='slab'?0:floors.get(s.floor).drawing.engineering.clearance;
        const hit=segmentSolid(a,c,s,clearance,true);if(hit&&!(s.type==='slab'&&approved(a,c,s)))add(r,s,{x:a.x+(c.x-a.x)*hit.t,y:a.y+(c.y-a.y)*hit.t,z:a.z+(c.z-a.z)*hit.t},s.type==='slab'?'Slab intersection':'Route clearance clash');
      }
    }
    for(const floor of b.floors)for(const n of floor.drawing.nodes){
      const f=floorGeometry(plan),point={x:(n.x-f.x)/f.scale,y:(n.y-f.y)/f.scale,z:floor.elevation+(n.mountHeight??floor.drawing.engineering.deviceHeight)};
      for(const s of solids)if(s.floor===floor.id&&s.type!=='slab'&&segmentSolid(point,point,s,0))add({id:floor.id+'/'+n.id,label:n.label},s,point,'Device inside modeled solid');
    }
    return {checked:routes.filter(r=>r.path).length,unresolved:routes.filter(r=>!r.path).length,solids:solids.length,findings:findings.slice(0,200),total:findings.length};
  }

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
        const extra={};for(const [k,min,max] of [['rfFrequency',2400,7125],['rfBandwidth',20,320],['rfActivity',0,100],['mountHeight',0,20]])if(v[k]!==undefined){if(key!=='visual'||(k!=='mountHeight'&&v.type!=='Access point')||typeof v[k]!=='number'||!Number.isFinite(v[k])||v[k]<min||v[k]>max||(k==='rfBandwidth'&&![20,40,80,160,320].includes(v[k])))throw Error('Invalid component engineering property: '+k);extra[k]=v[k];}
        ids.add(v.id);return {id:v.id,type:v.type,label:v.label,x:v.x,y:v.y,...extra,...(v.rfEirp!==undefined?{rfEirp:v.rfEirp}:{}),...(v.iconId?{iconId:v.iconId}:{})};
      });
      const seen=new Set();
      const links=d.links.map(v=>{if(!v||!ids.has(v.from)||!ids.has(v.to)||v.from===v.to||typeof v.label!=='string'||v.label.length>40)throw Error('Invalid diagram connection.');
        const k=linkKey(v);if(seen.has(k))throw Error('Duplicate connection.');seen.add(k);if(v.style!==undefined&&!linkStyles.includes(v.style))throw Error('Invalid connection style.');if([v.fromPort,v.toPort].some(port=>port!==undefined&&!portIds.includes(port)))throw Error('Invalid connection anchor.');return {from:v.from,to:v.to,label:v.label,...(v.style?{style:v.style}:{}),...(v.fromPort?{fromPort:v.fromPort}:{}),...(v.toPort?{toPort:v.toPort}:{})};});
      const shapes=d.shapes===undefined?undefined:d.shapes;
      if(shapes!==undefined&&(!Array.isArray(shapes)||shapes.length>(key==='visual'?shapeLimit:100)))throw Error('Invalid drawing size.');
      const marks=shapes?.map(v=>{
        if(!v||!idOK(v.id)||ids.has(v.id)||!shapeTypes.includes(v.type)||typeof v.label!=='string'||v.label.length>70||
          !['x1','x2','y1','y2'].every(k=>typeof v[k]==='number'&&Number.isFinite(v[k])&&v[k]>=(k[0]==='x'?10:35)&&v[k]<=(k[0]==='x'?990:580)))throw Error('Invalid drawing shape.');
        if(['Room','Dimension','Passage','Obstacle','Furniture'].includes(v.type)&&(key!=='visual'||!d.scaled))throw Error('Measured drawings require a scaled floor.');
        if(v.cadLayer!==undefined&&(key!=='visual'||!d.scaled||typeof v.cadLayer!=='string'||!v.cadLayer.trim()||v.cadLayer.length>70||/[\u0000-\u001f\u007f]/.test(v.cadLayer)))throw Error('Invalid CAD layer.');
        for(const [k,max] of [['wallLossDb',40],['wallThickness',2]])if(v[k]!==undefined&&(key!=='visual'||v.type!=='Wall'||typeof v[k]!=='number'||!Number.isFinite(v[k])||v[k]<0||v[k]>max))throw Error('Invalid wall properties.');
        if(v.height!==undefined&&(key!=='visual'||!['Wall','Room','Obstacle'].includes(v.type)||typeof v.height!=='number'||!Number.isFinite(v.height)||v.height<=0||v.height>20))throw Error('Invalid geometry height.');
        const meta={};
        if(v.bim!==undefined){if(key!=='visual'||!d.scaled)throw Error('BIM requires a scaled floor.');meta.bim=bimProps(v.type,v.bim);}
        if(v.proposed!==undefined){if(key!=='visual'||!d.scaled||typeof v.proposed!=='boolean')throw Error('Invalid proposed geometry flag.');meta.proposed=v.proposed;}
        if(v.roomUse!==undefined){if(key!=='visual'||!d.scaled||!['Room','Rectangle'].includes(v.type)||!roomUses.includes(v.roomUse))throw Error('Invalid room use.');meta.roomUse=v.roomUse;}
        if(v.targetArea!==undefined){if(!meta.roomUse||typeof v.targetArea!=='number'||!Number.isFinite(v.targetArea)||v.targetArea<0||v.targetArea>30000)throw Error('Invalid room allowance.');meta.targetArea=v.targetArea;}
        if(v.furnitureKind!==undefined){if(key!=='visual'||v.type!=='Furniture'||!furnitureKinds.includes(v.furnitureKind))throw Error('Invalid furniture kind.');meta.furnitureKind=v.furnitureKind;}
        if(v.doorSwing!==undefined){if(key!=='visual'||v.type!=='Door'||![-1,1].includes(v.doorSwing))throw Error('Invalid door swing.');meta.doorSwing=v.doorSwing;}
        ids.add(v.id);return {id:v.id,type:v.type,label:v.label,...meta,...(v.height!==undefined?{height:v.height}:{}),x1:v.x1,y1:v.y1,x2:v.x2,y2:v.y2,...(v.cadLayer!==undefined?{cadLayer:v.cadLayer}:{}),...(v.wallLossDb!==undefined?{wallLossDb:v.wallLossDb}:{}),...(v.wallThickness!==undefined?{wallThickness:v.wallThickness}:{})};
      });
      if(marks?.some(sh=>sh.bim?.host&&!marks.some(w=>w.id===sh.bim.host&&w.type==='Wall')))throw Error('Missing hosted opening wall.');
      if(d.engineering!==undefined&&(key!=='visual'||!d.scaled))throw Error('Engineering tools require a scaled floor.');
      if(d.parametric!==undefined&&(key!=='visual'||!d.scaled||d.parametric!==true))throw Error('Invalid linked floor setting.');
      if(d.building!==undefined&&(key!=='visual'||!d.scaled))throw Error('Building routing requires a scaled floor.');
      if(d.outline!==undefined&&(key!=='visual'||!d.scaled))throw Error('Outline requires a measured floor.');
      result[key]={nodes,links,...(d.outline!==undefined?{outline:floorOutline(d.outline).points}:{}),...(d.parametric?{parametric:true}:{}),...(d.building!==undefined?{building:buildingSettings(d.building)}:{}),...(d.engineering!==undefined?{engineering:engineeringSettings(d.engineering)}:{}),...(marks?{shapes:marks}:{}),...(d.scaled?{scaled:true}:{}),...(custom?{icons:custom}:{})};
    }
    return result;
  }
  function importProject(v){
    if(!v||v.version!==1||!Object.hasOwn(modes,v.mode))throw Error('Unsupported project format.');
    const plan=calculate(v.mode,v.requirements), drawings=validateDiagrams(v.diagrams);
    const floor=drawings.visual;for(const d of [floor,...(floor.building?.floors||[]).map(l=>l.drawing)])if(d.outline)floorOutline(d.outline,plan);if(floor.scaled){for(const sh of floor.shapes||[])if(['Room','Obstacle','Furniture'].includes(sh.type)&&!insideFloor(plan,sh))throw Error('Room is outside the scaled floor or has no area.');}
    if(floor.building){const f=floorGeometry(plan);for(const r of floor.building.risers)if(r.x>f.width||r.y>f.depth)throw Error('Building riser is outside the supplied floor envelope.');for(const level of floor.building.floors)for(const sh of level.drawing.shapes||[])if(['Room','Obstacle','Furniture'].includes(sh.type)&&!insideFloor(plan,sh))throw Error('Saved floor geometry is outside the supplied envelope.');}
    if(floor.building)coordinationPrisms(plan,floor.building);reconcileBim(plan,floor);for(const level of floor.building?.floors||[])reconcileBim(plan,level.drawing);
    const notes=v.notes??'';if(typeof notes!=='string'||notes.length>4000)throw Error('Invalid notes.');
    // Private blueprints are omitted. Custom icons are bounded raw RGBA pixels, never URLs or executable image markup.
    return {plan,drawings,notes};
  }
  root.SriRangaPlanner=Object.freeze({modes,fields,groups,groupMap,defaults,normalize,calculate,diagrams,validateDiagrams,importProject,nodeTypes,shapeTypes,linkStyles,portIds,linkKey,diagramNames,disclaimer,floorGeometry,floorOutline,outlineContains,insideFloor,roomSize,measuredRoom,blueprintGeometry,roomOverlaps,iconSide,iconLimit,validIconPixels,engineeringSettings,engineeringAnalysis,detectWallCandidates,recognizeLayout,parseDxf,parseIfc,placeBuildingIfc,placeDxf,cadUnits,shapeLimit,officeProgram,officeLayout,layoutSummary,roomUses,furnitureKinds,suggestChannels,suggestApPlacement,linkedGeometry,parseOcrTsv,semanticOcr,buildingLimits,buildingSettings,captureStorey,buildingRoutes,bimMaterials,bimProps,hostedOpenings,reconcileBim,bimRoomSchedule,segmentSolid,buildingSolids,buildingRf,buildingClashes,serviceKinds,coordinationPrisms,coordinationAnalysis,prismDistance,suggestTrayAssignments,prismOverlap,cableSpec,bendReview,rfPathStudy,fittingKinds,rackKinds,fittingReview,segregationReview,rackReview,pullingReview,systemTargets,profilePorts,pruneSystems,rackSystemsReview,suggestPortAllocation,equipmentLibrary,suggestRackPlacement,networkPathReview,modelObjects,moveModelObject});
})(globalThis);
