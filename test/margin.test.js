// Margin maths: integer paise, basis points, exact rounding, no floating point surprises.
import test from 'node:test'; import assert from 'node:assert/strict';
import { marginOf, divRound } from '../src/margin.js';

test('divRound rounds half away from zero and is symmetric', () => {
  assert.equal(divRound(5, 2), 3); assert.equal(divRound(-5, 2), -3); assert.equal(divRound(1, 3), 0); assert.equal(divRound(2, 3), 1); assert.equal(divRound(-2, 3), -1); assert.equal(divRound(0, 7), 0);
  for (let n = -500; n <= 500; n++) for (const d of [1, 2, 3, 7, 100, 10000]) assert.equal(divRound(-n, d) + divRound(n, d), 0, `${n}/${d}`);
});

test('worked example, checked by hand', () => {
  // cost 80,000 + 2,000 + 500 = 82,500; selling 100,000 - 5,000 + 3,000 = 98,000 excl. GST; GST 18% = 17,640; gross 15,500
  const r = marginOf({ purchase_paise: 8_000_000, freight_paise: 200_000, other_cost_paise: 50_000, selling_paise: 10_000_000, discount_paise: 500_000, service_paise: 300_000, gst_bps: 1800 });
  assert.deepEqual(r, { procurement_cost_paise: 8_250_000, selling_ex_gst_paise: 9_800_000, gst_paise: 1_764_000, selling_incl_gst_paise: 11_564_000, gross_profit_paise: 1_550_000, margin_bps: 1582, markup_bps: 1879 });
});

test('GST never enters the margin; losses are negative; edge cases', () => {
  const a = marginOf({ purchase_paise: 1000, selling_paise: 2000, gst_bps: 0 }), b = marginOf({ purchase_paise: 1000, selling_paise: 2000, gst_bps: 2800 });
  assert.equal(a.gross_profit_paise, b.gross_profit_paise); assert.equal(a.margin_bps, b.margin_bps); assert.equal(a.gst_paise, 0); assert.equal(b.gst_paise, 560);
  const loss = marginOf({ purchase_paise: 3000, selling_paise: 2000 }); assert.equal(loss.gross_profit_paise, -1000); assert.equal(loss.margin_bps, -5000); assert.equal(loss.markup_bps, -3333);
  const free = marginOf({ purchase_paise: 500, selling_paise: 0 }); assert.equal(free.margin_bps, null); assert.equal(free.gross_profit_paise, -500);
  const nocost = marginOf({ selling_paise: 1000 }); assert.equal(nocost.markup_bps, null); assert.equal(nocost.margin_bps, 10000);
  assert.deepEqual(marginOf({ selling_paise: 1000, discount_paise: 1001 }), { error: 'discount_exceeds_selling' });
  assert.equal(marginOf({ selling_paise: 1000, discount_paise: 1000 }).margin_bps, null); // fully discounted: zero sale, no percentage
});

test('invariants hold across many combinations, including the largest accepted values', () => {
  const MAX = 100_000_000_000; let n = 0;
  for (const p of [0, 1, 99, 12345, MAX]) for (const f of [0, 777]) for (const s of [0, 1, 5000, 999999, MAX]) for (const d of [0, 3, 4999]) for (const g of [0, 500, 1800, 2800, 4000]) {
    const r = marginOf({ purchase_paise: p, freight_paise: f, selling_paise: s, discount_paise: d, gst_bps: g }); n++;
    if (r.error) { assert.ok(d > s); continue; }
    assert.ok(Number.isSafeInteger(r.gross_profit_paise) && Number.isSafeInteger(r.selling_incl_gst_paise));
    assert.equal(r.gross_profit_paise, r.selling_ex_gst_paise - r.procurement_cost_paise); assert.equal(r.selling_incl_gst_paise, r.selling_ex_gst_paise + r.gst_paise);
    if (r.selling_ex_gst_paise > 0) assert.ok(Math.abs(r.margin_bps - (r.gross_profit_paise * 10000) / r.selling_ex_gst_paise) <= 0.5 + 1e-6, 'margin within half a basis point');
    assert.ok(r.margin_bps === null || r.margin_bps <= 10000);
  }
  assert.ok(n > 400);
});
