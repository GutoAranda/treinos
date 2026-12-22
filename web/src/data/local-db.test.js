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
// Dados fictícios. A regra: só some a cópia de outra conta que não tem nada por enviar.
import { dropIdleCopies } from './local-db.js';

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

test('abrir sem sessão: a cópia sem nada por enviar some; a que tem fila fica inteira', async () => {
  const kv = memoryKv();
  await copiaDe(kv, 'conta-a');
  const b = await copiaDe(kv, 'conta-b', { pendente: true });
  assert.equal(b.status().pending, 1);
  await kv.setMany([['fotos:conta-a:indice', [{ id: 1, date: '2026-01-01' }]], ['fotos:conta-a:f:1', 'data:fictício']]);
  const r = await dropIdleCopies(kv, null);
  assert.deepEqual(r, { dropped: ['conta-a'], kept: ['conta-b'] });
  assert.deepEqual(await donos(kv), ['conta-b', 'fotos'], 'fotos (só existem no aparelho) não são apagadas');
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

test('na dúvida, não apaga: fila ilegível, fila em formato estranho ou falha ao listar', async () => {
  const kv = memoryKv();
  await kv.setMany([['conta-a:t:todos', [{ id: 1 }]], ['conta-a:outbox', 'isto não é uma fila'], ['conta-b:t:todos', [{ id: 2 }]], ['conta-b:outbox', []]]);
  const quebrado = { ...kv, getMany: async (keys) => { if (keys[0].startsWith('conta-b')) throw new Error('leitura falhou'); return kv.getMany(keys); } };
  assert.deepEqual(await dropIdleCopies(quebrado, null), { dropped: [], kept: ['conta-a', 'conta-b'] });
  assert.equal((await kv.keys()).length, 4);
  assert.deepEqual(await dropIdleCopies({ ...kv, keys: async () => { throw new Error('sem acesso'); } }, null), { dropped: [], kept: [], failed: true });
  // Se apagar falhar, a conta aparece como mantida (nada pela metade é dado como limpo).
  assert.deepEqual(await dropIdleCopies({ ...kv, removePrefix: async () => { throw new Error('não deu'); } }, null), { dropped: [], kept: ['conta-a', 'conta-b'] });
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
