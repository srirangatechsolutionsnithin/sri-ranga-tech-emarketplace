// Internal margin maths. Integer paise and basis points only; BigInt inside so no intermediate value can lose precision.
// GST is a pass-through tax: margin is always measured on the value EXCLUDING GST, and costs are entered excluding GST (input tax credit is not modelled).
const big = n => BigInt(Math.trunc(n));
// n/d rounded half away from zero (d > 0). Symmetric for losses and profits.
export const divRound = (n, d) => { const N = big(n), D = big(d), neg = N < 0n; const a = neg ? -N : N; const q = (2n * a + D) / (2n * D); return Number(neg ? -q : q); };
export function marginOf({ purchase_paise = 0, freight_paise = 0, other_cost_paise = 0, selling_paise, discount_paise = 0, service_paise = 0, gst_bps = 1800 }) {
  const cost = purchase_paise + freight_paise + other_cost_paise, net = selling_paise + service_paise - discount_paise;
  if (net < 0) return { error: 'discount_exceeds_selling' };
  const gst = divRound(net * gst_bps, 10000), gross = net - cost;
  return {
    procurement_cost_paise: cost, selling_ex_gst_paise: net, gst_paise: gst, selling_incl_gst_paise: net + gst,
    gross_profit_paise: gross, margin_bps: net > 0 ? divRound(gross * 10000, net) : null, markup_bps: cost > 0 ? divRound(gross * 10000, cost) : null,
  };
}
