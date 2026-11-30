// Regras de negócio puras (sem rede), compartilhadas pela camada de dados e pelos testes.

export const MUSCLE_GROUPS = ['Peito', 'Costas', 'Ombros', 'Bíceps', 'Tríceps', 'Pernas', 'Glúteos', 'Panturrilhas', 'Abdômen', 'Cardio', 'Outro'];
export const EQUIPMENT = ['Barra', 'Halteres', 'Máquina', 'Cabo', 'Peso corporal', 'Outro'];
const SET_TYPES = ['normal', 'warmup', 'drop', 'failure'];

export class AppError extends Error {
  constructor(status, message, data = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
export const int = (v, def, min, max) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};
export const num = (v, min, max) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(typeof v === 'string' ? v.replace(',', '.') : v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
};

/** Estimativa de 1RM pela fórmula de Epley. */
export const epley = (weight, reps) => (reps === 1 ? weight : Math.round(weight * (1 + reps / 30) * 10) / 10);

export function cleanExercise(body) {
  const name = str(body.name, 80);
  if (!name) throw new AppError(400, 'Informe o nome do exercício.');
  return {
    name,
    muscle_group: MUSCLE_GROUPS.includes(body.muscle_group) ? body.muscle_group : 'Outro',
    equipment: EQUIPMENT.includes(body.equipment) ? body.equipment : 'Outro',
  };
}

export function cleanRoutine(body, exById) {
  const name = str(body.name, 80);
  if (!name) throw new AppError(400, 'Informe o nome da rotina.');
  const exercises = (Array.isArray(body.exercises) ? body.exercises : []).map((x) => {
    if (!exById.has(x.exercise_id)) throw new AppError(400, 'Exercício inválido na rotina.');
    return {
      exercise_id: x.exercise_id,
      target_sets: int(x.target_sets, 3, 1, 20),
      target_reps: str(x.target_reps, 20),
      rest_seconds: int(x.rest_seconds, 90, 0, 3600),
    };
  });
  return { name, notes: str(body.notes, 1000), exercises };
}

/** Normaliza os exercícios de um treino. Com onlyDone, descarta séries não concluídas e exercícios vazios. */
export function cleanWorkoutExercises(list, exById, { onlyDone = false } = {}) {
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    if (!exById.has(x.exercise_id)) throw new AppError(400, 'Exercício inválido no treino.');
    let sets = Array.isArray(x.sets) ? x.sets : [];
    if (onlyDone) sets = sets.filter((s) => s.done);
    if (onlyDone && sets.length === 0) continue;
    out.push({
      exercise_id: x.exercise_id,
      rest_seconds: int(x.rest_seconds, 90, 0, 3600),
      notes: str(x.notes, 500),
      sets: sets.map((s) => {
        const reps = num(s.reps, 0, 1000);
        return { type: SET_TYPES.includes(s.type) ? s.type : 'normal', weight: num(s.weight, 0, 2000), reps: reps === null ? null : Math.round(reps), done: !!s.done };
      }),
    });
  }
  return out;
}

const doneSets = (x) => x.sets.filter((s) => s.done);
const setVolume = (s) => (s.type === 'warmup' ? 0 : (s.weight ?? 0) * (s.reps ?? 0));

/** Séries concluídas do treino finalizado mais recente (exceto excludeId) que contém o exercício. */
export function previousSets(exerciseId, finishedDesc, excludeId) {
  for (const w of finishedDesc) {
    if (w.id === excludeId) continue;
    const sets = w.exercises.filter((x) => x.exercise_id === exerciseId).flatMap(doneSets);
    if (sets.length) return sets.map(({ type, weight, reps }) => ({ type, weight, reps }));
  }
  return [];
}

/** Treino no formato usado pelas telas: com nomes dos exercícios e séries anteriores. */
export function hydrateWorkout(w, exById, finishedDesc) {
  return {
    ...w,
    exercises: w.exercises.map((x) => ({
      ...x,
      name: exById.get(x.exercise_id)?.name ?? 'Exercício removido',
      muscle_group: exById.get(x.exercise_id)?.muscle_group ?? 'Outro',
      previous: previousSets(x.exercise_id, finishedDesc, w.id),
    })),
  };
}

/** Resumo de um treino concluído (aquecimento não conta no volume). */
export function summarize(w, exById) {
  const sets = w.exercises.flatMap(doneSets);
  return {
    id: w.id, name: w.name, routine_id: w.routine_id, notes: w.notes, started_at: w.started_at, finished_at: w.finished_at,
    duration_seconds: Math.max(0, Math.round((new Date(w.finished_at) - new Date(w.started_at)) / 1000)),
    volume: sets.reduce((a, s) => a + setVolume(s), 0),
    sets_count: sets.length,
    exercise_names: w.exercises.map((x) => exById.get(x.exercise_id)?.name ?? 'Exercício removido'),
  };
}

/** Histórico por treino e recordes pessoais de um exercício. */
export function exerciseStats(exerciseId, finishedDesc) {
  const history = [];
  for (const w of [...finishedDesc].reverse()) {
    const sets = w.exercises.filter((x) => x.exercise_id === exerciseId).flatMap(doneSets);
    if (!sets.length) continue;
    const h = { workout_id: w.id, workout_name: w.name, date: w.started_at, sets: [], best_weight: 0, best_1rm: 0, volume: 0, max_reps: 0 };
    for (const s of sets) {
      h.sets.push({ type: s.type, weight: s.weight, reps: s.reps });
      if (s.type === 'warmup') continue;
      const weight = s.weight ?? 0;
      const reps = s.reps ?? 0;
      h.volume += weight * reps;
      h.best_weight = Math.max(h.best_weight, weight);
      h.max_reps = Math.max(h.max_reps, reps);
      if (weight > 0 && reps > 0) h.best_1rm = Math.max(h.best_1rm, epley(weight, reps));
    }
    history.push(h);
  }
  const best = (key) => history.reduce((acc, h) => (h[key] > (acc?.value ?? 0) ? { value: h[key], date: h.date } : acc), null);
  return { history, records: { weight: best('best_weight'), one_rm: best('best_1rm'), volume: best('volume'), reps: best('max_reps') } };
}

/** Séries concluídas (sem aquecimento) por grupo muscular desde uma data. */
export function muscleSets(finished, exById, since) {
  const from = since ? new Date(since) : new Date(0);
  const count = new Map();
  for (const w of finished) {
    if (new Date(w.started_at) < from) continue;
    for (const x of w.exercises) {
      const n = doneSets(x).filter((s) => s.type !== 'warmup').length;
      if (!n) continue;
      const g = exById.get(x.exercise_id)?.muscle_group ?? 'Outro';
      count.set(g, (count.get(g) ?? 0) + n);
    }
  }
  return [...count].map(([muscle_group, sets]) => ({ muscle_group, sets })).sort((a, b) => b.sets - a.sets);
}

/** Quantos treinos concluídos incluem cada exercício. */
export function timesDone(finished) {
  const count = new Map();
  for (const w of finished) {
    for (const id of new Set(w.exercises.filter((x) => doneSets(x).length).map((x) => x.exercise_id))) count.set(id, (count.get(id) ?? 0) + 1);
  }
  return count;
}

// ---------- Saúde ----------
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const isTime = (v) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

export function cleanDate(v) {
  if (!isDate(v)) throw new AppError(400, 'Data inválida.');
  return v;
}

export const MOOD_SCALES = ['depression', 'elevation', 'irritability', 'anxiety'];

export function cleanMood(body) {
  const out = { date: cleanDate(body.date) };
  for (const key of MOOD_SCALES) {
    const v = body[key];
    if (v === null || v === undefined || v === '' || !Number.isInteger(Number(v)) || v < 0 || v > 3) {
      throw new AppError(400, 'Preencha as quatro escalas (de nenhum a grave).');
    }
    out[key] = Number(v);
  }
  out.sleep_hours = num(body.sleep_hours, 0, 24);
  out.alcohol = !!body.alcohol;
  out.note = str(body.note, 1000);
  return out;
}

export function cleanMedication(body) {
  const name = str(body.name, 80);
  if (!name) throw new AppError(400, 'Informe o nome da medicação.');
  const as_needed = !!body.as_needed;
  const times = as_needed ? [] : [...new Set((Array.isArray(body.times) ? body.times : []).filter(isTime))].sort();
  if (!as_needed && times.length === 0) throw new AppError(400, 'Informe ao menos um horário ou marque "se necessário".');
  return { name, dose: str(body.dose, 60), times, as_needed, active: body.active !== false };
}

/** Novo início e fim de um treino concluído a partir de data/hora de início e duração em minutos. */
export function cleanWorkoutTimes(body) {
  const start = new Date(body.started_at);
  const minutes = Number(body.duration_minutes);
  if (Number.isNaN(start.getTime())) throw new AppError(400, 'Data de início inválida.');
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) throw new AppError(400, 'Duração inválida (de 1 a 1440 minutos).');
  if (start.getTime() > Date.now()) throw new AppError(400, 'O treino não pode começar no futuro.');
  return { started_at: start.toISOString(), finished_at: new Date(start.getTime() + Math.round(minutes) * 60000).toISOString() };
}

/**
 * Adesão às medicações de horário fixo entre duas datas (AAAA-MM-DD, inclusive).
 * Conta apenas medicações ativas, a partir do dia em que foram cadastradas.
 */
export function adherence(medications, logs, from, to) {
  const taken = new Set(logs.filter((l) => l.slot).map((l) => `${l.medication_id}|${l.date}|${l.slot}`));
  let expected = 0;
  let done = 0;
  for (let d = new Date(`${from}T12:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) {
    const day = d.toISOString().slice(0, 10);
    for (const m of medications) {
      if (!m.active || m.as_needed || (m.created_at ?? '').slice(0, 10) > day) continue;
      for (const slot of m.times) {
        expected += 1;
        if (taken.has(`${m.id}|${day}|${slot}`)) done += 1;
      }
    }
  }
  return { expected, done, percent: expected ? Math.round((done / expected) * 100) : null };
}
