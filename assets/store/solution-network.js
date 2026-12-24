/* Optional network engineering records. Manufacturer faceplates are original
   schematics of modeled interfaces, not mechanical drawings or live state. */
(function(root){
  'use strict';
  const M=root.SriRangaPlanner;
  const models={
    'cisco-9200l-24t':{f:10000,alias:i=>'Gi 1/0/'+i,fa:i=>'Uplink '+i,rear:'Two PSU bays; installed modules and feeds require verification.',source:'https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9200/hardware/install/b-c9200-hig/product_overview.html'},
    'hpe-jl682a':{f:10000,fa:i=>'SFP+ '+(24+i),rear:'AC input; verify installed supply.',source:'https://instant-on.hpe.com/files/DS_AIO_1930SwitchSeries.pdf'},
    'tpl-sg3428xmp-v1':{f:10000,poe:24,fa:i=>'SFP+ '+(24+i),rear:'AC input; verify regional hardware revision.',source:'https://www.tp-link.com/us/business-networking/poe-switch/tl-sg3428xmp/v1/'},
    'dlink-1210-28p-me':{f:1000,poe:24,fa:i=>'SFP '+(24+i),rear:'AC input; verify hardware and revision.',source:'https://support.dlink.com/resource/products/DGS-1210-ME-SERIES/REVB/DGS-1210-ME-SERIES_REVB_DATASHEET_1.02_EN_US.pdf'},
    'ubi-usw-24-poe':{f:1000,poe:16,fa:i=>'SFP '+(24+i),rear:'AC input.',source:'https://dl.ui.com/qsg/USW-24-POE/USW-24-POE_EN.html'},
    'ubi-usw-pro-24':{f:10000,poe:16,poePlus:24,fa:i=>'SFP+ '+(24+i),rear:'AC input and proprietary DC RPS connector; external RPS not assumed.',source:'https://dl.ui.com/qsg/USW-Pro-24-POE/USW-Pro-24-POE_EN.html'},
    'forti-fg100f':{f:10000,alias:i=>i<=12?'LAN '+i:['WAN 1','WAN 2','DMZ'][i-13],fa:i=>'FortiLink X'+i,rear:'Dual AC inputs; installed independent feeds require verification.',source:'https://docs.fortinet.com/document/fortigate/7.0.8/hardware-acceleration/47902/fortigate-100f-and-101f-fast-path-architecture'},
    'sophos-xgs2100':{f:1000,fa:i=>'F'+i,rear:'AC input; optional external redundant supply is not assumed.',source:'https://docs.sophos.com/nsg/hardware/quickstart/xgs/sophos-quick-start-guide-xgs-2100-2300-3100-3300.pdf'}
  };
  function faceplate(t,p){
    const r=t?.modelRef,m=r&&models[r.template],d=r&&M.equipmentLibrary.find(x=>x.id===r.template);
    if(!m||!d||r.brand!==d.brand||r.model!==d.model||r.revision!==d.revision||t.kind!==d.kind||!p||p.copper!==d.copper||p.fibre!==d.fibre)return null;
    const ports={};
    for(let i=1;i<=p.copper;i++)ports['C'+i]={alias:m.alias?.(i)||'Port '+i,mbps:1000,group:r.template==='forti-fg100f'&&i>12?(i===15?'DMZ':'WAN'):i<=m.poe?'PoE+':i<=m.poePlus?'PoE++':'Copper'};
    for(let i=1;i<=p.fibre;i++)ports['F'+i]={alias:m.fa?.(i)||'SFP '+i,mbps:m.f,group:r.template==='forti-fg100f'?'FortiLink SFP+':m.f===10000?'SFP+':'SFP'};
    return {model:d.brand+' '+d.model,source:m.source,rear:m.rear,ports};
  }
  const key=e=>e.profile+'/'+e.port,blank=()=>({rates:[],groups:[],vlans:[],bindings:[],avoid:[]});
  const speeds=Object.freeze([10,100,1000,2500,5000,10000,25000,40000,50000,100000]);
  const endpointPair=c=>[c.from.profile,c.to.profile].sort().join('|');
  function circuits(profiles,connections,targets){
    const pm=new Map(profiles.map(p=>[p.id,p])),tm=new Map(targets.map(t=>[t.key,t])),peer=new Map(),segments=new Map(),out=[],seenCircuits=new Set(),pass=p=>tm.get(pm.get(p)?.target)?.kind==='Patch panel';
    for(const c of connections){segments.set(c.id,[c.id,...[key(c.from),key(c.to)].sort()]);peer.set(key(c.from),{e:c.to,c});peer.set(key(c.to),{e:c.from,c});}
    const describe=e=>{const p=pm.get(e.profile),t=tm.get(p.target),o=faceplate(t,p)?.ports[e.port];return {label:t.label+' / '+(o?o.alias+' ('+e.port+')':e.port),mbps:o?.mbps??null};};
    for(const p of profiles.filter(p=>!pass(p.id)))for(const port of M.profilePorts(p,tm.get(p.target))){
      const from={profile:p.id,port},visited=new Set(),cables=[];let at=from,to=null;
      while(at&&!visited.has(key(at))){visited.add(key(at));const n=peer.get(key(at));if(!n)break;cables.push(n.c.id);
        if(!pass(n.e.profile)){to=n.e;break;}
        at={profile:n.e.profile,port:({C:'B',B:'C',F:'R',R:'F'})[n.e.port[0]]+n.e.port.slice(1)};
      }
      if(!to||from.profile===to.profile)continue;
      const ordered=cables.slice().sort(),id=ordered[0],signature=JSON.stringify([[from,to].map(e=>{const p=pm.get(e.profile),t=tm.get(p.target);return [key(e),p.target,t.modelRef?.template||'',t.modelRef?.revision||''];}).sort((a,b)=>a[0].localeCompare(b[0])),ordered.map(id=>segments.get(id))]);
      if(seenCircuits.has(signature))continue;seenCircuits.add(signature);
      const a=describe(from),b=describe(to),caps=[a.mbps,b.mbps].filter(x=>x!==null);
      out.push({id,signature,from,to,cables:ordered,label:a.label+' ↔ '+b.label,maxMbps:caps.length?Math.min(...caps):null,knownEnds:caps.length,medium:port[0]==='C'?'copper':'fibre'});
    }
    return out.sort((a,b)=>a.label.localeCompare(b.label)||a.id.localeCompare(b.id));
  }
  const fail=m=>{throw Error(m);};
  const integer=(v,a,b)=>Number.isInteger(v)&&v>=a&&v<=b;
  const number=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b;
  const label=v=>typeof v==='string'&&v.trim().length>0&&v.length<=70;
  const idOK=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(v);
  function ip(v){
    if(typeof v!=='string'||!/^\d{1,3}(\.\d{1,3}){3}$/.test(v))fail('Enter an IPv4 address in dotted decimal.');
    const a=v.split('.').map(Number);if(a.some(n=>n>255))fail('IPv4 octets must be 0–255.');
    return a.reduce((n,x)=>n*256+x,0);
  }
  const ipText=n=>[24,16,8,0].map(b=>(n>>>b)&255).join('.');
  const privateRanges=[[ip('10.0.0.0'),ip('10.255.255.255')],[ip('172.16.0.0'),ip('172.31.255.255')],[ip('192.168.0.0'),ip('192.168.255.255')]];
  function cidr(v){
    if(typeof v!=='string'||!/^\d{1,3}(\.\d{1,3}){3}\/\d{1,2}$/.test(v))fail('Enter a private IPv4 CIDR, for example 10.20.0.0/24.');
    const [addr,prefix]=v.split('/'),start=ip(addr),bits=Number(prefix),size=2**(32-bits),end=start+size-1;
    if(!integer(bits,8,30)||start%size!==0||!privateRanges.some(([a,b])=>start>=a&&end<=b))fail('CIDR must be network-aligned, /8–/30, entirely within RFC 1918 private space.');
    return {start,end,size,bits,text:ipText(start)+'/'+bits};
  }
  const overlaps=(a,b)=>a.start<=b.end&&b.start<=a.end;
  function vlan(v){
    if(!v||!integer(v.vid,1,4094)||!label(v.label)||!integer(v.hosts,0,16777212))fail('VLAN ID must be 1–4094; enter a name and nonnegative host count.');
    const c=cidr(v.cidr),g=ip(v.gateway);
    if(g<=c.start||g>=c.end)fail('Gateway must be a usable address inside the subnet.');
    const start=v.dhcpStart??'',end=v.dhcpEnd??'';
    if(typeof start!=='string'||typeof end!=='string'||Boolean(start)!==Boolean(end))fail('Enter both DHCP endpoints or leave both blank.');
    if(start){const a=ip(start),b=ip(end);if(a<=c.start||b>=c.end||a>b||g>=a&&g<=b)fail('DHCP range must be ordered, inside usable addresses and exclude the gateway.');}
    return {vid:v.vid,label:v.label.trim(),cidr:c.text,gateway:ipText(g),dhcpStart:start?ipText(ip(start)):'',dhcpEnd:end?ipText(ip(end)):'',hosts:v.hosts};
  }
  function validate(plan,profiles,connections,targets){
    if(!plan||typeof plan!=='object'||Array.isArray(plan))fail('Invalid network planning records.');
    for(const [k,max] of [['rates',240],['groups',120],['vlans',128],['bindings',480],['avoid',128]])if(!Array.isArray(plan[k])||plan[k].length>max)fail('Invalid or excessive '+k+' records.');
    const cm=new Map(circuits(profiles,connections,targets).map(c=>[c.id,c])),pm=new Map(profiles.map(p=>[p.id,p])),tm=new Map(targets.map(t=>[t.key,t])),unique=new Set();
    const rates=plan.rates.map(r=>{const c=cm.get(r?.circuit);if(!c||r.signature!==c.signature||unique.has(r.circuit)||!speeds.includes(r.mbps)||c.maxMbps!==null&&r.mbps>c.maxMbps||!number(r.demandMbps,0,1000000)||typeof r.verified!=='boolean')fail('Link rating is missing, stale, duplicated or exceeds a known endpoint ceiling.');unique.add(r.circuit);return {circuit:r.circuit,signature:r.signature,mbps:r.mbps,demandMbps:r.demandMbps,verified:r.verified};});
    const rm=new Map(rates.map(r=>[r.circuit,r])),members=new Set();unique.clear();
    const groups=plan.groups.map(g=>{if(!g||!idOK(g.id)||unique.has(g.id)||!label(g.label)||!['lacp','static'].includes(g.mode)||!Array.isArray(g.members)||g.members.length<2||g.members.length>16||!integer(g.minLinks,1,g.members.length)||!number(g.demandMbps,0,1000000)||typeof g.verified!=='boolean')fail('Enter an aggregation with 2–16 rated members and a valid minimum active link count.');unique.add(g.id);
      let pair,medium,rate;for(const id of g.members){const c=cm.get(id),r=rm.get(id);if(!r||!c||members.has(id))fail('Aggregation members must be rated and belong to one group only.');members.add(id);if(pair===undefined){pair=endpointPair(c);medium=c.medium;rate=r.mbps;}else if(pair!==endpointPair(c)||medium!==c.medium||rate!==r.mbps)fail('Aggregation members must connect the same two devices with equal rate and medium.');}
      for(const id of g.members)for(const e of [cm.get(id).from,cm.get(id).to])if(!['Switch','Router','Firewall','Server','Storage','NAS'].includes(tm.get(pm.get(e.profile).target)?.kind))fail('Choose aggregation-capable equipment profiles, not end-user or passive ports.');
      return {id:g.id,label:g.label.trim(),mode:g.mode,members:[...g.members],minLinks:g.minLinks,demandMbps:g.demandMbps,verified:g.verified};});
    const avoid=plan.avoid.map(x=>cidr(x).text);if(new Set(avoid).size!==avoid.length)fail('Remove duplicate excluded networks.');
    const blocked=avoid.map(cidr);unique.clear();
    const vlans=plan.vlans.map(v=>{const o=vlan(v),c=cidr(o.cidr);if(unique.has(o.vid)||blocked.some(b=>overlaps(c,b)))fail('VLAN ID is duplicated or subnet overlaps another planned/excluded network.');unique.add(o.vid);blocked.push(c);return o;});
    const vids=new Set(vlans.map(v=>v.vid));unique.clear();
    const bindings=plan.bindings.map(b=>{const p=pm.get(b?.profile);if(!b||!p||tm.get(p.target)?.kind==='Patch panel'||!M.profilePorts(p,tm.get(p.target)).includes(b.port)||unique.has(key(b))||!['access','trunk'].includes(b.mode)||!Array.isArray(b.vlans)||!b.vlans.length||b.vlans.length>128||new Set(b.vlans).size!==b.vlans.length||b.vlans.some(v=>!vids.has(v))||!integer(b.native,0,4094)||b.mode==='access'&&(b.vlans.length!==1||b.native!==b.vlans[0])||b.mode==='trunk'&&b.native!==0&&!b.vlans.includes(b.native))fail('Port binding must reference a real active port and existing VLANs; access uses one untagged VLAN, trunk native must be allowed or 0.');unique.add(key(b));return {profile:b.profile,port:b.port,mode:b.mode,vlans:[...b.vlans].sort((a,b)=>a-b),native:b.native};});
    const base={rates,groups,vlans,bindings,avoid};return {...base,...root.SriRangaAdvancedNetwork.validate(plan,base,profiles,connections,targets)};
  }
  function prune(plan,profiles,connections,targets){
    const cm=new Map(circuits(profiles,connections,targets).map(c=>[c.id,c])),pm=new Map(profiles.map(p=>[p.id,p])),tm=new Map(targets.map(t=>[t.key,t]));
    const rates=plan.rates.filter(r=>{const c=cm.get(r.circuit);return c&&r.signature===c.signature&&(c.maxMbps===null||r.mbps<=c.maxMbps);}),rm=new Map(rates.map(r=>[r.circuit,r]));
    const groups=plan.groups.filter(g=>g.members.every(id=>rm.has(id)&&[cm.get(id).from,cm.get(id).to].every(e=>['Switch','Router','Firewall','Server','Storage','NAS'].includes(tm.get(pm.get(e.profile).target)?.kind)))&&new Set(g.members.map(id=>rm.get(id).mbps)).size===1);
    const bindings=plan.bindings.filter(b=>{const p=pm.get(b.profile),t=p&&tm.get(p.target);return p&&t&&t.kind!=='Patch panel'&&M.profilePorts(p,t).includes(b.port);});
    return root.SriRangaAdvancedNetwork.prune({...plan,rates,groups,bindings},profiles,connections,targets);
  }
  function suggest(pool,requests,existing,avoid,growth,reserve){
    const range=cidr(pool);
    if(!Array.isArray(requests)||!requests.length||requests.length+existing.length>128||!integer(growth,0,300)||!integer(reserve,0,1024))fail('Enter 1–128 total VLANs, growth 0–300%, and 0–1024 static addresses per VLAN.');
    const used=new Set(existing.map(v=>v.vid)),blocked=[...existing.map(v=>cidr(v.cidr)),...avoid.map(cidr)];
    const rows=requests.map(r=>{if(!integer(r.vid,1,4094)||used.has(r.vid)||!label(r.label)||!integer(r.hosts,1,1000000))fail('Enter distinct unused VLAN IDs, names and positive host counts.');used.add(r.vid);const hosts=Math.ceil(r.hosts*(1+growth/100)),size=2**Math.ceil(Math.log2(hosts+reserve+3));return {...r,hosts,size};}).sort((a,b)=>b.size-a.size||a.vid-b.vid);
    return rows.map(r=>{let start=Math.ceil(range.start/r.size)*r.size;for(const b of blocked.slice().sort((a,b)=>a.start-b.start)){if(b.end<start)continue;if(b.start>start+r.size-1)break;start=Math.ceil((b.end+1)/r.size)*r.size;}
      if(start+r.size-1>range.end)fail('Address pool cannot accommodate every VLAN. Use a larger aligned private pool or reduce requirements.');
      const end=start+r.size-1;blocked.push({start,end});return vlan({vid:r.vid,label:r.label,hosts:r.hosts,cidr:ipText(start)+'/'+(32-Math.log2(r.size)),gateway:ipText(start+1),dhcpStart:ipText(start+2+reserve),dhcpEnd:ipText(end-1)});});
  }
  function review(plan,profiles,connections,targets){
    const cs=circuits(profiles,connections,targets),cm=new Map(cs.map(c=>[c.id,c])),rm=new Map(plan.rates.map(r=>[r.circuit,r])),grouped=new Set(plan.groups.flatMap(g=>g.members)),bm=new Map(plan.bindings.map(b=>[key(b),b]));
    const config=b=>b?b.mode+' · VLAN '+b.vlans.join(', ')+' · '+(b.native?'untagged '+b.native:'tagged only'):'Not assigned';
    const equal=(a,b)=>a.mode===b.mode&&a.native===b.native&&a.vlans.join()===b.vlans.join();
    return {circuits:cs.map(c=>{const rate=rm.get(c.id),a=bm.get(key(c.from)),b=bm.get(key(c.to)),inGroup=grouped.has(c.id),issues=[];
      if(!rate)issues.push('Link speed not entered.');else{if(!rate.verified)issues.push('Assumed speed; verify negotiated rate.');if(!c.knownEnds)issues.push('Neither endpoint has a matched OEM rate ceiling.');else if(c.knownEnds===1)issues.push('One endpoint ceiling is unknown.');if(!inGroup&&rate.demandMbps>rate.mbps)issues.push('Directional demand exceeds link rate.');}
      const vlanIssue=!a||!b?'One or both port assignments missing.':!equal(a,b)?'Port VLAN mode, allowed set or native VLAN differs; review intended tagging.':'Entered port assignments agree.';
      return {...c,rate,inGroup,utilizationPct:rate&&!inGroup?100*rate.demandMbps/rate.mbps:null,headroomMbps:rate&&!inGroup?rate.mbps-rate.demandMbps:null,issues,vlanIssue,vlanWarning:!a||!b||!equal(a,b),fromConfig:config(a),toConfig:config(b)};}),
      groups:plan.groups.map(g=>{const member=rm.get(g.members[0]).mbps,normal=g.members.length*member,surviving=g.members.length-1,failover=surviving>=g.minLinks?surviving*member:0,issues=[];
      if(!g.verified||g.members.some(id=>!rm.get(id).verified))issues.push('Member rates, peer aggregation support, duplex or group configuration not confirmed.');if(g.demandMbps>normal)issues.push('Demand exceeds aggregate capacity.');if(g.demandMbps>failover||!failover)issues.push('Single-member outage fails capacity or minimum-link requirement.');
      const ends=[cm.get(g.members[0]).from.profile,cm.get(g.members[0]).to.profile];for(const endpoint of ends){const bindings=g.members.map(id=>{const c=cm.get(id);return bm.get(key(c.from.profile===endpoint?c.from:c.to));});if(bindings.some(b=>!b)||bindings.some(b=>!equal(b,bindings[0])))issues.push('Member VLAN settings missing or inconsistent at one peer.');}
      return {...g,normal,failover,singleFlow:member,utilizationPct:100*g.demandMbps/normal,headroomMbps:normal-g.demandMbps,failoverHeadroomMbps:failover-g.demandMbps,issues,labelledMembers:g.members.map(id=>cm.get(id).label)};}),
      vlans:plan.vlans.map(v=>{const c=cidr(v.cidr),available=c.size-3,dhcp=v.dhcpStart?ip(v.dhcpEnd)-ip(v.dhcpStart)+1:0,issues=[];if(v.hosts>available)issues.push('Host requirement exceeds available addresses after gateway.');if(dhcp&&v.hosts>dhcp)issues.push('DHCP pool smaller than total planned hosts; confirm static allocation.');if(v.vid===1)issues.push('Review use of default VLAN 1.');return {...v,network:ipText(c.start),broadcast:ipText(c.end),available,dhcp,issues};})};
  }
  function reportRows(value){
    const s=value.systems,plan=s.networkPlan,targets=M.systemTargets(value),r=review(plan,s.profiles,s.connections,targets),msg=x=>x.join(' ')||'No entered-limit conflict detected.';
    return [
      ['Uplink capacity screening',[['Scope','Rated directional line rate, not measured throughput; known OEM endpoint ceilings only. Passive continuity excludes unconnected segments. Aggregated member demand counted at group level.'],...r.circuits.map(c=>[c.label,(c.rate?c.rate.mbps+' Mbps '+(c.rate.verified?'user-confirmed':'assumed')+'; '+(c.inGroup?'group member':c.rate.demandMbps+' Mbps directional demand; '+c.utilizationPct.toFixed(1)+'% utilization; '+c.headroomMbps+' Mbps headroom'):'No rate entered')+'; '+c.cables.length+' cable(s); '+msg(c.issues)])]],
      ['Link aggregation screening',[['Scope','Equal-speed parallel members between two devices; ideal aggregate capacity and single-member loss, not guaranteed hashing, multi-chassis LAG, protocol negotiation or actual throughput.'],...r.groups.flatMap(g=>[[g.label,g.mode.toUpperCase()+'; '+g.normal+' Mbps normal, '+g.failover+' Mbps after one member loss, '+g.singleFlow+' Mbps single-flow ceiling; demand '+g.demandMbps+' Mbps; min '+g.minLinks+' links; '+msg(g.issues)],...g.labelledMembers.map(m=>['Member',m])])]],
      ['VLAN and IPv4 address plan',[['Scope','One private IPv4 routing domain, no overlapping subnets; address reservations and tagging intentions only. No switch/firewall configuration or security policy applied.'],...plan.avoid.map(c=>['Excluded existing network',c]),...r.vlans.map(v=>['VLAN '+v.vid+' · '+v.label,v.cidr+'; network '+v.network+'; broadcast '+v.broadcast+'; gateway '+v.gateway+'; DHCP '+(v.dhcpStart?v.dhcpStart+'–'+v.dhcpEnd:'not entered')+'; '+v.hosts+' hosts, '+v.available+' assignable after gateway; '+msg(v.issues)]),...plan.bindings.map(b=>{const p=s.profiles.find(p=>p.id===b.profile),t=targets.find(t=>t.key===p.target);return [t.label+' / '+b.port,b.mode+' VLAN '+b.vlans.join(', ')+'; '+(b.native?'untagged '+b.native:'tagged only')];}),...r.circuits.filter(c=>c.vlanWarning).map(c=>['Tagging review · '+c.label,c.vlanIssue])]]
      ,...root.SriRangaAdvancedNetwork.reportRows(value)
    ];
  }
  root.SriRangaNetworkPlanner=Object.freeze({faceplate,circuits,blank,speeds,validate,prune,suggest,review,reportRows});
})(typeof window!=='undefined'?window:globalThis);
