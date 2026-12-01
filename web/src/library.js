// Biblioteca de exercícios (base aberta free-exercise-db, domínio público): fichas, músculos e duas fotos por exercício.
// Os arquivos ficam em ./lib e são carregados só quando necessários; o service worker os guarda para uso offline.
import { useEffect, useState } from 'react';

export const MUSCLE_NAMES = {
  abdominals: 'Abdômen', abductors: 'Abdutores', adductors: 'Adutores', biceps: 'Bíceps', calves: 'Panturrilhas', chest: 'Peitoral',
  forearms: 'Antebraços', glutes: 'Glúteos', hamstrings: 'Posteriores de coxa', lats: 'Dorsais', 'lower back': 'Lombar',
  'middle back': 'Meio das costas', neck: 'Pescoço', quadriceps: 'Quadríceps', shoulders: 'Ombros', traps: 'Trapézio', triceps: 'Tríceps',
};
export const LEVELS = { beginner: 'Iniciante', intermediate: 'Intermediário', expert: 'Avançado' };
export const CATEGORIES = { strength: 'Musculação', stretching: 'Alongamento', plyometrics: 'Pliometria', strongman: 'Strongman', powerlifting: 'Powerlifting', cardio: 'Cardio', 'olympic weightlifting': 'Levantamento olímpico' };

export const norm = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export const imageUrl = (libId, frame) => `./lib/img/${libId}/${frame}.jpg`;

let libPromise = null;
let instrPromise = null;

/** Monta os índices de busca a partir do arquivo compacto. */
export function buildLibrary(raw) {
  const items = raw.items.map(([id, name, en, group, equipment, primary, secondary, level, category, frames, force = '', mechanic = '']) => (
    { id, name, en, group, equipment, primary, secondary, level, category, frames, force, mechanic, key: norm(name), keyEn: norm(en) }
  ));
  const byId = new Map(items.map((x) => [x.id, x]));
  const byName = new Map(items.map((x) => [x.key, x]));
  const alias = new Map(Object.entries(raw.alias).map(([name, id]) => [norm(name), id]));
  return {
    items,
    byId,
    /** Ficha correspondente a um exercício do app: primeiro pelos nomes já conhecidos, depois pelo nome igual. */
    find: (name) => byId.get(alias.get(norm(name))) ?? byName.get(norm(name)) ?? null,
  };
}

export const loadLibrary = () => (libPromise ??= fetch('./lib/index.json').then((r) => { if (!r.ok) throw new Error('biblioteca indisponível'); return r.json(); }).then(buildLibrary).catch((e) => { libPromise = null; throw e; }));
export const loadInstructions = () => (instrPromise ??= fetch('./lib/instructions.json').then((r) => r.json()).catch((e) => { instrPromise = null; throw e; }));

/** Biblioteca carregada, ou nulo enquanto carrega (ou se estiver offline sem cópia guardada). */
export function useLibrary() {
  const [lib, setLib] = useState(null);
  useEffect(() => { let alive = true; loadLibrary().then((l) => alive && setLib(l)).catch(() => {}); return () => { alive = false; }; }, []);
  return lib;
}

export function useInstructions(libId) {
  const [steps, setSteps] = useState(null);
  useEffect(() => {
    let alive = true;
    setSteps(null);
    if (libId) loadInstructions().then((all) => alive && setSteps(all[libId] ?? [])).catch(() => alive && setSteps([]));
    return () => { alive = false; };
  }, [libId]);
  return steps;
}

/**
 * Carga por músculo de um conjunto de exercícios feitos: cada série conta 1 para os músculos principais
 * e 0,5 para os secundários. Devolve { músculo: séries equivalentes }.
 */
export function muscleLoad(lib, exercises) {
  const load = {};
  for (const x of exercises) {
    const entry = lib?.find(x.name);
    const sets = x.sets.filter((s) => s.done !== false && s.type !== 'warmup').length;
    if (!entry || !sets) continue;
    for (const m of entry.primary) load[m] = (load[m] ?? 0) + sets;
    for (const m of entry.secondary) load[m] = (load[m] ?? 0) + sets * 0.5;
  }
  return load;
}

/**
 * Substitutos para um exercício (ex.: quando o equipamento está ocupado), do mais ao menos parecido.
 * Só entram exercícios da mesma categoria e com o mesmo músculo principal. Pesam a favor: já ter sido
 * escolhido como substituto antes, nome do movimento parecido, mesmo tipo (composto/isolado, empurrar/puxar), músculos
 * secundários em comum, usar OUTRO equipamento e você já ter feito o exercício.
 * @param opts.done      Map nome normalizado -> quantas vezes você já fez
 * @param opts.exclude   nomes (normalizados) que não devem aparecer (já estão no treino)
 * @param opts.preferred ids de fichas já escolhidas antes como substituto deste exercício
 */
const NOT_MOVEMENT = new Set(['barbell', 'dumbbell', 'dumbbells', 'cable', 'machine', 'smith', 'kettlebell', 'kettlebells', 'band', 'bands', 'ez', 'e', 'z', 'bar',
  'with', 'the', 'a', 'on', 'of', 'to', 'and', 'using', 'version', 'grip', 'medium', 'attachment', 'rope']);
/** Palavras que descrevem o movimento no nome original (sem equipamento nem conectivos): "bench press", "incline press"... */
const movement = (x) => new Set(x.keyEn.split(' ').map((w) => w.replace(/s$/, '')).filter((w) => w && !NOT_MOVEMENT.has(w)));
const LOADED = ['Barra', 'Halteres', 'Máquina', 'Cabo'];

export function suggestSubstitutes(lib, entry, { done = new Map(), exclude = new Set(), preferred = [] } = {}) {
  if (!lib || !entry) return [];
  const main = entry.primary[0];
  const words = movement(entry);
  const out = [];
  for (const x of lib.items) {
    const chosen = preferred.includes(x.id); // escolhido pela pessoa (ou pelo plano): entra mesmo fora do filtro
    if (x.id === entry.id || exclude.has(x.key) || (!chosen && (x.category !== entry.category || x.primary[0] !== main))) continue;
    const times = done.get(x.key) ?? 0;
    const shared = x.secondary.filter((m) => entry.secondary.includes(m)).length;
    // Semelhança do movimento pelo nome: "bench press" com halteres é mais próximo do supino com barra que uma flexão.
    const other = movement(x);
    const common = [...words].filter((w) => other.has(w)).length;
    const alike = common / (new Set([...words, ...other]).size || 1);
    const score = (chosen ? 100 : 0)
      + Math.round(alike * 45)
      // Exercício com carga pede substituto com carga: peso corporal fica como segunda opção.
      + (LOADED.includes(entry.equipment) && LOADED.includes(x.equipment) ? 12 : 0)
      + (x.mechanic && x.mechanic === entry.mechanic ? 30 : 0)
      + (x.force && x.force === entry.force ? 20 : 0)
      + Math.min(15, shared * 8)
      + (x.equipment !== entry.equipment ? 25 : 0)
      + Math.min(20, times * 4)
      - (x.equipment === 'Outro' ? 15 : 0) // elásticos, kettlebell, bola: menos provável de estar à mão
      - (x.level === 'expert' ? 10 : 0);
    const why = [chosen && 'substituto preferido', times > 0 && `você já fez ${times}×`, x.equipment !== entry.equipment && 'outro equipamento'].filter(Boolean);
    out.push({ entry: x, score, why });
  }
  return out.sort((a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name, 'pt'));
}

// Músculos que o desenho só mostra de costas ou só de frente. Ombros, braços e panturrilhas aparecem nos dois lados
// e o abdômen costuma ser acessório, então não decidem.
const BACK_ONLY = ['lats', 'middle back', 'lower back', 'traps', 'glutes', 'hamstrings'];
const FRONT_ONLY = ['chest', 'quadriceps', 'adductors'];
const LOWER_BODY = ['glutes', 'hamstrings', 'quadriceps', 'adductors', 'abductors', 'calves'];
const BACK_WORDS = /costas|dorsal|dorsais|gluteo|gluteos|posterior|posteriores|lombar/;
const FRONT_WORDS = /peito|peitoral|quadriceps|adutor|adutores/;
const total = (load, keys) => keys.reduce((a, k) => a + (load[k] ?? 0), 0);

/**
 * Como ilustrar uma rotina: séries planejadas por músculo (principais contam 1; secundários, meio)
 * e o enquadramento da figura. O lado é decidido, nesta ordem, pelo que o nome da rotina declara como foco
 * ("foco em peito", "costas e braços"), e depois pelos músculos PRINCIPAIS dos exercícios; a região
 * (tronco ou pernas), por onde está a maior parte das séries.
 */
export function routineFocus(lib, routine) {
  const load = {};
  const primary = {};
  for (const x of routine.exercises ?? []) {
    const entry = lib?.find(x.name);
    if (!entry) continue;
    const sets = x.target_sets ?? 3;
    for (const m of entry.primary) { load[m] = (load[m] ?? 0) + sets; primary[m] = (primary[m] ?? 0) + sets; }
    for (const m of entry.secondary) load[m] = (load[m] ?? 0) + sets * 0.5;
  }
  const all = total(load, Object.keys(load));
  if (!all) return { load, side: 'front', crop: null };
  // "foco em X" vale mais do que o resto do nome; sem essa expressão, vale o nome inteiro.
  const name = norm(routine.name);
  const said = name.includes('foco em') ? name.slice(name.indexOf('foco em')) : name;
  // Se o nome cita os dois lados, vale o que vem primeiro ("Glúteo, adutores…" tem o glúteo como foco).
  const back = said.search(BACK_WORDS), front = said.search(FRONT_WORDS);
  const side = back >= 0 && (front < 0 || back < front) ? 'back'
    : front >= 0 ? 'front'
      : total(primary, BACK_ONLY) > total(primary, FRONT_ONLY) ? 'back' : 'front';
  const lower = total(load, LOWER_BODY);
  return { load, side, crop: lower > all - lower ? 'low' : 'up' };
}
