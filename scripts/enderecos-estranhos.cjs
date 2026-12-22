// Endereço estranho (link ou favorito malformado) não derruba a tela do Aranda. Conta FICTÍCIA, Supabase de mentira.
// Uso: build com projeto fictício (ver servidor-de-mentira.cjs), npx vite preview web --outDir <pasta> --port 4933 &
//   node scripts/enderecos-estranhos.cjs 4933
// O Aranda escolhe a tela por comparação de texto (if/else em App.jsx), não por mapa: nome interno de objeto
// (#/constructor, #/__proto__, #/valueOf, #/toString) cai na tela inicial (Hoje). Este roteiro trava isso e confere os
// endereços de segundo nível (#/saude/constructor, #/biblioteca/%...): a tela pode dizer "não encontrado", mas o app
// continua de pé (barra de navegação presente), sem erro de página e sem "[object Object]".
const { chromium } = require('playwright');
const assert = require('assert');
const { servidor, dadosFicticios, entrarComo } = require('./servidor-de-mentira.cjs');
const SITE = `http://localhost:${process.argv[2] || 4933}/`;
const RAIZ = ['#/constructor', '#/__proto__', '#/valueOf', '#/toString', '#constructor', '#__proto__', '#/hasOwnProperty', '#/nao-existe', '#/%', '#%E0%A4%A'];
const FUNDO = ['#/saude/constructor', '#/saude/__proto__', '#/rotinas/constructor', '#/rotinas/importar/__proto__', '#/historico/toString', '#/historico/valueOf/editar', '#/exercicios/constructor', '#/biblioteca/constructor', '#/biblioteca/__proto__', '#/biblioteca/%', '#/biblioteca/%E0%A4%A', '#/ajustes/constructor', '#/treino/__proto__'];
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
  await ctx.route('**/*', servidor({ 'u-a': dadosFicticios('u-a') }, {})); await entrarComo(ctx, 'u-a');
  const page = await ctx.newPage(); const erros = []; page.on('pageerror', (e) => erros.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) erros.push(m.text()); });
  const estado = () => page.evaluate(() => ({ nav: !!document.querySelector('nav.nav'), aba: document.querySelector('nav.nav a[aria-current=page]')?.getAttribute('href') ?? null, texto: document.querySelector('#app-main, main')?.innerText ?? document.body.innerText }));
  await page.goto(SITE); await page.waitForSelector('nav.nav'); await page.waitForTimeout(1200);
  const inicio = await estado(); assert.equal(inicio.aba, '#/', `a tela inicial marca a aba Hoje (veio ${inicio.aba})`);
  let n = 0;
  for (const [lista, raiz] of [[RAIZ, true], [FUNDO, false]]) for (const h of lista) {
    // de dois jeitos: abrindo o app já nesse endereço e mudando o endereço com o app aberto
    for (const como of ['abrir', 'mudar']) {
      if (como === 'abrir') { await page.goto(`${SITE}manifest.webmanifest`); await page.goto(SITE + h); } else { await page.goto(`${SITE}#/agenda`); await page.waitForSelector('nav.nav'); await page.evaluate((x) => { location.hash = x; }, h); }
      await page.waitForSelector('nav.nav', { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(500);
      const e = await estado();
      assert.ok(e.nav, `${como} ${h}: o app saiu do ar (tela em branco)`);
      assert.equal(/\[object |function \w*\(|=>/.test(e.texto), false, `${como} ${h}: a tela mostra código: ${e.texto.slice(0, 80)}`);
      assert.deepEqual(erros, [], `${como} ${h}: sem erro de página: ${erros.join(' // ').slice(0, 600)}`);
      if (raiz) assert.equal(e.aba, '#/', `${como} ${h}: cai na tela inicial (aba marcada: ${e.aba})`);
    }
    console.log(`ok ${++n}. ${h}: ${raiz ? 'cai na tela inicial (Hoje)' : 'o app continua de pé'}, abrindo direto e mudando com o app aberto, sem erro`);
  }
  await browser.close(); console.log(`\n${n} endereços conferidos.`);
})().catch((e) => { console.error('FALHOU', e); process.exit(1); });
