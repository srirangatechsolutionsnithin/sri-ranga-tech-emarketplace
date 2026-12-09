import test from 'node:test'; import assert from 'node:assert/strict';
import { buildGstr1, gstr1Csv, B2CL_LIMIT_PAISE } from '../src/gstr1.js';
const row = (o) => ({ d: '2026-12-05', buyer_name: 'Acme', buyer_gstin: null, pos: '29', total_paise: 118000, gst_bps: 1800, taxable: 100000, cgst: 9000, sgst: 9000, igst: 0, ...o });
const base = () => ({
  inv: [row({ number: 'INV-1', buyer_gstin: '29ABCDE1234F1Z5' }), row({ number: 'INV-2', pos: '29' }), row({ number: 'INV-3', pos: '27', taxable: 100000, cgst: 0, sgst: 0, igst: 18000 }),
    row({ number: 'INV-4', pos: '27', total_paise: B2CL_LIMIT_PAISE + 1, taxable: 30000000, cgst: 0, sgst: 0, igst: 5400000 }), row({ number: 'INV-4', pos: '27', total_paise: B2CL_LIMIT_PAISE + 1, gst_bps: 500, taxable: 100, cgst: 0, sgst: 0, igst: 5 })],
  cn: [row({ number: 'CN-1', against: 'INV-1', against_d: '2026-12-05', against_total_paise: 118000, against_gstin: '29ABCDE1234F1Z5', taxable: 10000, cgst: 900, sgst: 900 }),
    row({ number: 'CN-2', against: 'INV-2', against_d: '2026-12-05', against_total_paise: 118000, against_gstin: null, taxable: 20000, cgst: 1800, sgst: 1800 }),
    row({ number: 'CN-3', against: 'INV-4', against_d: '2026-12-05', against_total_paise: B2CL_LIMIT_PAISE + 1, against_gstin: null, pos: '27', taxable: 1000, cgst: 0, sgst: 0, igst: 180 })],
  hsn: [{ sign: 1, hsn_sac: '8517', gst_bps: 1800, qty: 5, taxable: 500000, cgst: 45000, sgst: 45000, igst: 0 }, { sign: -1, hsn_sac: '8517', gst_bps: 1800, qty: 1, taxable: 100000, cgst: 9000, sgst: 9000, igst: 0 }, { sign: 1, hsn_sac: '998313', gst_bps: 1800, qty: 1, taxable: 1000, cgst: 90, sgst: 90, igst: 0 }],
  docs: { invoices: { first: 'INV-1', last: 'INV-4', count: 4 }, credit_notes: { first: 'CN-1', last: 'CN-3', count: 3 } } });
test('documents land in the right GSTR-1 tables', () => {
  const g = buildGstr1(base());
  assert.deepEqual(g.b2b.map(r => r.number), ['INV-1']);
  assert.deepEqual([...new Set(g.b2cl.map(r => r.number))], ['INV-4'], 'inter-state, unregistered, above the limit');
  assert.equal(g.cdnr.length, 1); assert.equal(g.cdnr[0].number, 'CN-1');
  assert.equal(g.cdnurLarge.length, 1); assert.equal(g.cdnurLarge[0].number, 'CN-3');
  const kar = g.b2cs.find(r => r.pos === '29' && r.gst_bps === 1800); assert.equal(kar.taxable, 100000 - 20000, 'INV-2 less credit note CN-2');
  assert.ok(g.b2cs.find(r => r.pos === '27' && r.gst_bps === 1800 && r.taxable === 100000 && r.igst === 18000), 'INV-3 inter-state but below the limit goes to table 7');
  assert.equal(g.b2cs.length, 2);
});
test('HSN summary nets credit notes and keeps goods and services apart', () => {
  const g = buildGstr1(base()); const h = Object.fromEntries(g.hsn.map(r => [r.hsn, r]));
  assert.equal(h['8517'].qty, 4); assert.equal(h['8517'].taxable, 400000); assert.equal(h['998313'].qty, 1);
});
test('CSV carries every section, the disclaimer and rupee amounts', () => {
  const out = gstr1Csv(buildGstr1(base()), { from: '2026-12-01', to: '2026-12-31', gstin: '29AVWPN4693B1ZW' });
  assert.ok(out.startsWith('﻿')); for (const t of ['4A/4B B2B invoices', '5 B2C large', '7 B2C small', '9B Credit notes to registered', '9B Credit notes to unregistered', '12 HSN / SAC summary', '13 Documents issued', 'not a filed return']) assert.ok(out.includes(t), t);
  assert.match(out, /29ABCDE1234F1Z5,Acme,INV-1,05-12-2026,1180\.00,29-Karnataka,N,Regular,18,1000\.00,0\.00,90\.00,90\.00/);
  assert.match(out, /8517,NOS-NUMBERS,4,18,4000\.00/); assert.match(out, /998313,NA-NOT APPLICABLE,1/);
  assert.match(out, /Invoices for outward supply,INV-1,INV-4,4,0/);
});
test('an empty month still produces a complete, valid file', () => {
  const out = gstr1Csv(buildGstr1({ inv: [], cn: [], hsn: [], docs: { invoices: null, credit_notes: null } }), { from: '2026-12-01', to: '2026-12-31', gstin: 'X' });
  assert.match(out, /Invoices for outward supply,,,0,0/); assert.match(out, /Summary/);
});
test('negative amounts stay numbers; formula-looking text is still neutralised', () => {
  const g = buildGstr1(base()); g.b2b[0].buyer_name = '=HYPERLINK("x")';
  const out = gstr1Csv(g, { from: '2026-12-01', to: '2026-12-31', gstin: 'X' });
  assert.match(out, /OE,29-Karnataka,18,800\.00/); assert.ok(!out.includes("'-"), 'no negative number is quoted as text'); assert.ok(out.includes(`"'=HYPERLINK(""x"")"`));
  const neg = buildGstr1({ ...base(), inv: [], cn: [base().cn[1]], hsn: [] }); assert.match(gstr1Csv(neg, { from: 'a', to: 'b', gstin: 'X' }), /OE,29-Karnataka,18,-200\.00,0\.00,-18\.00,-18\.00/);
});
