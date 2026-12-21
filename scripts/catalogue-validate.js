// Shape checks for db/catalogue.json and db/catalogue-legacy-map.json (no database needed, so tests and the refresh script share it).
export function validate(cat, map) {
  const ids = cat.P.map(p => p.id), set = new Set(ids), errs = [];
  if (set.size !== ids.length) errs.push('duplicate SKUs in the catalogue');
  for (const p of cat.P) {
    if (!p.id || !p.n || !p.sec || !p.br) errs.push(`${p.id}: missing id, name, section or brand`);
    if (p.p !== null && !(typeof p.p === 'number' && p.p > 0)) errs.push(`${p.id}: price must be a positive number or null`);
    if (!(p.gst >= 0 && p.gst <= 0.28)) errs.push(`${p.id}: GST must be a fraction between 0 and 0.28`);
  }
  for (const r of map.records) for (const s of r.replacement_skus) if (!set.has(s)) errs.push(`${r.sku}: replacement ${s} is not in the catalogue`);
  for (const r of map.records) if (set.has(r.sku)) errs.push(`${r.sku}: a legacy SKU must not also be in the catalogue`);
  return errs;
}
