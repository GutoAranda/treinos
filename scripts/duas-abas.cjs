// C9: duas abas do Aranda abertas na mesma conta não podem perder o que foi feito em nenhuma delas.
// Duas abas de verdade (duas páginas do mesmo navegador, mesmo IndexedDB). Dados FICTÍCIOS e Supabase de mentira
// (servidor-de-mentira.cjs): nada sai para a internet. Precisa do Playwright, que não é dependência deste repositório.
// Uso: node scripts/duas-abas.cjs            (monta o app desta pasta, serve numa porta livre e encerra tudo no fim)
//      RAIZ=<outra pasta> node scripts/duas-abas.cjs   (confere outra versão do código, por exemplo a anterior à correção)
// Sai com 1 se algum cenário falhar; os outros rodam mesmo assim.
const { chromium } = require('playwright');
const assert = require('assert'); const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http');
const { execSync } = require('child_process');
const { servidor, dadosFicticios, sessao, CHAVE_SESSAO } = require('./servidor-de-mentira.cjs');
const RAIZ = process.env.RAIZ || path.join(__dirname, '..');
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.png': 'image/png' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FALHAS = [];

(async () => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'aranda-abas-'));
  execSync(`npx vite build web --outDir ${dist} --emptyOutDir`, { cwd: RAIZ, stdio: 'pipe', env: { ...process.env, VITE_SUPABASE_URL: 'https://projeto-ficticio.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'chave-ficticia' } });
  const srv = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname); let arq = path.join(dist, rel === '/' ? 'index.html' : rel);
    if (!arq.startsWith(dist) || !fs.existsSync(arq) || fs.statSync(arq).isDirectory()) arq = path.join(dist, 'index.html');
    res.writeHead(200, { 'content-type': TIPOS[path.extname(arq)] || 'application/octet-stream' }); fs.createReadStream(arq).pipe(res);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const SITE = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch();

  async function cenario(nome, fn) {
    const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
    const estado = {}, contas = { 'u-a': dadosFicticios('u-a') }, erros = [];
    contas['u-a'].exercises = [{ id: 11, user_id: 'u-a', name: 'Exercício inventado', muscle_group: 'Peito', created_at: '2026-01-01T00:00:00Z' }];
    await ctx.route('**/*', servidor(contas, estado));
    const abrir = async (rota = '#/pendencias', espera = '.todo-add') => { const p = await ctx.newPage(); p.on('pageerror', (e) => erros.push(String(e))); await p.goto(SITE + rota); await p.waitForSelector(espera); await sleep(900); return p; };
    // A sessão entra uma vez só, por uma página à parte: abrir ou recarregar uma aba não refaz a entrada.
    const porta = await ctx.newPage(); await porta.goto(SITE); await porta.waitForSelector('input[type=email]');
    await porta.evaluate(([k, s]) => localStorage.setItem(k, s), [CHAVE_SESSAO, JSON.stringify(sessao('u-a'))]); await porta.close();
    const tarefa = async (p, texto) => { await p.fill('.todo-add input', texto); await p.click('.todo-add button'); await sleep(350); };
    const naTela = (p) => p.evaluate(() => [...document.querySelectorAll('.todo-row .todo-open .grow')].map((e) => e.firstChild.textContent));
    const naConta = () => contas['u-a'].todos.map((t) => t.text);
    const foco = (p) => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    const aparelho = (p) => p.evaluate(() => new Promise((ok) => { const r = indexedDB.open('treinos', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => { const s = r.result.transaction('kv').objectStore('kv'), k = s.getAllKeys(), v = s.getAll(); v.onsuccess = () => { r.result.close(); ok(Object.fromEntries(k.result.map((x, i) => [x, v.result[i]]))); }; }; }));
    const sair = async (p) => { await p.evaluate(() => { location.hash = '#/ajustes'; }); await p.click('button:has-text("Sair da conta")'); await sleep(1500); return p.evaluate(() => document.querySelector('.confirm')?.innerText ?? null); };
    const custo = async (p, texto, v) => { await p.click(`button[aria-label="Detalhes de ${texto}"]`); await p.waitForSelector('.modal'); await p.fill('.cost-input', String(v)); await p.press('.cost-input', 'Tab'); await sleep(300); await p.click('.modal button[aria-label="Fechar"]'); await sleep(300); };
    const ate = async (cond, msg, ms = 8000) => { const fim = Date.now() + ms; for (;;) { if (await cond()) return; if (Date.now() > fim) assert.fail(msg()); await sleep(150); } };
    try { await fn({ ctx, contas, estado, abrir, tarefa, naTela, naConta, foco, aparelho, sair, custo, ate }); assert.deepEqual(erros, [], 'sem erro de página'); console.log(`ok      ${nome}`); }
    catch (e) { FALHAS.push(nome); console.log(`FALHOU  ${nome}\n        ${String(e.message || e).split('\n').slice(0, 14).join('\n        ')}`); }
    await ctx.close();
  }
  const tem = (lista, ...textos) => textos.every((t) => lista.includes(t));

  try {
    await cenario('1. sem rede, uma tarefa em cada aba; as duas fecham; ao reabrir com rede, as duas chegam à conta', async (k) => {
      const A = await k.abrir(), B = await k.abrir(); k.estado.semEnvio = true;
      await k.tarefa(A, 'Feita na aba A'); await k.tarefa(B, 'Feita na aba B'); await sleep(2200);
      await A.close(); await B.close(); k.estado.semEnvio = false;
      const C = await k.abrir(); await k.ate(() => tem(k.naConta(), 'Feita na aba A', 'Feita na aba B'), () => `na conta: ${k.naConta().join(' | ')}`);
      assert.ok(tem(await k.naTela(C), 'Feita na aba A', 'Feita na aba B')); assert.equal(k.naConta().filter((t) => /Feita na aba/.test(t)).length, 2, 'sem duplicar');
    });
    await cenario('2. o que uma aba faz aparece na outra, mesmo sem rede', async (k) => {
      const A = await k.abrir(), B = await k.abrir(); k.estado.semEnvio = true;
      await k.tarefa(A, 'Feita na aba A'); await k.ate(async () => tem(await k.naTela(B), 'Feita na aba A'), () => 'a aba B não mostra a tarefa feita na A');
    });
    await cenario('3. a outra aba tem alteração por enviar: Sair avisa; com Ficar, ela chega à conta', async (k) => {
      const A = await k.abrir(), B = await k.abrir(); k.estado.semEnvio = true; await k.tarefa(B, 'Por enviar na aba B'); await sleep(400);
      const aviso = await k.sair(A); assert.ok(aviso && /ainda não foi para a conta/.test(aviso), `aviso de saída na aba A: ${aviso}`);
      await A.click('.confirm button:has-text("Ficar")'); k.estado.semEnvio = false; await k.foco(B);
      await k.ate(() => tem(k.naConta(), 'Por enviar na aba B'), () => `na conta: ${k.naConta().join(' | ')}`);
    });
    await cenario('4. "Sair" confirmado com duas abas: as duas vão para a entrada e nada da conta fica no aparelho', async (k) => {
      const A = await k.abrir(), B = await k.abrir(); k.estado.semEnvio = true; await k.tarefa(B, 'Por enviar na aba B'); await sleep(400);
      const aviso = await k.sair(A); assert.ok(aviso, 'avisou'); await A.click('.confirm button:nth-of-type(2)');
      await A.waitForSelector('input[type=email]'); await B.waitForSelector('input[type=email]'); await sleep(1200);
      assert.deepEqual(Object.keys(await k.aparelho(A)), []);
    });
    await cenario('5. outra alteração aparece com o aviso de saída aberto: o aviso é refeito, ninguém sai', async (k) => {
      const A = await k.abrir(), B = await k.abrir(); k.estado.semEnvio = true; await k.tarefa(B, 'Primeira por enviar'); await sleep(400);
      assert.ok(await k.sair(A)); await k.tarefa(B, 'Segunda por enviar'); await sleep(300);
      await A.click('.confirm button:nth-of-type(2)'); await sleep(1500);
      assert.equal(await A.locator('input[type=email]').count(), 0, 'não saiu'); assert.ok(/2 alteraç/.test(await A.evaluate(() => document.querySelector('.confirm')?.innerText ?? '')), 'o aviso conta as duas');
    });
    await cenario('6. sem rede, um custo de tarefa em cada aba: os dois chegam ao plano do Real', async (k) => {
      const A = await k.abrir(), B = await k.abrir(); k.estado.semEnvio = true;
      await k.custo(A, 'Regar as plantas', 25); await k.custo(B, 'Ligar para a oficina', 40);
      await A.close(); await B.close(); k.estado.semEnvio = false; await k.abrir();
      const v = () => Object.fromEntries(k.contas['u-a'].real_docs.find((d) => d.id === 'plan').data.items.filter((i) => [103, 108].includes(i.ref)).map((i) => [i.ref, i.v]));
      await k.ate(() => v()[103] === 25 && v()[108] === 40, () => `no plano: ${JSON.stringify(v())}`);
    });
    await cenario('7. preferências: cada aba muda uma coisa, sem rede; as duas mudanças ficam', async (k) => {
      // As preferências moram numa linha só (user_settings), gravada inteira a cada mudança.
      const aj = ['#/ajustes', 'button:has-text("Sair da conta")'], A = await k.abrir(...aj), B = await k.abrir(...aj); k.estado.semEnvio = true;
      const rir = (p) => p.locator('label.row', { hasText: 'Registrar repetições em reserva' }).locator('input'), hora = (p) => p.locator('label.field', { hasText: 'Oferecer o checkout da noite' }).locator('select');
      // As seções de Ajustes abrem recolhidas: o evento vai direto ao campo.
      const antes = await rir(A).isChecked(); await rir(A).evaluate((e) => e.click()); await sleep(500); await hora(B).evaluate((e) => { e.value = '20'; e.dispatchEvent(new Event('change', { bubbles: true })); }); await sleep(500); await A.close(); await B.close();
      k.estado.semEnvio = false; const C = await k.abrir(...aj); await sleep(2500);
      assert.deepEqual([await rir(C).isChecked(), await hora(C).inputValue()], [!antes, '20']);
      assert.ok(k.contas['u-a'].user_settings.find((r) => r.data)?.data.todo_plan?.[102], 'o resto das preferências ficou');
    });
    await cenario('8. o mesmo treino aberto nas duas abas: a série marcada em cada uma fica', async (k) => {
      k.contas['u-a'].workouts = [{ id: 501, user_id: 'u-a', name: 'Treino inventado', notes: '', routine_id: null, started_at: new Date().toISOString(), finished_at: null, exercises: [{ exercise_id: 11, rest_seconds: 60, notes: '', target_reps: '10', sets: [1, 2, 3].map(() => ({ type: 'normal', weight: 10, reps: 10, done: false })) }] }];
      const A = await k.abrir('#/treino', '.set-check'), B = await k.abrir('#/treino', '.set-check');
      await A.click('[aria-label="Concluir série 1"]'); await sleep(1300); await B.click('[aria-label="Concluir série 2"]'); await sleep(3500);
      const feitas = k.contas['u-a'].workouts[0].exercises[0].sets.map((s) => !!s.done); assert.deepEqual(feitas, [true, true, false]);
      // Concluir na aba A (que já tinha uma alteração própria) leva também a série marcada na B.
      await A.click('button:has-text("Finalizar")'); await sleep(500); if (await A.locator('.confirm button:nth-of-type(2)').count()) await A.click('.confirm button:nth-of-type(2)'); await sleep(3500);
      const w = k.contas['u-a'].workouts[0]; assert.ok(w.finished_at, 'concluído'); assert.equal(w.exercises[0].sets.filter((s) => s.done).length, 2);
    });
    await cenario('9. a aba que não ouviu o aviso da outra (canal mudo) não apaga nada ao gravar', async (k) => {
      await k.ctx.addInitScript(() => { BroadcastChannel.prototype.postMessage = () => {}; });
      const A = await k.abrir(), B = await k.abrir(); k.estado.semEnvio = true;
      await k.tarefa(A, 'Feita na aba A'); await k.tarefa(B, 'Feita na aba B'); await A.close(); await B.close(); k.estado.semEnvio = false;
      await k.abrir(); await k.ate(() => tem(k.naConta(), 'Feita na aba A', 'Feita na aba B'), () => `na conta: ${k.naConta().join(' | ')}`);
    });
  } finally { await browser.close(); srv.close(); fs.rmSync(dist, { recursive: true, force: true }); }
  console.log(FALHAS.length ? `\n${FALHAS.length} cenário(s) com perda de dado ou aviso faltando` : '\ntodos os cenários passaram');
  process.exit(FALHAS.length ? 1 : 0);
})().catch((e) => { console.error('FALHOU', e); process.exit(1); });
