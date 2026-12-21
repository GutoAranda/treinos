import test from 'node:test';
import assert from 'node:assert/strict';
import { planAdherence, setText, trainingReport, workoutFeedback } from './report.js';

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
  assert.deepEqual(adherenceScore({ workouts: { done: 2, planned: 3 }, sets: { done: 4, planned: 8 }, loads: { kept: 3, total: 4 } }), { parts: { workouts: 67, sets: 50, reps: null, loads: 75 }, score: 64 });
  // Treino a mais não passa de 100%, e parte sem base fica fora da média.
  assert.deepEqual(adherenceScore({ workouts: { done: 5, planned: 3 }, sets: { done: 0, planned: 0 }, loads: { kept: 0, total: 0 } }), { parts: { workouts: 100, sets: null, reps: null, loads: null }, score: 100 });
  assert.equal(adherenceScore({ workouts: { done: 0, planned: 0 }, sets: { done: 0, planned: 0 }, loads: { kept: 0, total: 0 } }).score, null);
  const weeks = weeklyAdherence({ finished, schedule, today: new Date('2026-12-02T20:00:00'), weeks: 2 });
  assert.deepEqual(weeks.map((w) => [w.from, w.to, w.workouts.done, w.workouts.planned]), [['2026-11-23', '2026-11-29', 1, 3], ['2026-11-30', '2026-12-06', 2, 2]]);
  assert.equal(weeks[1].score, Math.round(((1 + 4 / 8 + 3 / 4) / 3) * 100));
});

test('plano em versões: cada dia é medido pelo plano que valia nele', async () => {
  const { planSnapshot, recordPlan, planAt } = await import('./report.js');
  const r3 = [{ id: 1, name: 'A', exercises: [{ exercise_id: 7, target_sets: 3, target_reps: '8-10' }] }];
  const dias3 = [{ weekday: 1, routine_id: 1 }, { weekday: 3, routine_id: 1 }, { weekday: 5, routine_id: 1 }];
  const dias4 = [...dias3, { weekday: 6, routine_id: 1 }];
  let h = recordPlan([], planSnapshot(dias3, r3), '2026-11-01');
  assert.equal(h.length, 1);
  assert.equal(h[0].from, ''); // a primeira versão vale para tudo o que veio antes
  assert.equal(recordPlan(h, planSnapshot(dias3, r3), '2026-11-20'), h); // nada mudou: nada é gravado
  // O personal passa para 4 treinos na quarta, 02/12. Edições no mesmo dia viram uma versão só; desfazer apaga a versão.
  h = recordPlan(h, planSnapshot(dias4, r3), '2026-12-02');
  assert.equal(recordPlan(h, planSnapshot(dias4, [{ ...r3[0], exercises: [{ exercise_id: 7, target_sets: 4, target_reps: '8-10' }] }]), '2026-12-02').length, 2);
  assert.equal(recordPlan(h, planSnapshot(dias3, r3), '2026-12-02').length, 1);
  assert.equal(planAt(h, '2026-12-01').days[6], undefined);
  assert.equal(planAt(h, '2026-12-05').days[6], 1);
  // Semana anterior continua com 3 previstos; a semana da mudança conta o sábado novo: seg, qua, sex e sáb.
  const done = [wk(1, '2026-11-23', [{ exercise_id: 7, sets: [s(80, 10)] }]), wk(2, '2026-11-25', [{ exercise_id: 7, sets: [s(80, 10)] }]), wk(3, '2026-11-27', [{ exercise_id: 7, sets: [s(80, 10)] }])];
  const today = new Date('2026-12-07T10:00:00');
  assert.deepEqual(planAdherence({ finished: done, schedule: dias4, history: h, from: '2026-11-23', to: '2026-11-29', today }).workouts, { done: 3, planned: 3 });
  const week = planAdherence({ finished: done, schedule: dias4, history: h, from: '2026-11-30', to: '2026-12-06', today });
  assert.equal(week.workouts.planned, 4);
  assert.deepEqual(week.planChanges, ['2026-12-02']);
  // Sem as versões, a agenda atual recalcularia o passado (o defeito que isto corrige).
  assert.equal(planAdherence({ finished: done, schedule: dias4, from: '2026-11-23', to: '2026-11-29', today }).workouts.planned, 4);
});

test('plano em versões: fase nova não compara a carga com a fase antiga', async () => {
  const { planSnapshot, recordPlan } = await import('./report.js');
  const dias = [{ weekday: 1, routine_id: 1 }];
  const fase = (reps) => [{ id: 1, name: 'A', exercises: [{ exercise_id: 7, target_sets: 3, target_reps: reps }, { exercise_id: 8, target_sets: 3, target_reps: '10' }] }];
  let h = recordPlan([], planSnapshot(dias, fase('6-8')), '2026-11-01');
  h = recordPlan(h, planSnapshot(dias, fase('12-15')), '2026-11-30'); // fase nova: mais repetições, menos carga no exercício 7
  const done = [
    wk(1, '2026-11-23', [{ exercise_id: 7, target_reps: '6-8', sets: [s(100, 8)] }, { exercise_id: 8, target_reps: '10', sets: [s(30, 10)] }]),
    wk(2, '2026-11-30', [{ exercise_id: 7, target_reps: '12-15', sets: [s(70, 15), s(70, 11)] }, { exercise_id: 8, target_reps: '10', sets: [s(27.5, 10)] }]),
    wk(3, '2026-12-07', [{ exercise_id: 7, target_reps: '12-15', sets: [s(72.5, 12)] }]),
  ];
  const a = planAdherence({ finished: done, schedule: dias, history: h, from: '2026-11-30', to: '2026-12-06', today: new Date('2026-12-08T10:00:00') });
  // Exercício 7 mudou: os 70 kg não são comparados aos 100 da fase antiga. Exercício 8 não mudou: 27,5 contra 30 não cumpre.
  assert.deepEqual(a.loads, { kept: 0, total: 1, byRoutine: 0 });
  // Repetições: 15 e 10 cumprem o mínimo (12 e 10); 11 fica abaixo de 12.
  assert.deepEqual(a.reps, { kept: 2, total: 3 });
  // Na semana seguinte a referência do exercício 7 já é a da fase nova (70).
  assert.deepEqual(planAdherence({ finished: done, schedule: dias, history: h, from: '2026-12-07', to: '2026-12-13', today: new Date('2026-12-08T10:00:00') }).loads, { kept: 1, total: 1, byRoutine: 0 });
});

test('adesão: semana de deload fica fora da conta de cargas e não vira referência', () => {
  const done = [
    wk(1, '2026-11-23', [{ exercise_id: 7, sets: [s(100, 8)] }]),
    wk(2, '2026-11-30', [{ exercise_id: 7, deload: true, sets: [s(90, 8)] }]),
    wk(3, '2026-12-07', [{ exercise_id: 7, sets: [s(100, 8)] }]),
  ];
  const sched = [{ weekday: 1, routine_id: 1 }];
  assert.deepEqual(planAdherence({ finished: done, schedule: sched, from: '2026-11-30', to: '2026-12-06', today: new Date('2026-12-08T10:00:00') }).loads, { kept: 0, total: 0, byRoutine: 0 });
  assert.deepEqual(planAdherence({ finished: done, schedule: sched, from: '2026-12-07', to: '2026-12-13', today: new Date('2026-12-08T10:00:00') }).loads, { kept: 1, total: 1, byRoutine: 0 });
});

test('rendimento do treino: compara cada exercício com a sessão anterior dele e confere o plano', () => {
  const hist = [
    wk(1, '2026-11-20', [{ exercise_id: 7, sets: [s(80, 8), s(80, 8)] }, { exercise_id: 8, sets: [s(30, 12)] }, { exercise_id: 9, sets: [s(50, 10)] }]),
    wk(9, '2026-12-20', [{ exercise_id: 7, sets: [s(100, 8)] }]), // posterior: não entra na comparação
  ];
  const w = wk(2, '2026-11-27', [
    { exercise_id: 7, target_reps: '8-10', sets: [s(40, 10, { type: 'warmup' }), s(82.5, 8), s(82.5, 7)], missed: [{}] }, // subiu e é recorde de carga
    { exercise_id: 8, target_reps: '12', sets: [s(30, 10)] }, // caiu
    { exercise_id: 9, sets: [s(50, 10)] }, // igual
    { exercise_id: 10, sets: [s(20, 15)] }, // sem sessão anterior
    { exercise_id: 11, sets: [], missed: [{}, {}] }, // não feito
  ]);
  const f = workoutFeedback(w, [...hist, w]);
  assert.deepEqual(f.exercises.map((e) => e.trend), ['up', 'down', 'same', 'new', 'skipped']);
  assert.deepEqual([f.level, f.up, f.down, f.same, f.records], ['same', 1, 1, 1, 1]);
  assert.deepEqual([f.exercises[0].now, f.exercises[0].prev, f.exercises[0].record], ['82,5×8', '80×8', 'carga']);
  assert.deepEqual(f.plan.sets, { done: 5, planned: 8 });
  assert.deepEqual(f.plan.reps, { kept: 1, total: 3 }); // 8 cumpre; 7 e 10 (de 12) não
  assert.deepEqual(f.plan.loads, { kept: 4, total: 4 });
  // Mesma melhor série com menos volume conta como queda; deload não é julgado.
  assert.equal(workoutFeedback(wk(3, '2026-11-28', [{ exercise_id: 7, sets: [s(80, 8)] }]), hist).exercises[0].trend, 'down');
  assert.equal(workoutFeedback(wk(3, '2026-11-28', [{ exercise_id: 7, deload: true, sets: [s(70, 8)] }]), hist).level, 'deload');
  assert.equal(workoutFeedback(wk(3, '2026-11-10', [{ exercise_id: 7, sets: [s(70, 8)] }]), hist).level, 'first');
});

test('drop sets não contam como carga ou repetições abaixo do plano', () => {
  const hist = [wk(1, '2026-11-23', [{ exercise_id: 7, sets: [s(80, 8)] }])];
  const w = wk(2, '2026-11-30', [{ exercise_id: 7, target_reps: '8-10', sets: [s(80, 8), s(65, 6, { type: 'drop' }), s(50, 5, { type: 'drop' })] }]);
  const f = workoutFeedback(w, [...hist, w]);
  assert.deepEqual([f.plan.loads, f.plan.reps], [{ kept: 1, total: 1 }, { kept: 1, total: 1 }]);
  const a = planAdherence({ finished: [...hist, w], schedule, ...period });
  assert.deepEqual([a.loads.kept, a.loads.total, a.reps], [1, 1, { kept: 1, total: 1 }]);
});
