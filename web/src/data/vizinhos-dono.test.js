// O que o Real e o Manga fazem com a réplica do Aranda (vizinhos.js) é o que o próprio Aranda faria (dropIdleCopies),
// menos numa coisa: fila vencida só o Aranda apaga. E a gravação de outra aba no meio da limpeza não se perde. Fictício.
import test from 'node:test';
import assert from 'node:assert/strict';
import { COPY_WAIT_DAYS, dropIdleCopies, memoryKv } from './local-db.js';
import { DIAS_DE_ESPERA, decidirAranda } from '../vizinhos.js';

const AGORA = Date.UTC(2026, 11, 23, 12), DIA = 864e5;
const item = { n: '1', table: 'todos', type: 'upsert', key: { id: 2 }, row: { id: 2, text: 'digitada agora' } };
const tudo = async (kv) => { const ks = (await kv.keys()).sort(); return Object.fromEntries((await kv.getMany(ks)).map((v, i) => [ks[i], v])); };
async function comoVizinho(kv) {
  const ks = await kv.keys(), vs = new Map((await kv.getMany(ks)).map((v, i) => [ks[i], v])), d = decidirAranda(ks, (k) => vs.get(k), AGORA);
  const fim = memoryKv(); await fim.setMany([...[...vs].filter(([k]) => !d.apagar.includes(k)), ...d.gravar]); return tudo(fim);
}

test('a réplica enxugada por um vizinho é igual à que o Aranda enxuga', async () => {
  assert.equal(DIAS_DE_ESPERA, COPY_WAIT_DAYS);
  for (const outbox of [undefined, [], [item], 'torta']) for (const custos of [undefined, {}, { 9: { v: 5, at: 1 } }]) for (const meta of [undefined, { pulledAt: 5, rev: 'x', blocked: 'schema' }, { wait: 1, at: AGORA - 5 * DIA }, { wait: 1, at: AGORA + DIA }]) for (const tabela of [undefined, [{ id: 1 }]]) {
    const partes = [['u-a:outbox', outbox], ['u-a:custos', custos], ['u-a:meta', meta], ['u-a:t:todos', tabela], ['u-b:t:todos', [{ id: 3 }]], ['fotos:u-a:indice', [1]]].filter(([, v]) => v !== undefined);
    const a = memoryKv(); await a.setMany(partes); const viz = await comoVizinho(a); await dropIdleCopies(a, null, AGORA);
    assert.deepEqual(viz, await tudo(a), JSON.stringify(partes));
  }
});

test('fila vencida: o vizinho deixa como está; quem apaga é o Aranda', async () => {
  const kv = memoryKv(); await kv.setMany([['u-a:outbox', [item]], ['u-a:meta', { wait: 1, at: AGORA - 31 * DIA }]]); const antes = await tudo(kv);
  assert.deepEqual(await comoVizinho(kv), antes); await dropIdleCopies(kv, null, AGORA); assert.deepEqual(await tudo(kv), {});
});

test('outra aba grava entre a leitura e a limpeza (dropIdleCopies): o item continua na fila', async () => {
  const kv = memoryKv(); await kv.setMany([['u-a:t:todos', [{ id: 1 }]], ['u-a:outbox', []], ['u-a:meta', { pulledAt: 1, rev: 'x' }]]);
  const lento = { ...kv, getMany: async (k) => { const v = await kv.getMany(k); await kv.setMany([['u-a:outbox', [item]]]); return v; } };
  assert.deepEqual(await dropIdleCopies(lento, null, AGORA), { dropped: [], kept: ['u-a'] });
  assert.deepEqual(await tudo(kv), { 'u-a:meta': { pulledAt: 0, blocked: null, errors: [], wait: 1, at: AGORA }, 'u-a:outbox': [item] });
});
