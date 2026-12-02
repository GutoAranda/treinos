import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayFaces, dayPhrase, greeting, LIVRE } from './dayfaces.js';
import { occursOn } from './logic.js';

test('faces: parte feita do previsto; sem nada previsto vira livre', () => {
  const f = dayFaces({ rotina: { done: 1, total: 2 }, mente: { done: 0, total: 3 }, corpo: { planned: false, trained: false } });
  assert.deepEqual(f, { rotina: 0.5, mente: 0, corpo: LIVRE });
  assert.equal(dayFaces({ rotina: { done: 0, total: 0 }, mente: { done: 2, total: 2 }, corpo: { planned: true, trained: true } }).rotina, LIVRE);
});

test('frase descreve o dia', () => {
  assert.equal(dayPhrase({ rotina: 0.5, mente: 0.5, corpo: 0 }), 'A rotina e a mente pela metade. Falta o corpo.');
  assert.equal(dayPhrase({ rotina: LIVRE, mente: 0.5, corpo: LIVRE }), 'Dia de descanso e agenda livre. A mente pela metade.');
  assert.equal(dayPhrase({ rotina: 1, mente: 1, corpo: 1 }), 'Dia completo.');
  assert.equal(dayPhrase({ rotina: 1, mente: 1, corpo: LIVRE }), 'Dia em ordem, com descanso.');
  assert.equal(dayPhrase({ rotina: 0, mente: 0, corpo: 0 }), 'Faltam a rotina, a mente e o corpo.');
});

test('saudação pela hora', () => {
  assert.equal(greeting(8), 'Bom dia');
  assert.equal(greeting(14), 'Boa tarde');
  assert.equal(greeting(21), 'Boa noite');
});

test('repetição: cai na data exata', () => {
  assert.equal(occursOn({ days: [2] }, '2026-12-08'), true); // terça
  assert.equal(occursOn({ days: [2] }, '2026-12-09'), false);
  assert.equal(occursOn({ freq: 'biweekly', anchor: '2026-12-01' }, '2026-12-15'), true);
  assert.equal(occursOn({ freq: 'biweekly', anchor: '2026-12-01' }, '2026-12-08'), false);
  assert.equal(occursOn({ freq: 'monthly', day: 31 }, '2027-02-28'), true);
  assert.equal(occursOn({ freq: 'monthly', day: 5 }, '2026-12-05'), true);
});
