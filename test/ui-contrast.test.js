// WCAG 2.2 AA text contrast computed from the design tokens (light and dark), so a token edit that breaks contrast fails offline.
// Alpha colours are composited over the solid glass surface, which sits on the page background.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
const css = fs.readFileSync(new URL('../assets/store/store.css', import.meta.url), 'utf8');
function block(selector) { const i = css.indexOf(selector + '{'); assert.ok(i >= 0, selector); return css.slice(i, css.indexOf('}', i)); }
const tokens = b => Object.fromEntries([...b.matchAll(/--([a-z0-9-]+):([^;]+);/g)].map(m => [m[1], m[2].trim()]));
const parse = v => { v = v.trim(); let m = v.match(/^#([0-9a-f]{6})$/i); if (m) return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)).concat(1); m = v.match(/^#([0-9a-f]{3})$/i); if (m) return [...m[1]].map(c => parseInt(c + c, 16)).concat(1);
  m = v.match(/^rgba?\(([^)]+)\)$/); assert.ok(m, 'cannot parse ' + v); const p = m[1].split(',').map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
const over = (f, b) => [0, 1, 2].map(i => f[i] * f[3] + b[i] * (1 - f[3])).concat(1);
const lum = c => { const f = v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const THEMES = { light: tokens(block(':root,:root[data-theme=light]')), dark: tokens(block(':root[data-theme=dark]')) };

for (const [name, t] of Object.entries(THEMES)) {
  const surface = parse(t['glass-solid']);
  const on = (fgTok, bg = surface, min = 4.5, label = fgTok) => test(`${name}: ${label} on its surface is at least ${min}:1`, () => { const r = ratio(over(parse(t[fgTok]), bg), bg); assert.ok(r >= min, `${label} ${r.toFixed(2)}:1`); });
  on('ink'); on('ink-2'); on('ink-3'); on('accent-ink'); on('link');
  on('th-ink', over(parse(t['th-bg']), surface), 4.5, 'th-ink over th-bg');
  test(`${name}: placeholder over the form field is at least 4.5:1`, () => { const field = over(parse(t.field), surface); const r = ratio(over(parse(t.placeholder), field), field); assert.ok(r >= 4.5, r.toFixed(2)); });
}
test('decorative category numerals are hidden from assistive technology', () => {
  assert.match(fs.readFileSync(new URL('../assets/store/store.js', import.meta.url), 'utf8'), /<span class="num" aria-hidden="true">/);
});

test('the dark command-deck surface (hero, mega-menu feature, footer) keeps text and accent contrast in both themes', () => {
  const t = { ...tokens(block(':root')), ...THEMES.light }, deck = parse(t.deck), on = (fg, min) => { const r = ratio(parse(fg), deck); assert.ok(r >= min, fg + ' ' + r.toFixed(2)); };
  on(t['deck-ink'], 7); on(t['deck-ink-2'], 7); on('#E8A040', 7);   // saffron-light accent text on the deck
  const ftr = parse(t['ftr-bg']); assert.ok(ratio(parse(t['ftr-ink']), ftr) >= 7); assert.ok(ratio(parse('#E8A040'), ftr) >= 7);
});
