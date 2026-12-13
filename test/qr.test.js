import test from 'node:test'; import assert from 'node:assert/strict'; import { qrMatrix, qrSvg } from '../src/qr.js';
test('qr encoder: square symbol with finder patterns, deterministic, grows with the text, refuses oversize input', () => {
  const m = qrMatrix('upi://pay?pa=a@b&am=1.00&cu=INR'); assert.ok(m.length >= 21 && (m.length - 17) % 4 === 0); assert.equal(m.length, m[0].length);
  for (const [r, c] of [[0, 0], [0, m.length - 7], [m.length - 7, 0]]) { assert.ok(m[r][c] && m[r + 6][c + 6] && m[r + 3][c + 3] && !m[r + 1][c + 1]); }
  assert.deepEqual(qrMatrix('hello'), qrMatrix('hello')); assert.ok(qrMatrix('x'.repeat(150)).length > qrMatrix('x'.repeat(10)).length);
  assert.match(qrSvg('hello'), /^<svg[^>]+viewBox/); assert.throws(() => qrMatrix('x'.repeat(300)), /qr_too_long/);
});

