// A política de conteúdo que o build escreve na página (web/src/csp.js). Endereços aqui são fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { comPolitica, origemSupabase, politica, scriptsEmLinha } from './csp.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const FICTICIO = 'https://projeto-ficticio.supabase.co';
const dir = (csp, name) => (csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? '').split(/\s+/).slice(1);

test('política de conteúdo: todo script em linha do index.html entra pelo hash', () => {
  const inline = scriptsEmLinha(html);
  assert.equal(inline.length, 2, 'tema e tela de abertura');
  const s = dir(politica(html, FICTICIO), 'script-src');
  for (const code of inline) assert.ok(s.includes(`'sha256-${createHash('sha256').update(code, 'utf8').digest('base64')}'`));
  assert.equal(s.length, 3);
  assert.deepEqual(scriptsEmLinha('<script type="module" src="./a.js"></script><script>\n</script><script type="module">x()</script>'), ['x()'], 'script com src não é em linha; módulo em linha é');
});

test('política de conteúdo: sem script solto, sem objeto, sem base, rede só para o site e o Supabase', () => {
  const csp = politica(html, `${FICTICIO}/`);
  const s = dir(csp, 'script-src');
  assert.ok(s.includes("'self'") && !s.includes("'unsafe-inline'") && !s.includes("'unsafe-eval'") && !s.some((x) => x === '*' || /^https?:/.test(x)));
  assert.deepEqual(dir(csp, 'default-src'), ["'self'"]);
  assert.deepEqual(dir(csp, 'object-src'), ["'none'"]);
  assert.deepEqual(dir(csp, 'base-uri'), ["'none'"]);
  assert.deepEqual(dir(csp, 'connect-src'), ["'self'", FICTICIO]);
  assert.deepEqual(dir(csp, 'img-src'), ["'self'", 'data:', 'blob:']);
  assert.ok(!/\son[a-z]+\s*=\s*["']/i.test(html.replace(/<script>[\s\S]*?<\/script>/g, '')), 'sem manipulador de evento em atributo');
});

test('endereço do Supabase: só https simples entra na política; o resto fica de fora', () => {
  assert.equal(origemSupabase(`${FICTICIO}/rest/v1`), FICTICIO);
  for (const ruim of ['', undefined, null, 'http://projeto-ficticio.supabase.co', 'projeto-ficticio.supabase.co', "https://x.test' 'unsafe-inline", 'https://u:s@x.test', '%VITE_SUPABASE_URL%', '*']) assert.equal(origemSupabase(ruim), '', String(ruim));
  assert.deepEqual(dir(politica(html, undefined), 'connect-src'), ["'self'"]);
});

test('a política entra antes de qualquer script, uma vez só', () => {
  const out = comPolitica(html, FICTICIO);
  assert.equal(out.match(/Content-Security-Policy/g).length, 1);
  assert.ok(out.indexOf('Content-Security-Policy') < out.indexOf('<script'));
  assert.throws(() => comPolitica(out, FICTICIO), /já tem/);
  assert.throws(() => comPolitica('<html></html>', FICTICIO), /charset/);
  assert.ok(!/Content-Security-Policy/.test(html), 'o index.html de desenvolvimento fica sem política (o build escreve)');
});

test('o cache de arquivos tem o mesmo nome na página e no guardião, com o prefixo do Aranda', () => {
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  const main = readFileSync(new URL('./main.jsx', import.meta.url), 'utf8');
  const nomes = [sw.match(/const CACHE = '([^']+)'/)[1], sw.match(/const ARQUIVOS = '([^']+)'/)[1]];
  for (const n of nomes) assert.ok(n.startsWith('aranda-'), n);
  assert.deepEqual([...main.matchAll(/caches\.open\('([^']+)'\)/g)].map((m) => m[1]), [nomes[1]]);
  assert.ok(!/key !== CACHE\) await caches\.delete/.test(sw), 'nada de "apaga tudo que não é meu"');
});
