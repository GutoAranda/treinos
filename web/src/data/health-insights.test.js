import { test } from 'node:test';
import assert from 'node:assert/strict';
import { associations, attentionSignals, dayRows, habitStatus, sleepRegularity, stockLeft } from './health-insights.js';

const day = (n) => `2026-11-${String(n).padStart(2, '0')}`;
const row = (n, o = {}) => ({ date: day(n), rated: true, depression: 0, elevation: 0, stable: true, sleep: 7.5, trained: false, doses: null, wake_feeling: null, productivity: null, ...o });
const up = (n, sleep) => row(n, { elevation: 1, stable: false, sleep });

test('linhas por dia juntam humor, sono, treino, doses e respostas do dia', () => {
  const rows = dayRows({
    days: [day(1), day(2), day(3)],
    mood: [{ date: day(1), depression: 0, elevation: 2, irritability: 1, anxiety: 0, sleep_hours: 5 }, { date: day(2), sleepOnly: true, sleep_hours: 8 }],
    dayLogs: [{ date: day(1), wake_feeling: -1, productivity: 2 }],
    meds: [{ id: 1, active: true, as_needed: false, times: ['08:00', '22:00'], created_at: '2026-10-01T00:00:00Z' }],
    logs: [{ medication_id: 1, date: day(1), slot: '08:00' }],
    workouts: [{ started_at: `${day(3)}T18:00:00` }],
  });
  assert.deepEqual([rows[0].rated, rows[0].stable, rows[0].sleep, rows[0].productivity, rows[0].doses], [true, false, 5, 2, { done: 1, expected: 2 }]);
  assert.deepEqual([rows[1].rated, rows[1].stable, rows[1].sleep], [false, null, 8]);
  assert.deepEqual([rows[2].trained, rows[2].sleep], [true, null]);
});

test('sinais de atenção: noites curtas, sequência de elevação e doses sem marcar', () => {
  assert.deepEqual(attentionSignals([row(1), row(2), row(3)]), []);
  const keys = (rows) => attentionSignals(rows).map((s) => `${s.key}:${s.level}`);
  assert.deepEqual(keys([row(1), up(2, 5), up(3, 5.5), up(4, 4)]), ['short-nights:warn', 'elevation:alert']);
  assert.deepEqual(keys([row(1), up(2, 8), up(3, 8), up(4, 8)]), ['elevation:warn']);
  // hoje ainda sem registro não interrompe a sequência
  assert.deepEqual(keys([up(2, 8), up(3, 8), up(4, 8), { date: day(5), rated: false, sleep: null, doses: null }]), ['elevation:warn']);
  assert.deepEqual(keys([row(1, { depression: 3, stable: false })]), ['severe:alert']);
  const miss = { done: 0, expected: 2 };
  assert.deepEqual(keys([row(1, { doses: miss }), row(2, { doses: miss }), row(3, { doses: { done: 1, expected: 2 } }), row(4)]), ['doses:warn']);
});

test('associações só aparecem com dias suficientes e diferença relevante', () => {
  assert.deepEqual(associations([row(1), row(2), up(3, 5)]), [], 'poucos dias: nada a dizer');
  const rows = [...[1, 2, 3, 4, 5].map((n) => up(n, 5)), ...[6, 7, 8, 9, 10].map((n) => row(n))];
  const found = associations(rows);
  assert.ok(found.some((f) => f.key === 'sleep-mood' && f.text.includes('100%') && f.text.includes('0%')));
  assert.deepEqual(associations([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => row(n, { sleep: n % 2 ? 5 : 8 }))), [], 'sem diferença: nada a dizer');
});

test('regularidade do sono trata a meia-noite como vizinha de 23h', () => {
  assert.equal(sleepRegularity([row(1)]), null);
  const r = sleepRegularity([row(1, { bed_time: '23:30', wake_time: '07:00' }), row(2, { bed_time: '00:30', wake_time: '07:00' }), row(3, { bed_time: '00:00', wake_time: '07:00' })]);
  assert.deepEqual([r.bed, r.wake, r.wakeSpread, r.label], ['00:00', '07:00', 0, 'bem regulares']);
});

test('estoque de medicação desconta as doses marcadas depois da contagem', () => {
  const med = { id: 1, active: true, as_needed: false, times: ['08:00', '22:00'] };
  const logs = [{ medication_id: 1, taken_at: '2026-11-01T08:00:00Z' }, { medication_id: 1, taken_at: '2026-11-03T08:00:00Z' }, { medication_id: 2, taken_at: '2026-11-03T08:00:00Z' }];
  assert.equal(stockLeft(med, null, logs), null);
  assert.deepEqual(stockLeft(med, { count: 30, at: '2026-11-02T00:00:00Z' }, logs), { left: 29, days: 14, low: false });
  assert.deepEqual(stockLeft(med, { count: 10, per_dose: 2, at: '2026-11-02T00:00:00Z' }, logs), { left: 8, days: 2, low: true });
});

test('hábitos: meta diária conta dias seguidos; meta semanal conta semanas cumpridas', () => {
  const today = new Date('2026-12-03T12:00:00'); // quinta-feira
  const logs = ['2026-12-02', '2026-12-01', '2026-11-30', '2026-11-25', '2026-11-24', '2026-11-23'].map((date) => ({ habit_id: 1, date }));
  assert.deepEqual(habitStatus(1, logs, 7, today), { week: 3, goal: 7, met: false, streak: 3, unit: 'dia' });
  assert.deepEqual(habitStatus(1, logs, 3, today), { week: 3, goal: 3, met: true, streak: 2, unit: 'semana' });
  assert.deepEqual(habitStatus(1, logs, 4, today), { week: 3, goal: 4, met: false, streak: 0, unit: 'semana' });
});

test('sinais do dia: pouca necessidade de sono, pensamento acelerado, libido e o item de segurança', () => {
  const rows = dayRows({
    days: [day(1), day(2), day(3)],
    mood: [1, 2, 3].map((n) => ({ date: day(n), depression: 0, elevation: 1, irritability: 0, anxiety: 0, sleep_hours: 5 })),
    dayLogs: [1, 2, 3].map((n) => ({ date: day(n), wake_feeling: 1 })),
    extras: [{ date: day(2), data: { signals: ['racing'], libido: 1 } }, { date: day(3), data: { signals: ['racing', 'impulse'], libido: 2, libido_risk: true, harm: true } }],
  });
  assert.deepEqual(rows.map((r) => r.lowSleepNeed), [true, true, true]);
  assert.deepEqual(rows[2].signals, ['racing', 'impulse']);
  const found = attentionSignals(rows);
  const keys = found.map((s) => s.key);
  for (const k of ['low-sleep-need', 'racing', 'libido', 'harm']) assert.ok(keys.includes(k), k);
  assert.equal(found.find((s) => s.key === 'racing').level, 'alert', 'acelerado junto com noites curtas pesa mais');
  assert.deepEqual(found.filter((s) => s.private).map((s) => s.key), ['libido', 'harm'], 'itens reservados não vão para a tela inicial');
  // insônia comum (dormiu pouco e acordou mal) não é pouca necessidade de sono
  const tired = dayRows({ days: [day(1)], mood: [{ date: day(1), depression: 0, elevation: 0, irritability: 0, anxiety: 0, sleep_hours: 5 }], dayLogs: [{ date: day(1), wake_feeling: -1 }] });
  assert.equal(tired[0].lowSleepNeed, false);
});
