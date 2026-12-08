import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from './store.js';
import { createFakeDb } from './fake-db.js';
import { adherence, cycleStatus, deloadStatus, epley, medicationChange, nightsFromSegments, num, parseAppleSleep, parseSleepCsv, sleepBetween, suggestProgression, warmupSets, weekKey } from './logic.js';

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
  assert.deepEqual(suggestProgression([set(80, 12), set(80, 12)], '8-12'), { from: 80, weight: 82.5, sets: 2, reps: 12, reason: 'top' });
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
  await api('/workouts/active', PUT(w));
  assert.equal((await api('/workouts/active')).exercises[0].sets.length, 4, 'salvamento automático mantém séries pendentes');

  const { id } = await api('/workouts/active', PUT({ ...w, finish: true }));
  const done = await api(`/workouts/${id}`);
  assert.ok(done.finished_at);
  assert.deepEqual(done.exercises.map((x) => x.sets.length), [3, 0], 'exercício sem séries concluídas fica registrado como não feito');
  assert.ok(done.exercises[1].missed.length > 0);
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
  assert.deepEqual(next.exercises[0].suggestion, { from: 80, weight: 82.5, sets: 2, reps: 10, reason: 'top' });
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
  assert.deepEqual(count, { exercises: 1, routines: 1, workouts: 1, schedule: 1, measurements: 1, mood_entries: 1, medications: 1, medication_logs: 2, medication_events: 1, habits: 1, habit_logs: 1, sleep_logs: 0, day_logs: 1, activity_logs: 0, day_extras: 0, todos: 0 });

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

test('progressão com repetições em reserva, deload e aquecimento', () => {
  const rir = (weight, reps, r) => ({ ...set(weight, reps), rir: r });
  assert.equal(suggestProgression([rir(80, 9, 3), rir(80, 8, 4)], '8-12').reason, 'rir', 'dentro da faixa e com folga: sobe');
  assert.equal(suggestProgression([rir(80, 9, 3), rir(80, 8, 1)], '8-12'), null, 'uma série perto da falha: mantém');
  assert.equal(suggestProgression([rir(80, 7, 4)], '8-12'), null, 'abaixo da faixa: mantém');
  assert.equal(suggestProgression([set(80, 9)], '8-12'), null, 'sem RIR registrado: só a regra do topo');
  assert.deepEqual(suggestProgression([set(80, 9)], '8-12', { deload: true }), { from: 80, weight: 72.5, sets: 1, reps: 12, reason: 'deload' });
  assert.deepEqual(warmupSets(80).map((s) => [s.weight, s.reps, s.type]), [[40, 8, 'warmup'], [55, 4, 'warmup'], [67.5, 2, 'warmup']]);
  assert.deepEqual(warmupSets(15), [], 'carga leve não pede aquecimento progressivo');
  assert.ok(warmupSets(22.5).every((s) => s.weight < 22.5));
});

test('deload: sugerido após N semanas de treino, ativo na semana escolhida e encerrado sozinho', () => {
  const today = new Date('2026-11-30T12:00:00'); // segunda-feira
  const weeksAgo = (n) => ({ started_at: new Date(today.getTime() - n * 7 * 86400000).toISOString() });
  const seven = [1, 2, 3, 4, 5, 6, 7].map(weeksAgo);
  assert.deepEqual(deloadStatus({ every: 7 }, seven.slice(0, 6), today).due, false);
  const due = deloadStatus({ every: 7 }, seven, today);
  assert.deepEqual([due.due, due.weeks, due.active], [true, 7, false]);
  assert.equal(deloadStatus({ every: 7 }, [...seven, { started_at: today.toISOString() }], today).weeks, 7, 'a semana em curso não conta');
  assert.equal(deloadStatus({ every: 0 }, seven, today).due, false, 'desligado');
  assert.equal(deloadStatus({ every: 7, snooze: weekKey(today) }, seven, today).due, false, 'adiado nesta semana');
  assert.equal(deloadStatus({ every: 7, snooze: '2026-11-23' }, seven, today).due, true, 'adiamento da semana passada já venceu');
  assert.deepEqual([deloadStatus({ every: 7, current: weekKey(today) }, seven, today).active, deloadStatus({ every: 7, current: weekKey(today) }, seven, today).due], [true, false]);
  const after = deloadStatus({ every: 7, current: '2026-11-23' }, seven, today);
  assert.deepEqual([after.active, after.rolled.last, after.rolled.current, after.weeks], [false, '2026-11-23', null, 0], 'semana de descarga passada vira a última e zera a contagem');
});

test('treino na semana de deload: metade das séries e carga menor; metas de volume', async () => {
  const api = createStore(createFakeDb(seed()));
  const routine = await api('/routines', POST({ name: 'A', exercises: [{ exercise_id: 1, target_sets: 3, target_reps: '8-10' }, { exercise_id: 2, target_sets: 4, target_reps: '10' }] }));
  await logWorkout(api, [{ exercise_id: 1, sets: [set(80, 10), { ...set(80, 10), rir: 2 }] }, { exercise_id: 2, sets: [set(30, 10)] }], routine.id);
  assert.deepEqual(await api('/settings').then((s) => [s.deload.every, s.track_rir]), [7, true]);

  await api('/settings', PUT({ volume_targets: { Peito: 16, Costas: 14 } }));
  const t = await api('/training');
  assert.deepEqual(t.volume, [{ muscle_group: 'Peito', sets: 2, target: 16 }, { muscle_group: 'Costas', sets: 0, target: 14 }, { muscle_group: 'Bíceps', sets: 1, target: 0 }]);
  assert.equal(t.deload.active, false);

  const normal = await api('/workouts', POST({ routine_id: routine.id }));
  assert.deepEqual(normal.exercises.map((x) => x.sets.length), [3, 4]);
  assert.equal(normal.exercises[0].previous[1].rir, 2, 'RIR da última vez fica disponível');
  assert.deepEqual(normal.exercises[0].warmup.map((s) => s.weight), [42.5, 57.5, 70], 'aquecimento calculado sobre a carga sugerida (82,5)');
  assert.deepEqual(normal.exercises[1].warmup.map((s) => s.weight), [17.5, 22.5, 27.5], 'bateu a meta com 30: aquece para 32,5');
  assert.equal(normal.deload, false);
  await api('/workouts/active', DEL);

  await api('/training/deload', POST({ action: 'start' }));
  assert.equal((await api('/training')).deload.active, true);
  const light = await api('/workouts', POST({ routine_id: routine.id }));
  assert.equal(light.deload, true);
  assert.deepEqual(light.exercises.map((x) => x.sets.length), [2, 2], 'metade das séries, arredondando para cima');
  assert.deepEqual([light.exercises[0].suggestion.weight, light.exercises[0].suggestion.reason], [72.5, 'deload']);
  assert.deepEqual(light.exercises[0].warmup, []);
  await api('/training/deload', POST({ action: 'stop' }));
  assert.equal((await api('/training')).deload.active, false);
  await api('/training/deload', POST({ every: 6 }));
  assert.equal((await api('/settings')).deload.every, 6);
  assert.deepEqual((await api('/settings')).volume_targets, { Peito: 16, Costas: 14 }, 'mexer no deload não apaga as outras preferências');
});

test('sono importado: Apple Saúde, CSV e gravação por noite', async () => {
  const rec = (start, end, value) => `<Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Relógio" startDate="${start} +0000" endDate="${end} +0000" value="HKCategoryValueSleepAnalysis${value}"/>`;
  const xml = [
    '<Record type="HKQuantityTypeIdentifierStepCount" startDate="2026-11-29 10:00:00 +0000" endDate="2026-11-29 10:05:00 +0000" value="300"/>',
    rec('2026-11-29 23:30:00', '2026-11-30 07:00:00', 'InBed'),
    rec('2026-11-29 23:45:00', '2026-11-30 03:00:00', 'AsleepCore'),
    rec('2026-11-30 03:00:00', '2026-11-30 03:30:00', 'Awake'),
    rec('2026-11-30 03:30:00', '2026-11-30 06:45:00', 'AsleepREM'),
    rec('2026-11-30 00:00:00', '2026-11-30 02:00:00', 'AsleepCore'), // sobreposto (celular e relógio): não conta em dobro
    rec('2026-11-30 14:00:00', '2026-11-30 15:00:00', 'AsleepCore'), // cochilo da tarde: ignorado
    rec('2026-11-28 22:00:00', '2026-11-29 06:00:00', 'InBed'), // só "na cama": usa o intervalo
  ].join('\n');
  const nights = nightsFromSegments(parseAppleSleep(xml));
  assert.deepEqual(nights, [
    { date: '2026-11-29', hours: 8, bed_time: '22:00', wake_time: '06:00' },
    { date: '2026-11-30', hours: 6.5, bed_time: '23:30', wake_time: '07:00' },
  ]);
  assert.deepEqual(parseSleepCsv('data;deitou;acordou;horas\n30/11/2026;23:30;07:00;\n2026-11-29;;;6,5\nlixo;;;\n2026-11-28,22:00,05:30,7.25'), [
    { date: '2026-11-30', hours: 7.5, bed_time: '23:30', wake_time: '07:00' },
    { date: '2026-11-29', hours: 6.5, bed_time: null, wake_time: null },
    { date: '2026-11-28', hours: 7.25, bed_time: '22:00', wake_time: '05:30' },
  ]);

  const api = createStore(createFakeDb(seed()));
  await rejects(api('/sleep/import', POST({ nights: [] })), 400);
  assert.deepEqual(await api('/sleep/import', POST({ nights, source: 'Apple Saúde' })), { nights: 2, from: '2026-11-29', to: '2026-11-30' });
  await api('/sleep/import', POST({ nights: [{ date: '2026-11-30', hours: 7 }], source: 'CSV' }));
  const saved = await api('/sleep');
  assert.deepEqual(saved.map((n) => [n.date, n.hours, n.source]), [['2026-11-29', 8, 'Apple Saúde'], ['2026-11-30', 7, 'CSV']], 'reimportar a mesma noite substitui');
});

test('plano de treino: atualiza rotinas de mesmo nome e completa preferências sem apagar as da pessoa', async () => {
  const api = createStore(createFakeDb(seed()));
  const old = await api('/routines', POST({ name: 'Treino A', notes: 'antigo', exercises: [{ exercise_id: 1 }] }));
  await api('/settings', PUT({ exercise_notes: { 1: { note: 'minha anotação', url: '' } }, substitutes: { 1: ['Meu_Sub'] }, volume_targets: { Peito: 20 } }));
  const name = (await api('/exercises')).find((e) => e.id === 1).name;
  const plan = { app: 'treinos', kind: 'plano', tables: {
    exercises: [{ id: 901, name, muscle_group: 'Peito', equipment: 'Barra' }, { id: 902, name: 'Exercício novo do plano', muscle_group: 'Costas', equipment: 'Cabo' }],
    routines: [{ id: 7, name: 'Treino A', notes: 'novo', exercises: [{ exercise_id: 902, target_sets: 4, target_reps: '6-10', rest_seconds: 150 }, { exercise_id: 901, target_sets: 3 }] }],
    schedule: [{ weekday: 1, routine_id: 7 }],
    user_settings: [{ data: {
      exercise_notes: { 901: { note: 'do plano', url: '' }, 902: { note: 'cotovelos junto ao corpo', url: '' } },
      routine_folders: { 7: 'Hipertrofia' }, substitutes: { 901: ['Sub_Do_Plano', 'Meu_Sub'], 902: ['Outro'] }, volume_targets: { Peito: 16, Costas: 14 },
    } }],
  } };
  const count = await api('/backup/restore', POST(plan));
  assert.deepEqual([count.exercises, count.routines], [1, 1]);
  const routines = await api('/routines');
  assert.equal(routines.length, 1, 'a rotina existente é atualizada, não duplicada');
  assert.equal(routines[0].id, old.id);
  assert.equal(routines[0].notes, 'novo');
  assert.deepEqual(routines[0].exercises.map((x) => x.name), ['Exercício novo do plano', name]);
  const created = routines[0].exercises[0].exercise_id;
  const prefs = await api('/settings');
  assert.equal(prefs.exercise_notes[1].note, 'minha anotação', 'anotação já escrita é mantida');
  assert.equal(prefs.exercise_notes[created].note, 'cotovelos junto ao corpo');
  assert.deepEqual(prefs.substitutes[1], ['Meu_Sub', 'Sub_Do_Plano']);
  assert.deepEqual(prefs.substitutes[created], ['Outro']);
  assert.deepEqual(prefs.volume_targets, { Peito: 20, Costas: 14 });
  assert.equal(prefs.routine_folders[old.id], 'Hipertrofia');
  assert.deepEqual((await api('/schedule')).map((s) => [s.weekday, s.routine_name]), [[1, 'Treino A']]);
});

test('check-in da manhã, checkout da noite e tarefas', async () => {
  const api = createStore(createFakeDb(seed()));
  const d = new Date();
  const day = (off) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + off); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
  const today = day(0);

  // manhã: sono vai para o registro de sono; "como acordou" fica no registro do dia
  const morning = await api('/checkin', POST({ date: today, bed_time: '23:30', wake_time: '07:00', wake_feeling: 1 }));
  assert.equal(morning.wake_feeling, 1);
  assert.ok(morning.checkin_at);
  assert.deepEqual((await api('/sleep')).map((n) => [n.date, n.hours, n.source]), [[today, 7.5, 'manual']]);
  assert.equal((await api('/mood')).length, 0, 'o check-in não cria registro de humor');

  // noite: humor e produtividade; o que foi respondido de manhã é preservado
  await api('/mood', POST({ date: today, depression: 0, elevation: 1, irritability: 0, anxiety: 1, productivity: 2 }));
  const [log] = await api('/days');
  assert.deepEqual([log.wake_feeling, log.productivity, !!log.checkin_at, !!log.checkout_at], [1, 2, true, true]);

  // refazer o check-in com outro sono atualiza também o registro de humor do dia
  await api('/checkin', POST({ date: today, sleep_hours: 6, wake_feeling: -1 }));
  assert.equal((await api('/mood'))[0].sleep_hours, 6);
  assert.deepEqual([(await api('/days'))[0].wake_feeling, (await api('/days'))[0].productivity], [-1, 2]);
  // check-in sem informar sono não apaga o sono já registrado
  await api('/checkin', POST({ date: today, wake_feeling: 0 }));
  assert.equal((await api('/sleep'))[0].hours, 6);

  // tarefas
  await rejects(api('/todos', POST({ text: '  ' })), 400);
  const old = await api('/todos', POST({ text: 'Resolvida ontem', date: day(-1) }));
  const kept = await api('/todos', POST({ text: 'Ligar para o contador', date: day(-1) }));
  const tomorrow = await api('/todos', POST({ text: 'Reunião das 10h', date: day(1) }));
  await api(`/todos/${old.id}`, PUT({ done: true }));
  assert.equal((await api('/todos')).find((t) => t.id === old.id).date, today, 'resolvida hoje: continua visível hoje');
  await api(`/todos/${old.id}`, PUT({ date: day(-1) })); // simula a virada do dia
  assert.deepEqual((await api('/todos')).map((t) => t.text), ['Ligar para o contador', 'Reunião das 10h'], 'resolvida em dia anterior some; a aberta continua');
  await api(`/todos/${kept.id}`, DEL);
  assert.deepEqual((await api('/todos')).map((t) => t.id), [tomorrow.id]);
  const backup = await api('/backup');
  assert.deepEqual([backup.tables.todos.length, backup.tables.day_logs.length], [1, 1]);
});

test('séries por tempo, exercício unilateral, recordes por faixa e ciclo de treino', async () => {
  const api = createStore(createFakeDb(seed()));
  await logWorkout(api, [
    { exercise_id: 1, mode: 'side', sets: [set(20, 10), set(22, 8)] },
    { exercise_id: 2, mode: 'time', sets: [{ type: 'normal', weight: null, reps: null, seconds: 45, done: true }] },
  ]);
  const [w] = await api('/workouts');
  assert.equal(w.volume, (20 * 10 + 22 * 8) * 2, 'unilateral conta os dois lados');
  const full = await api(`/workouts/${w.id}`);
  assert.deepEqual([full.exercises[0].mode, full.exercises[1].mode, full.exercises[1].sets[0].seconds], ['side', 'time', 45]);
  const stats = await api('/exercises/1/stats');
  assert.deepEqual(stats.rep_records.map((r) => [r.reps, r.weight]), [[1, 22], [3, 22], [5, 22], [8, 22], [10, 20]]);
  assert.equal((await api('/exercises/2/stats')).records.seconds.value, 45);

  assert.equal((await api('/training')).cycle, null);
  await api('/training/cycle', POST({ preset: '3+1' }));
  const t = await api('/training');
  assert.deepEqual([t.cycle.index, t.cycle.total, t.cycle.week.name, t.deload.active, t.deload.due], [0, 4, 'Base', false, false]);
  assert.equal(cycleStatus({ preset: '3+1', start: '2026-11-02' }, new Date('2026-11-25T12:00:00')).week.deload, true, '4ª semana é deload');
  assert.equal(cycleStatus({ preset: '3+1', start: '2026-11-02' }, new Date('2026-12-01T12:00:00')).index, 0, 'o ciclo recomeça');
  await api('/training/cycle', POST({ preset: '' }));
  assert.equal((await api('/training')).cycle, null);
});

test('importação de atividade: grava por dia e não troca um peso registrado à mão', async () => {
  const api = createStore(createFakeDb(seed()));
  await api('/measurements', POST({ date: '2026-11-29', weight_kg: 81 }));
  const r = await api('/activity/import', POST({ source: 'Apple Saúde', days: [{ date: '2026-11-29', steps: 7000.4, avg_hr: 70 }, { date: '2026-11-30', resting_hr: 55 }, { date: '2026-11-28' }], weights: [{ date: '2026-11-29', weight_kg: 79 }, { date: '2026-11-30', weight_kg: 80 }] }));
  assert.deepEqual(r, { days: 2, weights: 1 });
  assert.deepEqual((await api('/activity')).map((a) => [a.date, a.steps, a.resting_hr]), [['2026-11-29', 7000, null], ['2026-11-30', null, 55]]);
  assert.deepEqual((await api('/measurements')).map((m) => [m.date, m.weight_kg]), [['2026-11-29', 81], ['2026-11-30', 80]]);
});

test('tarefa que se repete com horário fixo já nasce na agenda', async () => {
  const api = createStore(createFakeDb(seed()));
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  await api('/settings', PUT({ todo_recurring: [{ id: 1, text: 'Conferir a agenda', days: [0, 1, 2, 3, 4, 5, 6], start: 510, dur: 15, remind: 5, last: null }, { id: 2, text: 'Outra', days: [(d.getDay() + 1) % 7], last: null }] }));
  const list = await api('/todos');
  assert.deepEqual(list.map((t) => t.text), ['Conferir a agenda'], 'só a que vale hoje');
  assert.deepEqual((await api('/settings')).todo_plan[list[0].id], { date: today, start: 510, dur: 15, remind: 5 });
  assert.equal((await api('/todos')).length, 1, 'não duplica ao reabrir');
});

test('recorrência quinzenal e mensal: entram na data certa e recuperam o dia perdido', async () => {
  const { ruleDue } = await import('./logic.js');
  const weekly = { days: [1, 3], last: '2026-11-30' };
  assert.deepEqual(['2026-11-30', '2026-12-01', '2026-12-02'].map((d) => ruleDue(weekly, d)), [false, false, true], 'semanal: só no próprio dia');
  const bi = { freq: 'biweekly', anchor: '2026-12-01', last: '2026-12-01', days: [] };
  assert.deepEqual(['2026-12-01', '2026-12-08', '2026-12-14', '2026-12-15', '2026-12-17'].map((d) => ruleDue(bi, d)), [false, false, false, true, true], 'quinzenal: no 15º dia; se perdeu, entra depois');
  assert.equal(ruleDue({ ...bi, last: '2026-12-15' }, '2026-12-17'), false, 'já gerou neste ciclo');
  assert.equal(ruleDue({ ...bi, last: '2026-12-15' }, '2026-12-29'), true);
  const mo = { freq: 'monthly', day: 5, last: '2026-11-05', days: [] };
  assert.deepEqual(['2026-12-04', '2026-12-05', '2026-12-09'].map((d) => ruleDue(mo, d)), [false, true, true]);
  assert.equal(ruleDue({ ...mo, last: '2026-12-05' }, '2026-12-09'), false);
  const end = { freq: 'monthly', day: 31, last: '2027-01-31', days: [] };
  assert.equal(ruleDue(end, '2027-02-27'), false);
  assert.equal(ruleDue(end, '2027-02-28'), true, 'dia 31 em fevereiro: último dia do mês');
  assert.equal(ruleDue({ freq: 'biweekly', days: [] }, '2026-12-01'), false, 'sem data inicial: não gera');
});

test('recorrência não acumula: a ocorrência nova é absorvida pela que ainda está aberta', async () => {
  const api = createStore(createFakeDb(seed()));
  const d = new Date();
  const key = (off) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + off); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
  // ficou aberta desde ontem, com o horário de ontem na agenda
  const old = await api('/todos', POST({ text: 'Conferir a agenda', date: key(-1) }));
  await api('/settings', PUT({
    todo_plan: { [old.id]: { date: key(-1), start: 510, dur: 15, remind: 5 } },
    todo_recurring: [{ id: 1, text: 'Conferir a agenda', days: [0, 1, 2, 3, 4, 5, 6], start: 510, dur: 15, remind: 5, last: key(-1) }],
  }));
  const list = await api('/todos');
  assert.deepEqual(list.map((t) => t.id), [old.id], 'continua sendo uma só');
  const prefs = await api('/settings');
  assert.equal(prefs.todo_plan[old.id].date, key(0), 'a que já existia assume o horário de hoje');
  assert.equal(prefs.todo_recurring[0].last, key(0));
  // concluída hoje: amanhã nasce uma nova (aqui, só confere que hoje não volta)
  await api(`/todos/${old.id}`, PUT({ done: true }));
  assert.equal((await api('/todos')).filter((t) => !t.done).length, 0);
});

test('checkout guarda os sinais do dia e a libido à parte, sem mexer no registro de humor', async () => {
  const api = createStore(createFakeDb(seed()));
  const base = { date: '2026-12-01', depression: 0, elevation: 1, irritability: 0, anxiety: 0 };
  await api('/mood', POST(base));
  assert.deepEqual(await api('/extras'), [], 'checkout antigo, sem as telas novas: nada é criado');
  await api('/mood', POST({ ...base, signals: ['racing', 'inventado', 'racing'], libido: 2, libido_risk: true, harm: false }));
  const [x] = await api('/extras');
  assert.deepEqual([x.date, x.data], ['2026-12-01', { signals: ['racing'], libido: 2, libido_risk: true, harm: false }]);
  await api('/mood', POST({ ...base, signals: [], libido: null }));
  assert.deepEqual((await api('/extras'))[0].data, { signals: [], libido: null, libido_risk: false, harm: false }, 'editar o checkout atualiza');
  assert.equal((await api('/backup')).tables.day_extras.length, 1);
});

test('medidas: circunferências extras acompanham o registro e não apagam os sinais do checkout', async () => {
  const api = createStore(createFakeDb(seed()));
  await api('/mood', POST({ date: '2026-12-01', depression: 0, elevation: 0, irritability: 0, anxiety: 0, signals: ['racing'], libido: 1 }));
  const saved = await api('/measurements', POST({ date: '2026-12-01', weight_kg: 81.2, waist_cm: 84.5, chest_cm: 102, arm_cm: '38', thigh_cm: '' }));
  assert.deepEqual([saved.weight_kg, saved.chest_cm, saved.arm_cm], [81.2, 102, 38]);
  const [m] = (await api('/measurements')).filter((x) => x.date === '2026-12-01');
  assert.deepEqual([m.waist_cm, m.chest_cm, m.arm_cm, m.thigh_cm, m.hip_cm], [84.5, 102, 38, null, null]);
  const [x] = await api('/extras');
  assert.deepEqual(x.data.signals, ['racing'], 'o checkout continua lá');
  await api('/mood', POST({ date: '2026-12-01', depression: 0, elevation: 0, irritability: 0, anxiety: 0, signals: [], libido: null }));
  assert.equal((await api('/measurements')).find((r) => r.date === '2026-12-01').chest_cm, 102, 'refazer o checkout não apaga as medidas');
  // só fita, sem balança
  await api('/measurements', POST({ date: '2026-12-02', hip_cm: 98 }));
  assert.equal((await api('/measurements')).find((r) => r.date === '2026-12-02').hip_cm, 98);
  await assert.rejects(api('/measurements', POST({ date: '2026-12-03' })), /ao menos uma medida/);
  await api(`/measurements/${m.id}`, { method: 'DELETE' });
  assert.equal((await api('/extras')).find((r) => r.date === '2026-12-01').data.signals.length, 0);
  assert.deepEqual((await api('/extras')).find((r) => r.date === '2026-12-01').data.body, {});
});

test('treino concluído guarda também o que ficou sem fazer (séries e exercícios inteiros)', async () => {
  const api = createStore(createFakeDb(seed()));
  const [a, b] = (await api('/exercises')).slice(0, 2);
  const mk = await api('/exercises', POST({ name: 'Extra de teste', muscle_group: 'Peito', equipment: 'Barra' }));
  await api('/workouts', POST({ name: 'Teste' }));
  const body = { name: 'Teste', exercises: [
    { exercise_id: a.id, sets: [{ weight: 50, reps: 10, done: true }, { weight: 50, reps: 10, done: false }, { done: false }] },
    { exercise_id: (b ?? mk).id, sets: [{ weight: 30, reps: 12, done: false }, { weight: 30, reps: 12, done: false }] },
  ] };
  const { id } = await api('/workouts/active', { method: 'PUT', body: { ...body, finish: true } });
  const w = await api(`/workouts/${id}`);
  assert.deepEqual(w.exercises.map((x) => [x.sets.length, (x.missed ?? []).length]), [[1, 2], [0, 2]]);
  assert.deepEqual(w.exercises[0].missed[0], { type: 'normal', weight: 50, reps: 10 });
  const s = (await api('/workouts')).find((x) => x.id === id);
  assert.deepEqual([s.sets_count, s.missed_sets, s.missed_exercises, s.exercise_names.length, s.volume], [1, 2 + 2, 1, 1, 500], 'resumo e volume contam só o que foi feito');
  // o exercício inteiro sem fazer não conta como "feito" nem vira referência de carga
  const other = (await api('/exercises')).find((e) => e.id === (b ?? mk).id);
  const before = other.times_done;
  assert.equal((await api(`/exercises/${other.id}/stats`)).history?.some((h) => h.workout_id === id) ?? false, false);
  assert.equal(before, (await api('/exercises')).find((e) => e.id === other.id).times_done);
  // corrigir o treino mantém o que estava registrado como não feito
  const edited = await api(`/workouts/${id}`, { method: 'PUT', body: { name: 'Teste', exercises: w.exercises.map((x) => ({ ...x, sets: x.sets.map((t) => ({ ...t, done: true })) })) } });
  assert.deepEqual(edited.exercises.map((x) => (x.missed ?? []).length), [2, 2]);
});

test('treinos antigos: o que a rotina previa e não foi feito é marcado uma única vez', async () => {
  const api = createStore(createFakeDb(seed()));
  const [a, b, c] = await Promise.all(['Um', 'Dois', 'Três'].map((n) => api('/exercises', POST({ name: `Antigo ${n}`, muscle_group: 'Peito', equipment: 'Barra' }))));
  const routine = await api('/routines', POST({ name: 'Antiga', exercises: [{ exercise_id: a.id, target_sets: 3 }, { exercise_id: b.id, target_sets: 2 }, { exercise_id: c.id, target_sets: 2 }] }));
  await api('/workouts', POST({ routine_id: routine.id }));
  const active = await api('/workouts/active');
  // "treino antigo": fez 2 de 3 no primeiro, trocou o segundo por outro exercício e pulou o terceiro; sem o campo missed
  const sub = await api('/exercises', POST({ name: 'Antigo substituto', muscle_group: 'Peito', equipment: 'Halteres' }));
  const { id } = await api('/workouts/active', PUT({ name: active.name, finish: true, exercises: [
    { exercise_id: a.id, sets: [{ weight: 50, reps: 10, done: true }, { weight: 50, reps: 9, done: true }] },
    { exercise_id: sub.id, replaced: 'Antigo Dois', sets: [{ weight: 20, reps: 12, done: true }, { weight: 20, reps: 12, done: true }] },
  ] }));
  assert.equal((await api(`/workouts/${id}`)).exercises.some((x) => x.missed), false);
  const first = await api('/workouts/backfill-missed', { method: 'POST' });
  assert.ok(first.updated >= 1);
  const w = await api(`/workouts/${id}`);
  assert.deepEqual(w.exercises.map((x) => [x.name, x.sets.length, (x.missed ?? []).length]), [['Antigo Um', 2, 1], ['Antigo substituto', 2, 0], ['Antigo Três', 0, 2]]);
  assert.deepEqual(await api('/workouts/backfill-missed', { method: 'POST' }), { updated: 0, skipped: true }, 'não roda de novo');
});

test('tarefas concluídas em dias anteriores ficam gravadas e saem só da lista', async () => {
  const api = createStore(createFakeDb(seed()));
  const d = new Date();
  const key = (off) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + off); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
  const t = await api('/todos', POST({ text: 'Pagar a conta', date: key(0) }));
  await api(`/todos/${t.id}`, PUT({ done: true }));
  assert.equal((await api('/todos')).length, 1, 'concluída hoje continua na lista de hoje');
  const store = createFakeDb(seed());
  const api2 = createStore(store);
  const old = await api2('/todos', POST({ text: 'Levar o carro', date: key(-1) }));
  await api2(`/todos/${old.id}`, PUT({ done: true }));
  await api2(`/todos/${old.id}`, PUT({ date: key(-1) }));
  assert.deepEqual((await api2('/todos')).map((x) => x.id), [], 'sai da lista do dia');
  assert.deepEqual((await api2('/todos')).length, 0, 'e não é apagada ao recarregar');
  assert.deepEqual((await api2(`/todos-history?since=${key(-7)}`)).map((x) => [x.text, x.date]), [['Levar o carro', key(-1)]]);
});

test('adesão: mexer na rotina ou na agenda grava a versão do plano, sem perder o plano de antes', async () => {
  const api = createStore(createFakeDb(seed()));
  const r = await api('/routines', POST({ name: 'A', exercises: [{ exercise_id: 1, target_sets: 3, target_reps: '8-10' }] }));
  await api('/schedule', PUT({ days: { 1: r.id, 3: r.id } }));
  let h = (await api('/settings')).plan_history;
  // Tudo no mesmo dia: a versão inicial (antes de existir plano) e a de hoje.
  assert.equal(h.length, 2);
  assert.deepEqual(h.at(-1).days, { 1: r.id, 3: r.id });
  assert.deepEqual(h.at(-1).routines[r.id], [[1, 3, '8-10', null]]);
  // Salvar sem mudar nada não cria versão; mudar a carga cria (no mesmo dia, substitui a de hoje).
  await api(`/routines/${r.id}`, PUT({ name: 'A', exercises: [{ exercise_id: 1, target_sets: 3, target_reps: '8-10' }] }));
  assert.equal((await api('/settings')).plan_history.length, 2);
  await api(`/routines/${r.id}`, PUT({ name: 'A', exercises: [{ exercise_id: 1, target_sets: 3, target_reps: '8-10', target_weight: 80 }] }));
  h = (await api('/settings')).plan_history;
  assert.equal(h.length, 2);
  assert.deepEqual(h.at(-1).routines[r.id], [[1, 3, '8-10', 80]]);
  // A tela de adesão lê essas versões e traz as quatro partes.
  const weeks = await api('/training/adherence');
  assert.equal(weeks.length, 6);
  assert.deepEqual(Object.keys(weeks.at(-1).parts), ['workouts', 'sets', 'reps', 'loads']);
});

test('trocar de rotina: a nova assume os dias da antiga e a antiga vai para a reserva ou é apagada', async () => {
  const api = createStore(createFakeDb(seed()));
  const ex = [{ exercise_id: 1, target_sets: 3, target_reps: '8-10' }];
  const a = await api('/routines', POST({ name: 'A', exercises: ex }));
  const b = await api('/routines', POST({ name: 'B', exercises: ex }));
  await api('/schedule', PUT({ days: { 1: a.id, 3: b.id, 5: a.id } }));
  // Reserva: a antiga some da agenda, continua existindo e a nova fica com os dias dela.
  const n = await api('/routines', POST({ name: 'A novo', exercises: ex }));
  await api(`/routines/${n.id}/replace`, POST({ old_id: a.id }));
  assert.deepEqual((await api('/schedule')).map((s) => [s.weekday, s.routine_id]), [[1, n.id], [3, b.id], [5, n.id]]);
  assert.deepEqual((await api('/routines')).map((r) => [r.name, r.reserve]), [['A', true], ['A novo', false], ['B', false]]);
  // Voltar da reserva não mexe na agenda; mandar para a reserva tira dos dias.
  assert.equal((await api(`/routines/${a.id}/reserve`, POST({ on: false }))).reserve, false);
  await api(`/routines/${b.id}/reserve`, POST());
  assert.deepEqual((await api('/schedule')).map((s) => s.weekday), [1, 5]);
  // Apagar a antiga e deixar os dias vazios.
  const m = await api('/routines', POST({ name: 'C', exercises: ex }));
  await api(`/routines/${m.id}/replace`, POST({ old_id: n.id, old: 'delete', days: 'clear' }));
  assert.deepEqual(await api('/schedule'), []);
  assert.deepEqual((await api('/routines')).map((r) => r.name), ['A', 'B', 'C']);
  assert.deepEqual((await api('/settings')).routine_reserve, [b.id]);
  await rejects(api(`/routines/${m.id}/replace`, POST({ old_id: m.id })), 400);
  await rejects(api(`/routines/${m.id}/replace`, POST({ old_id: 999 })), 404);
});
