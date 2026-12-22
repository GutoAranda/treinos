// A réplica do Aranda no aparelho (IndexedDB "treinos") quando a sessão acaba por fora do botão Sair, ou outra conta
// entra. Contas e dados FICTÍCIOS, Supabase de mentira (servidor-de-mentira.cjs). Precisa do Playwright.
// Uso: build com projeto fictício, npx vite preview web --outDir <pasta> --port 4933 &  node scripts/troca-de-conta.cjs 4933
// Prova: (1) sessão encerrada por fora, sem nada por enviar: a réplica some; (2) com alteração por enviar: fica, e é
// enviada quando a mesma conta volta; (3) outra conta entra: a réplica parada da anterior some, a de quem entrou fica;
// (4) sessão guardada que só não consegue se renovar (sem rede) não apaga nada; (5) real:v1 e manga:v1 nunca são tocados.
const { chromium } = require('playwright');
const assert = require('assert');
const { servidor, dadosFicticios, sessao, CHAVE_SESSAO } = require('./servidor-de-mentira.cjs');
const SITE = `http://localhost:${process.argv[2] || 4933}/`;
const VIZINHOS = { 'real:v1': '{"uid":"u-a","pend":["plan"],"marca":"cópia fictícia do Real"}', 'manga:v1': '{"marca":"cópia fictícia do Manga"}' };
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
  const estado = {}; const contas = { 'u-a': dadosFicticios('u-a'), 'u-b': { todos: [] } };
  await ctx.route('**/*', servidor(contas, estado));
  const page = await ctx.newPage(); const erros = []; page.on('pageerror', (e) => erros.push(String(e)));
  await page.goto(SITE); await page.waitForSelector('input[type=email]');
  await page.evaluate((v) => { for (const [k, x] of Object.entries(v)) localStorage.setItem(k, x); }, VIZINHOS);
  const chaves = () => page.evaluate(() => new Promise((ok, no) => { const r = indexedDB.open('treinos', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onerror = () => no(r.error); r.onsuccess = () => { const q = r.result.transaction('kv').objectStore('kv').getAllKeys(); q.onsuccess = () => { r.result.close(); ok(q.result); }; }; }));
  const donos = async () => [...new Set((await chaves()).map((k) => String(k).split(':')[0]))].sort();
  const fila = (uid) => page.evaluate((k) => new Promise((ok) => { const r = indexedDB.open('treinos', 1); r.onsuccess = () => { const q = r.result.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => { r.result.close(); ok((q.result || []).length); }; }; }), `${uid}:outbox`);
  const entrar = async (uid, s = sessao(uid)) => { await page.evaluate(([k, v]) => localStorage.setItem(k, v), [CHAVE_SESSAO, JSON.stringify(s)]); await page.goto(`${SITE}#/pendencias`); await page.reload(); };
  const pronto = async () => { await page.waitForSelector('.todo-add'); await page.waitForFunction(() => /Sincronizado/.test(document.querySelector('.nav-foot .sync')?.textContent ?? ''), null, { timeout: 15000 }); };
  // Sessão encerrada por fora: é o que o Real e o Manga fazem ao sair no mesmo endereço (a chave da sessão some).
  const sairPorFora = async () => { await page.evaluate((k) => localStorage.removeItem(k), CHAVE_SESSAO); await page.reload(); await page.waitForSelector('input[type=email]'); await page.waitForTimeout(400); };
  const vizinhosIntactos = async () => assert.deepEqual(await page.evaluate((ks) => Object.fromEntries(ks.map((k) => [k, localStorage.getItem(k)])), Object.keys(VIZINHOS)), VIZINHOS, 'real:v1 e manga:v1 intactos');

  // (1) Sem nada por enviar: a réplica some.
  await entrar('u-a'); await pronto();
  assert.deepEqual(await donos(), ['u-a']); assert.equal(await fila('u-a'), 0);
  await sairPorFora();
  assert.deepEqual(await donos(), [], 'sessão encerrada por fora, sem pendência: nada de saúde ou rotina fica no aparelho');
  await vizinhosIntactos();
  console.log('ok 1: sessão encerrada por fora, sem pendência: a réplica some; Real e Manga intactos');

  // (2) Com alteração por enviar: fica, e a mesma conta envia quando volta.
  await entrar('u-a'); await pronto();
  estado.semEnvio = true;
  await page.fill('.todo-add input', 'Tarefa fictícia feita sem rede'); await page.click('.todo-add button'); await page.waitForTimeout(2500);
  assert.ok(await fila('u-a') >= 1, 'a alteração ficou na fila');
  await sairPorFora();
  assert.deepEqual(await donos(), ['u-a'], 'com pendência, a réplica fica esperando a mesma conta');
  assert.ok(await fila('u-a') >= 1); assert.equal(await page.locator('.todo-row').count(), 0, 'e a tela de entrada não mostra dado nenhum');
  estado.semEnvio = false; estado.gravados.length = 0;
  await entrar('u-a'); await pronto();
  assert.ok(estado.gravados.includes('POST todos'), `a alteração guardada foi enviada (${estado.gravados})`);
  assert.ok(contas['u-a'].todos.some((t) => t.text === 'Tarefa fictícia feita sem rede'));
  assert.equal(await fila('u-a'), 0);
  console.log('ok 2: com alteração por enviar, a réplica fica e é enviada quando a mesma conta volta');

  // (3) Outra conta entra por cima (sem passar pelo Sair): a réplica parada de A some; a de B fica. Com pendência, A ficaria.
  await entrar('u-b'); await page.waitForSelector('.todo-add'); await page.waitForTimeout(800);
  assert.deepEqual(await donos(), ['u-b'], 'a réplica da conta anterior, sem pendência, saiu');
  assert.equal(await page.locator('.todo-row').count(), 0, 'nada da conta A na tela da conta B');
  assert.ok(!contas['u-b'].todos.length, 'nada da conta A foi gravado na conta B');
  estado.semEnvio = true;
  await page.fill('.todo-add input', 'Pendência fictícia da conta B'); await page.click('.todo-add button'); await page.waitForTimeout(2500);
  await entrar('u-a'); await page.waitForSelector('.todo-row'); await page.waitForTimeout(800);
  assert.deepEqual(await donos(), ['u-a', 'u-b'], 'a réplica de B tem pendência: fica');
  assert.ok(!contas['u-a'].todos.some((t) => /conta B/.test(t.text)), 'e a pendência de B não vai para a conta A');
  estado.semEnvio = false;
  await vizinhosIntactos();
  console.log('ok 3: outra conta entra: réplica parada sai, réplica com pendência fica, nada cruza de uma conta para a outra');

  // (4) Sessão guardada mas vencida, e sem rede para renovar: não é saída. A réplica (sem pendência) NÃO é apagada.
  await pronto();
  const vencida = { ...sessao('u-a'), expires_at: 1000, expires_in: -1 };
  await ctx.unroute('**/*'); await ctx.route('**/*', (r) => (/localhost|127\.0\.0\.1/.test(new URL(r.request().url()).hostname) ? r.continue() : r.abort('internetdisconnected')));
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [CHAVE_SESSAO, JSON.stringify(vencida)]);
  await page.reload(); await page.waitForTimeout(6000);
  const aindaGuardada = await page.evaluate((k) => localStorage.getItem(k) != null, CHAVE_SESSAO);
  const tela = (await page.locator('input[type=email]').count()) ? 'entrada' : (await page.locator('.todo-add').count()) ? 'app' : 'outra';
  assert.ok((await donos()).includes('u-a'), `sessão que só não renovou: a réplica fica (tela: ${tela}, sessão guardada: ${aindaGuardada})`);
  console.log(`ok 4: sessão vencida e sem rede para renovar: a réplica não é apagada (tela mostrada: ${tela}; sessão ainda guardada: ${aindaGuardada})`);
  await vizinhosIntactos();
  assert.deepEqual(erros, [], 'sem erro de página');
  assert.deepEqual(estado.gravados.filter((g) => /real_docs/.test(g)), []);
  console.log('ok 5: real:v1 e manga:v1 nunca foram tocados; nada gravado em real_docs');
  await browser.close();
})().catch((e) => { console.error('FALHOU', e); process.exit(1); });
