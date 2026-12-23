// A saída que enxuga os outros dois apps (item 17). ESTE TESTE É IGUAL NOS TRÊS REPOSITÓRIOS, como vizinhos.js.
// Dados fictícios. O IndexedDB de verdade e as três telas são conferidos em scripts/tres-apps.cjs, no Real.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { avisoDosVizinhos, decidirAranda, decidirCopia, enxugarVizinhos, ficaGuardado, filaNosVizinhos, sessaoGuardada } from './vizinhos.js';

// Assinatura de vizinhos.js. Mudou o arquivo: copie para os outros dois repositórios e troque esta linha nos três.
const ASSINATURA = 'e7d872706203854a';
const DIA = 864e5, AGORA = Date.UTC(2026, 11, 23, 12), SESSAO = 'sb-projeto-ficticio-auth-token';
/** localStorage de mentira. */
function aparelho(inicio = {}) {
  const m = new Map(Object.entries(inicio).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
  return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, tudo: () => Object.fromEntries(m) };
}
const REAL = { uid: 'u-a', pend: [], cfg: { income: [{ id: 'i', v: 3100 }] }, fixed: { items: [] }, months: { '2026-12': { entries: [{ id: 'e', v: 12.34 }] } }, ext: { todos: [{ id: 1 }] } };
const MANGA = { uid: 'u-a', pend: ['avisos'], base: { shop: { items: [] }, weights: { log: {} } }, wiped: [], profile: { age: 30 }, days: {}, weights: { '2026-12-01': 87.65 }, kit: {}, shop: { items: [{ id: 's1' }] } };
const rodar = (eu, ls) => enxugarVizinhos(eu, { ls, idb: undefined, agora: AGORA });

test('vizinhos.js é o mesmo arquivo nos três repositórios', () => {
  assert.equal(createHash('sha256').update(readFileSync(new URL('./vizinhos.js', import.meta.url))).digest('hex').slice(0, 16), ASSINATURA);
});

test('sem nada por enviar, a cópia dos vizinhos some; a de quem chama não é tocada', async () => {
  for (const eu of ['real', 'manga', 'aranda']) {
    const ls = aparelho({ 'real:v1': REAL, 'manga:v1': MANGA, 'real:of-visto': '{"u":1}' }); await rodar(eu, ls);
    assert.deepEqual(Object.keys(ls.tudo()), eu === 'real' ? ['real:v1', 'real:of-visto'] : eu === 'manga' ? ['manga:v1'] : [], eu);
  }
});

test('com fila, fica só o que falta enviar, com conta e data; a data não é renovada', async () => {
  const ls = aparelho({ 'real:v1': { ...REAL, pend: ['m-2026-12'] }, 'manga:v1': { ...MANGA, pend: ['shop', 'avisos'] }, 'real:of-visto': '1' });
  await rodar('aranda', ls); const um = ls.tudo();
  assert.deepEqual(JSON.parse(um['real:v1']), { uid: 'u-a', pend: ['m-2026-12'], wait: 1, at: AGORA, months: REAL.months });
  assert.deepEqual(JSON.parse(um['manga:v1']), { uid: 'u-a', pend: ['shop'], wait: 1, at: AGORA, days: {}, shop: MANGA.shop, base: { shop: { items: [] } }, wiped: [] });
  await enxugarVizinhos('aranda', { ls, idb: undefined, agora: AGORA + 10 * DIA });
  assert.deepEqual(ls.tudo(), um, 'dez dias depois, sair de novo não muda nada');
});

test('Manga: "apagar os meus dados" ainda não enviado (pendente sem conteúdo) fica', () => {
  const d = decidirCopia('manga', JSON.stringify({ ...MANGA, pend: ['profile', 'd-2026-12-01'], wiped: ['profile', 'd-2026-12-01'], profile: null }), AGORA);
  assert.deepEqual(JSON.parse(d.texto), { uid: 'u-a', pend: ['profile', 'd-2026-12-01'], wait: 1, at: AGORA, days: {}, base: {}, wiped: ['profile', 'd-2026-12-01'] });
});

test('na dúvida fica como está: texto ilegível, sem dono, documento desconhecido, fila vencida', () => {
  for (const app of ['real', 'manga']) {
    const vencida = { uid: 'u-a', pend: [app === 'real' ? 'cfg' : 'shop'], wait: 1, at: AGORA - 31 * DIA, cfg: {}, shop: {} };
    for (const t of ['{torto', 'null', '5', '[]', '{}', '{"pend":[]}', '{"uid":"","pend":[]}', '{"uid":"u-a"}', '{"uid":"u-a","pend":"cfg"}', '{"uid":"u-a","pend":["novidade"]}', '{"uid":"u-a","pend":["constructor"]}', '{"uid":"u-a","pend":[null]}', JSON.stringify(vencida)]) assert.deepEqual(decidirCopia(app, t, AGORA), { faz: 'fica' }, `${app}: ${t}`);
  }
});

test('fila de aba, marcas de saída, tema e o resto do aparelho não são tocados', async () => {
  const fixo = { 'real:pend:x': { uid: 'u-a', at: 1, pend: ['cfg'], docs: { cfg: {} } }, 'manga:pend:y': 'torto', 'real:saiu': '{"uid":"u-a","t":5}', 'manga:saiu': '{"uid":"u-a","t":5}', 'real.theme': 'dark', 'manga.theme': 'light', 'treinos.rest': 'x', 'treinos:u-a:pending': '[]', 'real:of-visto': '1' };
  const ls = aparelho({ ...fixo, 'real:v1': REAL, 'manga:v1': MANGA }), antes = aparelho(fixo).tudo();
  await rodar('aranda', ls); assert.deepEqual(ls.tudo(), antes, 'com fila de aba, real:of-visto também espera');
  const vazio = aparelho({ 'real.theme': 'dark' }); await rodar('manga', vazio); assert.deepEqual(vazio.tudo(), { 'real.theme': 'dark' }, 'nenhuma marca de saída é criada');
});

test('com a sessão guardada, ou sem poder olhar, nada é tocado; a sessão que volta no meio interrompe', async () => {
  const ls = aparelho({ [SESSAO]: '{}', 'real:v1': REAL, 'manga:v1': MANGA }), antes = ls.tudo(); await rodar('aranda', ls); assert.deepEqual(ls.tudo(), antes);
  assert.equal(sessaoGuardada(ls), true); assert.equal(sessaoGuardada(aparelho({ [`${SESSAO}-code-verifier`]: 'x' })), false); assert.equal(sessaoGuardada(null), null);
  assert.equal(sessaoGuardada({ get length() { throw new Error('bloqueado'); } }), null); await enxugarVizinhos('real', { ls: null, idb: undefined });
  const volta = aparelho({ 'real:v1': REAL, 'manga:v1': MANGA }), tira = volta.removeItem; volta.removeItem = (k) => { tira(k); volta.setItem(SESSAO, '{}'); };
  await rodar('aranda', volta); assert.ok(volta.getItem('manga:v1'), 'entraram de novo depois do Real: o Manga fica');
});

test('erro num vizinho não impede o outro, e sem espaço para regravar a cópia fica como estava', async () => {
  const ls = aparelho({ 'real:v1': { ...REAL, pend: ['cfg'] }, 'manga:v1': MANGA }), antes = ls.getItem('real:v1'); ls.setItem = () => { throw new Error('sem espaço'); };
  await rodar('aranda', ls); assert.equal(ls.getItem('real:v1'), antes); assert.equal(ls.getItem('manga:v1'), null);
});

test('Aranda: decide por conta; com fila de tarefas ou de custos só as tabelas saem; fotos ficam; vencida não perde a fila', () => {
  const item = { n: '1', table: 'todos', type: 'upsert', key: { id: 1 }, row: { id: 1 } };
  const kv = { 'a:t:todos': [1], 'a:outbox': [], 'a:meta': { pulledAt: 1 }, 'a:custos': {}, 'b:t:todos': [1], 'b:outbox': [item], 'b:meta': { pulledAt: 1, rev: 'x', blocked: 'schema' }, 'c:t:todos': [1], 'c:outbox': [], 'c:custos': { 9: { v: 5 } },
    'd:outbox': [item], 'd:meta': { wait: 1, at: AGORA - 40 * DIA }, 'e:t:todos': [1], 'e:outbox': 'torta', 'f:outbox': [item], 'f:meta': { wait: 1, at: AGORA - DIA }, 'fotos:a:indice': [1], 'fotos:a:f:1': 'x', solta: 1 };
  const marca = (at, blocked = null) => ({ pulledAt: 0, blocked, errors: [], wait: 1, at });
  assert.deepEqual(decidirAranda([...Object.keys(kv), 7], (k) => kv[k], AGORA), { apagar: ['a:t:todos', 'a:outbox', 'a:meta', 'a:custos', 'b:t:todos', 'c:t:todos', 'e:t:todos'], gravar: [['b:meta', marca(AGORA, 'schema')], ['c:meta', marca(AGORA)], ['e:meta', marca(AGORA)]] });
  assert.deepEqual(decidirAranda([], () => undefined, AGORA), { apagar: [], gravar: [] });
});

test('o aviso antes de sair: só fila desta conta, dentro do prazo, e nunca a de quem chama', async () => {
  const quem = (eu, o, conta = 'u-a') => filaNosVizinhos(eu, conta, { ls: aparelho(o), idb: undefined, agora: AGORA });
  const cheio = { 'real:v1': { ...REAL, pend: ['cfg'] }, 'manga:v1': { ...MANGA, pend: ['shop'] } };
  assert.deepEqual(await quem('aranda', cheio), ['Real', 'Manga']); assert.deepEqual(await quem('real', cheio), ['Manga']); assert.deepEqual(await quem('real', cheio, 'u-b'), []);
  assert.deepEqual(await quem('aranda', { 'real:v1': REAL, 'manga:v1': MANGA }), []);
  assert.deepEqual(await quem('manga', { 'real:pend:x': { uid: 'u-a', at: AGORA, pend: ['cfg'], docs: { cfg: {} } } }), ['Real']);
  assert.deepEqual(await quem('manga', { 'real:pend:x': { uid: 'u-a', at: AGORA - 31 * DIA, pend: ['cfg'], docs: { cfg: {} } } }), []);
  assert.deepEqual(await filaNosVizinhos('real', 'u-a', { ls: null, idb: undefined }), []);
  assert.equal(avisoDosVizinhos([]), '');
  assert.deepEqual([[], ['Real'], ['Real', 'Manga']].map(ficaGuardado), ['', 'O que falta enviar do Real fica guardado neste aparelho.', 'O que falta enviar do Real e do Manga fica guardado neste aparelho.']);
  assert.equal(avisoDosVizinhos(['Manga']), 'O Manga ainda tem alterações para enviar. Elas ficam neste aparelho até você entrar de novo.');
  assert.equal(avisoDosVizinhos(['Real', 'Manga']), 'O Real e o Manga ainda têm alterações para enviar. Elas ficam neste aparelho até você entrar de novo.');
});
