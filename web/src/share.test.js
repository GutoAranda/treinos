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
