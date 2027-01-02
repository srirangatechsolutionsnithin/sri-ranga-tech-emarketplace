import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(new URL('../account/account.css', import.meta.url), 'utf8');

test('quote search list keeps Add buttons clear of the scrollbar without reserving an empty track', () => {
  const rules = [...css.matchAll(/#view\s+\.qwork>\.qfind\s+#hits\s*\{([^}]+)\}/g)];
  assert.ok(rules.some(([, body]) => /padding-inline-end\s*:\s*var\(--sp-4\)/.test(body) && /scrollbar-gutter\s*:\s*auto/.test(body) && /overflow\s*:\s*auto/.test(body)));
});
