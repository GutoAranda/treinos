// Custo planejado digitado na tarefa (ordem C6; contrato R5 no INTEGRACAO.md do Real). Dados fictícios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { aplicarCustos, campoDeCusto, comFila, custosDoReal, enviarCustos, horaDoPedido, idDoCusto, lerCustosComOrigem, lerReais, limparFila } from './real.js';
import { dropIdleCopies, memoryKv, waitingCopies } from './local-db.js';

const T0 = 1_800_000_000_000;
const pedido = (v, extra = {}) => ({ v, name: 'Cinema', d: '2026-12-23', at: T0, ...extra }); // `at`: a hora em que a pessoa digitou
const ids = () => { let n = 0; return () => `novo${++n}`; };

test('lerReais: o que a pessoa digita vira reais com duas casas; vazio e zero são "sem custo"', () => {
  const casos = [['25', 25], ['25,5', 25.5], ['25,50', 25.5], ['25.50', 25.5], ['1.234,56', 1234.56], ['R$ 70', 70], [' 12 ', 12], ['0,01', 0.01], ['9999999,99', 9999999.99], ['0,1', 0.1], ['1.000', 1000]];
  for (const [txt, v] of casos) assert.deepEqual(lerReais(txt), { v, erro: '' }, txt);
  for (const txt of ['', '   ', '0', '0,00', null, undefined]) assert.deepEqual(lerReais(txt), { v: null, erro: '' }, String(txt));
});

test('lerReais: entrada hostil é recusada com aviso, nunca vira número', () => {
  for (const txt of ['abc', '-5', '1e5', '12,345', '1,2,3', '1..2', '<b>5</b>', '5 reais', 'NaN', 'Infinity', '10000000', '99999999999999999999', '0x10', '१२', '1.23.456', ',5', '5,']) {
    const r = lerReais(txt); assert.equal(r.v, null, txt); assert.ok(r.erro, `${txt}: precisa de aviso`);
  }
  assert.equal(lerReais({}).v, null); assert.equal(lerReais([7]).v, 7); // lista de um número vira o texto "7"
});

test('lerReais e campoDeCusto: ida e volta sem perder centavo', () => {
  for (let c = 1; c <= 30000; c += 7) { const v = c / 100; assert.equal(lerReais(campoDeCusto(v)).v, Math.round(v * 100) / 100, String(v)); }
  assert.equal(campoDeCusto(25), '25'); assert.equal(campoDeCusto(25.5), '25,50'); assert.equal(campoDeCusto(null), ''); assert.equal(campoDeCusto(-3), '');
});

test('aplicarCustos: tarefa sem item ganha um item no formato do contrato (R1), e só ele', () => {
  const doc = { items: [{ id: 'p9', src: 'livre', name: 'Outro', d: '2026-12-22', v: 10, g: 'lazer', u: 5 }], u: 5, fu: { x: 1 } };
  const antes = structuredClone(doc);
  const r = aplicarCustos(doc, { 103: pedido(45.5) }, T0, ids());
  assert.deepEqual(doc, antes, 'não altera o documento recebido');
  assert.equal(r.mudou, true);
  assert.deepEqual(r.doc, { items: [antes.items[0], { id: 'ar-103', src: 'aranda', ref: 103, name: 'Cinema', d: '2026-12-23', v: 45.5, u: T0 }], u: T0, fu: { x: 1 } });
});

test('aplicarCustos: o Real já tem o item da tarefa: muda só o valor do MESMO item; nunca cria outro', () => {
  const doc = { items: [{ id: 'p1', src: 'aranda', ref: 101, name: 'Cinema com a turma', d: '2026-12-22', v: 70, g: 'lazer', u: T0 + 50 }], u: T0 + 50 };
  const r = aplicarCustos(doc, { 101: pedido(80, { name: 'outro nome', d: '2027-01-01', at: T0 + 50 }) }, T0, ids());
  assert.deepEqual(r.doc.items, [{ id: 'p1', src: 'aranda', ref: 101, name: 'Cinema com a turma', d: '2026-12-22', v: 80, g: 'lazer', u: T0 + 51 }], 'grupo, nome e data ficam; o carimbo passa o anterior mesmo com relógio atrasado');
  assert.equal(r.doc.u, T0 + 51);
  // mesmo valor: nada muda, nada é gravado
  assert.deepEqual(aplicarCustos(doc, { 101: pedido(70) }, T0, ids()), { doc, mudou: false });
  // ref como texto no Real e número no Aranda é a mesma tarefa
  const txt = { items: [{ ...doc.items[0], ref: '101' }] };
  assert.equal(aplicarCustos(txt, { 101: pedido(80) }, T0, ids()).doc.items.length, 1);
  // aplicar duas vezes o mesmo pedido não duplica
  const um = aplicarCustos({ items: [] }, { 7: pedido(5) }, T0, ids()).doc;
  assert.deepEqual(aplicarCustos(um, { 7: pedido(5) }, T0 + 1, ids()), { doc: um, mudou: false });
});

test('aplicarCustos: apagar o custo tira o item e deixa a marca de exclusão', () => {
  const doc = { items: [{ id: 'p2', src: 'aranda', ref: 102, name: '', d: '2026-12-22', v: 55, u: T0 + 9 }, { id: 'p6', src: 'manga', ref: '2026-12-23', name: 'Ida ao mercado', d: '2026-12-23', v: 260 }], del: { velho: 3 }, u: 4 };
  const r = aplicarCustos(doc, { 102: pedido(null, { at: T0 + 9 }) }, T0, ids());
  assert.deepEqual(r.doc, { items: [doc.items[1]], del: { velho: 3, p2: T0 + 10 }, u: T0 });
  // apagar o que não existe: nada muda
  assert.equal(aplicarCustos(doc, { 999: pedido(null) }, T0, ids()).mudou, false);
});

test('aplicarCustos: custo já lançado ou "não gastei" não é tocado, nem ganha irmão', () => {
  const doc = { items: [{ id: 'p4', src: 'aranda', ref: 106, name: '', d: '2026-12-22', v: 89.9, entry: 'e1' }, { id: 'p5', src: 'aranda', ref: 107, name: '', d: '2026-12-22', v: 20, skip: true }] };
  for (const v of [50, null]) assert.deepEqual(aplicarCustos(doc, { 106: pedido(v), 107: pedido(v) }, T0, ids()), { doc, mudou: false });
});

test('aplicarCustos: item de outra origem com o mesmo ref não é confundido com a tarefa', () => {
  const doc = { items: [{ id: 'x', src: 'livre', ref: 103, name: 'solto', d: '2026-12-22', v: 9 }] };
  const r = aplicarCustos(doc, { 103: pedido(null) }, T0, ids());
  assert.equal(r.mudou, false);
  assert.equal(aplicarCustos(doc, { 103: pedido(4) }, T0, ids()).doc.items.length, 2);
});

test('aplicarCustos: documento torto não é reescrito; fila torta é ignorada', () => {
  for (const doc of [7, 'x', [], { items: 'não é lista' }, { items: [], del: [] }]) assert.deepEqual(aplicarCustos(doc, { 1: pedido(5) }, T0, ids()), { torto: true });
  // itens estranhos dentro da lista ficam onde estão
  const doc = { items: [null, 7, { src: 'aranda', ref: 1, id: '<b>', v: 3, d: '2026-12-22' }] };
  assert.deepEqual(aplicarCustos(doc, { 1: pedido(5) }, T0, ids()), { doc, mudou: false }, 'item da tarefa com id fora do formato: não mexe e não cria outro');
  const hostil = { ...JSON.parse(`{"__proto__":${JSON.stringify(pedido(5))},"constructor":${JSON.stringify(pedido(5))},"toString":${JSON.stringify(pedido(5))}}`), '<img>': pedido(5), 1: 'x', 2: { v: -1, at: 1 }, 3: { v: 5 }, 4: { v: '5', at: 1 }, 5: { v: Infinity, at: 1 }, 6: pedido(5, { d: '2026-02-30' }), 7: pedido(5, { name: 7 }) };
  assert.deepEqual(Object.keys(limparFila(JSON.parse(`{"__proto__":${JSON.stringify(pedido(5))},"constructor":${JSON.stringify(pedido(5))},"8":${JSON.stringify(pedido(5))}}`))), ['8'], 'nome interno do JavaScript não vira chave');
  assert.deepEqual(Object.keys(limparFila(hostil)), ['6', '7']);
  const r = aplicarCustos({ items: [] }, hostil, T0, ids());
  assert.deepEqual(r.doc.items, [{ id: 'ar-7', src: 'aranda', ref: 7, name: '', d: '2026-12-23', v: 5, u: T0 }], 'data impossível não cria item; nome que não é texto vira vazio');
  for (const f of [null, 7, 'x', []]) assert.deepEqual(limparFila(f), {});
});

test('aplicarCustos: nome com HTML segue como texto puro e cortado em 200 (quem mostra é que escapa)', () => {
  const r = aplicarCustos(null, { 9: pedido(5, { name: `<img src=x onerror=alert(1)>${'a'.repeat(300)}` }) }, T0, ids());
  assert.equal(r.doc.items[0].name.length, 200);
});

test('invariante: os centavos do plano batem com a fila, e nada fora dela muda de valor', () => {
  const outros = Array.from({ length: 40 }, (_, i) => ({ id: `o${i}`, src: i % 2 ? 'livre' : 'manga', ref: i % 2 ? undefined : '2026-12-23', name: 'x', d: '2026-12-22', v: (i * 37 + 1) / 100 }));
  const fila = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [1000 + i, pedido((i * 13 + 10) / 100)]));
  const cent = (l) => l.reduce((a, x) => a + Math.round(x.v * 100), 0);
  const r = aplicarCustos({ items: outros }, fila, T0, ids());
  assert.equal(cent(r.doc.items), cent(outros) + cent(Object.values(fila)));
  assert.deepEqual(r.doc.items.slice(0, 40), outros);
  // apagar tudo devolve o plano ao que era, com 60 marcas de exclusão
  const volta = aplicarCustos(r.doc, Object.fromEntries(Object.keys(fila).map((k) => [k, pedido(null)])), T0 + 1, ids());
  assert.deepEqual(volta.doc.items, outros); assert.equal(Object.keys(volta.doc.del).length, 60);
  // e o que a tela lê de volta é o que foi digitado
  const lidos = custosDoReal({ plan: r.doc });
  for (const [k, p] of Object.entries(fila)) assert.deepEqual(lidos.get(k), { v: p.v, estado: 'planejado' });
});

/* L2: pedido feito às 10h sem rede, mudança no Real às 12h, envio às 14h. Vale o que foi mexido por último. */
const DEZ = T0, MEIODIA = T0 + 2 * 36e5, CATORZE = T0 + 4 * 36e5, NOVE = T0 - 36e5;
const noPlano = (v, u, x = {}) => ({ id: 'p1', src: 'aranda', ref: 101, name: 'Cinema', d: '2026-12-23', v, u, ...x });
const viu = { at: DEZ, item: 'p1', era: 30 };

test('L2 caso 1: pedido de 45, depois o Real mudou para 60: fica 60, e nada é gravado', () => {
  const doc = { items: [noPlano(60, MEIODIA)], u: MEIODIA };
  for (const p of [pedido(45, viu), pedido(45, { at: DEZ })]) assert.deepEqual(aplicarCustos(doc, { 101: p }, CATORZE, ids()), { doc, mudou: false });
});

test('L2 caso 2: pedido de 45, depois o custo foi tirado no Real: continua fora', () => {
  const doc = { items: [], del: { p1: MEIODIA }, u: MEIODIA };
  assert.deepEqual(aplicarCustos(doc, { 101: pedido(45, viu) }, CATORZE, ids()), { doc, mudou: false });
  // tirado no Real às 9h e digitado aqui às 10h: o último a mexer foi a pessoa, aqui
  assert.deepEqual(aplicarCustos({ items: [], del: { p1: NOVE } }, { 101: pedido(45, viu) }, CATORZE, ids()).doc.items.map((x) => [x.v, x.u]), [[45, DEZ]]);
});

test('L2 caso 3: pedido de apagar, depois o Real mudou para 60: fica 60', () => {
  const doc = { items: [noPlano(60, MEIODIA)], u: MEIODIA };
  assert.deepEqual(aplicarCustos(doc, { 101: pedido(null, viu) }, CATORZE, ids()), { doc, mudou: false });
});

test('L2: o Real mudou ANTES do pedido: vale o pedido, com a hora em que foi digitado e não a do envio', () => {
  const doc = { items: [noPlano(60, NOVE)], u: NOVE };
  const r = aplicarCustos(doc, { 101: pedido(45, viu) }, CATORZE, ids()).doc; assert.deepEqual([r.items[0].v, r.items[0].u, r.u], [45, DEZ, CATORZE]);
  assert.deepEqual(aplicarCustos(doc, { 101: pedido(null, viu) }, CATORZE, ids()).doc.del, { p1: DEZ });
});

test('L2: o Real só acertou nome, dia ou grupo depois (o valor é o que a pessoa via): o custo digitado não se perde', () => {
  const doc = { items: [noPlano(30, MEIODIA, { d: '2026-12-24', g: 'lazer' })], u: MEIODIA };
  assert.deepEqual(aplicarCustos(doc, { 101: pedido(45, viu) }, CATORZE, ids()).doc.items, [{ ...doc.items[0], v: 45, u: MEIODIA + 1 }]);
  assert.deepEqual(aplicarCustos(doc, { 101: pedido(null, viu) }, CATORZE, ids()).doc.items, []);
  // o Real zerou o valor: também é uma mudança de valor
  assert.equal(aplicarCustos({ items: [noPlano(0, MEIODIA)] }, { 101: pedido(45, viu) }, CATORZE, ids()).mudou, false);
});

test('L2: relógio deste aparelho atrasado: o pedido fica sempre depois do que a pessoa via e do pedido anterior', () => {
  assert.equal(horaDoPedido(DEZ), DEZ); assert.equal(horaDoPedido(DEZ, MEIODIA), MEIODIA + 1); assert.equal(horaDoPedido(DEZ, NOVE, DEZ), DEZ + 1); assert.equal(horaDoPedido(DEZ, undefined, 'x'), DEZ);
  const doc = { items: [noPlano(60, MEIODIA)] }, p = pedido(45, { at: horaDoPedido(DEZ, MEIODIA), item: 'p1', era: 60 });
  assert.equal(aplicarCustos(doc, { 101: p }, DEZ, ids()).doc.items[0].v, 45);
});

test('L2: o pedido leva o item e o valor que a pessoa via; campo torto na fila é ignorado, sem perder o pedido', async () => {
  const c = conta([{ user_id: 'u1', id: 'plan', data: { items: [noPlano(30, NOVE), { id: 'p2', src: 'aranda', ref: 102, v: 5 }] }, updated_at: 'a' }]);
  c.remote.from = ((from) => (t) => { const a = from(t); a.in = () => ({ then: (ok) => ok({ data: c.linhas, error: null }) }); return a; })(c.remote.from);
  assert.deepEqual([...(await lerCustosComOrigem(c.remote, 'u1')).doPlano], [['101', { item: 'p1', era: 30, u: NOVE }], ['102', { item: 'p2', era: 5, u: 0 }]]);
  assert.deepEqual(limparFila({ 1: pedido(5, { item: 'p1', era: 30 }) })[1], pedido(5, { item: 'p1', era: 30 }));
  for (const x of [{ item: '<b>', era: -1 }, { item: 7, era: '30' }, { item: null, era: Infinity }]) assert.deepEqual(limparFila({ 1: pedido(5, x) })[1], pedido(5));
});

test('comFila: o que a pessoa digitou aparece por cima; conta do Real, lançado e "não gastei" não mudam', () => {
  const plan = { items: [{ src: 'aranda', ref: 1, v: 10 }, { src: 'aranda', ref: 2, v: 20, entry: 'e' }, { src: 'aranda', ref: 3, v: 30 }] };
  const custos = custosDoReal({ plan, fixed: { items: [{ v: 99, task: { '2026-12': 4 } }] } }), doPlano = new Set(custosDoReal({ plan }).keys());
  const v = comFila(custos, { 1: pedido(15), 2: pedido(1), 3: pedido(null), 4: pedido(1), 5: pedido(7) }, doPlano);
  assert.deepEqual([...v], [['1', { v: 15, de: 'plan', estado: 'planejado', espera: true }], ['2', { v: 20, de: 'plan', estado: 'lancado' }], ['4', { v: 99, de: 'fixed', estado: 'planejado' }], ['5', { v: 7, de: 'plan', estado: 'planejado', espera: true }]]);
  assert.deepEqual([...comFila(custos, {}, doPlano)].map(([k, c]) => [k, c.de]), [['1', 'plan'], ['2', 'plan'], ['3', 'plan'], ['4', 'fixed']]);
  assert.equal(comFila(null, null).size, 0);
});

/** real_docs de mentira com a conferência de updated_at, como o banco. `ops` registra o que foi pedido. */
function conta(linhas, { falha = null, intruso = null } = {}) {
  const ops = [];
  const remote = { from(tabela) {
    assert.equal(tabela, 'real_docs');
    const q = { op: 'select', f: {}, corpo: null };
    const api = {
      select() { if (q.op === 'select') q.op = 'select'; return api; }, insert(c) { q.op = 'insert'; q.corpo = c; return api; }, update(c) { q.op = 'update'; q.corpo = c; return api; },
      eq(k, v) { q.f[k] = v; return api; }, maybeSingle() { return api; },
      then(ok, nao) { return Promise.resolve().then(() => {
        ops.push(q.op);
        if (falha?.[q.op] === 'lanca') throw new Error('fetch failed');
        if (falha?.[q.op]) return { data: null, error: falha[q.op] };
        const casa = (l) => Object.entries(q.f).every(([k, v]) => l[k] === v);
        if (q.op === 'select') { const r = { data: structuredClone(linhas.find(casa) ?? null), error: null }; if (intruso) { intruso(linhas); intruso = null; } return r; }
        if (q.op === 'insert') { if (linhas.some((l) => l.id === q.corpo.id && l.user_id === q.corpo.user_id)) return { data: null, error: { code: '23505' } }; linhas.push(structuredClone(q.corpo)); return { data: null, error: null }; }
        const alvo = linhas.filter(casa); alvo.forEach((l) => Object.assign(l, structuredClone(q.corpo))); return { data: alvo.map((l) => ({ id: l.id })), error: null };
      }).then(ok, nao); },
    };
    return api;
  } };
  return { remote, ops, linhas };
}
const opc = () => ({ agora: () => T0, novoId: ids() });

test('enviarCustos: Real nunca aberto (sem documento): cria o plano com o item', async () => {
  const c = conta([]);
  assert.deepEqual(await enviarCustos(c.remote, 'u1', { 103: pedido(45) }, opc()), { ok: true });
  assert.deepEqual(c.linhas, [{ user_id: 'u1', id: 'plan', data: { items: [{ id: 'ar-103', src: 'aranda', ref: 103, name: 'Cinema', d: '2026-12-23', v: 45, u: T0 }], u: T0 }, updated_at: new Date(T0).toISOString() }]);
});

test('enviarCustos: grava só o plano da própria conta e confere updated_at', async () => {
  const c = conta([{ user_id: 'u2', id: 'plan', data: { items: [] }, updated_at: 'a' }, { user_id: 'u1', id: 'fixed', data: { items: [] }, updated_at: 'a' }, { user_id: 'u1', id: 'plan', data: { items: [] }, updated_at: 'a' }]);
  assert.deepEqual(await enviarCustos(c.remote, 'u1', { 5: pedido(9) }, opc()), { ok: true });
  assert.deepEqual(c.linhas[0], { user_id: 'u2', id: 'plan', data: { items: [] }, updated_at: 'a' }, 'a outra conta não é tocada');
  assert.deepEqual(c.linhas[1].data, { items: [] }, 'o documento das contas fixas não é tocado');
  assert.equal(c.linhas[2].data.items[0].v, 9);
});

test('enviarCustos: alguém gravou no meio: lê de novo e aplica sobre o que está lá, sem perder o que o outro fez', async () => {
  const c = conta([{ user_id: 'u1', id: 'plan', data: { items: [] }, updated_at: 'a' }], { intruso: (l) => { l[0].data = { items: [{ id: 'doReal', src: 'livre', name: 'Feira', d: '2026-12-22', v: 33 }] }; l[0].updated_at = 'b'; } });
  assert.deepEqual(await enviarCustos(c.remote, 'u1', { 5: pedido(9) }, opc()), { ok: true });
  assert.deepEqual(c.linhas[0].data.items.map((x) => [x.id, x.v]), [['doReal', 33], ['ar-5', 9]]);
  assert.deepEqual(c.ops, ['select', 'update', 'select', 'update']);
});

test('enviarCustos: disputa que não acaba desiste sem gravar por cima (o pedido fica na fila)', async () => {
  const linhas = [{ user_id: 'u1', id: 'plan', data: { items: [] }, updated_at: 'a' }];
  const c = conta(linhas); let n = 0;
  const from = c.remote.from; c.remote.from = (t) => { const a = from(t); const sel = a.maybeSingle; a.maybeSingle = () => { const r = sel(); return { then: (ok, nao) => r.then((x) => { linhas[0].updated_at = `z${++n}`; return x; }).then(ok, nao) }; }; return a; };
  assert.deepEqual(await enviarCustos(c.remote, 'u1', { 5: pedido(9) }, opc()), { ok: false, motivo: 'disputa' });
  assert.deepEqual(linhas[0].data, { items: [] });
});

test('enviarCustos: sem rede, sem a tabela, resposta torta: nunca lança e diz que o pedido fica na fila', async () => {
  const fila = { 5: pedido(9) };
  assert.deepEqual(await enviarCustos(conta([], { falha: { select: 'lanca' } }).remote, 'u1', fila, opc()), { ok: false, motivo: 'rede' });
  assert.deepEqual(await enviarCustos(conta([], { falha: { select: { code: 'PGRST205' } } }).remote, 'u1', fila, opc()), { ok: false, motivo: 'semreal' });
  assert.deepEqual(await enviarCustos(conta([], { falha: { select: { message: 'x' } } }).remote, 'u1', fila, opc()), { ok: false, motivo: 'rede' });
  assert.deepEqual(await enviarCustos(conta([], { falha: { insert: { code: '42501' } } }).remote, 'u1', fila, opc()), { ok: false, motivo: 'rede' });
  assert.deepEqual(await enviarCustos(conta([{ user_id: 'u1', id: 'plan', data: { items: 7 }, updated_at: 'a' }]).remote, 'u1', fila, opc()), { ok: false, motivo: 'torto' });
  assert.deepEqual(await enviarCustos(conta([{ user_id: 'u1', id: 'plan', data: { items: [] } }]).remote, 'u1', fila, opc()), { ok: false, motivo: 'torto' }, 'sem updated_at não há como conferir: não grava');
  assert.deepEqual(await enviarCustos(null, 'u1', fila), { ok: false, motivo: 'rede' });
  assert.deepEqual(await enviarCustos(conta([]).remote, null, fila), { ok: false, motivo: 'rede' });
  const vazio = conta([]); assert.deepEqual(await enviarCustos(vazio.remote, 'u1', {}), { ok: true }); assert.deepEqual(vazio.ops, [], 'fila vazia nem consulta');
  const igual = conta([{ user_id: 'u1', id: 'plan', data: { items: [{ id: 'p', src: 'aranda', ref: 5, d: '2026-12-22', v: 9 }] }, updated_at: 'a' }]);
  assert.deepEqual(await enviarCustos(igual.remote, 'u1', fila, opc()), { ok: true }); assert.deepEqual(igual.ops, ['select'], 'valor igual: não grava');
});

test('cópia no aparelho: custo por enviar conta como alteração por enviar (fica, enxuta e com prazo)', async () => {
  const kv = memoryKv(), agora = T0;
  await kv.setMany([['u1:t:todos', [{ id: 1 }]], ['u1:outbox', []], ['u1:meta', { pulledAt: 5 }], ['u1:custos', { 1: pedido(9) }],
    ['u2:t:todos', [{ id: 2 }]], ['u2:outbox', []], ['u2:meta', { pulledAt: 5 }], ['u2:custos', {}], ['u3:custos', { 3: pedido(1) }]]);
  const r = await dropIdleCopies(kv, null, agora);
  assert.deepEqual(r.dropped, ['u2']); assert.deepEqual(r.kept.sort(), ['u1', 'u3']);
  const chaves = (await kv.keys()).sort();
  assert.deepEqual(chaves, ['u1:custos', 'u1:meta', 'u1:outbox', 'u3:custos', 'u3:meta'], 'as tabelas saem; a fila de custos fica');
  assert.deepEqual((await kv.getMany(['u1:custos']))[0], { 1: pedido(9) });
  assert.deepEqual(await waitingCopies(kv, agora), { until: agora + 30 * 864e5 }, 'a tela de entrada avisa');
  const depois = await dropIdleCopies(kv, null, agora + 31 * 864e5);
  assert.deepEqual(depois.expired.sort(), ['u1', 'u3']); assert.deepEqual(await kv.keys(), [], 'vencido o prazo, sai tudo');
});

/* F6-L1 e F6-L2: uma tarefa, um item, com o mesmo id nos dois apps. O Real junta por id (mergeDoc) e deixa marca em `del` ao tirar. */
test('F6-L1: o item nasce com o id fixo da tarefa, o mesmo do Real; id que não cabe no formato é sorteado', () => {
  assert.equal(idDoCusto('103'), 'ar-103'); assert.equal(idDoCusto('a'.repeat(38)), ''); assert.equal(idDoCusto('<b>'), '');
  assert.equal(aplicarCustos(null, { 103: pedido(45) }, T0, ids()).doc.items[0].id, 'ar-103'); assert.equal(aplicarCustos(null, { ['a'.repeat(50)]: pedido(45) }, T0, ids()).doc.items[0].id, 'novo1');
  // o Real pôs 60 às 12h; o pedido de 45, das 10h e feito sem ver o item, chega depois: fica um item de 60
  const doc = { items: [{ id: 'ar-103', src: 'aranda', ref: 103, name: 'Cinema', d: '2026-12-23', v: 60, u: MEIODIA }], u: MEIODIA };
  assert.deepEqual(aplicarCustos(doc, { 103: pedido(45) }, CATORZE, ids()), { doc, mudou: false });
  const alheio = { items: [{ id: 'ar-103', src: 'livre', name: 'x', d: '2026-12-22', v: 9 }] }; assert.deepEqual(aplicarCustos(alheio, { 103: pedido(4) }, T0, ids()).doc.items.map((x) => x.id), ['ar-103', 'novo1']);
});
test('F6-L2: pedido que nunca viu o item e custo tirado no Real depois: não renasce; tirado antes, o pedido vale e a marca sai', () => {
  const tirado = (t) => ({ items: [], del: { 'ar-103': t, outro: 5 }, u: t });
  assert.deepEqual(aplicarCustos(tirado(MEIODIA), { 103: pedido(45) }, CATORZE, ids()), { doc: tirado(MEIODIA), mudou: false }); assert.equal(aplicarCustos(tirado(DEZ), { 103: pedido(45) }, CATORZE, ids()).mudou, false);
  const r = aplicarCustos(tirado(NOVE), { 103: pedido(45) }, CATORZE, ids()).doc; assert.deepEqual([r.items.map((x) => [x.id, x.v, x.u]), r.del], [[['ar-103', 45, DEZ]], { outro: 5 }]);
});
test('o botão que abre o campo e o campo usam as mesmas palavras: "Quanto custa?"', () => {
  const src = readFileSync(new URL('../components/Todos.jsx', import.meta.url), 'utf8');
  assert.match(src, /className="cost-open"[^\n]*>\+ Quanto custa\?<\/button>/); assert.match(src, /cost-field">Quanto custa\?/); assert.doesNotMatch(src, />\+ Custo planejado</);
});
