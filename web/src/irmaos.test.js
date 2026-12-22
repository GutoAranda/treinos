import test from 'node:test';
import assert from 'node:assert/strict';
import { caminhoIrmao, irmaos, realNaSemana } from './irmaos.js';

test('atalho para app irmão: só caminho absoluto no mesmo endereço; o resto não vira link', () => {
  assert.equal(caminhoIrmao('/exemplo/'), '/exemplo/');
  assert.equal(caminhoIrmao('/a/b-c/'), '/a/b-c/');
  for (const ruim of ['', './', '/', 'exemplo/', '/exemplo', '//outro.test/x/', 'https://outro.test/x/', 'javascript:alert(1)', '/a/../b/', '/a/?x=1', '/a/#b', '/a b/', null, undefined, 3, {}]) assert.equal(caminhoIrmao(ruim), '', String(ruim));
});

test('sem configuração, nenhum atalho aparece; com uma pasta só, aparece só aquele app', () => {
  assert.deepEqual(irmaos({}), []);
  assert.deepEqual(irmaos(undefined), []);
  assert.deepEqual(irmaos({ VITE_REAL_BASE: '', VITE_MANGA_BASE: './' }), []);
  assert.deepEqual(irmaos({ VITE_MANGA_BASE: '/pasta-b/' }), [{ id: 'manga', nome: 'Manga', href: '/pasta-b/' }]);
  assert.deepEqual(irmaos({ VITE_REAL_BASE: '/pasta-a/', VITE_MANGA_BASE: '/pasta-b/' }).map((a) => a.id), ['real', 'manga']);
  assert.deepEqual(irmaos({ VITE_REAL_BASE: 'https://outro.test/' }), []);
});

test('link do Real na Semana só existe com a pasta do Real definida', () => {
  assert.equal(realNaSemana({}), '');
  assert.equal(realNaSemana({ VITE_REAL_BASE: './' }), '');
  assert.equal(realNaSemana({ VITE_REAL_BASE: '/pasta-a/' }), '/pasta-a/#semana');
});
