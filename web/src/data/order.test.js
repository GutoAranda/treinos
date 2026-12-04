import test from 'node:test';
import assert from 'node:assert/strict';
import { orderAsDone } from './logic.js';

const ex = (id, done = 0, superset = false) => ({ exercise_id: id, superset, sets: [0, 1, 2].map((i) => ({ done: i < done })) });
const ids = (r) => r.list.map((x) => x.exercise_id);

test('ordem do treino: o primeiro exercício feito fora do plano sobe para o topo', () => {
  const r = orderAsDone([ex(1), ex(2), ex(3, 1), ex(4)], 2);
  assert.deepEqual(ids(r), [3, 1, 2, 4]);
  assert.equal(r.index, 0);
});

test('ordem do treino: entra depois dos já começados, mesmo incompletos, e o resto segue o plano', () => {
  const r = orderAsDone([ex(1, 3), ex(2, 1), ex(3), ex(4, 1), ex(5)], 3);
  assert.deepEqual(ids(r), [1, 2, 4, 3, 5]);
  assert.equal(r.index, 2);
});

test('ordem do treino: seguir o plano ou fazer mais uma série do mesmo exercício não mexe em nada', () => {
  const plan = [ex(1, 3), ex(2, 1), ex(3)];
  assert.equal(orderAsDone(plan, 1).list, plan);
  const more = [ex(1), ex(2, 2), ex(3)];
  assert.equal(orderAsDone(more, 1).list, more); // segunda série: já estava no lugar em que começou
});

test('ordem do treino: superset anda junto', () => {
  const r = orderAsDone([ex(1), ex(2, 0, true), ex(3, 1), ex(4)], 2);
  assert.deepEqual(ids(r), [2, 3, 1, 4]);
  assert.equal(r.index, 1);
  // A segunda metade do superset recebendo a primeira série dela não move o grupo de novo.
  const again = [ex(2, 1, true), ex(3, 1), ex(1)];
  assert.equal(orderAsDone(again, 1).list, again);
});
