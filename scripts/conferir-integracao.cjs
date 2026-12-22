// Confere, no navegador, a integração do Aranda com o Real e o Manga. Dados FICTÍCIOS e Supabase de mentira
// (scripts/servidor-de-mentira.cjs): nada sai para a internet e nada foi conferido na conta de verdade.
//
// Precisa do Playwright (não é dependência deste repositório) e de três builds servidos, todos com o projeto fictício
// (VITE_SUPABASE_URL=https://projeto-ficticio.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=chave-ficticia):
//   ANTES: o build do `main`                                   npx vite preview web --outDir <pasta> --port 4931
//   SEM:   este branch, sem pasta de app irmão (VITE_REAL_BASE= VITE_MANGA_BASE= na linha do build)     … --port 4932
//   COM:   este branch, com as pastas de web/.env (VITE_REAL_BASE=/real/ e VITE_MANGA_BASE=/manga/)  … --port 4933
// Uso: node scripts/conferir-integracao.cjs 4931 4932 4933 [pasta das capturas]
//
// Prova: (1) sem configuração e sem real_docs, a Rotina é igual à do `main`, elemento por elemento, menos o botão "+ Custo planejado" (ordem C6),
// que tem de aparecer uma vez só e exatamente como está em BOTAO; (2) com custo no Real,
// o valor aparece ao lado da tarefa certa, na folha e na agenda; (3) real_docs ausente, rede caída ou resposta torta:
// nenhum custo, nenhum aviso, nenhum erro; (4) sem a pessoa digitar um custo, o Aranda não grava em real_docs (a gravação do custo é do roteiro custo-na-rotina.cjs); (5) os atalhos só existem com a pasta
// configurada; (6) a política de conteúdo não barra nada; (7) nada passa da largura da tela; contraste e área de toque.
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs'); const path = require('path');
const { servidor, dadosFicticios, entrarComo } = require('./servidor-de-mentira.cjs');
const [ANTES, SEM, COM] = [process.argv[2] || 4931, process.argv[3] || 4932, process.argv[4] || 4933].map((p) => `http://localhost:${p}/`);
const SHOTS = process.argv[5] || path.join(__dirname, '..', 'shots'); fs.mkdirSync(SHOTS, { recursive: true });
const TAMANHOS = [['cel', 390, 844], ['tab', 820, 1180], ['pc', 1280, 800]];
const TEMAS = [['claro', 'light'], ['escuro', 'dark']];
let n = 0; const ok = (msg) => { n += 1; console.log(`ok ${n}: ${msg}`); };

// Contraste (WCAG) entre a cor do texto e o fundo efetivo do elemento.
const contraste = (page, sel) => page.evaluate((s) => {
  const el = document.querySelector(s); if (!el) return null;
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgb = (c) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const [r, g, b, a] = cx.getImageData(0, 0, 1, 1).data; return [r, g, b, a / 255]; };
  let bg = [255, 255, 255, 0];
  for (let e = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c[3] > 0.99) { bg = c; break; } }
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const a = lum(rgb(getComputedStyle(el).color)), b = lum(bg);
  return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100;
}, sel);
const semRolagemLateral = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
// O retrato só vale com o envio terminado: o `main` leva cerca de 1,5 s para mandar os ajustes ao abrir, e este branch menos ("Enviando 1…" x "Sincronizado").
const sincronizou = (page) => page.waitForFunction(() => document.querySelector('.nav .sync')?.textContent.trim() === 'Sincronizado', null, { timeout: 15000 });
// O que a pessoa vê na Rotina e na navegação, sem os nomes de arquivo do build (que mudam a cada versão).
const retrato = (page) => page.evaluate(() => ['#app-main', 'nav.nav'].map((s) => document.querySelector(s)?.outerHTML.replace(/\/assets\/[^"')]+/g, '') ?? '').join('\n'));

// A única diferença aceita em relação ao `main` (ordem C6): o botão que abre o campo do custo, no formulário de nova tarefa.
const BOTAO = '<button type="button" class="cost-open">+ Custo planejado</button>';

(async () => {
  const browser = await chromium.launch();
  async function abrir(site, { w, h, tema, estado = {}, contas = null, rota = '#/pendencias' }) {
    const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: w, height: h }, deviceScaleFactor: 2, colorScheme: tema === 'dark' ? 'dark' : 'light' });
    await ctx.route('**/*', servidor(contas || { 'u-a': dadosFicticios('u-a') }, estado));
    await entrarComo(ctx, 'u-a');
    await ctx.addInitScript((t) => localStorage.setItem('treinos.theme', t), tema);
    const page = await ctx.newPage(); const erros = [], csp = [];
    page.on('pageerror', (e) => erros.push(String(e)));
    page.on('console', (m) => { const t = m.text(); if (/Content Security Policy/i.test(t)) csp.push(t); else if (m.type() === 'error' && !/Failed to load resource/.test(t)) erros.push(t); });
    await page.goto(site + rota);
    await page.waitForSelector('.todo-row', { timeout: 15000 });
    await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(700); // tela de abertura sai e os custos chegam
    return { ctx, page, erros, csp, estado };
  }
  const abrirFolha = async (page, texto) => { await page.waitForSelector('.modal', { state: 'detached' }); await page.locator('.todo-row .todo-open', { hasText: texto }).click(); await page.waitForSelector('.modal'); };
  const foto = (page, nome, full = true) => page.screenshot({ path: path.join(SHOTS, `aranda-${nome}.png`), fullPage: full });

  for (const [tn, w, h] of TAMANHOS) for (const [cn, tema] of TEMAS) {
    const id = `${tn}-${cn}`;
    // (1) ANTES (main) x DEPOIS sem configuração e sem a tabela do Real: a Rotina tem de ser a mesma.
    const a = await abrir(ANTES, { w, h, tema });
    await foto(a.page, `antes-${id}-tarefas`); await sincronizou(a.page); const antes = await retrato(a.page); await a.ctx.close();
    const s = await abrir(SEM, { w, h, tema, estado: { semReal: 'tabela' } });
    await foto(s.page, `depois-semcusto-${id}-tarefas`);
    await sincronizou(s.page); const depois = await retrato(s.page); assert.equal(antes.split(BOTAO).length - 1, 0, `${id}: o main não tem o botão do custo`);
    assert.equal(depois.split(BOTAO).length - 1, 1, `${id}: o botão do custo aparece uma vez, com o texto e as marcas esperados`);
    assert.equal(depois.replace(BOTAO, ''), antes, `${id}: fora o botão do custo, a Rotina é igual à do main`);
    assert.equal(await s.page.locator('.cost-tag, a.sib, .apps-foot').count(), 0);
    assert.deepEqual(s.erros, [], `${id}: sem erro no console`); assert.deepEqual(s.csp, [], `${id}: a política não barrou nada`);
    assert.ok(s.estado.pedidos.some((p) => p.startsWith('GET real_docs')), 'a leitura foi tentada');
    await s.ctx.close();
    ok(`${id}: sem custo e sem configuração, Tarefas e navegação idênticas ao main (elemento por elemento), menos o botão do custo`);

    // (2) COM custo no Real e pastas de exemplo configuradas.
    const c = await abrir(COM, { w, h, tema });
    const linhas = await c.page.$$eval('.todo-row', (els) => els.map((e) => [e.querySelector('.todo-open .grow').firstChild.textContent, e.querySelector('.cost-tag')?.textContent ?? null]));
    assert.deepEqual(linhas, [['Cinema com a turma', 'R$ 70,00'], ['Comprar presente do amigo secreto', 'R$ 55,00'], ['Regar as plantas', null], ['Pagar internet fictícia', 'R$ 119,90'],
      ['Levar a bicicleta inventada para a revisão anual completa, com troca de pneus e freios', 'R$ 1.234,56'], ['Lavar o carro', 'R$ 150,00'], ['Ligar para a oficina', null]]);
    assert.equal(await c.page.textContent('.todo-list li.done .cost-tag'), '✓R$ 89,90', 'concluída e já lançada no Real');
    assert.equal(await c.page.getAttribute('.todo-row .cost-tag', 'aria-label'), 'Custo planejado no Real: R$ 70,00.');
    assert.ok(await semRolagemLateral(c.page), `${id}: nada passa da largura da tela`);
    // Atalhos: no PC, na barra lateral; no celular e no tablet, numa linha no fim da tela (a barra de baixo não muda).
    const SIB = tn === 'pc' ? '.nav a.sib' : '.apps-foot a.sib', rotulo = (n) => (tn === 'pc' ? n : `Abrir o ${n}`);
    for (const sel of ['.todo-row .cost-tag', '.todo-list .cost-tag.ok', SIB]) { const r = await contraste(c.page, sel); assert.ok(r >= 4.5, `${id}: contraste de ${sel} = ${r}`); }
    if (tn !== 'pc') await c.page.locator(SIB).first().scrollIntoViewIfNeeded();
    const atalhos = await c.page.$$eval(SIB, (els) => els.map((e) => { const r = e.getBoundingClientRect(); return { texto: e.textContent.trim(), href: e.getAttribute('href'), w: Math.round(r.width), h: Math.round(r.height), visivel: r.width > 0 && r.bottom <= window.innerHeight + 1 && r.right <= window.innerWidth + 1 }; }));
    assert.deepEqual(atalhos.map((x) => [x.texto, x.href]), [[rotulo('Real'), '/real/'], [rotulo('Manga'), '/manga/']]);
    // Um jeito só por tamanho: no PC não há a linha do fim da tela; no celular e no tablet a barra de baixo tem as quatro abas de sempre.
    const visiveis = (sel) => c.page.$$eval(sel, (els) => els.filter((e) => e.getClientRects().length).length);
    assert.equal(await visiveis(tn === 'pc' ? '.apps-foot a.sib' : '.nav a.sib'), 0, `${id}: os atalhos aparecem num lugar só`);
    if (tn !== 'pc') { assert.deepEqual(await c.page.$$eval('.nav-inner a', (els) => els.filter((e) => e.getClientRects().length).map((e) => e.textContent.trim())), ['Hoje', 'Treino', 'Saúde', 'Rotina'], `${id}: barra de baixo só com as quatro abas`);
      const fundo = await c.page.evaluate(() => { const f = document.querySelector('.apps-foot').getBoundingClientRect(), n = document.querySelector('.nav').getBoundingClientRect(); return f.bottom <= n.top + 1; }); assert.ok(fundo, `${id}: a linha dos atalhos não fica embaixo da barra`); }
    for (const x of atalhos) assert.ok(x.visivel && x.w >= 44 && x.h >= 44, `${id}: atalho ${x.texto} visível e com área de toque (${x.w}x${x.h})`);
    const abas = await c.page.$$eval('.nav-inner a', (els) => els.map((e) => { const r = e.getBoundingClientRect(); return [e.textContent.trim(), e.scrollWidth <= e.clientWidth + 1, Math.round(r.width)]; }));
    assert.ok(abas.every(([, cabe]) => cabe), `${id}: nenhum rótulo da navegação cortado: ${JSON.stringify(abas)}`);
    await foto(c.page, `depois-${id}-atalhos`, false);
    await c.page.evaluate(() => scrollTo(0, 0)); await foto(c.page, `depois-${id}-tarefas`);
    // Folha da tarefa com custo em aberto: o campo "Quanto custa?" já preenchido, a dica por extenso e o atalho para o Real.
    await c.page.click('.todo-row .todo-open'); await c.page.waitForSelector('.modal');
    assert.equal(await c.page.$eval('.modal .cost-field', (e) => e.firstChild.textContent), 'Quanto custa?');
    assert.equal(await c.page.inputValue('.modal .cost-input'), '70'); assert.equal(await c.page.textContent('.modal .cost-hint'), 'R$ 70,00 reservados no Real para esta tarefa. Abrir no Real');
    assert.equal(await c.page.getAttribute('.modal .cost-hint a', 'href'), '/real/#semana');
    await foto(c.page, `depois-${id}-folha-campo`, false); await c.page.click('.modal [aria-label=Fechar]');
    // Folha da tarefa ligada a uma conta fixa: o custo é só leitura, por extenso, com o botão para o Real.
    await abrirFolha(c.page, 'Pagar internet fictícia');
    assert.match(await c.page.textContent('.modal'), /R\$ 119,90Custo planejado no Real: R\$ 119,90\./); assert.equal(await c.page.locator('.modal .cost-input').count(), 0, `${id}: conta fixa não se edita aqui`);
    assert.equal(await c.page.getAttribute('.modal a.btn', 'href'), '/real/#semana');
    const alvo = await c.page.$eval('.modal a.btn', (e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
    await foto(c.page, `depois-${id}-folha`, false);
    await c.page.click('.modal [aria-label=Fechar]');
    // Agenda: o custo aparece junto do horário e na tarefa sem horário.
    await c.page.goto(`${COM}#/agenda`); await c.page.waitForSelector('.agenda-block');
    assert.match(await c.page.textContent('.agenda-block .agenda-body'), /Comprar presente do amigo secreto10:00–11:00 · 🔔 · R\$ 55,00/);
    assert.match(await c.page.textContent('.agenda-tray'), /Cinema com a turmaR\$ 70,00/);
    assert.ok(await semRolagemLateral(c.page));
    await c.page.waitForTimeout(400); await foto(c.page, `depois-${id}-agenda`, false);
    // Hoje (a lista de tarefas também mora lá).
    await c.page.goto(`${COM}#/`); await c.page.waitForTimeout(900); assert.ok(await semRolagemLateral(c.page)); await foto(c.page, `depois-${id}-hoje`);
    assert.deepEqual(c.erros, [], `${id}: sem erro no console`); assert.deepEqual(c.csp, [], `${id}: a política não barrou nada`);
    assert.deepEqual(c.estado.gravados.filter((g) => /real_docs/.test(g)), [], 'nada gravado no Real');
    assert.deepEqual(c.estado.pedidos.filter((p) => p.startsWith('FORA')), [], 'nenhum pedido para fora do site e do projeto');
    await c.ctx.close();
    ok(`${id}: custos nas tarefas certas, folha (botão ${alvo.join('x')}), agenda, atalhos ${atalhos.map((x) => `${x.texto} ${x.w}x${x.h}`).join(' e ')}; sem rolagem lateral, sem erro, CSP quieta`);
  }

  // (3) Leitura que falha: tabela inexistente, rede caída, resposta torta. A Rotina funciona como hoje, sem aviso.
  for (const modo of ['tabela', 'rede', 'torto']) {
    const f = await abrir(COM, { w: 390, h: 844, tema: 'light', estado: { semReal: modo } });
    assert.equal(await f.page.locator('.cost-tag').count(), 0);
    assert.equal(await f.page.locator('.todo-row').count(), 7);
    assert.equal(await f.page.locator('.banner').count(), 0, 'nenhum aviso');
    assert.doesNotMatch(await f.page.textContent('.nav-foot .sync'), /Banco desatualizado|Falha/, 'a falta do Real não vira "banco desatualizado"');
    await f.page.click('.todo-row .todo-check'); await f.page.waitForTimeout(300);
    assert.equal(await f.page.locator('.todo-list li.done').count(), 2, 'concluir tarefa segue funcionando');
    assert.deepEqual(f.erros, []);
    await f.ctx.close();
    ok(`leitura do Real falhando (${modo}): sem custo, sem aviso, sem erro, Rotina funcionando`);
  }
  // Custo que chega depois: a leitura falha na abertura e dá certo quando o app volta para a frente.
  {
    const estado = { semReal: 'rede' }; const f = await abrir(COM, { w: 390, h: 844, tema: 'light', estado });
    assert.equal(await f.page.locator('.cost-tag').count(), 0);
    estado.semReal = null; await f.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await f.page.waitForSelector('.cost-tag'); assert.equal(await f.page.locator('.cost-tag').count(), 6);
    // E se a rede cair de novo, o que já estava na tela continua.
    estado.semReal = 'rede'; await f.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await f.page.waitForTimeout(500);
    assert.equal(await f.page.locator('.cost-tag').count(), 6);
    assert.deepEqual(f.erros, []); await f.ctx.close();
    ok('custo aparece quando a leitura passa a funcionar, e não some se a rede cair depois');
  }
  // (5) Sem pasta configurada, mesmo com custo: o valor aparece, mas não há link nenhum para fora do Aranda.
  {
    const f = await abrir(SEM, { w: 390, h: 844, tema: 'light' });
    assert.equal(await f.page.locator('.cost-tag').count(), 6); assert.equal(await f.page.locator('a.sib').count(), 0);
    await f.page.click('.todo-row .todo-open'); await f.page.waitForSelector('.modal');
    assert.equal(await f.page.textContent('.modal .cost-hint'), 'R$ 70,00 reservados no Real para esta tarefa.'); assert.equal(await f.page.locator('.modal a').count(), 0);
    await f.page.click('.modal [aria-label=Fechar]'); await abrirFolha(f.page, 'Pagar internet fictícia');
    assert.equal(await f.page.locator('.modal a.btn').count(), 0); assert.match(await f.page.textContent('.modal'), /Para mudar, abra o Real\./);
    await foto(f.page, 'depois-cel-claro-folha-sem-pasta', false);
    assert.deepEqual(f.erros, []); await f.ctx.close();
    ok('sem pasta configurada: custo aparece, nenhum atalho nem link é desenhado');
  }
  await browser.close();
  console.log(`\n${n} conferências passaram. Capturas em ${SHOTS}`);
})().catch((e) => { console.error('FALHOU', e); process.exit(1); });
