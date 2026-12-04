import test from 'node:test';
import assert from 'node:assert/strict';
import { keyboardOpen } from './util.js';

test('teclado: foco num campo com o teclado já fechado não conta como teclado aberto', () => {
  // Tela de 844 px; com teclado a área visível cai para uns 500.
  assert.equal(keyboardOpen({ typing: true, baseHeight: 844, viewHeight: 500 }), true);
  assert.equal(keyboardOpen({ typing: true, baseHeight: 844, viewHeight: 844 }), false); // voltar no Android, toque em botão no iPhone
  assert.equal(keyboardOpen({ typing: true, baseHeight: 844, viewHeight: 790 }), false); // barra do navegador, não teclado
  assert.equal(keyboardOpen({ typing: false, baseHeight: 844, viewHeight: 500 }), false);
});

test('teclado: logo após o foco conta como aberto, e sem medida de altura vale o foco', () => {
  assert.equal(keyboardOpen({ typing: true, grace: true, baseHeight: 844, viewHeight: 844 }), true);
  assert.equal(keyboardOpen({ typing: true, baseHeight: 844, viewHeight: null }), true);
  assert.equal(keyboardOpen({ typing: false, grace: true, baseHeight: 844, viewHeight: 844 }), false);
});
