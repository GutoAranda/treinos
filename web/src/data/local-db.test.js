import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from './store.js';
import { createFakeDb } from './fake-db.js';
import { createLocalDb, memoryKv } from './local-db.js';

const seed = () => ({
  exercises: [
    { id: 1, user_id: null, name: 'Supino reto', muscle_group: 'Peito', equipment: 'Barra' },
    { id: 2, user_id: null, name: 'Rosca direta', muscle_group: 'Bíceps', equipment: 'Barra' },
  ],
});
const set = (weight, reps) => ({ type: 'normal', weight, reps, done: true });
const PUT = (body) => ({ method: 'PUT', body });
const POST = (body = {}) => ({ method: 'POST', body });
const DEL = { method: 'DELETE' };
const mood = (date, extra = {}) => POST({ date, depression: 0, elevation: 0, irritability: 0, anxiety: 0, ...extra });

/** Um "aparelho": réplica local + camada de dados, ligado ao servidor simulado. */
async function device(server, kv = memoryKv()) {
  const events = [];
  const local = createLocalDb({ kv, remote: server, userId: 'u1', onData: (changed) => { api.reset(); events.push(changed); } });
  const init = await local.init();
  const api = createStore(local.db);
  return { local, api, kv, events, init };
}

test('primeiro acesso: a réplica só fica pronta depois de baixar os dados', async () => {
  const server = createFakeDb(seed());
  server.state.offline = true;
  const a = await device(server);
  assert.equal(a.init.hydrated, false);
  assert.equal(await a.local.sync(), false);
  assert.equal(a.local.status().hydrated, false);
  server.state.offline = false;
  assert.equal(await a.local.sync(), true);
  assert.equal(a.local.status().hydrated, true);
  assert.equal((await a.api('/exercises')).length, 2);
});

test('tudo funciona sem rede e sobe ao reconectar', async () => {
  const server = createFakeDb(seed());
  const a = await device(server);
  await a.local.sync();

  server.state.offline = true;
  const before = server.state.calls;
  const custom = await a.api('/exercises', POST({ name: 'Meu exercício', muscle_group: 'Peito' }));
  const routine = await a.api('/routines', POST({ name: 'Treino A', exercises: [{ exercise_id: 1, target_sets: 2 }, { exercise_id: custom.id }] }));
  await a.api('/schedule', PUT({ days: { 1: routine.id } }));
  const w = await a.api('/workouts', POST({ routine_id: routine.id }));
  for (const reps of [8, 9, 10]) await a.api('/workouts/active', PUT({ ...w, exercises: [{ exercise_id: 1, sets: [set(80, reps)] }] }));
  const { id } = await a.api('/workouts/active', PUT({ ...w, exercises: [{ exercise_id: 1, sets: [set(80, 10)] }], finish: true }));
  await a.api('/mood', mood('2026-11-30', { sleep_hours: 7 }));
  const med = await a.api('/medications', POST({ name: 'Remédio A', times: ['08:00'] }));
  await a.api('/medication-logs', POST({ medication_id: med.id, date: '2026-11-30', slot: '08:00' }));
  const habit = await a.api('/habits', POST({ name: 'Água' }));
  await a.api('/habit-logs', POST({ habit_id: habit.id, date: '2026-11-30' }));
  await a.api('/measurements', POST({ date: '2026-11-30', weight_kg: 80 }));
  assert.equal(server.state.calls, before, 'nenhuma operação do app toca a rede');

  // leituras refletem as escritas na hora
  assert.equal((await a.api('/workouts'))[0].volume, 800);
  assert.equal((await a.api(`/workouts/${id}`)).exercises[0].sets[0].reps, 10);
  assert.equal((await a.api('/mood'))[0].sleep_hours, 7);
  assert.equal((await a.api('/schedule'))[0].routine_name, 'Treino A');
  const queued = a.local.status().pending;
  assert.ok(queued > 0);
  assert.equal(await a.local.sync(), false, 'sem rede, nada é enviado nem perdido');
  assert.equal(a.local.status().pending, queued);
  assert.equal(server.tables.workouts?.length ?? 0, 0);

  server.state.offline = false;
  assert.equal(await a.local.sync(), true);
  assert.equal(a.local.status().pending, 0);
  assert.equal(server.tables.workouts.length, 1);
  assert.equal(server.tables.workouts[0].id, id, 'o id criado no aparelho é o mesmo no servidor');
  assert.equal(server.tables.workouts[0].exercises[0].sets[0].reps, 10);
  assert.equal(server.tables.mood_entries.length, 1);
  assert.equal(server.tables.medication_logs.length, 1);
  assert.equal(server.tables.habit_logs.length, 1);
  assert.deepEqual(server.tables.schedule.map((s) => [s.weekday, s.routine_id]), [[1, routine.id]]);
  assert.equal(server.tables.exercises.find((e) => e.name === 'Meu exercício').user_id, 'u1');
  // os dados continuam consistentes depois de adotar a versão do servidor
  assert.equal((await a.api('/workouts'))[0].volume, 800);
  assert.equal((await a.api('/routines'))[0].exercises[1].name, 'Meu exercício');
});

test('salvamentos seguidos do mesmo treino viram um único envio', async () => {
  const server = createFakeDb(seed());
  const a = await device(server);
  await a.local.sync();
  server.state.offline = true;
  const w = await a.api('/workouts', POST());
  for (let reps = 1; reps <= 20; reps++) await a.api('/workouts/active', PUT({ ...w, exercises: [{ exercise_id: 1, sets: [set(50, reps)] }] }));
  assert.equal(a.local.status().pending, 1);
});

test('dois aparelhos: o que um faz aparece no outro', async () => {
  const server = createFakeDb(seed());
  const a = await device(server);
  const b = await device(server);
  await a.local.sync();
  await b.local.sync();

  const r = await a.api('/routines', POST({ name: 'Treino A', exercises: [{ exercise_id: 1 }] }));
  await a.api('/mood', mood('2026-11-30', { depression: 1 }));
  await a.local.sync();
  await b.local.sync();
  // user_settings: criar a rotina grava a versão do plano, que é a base da adesão
  assert.deepEqual(b.events.at(-1).sort(), ['day_logs', 'mood_entries', 'routines', 'user_settings']);
  assert.equal((await b.api('/routines'))[0].name, 'Treino A');

  // exclusão e edição feitas em B chegam a A
  await b.api(`/routines/${r.id}`, DEL);
  await b.api('/mood', mood('2026-11-30', { depression: 3 }));
  await b.local.sync();
  await a.local.sync();
  assert.deepEqual(await a.api('/routines'), []);
  assert.equal((await a.api('/mood'))[0].depression, 3);
  assert.equal(server.tables.mood_entries.length, 1);

  // sem mudanças no servidor, sincronizar de novo não avisa a tela
  const n = a.events.length;
  await a.local.sync();
  assert.equal(a.events.length, n);
});

test('dois aparelhos sem rede no mesmo dia: fica um registro só, vale o último envio', async () => {
  const server = createFakeDb(seed());
  const a = await device(server);
  const b = await device(server);
  await a.local.sync();
  await b.local.sync();
  server.state.offline = true;
  await a.api('/mood', mood('2026-11-30', { elevation: 1 }));
  await b.api('/mood', mood('2026-11-30', { elevation: 2 }));
  const med = await a.api('/medications', POST({ name: 'Remédio A', times: ['08:00'] }));
  server.state.offline = false;
  await a.local.sync();
  await b.local.sync();
  // a mesma dose marcada nos dois aparelhos não duplica nem trava a fila
  await a.api('/medication-logs', POST({ medication_id: med.id, date: '2026-11-30', slot: '08:00' }));
  await b.api('/medication-logs', POST({ medication_id: med.id, date: '2026-11-30', slot: '08:00' }));
  await a.local.sync();
  await b.local.sync();
  await a.local.sync();
  assert.equal(server.tables.mood_entries.length, 1);
  assert.equal(server.tables.mood_entries[0].elevation, 2);
  assert.equal((await a.api('/mood'))[0].elevation, 2);
  assert.equal(server.tables.medication_logs.length, 1);
  assert.deepEqual([a.local.status().pending, b.local.status().pending, b.local.status().errors.length], [0, 0, 0]);
});

test('apagar e desfazer sem rede: exclusões por chave natural chegam ao servidor', async () => {
  const server = createFakeDb(seed());
  const a = await device(server);
  await a.local.sync();
  const h = await a.api('/habits', POST({ name: 'Água' }));
  server.state.offline = true;
  const log = await a.api('/habit-logs', POST({ habit_id: h.id, date: '2026-11-30' })); // id local, nunca vai ao servidor
  const m = await a.api('/mood', mood('2026-11-29'));
  server.state.offline = false;
  await a.local.sync();
  assert.equal(server.tables.habit_logs.length, 1);
  const [serverLog] = await a.api('/habit-logs?since=2026-11-01');
  assert.notEqual(serverLog.id, log.id, 'após sincronizar, vale o id do servidor');
  await a.api(`/habit-logs/${serverLog.id}`, DEL);
  await a.api(`/mood/${(await a.api('/mood'))[0].id}`, DEL);
  await a.local.sync();
  assert.equal(server.tables.habit_logs.length, 0);
  assert.equal(server.tables.mood_entries.length, 0);
  assert.ok(m.id);
});

test('fechar e reabrir o app sem rede preserva dados e fila', async () => {
  const server = createFakeDb(seed());
  const kv = memoryKv();
  const a = await device(server, kv);
  await a.local.sync();
  server.state.offline = true;
  const w = await a.api('/workouts', POST());
  await a.api('/workouts/active', PUT({ ...w, exercises: [{ exercise_id: 2, sets: [set(30, 12)] }] }));
  await a.local.flush();

  const reopened = await device(server, kv);
  assert.equal(reopened.init.hydrated, true);
  assert.equal((await reopened.api('/workouts/active')).exercises[0].sets[0].weight, 30);
  assert.equal(reopened.local.status().pending, 1);
  server.state.offline = false;
  await reopened.local.sync();
  assert.equal(server.tables.workouts.length, 1);
});

test('erro que não é de rede não trava a fila; banco desatualizado segura o envio', async () => {
  const server = createFakeDb(seed());
  const a = await device(server);
  await a.local.sync();

  // o servidor recusa uma tabela (simulado): o item é anotado e o resto segue
  const realFrom = server.from;
  let mode = 'reject-habits';
  const remote = { from: (t) => {
    if (mode === 'reject-habits' && t === 'habits') return Object.assign(realFrom(t), { upsert: async () => ({ data: null, error: { code: '23514', message: 'violates check constraint' } }) });
    if (mode === 'outdated') return { upsert: async () => ({ data: null, error: { code: '428C9', message: 'cannot insert a non-DEFAULT value into column "id"' } }), select: () => ({ order: () => ({ range: async () => ({ data: [], error: null }) }) }) };
    return realFrom(t);
  } };
  const local = createLocalDb({ kv: memoryKv(), remote, userId: 'u1' });
  await local.init();
  const api = createStore(local.db);
  await local.sync();
  await api('/habits', POST({ name: 'Água' }));
  await api('/measurements', POST({ date: '2026-11-30', weight_kg: 80 }));
  await local.sync();
  assert.equal(local.status().pending, 0);
  assert.equal(local.status().errors.length, 1);
  assert.equal(local.status().errors[0].table, 'habits');
  assert.equal(server.tables.measurements.length, 1);

  mode = 'outdated';
  await api('/measurements', POST({ date: '2026-12-01', weight_kg: 81 }));
  assert.equal(await local.sync(), false);
  assert.deepEqual([local.status().pending, local.status().blocked], [1, 'schema']);
  mode = 'ok';
  assert.equal(await local.sync(), true);
  assert.deepEqual([local.status().pending, local.status().blocked], [0, null]);
  assert.equal(server.tables.measurements.length, 2);
});

test('sair da conta apaga os dados do aparelho', async () => {
  const server = createFakeDb(seed());
  const kv = memoryKv();
  const a = await device(server, kv);
  await a.local.sync();
  await a.api('/mood', mood('2026-11-30'));
  await a.local.sync();
  await a.local.wipe();
  const again = await device(server, kv);
  assert.equal(again.init.hydrated, false);
  assert.deepEqual(await again.api('/mood'), []);
  assert.equal(server.tables.mood_entries.length, 1, 'o servidor não é afetado');
});

test('mais de mil registros: a réplica baixa todas as páginas', async () => {
  const server = createFakeDb(seed());
  server.tables.habits = [{ id: 5, user_id: 'u1', name: 'Água', active: true }];
  server.tables.habit_logs = Array.from({ length: 2300 }, (_, i) => ({ id: 10 + i, user_id: 'u1', habit_id: 5, date: `d${String(i).padStart(5, '0')}` }));
  const a = await device(server);
  await a.local.sync();
  assert.equal(a.local.db.tables.habit_logs.length, 2300);
});

// ---------- Cópias de outras contas no aparelho ----------
// Dados fictícios. A regra (R5-07b, a mesma do Real): sem nada por enviar, a cópia some; com fila, fica enxuta (só a
// fila, com dono e data) por COPY_WAIT_DAYS dias.
import { dropIdleCopies, waitingCopies, discardWaitingCopies, COPY_WAIT_DAYS } from './local-db.js';
import { readFileSync } from 'node:fs';

async function copiaDe(kv, userId, { pendente = false } = {}) {
  const remote = createFakeDb({ mood_entries: [{ id: 1, user_id: userId, date: '2026-01-01', mood: 3 }] });
  const local = createLocalDb({ kv, remote, userId });
  await local.init();
  await local.sync();
  if (pendente) { remote.state.offline = true; await local.db.from('todos').insert({ text: 'tarefa fictícia não enviada', date: '2026-01-02', done: false }); await local.sync(); }
  await local.flush();
  return local;
}
const donos = async (kv) => [...new Set((await kv.keys()).map((k) => k.split(':')[0]))].sort();

test('abrir sem sessão: a cópia sem nada por enviar some; a que tem fila fica (enxuta) e é enviada quando a conta volta', async () => {
  const kv = memoryKv();
  await copiaDe(kv, 'conta-a');
  const b = await copiaDe(kv, 'conta-b', { pendente: true });
  assert.equal(b.status().pending, 1);
  await kv.setMany([['fotos:conta-a:indice', [{ id: 1, date: '2026-01-01' }]], ['fotos:conta-a:f:1', 'data:fictício']]);
  const r = await dropIdleCopies(kv, null);
  assert.deepEqual(r, { dropped: ['conta-a'], kept: ['conta-b'] });
  assert.deepEqual(await donos(kv), ['conta-b', 'fotos'], 'fotos (só existem no aparelho) não são apagadas');
  assert.deepEqual((await kv.keys()).filter((k) => k.startsWith('conta-b:')).sort(), ['conta-b:meta', 'conta-b:outbox'], 'da conta B ficam só a fila e a marca com a data');
  // A conta B volta: a alteração que estava na fila continua lá e é enviada.
  const remote = createFakeDb({});
  const again = createLocalDb({ kv, remote, userId: 'conta-b' });
  await again.init();
  assert.equal(again.status().pending, 1);
  await again.sync();
  assert.equal(again.status().pending, 0);
  assert.equal((await remote.from('todos').select('*')).data[0].text, 'tarefa fictícia não enviada');
});

test('outra conta entra: a cópia de quem entrou não é tocada; a da conta anterior some se não deve nada', async () => {
  const kv = memoryKv();
  await copiaDe(kv, 'conta-a');
  await copiaDe(kv, 'conta-b');
  await copiaDe(kv, 'conta-c', { pendente: true });
  const r = await dropIdleCopies(kv, 'conta-b');
  assert.deepEqual(r, { dropped: ['conta-a'], kept: ['conta-c'] });
  assert.deepEqual(await donos(kv), ['conta-b', 'conta-c']);
  const b = createLocalDb({ kv, remote: createFakeDb({}), userId: 'conta-b' });
  assert.equal((await b.init()).hydrated, true, 'a cópia de quem entrou segue pronta para uso sem rede');
});

test('item estacionado (tabela que ainda não existe no servidor) conta como pendência', async () => {
  const kv = memoryKv();
  await kv.setMany([['conta-a:t:todos', [{ id: 1, text: 'x' }]], ['conta-a:outbox', [{ table: 'todos', type: 'upsert', key: { id: 1 }, row: { id: 1 }, parked: true }]], ['conta-a:meta', { pulledAt: 1 }]]);
  assert.deepEqual(await dropIdleCopies(kv, null), { dropped: [], kept: ['conta-a'] });
});

test('na dúvida, a fila não é apagada: fila ilegível, fila em formato estranho ou falha ao listar', async () => {
  const kv = memoryKv();
  await kv.setMany([['conta-a:t:todos', [{ id: 1 }]], ['conta-a:outbox', 'isto não é uma fila'], ['conta-b:t:todos', [{ id: 2 }]], ['conta-b:outbox', []]]);
  const quebrado = { ...kv, getMany: async (keys) => { if (keys[0].startsWith('conta-b')) throw new Error('leitura falhou'); return kv.getMany(keys); } };
  assert.deepEqual(await dropIdleCopies(quebrado, null), { dropped: [], kept: ['conta-a', 'conta-b'] });
  // Fila em formato estranho: conta como pendência (a fila fica, com data e prazo; as tabelas saem). Fila ilegível: fica tudo como estava.
  assert.deepEqual((await kv.keys()).sort(), ['conta-a:meta', 'conta-a:outbox', 'conta-b:outbox', 'conta-b:t:todos']);
  assert.equal((await kv.getMany(['conta-a:outbox']))[0], 'isto não é uma fila'); assert.equal((await kv.getMany(['conta-a:meta']))[0].wait, 1);
  assert.deepEqual(await dropIdleCopies({ ...kv, keys: async () => { throw new Error('sem acesso'); } }, null), { dropped: [], kept: [], failed: true });
  // Se apagar falhar, a conta aparece como mantida (nada pela metade é dado como limpo).
  assert.deepEqual(await dropIdleCopies({ ...kv, removePrefix: async () => { throw new Error('não deu'); } }, null), { dropped: [], kept: ['conta-a', 'conta-b'] });
  const cheia = memoryKv(); await cheia.setMany([['conta-c:t:todos', [{ id: 1 }]], ['conta-c:outbox', [{ table: 'todos', type: 'upsert', key: { id: 1 }, row: { id: 1 } }]]]);
  assert.deepEqual(await dropIdleCopies({ ...cheia, removePrefix: async () => { throw new Error('não deu'); } }, null), { dropped: [], kept: ['conta-c'], failedTrim: ['conta-c'] }, 'não conseguiu enxugar: diz que não conseguiu');
  // Aparelho sem nada guardado, e chaves que não são de réplica (preferências soltas): nada acontece.
  assert.deepEqual(await dropIdleCopies(memoryKv(), null), { dropped: [], kept: [] });
  const outro = memoryKv(); await outro.setMany([['solta', 1], ['fotos:local:indice', []]]);
  assert.deepEqual(await dropIdleCopies(outro, null), { dropped: [], kept: [] });
  assert.equal((await outro.keys()).length, 2);
});

test('cópia sem fila gravada (só tabelas) não deve nada: some', async () => {
  const kv = memoryKv();
  await kv.setMany([['conta-a:t:todos', [{ id: 1 }]], ['conta-a:meta', { pulledAt: 1 }]]);
  assert.deepEqual(await dropIdleCopies(kv, null), { dropped: ['conta-a'], kept: [] });
  assert.deepEqual(await kv.keys(), []);
});

// ---------- R5-07b: a cópia que espera a conta é enxuta, tem dono, data e prazo ----------
const DIA = 864e5, AGORA = Date.UTC(2026, 11, 22, 12);
const SAUDE = { mood_entries: [{ id: 1, user_id: 'conta-a', date: '2026-01-01', mood: 3, note: 'nota fictícia de humor' }], sleep_logs: [{ id: 2, user_id: 'conta-a', date: '2026-01-01', hours: 7.5 }], measurements: [{ id: 3, user_id: 'conta-a', date: '2026-01-01', weight: 70.1 }], todos: [{ id: 9, user_id: 'conta-a', text: 'tarefa fictícia já enviada', date: '2026-01-01', done: false }] };
async function contaComPendencia(kv) {
  const remote = createFakeDb(structuredClone(SAUDE));
  const local = createLocalDb({ kv, remote, userId: 'conta-a' });
  await local.init(); await local.sync();
  remote.state.offline = true;
  await local.db.from('todos').insert({ text: 'tarefa fictícia não enviada', date: '2026-01-02', done: false });
  await local.db.from('mood_entries').upsert({ date: '2026-01-03', mood: 4, note: 'humor fictício não enviado' }, { onConflict: 'date' });
  await local.sync(); await local.flush();
  remote.state.offline = false;
  return remote;
}

test('R5-07b: com fila, ficam no aparelho só a fila (com dono) e a data; as tabelas de saúde e rotina saem', async () => {
  const kv = memoryKv(); await contaComPendencia(kv);
  assert.ok((await kv.keys()).includes('conta-a:t:sleep_logs'));
  assert.deepEqual(await dropIdleCopies(kv, null, AGORA), { dropped: [], kept: ['conta-a'] });
  assert.deepEqual((await kv.keys()).sort(), ['conta-a:meta', 'conta-a:outbox']);
  const [fila, meta] = await kv.getMany(['conta-a:outbox', 'conta-a:meta']);
  assert.deepEqual(meta, { pulledAt: 0, blocked: null, errors: [], wait: 1, at: AGORA });
  assert.equal(fila.length, 2);
  const txt = JSON.stringify([fila, meta]);
  assert.ok(txt.includes('tarefa fictícia não enviada') && txt.includes('humor fictício não enviado'), 'o que falta enviar está na fila');
  for (const some of ['nota fictícia de humor', 'tarefa fictícia já enviada', '70.1', '7.5']) assert.equal(txt.includes(some), false, `${some} (já está na conta) não fica no aparelho`);
  // Reler (cada abertura sem sessão) não renova a data nem regrava nada.
  let gravou = 0; const espia = { ...kv, setMany: async (e) => { gravou++; return kv.setMany(e); } };
  assert.deepEqual(await dropIdleCopies(espia, null, AGORA + 10 * DIA), { dropped: [], kept: ['conta-a'] });
  assert.equal(gravou, 0); assert.equal((await kv.getMany(['conta-a:meta']))[0].at, AGORA);
  assert.deepEqual(await waitingCopies(kv, AGORA + 10 * DIA), { until: AGORA + COPY_WAIT_DAYS * DIA });
});

test('R5-07b: a mesma conta volta: a fila é enviada, o resto vem da conta e a marca de espera sai', async () => {
  const kv = memoryKv(); const remote = await contaComPendencia(kv);
  await dropIdleCopies(kv, null, AGORA);
  const local = createLocalDb({ kv, remote, userId: 'conta-a' });
  assert.deepEqual(await local.init(), { hydrated: false }, 'como num primeiro acesso: precisa baixar da conta');
  assert.equal(local.status().pending, 2);
  // Antes de a rede responder, o que estava na fila aparece (refeito a partir dela); o que saiu do aparelho, não.
  assert.deepEqual((await local.db.from('todos').select('*')).data.map((t) => t.text), ['tarefa fictícia não enviada']);
  assert.deepEqual((await local.db.from('sleep_logs').select('*')).data, []);
  await local.sync(); await local.flush();
  assert.equal(local.status().pending, 0); assert.equal(local.status().hydrated, true);
  assert.deepEqual((await remote.from('todos').select('*')).data.map((t) => t.text).sort(), ['tarefa fictícia já enviada', 'tarefa fictícia não enviada']);
  assert.equal((await remote.from('mood_entries').select('*')).data.find((m) => m.date === '2026-01-03').note, 'humor fictício não enviado');
  assert.equal((await local.db.from('sleep_logs').select('*')).data.length, 1, 'o sono voltou da conta');
  const meta = (await kv.getMany(['conta-a:meta']))[0]; assert.equal('wait' in meta, false); assert.equal('at' in meta, false);
  assert.equal(await waitingCopies(kv, AGORA), null);
});

test('R5-07b: a espera tem prazo: no 30º dia ainda fica; depois, a cópia enxuta é apagada com a fila', async () => {
  assert.equal(COPY_WAIT_DAYS, 30);
  const kv = memoryKv(); await contaComPendencia(kv);
  await kv.setMany([['fotos:conta-a:indice', [{ id: 1 }]]]);
  await dropIdleCopies(kv, null, AGORA);
  assert.deepEqual(await dropIdleCopies(kv, null, AGORA + 30 * DIA), { dropped: [], kept: ['conta-a'] });
  assert.deepEqual(await waitingCopies(kv, AGORA + 30 * DIA), { until: AGORA + 30 * DIA });
  assert.equal(await waitingCopies(kv, AGORA + 30 * DIA + 1), null, 'vencida não é anunciada');
  assert.deepEqual(await dropIdleCopies(kv, null, AGORA + 30 * DIA + 1), { dropped: ['conta-a'], kept: [], expired: ['conta-a'] });
  assert.deepEqual(await kv.keys(), ['fotos:conta-a:indice'], 'as fotos (só existem no aparelho) ficam');
  // Outra conta entrando também enxuga e também vence a cópia parada de quem tinha fila.
  const kv2 = memoryKv(); await contaComPendencia(kv2); await copiaDe(kv2, 'conta-b');
  assert.deepEqual(await dropIdleCopies(kv2, 'conta-b', AGORA), { dropped: [], kept: ['conta-a'] });
  assert.deepEqual((await kv2.keys()).filter((k) => k.startsWith('conta-a:')).sort(), ['conta-a:meta', 'conta-a:outbox']);
  assert.ok((await kv2.keys()).includes('conta-b:t:mood_entries'), 'a cópia de quem entrou segue inteira');
  assert.deepEqual(await dropIdleCopies(kv2, 'conta-b', AGORA + 31 * DIA), { dropped: ['conta-a'], kept: [], expired: ['conta-a'] });
  // Data impossível na marca (no futuro, zero, texto) não estica o prazo: a espera conta de agora.
  for (const at of [AGORA + 5 * DIA, 0, -1, '2026', null]) {
    const k = memoryKv(); await k.setMany([['conta-a:outbox', [{ table: 'todos', type: 'upsert', key: { id: 1 }, row: { id: 1 } }]], ['conta-a:meta', { wait: 1, at }]]);
    await dropIdleCopies(k, null, AGORA); assert.equal((await k.getMany(['conta-a:meta']))[0].at, AGORA, String(at));
  }
});

test('R5-07b: descartar pela tela de entrada apaga só a cópia que espera', async () => {
  const kv = memoryKv(); await contaComPendencia(kv); await copiaDe(kv, 'conta-b');
  await kv.setMany([['fotos:conta-a:indice', [{ id: 1 }]], ['solta', 1]]);
  await dropIdleCopies(kv, 'conta-b', AGORA);
  assert.deepEqual(await discardWaitingCopies(kv), ['conta-a']);
  assert.deepEqual(await donos(kv), ['conta-b', 'fotos', 'solta']);
  assert.equal(await waitingCopies(kv, AGORA), null);
});

test('R5-07b: item estacionado continua na tela depois de enxugar e voltar; fila com item estranho não quebra', async () => {
  const kv = memoryKv();
  await kv.setMany([['conta-a:t:todos', [{ id: 1, text: 'já enviada' }, { id: 2, text: 'estacionada' }]], ['conta-a:outbox', [{ table: 'todos', type: 'upsert', key: { id: 2 }, row: { id: 2, text: 'estacionada' }, parked: true }, null, { table: 'constructor', type: 'upsert', key: { id: 1 }, row: { id: 1 } }, { table: 'todos', type: 'delete', key: { id: 7 } }]], ['conta-a:meta', { pulledAt: 5 }]]);
  await dropIdleCopies(kv, null, AGORA);
  const local = createLocalDb({ kv, remote: createFakeDb({}), userId: 'conta-a' });
  await local.init();
  assert.deepEqual((await local.db.from('todos').select('*')).data, [{ id: 2, text: 'estacionada' }]);
});

test('R5-07b: o prazo é uma constante só, marcada como suposição à espera do dono', () => {
  const src = readFileSync(new URL('./local-db.js', import.meta.url), 'utf8');
  assert.match(src, /export const COPY_WAIT_DAYS = 30; \/\/ suposição: aguardando decisão do dono/);
  assert.equal([...src.matchAll(/\b30\b/g)].length, 1, 'o número 30 aparece uma vez só em local-db.js');
  for (const f of ['../api.js', '../pages/Login.jsx', '../App.jsx']) assert.equal(/\b30 dias\b/.test(readFileSync(new URL(f, import.meta.url), 'utf8')), false, f);
});
