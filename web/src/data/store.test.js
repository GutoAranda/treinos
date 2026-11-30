import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, memoryStorage } from './store.js';
import { createFakeDb } from './fake-db.js';
import { adherence, epley, medicationChange, num, sleepBetween, suggestProgression } from './logic.js';

const seed = () => ({
  exercises: [
    { id: 1, user_id: null, name: 'Supino reto', muscle_group: 'Peito', equipment: 'Barra' },
    { id: 2, user_id: null, name: 'Rosca direta', muscle_group: 'Bíceps', equipment: 'Barra' },
    { id: 3, user_id: null, name: 'Esteira', muscle_group: 'Cardio', equipment: 'Máquina' },
  ],
});
const rejects = (promise, status) => assert.rejects(promise, (e) => e.status === status);
const set = (weight, reps, extra = {}) => ({ type: 'normal', weight, reps, done: true, ...extra });
const PUT = (body) => ({ method: 'PUT', body });
const POST = (body = {}) => ({ method: 'POST', body });
const DEL = { method: 'DELETE' };

/** Cria e conclui um treino com os exercícios dados; devolve o id. */
async function logWorkout(api, exercises, routine_id) {
  const w = await api('/workouts', POST({ routine_id }));
  return (await api('/workouts/active', PUT({ ...w, exercises, finish: true }))).id;
}

test('funções de cálculo', () => {
  assert.equal(epley(100, 1), 100);
  assert.equal(epley(100, 10), 133.3);
  assert.equal(num('82,5', 0, 2000), 82.5);
  assert.equal(num('', 0, 2000), null);
  assert.equal(sleepBetween('23:30', '07:00'), 7.5);
  assert.equal(sleepBetween('01:00', '06:10'), 5.25);
  assert.equal(sleepBetween('23:30', null), null);
  assert.deepEqual(suggestProgression([set(80, 12), set(80, 12)], '8-12'), { from: 80, weight: 82.5, sets: 2, reps: 12 });
  assert.equal(suggestProgression([set(80, 12), set(80, 11)], '8-12'), null, 'faltou uma repetição');
  assert.equal(suggestProgression([set(80, 12)], ''), null, 'sem meta, sem sugestão');
  assert.equal(suggestProgression([set(10, 15)], '15').weight, 11, 'cargas leves sobem de 1 em 1');
});

test('exercícios: personalizados, nome único e biblioteca protegida', async () => {
  const api = createStore(createFakeDb(seed()));
  const created = await api('/exercises', POST({ name: 'Meu exercício', muscle_group: 'Peito', equipment: 'Cabo' }));
  assert.equal(created.is_custom, 1);
  await rejects(api('/exercises', POST({ name: 'supino RETO' })), 409);
  await rejects(api('/exercises', POST({ name: ' ' })), 400);
  await rejects(api('/exercises/1', PUT({ name: 'Outro nome' })), 403);
  await rejects(api('/exercises/1', DEL), 403);
  await api('/routines', POST({ name: 'R', exercises: [{ exercise_id: created.id }] }));
  await rejects(api(`/exercises/${created.id}`, DEL), 409);
});

test('fluxo completo: rotina -> treino -> histórico -> recordes', async () => {
  const api = createStore(createFakeDb(seed()));
  const routine = await api('/routines', POST({
    name: 'Treino A',
    exercises: [
      { exercise_id: 1, target_sets: 3, target_reps: '8-10', rest_seconds: 120, superset: true },
      { exercise_id: 2, target_sets: 2, target_reps: '10', rest_seconds: 60 },
    ],
  }));
  assert.equal(routine.exercises[0].name, 'Supino reto');
  assert.equal(routine.exercises[0].superset, true);
  await rejects(api('/routines', POST({ name: 'X', exercises: [{ exercise_id: 999 }] })), 400);

  await api('/schedule', PUT({ days: { 1: routine.id, 4: routine.id } }));
  await api('/schedule', PUT({ days: { 1: routine.id } }));
  assert.deepEqual(await api('/schedule'), [{ weekday: 1, routine_id: routine.id, routine_name: 'Treino A' }]);

  const w = await api('/workouts', POST({ routine_id: routine.id }));
  assert.equal(w.exercises[0].sets.length, 3);
  assert.equal(w.exercises[0].target_reps, '8-10');
  assert.equal(w.exercises[0].superset, true);
  assert.deepEqual(w.exercises[0].best, { weight: 0, one_rm: 0 });
  await rejects(api('/workouts', POST()), 409);
  assert.equal((await api('/workouts/active')).name, 'Treino A');

  await rejects(api('/workouts/active', PUT({ ...w, finish: true })), 400);
  assert.equal((await api('/workouts/active')).exercises.length, 2, 'finalização recusada não altera o treino');

  w.exercises[0].sets = [
    set(40, 10, { type: 'warmup' }),
    set('80', '10'), // campos de formulário chegam como texto
    set('80', '10'),
    { type: 'normal', weight: 85, reps: null, done: false },
  ];
  assert.deepEqual(await api('/workouts/active', PUT(w)), { synced: true });
  assert.equal((await api('/workouts/active')).exercises[0].sets.length, 4, 'salvamento automático mantém séries pendentes');

  const { id, pending } = await api('/workouts/active', PUT({ ...w, finish: true }));
  assert.equal(pending, false);
  const done = await api(`/workouts/${id}`);
  assert.ok(done.finished_at);
  assert.equal(done.exercises.length, 1, 'exercício sem séries concluídas é descartado');
  assert.equal(done.exercises[0].sets.length, 3);
  assert.equal(await api('/workouts/active'), null);

  const [summary] = await api('/workouts');
  assert.equal(summary.volume, 1600);
  assert.equal(summary.sets_count, 3);
  assert.deepEqual(summary.exercise_names, ['Supino reto']);
  const stats = await api('/exercises/1/stats');
  assert.equal(stats.records.weight.value, 80);
  assert.equal(stats.records.one_rm.value, epley(80, 10));
  assert.equal((await api('/exercises')).find((e) => e.id === 1).times_done, 1);
  assert.equal((await api('/routines'))[0].last_done, done.started_at);

  // próximo treino: séries anteriores, melhores marcas e sugestão de progressão
  const next = await api('/workouts', POST({ routine_id: routine.id }));
  assert.equal(next.exercises[0].previous.length, 3);
  assert.equal(next.exercises[0].previous[1].weight, 80);
  assert.deepEqual(next.exercises[0].best, { weight: 80, one_rm: epley(80, 10) });
  assert.deepEqual(next.exercises[0].suggestion, { from: 80, weight: 82.5, sets: 2, reps: 10 });
  assert.equal(next.exercises[1].suggestion, null);

  assert.deepEqual(await api('/stats/muscles'), [{ muscle_group: 'Peito', sets: 2 }]);
  await api('/workouts/active', DEL);
  assert.equal(await api('/workouts/active'), null);
  await api(`/workouts/${id}`, DEL);
  assert.deepEqual(await api('/workouts'), []);
});

test('cardio: tempo e distância', async () => {
  const api = createStore(createFakeDb(seed()));
  const id = await logWorkout(api, [{ exercise_id: 3, sets: [{ type: 'normal', minutes: '30', km: '5,2', done: true }, { type: 'normal', minutes: 10, km: 1.8, done: true }] }]);
  const w = await api(`/workouts/${id}`);
  assert.deepEqual(w.exercises[0].sets[0], { type: 'normal', weight: null, reps: null, done: true, minutes: 30, km: 5.2 });
  const stats = await api('/exercises/3/stats');
  assert.equal(stats.history[0].km, 7);
  assert.equal(stats.history[0].minutes, 40);
  assert.equal(stats.records.km.value, 7);
  assert.equal((await api('/workouts'))[0].volume, 0);
});

test('editar treino concluído: séries, data e duração', async () => {
  const api = createStore(createFakeDb(seed()));
  const id = await logWorkout(api, [{ exercise_id: 1, sets: [set(80, 10)] }]);
  const done = await api(`/workouts/${id}`);
  const edited = await api(`/workouts/${id}`, PUT({
    ...done, name: 'Corrigido', started_at: '2026-11-20T10:00:00.000Z', duration_minutes: 45,
    exercises: [{ exercise_id: 1, sets: [set('82,5', 8), set(85, 6)] }, { exercise_id: 2, sets: [set(30, 12)] }],
  }));
  assert.equal(edited.name, 'Corrigido');
  assert.equal(edited.finished_at, '2026-11-20T10:45:00.000Z');
  const [summary] = await api('/workouts');
  assert.equal(summary.duration_seconds, 45 * 60);
  assert.equal(summary.volume, 82.5 * 8 + 85 * 6 + 30 * 12);
  await rejects(api(`/workouts/${id}`, PUT({ ...edited, exercises: [] })), 400);
  await rejects(api(`/workouts/${id}`, PUT({ ...edited, started_at: '2999-01-01T10:00:00Z', duration_minutes: 30 })), 400);
  assert.equal((await api(`/workouts/${id}`)).exercises.length, 2, 'edição recusada não altera o treino');
});

test('sem internet: treinar, finalizar e sincronizar depois', async () => {
  const db = createFakeDb(seed());
  const storage = memoryStorage();
  const api = createStore(db, storage);
  const routine = await api('/routines', POST({ name: 'Treino A', exercises: [{ exercise_id: 1, target_sets: 2, target_reps: '10' }] }));
  await logWorkout(api, [{ exercise_id: 1, sets: [set(70, 10)] }], routine.id);
  await api('/exercises'); // leituras feitas com rede ficam guardadas

  db.state.offline = true;
  const offline = createStore(db, storage); // app reaberto sem rede: sem cache em memória
  assert.equal((await offline('/routines')).length, 1, 'rotinas vêm do aparelho');
  const w = await offline('/workouts', POST({ routine_id: routine.id }));
  assert.equal(w.exercises[0].previous[0].weight, 70, 'séries anteriores disponíveis offline');
  w.exercises[0].sets = [set(75, 10), set(75, 9)];
  assert.deepEqual(await offline('/workouts/active', PUT(w)), { synced: false });
  assert.equal((await offline('/workouts/active')).exercises[0].sets[1].reps, 9, 'rascunho sobrevive no aparelho');
  assert.deepEqual(offline.status(), { pending: 0, unsent: true });

  const result = await offline('/workouts/active', PUT({ ...w, finish: true }));
  assert.equal(result.pending, true);
  assert.ok(result.id < 0);
  assert.equal(await offline('/workouts/active'), null);
  const list = await offline('/workouts');
  assert.equal(list.length, 2);
  // os dois treinos podem ter o mesmo milissegundo de início: não depender da ordem
  assert.equal(list.find((x) => x.pending).volume, 75 * 19, 'treino pendente já aparece no histórico');
  assert.equal((await offline(`/workouts/${result.id}`)).exercises[0].sets.length, 2);
  assert.equal((await offline('/exercises/1/stats')).records.weight.value, 75);
  await rejects(offline(`/workouts/${result.id}`, PUT({ ...w })), 409);
  await rejects(offline('/mood', POST({ date: '2026-11-30', depression: 0, elevation: 0, irritability: 0, anxiety: 0 })), 503);
  assert.deepEqual(await offline.sync(), { sent: 0, pending: 1 });
  assert.equal(db.tables.workouts.length, 1, 'nada chegou ao servidor ainda');

  db.state.offline = false;
  assert.deepEqual(await offline.sync(), { sent: 1, pending: 0 });
  assert.equal(db.tables.workouts.length, 2);
  const synced = await offline('/workouts');
  assert.deepEqual(synced.map((x) => x.pending), [false, false]);
  assert.ok(synced.every((x) => x.id > 0));
  assert.deepEqual(await offline.sync(), { sent: 0, pending: 0 }, 'sincronizar de novo não duplica');
  assert.equal(db.tables.workouts.length, 2);
});

test('sem internet no meio do treino: o que foi iniciado online é concluído, não duplicado', async () => {
  const db = createFakeDb(seed());
  const api = createStore(db, memoryStorage());
  const w = await api('/workouts', POST());
  assert.equal(db.tables.workouts.length, 1);
  db.state.offline = true;
  const { pending } = await api('/workouts/active', PUT({ ...w, exercises: [{ exercise_id: 1, sets: [set(60, 5)] }], finish: true }));
  assert.equal(pending, true);
  db.state.offline = false;
  await api.sync();
  assert.equal(db.tables.workouts.length, 1);
  assert.ok(db.tables.workouts[0].finished_at);
  assert.equal(await api('/workouts/active'), null);
});

test('treino concluído em outro aparelho some do rascunho local', async () => {
  const db = createFakeDb(seed());
  const api = createStore(db, memoryStorage());
  await api('/workouts', POST());
  db.tables.workouts[0].finished_at = '2026-11-30T12:00:00Z';
  db.tables.workouts[0].exercises = [{ exercise_id: 1, sets: [set(50, 5)] }];
  assert.equal(await api('/workouts/active'), null);
  assert.equal((await api('/workouts')).length, 1);
});

test('humor: escalas, energia e horários de sono', async () => {
  const api = createStore(createFakeDb(seed()));
  const base = { date: '2026-11-30', depression: 1, elevation: 0, irritability: 2, anxiety: 0 };
  await rejects(api('/mood', POST({ ...base, depression: 4 })), 400);
  await rejects(api('/mood', POST({ ...base, elevation: null })), 400);
  await rejects(api('/mood', POST({ ...base, date: '30/11/2026' })), 400);
  await api('/mood', POST({ ...base, sleep_hours: '4,5', note: 'dormi pouco' }));
  // regravar o dia substitui o registro; sem horas informadas, calcula pelos horários
  const m = await api('/mood', POST({ ...base, elevation: 2, bed_time: '01:30', wake_time: '06:00', energy: 2, alcohol: true }));
  assert.deepEqual([m.elevation, m.sleep_hours, m.bed_time, m.wake_time, m.energy, m.alcohol, m.note], [2, 4.5, '01:30', '06:00', 2, true, '']);
  const other = await api('/mood', POST({ ...base, date: '2026-11-29', bed_time: '25:00', energy: '' }));
  assert.deepEqual([other.sleep_hours, other.bed_time, other.energy], [null, null, null]);
  assert.equal((await api('/mood')).length, 2);
});

test('medicações: cadastro, doses, adesão e histórico de mudanças', async () => {
  const api = createStore(createFakeDb(seed()));
  await rejects(api('/medications', POST({ name: '' })), 400);
  await rejects(api('/medications', POST({ name: 'X', times: ['25:00'] })), 400);
  const fixed = await api('/medications', POST({ name: 'Remédio A', dose: '50 mg', times: ['22:00', '08:00', '08:00'] }));
  assert.deepEqual(fixed.times, ['08:00', '22:00']);
  const prn = await api('/medications', POST({ name: 'Remédio B', as_needed: true, times: ['09:00'] }));
  assert.deepEqual(prn.times, []);

  const day = '2026-11-30';
  const first = await api('/medication-logs', POST({ medication_id: fixed.id, date: day, slot: '08:00' }));
  assert.equal(await api('/medication-logs', POST({ medication_id: fixed.id, date: day, slot: '08:00' })), null, 'mesmo horário não duplica');
  await api('/medication-logs', POST({ medication_id: prn.id, date: day }));
  await api('/medication-logs', POST({ medication_id: prn.id, date: day }));
  const logs = await api(`/medication-logs?since=${day}`);
  assert.equal(logs.length, 3);
  const meds = await api('/medications');
  assert.deepEqual(adherence(meds, logs, day, day), { expected: 2, done: 1, percent: 50 });
  assert.equal(adherence(meds, logs, '2025-12-30', '2025-12-31').percent, null, 'antes do cadastro não conta');
  await api(`/medication-logs/${first.id}`, DEL);

  await api(`/medications/${fixed.id}`, PUT({ ...fixed, dose: '100 mg', times: ['08:00'] }));
  await api(`/medications/${fixed.id}`, PUT({ ...fixed, dose: '100 mg', times: ['08:00'] })); // sem mudança: não gera evento
  await api(`/medications/${fixed.id}`, PUT({ ...fixed, dose: '100 mg', times: ['08:00'], active: false }));
  await api(`/medications/${prn.id}`, DEL);
  await api('/medication-events', POST({ date: '2026-11-01', medication_name: 'Remédio C', description: 'Suspensa pelo médico' }));
  await rejects(api('/medication-events', POST({ date: '2026-11-01', medication_name: '', description: 'x' })), 400);
  assert.deepEqual((await api('/medication-events')).map((e) => `${e.medication_name}: ${e.description}`).sort(), [
    'Remédio A: Dose: 50 mg → 100 mg · Horários: 08:00, 22:00 → 08:00',
    'Remédio A: Início · 50 mg · 08:00, 22:00',
    'Remédio A: Pausada',
    'Remédio B: Excluída',
    'Remédio B: Início · se necessário',
    'Remédio C: Suspensa pelo médico',
  ]);
  assert.equal(medicationChange({ dose: 'a', times: [], as_needed: true, active: true }, { dose: 'a', times: [], as_needed: true, active: true }), null);
});

test('hábitos: marcar uma vez por dia', async () => {
  const api = createStore(createFakeDb(seed()));
  await rejects(api('/habits', POST({ name: ' ' })), 400);
  const h = await api('/habits', POST({ name: 'Beber 2 L de água' }));
  const log = await api('/habit-logs', POST({ habit_id: h.id, date: '2026-11-30' }));
  assert.equal(await api('/habit-logs', POST({ habit_id: h.id, date: '2026-11-30' })), null);
  await api('/habit-logs', POST({ habit_id: h.id, date: '2026-11-29' }));
  assert.equal((await api('/habit-logs?since=2026-11-30')).length, 1);
  await api(`/habit-logs/${log.id}`, DEL);
  assert.equal((await api('/habit-logs?since=2026-11-01')).length, 1);
  assert.equal((await api(`/habits/${h.id}`, PUT({ name: 'Água', active: false }))).active, false);
});

test('backup: exporta tudo e restaura em uma conta vazia sem duplicar', async () => {
  const api = createStore(createFakeDb(seed()));
  const custom = await api('/exercises', POST({ name: 'Meu exercício', muscle_group: 'Peito' }));
  const routine = await api('/routines', POST({ name: 'Treino A', exercises: [{ exercise_id: custom.id }, { exercise_id: 1 }] }));
  await api('/schedule', PUT({ days: { 2: routine.id } }));
  await logWorkout(api, [{ exercise_id: custom.id, sets: [set(20, 10)] }, { exercise_id: 2, sets: [set(30, 8)] }], routine.id);
  await api('/measurements', POST({ date: '2026-11-01', weight_kg: 80 }));
  await api('/mood', POST({ date: '2026-11-30', depression: 1, elevation: 0, irritability: 0, anxiety: 1, sleep_hours: 7 }));
  const med = await api('/medications', POST({ name: 'Remédio A', times: ['08:00'] }));
  await api('/medication-logs', POST({ medication_id: med.id, date: '2026-11-30', slot: '08:00' }));
  await api('/medication-logs', POST({ medication_id: med.id, date: '2026-11-30' }));
  const habit = await api('/habits', POST({ name: 'Água' }));
  await api('/habit-logs', POST({ habit_id: habit.id, date: '2026-11-30' }));
  const backup = JSON.parse(JSON.stringify(await api('/backup')));
  assert.equal(backup.tables.workouts.length, 1);

  // outra conta: mesmos exercícios padrão, porém com ids diferentes
  const other = createFakeDb({ exercises: [
    { id: 51, user_id: null, name: 'Rosca direta', muscle_group: 'Bíceps', equipment: 'Barra' },
    { id: 52, user_id: null, name: 'Supino reto', muscle_group: 'Peito', equipment: 'Barra' },
    { id: 53, user_id: null, name: 'Esteira', muscle_group: 'Cardio', equipment: 'Máquina' },
  ] });
  const api2 = createStore(other);
  await rejects(api2('/backup/restore', POST({ foo: 1 })), 400);
  const count = await api2('/backup/restore', POST(backup));
  assert.deepEqual(count, { exercises: 1, routines: 1, workouts: 1, schedule: 1, measurements: 1, mood_entries: 1, medications: 1, medication_logs: 2, medication_events: 1, habits: 1, habit_logs: 1 });

  const [w] = await api2('/workouts');
  assert.deepEqual(w.exercise_names, ['Meu exercício', 'Rosca direta'], 'exercícios religados pelo nome');
  assert.equal(w.volume, 20 * 10 + 30 * 8);
  const [r] = await api2('/routines');
  assert.deepEqual(r.exercises.map((x) => x.name), ['Meu exercício', 'Supino reto']);
  assert.equal(r.last_done, w.started_at);
  assert.deepEqual((await api2('/schedule')).map((s) => [s.weekday, s.routine_name]), [[2, 'Treino A']]);
  assert.equal((await api2('/mood'))[0].sleep_hours, 7);
  assert.equal((await api2('/medication-logs?since=2026-11-01')).length, 2);

  // restaurar o mesmo arquivo de novo não duplica nada
  const again = await api2('/backup/restore', POST(backup));
  assert.deepEqual([again.exercises, again.routines, again.workouts, again.medications, again.medication_logs, again.medication_events, again.habits], [0, 0, 0, 0, 0, 0, 0]);
  assert.equal(other.tables.workouts.length, 1);
  assert.equal(other.tables.medication_logs.length, 2);
  assert.equal(other.tables.habit_logs.length, 1);
});
