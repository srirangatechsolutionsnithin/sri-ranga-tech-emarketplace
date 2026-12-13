// Minimal QR Code encoder (ISO/IEC 18004): byte mode, error-correction level M, versions 1-10 (up to 216 bytes). No dependencies.
// Used to draw the UPI payment QR for an order. Returns a square matrix of booleans (true = dark module) or an SVG string.
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const gmul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
const rsGen = n => { let g = [1]; for (let i = 0; i < n; i++) { const r = new Array(g.length + 1).fill(0); g.forEach((c, j) => { r[j] ^= c; r[j + 1] ^= gmul(c, EXP[i]); }); g = r; } return g; };
const rsEc = (data, n) => { const g = rsGen(n), r = new Array(n).fill(0); for (const d of data) { const f = d ^ r.shift(); r.push(0); if (f) g.slice(1).forEach((c, i) => { r[i] ^= gmul(c, f); }); } return r; };
// level M: [ec codewords per block, [[blocks, data codewords per block], ...]]
const M = { 1: [10, [[1, 16]]], 2: [16, [[1, 28]]], 3: [26, [[1, 44]]], 4: [18, [[2, 32]]], 5: [24, [[2, 43]]], 6: [16, [[4, 27]]], 7: [18, [[4, 31]]], 8: [22, [[2, 38], [2, 39]]], 9: [22, [[3, 36], [2, 37]]], 10: [26, [[4, 43], [1, 44]]] };
const ALIGN = { 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50] };
const dataCap = v => M[v][1].reduce((s, [n, d]) => s + n * d, 0);
const bch = (v, poly, hi) => { let r = v; while (Math.floor(Math.log2(r)) >= hi) r ^= poly << (Math.floor(Math.log2(r)) - hi); return r; };
const MASKS = [(r, c) => (r + c) % 2 === 0, r => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0, (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0, (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0];
function penalty(m) {
  const n = m.length; let p = 0;
  for (let k = 0; k < 2; k++) for (let i = 0; i < n; i++) { let run = 1; for (let j = 1; j < n; j++) { const a = k ? m[j][i] : m[i][j], b = k ? m[j - 1][i] : m[i][j - 1]; if (a === b) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1; } }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < n - 1; j++) if (m[i][j] === m[i][j + 1] && m[i][j] === m[i + 1][j] && m[i][j] === m[i + 1][j + 1]) p += 3;
  const pat = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0], rev = [...pat].reverse();
  for (let k = 0; k < 2; k++) for (let i = 0; i < n; i++) for (let j = 0; j <= n - 11; j++) { const seg = pat.map((_, t) => (k ? m[j + t][i] : m[i][j + t]) ? 1 : 0); if (seg.every((v, t) => v === pat[t]) || seg.every((v, t) => v === rev[t])) p += 40; }
  const dark = m.flat().filter(Boolean).length; p += Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
  return p;
}
export function qrMatrix(text) {
  const bytes = [...Buffer.from(String(text), 'utf8')];
  let ver = 0; for (let v = 1; v <= 10; v++) if (bytes.length + (v < 10 ? 2 : 3) <= dataCap(v) ) { ver = v; break; } // 4-bit mode + length + data (+ terminator) fit in whole codewords
  if (!ver) throw new Error('qr_too_long');
  const cap = dataCap(ver), bits = []; const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); };
  put(4, 4); put(bytes.length, ver < 10 ? 8 : 16); bytes.forEach(b => put(b, 8)); put(0, Math.min(4, cap * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const cw = []; for (let i = 0; i < bits.length; i += 8) cw.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; cw.length < cap; pad ^= 0xec ^ 0x11) cw.push(pad);
  const [ecn, groups] = M[ver], blocks = []; let at = 0;
  for (const [count, size] of groups) for (let i = 0; i < count; i++) { const d = cw.slice(at, at + size); at += size; blocks.push({ d, e: rsEc(d, ecn) }); }
  const out = []; const maxD = Math.max(...blocks.map(b => b.d.length));
  for (let i = 0; i < maxD; i++) blocks.forEach(b => { if (i < b.d.length) out.push(b.d[i]); }); for (let i = 0; i < ecn; i++) blocks.forEach(b => out.push(b.e[i]));
  const stream = []; out.forEach(b => put2(stream, b)); function put2(a, b) { for (let i = 7; i >= 0; i--) a.push((b >> i) & 1); }
  const n = 17 + 4 * ver, mod = Array.from({ length: n }, () => new Array(n).fill(false)), fn = Array.from({ length: n }, () => new Array(n).fill(false));
  const set = (r, c, v) => { if (r >= 0 && c >= 0 && r < n && c < n) { mod[r][c] = v; fn[r][c] = true; } };
  const finder = (r0, c0) => { for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) set(r0 + r, c0 + c, r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4))); };
  finder(0, 0); finder(0, n - 7); finder(n - 7, 0);
  for (let i = 8; i < n - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const al = ALIGN[ver] || []; for (const r of al) for (const c of al) { if ((r === 6 && c === 6) || (r === 6 && c === al[al.length - 1]) || (r === al[al.length - 1] && c === 6)) continue; for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) set(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1); }
  set(n - 8, 8, true);
  for (let i = 0; i < 9; i++) { if (!fn[8][i]) set(8, i, false); if (!fn[i][8]) set(i, 8, false); } for (let i = 0; i < 8; i++) { set(8, n - 1 - i, false); set(n - 1 - i, 8, false); }
  if (ver >= 7) { const v = (ver << 12) | bch(ver << 12, 0x1f25, 12); for (let i = 0; i < 18; i++) { const bit = ((v >> i) & 1) === 1, a = Math.floor(i / 3), b = n - 11 + (i % 3); set(a, b, bit); set(b, a, bit); } }
  const place = mask => {
    const m = mod.map(r => [...r]); let i = 0, up = true;
    for (let c = n - 1; c > 0; c -= 2) { if (c === 6) c--; for (let k = 0; k < n; k++) { const r = up ? n - 1 - k : k; for (const cc of [c, c - 1]) if (!fn[r][cc]) { const bit = i < stream.length ? stream[i] === 1 : false; i++; m[r][cc] = bit !== MASKS[mask](r, cc); } } up = !up; }
    const f = ((0 << 3) | mask), fmt = (((f << 10) | bch(f << 10, 0x537, 10)) ^ 0x5412);
    for (let t = 0; t < 15; t++) { const bit = ((fmt >> t) & 1) === 1; if (t < 6) m[t][8] = bit; else if (t < 8) m[t + 1][8] = bit; else m[n - 15 + t][8] = bit; if (t < 8) m[8][n - 1 - t] = bit; else if (t < 9) m[8][15 - t] = bit; else m[8][14 - t] = bit; }
    m[n - 8][8] = true; return m;
  };
  let best = null, bp = Infinity; for (let k = 0; k < 8; k++) { const m = place(k), p = penalty(m); if (p < bp) { bp = p; best = m; } }
  return best;
}
// SVG string (4-module quiet zone, black on white so every UPI app can scan it). Built only from booleans, never from user text.
export function qrSvg(text, px = 4) {
  const m = qrMatrix(text), n = m.length, s = n + 8; let d = '';
  m.forEach((row, r) => { let c = 0; while (c < n) { if (row[c]) { let e = c; while (e < n && row[e]) e++; d += `M${c + 4} ${r + 4}h${e - c}v1h-${e - c}z`; c = e; } else c++; } });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" width="${s * px}" height="${s * px}" role="img" aria-label="UPI payment QR code" shape-rendering="crispEdges"><rect width="${s}" height="${s}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
