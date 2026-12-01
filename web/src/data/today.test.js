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
  assert.equal(nextAction({ ...base, doses: [], now: at(10, 20), inDone: true, trained: true }).id, 9, 'pendência sem horário');
  assert.equal(kind({ ...base, doses: [], blocks: [], now: at(18), inDone: true }), 'checkout');
  assert.equal(kind({ now: at(18), inDone: true, outDone: true }), 'done');
  assert.equal(kind({ now: at(18), inDone: false, outDone: true }), 'done', 'à noite o check-in da manhã não é mais cobrado');
});
