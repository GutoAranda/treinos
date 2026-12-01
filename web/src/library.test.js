import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildLibrary, muscleLoad, norm, suggestSubstitutes } from './library.js';

const lib = buildLibrary(JSON.parse(readFileSync(new URL('../public/lib/index.json', import.meta.url))));
const names = (list, n = 5) => list.slice(0, n).map((s) => s.entry.name);

test('biblioteca: 876 fichas, nomes únicos e exercícios do app ligados às fichas', () => {
  assert.equal(lib.items.length, 876);
  assert.equal(new Set(lib.items.map((x) => x.key)).size, 876, 'nenhum nome repetido');
  assert.equal(lib.find('Supino reto').id, 'Barbell_Bench_Press_-_Medium_Grip');
  assert.equal(lib.find('supino RETO').en, 'Barbell Bench Press - Medium Grip', 'a busca ignora maiúsculas e acentos');
  assert.equal(lib.find('Hip thrust com barra').id, 'Barbell_Hip_Thrust');
  assert.equal(lib.find('Exercício que não existe'), null);
  assert.ok(lib.items.every((x) => x.primary.length > 0 && x.group && x.equipment));
});

test('substitutos: mesmo músculo principal, do mais ao menos parecido', () => {
  const bench = lib.find('Supino reto');
  const subs = suggestSubstitutes(lib, bench);
  assert.ok(subs.length > 10);
  assert.ok(subs.every((s) => s.entry.primary[0] === 'chest' && s.entry.category === 'strength' && s.entry.id !== bench.id));
  // os primeiros são compostos de empurrar, com outro equipamento
  assert.ok(subs.slice(0, 5).every((s) => s.entry.mechanic === 'compound' && s.entry.force === 'push' && s.entry.equipment !== 'Barra'), names(subs).join(' | '));
  // o supino com halteres e o supino na máquina aparecem entre os primeiros, antes de qualquer flexão de braço
  assert.ok(subs.slice(0, 3).some((s) => s.entry.id === 'Dumbbell_Bench_Press'), names(subs).join(' | '));
  assert.ok(subs.findIndex((s) => s.entry.id === 'Machine_Bench_Press') < subs.findIndex((s) => s.entry.id === 'Pushups'));
  // um crucifixo (isolado) fica atrás de um supino com halteres (composto)
  const pos = (id) => subs.findIndex((s) => s.entry.id === id);
  assert.ok(pos('Dumbbell_Bench_Press') < pos('Dumbbell_Flyes'));
});

test('substitutos: fazem sentido para exercícios comuns', () => {
  const top = (name, n = 6) => suggestSubstitutes(lib, lib.find(name)).slice(0, n).map((s) => s.entry.id);
  assert.ok(top('Puxada frontal').some((id) => /Pulldown|Pullup|Chin/.test(id)), top('Puxada frontal').join());
  assert.ok(top('Agachamento livre').some((id) => /Squat/.test(id)), top('Agachamento livre').join());
  assert.ok(top('Rosca direta').every((id) => /Curl/.test(id)), top('Rosca direta').join());
  assert.ok(top('Tríceps pulley').some((id) => /Pushdown|Extension/.test(id)), top('Tríceps pulley').join());
  assert.ok(top('Cadeira extensora').length > 0);
});

test('substitutos: suas escolhas anteriores e o que você já fez sobem; o que está no treino sai', () => {
  const bench = lib.find('Supino reto');
  const base = suggestSubstitutes(lib, bench);
  const pick = base[12].entry;
  assert.equal(suggestSubstitutes(lib, bench, { preferred: [pick.id] })[0].entry.id, pick.id);
  assert.match(suggestSubstitutes(lib, bench, { preferred: [pick.id] })[0].why.join(), /substituto/);
  const done = new Map([[base[8].entry.key, 6]]);
  assert.ok(suggestSubstitutes(lib, bench, { done }).findIndex((s) => s.entry.id === base[8].entry.id) < 8);
  const first = base[0].entry;
  assert.ok(!suggestSubstitutes(lib, bench, { exclude: new Set([first.key]) }).some((s) => s.entry.id === first.id));
  assert.deepEqual(suggestSubstitutes(lib, null), []);
});

test('carga por músculo: principais contam 1, secundários 0,5, aquecimento não conta', () => {
  const sets = [{ type: 'warmup', done: true }, { type: 'normal', done: true }, { type: 'normal', done: true }];
  const load = muscleLoad(lib, [{ name: 'Supino reto', sets }, { name: 'Não existe', sets }]);
  assert.equal(load.chest, 2);
  assert.equal(load.triceps, 1);
  assert.equal(norm('  Élevação  LATERAL!'), 'elevacao lateral');
});

test('o plano de treino pode ser aplicado: todo exercício tem ficha e os substitutos preferidos existem', async () => {
  const { readFileSync } = await import('node:fs');
  const lib = buildLibrary(JSON.parse(readFileSync(new URL('../public/lib/index.json', import.meta.url))));
  const plan = JSON.parse(readFileSync(new URL('../../planos/hipertrofia-3x.json', import.meta.url)));
  const prefs = plan.tables.user_settings[0].data;
  for (const e of plan.tables.exercises) {
    const entry = lib.find(e.name);
    assert.ok(entry, `sem ficha: ${e.name}`);
    const wanted = prefs.substitutes[e.id] ?? [];
    for (const id of wanted) assert.ok(lib.byId.has(id), `substituto inexistente: ${id}`);
    const top = suggestSubstitutes(lib, entry, { preferred: wanted }).slice(0, wanted.length).map((s) => s.entry.id);
    assert.deepEqual([...top].sort(), [...wanted].sort(), `preferidos primeiro em ${e.name}`);
  }
});

test('figura da rotina: lado e região seguem o foco real de cada rotina do plano', async () => {
  const { readFileSync } = await import('node:fs');
  const { routineFocus } = await import('./library.js');
  const lib = buildLibrary(JSON.parse(readFileSync(new URL('../public/lib/index.json', import.meta.url))));
  const plan = JSON.parse(readFileSync(new URL('../../planos/hipertrofia-3x.json', import.meta.url)));
  const names = new Map(plan.tables.exercises.map((e) => [e.id, e.name]));
  const focus = (r) => { const f = routineFocus(lib, { ...r, exercises: r.exercises.map((x) => ({ ...x, name: names.get(x.exercise_id) })) }); return `${f.side}/${f.crop}`; };
  assert.deepEqual(plan.tables.routines.map(focus), ['front/up', 'back/low', 'back/up'], 'A: peito de frente; B: glúteo de costas, pernas; C: costas');
  // sem pista no nome, decide pelos músculos principais
  const by = (name, list) => { const f = routineFocus(lib, { name, exercises: list.map((n) => ({ name: n, target_sets: 3 })) }); return `${f.side}/${f.crop}`; };
  assert.equal(by('Treino 1', ['Supino reto', 'Supino inclinado com halteres', 'Puxada frontal']), 'front/up');
  assert.equal(by('Treino 2', ['Puxada frontal', 'Remada curvada', 'Supino reto']), 'back/up');
  assert.equal(by('Treino 3', ['Agachamento livre', 'Leg press', 'Rosca direta']), 'front/low');
  assert.equal(by('Vazia', []), 'front/null');
});
