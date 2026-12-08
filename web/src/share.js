// Compartilhar uma rotina por link. O link carrega a própria rotina (nome, exercícios, séries),
// sem passar por servidor: quem abre vê uma prévia e decide se quer adicioná-la às suas rotinas.
const enc = (text) => btoa(String.fromCharCode(...new TextEncoder().encode(text))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const dec = (code) => new TextDecoder().decode(Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

/** Rotina (já com nome e grupo de cada exercício) → código para o link. */
export function encodeRoutine(routine, exById) {
  const e = routine.exercises.map((x) => {
    const ex = exById.get(x.exercise_id);
    return [x.name ?? ex?.name ?? '', ex?.muscle_group ?? x.muscle_group ?? 'Outro', ex?.equipment ?? 'Outro', x.target_sets ?? 3, x.target_reps ?? '', x.rest_seconds ?? 90, x.superset ? 1 : 0, x.target_weight > 0 ? x.target_weight : 0];
  });
  return enc(JSON.stringify({ v: 1, n: routine.name, o: routine.notes ?? '', e }));
}

/** Várias rotinas num link só (um plano), com os dias da agenda de cada uma. */
export function encodePlan(routines, exById, schedule = []) {
  const r = routines.map((x) => JSON.parse(dec(encodeRoutine(x, exById)))).map(({ n, o, e }) => ({ n, o, e }));
  const d = schedule.map((s) => [s.weekday, routines.findIndex((x) => x.id === s.routine_id)]).filter(([, i]) => i >= 0);
  return enc(JSON.stringify({ v: 2, r, d }));
}

/** Código de um link (de uma rotina ou de um plano) → { routines, days: { dia da semana: posição da rotina } }. */
export function decodePlan(code) {
  let d;
  try { d = JSON.parse(dec(code)); } catch { throw new Error('Este link de rotina está incompleto ou foi alterado.'); }
  if (d?.v !== 2) return { routines: [decodeRoutine(code)], days: {} };
  if (!Array.isArray(d.r) || d.r.length === 0 || d.r.length > 12) throw new Error('Este link de rotinas não é válido.');
  const routines = d.r.map((x) => decodeRoutine(enc(JSON.stringify({ v: 1, n: x?.n, o: x?.o, e: x?.e }))));
  const days = {};
  for (const p of Array.isArray(d.d) ? d.d : []) {
    const [w, i] = Array.isArray(p) ? p.map(Number) : [];
    if (Number.isInteger(w) && w >= 0 && w <= 6 && Number.isInteger(i) && i >= 0 && i < routines.length) days[w] = i;
  }
  return { routines, days };
}

/** Código do link → rotina legível. Lança erro se o link estiver incompleto ou alterado. */
export function decodeRoutine(code) {
  let d;
  try { d = JSON.parse(dec(code)); } catch { throw new Error('Este link de rotina está incompleto ou foi alterado.'); }
  if (d?.v !== 1 || typeof d.n !== 'string' || !Array.isArray(d.e) || d.e.length > 60) throw new Error('Este link de rotina não é válido.');
  const text = (v, max) => String(v ?? '').slice(0, max);
  return {
    name: text(d.n, 80), notes: text(d.o, 1000),
    exercises: d.e.filter((x) => Array.isArray(x) && x[0]).map((x) => ({
      name: text(x[0], 80), muscle_group: text(x[1], 30), equipment: text(x[2], 30),
      target_sets: Math.max(1, Math.min(20, Math.round(Number(x[3]) || 3))), target_reps: text(x[4], 20),
      rest_seconds: Math.max(0, Math.min(3600, Math.round(Number(x[5]) || 0))), superset: !!x[6],
      ...(Number(x[7]) > 0 ? { target_weight: Math.min(2000, Number(x[7])) } : {}),
    })),
  };
}

export const routineLink = (code) => `${window.location.origin}${window.location.pathname}#/rotinas/importar/${code}`;
