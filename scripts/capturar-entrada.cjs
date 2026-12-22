// Capturas e medições da tela de entrada com o aviso da cópia que espera a conta (R5-07b). Sem conta: só a tela de
// entrada, com uma fila fictícia plantada no aparelho; nada sai para a internet. Uso: build com projeto fictício, npx vite preview web --outDir <pasta> --port 4933 &
//   node scripts/capturar-entrada.cjs 4933 [pasta de saída]     (padrão: entregas/rodada-5/frontend/)
// Três tamanhos (390, 820, 1280) x dois temas x dois estados (aviso, confirmação). O roteiro FALHA se: houver mensagem
// temporária na tela, algum texto ou botão do aviso tiver contraste abaixo de 4,5:1, um botão tiver menos de 44 px,
// o aviso passar da largura da tela, cobrir (ou ser coberto por) outro controle, ou houver erro no console.
// No fim grava a folha de contato (todas as capturas numa imagem só) e o resultado das medições, com o commit.
const { chromium } = require('playwright');
const path = require('path'); const fs = require('fs'); const assert = require('assert');
const { execSync } = require('child_process');
const PORT = process.argv[2] || 4933, OUT = process.argv[3] || path.join(__dirname, '..', 'entregas', 'rodada-5', 'frontend');
const TAM = { cel: [390, 844], tab: [820, 1180], pc: [1280, 800] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const medir = () => {
  const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const rgb = (s) => { const m = s.match(/[\d.]+/g).map(Number); return { c: m.slice(0, 3), a: m.length > 3 ? m[3] : 1 }; };
  const fundo = (el) => { for (let e = el; e; e = e.parentElement) { const b = rgb(getComputedStyle(e).backgroundColor); if (b.a > 0.99) return b.c; } return [255, 255, 255]; };
  const razao = (el) => { const a = lum(rgb(getComputedStyle(el).color).c), b = lum(fundo(el)); return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100; };
  const nota = document.querySelector('.wait-note'), r = nota.getBoundingClientRect(), caixa = (e) => { const x = e.getBoundingClientRect(); return { x: Math.round(x.left), y: Math.round(x.top), w: Math.round(x.width), h: Math.round(x.height) }; };
  const cruza = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  const outros = [...document.querySelectorAll('.login-card > *:not(.wait-note), .toast, .confirm-bg')].filter((e) => e.getClientRects().length);
  return { largura: innerWidth, nota: caixa(nota), dentro: r.left >= 0 && r.right <= innerWidth, rolagemLateral: document.documentElement.scrollWidth > innerWidth, cabeNaTela: document.documentElement.scrollHeight <= innerHeight,
    texto: { contraste: razao(nota.querySelector('span')), px: parseFloat(getComputedStyle(nota.querySelector('span')).fontSize) },
    botoes: [...nota.querySelectorAll('button')].map((b) => ({ nome: b.textContent, contraste: razao(b), ...caixa(b) })),
    sobre: outros.filter((e) => cruza(r, e.getBoundingClientRect())).map((e) => e.id || e.className || e.tagName),
    toast: !!document.querySelector('.toast'), foco: document.activeElement?.closest('.wait-note') ? document.activeElement.textContent : (document.activeElement?.type ?? null) };
};
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const commit = execSync('git rev-parse --short HEAD', { cwd: path.join(__dirname, '..') }).toString().trim() + (execSync('git status --porcelain -- web', { cwd: path.join(__dirname, '..') }).toString().trim() ? '+alterações' : '');
  const browser = await chromium.launch(); const feitas = [], errs = [], linhas = [];
  for (const [tn, [w, h]] of Object.entries(TAM)) for (const tema of ['light', 'dark']) {
    const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: w, height: h }, deviceScaleFactor: 2, colorScheme: tema });
    await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(u.href), (r) => r.abort());
    const page = await ctx.newPage(); page.on('pageerror', (e) => errs.push(`${tn}/${tema}: ${e}`)); page.on('console', (m) => { if (m.type() === 'error') errs.push(`${tn}/${tema}: ${m.text()}`); });
    await page.goto(`http://localhost:${PORT}/`); await page.waitForSelector('input[type=email]');
    // Cópia fictícia à espera desde 21/12/2026 ao meio-dia: o aviso mostra sempre a mesma data (20/01/2027).
    await page.clock.install({ time: new Date(2026, 11, 22, 9, 0) });
    await page.evaluate((at) => new Promise((ok) => { const r = indexedDB.open('treinos', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite'), s = t.objectStore('kv');
      s.put([{ table: 'todos', type: 'upsert', key: { id: 1 }, row: { id: 1, user_id: 'u-a', text: 'Tarefa fictícia por enviar', date: '2026-12-21', done: false } }], 'u-a:outbox'); s.put({ pulledAt: 0, blocked: null, errors: [], wait: 1, at }, 'u-a:meta'); t.oncomplete = () => { r.result.close(); ok(); }; }; }), new Date(2026, 11, 21, 12, 0).getTime());
    await page.reload(); await page.waitForSelector('.wait-note');
    for (const estado of ['aviso', 'confirmacao']) {
      if (estado === 'confirmacao') { await page.click('.wait-note button'); await page.waitForSelector('.wait-note button:has-text("Cancelar")'); }
      await page.evaluate(() => document.fonts.ready); await sleep(250);
      await page.waitForFunction(() => !document.querySelector('.toast')); // captura é prova: nada temporário por cima
      const m = await page.evaluate(medir), nome = `aranda-entrada-${tn}-${tema}-${estado}.png`;
      await page.screenshot({ path: path.join(OUT, nome), fullPage: true }); feitas.push(nome);
      const minC = Math.min(m.texto.contraste, ...m.botoes.map((b) => b.contraste)), minH = Math.min(...m.botoes.map((b) => b.h));
      linhas.push(`${nome}: aviso ${m.nota.w}x${m.nota.h} em ${m.largura} px; texto ${m.texto.px} px, contraste ${m.texto.contraste}; botões ${m.botoes.map((b) => `${b.nome} ${b.w}x${b.h} contraste ${b.contraste}`).join(', ')}; sobreposição: ${m.sobre.length ? m.sobre.join(',') : 'nenhuma'}; cabe na tela sem rolar: ${m.cabeNaTela ? 'sim' : 'não'}; foco: ${m.foco}`);
      assert.equal(m.toast, false, `${nome}: mensagem temporária na tela`); assert.ok(m.dentro && !m.rolagemLateral, `${nome}: o aviso passa da largura`);
      assert.deepEqual(m.sobre, [], `${nome}: o aviso cruza com outro elemento`); assert.ok(minC >= 4.5, `${nome}: contraste ${minC} abaixo de 4,5`); assert.ok(minH >= 44, `${nome}: botão com ${minH} px de altura`);
      if (estado === 'aviso') assert.ok((await page.textContent('.wait-note')).includes('Ficam guardadas até 20/01/2027'));
    }
    // Foco visível no teclado: o botão em foco tem contorno.
    await page.keyboard.press('Tab'); const contorno = await page.evaluate(() => { const e = document.activeElement; return e && e.closest('.wait-note') ? getComputedStyle(e).outlineStyle : 'fora do aviso'; });
    linhas.push(`  foco por teclado (${tn}/${tema}): contorno ${contorno}`);
    await ctx.close();
  }
  // Folha de contato: todas as capturas numa página só, com o nome embaixo de cada uma.
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 } }); const folha = await ctx.newPage();
  const img = (f) => `<figure><img src="data:image/png;base64,${fs.readFileSync(path.join(OUT, f)).toString('base64')}"><figcaption>${f}</figcaption></figure>`;
  await folha.setContent(`<style>body{margin:16px;font:12px system-ui;background:#ddd;display:grid;grid-template-columns:repeat(4,1fr);gap:12px}figure{margin:0;background:#fff;padding:6px}img{width:100%;display:block}h1{grid-column:1/-1;font-size:16px;margin:0}</style><h1>Aranda, tela de entrada com o aviso da cópia à espera (R5-07b), commit ${commit}: ${feitas.length} capturas</h1>${feitas.map(img).join('')}`);
  await folha.screenshot({ path: path.join(OUT, 'aranda-entrada-folha-de-contato.png'), fullPage: true });
  await browser.close();
  assert.deepEqual(errs, [], 'sem erro no console');
  const rel = [`Aranda, tela de entrada com o aviso da cópia à espera. Commit ${commit}. Gerado por scripts/capturar-entrada.cjs.`, `${feitas.length} capturas, nenhuma com mensagem temporária; contraste mínimo exigido 4,5:1; alvo de toque mínimo 44 px; sem erro no console.`, ...linhas].join('\n');
  fs.writeFileSync(path.join(OUT, 'aranda-entrada-medicoes.txt'), rel + '\n'); console.log(rel);
})().catch((e) => { console.error('FALHOU:', e); process.exit(1); });
