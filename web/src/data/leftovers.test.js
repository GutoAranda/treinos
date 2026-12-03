import test from 'node:test';
import assert from 'node:assert/strict';
import { leftBehind } from './logic.js';

// Semana de 30/11 (segunda) a 06/12/2026; "hoje" é sábado, 05/12.
const today = new Date('2026-12-05T10:00:00');
const at = (day, h = 18) => new Date(`2026-12-0${day}T${h}:00:00`).toISOString();
const set = { type: 'normal', weight: 40, reps: 10, done: true };
const miss = { type: 'normal', weight: 40, reps: 10 };
const wk = (id, day, name, exercises, routine_id = null) => ({ id, routine_id, name, started_at: at(day), finished_at: at(day, 19), exercises });

test('repescagem: séries não feitas de um treino da semana aparecem com a origem', () => {
  const out = leftBehind({ today, finished: [wk(1, 1, 'Treino B', [{ exercise_id: 7, target_reps: '10-12', rest_seconds: 60, sets: [set], missed: [miss, miss] }, { exercise_id: 8, sets: [], missed: [miss, miss, miss] }])] });
  assert.deepEqual(out, [
    { exercise_id: 7, sets: 2, from: 'Treino B', date: '2026-12-01', target_reps: '10-12', rest_seconds: 60 },
    { exercise_id: 8, sets: 3, from: 'Treino B', date: '2026-12-01', target_reps: '', rest_seconds: 90 },
  ]);
});

test('repescagem: o que foi reposto depois some; reposição parcial deixa só o resto', () => {
  const finished = [
    wk(1, 1, 'Treino B', [{ exercise_id: 7, sets: [], missed: [miss, miss, miss] }, { exercise_id: 8, sets: [], missed: [miss, miss, miss] }]),
    wk(2, 3, 'Treino C', [{ exercise_id: 7, sets: [set, set, set] }, { exercise_id: 8, sets: [set, set] }]),
  ];
  assert.deepEqual(leftBehind({ today, finished }).map((l) => [l.exercise_id, l.sets]), [[8, 1]]);
});

test('repescagem: série feita antes da pendência não quita, e semana passada não entra', () => {
  const finished = [
    wk(1, 1, 'Treino A', [{ exercise_id: 7, sets: [set, set, set] }]),
    wk(2, 3, 'Treino B', [{ exercise_id: 7, sets: [], missed: [miss, miss] }]),
    { ...wk(3, 1, 'Antigo', [{ exercise_id: 9, sets: [], missed: [miss] }]), started_at: '2026-11-25T18:00:00.000Z' },
  ];
  assert.deepEqual(leftBehind({ today, finished }).map((l) => [l.exercise_id, l.sets]), [[7, 2]]);
});

test('repescagem: treino previsto para um dia que passou em branco entra inteiro', () => {
  const routines = [{ id: 11, name: 'Treino A', exercises: [{ exercise_id: 1, target_sets: 4, target_reps: '8', rest_seconds: 120 }] }, { id: 12, name: 'Treino B', exercises: [{ exercise_id: 2, target_sets: 3 }] }, { id: 13, name: 'Treino C', exercises: [{ exercise_id: 3, target_sets: 3 }] }];
  const schedule = [{ weekday: 1, routine_id: 11 }, { weekday: 3, routine_id: 12 }, { weekday: 6, routine_id: 13 }, { weekday: 0, routine_id: 11 }];
  // Segunda em branco (Treino A); quarta feita; sábado é hoje e domingo é futuro: não contam.
  const finished = [wk(1, 3, 'Treino B', [{ exercise_id: 2, sets: [set, set, set] }], 12)];
  assert.deepEqual(leftBehind({ today, finished, schedule, routines }), [{ exercise_id: 1, sets: 4, from: 'Treino A', date: '2026-11-30', target_reps: '8', rest_seconds: 120 }]);
  // Em semana de deload, metade das séries.
  assert.equal(leftBehind({ today, finished, schedule, routines, halve: true })[0].sets, 2);
  // A mesma rotina feita em outro dia da semana não fica devendo.
  assert.deepEqual(leftBehind({ today, finished: [...finished, wk(2, 2, 'Treino A', [{ exercise_id: 1, sets: [set, set, set, set] }], 11)], schedule, routines }), []);
});

test('repescagem: o que já está no treino em andamento não é oferecido', () => {
  const finished = [wk(1, 1, 'Treino B', [{ exercise_id: 7, sets: [], missed: [miss] }, { exercise_id: 8, sets: [], missed: [miss] }])];
  assert.deepEqual(leftBehind({ today, finished, active: { routine_id: null, exercises: [{ exercise_id: 7, sets: [] }] } }).map((l) => l.exercise_id), [8]);
});
