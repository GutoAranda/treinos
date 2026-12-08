import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeRoutine, encodeRoutine } from './share.js';

test('link de rotina leva a carga planejada, e links antigos (sem carga) continuam valendo', () => {
  const ex = new Map([[1, { id: 1, name: 'Supino reto', muscle_group: 'Peito', equipment: 'Barra' }]]);
  const r = { name: 'A', notes: '', exercises: [{ exercise_id: 1, target_sets: 3, target_reps: '8-10', rest_seconds: 120, target_weight: 80 }, { exercise_id: 1, target_sets: 2, target_reps: '12', rest_seconds: 60 }] };
  const back = decodeRoutine(encodeRoutine(r, ex));
  assert.equal(back.exercises[0].target_weight, 80);
  assert.equal('target_weight' in back.exercises[1], false);
  const old = btoa(JSON.stringify({ v: 1, n: 'A', o: '', e: [['Supino reto', 'Peito', 'Barra', 3, '8-10', 120, 0]] })).replace(/=+$/, '');
  assert.equal('target_weight' in decodeRoutine(old).exercises[0], false);
});

test('link de plano: várias rotinas e a agenda num link só; link de uma rotina continua abrindo', async () => {
  const { decodePlan, encodePlan } = await import('./share.js');
  const ex = new Map([[1, { id: 1, name: 'Supino reto', muscle_group: 'Peito', equipment: 'Barra' }], [2, { id: 2, name: 'Agachamento', muscle_group: 'Pernas', equipment: 'Barra' }]]);
  const a = { id: 11, name: 'A', notes: 'força', exercises: [{ exercise_id: 1, target_sets: 4, target_reps: '5-6', rest_seconds: 150, target_weight: 82.5 }] };
  const b = { id: 12, name: 'B', notes: '', exercises: [{ exercise_id: 2, target_sets: 3, target_reps: '8', rest_seconds: 120 }] };
  const plan = decodePlan(encodePlan([a, b], ex, [{ weekday: 1, routine_id: 11 }, { weekday: 3, routine_id: 12 }, { weekday: 5, routine_id: 99 }]));
  assert.deepEqual(plan.routines.map((r) => [r.name, r.notes, r.exercises[0].name, r.exercises[0].target_weight]), [['A', 'força', 'Supino reto', 82.5], ['B', '', 'Agachamento', undefined]]);
  assert.deepEqual(plan.days, { 1: 0, 3: 1 }); // dia de rotina que não vai no link fica de fora
  const one = decodePlan(encodeRoutine(a, ex));
  assert.deepEqual([one.routines.length, one.days], [1, {}]);
  const bad = (o) => btoa(JSON.stringify(o)).replace(/=+$/, '');
  assert.throws(() => decodePlan(bad({ v: 2, r: [] })));
  assert.throws(() => decodePlan(bad({ v: 2, r: Array.from({ length: 13 }, () => ({ n: 'x', e: [] })) })));
  assert.deepEqual(decodePlan(bad({ v: 2, r: [{ n: 'x', e: [] }], d: [[9, 0], [1, 5], 'x', [2, 0]] })).days, { 2: 0 });
});
