import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { QUOTE_ISSUER, INVOICE_ISSUER } from '../src/documents/issuer.js';
import { DOCUMENT_ISSUER as issuer, issuerRows, issuerTaxIds } from '../src/documents/identity.js';
import { reportRows } from '../src/csv.js';
import { buildGstr1, gstr1Csv } from '../src/gstr1.js';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const identity = ['Sri Ranga Enterprises, trading as Sri Ranga Tech Solutions', issuer.gstin, issuer.pan];
const hasIdentity = (value, label) => {
  for (const [i, part] of identity.entries()) {
    assert.ok(value.includes(part), label + ': missing issuer ' + ['name', 'GSTIN', 'PAN'][i]);
  }
};

test('issuer identity preserves the existing registered tax identifiers and separate legal/trade names', () => {
  assert.equal(issuer.displayName, identity[0]);
  assert.ok(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(issuer.gstin));
  assert.ok(issuer.pan === issuer.gstin.slice(2, 12), 'GSTIN and PAN must belong to the same issuer');
  assert.equal(issuer.legalName, 'Sri Ranga Enterprises');
  assert.equal(issuer.tradeName, 'Sri Ranga Tech Solutions');
  hasIdentity(issuerRows().flat().join(' '), 'issuer rows');
  assert.ok(INVOICE_ISSUER.ids.includes(issuerTaxIds));
});

test('management and GST working papers identify their issuer without changing report data rows', () => {
  const rows = reportRows({from:'2027-01-01',to:'2027-01-31',sales:{orders:0},rfq:{},outstanding:{},orders_by_status:[],
    gst:{invoices:{documents:0},credit_notes:{documents:0}},products:{top:[]},suppliers:{items:[]}});
  hasIdentity(rows.flat().join(' '), 'management report');
  assert.ok(rows.some(r => r[0] === 'Orders (not cancelled)' && r[1] === 0));
  const data = buildGstr1({ inv:[], cn:[], hsn:[], docs:{invoices:null,credit_notes:null} });
  const text = gstr1Csv(data,{ from:'2027-01-01',to:'2027-01-31',gstin:issuer.gstin });
  hasIdentity(text, 'GST working papers');
  assert.ok(text.includes('Documents issued'));
});

test('offline solution HTML and editable Word reports use the same issuer and preserve draft status', () => {
  const ctx = vm.createContext({TextEncoder, atob});
  for (const f of ['solution-engine.js','solution-network.js','solution-advanced-network.js','solution-export.js']) vm.runInContext(read('assets/store/' + f),ctx);
  const M=ctx.SriRangaPlanner, E=ctx.SriRangaPlanExport, p=M.calculate('small',M.defaults('small')), d=M.diagrams(p);
  const report={...E.report(p,d,'Example review'),issuer};
  const html=E.htmlDoc(report,[],'');
  const word=Buffer.from(E.docx(report,[],'')).toString('utf8');
  for (const [label, value] of [['HTML',html],['Word',word]]) {
    hasIdentity(value,label);
    assert.ok(value.includes('Preliminary planning estimate'));
  }
});

test('planner requests only the issuer identity, shares in-flight requests and can reuse it offline', async () => {
  let calls=0, online=true;
  const ctx=vm.createContext({TextEncoder,atob,fetch:async (url,options)=>{
    assert.equal(url,'/api/v1/document-issuer');
    assert.equal(options.credentials,'omit');
    calls++;
    if(!online) throw Error('offline');
    return {ok:true,json:async()=>issuer};
  }});
  for(const f of ['solution-engine.js','solution-network.js','solution-advanced-network.js','solution-export.js']) vm.runInContext(read('assets/store/'+f),ctx);
  const E=ctx.SriRangaPlanExport;
  const [first,second]=await Promise.all([E.loadDocumentIssuer(),E.loadDocumentIssuer()]);
  assert.equal(first,second);
  hasIdentity(Object.values(first).join(' '),'loaded identity');
  online=false;
  assert.equal(await E.loadDocumentIssuer(),first);
  assert.equal(calls,1);
});

test('shared PDF decoration includes the full issuer on every page', async t => {
  const {newDoc, decorate, toBuffer} = await import('../src/documents/pdf.js');
  const doc = newDoc('Issuer regression fixture');
  doc.font('sans').text('First page fixture');
  doc.addPage().font('sans').text('Second page fixture');
  decorate(doc,{name:QUOTE_ISSUER.name,sub:QUOTE_ISSUER.sub,right:'Fixture',footer:QUOTE_ISSUER.footer});
  const bytes=await toBuffer(doc);
  assert.equal(bytes.subarray(0,4).toString(),'%PDF');
  const extracted=spawnSync('pdftotext',['-layout','-','-'],{input:bytes,encoding:'utf8'});
  if (extracted.error?.code === 'ENOENT') { t.diagnostic('pdftotext not installed; text extraction not available'); return; }
  assert.equal(extracted.status,0,'PDF text extraction succeeded');
  const pages=extracted.stdout.split('\f').filter(page=>page.trim());
  assert.equal(pages.length,2,'no added or blank pages');
  for (const page of pages) hasIdentity(page,'PDF page');
});
