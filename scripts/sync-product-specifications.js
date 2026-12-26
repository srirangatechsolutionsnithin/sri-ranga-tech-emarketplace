// Publish the exact public technical data in small, versioned static snapshots.
// No prices, stock, quote/order state, or internal evidence is exported.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { productSpecifications, specificationShard, SPECIFICATION_SHARDS } from '../src/productSpecifications.js';

export function syncProductSpecifications({ check = false } = {}) {
  const source = JSON.parse(fs.readFileSync(new URL('../db/catalogue.json', import.meta.url), 'utf8'));
  const shards = Array.from({ length: SPECIFICATION_SHARDS }, () => ({ schema: 1, products: {} }));
  for (const p of source.P) {
    const technical = productSpecifications({ sku: p.id, kind: 'product', brand: p.br, model: p.m, section: p.sec });
    if (!technical) throw new Error('Missing technical record: ' + p.id);
    shards[specificationShard(p.id)].products[p.id] = { brand: p.br, model: p.m, section: p.sec, technical };
  }
  let mismatches = 0;
  for (const [i, shard] of shards.entries()) {
    const file = new URL('../assets/store/product-specifications-' + i + '.json', import.meta.url);
    const body = JSON.stringify(shard) + '\n';
    if (Buffer.byteLength(body) >= 200 * 1024) throw new Error('Technical snapshot exceeds storefront asset budget: ' + i);
    if (check) {
      if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== body) { console.error('Stale/missing snapshot: ' + fileURLToPath(file)); mismatches++; }
    } else fs.writeFileSync(file, body);
  }
  if (mismatches) throw new Error('Run node scripts/sync-product-specifications.js and commit regenerated snapshots');
  return shards.length;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log('Technical snapshots: ' + syncProductSpecifications({ check: process.argv.includes('--check') }));
}
