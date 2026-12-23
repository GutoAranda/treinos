// C9: duas abas do Aranda (duas réplicas em memória sobre o MESMO armazenamento do aparelho) não perdem dado uma da outra.
// No navegador, com duas abas de verdade: scripts/duas-abas.cjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apagarAceitos, createLocalDb, dropIdleCopies, memoryKv, retratoDaFila } from './local-db.js';
import { createFakeDb } from './fake-db.js';

const semRede = { from: () => { const q = new Proxy(() => q, { get: (_t, k) => (k === 'then' ? (ok) => ok({ data: null, error: { message: 'Failed to fetch' } }) : () => q) }); return q; } };
const nova = async (kv, remote = semRede, extra = {}) => { const l = createLocalDb({ kv, remote, userId: 'u1', ...extra }); await l.init(); return l; };
const poe = (l, text, id) => l.db.from('todos').insert({ ...(id ? { id } : {}), text, done: false });
const textos = async (l) => (await l.db.from('todos').select('*')).data.map((t) => t.text).sort();
const fila = async (kv) => (await kv.getMany(['u1:outbox']))[0].map((o) => `${o.type} ${o.row?.text ?? o.key.id}`).sort();

test('C9: cada aba grava só a diferença dela; a fila e as tabelas do aparelho guardam o que as duas fizeram', async () => {
  const kv = memoryKv(), a = await nova(kv), b = await nova(kv);
  await poe(a, 'da aba A'); await poe(b, 'da aba B'); await a.flush(); await b.flush();
  assert.deepEqual(await fila(kv), ['upsert da aba A', 'upsert da aba B']);
  assert.deepEqual(await textos(b), ['da aba A', 'da aba B'], 'quem gravou por último já viu o que a outra fez');
  assert.deepEqual(await textos(a), ['da aba A']); await a.refresh(); assert.deepEqual(await textos(a), ['da aba A', 'da aba B']);
  assert.equal(a.status().pending, 2, 'o aviso de saída conta a fila das duas');
  const c = await nova(kv); assert.deepEqual(await textos(c), ['da aba A', 'da aba B']); assert.equal(c.status().pending, 2);
});

test('C9: apagar e alterar em abas diferentes; a alteração numa não desfaz a outra', async () => {
  const kv = memoryKv(), a = await nova(kv); for (const i of [1, 2, 3]) await poe(a, `t${i}`, i); await a.flush();
  const b = await nova(kv);
  await a.db.from('todos').delete().eq('id', 1); await b.db.from('todos').update({ text: 't2 mudada' }).eq('id', 2); await a.flush(); await b.flush(); await a.refresh();
  assert.deepEqual(await textos(a), ['t2 mudada', 't3']); assert.deepEqual(await textos(b), ['t2 mudada', 't3']);
});

test('C9: linha única de preferências: depois do aviso, a segunda aba grava por cima da versão nova', async () => {
  const kv = memoryKv(); let b; const a = await nova(kv, semRede, { onStored: () => b?.refresh() }); b = await nova(kv, semRede, { onStored: () => a.refresh() });
  const muda = async (l, patch) => { const [r] = (await l.db.from('user_settings').select('*')).data; await l.db.from('user_settings').upsert({ data: { ...(r?.data ?? {}), ...patch } }, { onConflict: 'user_id' }); await l.flush(); await a.flush(); await b.flush(); };
  await muda(a, { x: 1 }); await muda(b, { y: 2 }); await muda(a, { z: 3 });
  assert.deepEqual((await kv.getMany(['u1:t:user_settings']))[0].map((r) => r.data), [{ x: 1, y: 2, z: 3 }]);
});

test('C9: a fila de duas abas é enviada uma vez, em ordem, e o que entra durante o envio não some', async () => {
  const kv = memoryKv(), srv = createFakeDb({}); let vez = Promise.resolve();
  const lock = (fn) => { const p = vez.then(fn); vez = p.catch(() => {}); return p; };
  const a = await nova(kv, srv, { lock }), b = await nova(kv, srv, { lock });
  await poe(a, 'v1', 7); await a.flush(); await b.refresh(); await b.db.from('todos').update({ text: 'v2' }).eq('id', 7); await b.flush();
  const envios = [a.sync(), b.sync()]; await poe(a, 'durante', 8); await Promise.all(envios); await a.sync(); await b.sync();
  assert.deepEqual(srv.tables.todos.map((t) => [t.id, t.text]).sort(), [[7, 'v2'], [8, 'durante']], 'a versão nova vale, mesmo com a aba A atrasada');
  assert.deepEqual(await fila(kv), []); assert.deepEqual([a.status().pending, b.status().pending], [0, 0]);
});

test('C9: a resposta da conta não passa por cima do que outra aba gravou enquanto ela vinha', async () => {
  const kv = memoryKv(), srv = createFakeDb({}); const b = await nova(kv); let feito = false;
  const lento = { from: (t) => { const q = srv.from(t); return t === 'todos' && !feito ? { ...q, select: () => { feito = true; const r = q.select('*'); const then = r.then; return Object.assign(r, { then: (ok, no) => poe(b, 'no meio').then(() => b.flush()).then(() => then(ok, no)) }); } } : q; } };
  const a = await nova(kv, lento); assert.equal(await a.sync(), false, 'a leitura é descartada'); assert.ok(feito);
  assert.deepEqual(await textos(a), ['no meio']); assert.deepEqual(await fila(kv), ['upsert no meio']);
});

test('C9: saída confirmada numa aba: a outra, com a memória cheia, não regrava a fila apagada', async () => {
  const kv = memoryKv(), a = await nova(kv), b = await nova(kv); await poe(b, 'por enviar'); await b.flush(); await a.refresh();
  assert.equal(a.status().pending, 1); await a.wipe(); b.close(); await b.flush(); await b.refresh();
  assert.deepEqual(await kv.keys(), []); assert.deepEqual(await textos(b), []); assert.equal(await b.sync(), false);
  assert.deepEqual(await kv.keys(), []);
});

test('C9: recusa por sessão encerrada (401) não tira nada da fila', async () => {
  const kv = memoryKv(), l = await nova(kv, { from: () => ({ upsert: async () => ({ data: null, status: 401, error: { code: '42501', message: 'new row violates row-level security policy' } }) }) });
  await poe(l, 'guardada'); await l.sync(); await l.flush(); assert.deepEqual(await fila(kv), ['upsert guardada']); assert.deepEqual(l.status().errors, []);
});

test('C9: fila de versão antiga (sem identificação do item) segue sendo enviada, uma vez, por duas abas', async () => {
  const kv = memoryKv(), srv = createFakeDb({}); const op = (id) => ({ table: 'todos', type: 'upsert', key: { id }, row: { id, user_id: 'u1', text: `antiga ${id}` } });
  await kv.setMany([['u1:t:todos', [op(1).row, op(2).row]], ['u1:outbox', [op(1), op(2)]], ['u1:meta', { pulledAt: 5, blocked: null, errors: [] }]]);
  const a = await nova(kv, srv), b = await nova(kv, srv); await poe(b, 'nova', 3); await b.flush(); await a.sync(); await b.sync();
  assert.deepEqual(srv.tables.todos.map((t) => t.text).sort(), ['antiga 1', 'antiga 2', 'nova']); assert.deepEqual(await fila(kv), []);
});

test('C9: aparelho sem espaço: a mudança segue na memória e entra na gravação seguinte', async () => {
  const base = memoryKv(); let cheio = true; const kv = { ...base, update: async (...x) => { if (cheio) throw new Error('QuotaExceededError'); return base.update(...x); } };
  const l = await nova(kv); const w = console.warn; console.warn = () => {}; await poe(l, 'um'); await l.flush(); console.warn = w;
  assert.equal(l.status().pending, 1); cheio = false; await poe(l, 'dois'); await l.flush(); assert.deepEqual(await fila(base), ['upsert dois', 'upsert um']);
});

test('C9: sessão encerrada por fora com a fila das duas abas: a cópia enxuta guarda as duas', async () => {
  const kv = memoryKv(), a = await nova(kv), b = await nova(kv); await poe(a, 'A'); await poe(b, 'B'); await a.flush(); await b.flush();
  await dropIdleCopies(kv, null, Date.now()); assert.deepEqual((await kv.keys()).sort(), ['u1:meta', 'u1:outbox']);
  assert.deepEqual(await textos(await nova(kv)), ['A', 'B']);
});

test('LEO-17: saída pelo botão: some só o que estava no aviso; o que outra aba guardou depois fica e volta na próxima entrada', async () => {
  const kv = memoryKv(), a = await nova(kv), b = await nova(kv); await poe(a, 'no aviso', 1); await a.flush();
  const visto = await retratoDaFila(kv, 'u1'); assert.equal(visto.size, 1);
  assert.equal(await apagarAceitos(memoryKv(), 'u1', visto), true, 'aparelho já limpo');
  await b.refresh(); await poe(b, 'depois do aviso', 2); await b.flush();
  assert.equal(await apagarAceitos(kv, 'u1', visto), false); await dropIdleCopies(kv, null, Date.now());
  assert.deepEqual((await kv.keys()).sort(), ['u1:meta', 'u1:outbox'], 'as tabelas saem; a fila fica');
  const volta = await nova(kv); assert.ok((await textos(volta)).includes('depois do aviso'));
  assert.equal(await apagarAceitos(kv, 'u1', await retratoDaFila(kv, 'u1')), true); assert.deepEqual(await kv.keys(), [], 'visto e aceito: some tudo');
});
test('LEO-17: custo de tarefa digitado (ou trocado) depois do aviso também fica; sem conseguir ler o retrato, nada se perde', async () => {
  const kv = memoryKv(), custo = (v, at) => ({ v, name: 'Tarefa fictícia', d: '2026-12-23', at });
  await kv.setMany([['u1:custos', { 7: custo(45, 1) }]]); const visto = await retratoDaFila(kv, 'u1');
  await kv.setMany([['u1:custos', { 7: custo(50, 2) }]]); assert.equal(await apagarAceitos(kv, 'u1', visto), false); assert.deepEqual(await kv.keys(), ['u1:custos']);
  assert.equal((await retratoDaFila({ getMany: async () => { throw new Error('não leu'); } }, 'u1')).size, 0); assert.equal(await apagarAceitos(kv, 'u1', null), false);
  await kv.setMany([['u1:custos', { 7: custo(45, 1) }]]); assert.equal(await apagarAceitos(kv, 'u1', visto), true); assert.deepEqual(await kv.keys(), []);
});
