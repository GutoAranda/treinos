import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');

// Um cartão clicável (a.card, button.card) não pode forçar display com peso de seletor:
// isso anula o arranjo próprio de cada cartão (.semana, .row, .stack) e o espaço entre as partes some.
test('cartão clicável não impõe display por cima do arranjo do cartão', () => {
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, sel, body]) => /(^|,)\s*(a|button)\.card\s*(,|$)/.test(sel.replace(/\/\*[\s\S]*?\*\//g, '').trim()) && /display\s*:/.test(body));
  assert.deepEqual(rules.map((r) => r[1].trim()), []);
  assert.match(css, /:where\(a\.card:not\(\.row, \.stack\), button\.card:not\(\.row, \.stack\)\)\s*\{\s*display: block;/);
});
