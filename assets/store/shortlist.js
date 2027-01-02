/* Service cards, browser-local shortlist and verified comparison. Loaded before store.js; functions use the existing catalogue and quote state when called. */
function scard(x){const sv=wish.includes(x.id),inC=cmp.includes(x.id);return `<article class="card pc svc-product-card ticks">
<div class="pc-media">${window.SRTSCardGallery?.markup(photo(x),x,IM,IS,B,PH,esc)??photo(x)}<div class="pc-strip"><span class="pc-cat">${esc(x.sec)}</span><span class="pc-flag q">Service</span></div></div>
<div class="pc-body"><span class="kicker">Service · ${esc(x.sec)}</span><h3 class="pc-name">${esc(x.n)}</h3><p class="pc-desc">${esc(x.d)}</p><p class="pc-meta">Billed ${esc(x.u)} · SAC ${esc(x.sac)} · GST ${Math.round(x.gst*100)}%</p></div>
<div class="pc-foot"><div class="pc-price"><span class="q">Priced on quotation</span></div><button type="button" class="btn s" data-add="${esc(x.id)}">Add to quote</button></div><div class="pc-tools"><button type="button" data-cmp="${esc(x.id)}" aria-pressed="${inC}">${inC?'Remove compare':'Compare'}</button><button type="button" data-wish="${esc(x.id)}" aria-pressed="${sv}" aria-label="${sv?'Remove from saved items':'Save for later'}">${sv?'Saved':'Save'}</button></div></article>`}
let savedFilter='all';
function paintSavedButtons(){ $$('[data-wish]').forEach(b=>{const on=wish.includes(b.dataset.wish);b.setAttribute('aria-pressed',String(on));b.setAttribute('aria-label',on?'Remove from saved items':'Save for later');b.textContent=on?'Saved':'Save'});const count=$('#saved-count');if(count)count.textContent=wish.length; }
function drawSaved(){const list=$('#saved-list');if(!list)return;const live=new Set([...P,...S].map(x=>x.id));const rows=wish.filter(id=>savedFilter==='all'||(savedFilter==='service')===id.startsWith('SV-'));$('#saved-summary').textContent=rows.length+' saved '+(rows.length===1?'item':'items');$$('[data-saved-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.savedFilter===savedFilter)));list.innerHTML=rows.map(id=>{const x=live.has(id)?byId[id]:null;return x?(id.startsWith('SV-')?scard(x):pcard(x)):`<article class="card"><h3>Item unavailable</h3><p>${esc(id)}</p><p class="note">This item is not currently in the catalogue.</p><button type="button" class="btn s o" data-wish="${esc(id)}" aria-pressed="true">Remove saved item</button></article>`}).join('')||'<div class="card empty col-all"><h3>No saved items</h3><p>Save products and services to revisit or request a quote later.</p><div class="actions"><a class="btn s" href="/catalogue">Browse products</a><a class="btn s o" href="/services">Browse services</a></div></div>';paintSavedButtons()}
document.addEventListener('click',e=>{const b=e.target.closest('[data-saved-filter]');if(b){savedFilter=b.dataset.savedFilter;drawSaved()}});
addEventListener('storage',e=>{if(window.SRAccountWorkspace?.status==='guest'&&e.key==='sr_wish'){wish=validWish(ls.g('sr_wish',[]));paintSavedButtons();if(SRTSPageRoutes.storeKey()==='saved')drawSaved()}});
const isComparedService=x=>x.id.startsWith('SV-');
function comparisonKind(items){return items.every(isComparedService)?'services':items.some(isComparedService)?'items':'products'}
let comparisonVersion=0,comparisonResize;
function openComparison(){const dialog=$('#dlg'),L=cmp.map(i=>byId[i]).filter(Boolean),version=++comparisonVersion;if(L.length<2)return;
comparisonResize?.disconnect();comparisonResize=null;
const continuing=dialog.open&&dialog.classList.contains('comparison-dialog'),oldScroll=continuing?dialog.querySelector('.compare-scroll'):null;
const scrollLeft=oldScroll?.scrollLeft||0,scrollTop=oldScroll?.scrollTop||0,differences=continuing&&!!dialog.querySelector('#compare-differences')?.checked;
dialog.classList.remove('product-detail-dialog');dialog.classList.add('comparison-dialog');
const kind=comparisonKind(L),hasServices=kind!=='products',hasProducts=kind!=='services',NA=Symbol('not applicable');
const identification=[...(hasServices?[['Name',x=>x.n]]:[]),...(kind==='items'?[['Type',x=>isComparedService(x)?'Service':'Product']]:[]),...(hasProducts?[['Brand',x=>isComparedService(x)?NA:x.br],['Model',x=>isComparedService(x)?NA:x.m]]:[]),['Category',x=>x.sec],['SKU',x=>x.id],['Overview',x=>x.d]];
const ordering=[['Indicative price',x=>x.p?inr(x.p):'Quote required'],[kind==='products'?'HSN / GST':kind==='services'?'SAC / GST':'HSN or SAC / GST',x=>(isComparedService(x)?x.sac:x.hsn)+' / '+Math.round(x.gst*100)+'%'],...(hasServices?[['Billed per',x=>isComparedService(x)?x.u:NA]]:[]),['Minimum order',x=>x.mq||1],...(hasProducts?[['Availability',x=>isComparedService(x)?NA:x.av],['Warranty',x=>isComparedService(x)?NA:x.w]]:[])];
const basics=[['Identification',identification],['Ordering',ordering]];
// Keep short facts centered, but preserve the reading alignment of prose.
const shortValue=v=>{if(v===NA||v==null||v==='')return true;const t=String(v).trim();return t.length<=64&&t.split(/\s+/).length<=7&&!/[.!?]\s+\S|[\r\n]/.test(t)};
const cellRow=(name,values)=>{
  const known=values.filter(v=>v!==NA&&v!==null&&v!==undefined&&v!==''),dif=new Set(known.map(String)).size>1;
  return `<tr role="row" class="${dif?'compare-different':'compare-same'}"><th scope="row" role="rowheader"><span class="compare-label">${esc(name)}</span></th>${values.map(v=>`<td role="cell" class="${dif?'diff ':''}${shortValue(v)?'compare-value-short':'compare-value-long'}">${v===NA?'<span class="note compare-status">Not applicable</span>':v===null||v===undefined||v===''?'<span class="note compare-status">Not verified</span>':esc(v)}</td>`).join('')}</tr>`
};
const group=(name,rows)=>`<tr class="compare-group" role="row"><th scope="row" role="rowheader"><span class="compare-label">${esc(name)}</span></th><td colspan="${L.length}" aria-hidden="true"></td></tr>${rows.join('')}`;
const messageRow=message=>`<tr role="row" class="compare-message"><td role="cell" colspan="${L.length+1}" aria-live="polite"><span class="compare-label">${esc(message)}</span></td></tr>`;
const preview=x=>window.SRTSCardGallery?.markup(photo(x),x,IM,IS,B,PH,esc,{previewOnly:true})??photo(x);
dialog.innerHTML=`<header class="compare-head"><div><p class="kicker">${kind==='items'?'Product &amp; service':kind==='services'?'Service':'Product'} comparison</p><h3 id="dlgt">Compare ${kind}</h3><p>${L.length} of 4 ${kind} selected</p></div><button type="button" class="compare-close" data-close aria-label="Close comparison">×</button></header>
<div class="compare-controls"><label><input type="checkbox" id="compare-differences"> Show differences only</label><span class="note compare-mobile-note">Compare values below each attribute.${L.length>2?' Scroll or use the arrows to see more items.':''}</span>${L.length>2?'<div class="compare-shift" role="group" aria-label="Browse comparison items"><button type="button" class="btn o s" data-compare-shift="-1" aria-controls="compare-scroll" aria-label="Previous comparison item">‹ Previous</button><button type="button" class="btn o s" data-compare-shift="1" aria-controls="compare-scroll" aria-label="Next comparison item">Next ›</button></div>':''}</div>
<div class="compare-scroll" id="compare-scroll" role="region" tabindex="0" aria-label="${kind} comparison table"><table role="table" class="compare-table" data-count="${L.length}"><thead role="rowgroup">
<tr class="compare-mobile-heading" role="row">${L.map(x=>`<th scope="col" role="columnheader">${esc(x.n)}</th>`).join('')}</tr>
<tr class="compare-overview" role="row"><th scope="col" role="columnheader">Attribute</th>${L.map(x=>`<th scope="col" role="columnheader"><div class="compare-product">${preview(x)}<b>${esc(x.n)}</b><small>${isComparedService(x)?esc(x.sec)+' · '+esc(x.u):esc(x.br)+' · '+esc(x.m)}</small><div class="compare-product-actions"><button type="button" class="btn s" data-add="${esc(x.id)}">Add to quote</button><button type="button" class="btn s o" data-cmp="${esc(x.id)}" aria-label="Remove ${esc(x.n)} from comparison" title="Remove from comparison"><span class="compare-remove-text">Remove</span><span class="compare-remove-icon" aria-hidden="true">×</span></button></div></div></th>`).join('')}</tr></thead>
<tbody role="rowgroup">${basics.map(([name,rows])=>group(name,rows.map(([k,f])=>cellRow(k,L.map(f))))).join('')}</tbody><tbody role="rowgroup" id="compare-tech">${hasProducts?messageRow('Loading verified manufacturer specifications…'):''}</tbody></table></div>
<div class="compare-footer"><p class="note">Highlights show verified differences. Missing values do not imply equality. Confirm configuration and test conditions before ordering.</p><div class="actions"><button type="button" class="btn s" id="shr" aria-label="Copy shareable list">Copy list</button><button type="button" class="btn s o" id="compare-clear" aria-label="Clear comparison">Clear comparison</button></div></div>`;
if(!dialog.open)dialog.showModal();
const scroll=dialog.querySelector('.compare-scroll'),diffToggle=$('#compare-differences');
diffToggle.checked=differences;dialog.classList.toggle('compare-only-differences',differences);
diffToggle.onchange=e=>{dialog.classList.toggle('compare-only-differences',e.target.checked);scroll.scrollTop=0};
scroll.scrollLeft=scrollLeft;scroll.scrollTop=scrollTop;
const prev=dialog.querySelector('[data-compare-shift="-1"]'),next=dialog.querySelector('[data-compare-shift="1"]');
if(prev&&next){
  const update=()=>{prev.disabled=scroll.scrollLeft<=1;next.disabled=scroll.scrollLeft>=scroll.scrollWidth-scroll.clientWidth-1};
  const shift=direction=>{scroll.scrollLeft+=direction*scroll.clientWidth/2;update()};
  prev.onclick=()=>shift(-1);next.onclick=()=>shift(1);
  scroll.addEventListener('scroll',update,{passive:true});
  if(typeof ResizeObserver==='function'){
    const observer=new ResizeObserver(update);comparisonResize=observer;observer.observe(scroll);
    dialog.addEventListener('close',()=>observer.disconnect(),{once:true});
  }
  update();
}
$('#compare-clear').onclick=()=>{if(!canEditWorkspace())return;cmp=[];upd();$$('[data-cmp]').forEach(b=>{b.setAttribute('aria-pressed','false');if(!b.closest('.comparison-dialog'))b.textContent='Compare'});dialog.close()};$('#shr').onclick=async()=>{try{await navigator.clipboard.writeText(L.map(x=>x.n+' ('+x.id+')').join('\n'));$('#shr').textContent='Copied';$('#shr').setAttribute('aria-label','List copied')}catch{toast('Clipboard unavailable. You can select and copy the item names.')}};
if(!hasProducts)return;
Promise.all(L.map(x=>isComparedService(x)?null:window.SRProductDetails?.comparisonTechnical(x).catch(()=>null))).then(records=>{if(version!==comparisonVersion||!dialog.open||!dialog.classList.contains('comparison-dialog'))return;const groups=new Map();records.forEach((record,i)=>{for(const f of record?.specifications||[]){if(typeof f.label!=='string'||typeof f.value!=='string')continue;const g=f.group||'Technical specifications';if(!groups.has(g))groups.set(g,new Map());const rows=groups.get(g),key=f.label; if(!rows.has(key))rows.set(key,L.map(x=>isComparedService(x)?NA:null));rows.get(key)[i]=f.value}});const unchanged=scroll.scrollLeft===Math.min(scrollLeft,Math.max(0,scroll.scrollWidth-scroll.clientWidth))&&scroll.scrollTop===Math.min(scrollTop,Math.max(0,scroll.scrollHeight-scroll.clientHeight));$('#compare-tech').innerHTML=groups.size?[...groups].map(([name,rows])=>group(name,[...rows].map(([label,values])=>cellRow(label,values)))).join(''):messageRow('Manufacturer specifications unavailable for this selection. Open individual product details for documents.');if(continuing&&unchanged){scroll.scrollLeft=scrollLeft;scroll.scrollTop=scrollTop}});
}

function drawServices(){
const q=serviceState.q.toLowerCase();
let rows=S.filter(x=>(!serviceState.c||x.sec===serviceState.c)&&(!q||[x.n,x.sec,x.d,x.sac,x.u].join(' ').toLowerCase().includes(q)));
if(serviceState.s==='category')rows.sort((a,b)=>a.sec.localeCompare(b.sec)||a.n.localeCompare(b.n));else rows.sort((a,b)=>a.n.localeCompare(b.n));
$('#svc-count').textContent=rows.length+' of '+S.length+' services';
const cards=rows.slice(0,serviceState.n).map(scard).join('');
$('#slist').innerHTML=cards+(rows.length>serviceState.n?'<button type="button" class="btn o col-all" id="svc-more">Show more ('+(rows.length-serviceState.n)+' left)</button>':'')||'<div class="card empty col-all"><h3>No services match</h3><p>Try another search or choose all service categories.</p><button type="button" class="btn o s" id="svc-reset">Clear service filters</button></div>';
}

function bindPlanningEstimates(tools){
// A separate native dialog keeps every calculator card at its original
// height and preserves its inputs. The same estimate and quote hand-off are used.
const estimateDialog=$('#estimate-dialog');
let currentEstimate=null;
estimateDialog.addEventListener('close',()=>{if(!estimateDialog.open)currentEstimate=null});
const closeEstimate=()=>{if(estimateDialog.open)estimateDialog.close()};
$('#estimate-close').onclick=closeEstimate;$('#estimate-back').onclick=closeEstimate;
estimateDialog.addEventListener('click',e=>{const r=estimateDialog.getBoundingClientRect();if(e.target===estimateDialog&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))closeEstimate()});
$$('[data-t]').forEach(f=>f.onsubmit=e=>{
  e.preventDefault();
  const v=Object.fromEntries(new FormData(f)),title=f.querySelector('h3').textContent,txt=tools[f.dataset.t](v)+' Indicative only until reviewed by Sri Ranga.';
  currentEstimate={title,txt};$('#estimate-title').textContent=title;$('#estimate-result').textContent=txt;
  if(!estimateDialog.open)estimateDialog.showModal();
});
$('#estimate-add').onclick=async()=>{
  if(!currentEstimate)return;
  const note=(currentEstimate.title+': '+currentEstimate.txt).slice(0,1500);
  try{if(window.SRAccountWorkspace&&window.SRAccountWorkspace.status!=='guest')await window.SRAccountWorkspace.setPlanNote(note);else ls.s('sr_plan',{text:note,t:Date.now()});}catch{toast('Planning note could not be saved. Reload and retry.');return;}const n=document.querySelector('#rf [name=notes]');
  if(n&&!n.value)n.value='Preliminary planning estimate (not a confirmed specification): '+note;
  closeEstimate();toast('Added to your quote notes. Review them before sending.');SRTSPageRoutes.navStore('quote');
};
}
