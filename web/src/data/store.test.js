import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from './store.js';
import { createFakeDb } from './fake-db.js';
import { adherence, epley, num } from './logic.js';

const seed = () => ({
  exercises: [
    { id: 1, user_id: null, name: 'Supino reto', muscle_group: 'Peito', equipment: 'Barra' },
    { id: 2, user_id: null, name: 'Rosca direta', muscle_group: 'Bíceps', equipment: 'Barra' },
  ],
});
const rejects = (promise, status) => assert.rejects(promise, (e) => e.status === status);

test('epley e conversão de números', () => {
  assert.equal(epley(100, 1), 100);
  assert.equal(epley(100, 10), 133.3);
  assert.equal(num('82,5', 0, 2000), 82.5);
  assert.equal(num('', 0, 2000), null);
  assert.equal(num('abc', 0, 2000), null);
});

test('exercícios: personalizados, nome único e biblioteca protegida', async () => {
  const api = createStore(createFakeDb(seed()));
  const created = await api('/exercises', { method: 'POST', body: { name: 'Meu exercício', muscle_group: 'Peito', equipment: 'Cabo' } });
  assert.equal(created.is_custom, 1);
  assert.equal((await api('/exercises')).length, 3);
  await rejects(api('/exercises', { method: 'POST', body: { name: 'supino RETO' } }), 409);
  await rejects(api('/exercises', { method: 'POST', body: { name: ' ' } }), 400);
  await rejects(api('/exercises/1', { method: 'PUT', body: { name: 'Outro nome' } }), 403);
  await rejects(api('/exercises/1', { method: 'DELETE' }), 403);
  await api(`/exercises/${created.id}`, { method: 'DELETE' });
  assert.equal((await api('/exercises')).length, 2);
});

test('fluxo completo: rotina -> treino -> histórico -> recordes', async () => {
  const db = createFakeDb(seed());
  const api = createStore(db);

  const routine = await api('/routines', { method: 'POST', body: {
    name: 'Treino A',
    exercises: [
      { exercise_id: 1, target_sets: 3, target_reps: '8-12', rest_seconds: 120 },
      { exercise_id: 2, target_sets: 2, target_reps: '10', rest_seconds: 60 },
    ],
  } });
  assert.equal(routine.exercises[0].name, 'Supino reto');
  await rejects(api('/routines', { method: 'POST', body: { name: 'X', exercises: [{ exercise_id: 999 }] } }), 400);

  await api('/schedule', { method: 'PUT', body: { days: { 1: routine.id, 4: routine.id } } });
  await api('/schedule', { method: 'PUT', body: { days: { 1: routine.id } } });
  assert.deepEqual(await api('/schedule'), [{ weekday: 1, routine_id: routine.id, routine_name: 'Treino A' }]);

  const w = await api('/workouts', { method: 'POST', body: { routine_id: routine.id } });
  assert.equal(w.exercises[0].sets.length, 3);
  assert.equal(w.exercises[0].rest_seconds, 120);
  assert.equal(w.exercises[0].notes, 'Meta: 3 × 8-12');
  await rejects(api('/workouts', { method: 'POST', body: {} }), 409);
  assert.equal((await api('/workouts/active')).id, w.id);

  // finalizar sem séries concluídas é recusado e não altera nada
  await rejects(api(`/workouts/${w.id}`, { method: 'PUT', body: { ...w, finish: true } }), 400);
  assert.equal((await api('/workouts/active')).exercises.length, 2);

  w.exercises[0].sets = [
    { type: 'warmup', weight: 40, reps: 10, done: true },
    { type: 'normal', weight: '80', reps: '10', done: true }, // campos de formulário chegam como texto
    { type: 'normal', weight: '85', reps: '6', done: true },
    { type: 'normal', weight: 85, reps: null, done: false },
  ];
  // salvamento automático mantém séries pendentes
  assert.equal((await api(`/workouts/${w.id}`, { method: 'PUT', body: w })).exercises[0].sets.length, 4);

  const done = await api(`/workouts/${w.id}`, { method: 'PUT', body: { ...w, finish: true } });
  assert.ok(done.finished_at);
  assert.equal(done.exercises.length, 1, 'exercício sem séries concluídas é descartado');
  assert.equal(done.exercises[0].sets.length, 3);
  assert.equal(await api('/workouts/active'), null);

  const [summary] = await api('/workouts');
  assert.equal(summary.volume, 80 * 10 + 85 * 6);
  assert.equal(summary.sets_count, 3);
  assert.deepEqual(summary.exercise_names, ['Supino reto']);

  const stats = await api('/exercises/1/stats');
  assert.equal(stats.records.weight.value, 85);
  assert.equal(stats.records.one_rm.value, epley(80, 10));
  assert.equal(stats.history[0].volume, 1310);
  assert.equal((await api('/exercises')).find((e) => e.id === 1).times_done, 1);
  assert.equal((await api('/routines'))[0].last_done, done.started_at);

  // próximo treino mostra as séries anteriores
  const next = await api('/workouts', { method: 'POST', body: { routine_id: routine.id } });
  assert.equal(next.exercises[0].previous.length, 3);
  assert.equal(next.exercises[0].previous[1].weight, 80);
  assert.equal(next.exercises[1].previous.length, 0);

  assert.deepEqual(await api('/stats/muscles'), [{ muscle_group: 'Peito', sets: 2 }]);
  assert.deepEqual(await api('/stats/muscles?since=2999-01-01'), []);

  await api(`/workouts/${next.id}`, { method: 'DELETE' });
  await api(`/workouts/${w.id}`, { method: 'DELETE' });
  assert.deepEqual(await api('/workouts'), []);
});

test('exercício personalizado em uso não pode ser excluído', async () => {
  const api = createStore(createFakeDb(seed()));
  const ex = await api('/exercises', { method: 'POST', body: { name: 'Meu', muscle_group: 'Peito' } });
  await api('/routines', { method: 'POST', body: { name: 'R', exercises: [{ exercise_id: ex.id }] } });
  await rejects(api(`/exercises/${ex.id}`, { method: 'DELETE' }), 409);
});

test('medidas: uma por data e validação', async () => {
  const api = createStore(createFakeDb(seed()));
  await rejects(api('/measurements', { method: 'POST', body: { date: 'ontem', weight_kg: 80 } }), 400);
  await rejects(api('/measurements', { method: 'POST', body: { date: '2026-11-01' } }), 400);
  await api('/measurements', { method: 'POST', body: { date: '2026-11-01', weight_kg: '80' } });
  await api('/measurements', { method: 'POST', body: { date: '2026-11-01', weight_kg: '79,5', body_fat: 15 } });
  const all = await api('/measurements');
  assert.equal(all.length, 1);
  assert.equal(all[0].weight_kg, 79.5);
});

test('editar treino concluído: séries, data e duração', async () => {
  const api = createStore(createFakeDb(seed()));
  const w = await api('/workouts', { method: 'POST', body: {} });
  w.exercises = [{ exercise_id: 1, rest_seconds: 90, notes: '', sets: [{ type: 'normal', weight: 80, reps: 10, done: true }] }];
  const done = await api(`/workouts/${w.id}`, { method: 'PUT', body: { ...w, finish: true } });

  const edited = await api(`/workouts/${w.id}`, { method: 'PUT', body: {
    ...done,
    name: 'Corrigido',
    started_at: '2026-11-20T10:00:00.000Z',
    duration_minutes: 45,
    exercises: [
      { exercise_id: 1, sets: [{ type: 'normal', weight: '82,5', reps: 8, done: true }, { type: 'normal', weight: 85, reps: 6, done: true }] },
      { exercise_id: 2, sets: [{ type: 'normal', weight: 30, reps: 12, done: true }] },
    ],
  } });
  assert.equal(edited.name, 'Corrigido');
  assert.equal(edited.started_at, '2026-11-20T10:00:00.000Z');
  assert.equal(edited.finished_at, '2026-11-20T10:45:00.000Z');
  assert.equal(edited.exercises.length, 2);

  // os totais e recordes refletem a edição
  const [summary] = await api('/workouts');
  assert.equal(summary.duration_seconds, 45 * 60);
  assert.equal(summary.volume, 82.5 * 8 + 85 * 6 + 30 * 12);
  assert.equal((await api('/exercises/1/stats')).records.weight.value, 85);

  await rejects(api(`/workouts/${w.id}`, { method: 'PUT', body: { ...edited, exercises: [] } }), 400);
  await rejects(api(`/workouts/${w.id}`, { method: 'PUT', body: { ...edited, started_at: '2999-01-01T10:00:00Z', duration_minutes: 30 } }), 400);
  await rejects(api(`/workouts/${w.id}`, { method: 'PUT', body: { ...edited, started_at: '2026-11-20T10:00:00Z', duration_minutes: 0 } }), 400);
  assert.equal((await api(`/workouts/${w.id}`)).exercises.length, 2, 'edição recusada não altera o treino');
});

test('humor: registro diário com escalas separadas', async () => {
  const api = createStore(createFakeDb(seed()));
  const base = { date: '2026-11-30', depression: 1, elevation: 0, irritability: 2, anxiety: 0 };
  await rejects(api('/mood', { method: 'POST', body: { ...base, depression: 4 } }), 400);
  await rejects(api('/mood', { method: 'POST', body: { ...base, elevation: null } }), 400);
  await rejects(api('/mood', { method: 'POST', body: { ...base, date: '30/11/2026' } }), 400);
  await api('/mood', { method: 'POST', body: { ...base, sleep_hours: '4,5', note: 'dormi pouco' } });
  // estado misto: depressão e elevação no mesmo dia; regravar o dia substitui o registro
  await api('/mood', { method: 'POST', body: { ...base, elevation: 2, sleep_hours: 5, alcohol: true } });
  await api('/mood', { method: 'POST', body: { ...base, date: '2026-11-29', sleep_hours: '' } });
  const all = await api('/mood');
  assert.equal(all.length, 2);
  assert.equal(all[0].sleep_hours, null);
  const { id, user_id, ...today } = all[1];
  assert.deepEqual(today, { notes: '', finished_at: null, created_at: '2026-01-01T00:00:00Z', ...base, elevation: 2, sleep_hours: 5, alcohol: true, note: '' });
});

test('medicações: cadastro, doses e adesão', async () => {
  const api = createStore(createFakeDb(seed()));
  await rejects(api('/medications', { method: 'POST', body: { name: '' } }), 400);
  await rejects(api('/medications', { method: 'POST', body: { name: 'X', times: ['25:00'] } }), 400);
  const fixed = await api('/medications', { method: 'POST', body: { name: 'Remédio A', dose: '50 mg', times: ['22:00', '08:00', '08:00'] } });
  assert.deepEqual(fixed.times, ['08:00', '22:00']);
  const prn = await api('/medications', { method: 'POST', body: { name: 'Remédio B', as_needed: true, times: ['09:00'] } });
  assert.deepEqual(prn.times, []);

  const day = '2026-11-30';
  const first = await api('/medication-logs', { method: 'POST', body: { medication_id: fixed.id, date: day, slot: '08:00' } });
  assert.equal(await api('/medication-logs', { method: 'POST', body: { medication_id: fixed.id, date: day, slot: '08:00' } }), null, 'mesmo horário não duplica');
  await api('/medication-logs', { method: 'POST', body: { medication_id: prn.id, date: day } });
  await api('/medication-logs', { method: 'POST', body: { medication_id: prn.id, date: day } });
  const logs = await api(`/medication-logs?since=${day}`);
  assert.equal(logs.length, 3);
  assert.deepEqual(await api('/medication-logs?since=2026-12-01'), []);

  const meds = await api('/medications');
  assert.deepEqual(adherence(meds, logs, day, day), { expected: 2, done: 1, percent: 50 });
  assert.deepEqual(adherence(meds, logs, '2026-11-29', day), { expected: 4, done: 1, percent: 25 });
  assert.equal(adherence(meds, logs, '2025-12-30', '2025-12-31').percent, null, 'antes do cadastro não conta');

  await api(`/medication-logs/${first.id}`, { method: 'DELETE' });
  assert.equal((await api(`/medication-logs?since=${day}`)).length, 2);
  const paused = await api(`/medications/${fixed.id}`, { method: 'PUT', body: { ...fixed, active: false } });
  assert.equal(paused.active, false);
  assert.equal(adherence(await api('/medications'), [], day, day).percent, null);
});
