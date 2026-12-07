import test from 'node:test';
import assert from 'node:assert/strict';
import { planAdherence, setText, trainingReport } from './report.js';

const s = (weight, reps, extra = {}) => ({ type: 'normal', weight, reps, done: true, ...extra });
const wk = (id, date, exercises, name = 'Treino A') => ({ id, name, notes: '', started_at: `${date}T18:00:00`, finished_at: `${date}T19:00:00`, exercises });
// Segunda 30/11 a domingo 06/12/2026; agenda: segunda, quarta e sexta.
const schedule = [{ weekday: 1, routine_id: 1 }, { weekday: 3, routine_id: 1 }, { weekday: 5, routine_id: 1 }];
const finished = [
  wk(1, '2026-11-25', [{ exercise_id: 7, sets: [s(80, 10), s(80, 9)] }]),
  wk(2, '2026-11-30', [{ exercise_id: 7, sets: [s(40, 10, { type: 'warmup' }), s(82.5, 8), s(80, 8), s(77.5, 8)], missed: [{}] }]),
  wk(3, '2026-12-02', [{ exercise_id: 7, sets: [s(82.5, 9)] }, { exercise_id: 8, sets: [], missed: [{}, {}, {}] }]),
];
const period = { from: '2026-11-30', to: '2026-12-06', today: new Date('2026-12-07T10:00:00') };

test('adesão: treinos previstos na agenda, séries planejadas e cargas contra a sessão anterior', () => {
  const a = planAdherence({ finished, schedule, ...period });
  assert.deepEqual(a.workouts, { done: 2, planned: 3 });
  assert.deepEqual(a.sets, { done: 4, planned: 8 }); // aquecimento fora; 1 + 3 séries não feitas
  // 30/11 contra 80 kg: 82,5 e 80 cumprem, 77,5 não. 02/12 contra 82,5: cumpre.
  assert.deepEqual(a.loads, { kept: 3, total: 4, byRoutine: 0 });
  assert.deepEqual(a.records, [{ exercise_id: 7, date: '2026-11-30' }, { exercise_id: 7, date: '2026-12-02' }]);
});

test('adesão: período em andamento só conta os dias previstos até hoje', () => {
  assert.equal(planAdherence({ finished, schedule, from: '2026-11-30', to: '2026-12-06', today: new Date('2026-12-02T10:00:00') }).workouts.planned, 2);
  // O treino de hoje só conta como previsto depois de feito.
  assert.equal(planAdherence({ finished: finished.slice(0, 2), schedule, from: '2026-11-30', to: '2026-12-06', today: new Date('2026-12-02T10:00:00') }).workouts.planned, 1);
});

test('relatório: traz adesão, plano, evolução e sessões, e nada além de treino', () => {
  const exById = new Map([[7, { name: 'Supino reto', muscle_group: 'Peito' }], [8, { name: 'Tríceps corda', muscle_group: 'Tríceps' }]]);
  const routines = [{ id: 1, name: 'Treino A', exercises: [{ exercise_id: 7, target_sets: 4, target_reps: '8-10', rest_seconds: 120 }] }];
  const text = trainingReport({ finished, routines, schedule, exById, ...period });
  assert.match(text, /# Relatório de treino: 30\/11\/2026 a 06\/12\/2026/);
  assert.match(text, /- Treinos: 2 feitos de 3 previstos na agenda \(67%\)/);
  assert.match(text, /- Séries: 4 feitas de 8 planejadas nos treinos realizados \(50%\)/);
  assert.match(text, /- Cargas: 3 de 4 séries com carga igual ou maior que a planejada \(75%\)/);
  assert.match(text, /Agenda semanal: seg Treino A; qua Treino A; sex Treino A\./);
  assert.match(text, /- Supino reto: 4 séries de 8-10, descanso 120 s/);
  assert.match(text, /- 30\/11: 40×10 aq\., 82,5×8, 80×8, 77,5×8 \(1 série não feita; recorde\)/);
  assert.match(text, /- Tendência: maior carga 82,5 → 82,5 kg \(0%\)/);
  assert.match(text, /- 02\/12: não feito \(3 séries não feitas\)/);
  assert.match(text, /- qua 02\/12 · Treino A · 60 min: Supino reto\. Não feitos: Tríceps corda/);
  assert.doesNotMatch(text, /25\/11/); // fora do período: só serve de referência
});

test('relatório: período sem treino e formatos de série', () => {
  assert.match(trainingReport({ finished: [], from: '2026-11-30', to: '2026-12-06' }), /Nenhum treino concluído neste período\./);
  assert.equal(setText(s(80, 10, { rir: 2 })), '80×10 RIR 2');
  assert.equal(setText({ seconds: 40, done: true }), '40 s');
  assert.equal(setText({ km: 5, minutes: 30, done: true }), '5 km · 30 min');
  assert.equal(setText(s(null, 12)), '12 reps');
});

test('adesão: a carga definida na rotina vale como planejada; sem ela, vale a da sessão anterior', async () => {
  const { cleanRoutine, cleanWorkoutExercises } = await import('./logic.js');
  const exById = new Map([[7, {}], [8, {}]]);
  // A rotina guarda a carga só quando ela foi definida.
  const r = cleanRoutine({ name: 'A', exercises: [{ exercise_id: 7, target_weight: 90 }, { exercise_id: 8, target_weight: '' }] }, exById);
  assert.equal(r.exercises[0].target_weight, 90);
  assert.equal('target_weight' in r.exercises[1], false);
  // E o treino concluído leva junto a carga planejada daquele dia.
  assert.equal(cleanWorkoutExercises([{ exercise_id: 7, target_weight: 90, sets: [s(85, 8)] }], exById, { onlyDone: true })[0].target_weight, 90);
  const hist = [
    wk(1, '2026-11-25', [{ exercise_id: 7, sets: [s(80, 10)] }, { exercise_id: 8, sets: [s(30, 10)] }]),
    // Exercício 7 com 90 kg na rotina: 85 supera a sessão anterior (80), mas não cumpre o plano. Exercício 8 sem carga na rotina: vale 30.
    wk(2, '2026-11-30', [{ exercise_id: 7, target_weight: 90, sets: [s(90, 8), s(85, 8)] }, { exercise_id: 8, sets: [s(30, 10), s(27.5, 10)] }]),
  ];
  const a = planAdherence({ finished: hist, schedule, ...period });
  assert.deepEqual(a.loads, { kept: 2, total: 4, byRoutine: 2 });
  const text = trainingReport({ finished: hist, routines: [{ id: 1, name: 'A', exercises: r.exercises.map((x) => ({ ...x, target_reps: '8' })) }], schedule, exById: new Map([[7, { name: 'Supino' }], [8, { name: 'Rosca' }]]), ...period });
  assert.match(text, /- Cargas: 2 de 4 séries com carga igual ou maior que a planejada \(50%\)\. Em 2 delas a planejada veio da rotina/);
  assert.match(text, /- Supino: 3 séries de 8 com 90 kg, descanso 90 s/);
  assert.match(text, /- 30\/11: 90×8, 85×8 \(planejado 90 kg; recorde\)/);
});

test('adesão: nota é a média das partes com base, semana a semana', async () => {
  const { adherenceScore, weeklyAdherence } = await import('./report.js');
  assert.deepEqual(adherenceScore({ workouts: { done: 2, planned: 3 }, sets: { done: 4, planned: 8 }, loads: { kept: 3, total: 4 } }), { parts: { workouts: 67, sets: 50, loads: 75 }, score: 64 });
  // Treino a mais não passa de 100%, e parte sem base fica fora da média.
  assert.deepEqual(adherenceScore({ workouts: { done: 5, planned: 3 }, sets: { done: 0, planned: 0 }, loads: { kept: 0, total: 0 } }), { parts: { workouts: 100, sets: null, loads: null }, score: 100 });
  assert.equal(adherenceScore({ workouts: { done: 0, planned: 0 }, sets: { done: 0, planned: 0 }, loads: { kept: 0, total: 0 } }).score, null);
  const weeks = weeklyAdherence({ finished, schedule, today: new Date('2026-12-02T20:00:00'), weeks: 2 });
  assert.deepEqual(weeks.map((w) => [w.from, w.to, w.workouts.done, w.workouts.planned]), [['2026-11-23', '2026-11-29', 1, 3], ['2026-11-30', '2026-12-06', 2, 2]]);
  assert.equal(weeks[1].score, Math.round(((1 + 4 / 8 + 3 / 4) / 3) * 100));
});
