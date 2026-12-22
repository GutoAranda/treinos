import test from 'node:test';
import assert from 'node:assert/strict';
import { custosDoReal, custoDaTarefa, fraseDoCusto, lerCustos, reais } from './real.js';

// Tudo aqui é fictício: nomes, valores e ids.
const PLAN = { u: { p1: 'x' }, del: { p9: 'x' }, items: [
  { id: 'p1', src: 'aranda', ref: 101, name: '', d: '2026-12-23', v: 70, g: 'lazer' },
  { id: 'p2', src: 'aranda', ref: '102', d: '2026-12-24', v: 55.5, entry: 'e7' },
  { id: 'p3', src: 'aranda', ref: 103, d: '2026-12-24', v: 150, skip: true },
  { id: 'p4', src: 'manga', ref: '2026-12-28', name: 'Ida ao mercado', v: 260 },
  { id: 'p5', src: 'livre', name: 'Presente inventado', v: 80 },
  { id: 'p6', src: 'aranda', ref: 104, v: 0 },
] };
const FIXED = { items: [
  { id: 'f1', name: 'Conta fictícia', v: 120.9, task: { '2026-12': 201, '2026-11': 200 }, paid: { '2026-11': '2026-11-05' } },
  { id: 'f2', name: 'Sem tarefa', v: 40 },
] };

test('casa tarefa e custo pelo id: plano do Real com src "aranda" e ref igual ao id da tarefa', () => {
  const c = custosDoReal({ plan: PLAN, fixed: FIXED });
  assert.deepEqual(custoDaTarefa(c, { id: 101 }), { v: 70, estado: 'planejado' });
  assert.deepEqual(custoDaTarefa(c, { id: '101' }), { v: 70, estado: 'planejado' }, 'id em texto ou número dá no mesmo');
  assert.deepEqual(custoDaTarefa(c, { id: 102 }), { v: 55.5, estado: 'lancado' });
  assert.deepEqual(custoDaTarefa(c, { id: 103 }), { v: 150, estado: 'naogastei' });
  assert.equal(custoDaTarefa(c, { id: 999 }), null, 'tarefa sem custo fica como é hoje');
  assert.equal(custoDaTarefa(c, { id: 104 }), null, 'custo zero não aparece');
  assert.equal(custoDaTarefa(c, { id: '2026-12-28' }), null, 'item do Manga não é tarefa');
  assert.equal(custoDaTarefa(c, {}), null);
  assert.equal(custoDaTarefa(null, { id: 101 }), null);
});

test('tarefa "Pagar X" criada de uma fixa: valor da fixa, paga ou não naquele mês', () => {
  const c = custosDoReal({ plan: PLAN, fixed: FIXED });
  assert.deepEqual(custoDaTarefa(c, { id: 201 }), { v: 120.9, estado: 'planejado' });
  assert.deepEqual(custoDaTarefa(c, { id: 200 }), { v: 120.9, estado: 'pago' });
  assert.equal(c.size, 5);
});

test('documento ausente, vazio ou torto: lista vazia, sem erro', () => {
  for (const ruim of [undefined, {}, { plan: null }, { plan: 'x' }, { plan: { items: 'x' } }, { plan: { items: [null, 3, 'a', []] } }, { fixed: { items: [{ v: 10, task: [1, 2] }, { v: 10, task: 'x' }, { task: { '2026-12': 5 } }] } }]) assert.equal(custosDoReal(ruim).size, 0);
  const c = custosDoReal({ plan: { items: [
    { src: 'aranda', ref: 1, v: '70' }, { src: 'aranda', ref: 2, v: -5 }, { src: 'aranda', ref: 3, v: NaN }, { src: 'aranda', ref: 4, v: 1e12 },
    { src: 'aranda', ref: { a: 1 }, v: 10 }, { src: 'aranda', ref: '<img src=x>', v: 10 }, { src: 'aranda', v: 10 }, { src: 'aranda', ref: '__proto__', v: 10 },
    { src: 'aranda', ref: 7, v: 10.005 }, { src: 'aranda', ref: 7, v: 99 },
  ] }, fixed: { items: [{ v: 30, task: { 'mês': 8, '2026-13': 9, '2026-12': 7 } }] } });
  assert.deepEqual([...c.keys()].sort(), ['7', '__proto__']);
  assert.deepEqual(c.get('7'), { v: 10.01, estado: 'planejado' }, 'vale o primeiro; a fixa não troca o que o plano já disse');
});

test('valor em reais e frase por extenso', () => {
  assert.equal(reais(70), 'R$ 70,00');
  assert.equal(reais(1234.5), 'R$ 1.234,50');
  assert.equal(fraseDoCusto({ v: 70, estado: 'planejado' }), 'Custo planejado no Real: R$ 70,00.');
  assert.match(fraseDoCusto({ v: 70, estado: 'lancado' }), /já lançado/);
  assert.match(fraseDoCusto({ v: 70, estado: 'naogastei' }), /não houve gasto/);
  assert.match(fraseDoCusto({ v: 70, estado: 'pago' }), /paga/);
  assert.equal(fraseDoCusto(null), '');
  assert.equal(fraseDoCusto({ v: 1, estado: 'outro' }), '');
});

// Servidor de mentira: só o suficiente para a consulta de leitura.
const remoto = (resposta, visto = {}) => ({ from: (t) => { visto.tabela = t; const q = { select: (c) => { visto.colunas = c; return q; }, eq: (k, v) => { visto[k] = v; return q; }, in: (k, v) => { visto.ids = v; return typeof resposta === 'function' ? resposta() : Promise.resolve(resposta); } }; return q; } });

test('leitura do Real: só leitura, só os dois documentos, só da própria conta', async () => {
  const visto = {};
  const c = await lerCustos(remoto({ data: [{ id: 'plan', data: PLAN }, { id: 'fixed', data: FIXED }], error: null }, visto), 'u-ficticio');
  assert.deepEqual(visto, { tabela: 'real_docs', colunas: 'id,data', user_id: 'u-ficticio', ids: ['plan', 'fixed'] });
  assert.equal(c.get('101').v, 70);
  assert.equal(c.get('201').v, 120.9);
});

test('leitura do Real falhou ou a tabela não existe: devolve nulo, nunca lança', async () => {
  assert.equal(await lerCustos(remoto({ data: null, error: { code: 'PGRST205', message: 'tabela não existe' } }), 'u'), null);
  assert.equal(await lerCustos(remoto({ data: null, error: { code: '42P01' } }), 'u'), null);
  assert.equal(await lerCustos(remoto({ data: 'x', error: null }), 'u'), null);
  assert.equal(await lerCustos(remoto(() => Promise.reject(new TypeError('Failed to fetch'))), 'u'), null);
  assert.equal(await lerCustos(remoto(() => { throw new Error('quebrou'); }), 'u'), null);
  assert.equal(await lerCustos(null, 'u'), null);
  assert.equal(await lerCustos(remoto({ data: [], error: null }), null), null);
  assert.equal((await lerCustos(remoto({ data: [], error: null }), 'u')).size, 0, 'conta que nunca abriu o Real: lista vazia');
});
