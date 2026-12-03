import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextAction } from './today.js';

const at = (h, m = 0) => h * 60 + m;
const kind = (ctx) => nextAction(ctx).kind;

test('próxima ação segue a ordem do dia', () => {
  const blocks = [{ id: 1, text: 'Ligar', start: at(9, 30), dur: 30 }, { id: 2, text: 'Relatório', start: at(11, 30), dur: 60 }];
  const doses = [{ label: 'Medicação A', time: at(8), taken: false }];
  const base = { blocks, doses, todos: [{ id: 1, text: 'Ligar' }, { id: 9, text: 'Comprar presente' }], plan: { routine_id: 5, name: 'B' } };
  assert.equal(kind({ ...base, now: at(7, 40), active: { name: 'Treino livre' } }), 'workout-active');
  assert.equal(kind({ ...base, now: at(7, 40) }), 'checkin');
  const block = nextAction({ ...base, now: at(9, 40), inDone: true });
  assert.deepEqual([block.kind, block.id, block.label, block.next], ['block', 1, 'Agora', 'Depois: Relatório às 11:30']);
  assert.equal(nextAction({ ...base, now: at(9, 10), inDone: true }).label, 'Às 09:30', 'começa em até 30 min: já aparece');
  assert.equal(kind({ ...base, now: at(10, 20), inDone: true }), 'dose', 'sem atividade agora, a dose atrasada aparece');
  assert.equal(kind({ ...base, doses: [], now: at(10, 20), inDone: true }), 'workout');
  assert.equal(nextAction({ ...base, doses: [], now: at(10, 20), inDone: true, trained: true }).id, 9, 'tarefa sem horário');
  assert.equal(kind({ ...base, doses: [], blocks: [], now: at(18), inDone: true }), 'workout', 'à noite, o treino ainda não feito vem antes do checkout');
  assert.equal(kind({ ...base, doses: [], blocks: [], now: at(18), inDone: true, trained: true }), 'todo', 'tarefas também vêm antes');
  assert.equal(kind({ doses: [], blocks: [], now: at(18), inDone: true }), 'checkout', 'nada mais para hoje: checkout');
  assert.equal(kind({ blocks: [{ id: 3, text: 'Jantar', start: at(20), dur: 60 }], now: at(18), inDone: true }), 'done', 'compromisso mais tarde: o checkout espera');
  assert.equal(kind({ doses: [{ label: 'C', time: at(22), taken: false }], now: at(18), inDone: true }), 'done', 'dose mais tarde: o checkout espera');
  assert.equal(kind({ now: at(18), inDone: true, outDone: true }), 'done');
  assert.equal(kind({ now: at(18), inDone: false, outDone: true }), 'done', 'à noite o check-in da manhã não é mais cobrado');
});

test('treino com horário é um compromisso: só vira a ação do momento na sua hora', async () => {
  const { workoutBlock, routineMinutes } = await import('./today.js');
  const routine = { id: 5, name: 'B · Pernas', exercises: [{ target_sets: 4, rest_seconds: 150 }, { target_sets: 3, rest_seconds: 120 }] };
  assert.equal(routineMinutes(routine), 20);
  const today = '2026-12-01';
  const def = workoutBlock({ prefs: { workout_default: { time: '18:00', remind: 15 } }, routine, today });
  assert.deepEqual([def.start, def.dur, def.remind, def.fromCheckin], [at(18), 15, 15, false].map((v, i) => (i === 1 ? 15 : v)));
  const set = workoutBlock({ prefs: { workout_default: { time: '18:00', remind: 15 }, workout_today: { date: today, start: at(12), dur: 60, remind: 5 } }, routine, today });
  assert.deepEqual([set.start, set.dur, set.remind, set.fromCheckin], [at(12), 60, 5, true]);
  assert.equal(workoutBlock({ prefs: { workout_today: { date: today, skip: true } }, routine, today }), null, 'não treina hoje');
  assert.equal(workoutBlock({ prefs: { workout_today: { date: '2026-11-30', start: at(7) }, workout_default: { time: '' } }, routine, today }), null, 'plano de ontem não vale; sem padrão, sem horário');
  assert.equal(workoutBlock({ prefs: { workout_default: { time: '18:00' } }, routine, today, trained: true }), null);

  const blocks = [{ id: 1, text: 'Relatório', start: at(11, 30), dur: 60 }];
  const ctx = { inDone: true, blocks, todos: [{ id: 9, text: 'Comprar presente' }], plan: { routine_id: 5, name: 'B' }, workout: set };
  assert.equal(nextAction({ ...ctx, now: at(9) }).kind, 'todo', 'de manhã o treino não se sobrepõe: aparece a tarefa');
  assert.equal(nextAction({ ...ctx, now: at(9) }).next, 'Depois: Relatório às 11:30');
  assert.equal(nextAction({ ...ctx, now: at(11, 40) }).kind, 'block', 'compromisso em curso vem antes');
  const w = nextAction({ ...ctx, now: at(11, 45), blocks: [] });
  assert.deepEqual([w.kind, w.label, w.routine_id], ['workout', 'Às 12:00', 5]);
  assert.equal(nextAction({ ...ctx, now: at(15), blocks: [] }).label, 'Treino das 12:00', 'atrasado continua valendo');
  assert.equal(nextAction({ ...ctx, workout: null, skipped: true, now: at(15), blocks: [] }).kind, 'todo', 'dia sem treino: não insiste');
});

test('sobras do checkout ignoram concluídas e remarcadas', async () => {
  const { leftoverOf } = await import('./logic.js');
  const todos = [
    { id: 1, text: 'aberta', date: '2026-12-02', done: false },
    { id: 2, text: 'feita', date: '2026-12-02', done: true },
    { id: 3, text: 'remarcada pela data', date: '2026-12-03', done: false },
    { id: 4, text: 'remarcada na agenda', date: '2026-12-02', done: false },
    { id: 5, text: 'atrasada', date: '2026-11-30', done: false },
    { id: 6, text: 'mais tarde no mesmo dia', date: '2026-12-02', done: false },
  ];
  const plan = { 4: { date: '2026-12-03', start: 600 }, 6: { date: '2026-12-02', start: 1320 } };
  assert.deepEqual(leftoverOf(todos, plan, '2026-12-02').map((t) => t.id), [1, 5, 6]);
});
