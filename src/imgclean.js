// Removes private metadata (GPS position, camera and owner details, embedded text) from customer photos before they are stored. No dependencies.
// JPEG: drops APP1 (Exif, XMP), APP13 (IPTC), other application segments and comments, keeping JFIF, the Adobe colour flag and any ICC colour profile; keeps a minimal
// Exif block holding only the orientation so phone photos are not shown sideways. PNG: drops eXIf, tEXt, zTXt, iTXt and tIME chunks.
// Anything that does not parse cleanly is returned unchanged by the caller's check (stripped result must still sniff as the same type).
const orientationOf = seg => { // seg = APP1 payload starting "Exif\0\0"
  if (seg.length < 14 || seg.toString('latin1', 0, 6) !== 'Exif\0\0') return null;
  const t = seg.subarray(6), le = t.toString('latin1', 0, 2) === 'II'; if (!le && t.toString('latin1', 0, 2) !== 'MM') return null;
  const u16 = o => le ? t.readUInt16LE(o) : t.readUInt16BE(o), u32 = o => le ? t.readUInt32LE(o) : t.readUInt32BE(o);
  try {
    let o = u32(4); const n = u16(o); o += 2;
    for (let i = 0; i < n; i++, o += 12) if (u16(o) === 0x0112) { const v = u16(o + 8); return v >= 1 && v <= 8 ? v : null; }
  } catch { /* truncated Exif */ }
  return null;
};
const exifOrientation = v => Buffer.from([0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, 0x00, 0x01, 0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, v, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);

export function stripJpeg(buf) {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return buf;
  const out = [buf.subarray(0, 2)]; let i = 2, orient = null;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) return buf; const m = buf[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m === 0xda) { out.push(buf.subarray(i)); break; } // start of scan: the rest is image data
    if (m === 0xd9) { out.push(buf.subarray(i)); break; }
    if (m >= 0xd0 && m <= 0xd7 || m === 0x01) { out.push(buf.subarray(i, i + 2)); i += 2; continue; }
    const len = buf.readUInt16BE(i + 2); if (len < 2 || i + 2 + len > buf.length) return buf;
    const seg = buf.subarray(i, i + 2 + len), keep = m === 0xe0 || m === 0xee || m === 0xdb || m === 0xdd || (m >= 0xc0 && m <= 0xcf); // JFIF, Adobe colour flag, tables, frame header
    if (m === 0xe1) { const o = orientationOf(seg.subarray(4)); if (o) orient = o; }
    else if (m === 0xe2 && seg.toString('latin1', 4, 16) === 'ICC_PROFILE\0') out.push(seg);
    else if (keep) out.push(seg);
    i += 2 + len;
  }
  if (orient && orient !== 1) out.splice(1, 0, exifOrientation(orient));
  const r = Buffer.concat(out); return r.length >= 4 && r[0] === 0xff && r[1] === 0xd8 ? r : buf;
}

const DROP = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);
export function stripPng(buf) {
  const SIGN = 8; let i = SIGN; const out = [buf.subarray(0, SIGN)];
  while (i + 12 <= buf.length) {
    const len = buf.readUInt32BE(i), type = buf.toString('latin1', i + 4, i + 8), end = i + 12 + len; if (end > buf.length) return buf;
    if (!DROP.has(type)) out.push(buf.subarray(i, end)); i = end; if (type === 'IEND') break;
  }
  return Buffer.concat(out);
}
export const stripMetadata = (buf, type) => type === 'jpeg' ? stripJpeg(buf) : type === 'png' ? stripPng(buf) : buf;
