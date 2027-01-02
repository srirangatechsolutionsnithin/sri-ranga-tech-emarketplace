/* Same-origin page navigation. API endpoints and authorization remain separate.
   Only known page names are accepted; authentication fragments are never promoted to URLs. */
(() => {
  'use strict';
  const store = Object.freeze({
    home: '/', products: '/catalogue', services: '/services', saved: '/saved-items',
    tools: '/planning-tools', audit: '/network-audit', quote: '/quote',
    'solution-network': '/solutions/network', 'solution-wireless': '/solutions/wireless',
    'solution-server': '/solutions/server', 'solution-cctv': '/solutions/cctv',
    'solution-firewall': '/solutions/firewall', 'solution-small': '/solutions/small',
    'solution-growing': '/solutions/growing', 'solution-enterprise': '/solutions/enterprise'
  });
  const portals = {
    account: { home:'home', inbox:'notifications', new:'request-quote', rfqs:'requests', quotes:'quotations',
      orders:'orders', invoices:'invoices', requirements:'requirements', assessment:'network-assessment',
      support:'support', service:'warranty-amc', team:'team', profile:'profile', verify:'verification',
      agree:'agreements', privacy:'privacy' },
    admin: { overview:'overview', rfqs:'rfqs-quotations', orders:'orders-invoices', customers:'customers',
      organisations:'organisations', assessments:'assessments', payments:'payments', products:'products',
      vendors:'vendors', stock:'stock', pricehistory:'supplier-prices', assets:'photos', receipts:'goods-receipts',
      support:'support', service:'warranty-amc', solution:'solution-engineering', framework:'framework',
      reports:'reports', audit:'audit-log', trust_verify:'gst-review', trust_agree:'agreements',
      trust_evidence:'audit-log-requests', trust_compliance:'compliance' }
  };
  const sections = {
    account:{support:['new','tickets'],service:['warranty','amc'],assessment:['new','list']},
    admin:{reports:['sales','gst','perf','margin','service','email'],payments:['list','details'],
      service:['amc','war','req'],framework:['check','tax','matrix','map','scen'],
      solution:['req','cls','ana','crs','des','aud'],assets:['product','service']}
  };
  const photoWorkflows=['accept','approve','processing','problems','drive','requests','catalogue'];
  const defaultTab = {account:'home', admin:'overview'};
  const own = (o,k) => Object.hasOwn(o,k);
  const slug = v => typeof v === 'string' && /^[a-z][a-z0-9_-]{0,39}$/.test(v) ? v : '';
  const trim = p => p.length > 1 ? p.replace(/\/$/, '') : p;
  const pathKey = (map,p) => Object.keys(map).find(k=>map[k]===p);
  const legacyStore = h => h === 'solutions' ? 'tools' : own(store,h) ? h : '';
  const storeKey = () => legacyStore(location.hash.slice(1)) ||
    pathKey(store,trim(location.pathname)) || 'home';
  const section = () => slug(new URLSearchParams(location.search).get('section'));
  const workflow = () => slug(new URLSearchParams(location.search).get('workflow'));
  const validFilter = (tab,q) => ({rfqs:'status=pending',orders:'status=unpaid',service:'filter=due_30d'}[tab] === q ? q : '');
  const readPortal = area => {
    const map=portals[area], prefix='/'+area+'/', path=trim(location.pathname);
    const old=location.hash.slice(1).split('?');
    const legacy=own(map,old[0]) && old.length<=2;
    const tab=legacy?old[0]:pathKey(map,path.startsWith(prefix)?path.slice(prefix.length):'')||defaultTab[area];
    const q=new URLSearchParams(location.search);
    const filter=legacy?old[1]||'':q.has('status')?'status='+q.get('status'):q.has('filter')?'filter='+q.get('filter'):'';
    const selectedFilter=area==='admin'?validFilter(tab,filter):'';
    return {tab, section:selectedFilter==='filter=due_30d'?'amc':legacy?'':section(), workflow:legacy?'':workflow(), filter:selectedFilter, legacy};
  };
  const portalPath = (area,tab,opts={}) => {
    const map=portals[area]; if(!own(map,tab)) return '/'+area+'/';
    const q=new URLSearchParams(), filter=area==='admin'?validFilter(tab,opts.filter):'';
    if(filter){const [k,v]=filter.split('=');q.set(k,v);}
    const selected=filter==='filter=due_30d'?'amc':opts.section;
    if(sections[area][tab]?.includes(selected))q.set('section',selected);
    if(area==='admin'&&tab==='assets'&&photoWorkflows.includes(opts.workflow))q.set('workflow',opts.workflow);
    return '/'+area+'/'+map[tab]+(q.size?'?'+q:'');
  };
  const write = (url,replace=false) => {
    if(url===location.pathname+location.search+location.hash)return false;
    history[replace?'replaceState':'pushState'](null,'',url);
    return true;
  };
  const writePortal = (area,tab,opts={}) => {
    if(!own(portals[area],tab))return;
    const prior=readPortal(area), same=prior.tab===tab;
    // Preserve invitation/verification/reset fragments until their original handlers consume them.
    if(location.hash.includes('=')&&!prior.legacy)return;
    write(portalPath(area,tab,{
      section:opts.section??(same?prior.section:''),
      workflow:opts.workflow??(same?prior.workflow:''),
      filter:opts.filter??(same?prior.filter:'')
    }),!!opts.replace);
  };
  const navStore = (key,replace=false) => {
    key=legacyStore(key);if(!key)return;
    if(write(store[key],replace))window.dispatchEvent(new Event('sr-page-route'));
  };
  window.SRTSPageRoutes = Object.freeze({storeKey,navStore,readPortal,portalPath,writePortal,section,workflow});
  // Do not intercept links on other HTML documents (product pages, portals, policies).
  // Storefront is identified by its own views once the document is parsed.
  const isStore = () => !!document.getElementById('v-home');
  let lastStore = '';
  const syncStore = () => {
    if(!isStore())return;
    const key=storeKey(), old=legacyStore(location.hash.slice(1));
    if(old || /^\/marketplace\/?$/.test(location.pathname) || (pathKey(store,trim(location.pathname)) && location.pathname!==store[key])) {
      // Keep unrelated query strings/fragments when merely entering an already clean route.
      write(store[key]+location.search+(old?'':location.hash),true);
    }
    if(lastStore!==key){lastStore=key;window.dispatchEvent(new Event('sr-page-route'));}
  };
  // Initial canonicalization occurs before any view scripts execute.
  const initial=legacyStore(location.hash.slice(1));
  if((initial||/^\/marketplace\/?$/.test(location.pathname)||(pathKey(store,trim(location.pathname))&&location.pathname!==store[storeKey()])) &&
      (location.pathname==='/'||/^\/marketplace\/?$/.test(location.pathname)||pathKey(store,trim(location.pathname)))) {
    write(store[storeKey()]+location.search+(initial?'':location.hash),true);
  }
  lastStore=storeKey();
  addEventListener('sr-page-route',()=>{lastStore=storeKey();});
  addEventListener('popstate',syncStore);
  addEventListener('hashchange',syncStore);
  // Let existing delegated product/category/brand handlers run before page links.
  window.addEventListener('click',e=>{
    if(!isStore()||e.defaultPrevented||e.button||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
    const a=e.target.closest?.('a[href]');if(!a||a.hasAttribute('download')||(a.target&&a.target!=='_self'))return;
    const u=new URL(a.href,location.href);
    if(u.origin!==location.origin||u.search||u.hash&&!legacyStore(u.hash.slice(1)))return;
    const key=u.hash?legacyStore(u.hash.slice(1)):pathKey(store,trim(u.pathname));
    if(!key||(!pathKey(store,trim(u.pathname))&&!/^\/marketplace\/?$/.test(u.pathname)))return;
    e.preventDefault();navStore(key);
  });
})();
