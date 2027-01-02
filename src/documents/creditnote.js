import { newDoc, toBuffer, decorate, table, kv, ensure, content, C, inr, dmy } from './pdf.js';
import { INVOICE_ISSUER as I, STATES } from './issuer.js';
import { DOCUMENT_ISSUER } from './identity.js';
import { rupeesInWords } from './words.js';
// d: { cn (credit note row), lines[], inv (original invoice row) }
export async function creditNotePdf({ cn, lines, inv }) {
  const doc = newDoc(`Credit Note ${cn.number}`), L = doc.page.margins.left, W = content(doc);
  doc.page.margins.top = 92; doc.y = 92;
  doc.font('serifB').fontSize(15).fillColor(C.maroon).text('CREDIT NOTE', L, doc.y);
  doc.y = 114; const y0 = doc.y, bw = W / 2 - 3; doc.rect(L, y0, bw, 16).fill(C.green); doc.rect(L + bw + 6, y0, bw, 16).fill(C.green);
  doc.fillColor(C.cream).font('sansB').fontSize(8.5).text('CUSTOMER', L + 6, y0 + 4).text('CREDIT NOTE DETAILS', L + bw + 12, y0 + 4);
  const addr = [inv.buyer_address, `State:  ${STATES[inv.buyer_state_code] || inv.buyer_state_code}`, `Customer GSTIN:  ${inv.buyer_gstin || 'Unregistered'}`].filter(Boolean).join('\n');
  const det = [['Credit Note No', cn.number], ['Date', dmy(cn.issued_on)], ['Against Invoice No', inv.number], ['Invoice Date', dmy(inv.issued_on)], ['Place of supply', STATES[inv.place_of_supply] || inv.place_of_supply], ['Reason', cn.reason]], bh = 96;
  doc.rect(L, y0 + 16, bw, bh).fill(C.cream); doc.fillColor(C.ink).font('sansB').fontSize(9.5).text(inv.buyer_name, L + 6, y0 + 21, { width: bw - 12 }); doc.font('sans').fontSize(8.5).text(addr, L + 6, doc.y + 1, { width: bw - 12 });
  det.forEach(([k, v], i) => { const yy = y0 + 16 + i * (bh / 6); doc.rect(L + bw + 6, yy, bw, bh / 6).fill(i % 2 ? C.white : C.cream).lineWidth(.4).strokeColor(C.line).stroke(); doc.fillColor(C.maroon).font('sansB').fontSize(8).text(k, L + bw + 11, yy + 3.5, { width: 92, lineBreak: false }); doc.fillColor(C.ink).font('sans').text(v, L + bw + 106, yy + 3.5, { width: bw - 104, lineBreak: false }); });
  doc.y = y0 + 16 + bh + 12;
  table(doc, { font: 8, pad: 3, cols: [{ t: 'Sl No', w: 28, a: 'center' }, { t: 'Particulars', w: 170 }, { t: 'HSN / SAC', w: 56 }, { t: 'Qty', w: 34, a: 'center' }, { t: 'Rate (₹)', w: 66, a: 'right' }, { t: 'GST Rate', w: 40, a: 'center' }, { t: 'GST (₹)', w: 58, a: 'right' }, { t: 'Taxable Value (₹)', w: 63, a: 'right' }],
    rows: [...lines.map((l, i) => [i + 1, l.description, l.hsn_sac || '', l.qty, inr(l.rate_paise), `${l.gst_bps / 100}%`, inr(l.cgst_paise + l.sgst_paise + l.igst_paise), inr(l.taxable_paise)]), { c: ['', 'Total', '', '', '', '', inr(cn.cgst_paise + cn.sgst_paise + cn.igst_paise), inr(cn.taxable_paise)], bold: true, fill: C.cream2 }] });
  doc.moveDown(.2); const f = { lFill: C.cream2, vBold: true };
  const rows = [['Taxable value credited', cn.taxable_paise], ['CGST (Central GST)', cn.cgst_paise], ['SGST (State GST)', cn.sgst_paise], ['IGST (Integrated GST)', cn.igst_paise], ['Round off', cn.round_off_paise]].map(([a, b]) => [a, inr(b), f]);
  rows.push(['TOTAL CREDIT (₹)', inr(cn.total_paise), { lFill: C.green, vFill: C.green, lColor: C.cream, vColor: C.cream, vBold: true }]);
  ensure(doc, rows.length * 18 + 60); kv(doc, rows, { x: L + W - 290, lw: 190, vw: 100, font: 8.5, pad: 3, align: 'right' });
  const ay = doc.y + 4; doc.rect(L, ay, W, 22).fill(C.cream); doc.fillColor(C.maroon).font('sansB').fontSize(9).text('Amount in words', L + 6, ay + 6, { width: 90, lineBreak: false }); doc.fillColor(C.ink).font('sansI').text(rupeesInWords(cn.total_paise), L + 110, ay + 6, { width: W - 116, lineBreak: false });
  doc.y = ay + 34; doc.font('sans').fontSize(8.5).fillColor(C.muted).text(`This credit note adjusts Tax Invoice ${inv.number} dated ${dmy(inv.issued_on)}. The tax shown is reduced from your input tax credit claim, where applicable.`, L, doc.y, { width: W });
  const sy = Math.max(doc.y + 40, 700); doc.moveTo(L + W - 190, sy).lineTo(L + W - 10, sy).lineWidth(.6).strokeColor(C.goldD).stroke();
  const mb = doc.page.margins.bottom; doc.page.margins.bottom = 0; doc.fillColor(C.ink).font('sansB').fontSize(8.5).text(`Proprietor — ${I.legal}`, L + W - 190, sy + 4, { width: 180, align: 'center' }); doc.page.margins.bottom = mb;
  decorate(doc, { name: I.name, lines: [DOCUMENT_ISSUER.displayName, I.address, I.ids, I.contact], footer: I.footer, bandH: 66 });
  return toBuffer(doc);
}
