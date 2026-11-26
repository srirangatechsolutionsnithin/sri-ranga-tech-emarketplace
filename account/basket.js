/* Sri Ranga Tech Emarket: canonical quote-basket helpers shared by the storefront and My Account.
   Storage shape (unchanged, backward compatible): localStorage `sr_cart` = { "<SKU>": <qty>, ... }.
   Pure functions only, so they can be tested without a browser. */
(function (root) {
  'use strict';
  var KEY = 'sr_cart', PLAN_KEY = 'sr_plan', MAX_LINES = 50, MAX_QTY = 10000;
  function qty(v) { var n = parseInt(v, 10); return isFinite(n) ? Math.max(1, Math.min(MAX_QTY, n)) : 1; }
  // Accepts the stored object, tolerates garbage, never throws. Returns a clean { sku: qty } map.
  function clean(raw) {
    var out = {}, n = 0; if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    Object.keys(raw).forEach(function (sku) { if (n < MAX_LINES && /^[A-Za-z0-9._-]{1,40}$/.test(sku)) { out[sku] = qty(raw[sku]); n++; } });
    return out;
  }
  function read(storage) { try { return clean(JSON.parse(storage.getItem(KEY))); } catch (e) { return {}; } }
  function write(storage, map) { try { storage.setItem(KEY, JSON.stringify(clean(map))); return true; } catch (e) { return false; } } // false: storage blocked (private mode)
  // Union of two baskets. Same SKU in both keeps the LARGER quantity (never adds), so a basket that was already synced is not doubled on login.
  function merge(a, b) { var out = clean(a); var cb = clean(b); Object.keys(cb).forEach(function (s) { out[s] = Math.max(out[s] || 0, cb[s]); }); return clean(out); }
  function toList(map) { return Object.keys(clean(map)).map(function (s) { return { sku: s, qty: clean(map)[s] }; }); }
  function fromList(list) { var m = {}; (list || []).forEach(function (i) { if (i && i.sku) m[i.sku] = (m[i.sku] || 0) + qty(i.qty); }); return clean(m); }
  // After the server CONFIRMS an RFQ: remove exactly the submitted SKUs. Anything added meanwhile (another tab) stays.
  function removeSubmitted(map, submitted) { var out = clean(map); (submitted || []).forEach(function (i) { if (i && i.sku) delete out[i.sku]; }); return out; }
  var api = { KEY: KEY, PLAN_KEY: PLAN_KEY, MAX_QTY: MAX_QTY, clean: clean, read: read, write: write, merge: merge, toList: toList, fromList: fromList, removeSubmitted: removeSubmitted };
  root.SRBasket = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
