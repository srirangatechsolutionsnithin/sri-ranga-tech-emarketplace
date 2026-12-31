// Bounded, opt-in pagination. Old callers (home summaries, exports, integrations)
// receive the same response and limit as before. Query text is supplied only by
// route code, never by the request. Limit and offset are bound parameters.
export const LIST_PAGE_SIZE = 20;
export function listPage(value) {
  if (value === undefined) return null;
  if (typeof value !== 'string' || !/^[1-9]\d{0,6}$/.test(value)) return false;
  const number = Number(value);
  return number <= 1000000 ? { number, size: LIST_PAGE_SIZE, offset: (number - 1) * LIST_PAGE_SIZE } : false;
}
export async function readList(pool, sql, params, page, legacyLimit) {
  const limit = page ? page.size + 1 : legacyLimit, offset = page ? page.offset : 0;
  const { rows } = await pool.query(sql + ' LIMIT $' + (params.length + 1) + ' OFFSET $' + (params.length + 2), [...params, limit, offset]);
  if (!page) return { items: rows };
  return { items: rows.slice(0, page.size), page_info: { number: page.number, size: page.size, has_next: rows.length > page.size } };
}
