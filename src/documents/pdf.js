import PDFDocument from 'pdfkit';
import { DOCUMENT_ISSUER, issuerTaxIds } from './identity.js';
import path from 'node:path'; import { fileURLToPath } from 'node:url';
const A = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets');
// Palette taken from the Sri Ranga catalogue and templates.
export const C = { green: '#103D27', gold: '#E9B82F', goldD: '#B8860B', cream: '#FBF3D5', cream2: '#F5E6A3', maroon: '#6B1409', ink: '#1F2A22', muted: '#6B6B5E', line: '#E2D4A0', white: '#FFFFFF' };
export const inr = p => { const neg = p < 0; p = Math.abs(p); const r = String(Math.floor(p / 100)), f = String(p % 100).padStart(2, '0'); const s = r.length > 3 ? r.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + r.slice(-3) : r; return (neg ? '-' : '') + s + '.' + f; };
export const dmy = d => { d = new Date(d); return `${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()}`; };
export function newDoc(title) {
  const doc = new PDFDocument({ size: 'A4', margins: { top: 84, bottom: 52, left: 40, right: 40 }, bufferPages: true, info: { Title: title, Author: DOCUMENT_ISSUER.displayName } });
  doc.registerFont('sans', `${A}/fonts/Carlito-Regular.ttf`); doc.registerFont('sansB', `${A}/fonts/Carlito-Bold.ttf`); doc.registerFont('sansI', `${A}/fonts/Carlito-Italic.ttf`);
  doc.registerFont('serifB', `${A}/fonts/Caladea-Bold.ttf`); doc.registerFont('serifBI', `${A}/fonts/Caladea-BoldItalic.ttf`);
  return doc;
}
export const toBuffer = doc => new Promise((ok, no) => { const b = []; doc.on('data', d => b.push(d)); doc.on('end', () => ok(Buffer.concat(b))); doc.on('error', no); doc.end(); });
const limit = doc => doc.page.height - doc.page.margins.bottom;
export const ensure = (doc, h) => { if (doc.y + h > limit(doc)) { doc.addPage(); doc.y = doc.page.margins.top; } };
export const content = doc => doc.page.width - doc.page.margins.left - doc.page.margins.right;
export function heading(doc, txt) { ensure(doc, 60); doc.moveDown(.6); doc.font('serifB').fontSize(13).fillColor(C.maroon).text(txt, doc.page.margins.left, doc.y); doc.moveDown(.35); }
export function table(doc, { x = doc.page.margins.left, cols, rows, font = 8.5, pad = 4, headFont, zebra = false }) {
  let y = doc.y; const W = cols.reduce((a, c) => a + c.w, 0), hf = headFont || font;
  const hdr = () => { const h = Math.max(...cols.map(c => doc.font('sansB').fontSize(hf).heightOfString(c.t, { width: c.w - pad * 2 }))) + pad * 2; doc.rect(x, y, W, h).fill(C.green); let cx = x; for (const c of cols) { doc.fillColor(C.cream).font('sansB').fontSize(hf).text(c.t, cx + pad, y + pad, { width: c.w - pad * 2, align: c.a || 'left' }); cx += c.w; } y += h; };
  hdr();
  rows.forEach((r, ri) => {
    const cells = Array.isArray(r) ? r : r.c, bold = !Array.isArray(r) && r.bold, fill = !Array.isArray(r) && r.fill;
    const f = bold ? 'sansB' : 'sans';
    const h = Math.max(...cols.map((c, i) => doc.font(f).fontSize(font).heightOfString(String(cells[i] ?? ''), { width: c.w - pad * 2 }))) + pad * 2;
    if (y + h > limit(doc)) { doc.addPage(); y = doc.page.margins.top; hdr(); }
    if (fill || (zebra && ri % 2)) doc.rect(x, y, W, h).fill(fill || '#FFFCF0');
    doc.moveTo(x, y + h).lineTo(x + W, y + h).lineWidth(.5).strokeColor(C.line).stroke();
    let cx = x; cols.forEach((c, i) => { doc.fillColor(C.ink).font(f).fontSize(font).text(String(cells[i] ?? ''), cx + pad, y + pad, { width: c.w - pad * 2, align: c.a || 'left' }); cx += c.w; });
    y += h;
  });
  doc.x = doc.page.margins.left; doc.y = y + 4; return y;
}
// Two-column "label | value" block (terms, summary). opts.labelFill / valueFill / boldValue.
export function kv(doc, rows, { x = doc.page.margins.left, lw = 120, vw, font = 9, pad = 5, labelFill = C.cream, labelColor = C.maroon, align = 'left', boxed = true } = {}) {
  vw ??= content(doc) - lw; let y = doc.y;
  for (const r of rows) {
    const [l, v, o = {}] = r;
    const h = Math.max(doc.font('sansB').fontSize(font).heightOfString(l, { width: lw - pad * 2 }), doc.font(o.vBold ? 'sansB' : 'sans').fontSize(font).heightOfString(v, { width: vw - pad * 2 })) + pad * 2;
    if (y + h > limit(doc)) { doc.addPage(); y = doc.page.margins.top; }
    doc.rect(x, y, lw, h).fill(o.lFill || labelFill); doc.rect(x + lw, y, vw, h).fill(o.vFill || C.white);
    if (boxed) doc.rect(x, y, lw + vw, h).lineWidth(.5).strokeColor(C.line).stroke();
    doc.fillColor(o.lColor || labelColor).font('sansB').fontSize(font).text(l, x + pad, y + pad, { width: lw - pad * 2 });
    doc.fillColor(o.vColor || C.ink).font(o.vBold ? 'sansB' : 'sans').fontSize(font).text(v, x + lw + pad, y + pad, { width: vw - pad * 2, align });
    y += h;
  }
  doc.x = doc.page.margins.left; doc.y = y + 4; return y;
}
export function check(doc, x, y) { doc.save().lineWidth(1.6).strokeColor(C.green).moveTo(x, y + 4).lineTo(x + 3, y + 7).lineTo(x + 9, y).stroke().restore(); }
// Branded header band + footer band on every page (called once after the content is laid out).
export function decorate(doc, { name, sub, lines = [], right, footer, bandH = 56 }) {
  const { count } = doc.bufferedPageRange(), W = doc.page.width, H = doc.page.height;
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i); const m = doc.page.margins; doc.page.margins = { top: 0, bottom: 0, left: m.left, right: m.right };
    doc.rect(0, 0, W, bandH).fill(C.green); doc.rect(0, bandH, W, 2.5).fill(C.gold);
    const ls = bandH - 14; doc.save().circle(40 + ls / 2, bandH / 2, ls / 2).clip(); doc.image(LOGO, 40, bandH / 2 - ls / 2, { width: ls }); doc.restore();
    doc.circle(40 + ls / 2, bandH / 2, ls / 2).lineWidth(1.2).strokeColor(C.gold).stroke();
    const tx = 40 + ls + 12; doc.fillColor(C.cream).font('serifB').fontSize(sub ? 13 : 15).text(name, tx, sub ? 13 : 7, { width: 340, lineBreak: false });
    if (sub) doc.fillColor(C.gold).font('sans').fontSize(7).text(sub, tx, 31, { characterSpacing: 1.6, lineBreak: false });
    lines.forEach((l, k) => doc.fillColor(l.startsWith('GSTIN:') ? C.gold : C.cream).font('sans').fontSize(7.2).text(l, tx, 25 + k * 9, { width: W - tx - 40, lineBreak: false }));
    if (right) doc.fillColor(C.gold).font('serifB').fontSize(12).text(right, W - 240, 20, { width: 200, align: 'right', lineBreak: false });
    doc.rect(0, H - 34, W, 34).fill(C.green); doc.rect(0, H - 36.5, W, 2.5).fill(C.gold);
    doc.fillColor(C.cream).font('sansB').fontSize(8).text(DOCUMENT_ISSUER.displayName, 40, H - 31, { width: W - 80, lineBreak: false });
    doc.fillColor(C.cream).font('sans').fontSize(7.5).text(issuerTaxIds, 40, H - 21, { width: W - 80, lineBreak: false });
    doc.fillColor(C.cream).font('sans').fontSize(7.5).text(footer, 40, H - 11, { width: 400, lineBreak: false });
    doc.font('sansB').text(`Page ${i + 1}`, W - 140, H - 11, { width: 100, align: 'right', lineBreak: false });
    doc.page.margins = m;
  }
}
export const LOGO = `${A}/logo.png`;
