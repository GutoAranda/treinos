// O guardião de arquivos (web/public/sw.js) em endereço dividido com o Real e o Manga. Precisa do Playwright.
// Uso: build com projeto fictício (ver servidor-de-mentira.cjs), depois
//   npx vite preview web --outDir <pasta> --port 4933 &                    node scripts/abre-sem-rede.cjs 4933
//   npx vite preview web --outDir <pasta> --base /aranda/ --port 4934 &    node scripts/abre-sem-rede.cjs 4934 /aranda/
// Prova: ativar o guardião do Aranda NÃO apaga cache de vizinho ('real-x', 'manga-x'); saem só as versões antigas do
// próprio Aranda ('aranda-v0') e o cache de nome antigo ('treinos-v1'); e, depois de UMA visita, a página abre sem rede.
// R5-07c: navegar até manifest.webmanifest (ou um ícone) também é "navegar"; o guardião entrega o arquivo, mas não o guarda
// no lugar da página (antes guardava e, sem rede, o app abria mostrando o texto do manifesto).
// Sem conta: a tela conferida é a de entrada. Nenhum pedido sai para a internet.
const { chromium } = require('playwright');
const assert = require('assert');
const PORT = process.argv[2] || 4933, BASE = process.argv[3] || '/', SITE = `http://localhost:${PORT}${BASE}`;
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 } });
  await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(u.href), (r) => r.abort());
  const page = await ctx.newPage(); const errs = [], csp = []; page.on('pageerror', (e) => errs.push(String(e)));
  page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) csp.push(m.text()); });
  // Antes da primeira visita: caches dos vizinhos, uma versão antiga do Aranda e o cache de nome antigo já estão no endereço.
  await page.goto(`${SITE}manifest.webmanifest`);
  await page.evaluate(async () => { for (const k of ['real-x', 'manga-x', 'real-v3', 'aranda-v0', 'treinos-v1']) await (await caches.open(k)).put(`/marca-${k}`, new Response(k)); });
  await page.goto(SITE); await page.waitForSelector('input[type=email]');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })); });
  await page.waitForFunction(async () => (await caches.keys()).includes('aranda-arquivos') && (await (await caches.open('aranda-arquivos')).keys()).length >= 2);
  const sw = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return { scope: r.scope, caches: (await caches.keys()).sort() }; });
  assert.equal(sw.scope, SITE, 'o guardião vale só para a pasta do Aranda');
  for (const k of ['real-x', 'manga-x', 'real-v3']) {
    assert.ok(sw.caches.includes(k), `o cache do vizinho ${k} sobreviveu à ativação (tem: ${sw.caches})`);
    assert.equal(await page.evaluate(async (n) => (await (await (await caches.open(n)).match(`/marca-${n}`))?.text()) ?? null, k), k, `o conteúdo de ${k} está inteiro`);
  }
  assert.ok(!sw.caches.includes('aranda-v0'), 'a versão antiga do Aranda foi apagada');
  assert.ok(!sw.caches.includes('treinos-v1'), 'o cache de nome antigo do Aranda foi apagado');
  assert.deepEqual(sw.caches.filter((k) => k.startsWith('aranda-')), ['aranda-arquivos', 'aranda-v4'], 'os dois caches do Aranda, ambos com o prefixo');
  const guardados = await page.evaluate(async () => { const out = []; for (const k of ['aranda-v4', 'aranda-arquivos']) for (const r of await (await caches.open(k)).keys()) out.push(new URL(r.url).pathname); return out.sort(); });
  assert.ok(guardados.every((g) => g.startsWith(BASE)), `tudo o que foi guardado está dentro da pasta: ${guardados.join(', ')}`);
  // R5-07c: abrir o manifesto ou um ícone na barra de endereço não troca a página guardada.
  const paginaGuardada = () => page.evaluate(async () => { const r = await (await caches.open('aranda-v4')).match('./', { ignoreVary: true }); return r ? { tipo: r.headers.get('content-type'), inicio: (await r.text()).slice(0, 15).toLowerCase() } : null; });
  const antes = await paginaGuardada(); assert.ok(/^text\/html/.test(antes.tipo) && antes.inicio.startsWith('<!doctype html'), `a página guardada é HTML: ${JSON.stringify(antes)}`);
  for (const arq of ['manifest.webmanifest', 'icon.svg', 'icon-192.png']) {
    const r = await page.goto(`${SITE}${arq}`); assert.equal(r.status(), 200, `${arq} foi entregue`); await page.waitForTimeout(300);
    assert.deepEqual(await paginaGuardada(), antes, `navegar até ${arq} não trocou a página guardada`);
  }
  assert.match(await (await page.goto(`${SITE}manifest.webmanifest`)).text(), /"name"/, 'o manifesto foi entregue');
  console.log('ok: navegar até manifest.webmanifest, icon.svg e icon-192.png entrega o arquivo e a página guardada continua a do app');
  // Uma visita só, e sem rede, logo depois de abrir o manifesto: a página, o JS e o CSS vêm do que foi guardado.
  await ctx.setOffline(true);
  await page.goto(SITE).catch(() => {}); await page.waitForSelector('input[type=email]', { timeout: 8000 });
  assert.equal(await page.evaluate(() => document.contentType), 'text/html', 'sem rede o app mostra a tela, não texto');
  await page.reload(); await page.waitForSelector('input[type=email]', { timeout: 8000 });
  assert.deepEqual(errs, [], 'sem erro de página'); assert.deepEqual(csp, [], 'a política de conteúdo não barrou nada');
  console.log('ok: vizinhos intactos e o Aranda abre sem rede depois de uma visita', JSON.stringify({ pasta: BASE, caches: sw.caches, guardados }));
  await browser.close();
})().catch((e) => { console.error('FALHOU', e); process.exit(1); });
