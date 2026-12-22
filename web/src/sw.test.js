// Rodada 5 (ordem R5-07c): o guardião de arquivos (web/public/sw.js) só guarda como página o que é HTML.
// Mesma regra e mesmo teste do Real (web/src/rodada4.test.js de lá, P6).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('R5-07c: o guardião de arquivos só guarda como página a resposta que é HTML', async () => {
  // Roda o sw.js de verdade com um navegador de mentira: Cache Storage em memória e uma rede que responde o que o teste manda.
  const vm = await import('node:vm');
  const guardado = new Map(), ouvintes = {}, rede = new Map();
  const cache = { put: async (k, r) => { guardado.set(typeof k === 'string' ? k : k.url, r); }, match: async (k) => guardado.get(typeof k === 'string' ? k : k.url)?.clone(), addAll: async () => {} };
  const resp = (tipo, corpo, status = 200) => new Response(corpo, { status, headers: tipo ? { 'content-type': tipo } : {} });
  const self = { location: { origin: 'https://site.exemplo' }, registration: { scope: 'https://site.exemplo/treinos/' }, skipWaiting() {}, clients: { claim: async () => {} }, addEventListener: (t, fn) => { ouvintes[t] = fn; } };
  vm.runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, caches: { open: async () => cache, keys: async () => [], delete: async () => true, match: async () => undefined }, fetch: async (req) => { const r = rede.get(typeof req === 'string' ? req : req.url); if (!r) throw new Error('sem rede'); return r(); }, URL, Response, Promise, setTimeout, Error, Set, RegExp });
  const navegar = async (url) => { let saida; ouvintes.fetch({ request: { url, method: 'GET', mode: 'navigate' }, respondWith: (p) => { saida = p; } }); const r = await saida; await new Promise((ok) => setTimeout(ok, 5)); return r; };
  const texto = async () => (guardado.get('./') ? guardado.get('./').clone().text() : null);
  const PAGINA = '<!doctype html><title>Aranda</title>';

  rede.set('https://site.exemplo/treinos/', () => resp('text/html; charset=utf-8', PAGINA));
  rede.set('https://site.exemplo/treinos/manifest.webmanifest', () => resp('application/manifest+json', '{"name":"Aranda"}'));
  rede.set('https://site.exemplo/treinos/icon.svg', () => resp('image/svg+xml', '<svg/>'));
  rede.set('https://site.exemplo/treinos/sem-tipo', () => resp('', 'bytes'));
  rede.set('https://site.exemplo/treinos/falta', () => resp('text/html', '<h1>404</h1>', 404));

  assert.equal(await (await navegar('https://site.exemplo/treinos/')).text(), PAGINA);
  assert.equal(await texto(), PAGINA, 'a página HTML é guardada');
  // Abrir o manifesto, um ícone ou um arquivo sem tipo como se fosse página: a resposta segue para quem pediu, mas NÃO
  // toma o lugar da página guardada (antes tomava, e o app abria sem rede mostrando o JSON do manifesto).
  for (const [u, corpo] of [['manifest.webmanifest', '{"name":"Aranda"}'], ['icon.svg', '<svg/>'], ['sem-tipo', 'bytes'], ['falta', '<h1>404</h1>']]) {
    assert.equal(await (await navegar(`https://site.exemplo/treinos/${u}`)).text(), corpo, u);
    assert.equal(await texto(), PAGINA, `${u} não trocou a página guardada`);
  }
  // Sem rede, qualquer navegação dentro da pasta recebe a página guardada, que continua sendo a do app.
  rede.clear();
  for (const u of ['', '#constructor', 'manifest.webmanifest']) assert.equal(await (await navegar(`https://site.exemplo/treinos/${u}`)).text(), PAGINA, `sem rede: ${u || 'raiz'}`);
  // Fora da pasta do Aranda (Real, Manga), o guardião não responde.
  let respondeu = false; ouvintes.fetch({ request: { url: 'https://site.exemplo/real/', method: 'GET', mode: 'navigate' }, respondWith: () => { respondeu = true; } });
  assert.equal(respondeu, false);
});
