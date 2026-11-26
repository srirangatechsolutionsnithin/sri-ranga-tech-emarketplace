// All money is integer paise. Rates are basis points (1800 = 18%). Pure functions: easy to audit and test.
export const GSTIN_RE = /^(0[1-9]|[1-2]\d|3[0-8]|9[79])[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const stateFromGstin = g => g.slice(0, 2);
const halfUp = (n, d) => Math.floor((2 * n + d) / (2 * d));

export function computeQuotation({ lines, discountPaise = 0, extraLines = [], placeOfSupply, supplierState = '29' }) {
  const base = lines.map(l => l.qty * l.unitPaise);
  const goodsBase = base.reduce((a, b) => a + b, 0);
  if (!Number.isSafeInteger(goodsBase) || discountPaise < 0 || discountPaise > goodsBase) throw new Error('invalid_discount');
  let left = discountPaise;
  const intra = placeOfSupply === supplierState;
  const taxLine = (l, taxable) => {
    if (intra) { const h = halfUp(taxable * l.gstBps, 20000); return { cgst: h, sgst: h, igst: 0 }; }
    return { cgst: 0, sgst: 0, igst: halfUp(taxable * l.gstBps, 10000) };
  };
  const all = [...lines.map((l, i) => ({ l, b: base[i] })), ...extraLines.map(l => ({ l, b: l.qty * l.unitPaise, extra: true }))];
  const lastGoods = lines.length - 1;
  const out = all.map((x, i) => {
    let share = 0;
    if (!x.extra && goodsBase > 0) { share = i === lastGoods ? left : Math.floor(discountPaise * x.b / goodsBase); left -= share; }
    const taxable = x.b - share;
    return { ...x.l, taxable, ...taxLine(x.l, taxable) };
  });
  const sum = k => out.reduce((a, l) => a + l[k], 0);
  const t = { taxable: sum('taxable'), cgst: sum('cgst'), sgst: sum('sgst'), igst: sum('igst') };
  return { lines: out, discountPaise, intra, ...t, total: t.taxable + t.cgst + t.sgst + t.igst };
}
