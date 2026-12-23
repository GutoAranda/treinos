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

// V-1: sem regra própria, o texto cinza dentro do campo sai com a cor do navegador (1,53:1 no escuro). O fundo mais difícil é o do campo, --surface-2.
test('texto cinza dentro dos campos usa --muted e fica a 4,5:1 ou mais, no claro e no escuro', () => {
  assert.match(css, /(^|\n)::placeholder \{ color: var\(--muted\); opacity: 1; \}/);
  const lum = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const temas = [...css.matchAll(/--bg: (#\w{6});[\s\S]*?--surface: (#\w{6});[\s\S]*?--surface-2: (#\w{6});[\s\S]*?--muted: (#\w{6});/g)].slice(0, 3); assert.equal(temas.length, 3, 'claro, escuro do aparelho e escuro escolhido');
  for (const [, bg, sup, campo, cinza] of temas) for (const f of [bg, sup, campo]) { const a = lum(cinza), b = lum(f), c = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); assert.ok(c >= 4.5, `${cinza} sobre ${f}: ${c.toFixed(2)}`); }
});
