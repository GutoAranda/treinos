import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from './db.js';
import { createApp, epley } from './app.js';

let server, base;
const api = async (method, path, body) => {
  const res = await fetch(base + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: res.status === 204 ? null : await res.json() };
};

before(async () => {
  const app = createApp(openDb(':memory:'));
  await new Promise((ok) => { server = app.listen(0, '127.0.0.1', ok); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('epley', () => {
  assert.equal(epley(100, 1), 100);
  assert.equal(epley(100, 10), 133.3);
});

test('biblioteca vem preenchida e aceita exercício personalizado', async () => {
  const list = await api('GET', '/api/exercises');
  assert.ok(list.body.length > 50);
  const created = await api('POST', '/api/exercises', { name: 'Meu exercício', muscle_group: 'Peito', equipment: 'Cabo' });
  assert.equal(created.status, 201);
  assert.equal(created.body.is_custom, 1);
  assert.equal((await api('POST', '/api/exercises', { name: 'meu exercício' })).status, 409);
  assert.equal((await api('POST', '/api/exercises', { name: ' ' })).status, 400);
});

test('fluxo completo: rotina -> treino -> histórico -> recordes', async () => {
  const exs = (await api('GET', '/api/exercises')).body;
  const supino = exs.find((e) => e.name === 'Supino reto');
  const rosca = exs.find((e) => e.name === 'Rosca direta');

  const routine = await api('POST', '/api/routines', {
    name: 'Treino A',
    exercises: [
      { exercise_id: supino.id, target_sets: 3, target_reps: '8-12', rest_seconds: 120 },
      { exercise_id: rosca.id, target_sets: 2, target_reps: '10', rest_seconds: 60 },
    ],
  });
  assert.equal(routine.status, 201);
  assert.equal(routine.body.exercises.length, 2);

  await api('PUT', '/api/schedule', { days: { 1: routine.body.id, 4: routine.body.id } });
  assert.deepEqual((await api('GET', '/api/schedule')).body.map((s) => s.weekday), [1, 4]);

  const started = await api('POST', '/api/workouts', { routine_id: routine.body.id });
  assert.equal(started.status, 201);
  assert.equal(started.body.exercises[0].sets.length, 3);
  assert.equal(started.body.exercises[0].rest_seconds, 120);
  assert.equal((await api('POST', '/api/workouts', {})).status, 409);
  assert.equal((await api('GET', '/api/workouts/active')).body.id, started.body.id);

  const w = started.body;
  // finalizar sem séries concluídas é recusado e não altera nada
  assert.equal((await api('PUT', `/api/workouts/${w.id}`, { ...w, finish: true })).status, 400);
  assert.equal((await api('GET', '/api/workouts/active')).body.exercises.length, 2);

  w.exercises[0].sets = [
    { type: 'warmup', weight: 40, reps: 10, done: true },
    { type: 'normal', weight: 80, reps: 10, done: true },
    { type: 'normal', weight: 85, reps: 6, done: true },
    { type: 'normal', weight: 85, reps: null, done: false },
  ];
  const finished = await api('PUT', `/api/workouts/${w.id}`, { ...w, finish: true });
  assert.equal(finished.status, 200);
  assert.ok(finished.body.finished_at);
  assert.equal(finished.body.exercises.length, 1, 'exercício sem séries concluídas é descartado');
  assert.equal(finished.body.exercises[0].sets.length, 3);
  assert.equal((await api('GET', '/api/workouts/active')).body, null);

  const list = (await api('GET', '/api/workouts')).body;
  assert.equal(list.length, 1);
  assert.equal(list[0].volume, 80 * 10 + 85 * 6);
  assert.equal(list[0].sets_count, 3);
  assert.deepEqual(list[0].exercise_names, ['Supino reto']);

  const stats = (await api('GET', `/api/exercises/${supino.id}/stats`)).body;
  assert.equal(stats.records.weight.value, 85);
  assert.equal(stats.records.one_rm.value, epley(80, 10));
  assert.equal(stats.history[0].volume, 1310);

  // próximo treino mostra as séries anteriores
  const next = (await api('POST', '/api/workouts', { routine_id: routine.body.id })).body;
  assert.equal(next.exercises[0].previous.length, 3);
  assert.equal(next.exercises[0].previous[1].weight, 80);
  assert.equal(next.exercises[1].previous.length, 0);

  const muscles = (await api('GET', '/api/stats/muscles')).body;
  assert.deepEqual(muscles, [{ muscle_group: 'Peito', sets: 2 }]);

  assert.equal((await api('DELETE', `/api/exercises/${supino.id}`)).status, 409);
  assert.equal((await api('DELETE', `/api/workouts/${next.id}`)).status, 204);
});

test('medidas: upsert por data e validação', async () => {
  assert.equal((await api('POST', '/api/measurements', { date: 'ontem', weight_kg: 80 })).status, 400);
  assert.equal((await api('POST', '/api/measurements', { date: '2026-11-01' })).status, 400);
  await api('POST', '/api/measurements', { date: '2026-11-01', weight_kg: 80 });
  await api('POST', '/api/measurements', { date: '2026-11-01', weight_kg: 79.5, body_fat: 15 });
  const all = (await api('GET', '/api/measurements')).body;
  assert.equal(all.length, 1);
  assert.equal(all[0].weight_kg, 79.5);
});
