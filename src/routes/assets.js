// Staff-only, read-only product photo overview. Needs the same permission as the product list (product:read). Writes nothing.
import { assetOverview } from '../assetAdmin.js';
export function mountAssetRoutes(app, { need, ah, V }) {
  app.get(`${V}/admin/assets`, need('product:read'), ah(async (_req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json(assetOverview()); }));
}
