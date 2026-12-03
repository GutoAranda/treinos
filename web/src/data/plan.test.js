import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dueReminders, fitBlock, hhmm, layoutColumns, nextFreeSlot, planToIcs } from './plan.js';

test('blocos ficam na grade de 15 minutos e dentro do dia', () => {
  assert.deepEqual(fitBlock({ start: 9 * 60 + 7, dur: 40 }), { start: 9 * 60, dur: 45 });
  assert.deepEqual(fitBlock({ start: 2 * 60, dur: 5 }), { start: 2 * 60, dur: 15 }, 'madrugada também vale');
  assert.deepEqual(fitBlock({ start: -20, dur: 30 }), { start: 0, dur: 30 });
  assert.deepEqual(fitBlock({ start: 23 * 60 + 50, dur: 60 }), { start: 23 * 60, dur: 60 });
});

test('próximo horário livre pula os blocos ocupados', () => {
  const blocks = [{ start: 9 * 60, dur: 60 }, { start: 10 * 60, dur: 30 }];
  assert.equal(hhmm(nextFreeSlot(blocks, 8 * 60 + 5)), '08:15');
  assert.equal(hhmm(nextFreeSlot(blocks, 8 * 60 + 40)), '10:30');
  assert.equal(hhmm(nextFreeSlot([], 23 * 60 + 55)), '23:30');
});

test('blocos sobrepostos dividem a largura; os demais usam a largura toda', () => {
  const l = layoutColumns([{ id: 1, start: 540, dur: 60 }, { id: 2, start: 570, dur: 60 }, { id: 3, start: 600, dur: 30 }, { id: 4, start: 720, dur: 30 }]);
  assert.deepEqual([l.get(1), l.get(2), l.get(3), l.get(4)], [{ col: 0, cols: 2 }, { col: 1, cols: 2 }, { col: 0, cols: 2 }, { col: 0, cols: 1 }]);
});

test('lembretes: avisam uma vez, na janela certa', () => {
  const blocks = [{ key: 'a', start: 600, dur: 30, remind: 10 }, { key: 'b', start: 600, dur: 30, remind: null }, { key: 'c', start: 900, dur: 30, remind: 0 }];
  assert.deepEqual(dueReminders(blocks, 585).map((b) => b.key), []);
  assert.deepEqual(dueReminders(blocks, 590).map((b) => b.key), ['a']);
  assert.deepEqual(dueReminders(blocks, 590, new Set(['a'])).map((b) => b.key), []);
  assert.deepEqual(dueReminders(blocks, 640).map((b) => b.key), [], 'bloco já acabou: não avisa atrasado');
});

test('exporta os blocos para o calendário com alarme', () => {
  const ics = planToIcs('2026-12-01', [{ id: 7, text: 'Ligar; contador', start: 600, dur: 30, remind: 10 }], new Date('2026-12-01T08:00:00Z'));
  assert.ok(ics.includes('DTSTART:20261201T100000\r\nDTEND:20261201T103000\r\nSUMMARY:Ligar\\; contador'), ics);
  assert.ok(ics.includes('TRIGGER:-PT10M'));
});
