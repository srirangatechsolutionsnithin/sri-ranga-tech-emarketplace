// Credit-note arithmetic in integer paise. Pure, so it can be audited and unit tested.
const halfUp = (n, d) => Math.floor((2 * n + d) / (2 * d));
const bad = code => Object.assign(new Error(code), { code });
// invoice: {total_paise}; lines: invoice_lines rows; prior: Map(line_no -> {qty,taxable,cgst,sgst,igst}); priorTotal: sum of earlier credit notes; requested: [{invoice_line_no, qty}]
export function computeCredit({ invoice, lines, prior, priorTotal, requested }) {
  if (new Set(requested.map(r => r.invoice_line_no)).size !== requested.length) throw bad('duplicate_line');
  const out = requested.map(r => {
    const l = lines.find(x => x.line_no === r.invoice_line_no); if (!l) throw bad('unknown_line');
    const p = prior.get(l.line_no) || { qty: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0 }, rem = l.qty - p.qty;
    if (!Number.isInteger(r.qty) || r.qty < 1 || r.qty > rem) throw bad('qty_exceeds_remaining');
    const part = k => (r.qty === rem ? l[k + '_paise'] - p[k] : halfUp(l[k + '_paise'] * r.qty, l.qty)); // the last unit takes the exact remainder, so nothing drifts
    return { invoice_line_no: l.line_no, description: l.description, hsn_sac: l.hsn_sac, qty: r.qty, rate_paise: l.rate_paise, gst_bps: l.gst_bps, taxable: part('taxable'), cgst: part('cgst'), sgst: part('sgst'), igst: part('igst') };
  });
  const sum = k => out.reduce((a, l) => a + l[k], 0), exact = sum('taxable') + sum('cgst') + sum('sgst') + sum('igst'), room = invoice.total_paise - priorTotal;
  const completes = lines.every(l => (prior.get(l.line_no)?.qty || 0) + (out.find(o => o.invoice_line_no === l.line_no)?.qty || 0) === l.qty);
  const total = completes ? room : Math.min(Math.floor((exact + 50) / 100) * 100, room); // credits can never exceed the invoice; a full credit equals it exactly
  if (total <= 0) throw bad('nothing_to_credit');
  return { lines: out, taxable: sum('taxable'), cgst: sum('cgst'), sgst: sum('sgst'), igst: sum('igst'), roundOff: total - exact, total };
}
