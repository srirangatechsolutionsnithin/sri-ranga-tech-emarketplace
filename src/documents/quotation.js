import { newDoc, toBuffer, decorate, heading, table, kv, ensure, check, content, C, inr, dmy } from './pdf.js';
import { QUOTE_ISSUER as I, INVOICE_ISSUER as ID } from './issuer.js';
import { DOCUMENT_ISSUER } from './identity.js';
import { rupeesInWords } from './words.js';

// d: { q (quotation row + lines[{kind}]), client:{name,attention,address,phone,email,gstin}, preparedBy, ref }
export async function quotationPdf(d) {
  const { q } = d, doc = newDoc(`Quotation ${q.number}`), L = doc.page.margins.left, W = content(doc);
  const amt = l => l.qty * l.unit_paise, hw = q.lines.filter(l => l.kind === 'product'), sv = q.lines.filter(l => l.kind !== 'product');
  const sum = a => a.reduce((s, l) => s + amt(l), 0);
  doc.y = 84; doc.fillColor(C.goldD).font('sansB').fontSize(8).text('PROPOSAL & COMMERCIAL OFFER', L, doc.y, { characterSpacing: 1 });
  doc.font('serifB').fontSize(26).fillColor(C.maroon).text('Quotation', L, doc.y + 2);
  doc.moveTo(L, doc.y + 2).lineTo(L + W, doc.y + 2).lineWidth(1.4).strokeColor(C.gold).stroke(); doc.y += 6; doc.fillColor(C.muted).font('sans').fontSize(8).text(`${DOCUMENT_ISSUER.displayName}  |  ${ID.address}  |  ${ID.ids}`, L, doc.y, { width: W }); doc.y += 8;
  // Client / meta boxes
  const y0 = doc.y, bw = W / 2 - 4, c = d.client;
  const left = [c.attention && `Attention: ${c.attention}`, c.address, `Phone: ${c.phone || '-'}   |   Email: ${c.email || '-'}`, `GSTIN: ${c.gstin || '-'}`].filter(Boolean).join('\n');
  const meta = [['Quotation No.:', q.number], ['Date:', dmy(q.created_at)], ['Valid until:', dmy(q.valid_until)], ['Version:', `V${q.revision || 1}`], ['Prepared by:', d.preparedBy], ['Audit ref.:', d.ref]];
  const lh = doc.font('serifB').fontSize(13).heightOfString(c.name, { width: bw - 20 }) + doc.font('sans').fontSize(9).heightOfString(left, { width: bw - 20 }) + 36, h = Math.max(lh, 108);
  doc.rect(L, y0, bw, h).fill(C.cream); doc.rect(L + bw + 8, y0, bw, h).fill(C.cream); doc.rect(L, y0, 3, h).fill(C.gold); doc.rect(L + bw + 8, y0, 3, h).fill(C.gold);
  doc.fillColor(C.goldD).font('sansB').fontSize(8).text('QUOTATION TO', L + 12, y0 + 9, { characterSpacing: .8 });
  doc.fillColor(C.maroon).font('serifB').fontSize(13).text(c.name, L + 12, y0 + 21, { width: bw - 20 });
  doc.fillColor(C.ink).font('sans').fontSize(9).text(left, L + 12, doc.y + 2, { width: bw - 20 });
  meta.forEach(([k, v], i) => { const yy = y0 + 10 + i * 15; doc.fillColor(C.maroon).font('sansB').fontSize(9).text(k, L + bw + 20, yy, { width: 72, lineBreak: false }); doc.fillColor(C.ink).font('sans').text(v, L + bw + 94, yy, { width: bw - 92, lineBreak: false }); });
  doc.y = y0 + h + 14;
  doc.font('serifB').fontSize(11).fillColor(C.maroon).text(`Subject: ${q.subject || 'Supply, installation and configuration of IT infrastructure at ' + (d.site || c.name)}`, L, doc.y, { width: W });
  doc.moveDown(.4).font('sans').fontSize(9.5).fillColor(C.ink).text(`Dear ${c.attention || c.name}, thank you for the opportunity to quote. Following our site audit, we are pleased to submit the proposal below. Hardware is quoted at transparent market cost, and our service fee is fixed — there are no hidden charges.`, { width: W, align: 'justify' });
  const row = (l, i) => [i + 1, l.description + (l.sku ? `\nModel / SKU: ${l.sku}` : '') + (l.hsn_sac ? `\nHSN/SAC ${l.hsn_sac}` : ''), l.qty, inr(l.unit_paise), `${l.gst_bps / 100}%`, inr(amt(l))];
  const cols = t => [{ t: '#', w: 26 }, { t, w: 232 }, { t: 'Qty', w: 38, a: 'center' }, { t: 'Unit Price (₹)', w: 84, a: 'right' }, { t: 'GST %', w: 46, a: 'center' }, { t: 'Amount (₹)', w: 89, a: 'right' }];
  if (hw.length) { heading(doc, 'A.  Hardware & Licences'); table(doc, { cols: cols('Description / Make & Model'), rows: hw.map(row), font: 9 }); }
  if (sv.length) { heading(doc, `${hw.length ? 'B' : 'A'}.  Services & Professional Fees`); table(doc, { cols: cols('Service'), rows: sv.map(row), font: 9 }); }
  if (q.change_note) { doc.moveDown(.6).font('sansB').fontSize(9.5).fillColor(C.maroon).text(`Changes in this version (V${q.revision}): `, L, doc.y, { width: W, continued: true }).font('sans').fillColor(C.ink).text(q.change_note); }
  heading(doc, 'C.  Summary');
  const slabs = [...new Set(q.lines.map(l => l.gst_bps))].sort((a, b) => a - b), tax = (k, b) => q.lines.filter(l => l.gst_bps === b).reduce((s, l) => s + l[k + '_paise'], 0);
  const rows = [['Hardware & licences subtotal', '₹ ' + inr(sum(hw))], ['Services subtotal', '₹ ' + inr(sum(sv))], ['Discount (if any)', '₹ ' + inr(q.discount_paise)], ['Taxable value', '₹ ' + inr(q.taxable_paise)]];
  for (const b of slabs) for (const k of ['cgst', 'sgst', 'igst']) { const v = tax(k, b); if (v || (q[k + '_paise'] && false)) rows.push([`${k.toUpperCase()} @ ${b / (k === 'igst' ? 100 : 200)}%`, '₹ ' + inr(v)]); }
  rows.push(['GRAND TOTAL', '₹ ' + inr(q.total_paise), { lFill: C.green, vFill: C.green, lColor: C.cream, vColor: C.cream, vBold: true }]);
  ensure(doc, rows.length * 20 + 10); kv(doc, rows.map(r => [r[0], r[1], { vBold: true, lFill: C.cream2, ...(r[2] || {}) }]), { x: L + W - 280, lw: 160, vw: 120, font: 9.5, align: 'right' });
  doc.moveDown(.3).font('sansI').fontSize(9.5).fillColor(C.ink).text(`Amount in words: ${rupeesInWords(q.total_paise)}`, L, doc.y, { width: W });
  heading(doc, 'D.  What Is Included');
  for (const t of ['Free site audit and requirement assessment', 'Equipment configuration, security hardening and testing', 'Network diagram, configuration records and handover documentation', 'First-year AMC is free only when you opt for the end-to-end package: supply, installation, configuration, security and support (Ref. Annual Maintenance Contract)', 'Remote support during the warranty / AMC period']) { ensure(doc, 16); check(doc, L + 4, doc.y + 1); doc.font('sans').fontSize(9.5).fillColor(C.ink).text(t, L + 20, doc.y, { width: W - 20 }); doc.moveDown(.25); }
  heading(doc, 'E.  Commercial Terms');
  const tbc = v => v ?? '[to be confirmed]', days = Math.max(1, Math.round((new Date(q.valid_until) - new Date(q.created_at)) / 864e5));
  kv(doc, [['Validity', `This quotation is valid for ${days} days from the date above.`], ['Payment terms', `${q.payment_terms} Payment by NEFT / UPI / cheque in favour of Sri Ranga Tech Solutions.`],
    ['Delivery / timeline', `Hardware: ${tbc(q.hardware_days)} days from advance. Installation: ${tbc(q.install_days)} days from delivery, subject to site readiness.`],
    ['Warranty', `Hardware as per manufacturer warranty, serviced through the manufacturer / distributor. Installation workmanship: ${tbc(q.workmanship_months)} months.`],
    ['Taxes', 'GST extra as applicable at the prevailing rate. Prices exclude any customs, freight or insurance unless stated.'],
    ['Price basis', 'Hardware at transparent, distributor-linked market pricing; prices may change if specifications or distributor rates change before order. Distributor quotation available on request.'],
    ['Site readiness', 'Client to provide power, rack space, access and ISP coordination. Delays or re-visits due to site readiness may be charged separately.'],
    ['Exclusions', 'Customs duty, freight and insurance unless stated; work outside the scope above; re-visits or delays caused by site readiness.'],
    ['Scope changes', 'Work outside the scope above will be quoted separately and carried out only after written approval.']], { lw: 120, font: 9 });
  if (q.notes) { heading(doc, 'Notes'); doc.font('sans').fontSize(9.5).fillColor(C.ink).text(q.notes, L, doc.y, { width: W }); doc.moveDown(.4); }
  heading(doc, 'F.  Acceptance'); doc.font('sans').fontSize(9.5).fillColor(C.ink).text('To accept, please sign and return a copy of this quotation with the advance payment / purchase order.', L, doc.y, { width: W }); doc.moveDown(.5);
  ensure(doc, 130); const sy = doc.y, sw = W / 2 - 4;
  [[`For ${I.legal}`, 0], [`Accepted by Client — ${c.name}`, 1]].forEach(([t, i]) => { const x = L + i * (sw + 8); doc.rect(x, sy, sw, 20).fill(C.cream2); doc.rect(x, sy, sw, 78).lineWidth(.6).strokeColor(C.gold).stroke(); doc.fillColor(C.maroon).font('sansB').fontSize(9.5).text(t, x + 8, sy + 5, { width: sw - 16, lineBreak: false }); doc.fillColor(C.muted).font('sans').fontSize(8.5).text('Signature & Seal:', x + 8, sy + 32).text('Name / Designation / Date:', x + 8, sy + 62); });
  doc.y = sy + 90; ensure(doc, 44);
  const ny = doc.y, nh = 34; doc.rect(L, ny, W, nh).fill(C.cream2); doc.rect(L, ny, 3, nh).fill(C.maroon);
  doc.fillColor(C.ink).font('sans').fontSize(9).text(`Questions about this quotation? Call or WhatsApp ${I.phone} or write to ${I.email}. Thank you for considering ${I.legal}.`, L + 12, ny + 6, { width: W - 24 });
  decorate(doc, { name: I.name, sub: I.sub, right: 'Quotation', footer: I.footer });
  return toBuffer(doc);
}
