// Rodada 5 (R5-07a): endereço estranho não derruba a tela. O Aranda escolhe a tela por comparação (if/else), então
// nome interno de objeto (#/constructor) cai na tela inicial; o que derrubava era o trecho "%" solto (#/biblioteca/%).
// A tela não roda em teste de unidade: a regra é travada no texto do App.jsx; o comportamento, em
// scripts/enderecos-estranhos.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('R5-07a: trecho do endereço só é decodificado pela função que não lança erro', () => {
  const src = readFileSync(new URL('./App.jsx', import.meta.url), 'utf8');
  const usos = [...src.matchAll(/decodeURIComponent\(/g)].length;
  assert.equal(usos, 1, 'decodeURIComponent aparece uma vez só no App.jsx: dentro de decode()');
  const decode = new Function(`${/const decode = [^\n]+/.exec(src)[0]} return decode;`)();
  assert.equal(decode('%'), '%'); assert.equal(decode('%E0%A4%A'), '%E0%A4%A'); assert.equal(decode('supino%20reto'), 'supino reto'); assert.equal(decode('constructor'), 'constructor');
  // A escolha da tela não usa mapa indexado pelo endereço (a causa do defeito do Manga e do Real).
  assert.equal(/\b(VIEWS|PAGES|ROUTES)\[/.test(src), false);
});
