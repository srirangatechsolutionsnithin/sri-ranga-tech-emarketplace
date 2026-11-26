import test from 'node:test'; import assert from 'node:assert/strict';
import { loadIntegrationConfig } from '../src/integrations/config.js';
import { DECISIONS } from '../src/compliance/decisions.js';
test('eSign agreement types are empty (blocked) until the advocate decision is configured', () => {
  assert.deepEqual(loadIntegrationConfig({ NODE_ENV: 'development' }).esign.allowedKinds, []);
  assert.deepEqual(loadIntegrationConfig({ NODE_ENV: 'development', ESIGN_ALLOWED_AGREEMENT_KINDS: 'amc, service' }).esign.allowedKinds, ['amc', 'service']);
});
test('mock providers and short log retention are rejected in production', () => {
  assert.throws(() => loadIntegrationConfig({ NODE_ENV: 'production', GST_API_PROVIDER: 'mock' }), /not allowed in production/);
  assert.throws(() => loadIntegrationConfig({ NODE_ENV: 'production', LOG_RETENTION_DAYS: '30' }), /180/);
});
test('decision checklist is well formed and names an owner and a gate for every item', () => {
  assert.ok(DECISIONS.length >= 10); const ids = new Set();
  for (const d of DECISIONS) { assert.ok(d.id && d.area && d.owner && d.gate && d.question && d.effect, d.id); assert.ok(!ids.has(d.id), 'duplicate ' + d.id); ids.add(d.id); }
});
