// Pure browser-side basket logic (account/basket.js), loaded exactly as the page loads it.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import vm from 'node:vm';
const ctx = {}; vm.createContext(ctx); vm.runInContext(fs.readFileSync(new URL('../account/basket.js', import.meta.url), 'utf8'), ctx); const B = ctx.SRBasket;
const mem = (v) => ({ v, getItem() { return this.v ?? null; }, setItem(k, x) { this.v = x; } });
test('clean() keeps valid SKUs, bounds quantities and ignores hostile keys', () => {
  assert.deepEqual({ ...B.clean({ 'SRTS-SW-CIS-017': '3', 'a b': 1, '<img>': 1, '__proto__': 5, X: 0, Y: 99999, Z: 'abc' }) }, { 'SRTS-SW-CIS-017': 3, X: 1, Y: 10000, Z: 1 });
  assert.deepEqual({ ...B.clean(null) }, {}); assert.deepEqual({ ...B.clean([1, 2]) }, {}); assert.deepEqual({ ...B.clean('x') }, {});
  assert.equal(Object.keys(B.clean(Object.fromEntries(Array.from({ length: 80 }, (_, i) => ['S' + i, 1])))).length, 50);
});
test('merge() is a union that keeps the larger quantity (a synced basket is not doubled on sign-in)', () => {
  assert.deepEqual({ ...B.merge({ A: 2, B: 1 }, { A: 2, C: 4 }) }, { A: 2, B: 1, C: 4 }); assert.deepEqual({ ...B.merge({ A: 1 }, { A: 5 }) }, { A: 5 });
});
test('read() survives corrupt storage; write() reports a blocked store', () => {
  assert.deepEqual({ ...B.read(mem('{not json')) }, {}); assert.deepEqual({ ...B.read(mem(undefined)) }, {});
  const m = mem(); assert.equal(B.write(m, { A: 2 }), true); assert.deepEqual({ ...B.read(m) }, { A: 2 }); assert.equal(B.write({ setItem() { throw new Error('blocked'); } }, { A: 1 }), false);
});
test('removeSubmitted() clears only what was submitted; items added in another tab survive', () => {
  assert.deepEqual({ ...B.removeSubmitted({ A: 1, B: 2, NEW: 1 }, [{ sku: 'A', qty: 1 }, { sku: 'B', qty: 2 }]) }, { NEW: 1 }); assert.deepEqual({ ...B.removeSubmitted({ A: 1 }, []) }, { A: 1 });
});
test('list conversion round-trips and collapses duplicate lines', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(B.toList({ A: 2 }))), [{ sku: 'A', qty: 2 }]); assert.deepEqual({ ...B.fromList([{ sku: 'A', qty: 1 }, { sku: 'A', qty: 2 }, { sku: 'B', qty: 1 }]) }, { A: 3, B: 1 });
});
