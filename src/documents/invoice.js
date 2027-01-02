import { newDoc, toBuffer, decorate, table, kv, ensure, content, C, inr, dmy } from './pdf.js';
import { INVOICE_ISSUER as I, STATES } from './issuer.js';
import { DOCUMENT_ISSUER } from './identity.js';
import { rupeesInWords } from './words.js';

// d: { inv (invoice row), lines[], copy }
export async function invoicePdf(d) {
  const { inv, lines } = d, doc = newDoc(`Tax Invoice ${inv.number}`), L = doc.page.margins.left, W = content(doc);
  doc.page.margins.top = 92; doc.y = 92;
  const intra = inv.cgst_paise + inv.sgst_paise > 0 || inv.igst_paise === 0, pos = STATES[inv.place_of_supply] || inv.place_of_supply;
  doc.font('serifB').fontSize(15).fillColor(C.maroon).text('TAX INVOICE', L, doc.y);
  doc.rect(L + W - 170, 90, 170, 18).fill(C.cream2); doc.fillColor(C.maroon).font('sansB').fontSize(8.5).text(d.copy || 'ORIGINAL (for recipient)', L + W - 166, 95, { width: 162, align: 'center', lineBreak: false });
  doc.y = 114; const y0 = doc.y, bw = W / 2 - 3;
  doc.rect(L, y0, bw, 16).fill(C.green); doc.rect(L + bw + 6, y0, bw, 16).fill(C.green);
  doc.fillColor(C.cream).font('sansB').fontSize(8.5).text('BILL TO', L + 6, y0 + 4).text('INVOICE DETAILS', L + bw + 12, y0 + 4);
  const bill = [inv.buyer_name, inv.buyer_address, `State / Pin Code:  ${STATES[inv.buyer_state_code] || inv.buyer_state_code}`, `Customer GSTIN:  ${inv.buyer_gstin || 'Unregistered'}`, `Delivery note / Despatch details:  ${inv.despatch_note || ''}`].filter(Boolean).join('\n');
  const det = [['Invoice No', inv.number], ['Date', dmy(inv.issued_on)], ['PO No', inv.po_no || ''], ['PO Date', inv.po_date ? dmy(inv.po_date) : ''], ['Mode of Transportation', inv.transport_mode || ''], ['Place of supply (State)', pos], ['Supply type', intra ? 'Intra-state (CGST + SGST)' : 'Inter-state (IGST)']];
  const bh = Math.max(84, doc.font('sans').fontSize(8.5).heightOfString(bill, { width: bw - 12 }) + 12);
  doc.rect(L, y0 + 16, bw, bh).fill(C.cream); doc.fillColor(C.ink).font('sansB').fontSize(9.5).text(inv.buyer_name, L + 6, y0 + 21, { width: bw - 12 });
  doc.font('sans').fontSize(8.5).text(bill.split('\n').slice(1).join('\n'), L + 6, doc.y + 1, { width: bw - 12 });
  det.forEach(([k, v], i) => { const yy = y0 + 16 + i * (bh / 7); doc.rect(L + bw + 6, yy, bw, bh / 7).fill(i % 2 ? C.white : C.cream).lineWidth(.4).strokeColor(C.line).stroke(); doc.fillColor(C.maroon).font('sansB').fontSize(8).text(k, L + bw + 11, yy + 4, { width: 92, lineBreak: false }); doc.fillColor(C.ink).font('sans').text(v, L + bw + 106, yy + 4, { width: bw - 104, lineBreak: false }); });
  doc.y = y0 + 16 + bh + 12;
  const cols = [{ t: 'Sl No', w: 22, a: 'center' }, { t: 'Particulars', w: 124 }, { t: 'HSN Code', w: 46 }, { t: 'Batch No.', w: 33 }, { t: 'Mfg. Date', w: 33 }, { t: 'Exp. Date', w: 33 }, { t: 'Qty', w: 27, a: 'center' }, { t: 'Rate (₹)', w: 56, a: 'right' }, { t: 'GST Rate', w: 32, a: 'center' }, { t: 'GST (₹)', w: 53, a: 'right' }, { t: 'Amount (₹)', w: 56, a: 'right' }];
  table(doc, { cols, font: 7.8, pad: 3, rows: [...lines.map((l, i) => [i + 1, l.description, l.hsn_sac || '', '', '', '', l.qty, inr(l.rate_paise), `${l.gst_bps / 100}%`, inr(l.cgst_paise + l.sgst_paise + l.igst_paise), inr(l.amount_paise)]),
    { c: ['', 'Total', '', '', '', '', '', '', '', inr(inv.cgst_paise + inv.sgst_paise + inv.igst_paise), inr(inv.gross_paise)], bold: true, fill: C.cream2 }] });
  doc.moveDown(.1); doc.font('serifB').fontSize(11).fillColor(C.maroon).text('Summary', L, doc.y); doc.moveDown(.2);
  const totGst = inv.cgst_paise + inv.sgst_paise + inv.igst_paise, f = { lFill: C.cream2 };
  const rows = [['Total (taxable amount)', inv.gross_paise], ['Discount (entered as a positive number)', inv.discount_paise], ['Taxable value', inv.taxable_paise], ['CGST (Central GST)', inv.cgst_paise], ['SGST (State GST)', inv.sgst_paise], ['IGST (Integrated GST)', inv.igst_paise], ['Total GST', totGst], ['Round off', inv.round_off_paise]].map(([a, b]) => [a, inr(b), { ...f, vBold: true }]);
  rows.push(['GRAND TOTAL (₹)', inr(inv.total_paise), { lFill: C.green, vFill: C.green, lColor: C.cream, vColor: C.cream, vBold: true }]);
  ensure(doc, rows.length * 18 + 40); kv(doc, rows, { x: L + W - 290, lw: 190, vw: 100, font: 8.5, pad: 3, align: 'right' });
  ensure(doc, 30); const ay = doc.y; doc.rect(L, ay, W, 22).fill(C.cream); doc.fillColor(C.maroon).font('sansB').fontSize(9).text('Amount in words', L + 6, ay + 6, { width: 90, lineBreak: false }); doc.fillColor(C.ink).font('sansI').text(rupeesInWords(inv.total_paise), L + 110, ay + 6, { width: W - 116, lineBreak: false }); doc.y = ay + 32;
  doc.font('serifB').fontSize(11).fillColor(C.maroon).text('GST Calculation — CGST / SGST / IGST (by GST rate)', L, doc.y); doc.moveDown(.2);
  const slab = b => lines.filter(l => l.gst_bps === b); const sum = (a, k) => a.reduce((s, l) => s + l[k], 0);
  const used = [...new Set(lines.map(l => l.gst_bps))]; const all = [...new Set([0, 500, 1200, 1800, 2800, ...used])].sort((a, b) => a - b);
  table(doc, { font: 8, pad: 2.5, cols: [{ t: 'Items taxed at', w: 95 }, { t: 'GST Rate', w: 60, a: 'center' }, { t: 'Taxable Value (₹)', w: 120, a: 'right' }, { t: 'CGST (₹)', w: 80, a: 'right' }, { t: 'SGST (₹)', w: 80, a: 'right' }, { t: 'IGST (₹)', w: 80, a: 'right' }],
    rows: [...all.map(b => ['GST slab', `${b / 100}%`, inr(sum(slab(b), 'taxable_paise')), inr(sum(slab(b), 'cgst_paise')), inr(sum(slab(b), 'sgst_paise')), inr(sum(slab(b), 'igst_paise'))]), { c: ['Total', '', inr(inv.taxable_paise), inr(inv.cgst_paise), inr(inv.sgst_paise), inr(inv.igst_paise)], bold: true, fill: C.cream2 }] });
  ensure(doc, 128); const by = doc.y + 6, hw = W / 2 - 3;
  doc.rect(L, by, hw, 16).fill(C.green); doc.rect(L + hw + 6, by, hw, 16).fill(C.green); doc.fillColor(C.cream).font('sansB').fontSize(8.5).text('BANK DETAILS', L + 6, by + 4).text('TERMS & CONDITIONS', L + hw + 12, by + 4);
  I.bank.forEach(([k, v], i) => { const yy = by + 16 + i * 15; doc.rect(L, yy, hw, 15).fill(i % 2 ? C.white : C.cream); doc.fillColor(C.maroon).font('sansB').fontSize(8.5).text(k, L + 6, yy + 3.5, { width: 60, lineBreak: false }); doc.fillColor(C.ink).font('sans').text(v, L + 70, yy + 3.5, { width: hw - 76, lineBreak: false }); });
  doc.rect(L + hw + 6, by + 16, hw, I.bank.length * 15).fill(C.cream); doc.fillColor(C.ink).font('sans').fontSize(8.5).text(I.terms.join('\n'), L + hw + 12, by + 20, { width: hw - 12 });
  const sy = by + 16 + I.bank.length * 15 + 26; doc.y = sy;
  doc.moveTo(L + 10, sy).lineTo(L + 190, sy).lineWidth(.6).strokeColor(C.goldD).stroke().moveTo(L + W - 190, sy).lineTo(L + W - 10, sy).stroke();
  const mb = doc.page.margins.bottom; doc.page.margins.bottom = 0; // allow drawing close to the footer band without auto page-break
  doc.fillColor(C.ink).font('sansB').fontSize(8.5).text('Customer Signature', L + 10, sy + 4, { width: 180, align: 'center' }).text(`Proprietor — ${I.legal}`, L + W - 190, sy + 4, { width: 180, align: 'center' });
  doc.page.margins.bottom = mb;
  decorate(doc, { name: I.name, lines: [DOCUMENT_ISSUER.displayName, I.address, I.ids, I.contact], footer: I.footer, bandH: 66 });
  return toBuffer(doc);
}
