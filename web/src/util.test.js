import test from 'node:test';
import assert from 'node:assert/strict';
import { keyboardOpen, viewportBox, viewportShift, scrollAfterKeyboard, safeUrl, videoSearch } from './util.js';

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

test('rodapé fixo: acompanha a área visível quando ela fica deslocada, e não se mexe no caso normal', () => {
  assert.equal(viewportShift({ offsetTop: 0, viewHeight: 896, innerHeight: 896 }), 0);
  assert.equal(viewportShift({ offsetTop: 610, viewHeight: 896, innerHeight: 896 }), 610); // o caso do print: timer no meio da tela
  assert.equal(viewportShift({ offsetTop: 0, viewHeight: 500, innerHeight: 896 }), 0); // teclado aberto: nada desce
  assert.equal(viewportShift({ offsetTop: 100, viewHeight: 448, innerHeight: 896, scale: 2 }), 0); // zoom de pinça
  assert.equal(viewportShift({}), 0);
});

test('teclado fechando: a página rolada para dentro da folga volta a um ponto válido', () => {
  // Página de 2000 px com 400 de folga numa tela de 896: sem a folga, o máximo de rolagem é 704.
  assert.equal(scrollAfterKeyboard({ scrollY: 1104, scrollHeight: 2000, innerHeight: 896, extra: 400 }), 704);
  assert.equal(scrollAfterKeyboard({ scrollY: 300, scrollHeight: 2000, innerHeight: 896, extra: 400 }), 300);
  assert.equal(scrollAfterKeyboard({ scrollY: 50, scrollHeight: 900, innerHeight: 896, extra: 400 }), 0);
});

test('tela de treino: ocupa a área visível, inclusive quando o teclado a encolhe ou desloca', () => {
  assert.deepEqual(viewportBox({ offsetTop: 0, viewHeight: 844 }), { top: 0, height: 844 });
  // Teclado aberto: a área encolhe e o iPhone pode deslocá-la; a tela acompanha os dois.
  assert.deepEqual(viewportBox({ offsetTop: 212.4, viewHeight: 508 }), { top: 212, height: 508 });
  // Deslocamento negativo (elástico da rolagem) não empurra a tela para fora.
  assert.equal(viewportBox({ offsetTop: -30, viewHeight: 844 }).top, 0);
  // Zoom de pinça ou medida inválida: não mexe (a tela usa a altura normal).
  assert.equal(viewportBox({ offsetTop: 0, viewHeight: 400, scale: 2 }), null);
  assert.equal(viewportBox({ offsetTop: 0, viewHeight: 0 }), null);
});

test('link vindo do banco só vira href se for http(s)', () => {
  assert.equal(safeUrl('https://exemplo.test/video?a=1'), 'https://exemplo.test/video?a=1');
  assert.equal(safeUrl('  HTTP://exemplo.test/x '), 'HTTP://exemplo.test/x');
  for (const ruim of ['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,<script>1</script>', 'vbscript:x', '//exemplo.test', 'exemplo.test', 'https://', 'https://a b', '', null, undefined, 3, {}]) assert.equal(safeUrl(ruim), null, String(ruim));
});

test('ver execução: busca no TikTok com o nome do exercício codificado', () => {
  const u = new URL(videoSearch('Tríceps corda & barra'));
  assert.equal(u.origin + u.pathname, 'https://www.tiktok.com/search');
  assert.equal(u.searchParams.get('q'), 'Tríceps corda & barra execução correta');
});
