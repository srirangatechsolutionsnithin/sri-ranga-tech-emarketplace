// GSTR-1 working papers for the accountant, built only from issued tax invoices and credit notes. It follows the table layout of the GSTR-1 return (4A/4B B2B, 5 B2C large,
// 7 B2C small, 9B credit/debit notes, 12 HSN summary, 13 documents issued) so the figures can be keyed or uploaded to the portal's offline tool, but it is a working paper:
// it is NOT a filed return and is not in the portal's upload format. The accountant reviews and files.
import { rupees } from './csv.js';
// Same quoting and spreadsheet-formula protection as csv.js, except plain negative numbers (credit notes deducted in tables 7 and 12) are written as numbers so the accountant can sum them.
const cell = v => { let t = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(t) && !/^-\d+(\.\d+)?$/.test(t)) t = "'" + t; return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
const csv = rows => rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
import { STATES } from './documents/issuer.js';
import { DOCUMENT_ISSUER } from './documents/identity.js';
export const SELLER_STATE = '29';          // Karnataka, the state in the invoice issuer's GSTIN
export const B2CL_LIMIT_PAISE = 250000_00; // invoice value above which an inter-state sale to an unregistered buyer is reported invoice by invoice (table 5)
const n = Number, pos = c => `${c}-${STATES[c] || c}`, rate = bps => bps / 100;
const sum = (rows, k) => rows.reduce((t, r) => t + n(r[k]), 0);
const tax = r => ({ taxable: n(r.taxable), igst: n(r.igst), cgst: n(r.cgst), sgst: n(r.sgst) });
const add = (a, b, s = 1) => { for (const k of ['taxable', 'igst', 'cgst', 'sgst']) a[k] += s * n(b[k]); return a; };
const uqc = h => (/^99/.test(String(h || '')) ? 'NA-NOT APPLICABLE' : 'NOS-NUMBERS');

// inv: one row per invoice and GST rate {number, d, buyer_name, buyer_gstin, pos, total_paise, gst_bps, taxable, cgst, sgst, igst}
// cn: same for credit notes plus {against, against_d, against_total_paise, against_gstin}
// hsn: {sign (1 invoice, -1 credit note), hsn_sac, gst_bps, qty, taxable, cgst, sgst, igst}
// docs: {invoices:{first,last,count}|null, credit_notes:{first,last,count}|null}
export function buildGstr1({ inv, cn, hsn, docs }) {
  const b2b = inv.filter(r => r.buyer_gstin), unreg = inv.filter(r => !r.buyer_gstin);
  const large = r => r.pos !== SELLER_STATE && n(r.total_paise) > B2CL_LIMIT_PAISE;
  const b2cl = unreg.filter(large), b2csSrc = unreg.filter(r => !large(r));
  const cdnr = cn.filter(r => r.against_gstin), cdnurLarge = cn.filter(r => !r.against_gstin && r.pos !== SELLER_STATE && n(r.against_total_paise) > B2CL_LIMIT_PAISE);
  const b2csMap = new Map(), put = (r, s) => { const k = `${r.pos}|${r.gst_bps}`; const e = b2csMap.get(k) || { pos: r.pos, gst_bps: r.gst_bps, taxable: 0, igst: 0, cgst: 0, sgst: 0 }; add(e, r, s); b2csMap.set(k, e); };
  b2csSrc.forEach(r => put(r, 1));
  cn.filter(r => !r.against_gstin && !cdnurLarge.includes(r)).forEach(r => put(r, -1)); // credit notes against small unregistered sales reduce table 7
  const b2cs = [...b2csMap.values()].sort((a, b) => a.pos.localeCompare(b.pos) || a.gst_bps - b.gst_bps);
  const hsnMap = new Map(); for (const r of hsn) { const k = `${r.hsn_sac || ''}|${r.gst_bps}`; const e = hsnMap.get(k) || { hsn: r.hsn_sac || '', gst_bps: r.gst_bps, qty: 0, taxable: 0, igst: 0, cgst: 0, sgst: 0 }; e.qty += r.sign * n(r.qty); add(e, r, r.sign); hsnMap.set(k, e); }
  const hsnRows = [...hsnMap.values()].sort((a, b) => a.hsn.localeCompare(b.hsn) || a.gst_bps - b.gst_bps);
  const tot = rows => rows.reduce((t, r) => add(t, r), { taxable: 0, igst: 0, cgst: 0, sgst: 0 });
  return { b2b, b2cl, b2cs, cdnr, cdnurLarge, hsn: hsnRows, docs, totals: { b2b: tot(b2b), b2cl: tot(b2cl), b2cs: tot(b2cs), cdnr: tot(cdnr), cdnur: tot(cdnurLarge), invoices: tot(inv), credit_notes: tot(cn) } };
}

const R = rupees, dmy = d => { const [y, m, dd] = String(d).slice(0, 10).split('-'); return `${dd}-${m}-${y}`; };
const invVal = r => R(r.total_paise), taxCols = r => [R(r.igst), R(r.cgst), R(r.sgst), '0.00'];
export function gstr1Csv(g, { from, to, gstin }) {
  const L = [['Sri Ranga Tech Emarket GSTR-1 working papers'], ['Seller', DOCUMENT_ISSUER.displayName], ['Seller GSTIN', gstin], ['Seller PAN', gstin === DOCUMENT_ISSUER.gstin ? DOCUMENT_ISSUER.pan : (/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(gstin) ? gstin.slice(2, 12) : '')], ['Period', from, to], ['Built from issued tax invoices and credit notes only (India dates). A working paper for your accountant: it follows the GSTR-1 tables but is not a filed return and not the portal upload file. Amounts are in rupees.'], [],
    ['Summary'], ['Table', 'Documents', 'Taxable', 'IGST', 'CGST', 'SGST'],
    ...[['4A/4B B2B invoices', g.b2b, 'b2b'], ['5 B2C large invoices', g.b2cl, 'b2cl'], ['7 B2C small (state-wise)', g.b2cs, 'b2cs'], ['9B credit notes, registered', g.cdnr, 'cdnr'], ['9B credit notes, unregistered (large)', g.cdnurLarge, 'cdnur']].map(([l, rows, k]) => [l, rows.length, R(g.totals[k].taxable), R(g.totals[k].igst), R(g.totals[k].cgst), R(g.totals[k].sgst)]), [],
    ['4A/4B B2B invoices (registered buyers)'], ['Recipient GSTIN', 'Receiver name', 'Invoice no.', 'Invoice date', 'Invoice value', 'Place of supply', 'Reverse charge', 'Invoice type', 'Rate %', 'Taxable', 'IGST', 'CGST', 'SGST', 'Cess'],
    ...g.b2b.map(r => [r.buyer_gstin, r.buyer_name, r.number, dmy(r.d), invVal(r), pos(r.pos), 'N', 'Regular', rate(r.gst_bps), R(r.taxable), ...taxCols(r)]), [],
    ['5 B2C large (inter-state, unregistered, invoice value above ' + R(B2CL_LIMIT_PAISE) + ')'], ['Invoice no.', 'Invoice date', 'Invoice value', 'Place of supply', 'Rate %', 'Taxable', 'IGST', 'Cess'],
    ...g.b2cl.map(r => [r.number, dmy(r.d), invVal(r), pos(r.pos), rate(r.gst_bps), R(r.taxable), R(r.igst), '0.00']), [],
    ['7 B2C small (grouped by place of supply and rate; credit notes against these sales are deducted)'], ['Type', 'Place of supply', 'Rate %', 'Taxable', 'IGST', 'CGST', 'SGST', 'Cess'],
    ...g.b2cs.map(r => ['OE', pos(r.pos), rate(r.gst_bps), R(r.taxable), R(r.igst), R(r.cgst), R(r.sgst), '0.00']), [],
    ['9B Credit notes to registered buyers'], ['Recipient GSTIN', 'Receiver name', 'Note no.', 'Note date', 'Against invoice', 'Invoice date', 'Document type', 'Place of supply', 'Rate %', 'Taxable', 'IGST', 'CGST', 'SGST', 'Cess'],
    ...g.cdnr.map(r => [r.against_gstin, r.buyer_name, r.number, dmy(r.d), r.against, dmy(r.against_d), 'C', pos(r.pos), rate(r.gst_bps), R(r.taxable), R(r.igst), R(r.cgst), R(r.sgst), '0.00']), [],
    ['9B Credit notes to unregistered buyers (against large inter-state invoices)'], ['Note no.', 'Note date', 'Against invoice', 'Invoice date', 'Document type', 'Place of supply', 'Rate %', 'Taxable', 'IGST', 'Cess'],
    ...g.cdnurLarge.map(r => [r.number, dmy(r.d), r.against, dmy(r.against_d), 'C', pos(r.pos), rate(r.gst_bps), R(r.taxable), R(r.igst), '0.00']), [],
    ['12 HSN / SAC summary (credit notes deducted)'], ['HSN / SAC', 'UQC', 'Total quantity', 'Rate %', 'Taxable', 'IGST', 'CGST', 'SGST', 'Cess'],
    ...g.hsn.map(r => [r.hsn, uqc(r.hsn), r.qty, rate(r.gst_bps), R(r.taxable), R(r.igst), R(r.cgst), R(r.sgst), '0.00']), [],
    ['13 Documents issued'], ['Document', 'From', 'To', 'Total issued', 'Cancelled'],
    ['Invoices for outward supply', g.docs.invoices?.first ?? '', g.docs.invoices?.last ?? '', g.docs.invoices?.count ?? 0, 0],
    ['Credit notes', g.docs.credit_notes?.first ?? '', g.docs.credit_notes?.last ?? '', g.docs.credit_notes?.count ?? 0, 0], [],
    ['All invoices (before the split above)', '', '', '', '', '', '', '', R(g.totals.invoices.taxable), R(g.totals.invoices.igst), R(g.totals.invoices.cgst), R(g.totals.invoices.sgst)],
    ['All credit notes', '', '', '', '', '', '', '', R(g.totals.credit_notes.taxable), R(g.totals.credit_notes.igst), R(g.totals.credit_notes.cgst), R(g.totals.credit_notes.sgst)]];
  return '﻿' + csv(L);
}

export async function gstr1Pdf(g, { from, to, gstin }) {
  const { newDoc, toBuffer, decorate, heading, table, kv, content, C, inr } = await import('./documents/pdf.js'); const { INVOICE_ISSUER: I } = await import('./documents/issuer.js');
  const doc = newDoc(`GSTR-1 working papers ${from} to ${to}`), L = doc.page.margins.left, W = content(doc), P = x => inr(n(x));
  doc.y = 84; doc.fillColor(C.goldD).font('sansB').fontSize(8).text('GST', L, doc.y, { characterSpacing: 1 });
  doc.font('serifB').fontSize(24).fillColor(C.maroon).text('GSTR-1 Working Papers', L, doc.y + 2);
  doc.moveTo(L, doc.y + 2).lineTo(L + W, doc.y + 2).lineWidth(1.4).strokeColor(C.gold).stroke(); doc.y += 8;
  kv(doc, [['Seller', `${DOCUMENT_ISSUER.displayName}   |   GSTIN ${gstin}`], ['Period', `${dmy(from)} to ${dmy(to)} (India dates)`], ['Basis', 'Issued tax invoices and credit notes only. A working paper for your accountant; it is not a filed return and not the portal upload file.']], { lw: 90 });
  heading(doc, 'A.  Summary by GSTR-1 table');
  const row = (l, rows, k) => [l, rows.length, P(g.totals[k].taxable), P(g.totals[k].igst), P(g.totals[k].cgst), P(g.totals[k].sgst)];
  table(doc, { cols: [{ t: 'Table', w: 190 }, { t: 'Docs', w: 40, a: 'right' }, { t: 'Taxable (₹)', w: 90, a: 'right' }, { t: 'IGST (₹)', w: 66, a: 'right' }, { t: 'CGST (₹)', w: 66, a: 'right' }, { t: 'SGST (₹)', w: 63, a: 'right' }], font: 9,
    rows: [row('4A/4B B2B invoices', g.b2b, 'b2b'), row('5 B2C large invoices', g.b2cl, 'b2cl'), row('7 B2C small (state-wise)', g.b2cs, 'b2cs'), row('9B credit notes, registered', g.cdnr, 'cdnr'), row('9B credit notes, unregistered (large)', g.cdnurLarge, 'cdnur'),
      { c: ['All invoices', '', P(g.totals.invoices.taxable), P(g.totals.invoices.igst), P(g.totals.invoices.cgst), P(g.totals.invoices.sgst)], bold: true, fill: C.cream }, { c: ['All credit notes', '', P(g.totals.credit_notes.taxable), P(g.totals.credit_notes.igst), P(g.totals.credit_notes.cgst), P(g.totals.credit_notes.sgst)], bold: true, fill: C.cream }] });
  heading(doc, 'B.  B2B invoices (4A/4B)');
  table(doc, { cols: [{ t: 'Buyer GSTIN', w: 92 }, { t: 'Invoice', w: 92 }, { t: 'Date', w: 58 }, { t: 'Rate', w: 30, a: 'right' }, { t: 'Taxable (₹)', w: 80, a: 'right' }, { t: 'IGST', w: 56, a: 'right' }, { t: 'CGST', w: 56, a: 'right' }, { t: 'SGST', w: 51, a: 'right' }], font: 8,
    rows: g.b2b.length ? g.b2b.map(r => [r.buyer_gstin, r.number, dmy(r.d), rate(r.gst_bps) + '%', P(r.taxable), P(r.igst), P(r.cgst), P(r.sgst)]) : [['No B2B invoices in this period.', '', '', '', '', '', '', '']] });
  heading(doc, 'C.  B2C small, state-wise (7)');
  table(doc, { cols: [{ t: 'Place of supply', w: 170 }, { t: 'Rate', w: 40, a: 'right' }, { t: 'Taxable (₹)', w: 100, a: 'right' }, { t: 'IGST', w: 70, a: 'right' }, { t: 'CGST', w: 70, a: 'right' }, { t: 'SGST', w: 65, a: 'right' }], font: 8.5,
    rows: g.b2cs.length ? g.b2cs.map(r => [pos(r.pos), rate(r.gst_bps) + '%', P(r.taxable), P(r.igst), P(r.cgst), P(r.sgst)]) : [['None in this period.', '', '', '', '', '']] });
  heading(doc, 'D.  HSN / SAC summary (12)');
  table(doc, { cols: [{ t: 'HSN / SAC', w: 90 }, { t: 'Qty', w: 50, a: 'right' }, { t: 'Rate', w: 40, a: 'right' }, { t: 'Taxable (₹)', w: 100, a: 'right' }, { t: 'IGST', w: 80, a: 'right' }, { t: 'CGST', w: 80, a: 'right' }, { t: 'SGST', w: 75, a: 'right' }], font: 8.5,
    rows: g.hsn.length ? g.hsn.map(r => [r.hsn || '-', r.qty, rate(r.gst_bps) + '%', P(r.taxable), P(r.igst), P(r.cgst), P(r.sgst)]) : [['None in this period.', '', '', '', '', '', '']] });
  heading(doc, 'E.  Documents issued (13)');
  table(doc, { cols: [{ t: 'Document', w: 190 }, { t: 'From', w: 110 }, { t: 'To', w: 110 }, { t: 'Total', w: 50, a: 'right' }, { t: 'Cancelled', w: 55, a: 'right' }], font: 9,
    rows: [['Invoices for outward supply', g.docs.invoices?.first || '-', g.docs.invoices?.last || '-', g.docs.invoices?.count || 0, 0], ['Credit notes', g.docs.credit_notes?.first || '-', g.docs.credit_notes?.last || '-', g.docs.credit_notes?.count || 0, 0]] });
  decorate(doc, { name: I.name, sub: 'NETWORKING & SECURITY SOLUTIONS', right: 'GSTR-1 Working Papers', footer: I.footer });
  return toBuffer(doc);
}
