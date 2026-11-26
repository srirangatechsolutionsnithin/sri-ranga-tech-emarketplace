import test from 'node:test'; import assert from 'node:assert/strict';
process.env.DATABASE_URL ||= 'postgres://x'; // gst.js is pure; config check only
import { computeQuotation, GSTIN_RE } from '../src/gst.js';
const L = (qty, unitPaise, gstBps = 1800) => ({ qty, unitPaise, gstBps });
test('intra-state splits 9% CGST + 9% SGST', () => {
  const r = computeQuotation({ lines: [L(2, 1000000)], placeOfSupply: '29' });
  assert.equal(r.cgst, 180000); assert.equal(r.sgst, 180000); assert.equal(r.igst, 0); assert.equal(r.total, 2360000);
});
test('inter-state charges 18% IGST', () => {
  const r = computeQuotation({ lines: [L(2, 1000000)], placeOfSupply: '27' });
  assert.equal(r.igst, 360000); assert.equal(r.cgst + r.sgst, 0);
});
test('discount allocation sums exactly and total = taxable + tax', () => {
  const r = computeQuotation({ lines: [L(1, 33333), L(3, 12345), L(1, 99999)], discountPaise: 10001, placeOfSupply: '29', extraLines: [{ qty: 1, unitPaise: 500000, gstBps: 1800 }] });
  const goods = 33333 + 3 * 12345 + 99999;
  assert.equal(r.lines.slice(0, 3).reduce((a, l) => a + l.taxable, 0), goods - 10001);
  assert.equal(r.total, r.taxable + r.cgst + r.sgst + r.igst);
});
test('discount above goods value is rejected', () => assert.throws(() => computeQuotation({ lines: [L(1, 100)], discountPaise: 101, placeOfSupply: '29' })));
test('GSTIN format check accepts Sri Ranga GSTIN and rejects junk', () => { assert.ok(GSTIN_RE.test('29AVWPN4693B1ZW')); assert.ok(!GSTIN_RE.test('29AVWPN4693B1')); assert.ok(!GSTIN_RE.test('99XXXXX0000X0ZX')); });
