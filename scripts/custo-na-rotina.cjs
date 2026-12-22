// Custo planejado na tarefa (ordem C6): capturas antes/depois e conferência, no navegador, de que o custo digitado no
// Aranda chega ao documento `plan` do Real. Dados FICTÍCIOS e Supabase de mentira (scripts/servidor-de-mentira.cjs):
// nada sai para a internet e nada foi conferido na conta de verdade.
//
// Uso (precisa do Playwright, que não é dependência deste repositório):
//   node scripts/custo-na-rotina.cjs antes  [pasta]   # só capturas (rode no commit anterior à mudança)
//   node scripts/custo-na-rotina.cjs depois [pasta]   # capturas + conferências; grava resultado.json e as folhas
// O roteiro monta o app com um projeto fictício numa pasta temporária, serve numa porta livre e encerra tudo no fim.
// FALHA se: houver erro no console, mensagem temporária por cima da captura, algo passar da largura da tela, o campo
// tiver menos de 44 px de altura ou contraste abaixo de 4,5:1, ou qualquer conferência de dado não bater.
const { chromium } = require('playwright');
const assert = require('assert'); const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http');
const { execSync } = require('child_process');
const { servidor, dadosFicticios, entrarComo } = require('./servidor-de-mentira.cjs');
const RAIZ = path.join(__dirname, '..'), FASE = process.argv[2] === 'antes' ? 'antes' : 'depois';
const SHOTS = process.argv[3] || path.join(RAIZ, 'shots', 'custo'); fs.mkdirSync(SHOTS, { recursive: true });
const TAMANHOS = [['cel', 390, 844], ['tab', 820, 1180], ['pc', 1280, 800]];
const TEMAS = [['claro', 'light'], ['escuro', 'dark']];
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.png': 'image/png' };
let n = 0; const ok = (msg) => { n += 1; console.log(`ok ${n}: ${msg}`); };
const feitas = [];

const medir = (sel) => {
  const el = document.querySelector(sel); if (!el) return null;
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgb = (c) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const [r, g, b, a] = cx.getImageData(0, 0, 1, 1).data; return [r, g, b, a / 255]; };
  const fundo = (e0) => { for (let e = e0; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c[3] > 0.99) return c; } return [255, 255, 255, 1]; };
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const razao = (e) => { const a = lum(rgb(getComputedStyle(e).color)), b = lum(fundo(e)); return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100; };
  const r = el.getBoundingClientRect();
  return { contraste: razao(el), altura: Math.round(r.height), largura: Math.round(r.width), dentro: r.left >= 0 && r.right <= innerWidth + 1 };
};

(async () => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'aranda-custo-'));
  execSync(`npx vite build web --outDir ${dist} --emptyOutDir`, { cwd: RAIZ, stdio: 'pipe', env: { ...process.env, VITE_SUPABASE_URL: 'https://projeto-ficticio.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'chave-ficticia' } });
  const commit = execSync('git rev-parse --short HEAD', { cwd: RAIZ }).toString().trim() + (execSync('git status --porcelain -- web', { cwd: RAIZ }).toString().trim() ? '+alterações' : '');
  const srv = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname); let arq = path.join(dist, rel === '/' ? 'index.html' : rel);
    if (!arq.startsWith(dist) || !fs.existsSync(arq) || fs.statSync(arq).isDirectory()) arq = path.join(dist, 'index.html');
    res.writeHead(200, { 'content-type': TIPOS[path.extname(arq)] || 'application/octet-stream' }); fs.createReadStream(arq).pipe(res);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const SITE = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch(); const medidas = [];
  try {
    async function abrir({ w = 390, h = 844, tema = 'light', estado = {}, contas = null, rota = '#/pendencias' } = {}) {
      const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: w, height: h }, deviceScaleFactor: 2, colorScheme: tema });
      const cs = contas || { 'u-a': dadosFicticios('u-a') };
      await ctx.route('**/*', servidor(cs, estado));
      await entrarComo(ctx, 'u-a');
      await ctx.addInitScript((t) => localStorage.setItem('treinos.theme', t), tema);
      const page = await ctx.newPage(); const erros = [];
      page.on('pageerror', (e) => erros.push(String(e)));
      page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(t)) erros.push(t); });
      await page.goto(SITE + rota);
      await page.waitForSelector('.todo-row', { timeout: 20000 });
      await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(800);
      return { ctx, page, erros, estado, contas: cs, plano: () => cs['u-a'].real_docs?.find((d) => d.id === 'plan')?.data ?? null };
    }
    const foto = async (page, nome, full = true) => {
      assert.equal(await page.locator('.toast').count(), 0, `${nome}: mensagem temporária por cima da captura`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${nome}: algo passa da largura da tela`);
      // No celular a captura tem a altura do aparelho: a de página inteira deixa a barra de baixo no meio da imagem, coisa que ninguém vê.
      const cel = page.viewportSize().width < 760;
      if (cel && full) { // o assunto (o formulário aberto ou a tarefa com custo) fica à vista, livre da barra; sem ele, o alto da tela
        const alvo = page.locator(/criar/.test(nome) ? '.todo-add' : '.todo-row:has(.cost-tag)').last();
        if (await alvo.count()) { await alvo.evaluate((e) => e.scrollIntoView({ block: 'center' })); await page.waitForTimeout(150); } else await page.evaluate(() => scrollTo(0, 0));
      }
      await page.screenshot({ path: path.join(SHOTS, `${FASE}-${nome}.png`), fullPage: full && !cel }); feitas.push(`${FASE}-${nome}.png`);
      if (cel && full) await page.evaluate(() => scrollTo(0, 0)); // a próxima captura parte do alto da tela
    };
    const abrirFolha = async (page, texto) => { await page.click(`button[aria-label="Detalhes de ${texto}"]`); await page.waitForSelector('.modal'); await page.waitForTimeout(250); };
    const fechar = async (page) => { await page.click('.modal button[aria-label="Fechar"]'); await page.waitForSelector('.modal', { state: 'detached' }); };
    const custoDe = (page, texto) => page.evaluate((t) => [...document.querySelectorAll('.todo-row')].find((e) => e.querySelector('.todo-open .grow').firstChild.textContent === t)?.querySelector('.cost-tag')?.textContent ?? null, texto);
    const ate = async (fn, msg, ms = 8000) => { const fim = Date.now() + ms; for (;;) { if (await fn()) return; if (Date.now() > fim) assert.fail(msg); await new Promise((r) => setTimeout(r, 100)); } };

    /* ---------- capturas: 3 tamanhos x 2 temas ---------- */
    for (const [tn, w, h] of TAMANHOS) for (const [cn, tema] of TEMAS) {
      const id = `${tn}-${cn}`, a = await abrir({ w, h, tema });
      await foto(a.page, `${id}-tarefas`);
      await abrirFolha(a.page, 'Regar as plantas');
      await foto(a.page, `${id}-folha`, false);
      if (FASE === 'depois') {
        const campo = '.modal input.cost-input';
        medidas.push({ id, campo: await a.page.evaluate(medir, campo), rotulo: await a.page.evaluate(medir, '.modal label.cost-field'), dica: await a.page.evaluate(medir, '.modal .cost-hint') });
        await a.page.fill(campo, '45'); await a.page.locator(campo).blur();
        await ate(async () => /R\$ 45,00/.test(await a.page.textContent('.modal .cost-hint')), `${id}: a folha confirma o custo`);
        await a.page.waitForTimeout(300);
        // Concluir e Descartar inteiros no pé da folha, com 16 px embaixo, com a rolagem no alto e no fim (F6, T-8)
        for (const fim of [0, 1e5]) { const pe = await a.page.evaluate((y) => { const m = document.querySelector('.modal'); m.scrollTop = y; const r = m.getBoundingClientRect(), bs = [...m.querySelectorAll('.sheet-foot .btn')].map((x) => x.getBoundingClientRect()), c = [...m.querySelectorAll('.field, .sheet-row')].at(-1).getBoundingClientRect(); return { n: bs.length, folga: Math.round(Math.min(r.bottom, innerHeight) - bs.at(-1).bottom), alto: bs[0].top >= r.top, campo: Math.round(m.querySelector('.sheet-foot').getBoundingClientRect().top - c.bottom) }; }, fim); assert.ok(pe.n === 2 && pe.folga >= 16 && pe.alto && (!fim || pe.campo >= 0), `${id}: botões da folha ${JSON.stringify(pe)}`); }
        await a.page.evaluate(() => { document.querySelector('.modal').scrollTop = 0; });
        await foto(a.page, `${id}-folha-custo`, false);
        medidas.at(-1).dicaSalva = await a.page.evaluate(medir, '.modal .cost-hint');
        await fechar(a.page);
        assert.equal(await custoDe(a.page, 'Regar as plantas'), 'R$ 45,00');
        assert.equal(await a.page.textContent('.todo-add .cost-open'), '+ Quanto custa?'); medidas.at(-1).botao = await a.page.evaluate(medir, '.todo-add .cost-open');
        await a.page.click('.todo-add .cost-open'); await a.page.fill('.todo-add input[aria-label="Nova tarefa"]', 'Cortar o cabelo'); await a.page.fill('.todo-add input.cost-input', '60');
        medidas.at(-1).criar = await a.page.evaluate(medir, '.todo-add input.cost-input');
        await foto(a.page, `${id}-criar`);
        await a.page.click('.todo-add button[type=submit]');
        await ate(async () => (await custoDe(a.page, 'Cortar o cabelo')) === 'R$ 60,00', `${id}: a tarefa nova aparece com o custo`);
        await a.page.locator('.todo-add input[aria-label="Nova tarefa"]').blur();
        await foto(a.page, `${id}-tarefas-custo`);
        for (const [nome, m] of Object.entries(medidas.at(-1))) { if (nome === 'id' || !m) continue; assert.ok(m.contraste >= 4.5, `${id}: contraste de ${nome} ${m.contraste}`); assert.ok(m.dentro, `${id}: ${nome} dentro da tela`); if (/campo|criar/.test(nome)) assert.ok(m.altura >= 44, `${id}: ${nome} com ${m.altura} px de altura`); }
      } else await fechar(a.page);
      assert.deepEqual(a.erros, [], `${id}: sem erro no console`);
      await a.ctx.close();
      ok(`${id}: capturas da fase "${FASE}"`);
    }

    /* ---------- conferências de dado (só depois) ---------- */
    if (FASE === 'depois') {
      const campo = '.modal input.cost-input';
      const digitar = async (page, texto, valor) => { await abrirFolha(page, texto); await page.fill(campo, valor); await page.locator(campo).blur(); await page.waitForTimeout(150); await fechar(page); };
      const doRef = (p, ref) => p.items.filter((x) => x.src === 'aranda' && String(x.ref) === String(ref));

      { // 1. tarefa sem custo ganha custo: item novo no formato do contrato (R1), um só
        const a = await abrir(); const antes = structuredClone(a.plano());
        await digitar(a.page, 'Regar as plantas', '45,5');
        await ate(() => doRef(a.plano(), 103).length === 1, 'o custo chega ao plano do Real');
        const [it] = doRef(a.plano(), 103);
        assert.deepEqual({ ...it, id: 'x', u: 0 }, { id: 'x', src: 'aranda', ref: 103, name: 'Regar as plantas', d: it.d, v: 45.5, u: 0 });
        assert.match(it.id, /^[A-Za-z0-9_-]{1,40}$/); assert.match(it.d, /^\d{4}-\d\d-\d\d$/); assert.ok(Number.isSafeInteger(it.u) && it.u > 0);
        assert.deepEqual(a.plano().items.filter((x) => x.ref !== 103).map(({ u, ...r }) => r), antes.items, 'os outros itens do plano ficam como estavam');
        assert.equal(await custoDe(a.page, 'Regar as plantas'), 'R$ 45,50');
        ok('custo novo vira um item do plano no formato R1 (src aranda, ref = id da tarefa, v em reais), sem tocar nos outros');

        // 2. o Real já tem o item (p1, R$ 70): mudar o valor altera o MESMO item, não cria outro
        await digitar(a.page, 'Cinema com a turma', '80');
        await ate(() => doRef(a.plano(), 101)[0]?.v === 80, 'o valor novo chega');
        assert.deepEqual(doRef(a.plano(), 101).map((x) => [x.id, x.v, x.g]), [['p1', 80, 'lazer']], 'mesmo item, mesmo grupo, valor novo');
        ok('tarefa que o Real já tem: o item é o mesmo (p1), só o valor muda; nada em dobro');

        // 3. apagar o custo: o item sai e fica a marca de exclusão (o outro aparelho do Real não o traz de volta)
        await digitar(a.page, 'Comprar presente do amigo secreto', '');
        await ate(() => doRef(a.plano(), 102).length === 0, 'o item sai do plano');
        assert.ok(a.plano().del?.p2 > 0, 'marca de exclusão gravada'); assert.equal(await custoDe(a.page, 'Comprar presente do amigo secreto'), null);
        ok('custo apagado: o item sai do plano com marca de exclusão, e a etiqueta some da tarefa');

        // 4. custo já lançado no Real (p4) e conta fixa (104) não ganham campo: seguem só leitura
        await abrirFolha(a.page, 'Pagar internet fictícia'); assert.equal(await a.page.locator(campo).count(), 0, 'conta do Real: sem campo'); await fechar(a.page);
        assert.equal(doRef(a.plano(), 106)[0].entry, 'e1');
        ok('conta fixa do Real continua só leitura na folha; item já lançado não é tocado');
        assert.deepEqual(a.erros, []); await a.ctx.close();
      }
      { // 5. sem rede: o custo fica na fila do aparelho, aparece na tela, sobrevive a recarregar e chega quando a rede volta
        const estado = { semEnvio: true, semReal: 'rede' }; const a = await abrir({ estado });
        await digitar(a.page, 'Regar as plantas', '30');
        assert.equal(await custoDe(a.page, 'Regar as plantas'), 'R$ 30,00', 'aparece na hora, mesmo sem rede');
        await a.page.waitForTimeout(2500); assert.equal(doRef(a.plano(), 103).length, 0, 'nada chegou (sem rede)');
        await a.page.reload(); await a.page.waitForSelector('.todo-row'); await a.page.waitForTimeout(800);
        assert.equal(await custoDe(a.page, 'Regar as plantas'), 'R$ 30,00', 'a fila sobrevive a recarregar a página');
        estado.semEnvio = false; estado.semReal = null; await a.page.evaluate(() => window.dispatchEvent(new Event('online')));
        await ate(() => doRef(a.plano(), 103)[0]?.v === 30, 'com a rede de volta, o custo chega');
        ok('sem rede: fica na fila do aparelho, aparece na tela, sobrevive a recarregar e chega quando a rede volta');
        assert.deepEqual(a.erros, []); await a.ctx.close();
      }
      { // 6. tarefa criada sem rede já com custo: a tarefa é enviada antes do custo (o Real nunca vê custo de tarefa que não existe)
        const estado = { semEnvio: true }; const a = await abrir({ estado });
        await a.page.click('.todo-add .cost-open'); await a.page.fill('.todo-add input[aria-label="Nova tarefa"]', 'Cortar o cabelo'); await a.page.fill('.todo-add input.cost-input', '60'); await a.page.click('.todo-add button[type=submit]');
        await ate(async () => (await custoDe(a.page, 'Cortar o cabelo')) === 'R$ 60,00', 'tarefa nova com custo na tela');
        await a.page.waitForTimeout(2500); assert.equal(a.plano().items.some((x) => x.v === 60), false, 'com a tarefa ainda por enviar, o custo espera');
        estado.semEnvio = false; await a.page.evaluate(() => window.dispatchEvent(new Event('online')));
        await ate(() => a.plano().items.some((x) => x.v === 60), 'depois da tarefa, o custo chega');
        const it = a.plano().items.find((x) => x.v === 60), tarefa = a.contas['u-a'].todos.find((t) => t.text === 'Cortar o cabelo');
        assert.ok(tarefa, 'a tarefa chegou à conta'); assert.equal(it.ref, tarefa.id); assert.equal(it.name, 'Cortar o cabelo');
        const iT = estado.gravados.indexOf('POST todos'), iR = estado.gravados.findIndex((g) => /real_docs/.test(g)); assert.ok(iT >= 0 && iT < iR, 'a tarefa é gravada antes do custo');
        ok('criar com custo, sem rede: a tarefa vai primeiro, o custo depois, ligado ao id dela');
        assert.deepEqual(a.erros, []); await a.ctx.close();
      }
      { // 7. conta em que o Real nunca foi aberto (sem documento) e projeto sem a tabela do Real
        const contas = { 'u-a': { ...dadosFicticios('u-a'), real_docs: [] } }; const a = await abrir({ contas });
        await digitar(a.page, 'Regar as plantas', '12');
        await ate(() => a.plano()?.items?.length === 1, 'o documento plan é criado');
        assert.equal(a.plano().items[0].v, 12); assert.ok(a.estado.gravados.includes('POST real_docs'));
        ok('Real nunca aberto: o documento plan nasce com o item, no formato que o Real lê');
        assert.deepEqual(a.erros, []); await a.ctx.close();
        const b = await abrir({ estado: { semReal: 'tabela' } });
        await digitar(b.page, 'Regar as plantas', '12'); await b.page.waitForTimeout(2500);
        assert.equal(await custoDe(b.page, 'Regar as plantas'), 'R$ 12,00'); assert.equal(await b.page.locator('.toast, .error').count(), 0);
        assert.deepEqual(b.erros, [], 'sem a tabela do Real: nenhum erro'); await b.ctx.close();
        ok('projeto sem a tabela do Real: nada quebra, nenhum aviso de erro; o custo fica anotado no aparelho');
      }
      { // 8. alguém gravou no plano no meio do caminho: lê de novo e repete, sem sobrescrever
        const estado = { disputa: 1 }; const a = await abrir({ estado });
        await digitar(a.page, 'Regar as plantas', '18');
        await ate(() => doRef(a.plano(), 103)[0]?.v === 18, 'depois da disputa, o custo chega');
        assert.equal(estado.gravados.filter((g) => g === 'PATCH real_docs').length, 2, 'uma tentativa perdida, uma certa');
        ok('gravação disputada: confere updated_at, lê de novo e repete (nunca grava por cima)');
        await a.ctx.close();
      }
      { // 9. valor que não é dinheiro: nada é gravado e a folha explica
        const a = await abrir();
        await abrirFolha(a.page, 'Regar as plantas'); await a.page.fill(campo, 'abc'); await a.page.locator(campo).blur();
        await a.page.waitForSelector('.modal .cost-hint.error'); await a.page.waitForTimeout(1800);
        assert.deepEqual(a.estado.gravados.filter((g) => /real_docs/.test(g)), []);
        ok('valor que não é dinheiro: nada gravado, aviso curto embaixo do campo');
        await a.ctx.close();
      }
      fs.writeFileSync(path.join(SHOTS, 'resultado.json'), JSON.stringify({ commit, quando: new Date().toISOString(), conferencias: n, medidas }, null, 1));
    }

    /* ---------- folhas de contato e montagem antes-depois do celular ---------- */
    const folha = async (nome, arquivos, colunas, larg) => {
      const pg = await browser.newPage({ viewport: { width: colunas * (larg + 16) + 16, height: 800 } });
      const img = (f) => `<figure style="margin:0;width:${larg}px"><img src="data:image/png;base64,${fs.readFileSync(path.join(SHOTS, f)).toString('base64')}" style="width:100%;display:block;border:1px solid #999"><figcaption style="font:12px sans-serif;padding:2px 0 8px">${f}</figcaption></figure>`;
      await pg.setContent(`<body style="margin:16px;background:#ddd"><h1 style="font:600 16px sans-serif;margin:0 0 12px">${nome} · commit ${commit}</h1><div style="display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start">${arquivos.map(img).join('')}</div></body>`);
      await pg.screenshot({ path: path.join(SHOTS, `${nome}.png`), fullPage: true }); await pg.close();
    };
    await folha(`folha-${FASE}`, feitas, 6, 300);
    const par = ['cel-claro-tarefas', 'cel-claro-folha', 'cel-escuro-tarefas', 'cel-escuro-folha'].flatMap((x) => [`antes-${x}.png`, `depois-${x === 'cel-claro-tarefas' || x === 'cel-escuro-tarefas' ? x.replace('tarefas', 'tarefas-custo') : x.replace('folha', 'folha-custo')}.png`]);
    if (FASE === 'depois' && par.every((f) => fs.existsSync(path.join(SHOTS, f)))) { await folha('montagem-antes-depois-celular', par, 4, 320); ok('montagem antes-depois do celular gravada'); }
    console.log(`${feitas.length} capturas em ${SHOTS} (commit ${commit})`);
  } finally { await browser.close(); await new Promise((r) => srv.close(r)); fs.rmSync(dist, { recursive: true, force: true }); }
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
