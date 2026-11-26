import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../src/db.js', import.meta.url), 'utf8');

test('pool survives idle-connection errors from a managed database', () => {
  assert.match(src, /pool\.on\('error'/, 'an unhandled pool error event would crash the process');
  assert.match(src, /connectionTimeoutMillis/);
  assert.ok(!/connectionString|databaseUrl/.test(src.slice(src.indexOf("pool.on('error'"))), 'the error logger must not print connection details');
});
test('tx() destroys a connection whose ROLLBACK failed and keeps the original error', async () => {
  // behavioural check of the exact tx() body with a fake pool
  const body = src.slice(src.indexOf('export async function tx'));
  const make = new Function('pool', body.replace('export async function tx', 'return async function tx'));
  for (const rollbackFails of [false, true]) {
    let released = 'unset';
    const client = { query: async q => { if (q === 'ROLLBACK' && rollbackFails) throw new Error('conn dead'); return {}; }, release: e => { released = e; } };
    const tx = make({ connect: async () => client });
    await assert.rejects(tx(async () => { throw new Error('business error'); }), /business error/);
    assert.equal(!!released, rollbackFails, rollbackFails ? 'broken client must be destroyed' : 'healthy client must be returned');
  }
  let committed; const ok = { query: async q => { committed = q; return {}; }, release: e => assert.equal(e, undefined) };
  assert.equal(await make({ connect: async () => ok })(async () => 42), 42); assert.equal(committed, 'COMMIT');
});
