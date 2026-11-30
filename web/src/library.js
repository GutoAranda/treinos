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
  const items = raw.items.map(([id, name, en, group, equipment, primary, secondary, level, category, frames]) => (
    { id, name, en, group, equipment, primary, secondary, level, category, frames, key: norm(name), keyEn: norm(en) }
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
