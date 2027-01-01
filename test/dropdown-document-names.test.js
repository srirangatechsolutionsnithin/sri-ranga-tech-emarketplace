import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import { downloadFilename, attachmentFilename, documentDate } from '../src/documents/filename.js';

const read = path => fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
for (const file of ['account/account.js', 'admin/admin.js', 'assets/store/store.js']) {
  test(file + ' uses shared dropdowns, preserves native values and shows contextual empty states', async () => {
    const dom = new JSDOM('<main id="solution-workspace"><form><label><span>Saved project</span><select id="project" name="project" required></select></label><label>Filter<select id="filter" name="filter"><option value="">All</option><option value="open">Open</option></select></label><label>Device<select id="device"><option value="">Choose device</option></select></label><label>Rows per page <select id="page-size" data-ui="native" data-page-size><option>10</option><option>20</option></select></label><label>Preference<select id="preference"><option value="">No preference</option></select></label><label>Multi<select multiple id="multi"><option>One</option></select></label></form></main>', { runScripts:'outside-only', pretendToBeVisual:true });
    const w=dom.window,d=w.document,$=q=>d.querySelector(q),native=id=>$('#'+id),trig=id=>native(id).parentElement.querySelector('.sel-trig');
    const script=read(file),start=script.indexOf('// ---------- glass dropdown'),end=script.indexOf('\n})();',start);
    try {
      w.eval('(()=>{'+script.slice(start,end)+'\n})();');
      await tick();
      assert.equal(trig('project').textContent,'No options for Saved project');
      assert.equal(trig('project').getAttribute('aria-label'),'Saved project');
      assert.equal(trig('device').textContent,'No options for Device');
      assert.equal(trig('filter').textContent,'All');
      assert.equal(trig('preference').textContent,'No preference'); // legitimate empty-valued filter
      assert.equal(native('project').options.length,0);
      assert.equal(native('project').checkValidity(),false);
      assert.equal(native('multi').parentElement.className,''); // native multiselect remains native
      trig('project').click();
      const empty=$('.sel-pop .sel-opt');
      assert.equal(empty.getAttribute('aria-disabled'),'true');
      empty.click();assert.equal(native('project').value,'');
      native('project').innerHTML='<option value="" disabled selected>Choose project</option><optgroup label="Unavailable" disabled><option value="bad">Archived</option></optgroup><option value="demo">Demo project</option>';
      await tick();assert.equal($('.sel-pop'),null);assert.equal(trig('project').textContent,'Choose project');
      let inputs=0,changes=0;
      native('project').addEventListener('input',()=>inputs++);
      native('project').addEventListener('change',()=>changes++);
      trig('project').click();
      const archived=[...d.querySelectorAll('.sel-opt')].find(o=>o.textContent==='Archived');
      assert.equal(archived.getAttribute('aria-disabled'),'true');
      archived.click();assert.equal(native('project').value,'');
      [...d.querySelectorAll('.sel-opt')].find(o=>o.textContent==='Demo project').click();
      assert.equal(native('project').value,'demo');assert.equal(inputs,1);assert.equal(changes,1);
      assert.equal(new w.FormData($('form')).get('project'),'demo');assert.equal(native('project').checkValidity(),true);
      native('project').value='';assert.equal(trig('project').textContent,'Choose project');
      trig('page-size').click();[...d.querySelectorAll('.sel-opt')].find(o=>o.textContent==='20').click();
      assert.equal(native('page-size').value,'20');
      native('project').hidden=true;await tick();assert.equal(native('project').parentElement.hidden,true);
      native('project').hidden=false;await tick();assert.equal(native('project').parentElement.hidden,false);
      native('project').disabled=true;await tick();assert.equal(trig('project').getAttribute('aria-disabled'),'true');
      native('project').disabled=false;await tick();
      trig('project').click();trig('project').dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));
      trig('project').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
      assert.equal(native('project').value,'demo');
      trig('project').click();native('project').parentElement.remove();await tick();assert.equal($('.sel-pop'),null);
    } finally { dom.window.close(); }
  });
}

test('document filenames are descriptive, bounded, extension-safe and header-safe',()=>{
  assert.equal(downloadFilename('Tax-Invoice',['SRTS-INV-202701-001'],'pdf'),'Sri-Ranga-Tech-Emarket_Tax-Invoice_SRTS-INV-202701-001.pdf');
  assert.equal(downloadFilename('Management-Report',['2026-12-01','to','2026-12-31'],'csv'),'Sri-Ranga-Tech-Emarket_Management-Report_2026-12-01_to_2026-12-31.csv');
  assert.equal(documentDate(new Date('2026-12-31T20:00:00Z')),'2027-01-01');
  assert.match(attachmentFilename({kind:'datasheet',id:'abcdef12-0000',mime:'application/pdf',name:'Bad "../../file\r\n.pdf'},'SRTS-SKU'),/^Sri-Ranga-Tech-Emarket_Manufacturer-Datasheet_SRTS-SKU_[A-Za-z0-9-]+_abcdef12\.pdf$/);
  const bad=downloadFilename('Quote"\r\n',['../a\\b\u0000','x'.repeat(1000)],'pdf');
  assert.match(bad,/^[A-Za-z0-9_-]+\.pdf$/);assert.ok(bad.length<=224);
  assert.throws(()=>downloadFilename('Document',['id'],'exe'));
});
test('all planner export filenames use meaningful format, project name, solution and date; report keeps original title',()=>{
  const ctx=vm.createContext({TextEncoder});for(const name of ['solution-engine.js','solution-network.js','solution-advanced-network.js','solution-export.js'])vm.runInContext(read('assets/store/'+name),ctx);
  const M=ctx.SriRangaPlanner,E=ctx.SriRangaPlanExport,project='Bengaluru / Office Upgrade';
  const plan=M.calculate('network',{...M.defaults('network'),project}),drawings=M.diagrams(plan),report=E.report(plan,drawings,'');
  const names=Object.fromEntries(['pdf','docx','json','dxf','ifc','building-ifc','html'].map(f=>[f,E.exportFilename(f,plan)]));
  for(const [f,name] of Object.entries(names)){assert.match(name,/^Sri-Ranga-Tech-Emarket_[A-Za-z-]+_Bengaluru-Office-Upgrade_Network-infrastructure-builder_\d{4}-\d{2}-\d{2}\./);assert.ok(name.endsWith('.'+(f==='building-ifc'?'ifc':f)));}
  assert.notEqual(names.ifc,names['building-ifc']);
  assert.equal(report.rows[0][1][0][1],project);
  assert.match(E.htmlDoc(report,[],''),/Bengaluru \/ Office Upgrade/);
  assert.ok(Buffer.from(E.docx(report,[],'')).includes('Prepared for '+project));
  plan.r.project='';assert.match(E.exportFilename('pdf',plan),/Untitled-Project/);assert.notEqual(E.report(plan,drawings,'').rows[0][1][0][1],'Unnamed project');
  plan.r.project='ಬೆಂಗಳೂರು'.repeat(20);assert.ok(Buffer.byteLength(E.exportFilename('docx',plan))<255);
});
