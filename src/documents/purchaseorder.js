import { newDoc, toBuffer, decorate, heading, table, kv, ensure, content, C, inr, dmy } from './pdf.js';
import { QUOTE_ISSUER as I, INVOICE_ISSUER as ID } from './issuer.js';
import { DOCUMENT_ISSUER } from './identity.js';
import { rupeesInWords } from './words.js';

// Supplier purchase order. Internal procurement only: it carries purchase cost, never the customer's price or details.
// d: { po: { reference, order_ref, issued_on }, vendor:{name,contact_name,email,phone,gstin,city,state}, items:[{supplier_sku,note,expected_dispatch_date,purchase_cost_paise}], preparedBy }
export async function purchaseOrderPdf(d) {
  const { po, vendor: v, items } = d, doc = newDoc(`Purchase Order ${po.reference || po.order_ref}`), L = doc.page.margins.left, W = content(doc);
  const priced = items.filter(i => i.purchase_cost_paise != null), total = priced.reduce((s, i) => s + Number(i.purchase_cost_paise), 0);
  doc.y = 84; doc.fillColor(C.goldD).font('sansB').fontSize(8).text('PROCUREMENT', L, doc.y, { characterSpacing: 1 });
  doc.font('serifB').fontSize(26).fillColor(C.maroon).text('Purchase Order', L, doc.y + 2);
  doc.moveTo(L, doc.y + 2).lineTo(L + W, doc.y + 2).lineWidth(1.4).strokeColor(C.gold).stroke(); doc.y += 6;
  doc.fillColor(C.muted).font('sans').fontSize(8).text(`${DOCUMENT_ISSUER.displayName}  |  ${ID.address}  |  ${ID.ids}`, L, doc.y, { width: W }); doc.y += 8;
  const y0 = doc.y, bw = W / 2 - 4, left = [v.contact_name && `Attention: ${v.contact_name}`, [v.city, v.state].filter(Boolean).join(', '), `Phone: ${v.phone || '-'}   |   Email: ${v.email || '-'}`, `GSTIN: ${v.gstin || '-'}`].filter(Boolean).join('\n');
  const meta = [['PO No.:', po.reference || 'Not yet assigned'], ['Date:', dmy(po.issued_on)], ['Our order ref.:', po.order_ref], ['Expected by:', po.expected ? dmy(po.expected) : 'To be confirmed'], ['Prepared by:', d.preparedBy]];
  const h = Math.max(doc.font('serifB').fontSize(13).heightOfString(v.name, { width: bw - 20 }) + doc.font('sans').fontSize(9).heightOfString(left, { width: bw - 20 }) + 36, 96);
  doc.rect(L, y0, bw, h).fill(C.cream); doc.rect(L + bw + 8, y0, bw, h).fill(C.cream); doc.rect(L, y0, 3, h).fill(C.gold); doc.rect(L + bw + 8, y0, 3, h).fill(C.gold);
  doc.fillColor(C.goldD).font('sansB').fontSize(8).text('ORDER TO (SUPPLIER)', L + 12, y0 + 9, { characterSpacing: .8 });
  doc.fillColor(C.maroon).font('serifB').fontSize(13).text(v.name, L + 12, y0 + 21, { width: bw - 20 });
  doc.fillColor(C.ink).font('sans').fontSize(9).text(left, L + 12, doc.y + 2, { width: bw - 20 });
  meta.forEach(([k, val], i) => { const yy = y0 + 10 + i * 15; doc.fillColor(C.maroon).font('sansB').fontSize(9).text(k, L + bw + 20, yy, { width: 80, lineBreak: false }); doc.fillColor(C.ink).font('sans').text(val, L + bw + 102, yy, { width: bw - 100, lineBreak: false }); });
  doc.y = y0 + h + 14;
  doc.font('serifB').fontSize(11).fillColor(C.maroon).text(`Subject: Purchase order for supply against our order ${po.order_ref}`, L, doc.y, { width: W });
  doc.moveDown(.4).font('sans').fontSize(9.5).fillColor(C.ink).text(`Dear ${v.contact_name || v.name}, please supply the items below as per the terms in this purchase order. Kindly confirm receipt, availability and the dispatch date by reply.`, { width: W, align: 'justify' });
  heading(doc, 'A.  Items Ordered');
  table(doc, { cols: [{ t: '#', w: 26 }, { t: 'Item / Supplier SKU', w: 215 }, { t: 'Expected dispatch', w: 90, a: 'center' }, { t: 'Notes', w: 90 }, { t: 'Amount (₹)', w: 94, a: 'right' }], font: 9,
    rows: items.map((i, n) => [n + 1, i.supplier_sku || 'As discussed', i.expected_dispatch_date ? dmy(i.expected_dispatch_date) : 'To be confirmed', i.note || '', i.purchase_cost_paise == null ? 'To be confirmed' : inr(Number(i.purchase_cost_paise))]) });
  heading(doc, 'B.  Summary');
  ensure(doc, 70); kv(doc, [['Order value (before GST)', '₹ ' + inr(total), { vBold: true, lFill: C.cream2 }], ['GRAND TOTAL (before GST)', '₹ ' + inr(total), { lFill: C.green, vFill: C.green, lColor: C.cream, vColor: C.cream, vBold: true }]], { x: L + W - 280, lw: 160, vw: 120, font: 9.5, align: 'right' });
  if (priced.length) doc.moveDown(.3).font('sansI').fontSize(9.5).fillColor(C.ink).text(`Amount in words: ${rupeesInWords(total)}`, L, doc.y, { width: W });
  if (priced.length < items.length) doc.moveDown(.2).font('sans').fontSize(8.5).fillColor(C.muted).text('Items marked "To be confirmed" are not included in the total.', L, doc.y, { width: W });
  heading(doc, 'C.  Purchase Terms');
  kv(doc, [['Billing', `Please invoice ${DOCUMENT_ISSUER.displayName}, ${ID.address}. ${ID.ids}.`], ['Taxes', 'GST extra as applicable at the prevailing rate. Please quote our GSTIN on your invoice.'],
    ['Delivery', 'Deliver to our registered address above unless we confirm another address in writing. Please send the tracking or transporter details when you dispatch.'],
    ['Inspection', 'Goods are accepted after inspection. Damaged, wrong or dead-on-arrival goods will be reported to you and are to be replaced or credited.'],
    ['Changes', 'Changes to quantity, price or dispatch date take effect only when we confirm them in writing.']], { lw: 120, font: 9 });
  heading(doc, 'D.  Acknowledgement');
  doc.font('sans').fontSize(9.5).fillColor(C.ink).text('Please sign and return a copy of this purchase order, or confirm by email, to acknowledge it.', L, doc.y, { width: W }); doc.moveDown(.5);
  ensure(doc, 130); const sy = doc.y, sw = W / 2 - 4;
  [[`For ${I.legal}`, 0], [`Accepted by Supplier — ${v.name}`, 1]].forEach(([t, i]) => { const x = L + i * (sw + 8); doc.rect(x, sy, sw, 20).fill(C.cream2); doc.rect(x, sy, sw, 78).lineWidth(.6).strokeColor(C.gold).stroke(); doc.fillColor(C.maroon).font('sansB').fontSize(9.5).text(t, x + 8, sy + 5, { width: sw - 16, lineBreak: false }); doc.fillColor(C.muted).font('sans').fontSize(8.5).text('Signature & Seal:', x + 8, sy + 32).text('Name / Designation / Date:', x + 8, sy + 62); });
  doc.y = sy + 90; ensure(doc, 44);
  const ny = doc.y; doc.rect(L, ny, W, 34).fill(C.cream2); doc.rect(L, ny, 3, 34).fill(C.maroon);
  doc.fillColor(C.ink).font('sans').fontSize(9).text(`Questions about this purchase order? Call or WhatsApp ${I.phone} or write to ${I.email}. Thank you for supplying ${I.legal}.`, L + 12, ny + 6, { width: W - 24 });
  decorate(doc, { name: I.name, sub: I.sub, right: 'Purchase Order', footer: I.footer });
  return toBuffer(doc);
}
