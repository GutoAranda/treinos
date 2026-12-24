import test from 'node:test';
import assert from 'node:assert/strict';
import { aoSair, aoVivo } from './aovivo.js';

const alvo = (extra = {}) => { const f = {}; return { hidden: false, visibilityState: 'visible', ...extra, addEventListener: (n, fn) => (f[n] ||= new Set()).add(fn), removeEventListener: (n, fn) => f[n]?.delete(fn), dispara: (n) => [...(f[n] || [])].forEach((fn) => fn()), quantos: () => Object.values(f).reduce((s, x) => s + x.size, 0) }; };
const relogio = () => { let t = null; return { agenda: (fn, ms) => { t = { fn, ms }; return t; }, cancela: (x) => { if (x === t) t = null; }, ms: () => t?.ms ?? null, passa: async () => { const x = t; t = null; await x.fn(); } }; };
const monta = (o = {}) => { const doc = alvo(), canal = { ...alvo(), postMessage: () => { canal.recados = (canal.recados || 0) + 1; }, close() {} }, r = relogio(), n = { buscas: 0 }; const st = { conta: 'a', livre: true };
  const v = aoVivo({ sonda: async () => st.conta, buscar: async () => { n.buscas++; }, livre: () => st.livre, cada: 6000, doc, canal, agenda: r.agenda, cancela: r.cancela, ...o }); return { doc, canal, r, n, st, v }; };

test('busca só quando a conta mudou', async () => {
  const { r, n, st } = monta(); await r.passa(); assert.equal(n.buscas, 1); await r.passa(); await r.passa(); assert.equal(n.buscas, 1); st.conta = 'b'; await r.passa(); assert.equal(n.buscas, 2); assert.equal(r.ms(), 6000);
});
test('tela ocupada: a novidade espera e não se perde', async () => {
  const { r, n, st } = monta(); await r.passa(); st.conta = 'b'; st.livre = false; await r.passa(); assert.equal(n.buscas, 1); assert.equal(r.ms(), 6000); st.livre = true; await r.passa(); assert.equal(n.buscas, 2);
});
test('sem resposta, pergunta cada vez menos; voltou, o intervalo volta', async () => {
  const { r, n, st } = monta(); st.conta = null; const ms = []; for (let i = 0; i < 5; i++) { await r.passa(); ms.push(r.ms()); } assert.deepEqual(ms, [12000, 24000, 48000, 60000, 60000]); assert.equal(n.buscas, 0); st.conta = 'a'; await r.passa(); assert.equal(n.buscas, 1); assert.equal(r.ms(), 6000);
});
test('busca que falha é tentada de novo', async () => {
  let x = 0; const { r } = monta({ buscar: async () => { if (!x++) throw new Error('rede'); } }); await r.passa(); await r.passa(); assert.equal(x, 2);
});
test('escondido não pergunta; ao voltar pergunta logo', async () => {
  const { doc, r } = monta(); doc.hidden = true; doc.dispara('visibilitychange'); assert.equal(r.ms(), null); doc.hidden = false; doc.dispara('visibilitychange'); assert.equal(r.ms(), 300);
});
test('aviso de outro app: pergunta na hora, e avisar não leva dado', async () => {
  const { canal, n, v } = monta(); canal.dispara('message'); await new Promise((ok) => setImmediate(ok)); assert.equal(n.buscas, 1); v.avisar(); assert.equal(canal.recados, 1);
});
test('aviso durante uma busca não se perde', async () => {
  let solta; const { r, canal } = monta({ buscar: () => new Promise((ok) => { solta = ok; }) }); const p = r.passa(); await new Promise((ok) => setImmediate(ok)); canal.dispara('message'); solta(); await p; assert.equal(r.ms(), 300);
});
test('parar desliga tudo', () => { const { doc, canal, r, v } = monta(); v.parar(); assert.equal(doc.quantos() + canal.quantos(), 0); assert.equal(r.ms(), null); });
test('aoSair envia ao esconder e ao fechar, não ao voltar', () => {
  const doc = alvo(), win = alvo(); let n = 0; const para = aoSair(() => { n++; }, { doc, win }); doc.dispara('visibilitychange'); assert.equal(n, 0); doc.visibilityState = 'hidden'; doc.dispara('visibilitychange'); win.dispara('pagehide'); assert.equal(n, 2); para(); assert.equal(doc.quantos() + win.quantos(), 0);
});
