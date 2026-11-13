import crypto from 'node:crypto';
// Structural checks on a signed PDF that need no third-party library. These can REJECT a document, but only a real signature verifier (CMS/PKCS#7 + certificate chain,
// injected as `signatureVerifier`) can make it VERIFIED. Without one the outcome is REQUIRES_MANUAL_REVIEW, never VERIFIED.
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
export function inspectSignedPdf(signed, original) {
  const out = { isPdf: signed.subarray(0, 5).toString('latin1') === '%PDF-', size: signed.length, sha256: sha(signed), originalIntact: false, signatures: 0, byteRangeOk: false, contentsPresent: false, problems: [] };
  if (!out.isPdf) { out.problems.push('not_a_pdf'); return out; }
  // incremental signing keeps the original bytes as an untouched prefix, so the prefix hash must equal the hash we sent for signing
  out.originalIntact = signed.length >= original.length && sha(signed.subarray(0, original.length)) === sha(original);
  if (!out.originalIntact) out.problems.push('original_content_changed');
  const text = signed.toString('latin1'), re = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g; let m, last = null;
  while ((m = re.exec(text))) { out.signatures++; last = m.slice(1, 5).map(Number); }
  if (!out.signatures) { out.problems.push('no_signature_found'); return out; }
  const [a, b, c, d] = last; out.byteRange = last;
  out.byteRangeOk = a === 0 && b > 0 && a + b < c && c + d === signed.length;   // the last signature must cover everything except its own /Contents
  if (!out.byteRangeOk) out.problems.push('byte_range_does_not_cover_file');
  const gap = signed.subarray(a + b, c).toString('latin1'); out.contentsPresent = /^<[0-9A-Fa-f\s]+>$/.test(gap) && gap.replace(/[<>\s0]/g, '').length > 0;
  if (!out.contentsPresent) out.problems.push('empty_or_malformed_contents');
  else out.contentsHex = gap.slice(1, -1).replace(/\s/g, '').replace(/(00)+$/, '');
  return out;
}
export const signedRange = (signed, [a, b, c, d]) => Buffer.concat([signed.subarray(a, a + b), signed.subarray(c, c + d)]);
// Test helper: appends an incremental-update signature dictionary with an opaque placeholder (NOT a real CMS signature) to `original`.
// `tamperOriginal` alters one byte of the original content to simulate a document changed after the hash was taken.
export function fakeSignedPdf(original, { contentsHex = 'ab'.repeat(32), tamperOriginal = false } = {}) {
  const base = Buffer.from(original); if (tamperOriginal) base[base.length - 3] ^= 1;
  const hex = contentsHex.padEnd(256, '0'), num = n => String(n).padStart(10, ' '), tail = Buffer.from('>\n>>\nendobj\n%%EOF\n');
  const pre = (b, c, d) => Buffer.concat([base, Buffer.from(`\n9 0 obj\n<< /Type /Sig /Filter /Adobe.PPKLite /ByteRange [0 ${num(b)} ${num(c)} ${num(d)}] /Contents `)]);
  const b = pre(0, 0, 0).length, c = b + 1 + hex.length + 1, d = c + tail.length - c; // '<' + hex + '>' occupies [b, c)
  const total = b + 1 + hex.length + tail.length; void d;
  return Buffer.concat([pre(b, c, total - c), Buffer.from('<' + hex), tail]);
}
