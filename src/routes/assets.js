// Staff product photo overview (product:read) and the approval buttons (product:write). Nothing here changes approvals or published files: a button press is
// queued as a small request file and the assets worker re-checks and applies it (src/assetRequests.js, docs/assets/ADMIN_APPROVALS.md).
import fs from 'node:fs';
import { parseListPageSize } from '../listPagination.js';
import { assetOverview, ASSET_VIEWS, ASSET_FILTERS } from '../assetAdmin.js';
import { approverName, previewFile, queueRequest, requestStatus, queueSummary, MAX_PENDING } from '../assetRequests.js';

export function mountAssetRoutes(app, { need, fail, parse, ah, z, V, pool, rateLimit, audit, can }) {
  const section = req => req.query.kind === 'service' ? 'service' : 'product';
  app.get(`${V}/admin/assets`, need('product:read'), ah(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const { view, page, page_size, q, filter = 'all' } = req.query;
    if (page_size !== undefined && (view === undefined || parseListPageSize(page_size) === false)) return fail(res, 400, 'invalid_page');
    if (view !== undefined && (!ASSET_VIEWS.includes(view) || !ASSET_FILTERS.includes(filter))) return fail(res, 400, 'invalid_photo_view');
    res.json({ ...assetOverview({ kind: section(req), ...(view === undefined ? {} : { view, page: typeof page === 'string' ? page : 1, pageSize: page_size, q, filter }) }), can_write: can(req.user.role, 'product:write') });
  }));
  app.get(`${V}/admin/assets/queue`, need('product:read'), ah(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const kind = section(req);
    res.json({ kind, ...queueSummary(requestStatus({ kind, pendingLimit: MAX_PENDING, recentLimit: 0 })) });
  }));


  // Review image: only for a photo that is waiting for approval; the file name comes from the worker's ledger, never from the URL.
  app.get(`${V}/admin/assets/preview/:id/:which`, need('product:read'), (req, res) => {
    const file = previewFile(req.params.id, req.params.which);
    if (!file) return fail(res, 404, 'not_found');
    res.set({ 'Content-Type': 'image/webp', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });

  const limit = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'rate_limited' } });
  const body = z.object({ type: z.enum(['approve', 'approve_reviewed', 'reject', 'accept', 'reject_replacement', 'publish']), sku: z.string().max(64).optional(), fp: z.string().max(16).optional(),
    items: z.array(z.object({ sku: z.string().max(64), fp: z.string().max(16) }).strict()).max(400).optional(), flagged_ok: z.boolean().optional() }).strict();
  app.post(`${V}/admin/assets/requests`, need('product:write'), limit, ah(async (req, res) => {
    const b = parse(body, req.body, res); if (!b) return;
    const r = queueRequest(b, approverName(req.user));
    if (!r.ok) return fail(res, r.status, r.error);
    if (!r.duplicate) await audit(pool, req.user.id, 'photo.request', 'product_photo', b.sku ?? null, { type: b.type, sku: b.sku ?? null, items: b.items?.length ?? null, flagged_ok: b.flagged_ok === true, request: r.id });
    res.status(202).json({ queued: true, duplicate: !!r.duplicate, id: r.id });
  }));
}
