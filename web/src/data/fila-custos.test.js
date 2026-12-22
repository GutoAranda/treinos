// L1: a fila de custos com o aparelho sem espaço, e o caminho inteiro até o plano do Real. É o código que o app usa. Dados fictícios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarCustos } from './fila-custos.js';
import { aplicarCustos, custosDoReal, tiradosDoPlano, vistosNoPlano } from './real.js';
import { memoryKv } from './local-db.js';

const T0 = 1_800_000_000_000, TAREFA = { id: 103, text: 'Cinema', date: '2026-12-23' };
/** Um Aranda de teste: `m.plan` é o documento do Real; `m.cheio` faz a gravação no aparelho falhar; `m.perde`: a conta grava e a resposta se perde; `m.rede` liga a rede. */
function monta(m = {}, kv = memoryKv()) {
  Object.assign(m, { plan: null, cheio: false, rede: true, agora: T0, envios: 0, ...m }); let n = 0;
  const c = criarCustos({ kv: { ...kv, update: (...x) => (m.cheio ? Promise.reject(new Error('QuotaExceededError')) : kv.update(...x)) }, agora: () => m.agora, podeEnviar: () => m.rede,
    ler: async () => (m.rede ? { custos: custosDoReal({ plan: m.plan }), doPlano: vistosNoPlano(m.plan), tirados: tiradosDoPlano(m.plan) } : null),
    enviar: async (_u, lote) => { if (!m.rede) return { ok: false, motivo: 'rede' }; m.envios++; m.plan = aplicarCustos(m.plan, lote, m.agora, () => `n${++n}`).doc; return m.perde ? { ok: false, motivo: 'rede' } : { ok: true }; } });
  return { c, m, kv, custo: () => c.visao().get('103')?.v ?? null, noReal: () => (m.plan?.items ?? []).map((x) => x.v), noAparelho: async () => Object.values((await kv.getMany(['u1:custos']))[0] ?? {}).map((p) => p.v) };
}
const respira = () => new Promise((r) => setTimeout(r, 5));

test('L1: aparelho sem espaço, com rede: o custo de R$ 45 chega ao plano do Real e sai da fila', async () => {
  const a = monta({ cheio: true }); await a.c.carregar('u1'); await a.c.definir(TAREFA, 45); await respira();
  assert.deepEqual([a.noReal(), a.custo(), a.c.naFila(), a.m.envios], [[45], 45, 0, 1]);
});

test('L1: aparelho sem espaço e sem rede: o custo segue na tela e conta no aviso de saída, mesmo depois de reler o aparelho', async () => {
  const a = monta({ cheio: true, rede: false }); await a.c.carregar('u1'); await a.c.definir(TAREFA, 45); await respira();
  await a.c.reler(); await a.c.carregar('u1'); assert.deepEqual([a.custo(), a.c.naFila(), a.noReal()], [45, 1, []]);
  a.m.cheio = false; await a.c.carregar('u1'); assert.deepEqual([a.c.naFila(), await a.noAparelho()], [1, [45]], 'o espaço voltou: agora está no aparelho');
  a.m.rede = true; await a.c.carregar('u1'); assert.deepEqual([a.noReal(), a.c.naFila(), await a.noAparelho()], [[45], 0, []]);
});

test('L1: sem espaço, a última escolha vale (trocar, apagar) e não apaga o que outra aba guardou', async () => {
  const kv = memoryKv(), a = monta({ rede: false }, kv), b = monta({ rede: false }, kv); await a.c.carregar('u1'); await b.c.carregar('u1');
  a.m.cheio = true; await a.c.definir(TAREFA, 45); await a.c.definir(TAREFA, 50); await b.c.definir({ ...TAREFA, id: 104 }, 7);
  await a.c.reler(); assert.deepEqual([a.custo(), a.c.naFila()], [50, 2]);
  await a.c.esquecer(TAREFA); await a.c.reler(); assert.deepEqual([a.custo(), a.c.naFila()], [null, 1]);
  await a.c.definir(TAREFA, 60); a.m.cheio = false; await a.c.carregar('u1'); assert.deepEqual((await a.noAparelho()).sort(), [60, 7]);
});

test('L1: trocar de conta com o aparelho sem espaço não leva o custo de uma conta para a outra', async () => {
  const a = monta({ cheio: true, rede: false }); await a.c.carregar('u1'); await a.c.definir(TAREFA, 45); await a.c.carregar('u2');
  assert.deepEqual([a.custo(), a.c.naFila()], [null, 0]); a.m.cheio = false; await a.c.carregar('u2'); assert.deepEqual(await a.kv.keys(), []);
});

test('L2 pelo caminho inteiro: digitado às 10h sem rede, mudado para 60 no Real às 12h, enviado às 14h: a tela e o plano ficam em 60', async () => {
  const it = (v, u) => ({ items: [{ id: 'p1', src: 'aranda', ref: 103, name: 'Cinema', d: '2026-12-23', v, u }], u });
  const a = monta({ plan: it(30, T0 - 1) }); await a.c.carregar('u1'); a.m.rede = false; await a.c.definir(TAREFA, 45); assert.equal(a.custo(), 45);
  a.m.plan = it(60, T0 + 72e5); a.m.agora = T0 + 144e5; a.m.rede = true; await a.c.carregar('u1');
  assert.deepEqual([a.noReal(), a.custo(), a.c.naFila()], [[60], 60, 0]);
  await a.c.definir(TAREFA, 70); await respira(); assert.deepEqual([a.noReal(), a.custo()], [[70], 70], 'mudar de novo, agora vendo os 60, vale');
});

/** O dono tira o custo no Real: o item sai e fica a marca (stampDoc). */
const tira = (a, t) => { a.m.plan = { items: [], del: { 'ar-103': t }, u: t }; a.m.agora = t + 36e5; };

test('F6-L2 caso 1: a conta grava 45, a resposta se perde, o dono tira o custo no Real: o reenvio não traz de volta', async () => {
  const a = monta({ perde: true }); await a.c.carregar('u1'); a.m.plan = null; await a.c.definir(TAREFA, 45); await respira(); assert.deepEqual([a.noReal(), a.c.naFila()], [[45], 1]);
  tira(a, T0 + 36e5); a.m.perde = false; await a.c.carregar('u1'); assert.deepEqual([a.noReal(), a.c.naFila(), a.custo()], [[], 0, null]);
  a.m.agora = T0 + 60; await a.c.definir(TAREFA, 70); await respira(); assert.deepEqual([a.noReal(), a.custo()], [[70], 70], 'digitar de novo vale, mesmo com o relógio deste aparelho atrasado');
});
test('F6-L2 caso 2: lido sem o item, digitado sem rede, posto e tirado no Real depois: não volta', async () => {
  const a = monta({}); await a.c.carregar('u1'); a.m.rede = false; await a.c.definir(TAREFA, 45); assert.equal(a.custo(), 45);
  tira(a, T0 + 72e5); a.m.rede = true; await a.c.carregar('u1'); assert.deepEqual([a.noReal(), a.c.naFila(), a.custo()], [[], 0, null]);
});
test('F6-L2, o contrário: a conta grava 45, a resposta se perde e a pessoa apaga aqui: o custo sai do Real', async () => {
  const a = monta({ perde: true }); await a.c.carregar('u1'); await a.c.definir(TAREFA, 45); await respira(); a.m.rede = false; await a.c.definir(TAREFA, null); assert.equal(a.custo(), null);
  a.m.rede = true; a.m.perde = false; await a.c.carregar('u1'); assert.deepEqual([a.noReal(), a.c.naFila(), a.custo()], [[], 0, null]);
});
