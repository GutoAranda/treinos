// Regras de negócio puras (sem rede), compartilhadas pela camada de dados e pelos testes.

export const MUSCLE_GROUPS = ['Peito', 'Costas', 'Ombros', 'Bíceps', 'Tríceps', 'Antebraços', 'Pernas', 'Glúteos', 'Panturrilhas', 'Abdômen', 'Cardio', 'Outro'];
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
      superset: !!x.superset, // emenda com o exercício seguinte, sem descanso entre eles
      // Carga planejada (kg), opcional: é a referência da adesão; sem ela, vale a carga da sessão anterior.
      ...(num(x.target_weight, 0, 2000) > 0 ? { target_weight: num(x.target_weight, 0, 2000) } : {}),
    };
  });
  return { name, notes: str(body.notes, 1000), exercises };
}

/** Série planejada que ficou sem fazer: guarda só o tipo e o que estava previsto. */
const missedSet = (s) => {
  const reps = num(s?.reps, 0, 1000);
  return { type: SET_TYPES.includes(s?.type) ? s.type : 'normal', weight: num(s?.weight, 0, 2000), reps: reps === null ? null : Math.round(reps) };
};

/**
 * Normaliza os exercícios de um treino. Com onlyDone (treino concluído), `sets` fica só com as séries feitas;
 * as planejadas que não foram feitas vão para `missed`, e um exercício inteiro sem fazer fica com `sets` vazio.
 */
export function cleanWorkoutExercises(list, exById, { onlyDone = false } = {}) {
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    if (!exById.has(x.exercise_id)) throw new AppError(400, 'Exercício inválido no treino.');
    let sets = Array.isArray(x.sets) ? x.sets : [];
    // Ao concluir, o que não foi marcado vira "não feito"; ao corrigir um treino já concluído, o que já estava lá é mantido.
    const missed = onlyDone ? [...sets.filter((s) => !s.done), ...(Array.isArray(x.missed) ? x.missed : [])].slice(0, 30).map(missedSet) : [];
    if (onlyDone) sets = sets.filter((s) => s.done);
    if (onlyDone && sets.length === 0 && missed.length === 0) continue;
    out.push({
      exercise_id: x.exercise_id,
      rest_seconds: int(x.rest_seconds, 90, 0, 3600),
      notes: str(x.notes, 500),
      target_reps: str(x.target_reps, 20),
      superset: !!x.superset,
      // Como as séries são contadas: 'time' (segundos, ex.: prancha) ou 'side' (carga e repetições por lado).
      ...(['time', 'side', 'reps'].includes(x.mode) ? { mode: x.mode } : {}),
      // Nome do exercício original, quando este entrou como substituto (equipamento ocupado).
      ...(str(x.replaced, 80) ? { replaced: str(x.replaced, 80) } : {}),
      // Treino de semana de deload: fica fora da conta de cargas da adesão.
      ...(x.deload ? { deload: true } : {}),
      // Carga planejada na rotina no dia do treino (kg): fica guardada para a adesão valer pelo plano daquele dia.
      ...(num(x.target_weight, 0, 2000) > 0 ? { target_weight: num(x.target_weight, 0, 2000) } : {}),
      ...(missed.length ? { missed } : {}),
      sets: sets.map((s) => {
        const reps = num(s.reps, 0, 1000);
        const set = { type: SET_TYPES.includes(s.type) ? s.type : 'normal', weight: num(s.weight, 0, 2000), reps: reps === null ? null : Math.round(reps), done: !!s.done };
        // Cardio: tempo e distância no lugar de carga e repetições.
        // Repetições em reserva (quantas ainda daria para fazer): 0 a 5, opcional.
        const rir = num(s.rir, 0, 5);
        if (rir !== null) set.rir = Math.round(rir);
        const minutes = num(s.minutes, 0, 1440);
        const km = num(s.km, 0, 1000);
        if (minutes !== null) set.minutes = minutes;
        if (km !== null) set.km = km;
        const seconds = num(s.seconds, 0, 36000);
        if (seconds !== null) set.seconds = Math.round(seconds);
        return set;
      }),
    });
  }
  return out;
}

const doneSets = (x) => x.sets.filter((s) => s.done);
const setVolume = (s) => (s.type === 'warmup' ? 0 : (s.weight ?? 0) * (s.reps ?? 0));
// Exercício unilateral: a carga e as repetições são por lado, então o volume conta em dobro.
const sides = (x) => (x.mode === 'side' ? 2 : 1);

/** Séries concluídas do treino finalizado mais recente (exceto excludeId) que contém o exercício. */
export function previousSets(exerciseId, finishedDesc, excludeId) {
  for (const w of finishedDesc) {
    if (w.id === excludeId) continue;
    const sets = w.exercises.filter((x) => x.exercise_id === exerciseId).flatMap(doneSets);
    if (sets.length) return sets.map(({ done, ...rest }) => rest);
  }
  return [];
}

/** Melhores marcas anteriores do exercício (sem aquecimento), para avisar quando houver recorde. */
export function bestMarks(exerciseId, finished, excludeId) {
  const best = { weight: 0, one_rm: 0 };
  for (const w of finished) {
    if (w.id === excludeId) continue;
    for (const s of w.exercises.filter((x) => x.exercise_id === exerciseId).flatMap(doneSets)) {
      if (s.type === 'warmup' || !(s.weight > 0)) continue;
      best.weight = Math.max(best.weight, s.weight);
      if (s.reps > 0) best.one_rm = Math.max(best.one_rm, epley(s.weight, s.reps));
    }
  }
  return best;
}

const roundTo = (value, step) => Math.round(value / step) * step;

/**
 * Sugestão de carga para o exercício, a partir do que foi feito da última vez.
 * - 'top': todas as séries chegaram ao topo da faixa (ex.: 12 em "8-12") -> sobe a carga.
 * - 'rir': todas ficaram dentro da faixa e sobraram 3 ou mais repetições em reserva em todas -> sobe a carga.
 * - 'deload': semana de descarga -> cerca de 10% a menos.
 */
export function suggestProgression(previous, targetReps, { deload = false } = {}) {
  const nums = (String(targetReps ?? '').match(/\d+/g) ?? []).map(Number);
  const sets = (previous ?? []).filter((s) => s.type === 'normal' && s.weight > 0 && s.reps > 0);
  if (!sets.length) return null;
  const from = Math.max(...sets.map((s) => s.weight));
  const up = from + (from < 20 ? 1 : 2.5);
  if (deload) return { from, weight: Math.max(1, roundTo(from * 0.9, from < 20 ? 1 : 2.5)), sets: sets.length, reps: nums.at(-1) ?? null, reason: 'deload' };
  if (!nums.length) return null;
  const [bottom, top] = [nums[0], nums.at(-1)];
  if (sets.every((s) => s.weight === from && s.reps >= top)) return { from, weight: up, sets: sets.length, reps: top, reason: 'top' };
  if (sets.every((s) => s.weight === from && s.reps >= bottom && s.rir != null && s.rir >= 3)) return { from, weight: up, sets: sets.length, reps: top, reason: 'rir' };
  return null;
}

/** Séries de aquecimento progressivas até a carga de trabalho: 50% x 8, 70% x 4, 85% x 2. */
export function warmupSets(workKg) {
  if (!(workKg >= 20)) return [];
  const seen = new Set();
  return [[0.5, 8], [0.7, 4], [0.85, 2]]
    .map(([f, reps]) => ({ type: 'warmup', weight: Math.max(2.5, roundTo(workKg * f, 2.5)), reps, done: false }))
    .filter((s) => s.weight < workKg && !seen.has(s.weight) && seen.add(s.weight));
}

// ---------- Datas no fuso do aparelho ----------
export const dayKey = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
/** Segunda-feira da semana da data, como AAAA-MM-DD. */
export const weekKey = (d) => {
  const x = new Date(d);
  x.setHours(12, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return dayKey(x);
};

export const SETTINGS_DEFAULTS = {
  volume_targets: {}, // { 'Peito': 16, ... } séries por semana
  deload: { every: 7, last: null, current: null, snooze: null }, // every = 0 desliga
  track_rir: true,
  rest_alert: false,
  exercise_notes: {}, // { [id]: { note, url } }
  routine_folders: {}, // { [id da rotina]: 'nome da pasta' }
  routine_reserve: [], // ids das rotinas guardadas na reserva: fora da agenda e da lista principal, mas não apagadas
  workout_default: { time: '18:00', remind: 15 }, // horário e lembrete padrão do treino (remind nulo = sem lembrete; time vazio = sem horário)
  workout_today: null, // { date, start, dur, remind, skip } definido no check-in
  measure_every: 14, // dias entre lembretes de medidas e fotos (0 desliga)
  measure_snooze: null, // até quando o lembrete foi adiado (AAAA-MM-DD)
  exercise_modes: {}, // { [id do exercício]: 'time' | 'side' | 'reps' }
  cycle: null, // { preset, start: segunda-feira da 1ª semana }
  profile: { name: '', birth: '', figure: 'male' }, // figure: desenho do mapa muscular
  todo_recurring: [], // [{ id, text, days: [0..6], last: 'AAAA-MM-DD' }]
  todo_plan: {}, // { [id da tarefa]: { date, start, dur, remind } } (agenda do dia)
  todo_order: [], // ids das tarefas na ordem escolhida
  todo_star: [], // ids das tarefas marcadas como prioridade
  plan_history: [], // versões do plano (agenda e rotinas) com a data em que passaram a valer; base da adesão
  missed_backfilled: false, // os treinos antigos já foram comparados com as rotinas para marcar o que ficou sem fazer
  week_notes: {}, // { [segunda-feira da semana]: intenção escrita na revisão }
  med_stock: {}, // { [id da medicação]: { count, per_dose, at } }
  habit_goals: {}, // { [id do hábito]: vezes por semana (7 = todo dia) }
  checkout_hour: 17, // a partir desta hora a tela inicial oferece o checkout
  checkin_remind: { on: true, time: '07:30' }, // aviso do check-in da manhã (o servidor usa o mesmo padrão)
  substitutes: {}, // { [id do exercício]: [ids de fichas já usadas como substituto] }
};
export const mergeSettings = (data) => ({ ...SETTINGS_DEFAULTS, ...(data ?? {}), deload: { ...SETTINGS_DEFAULTS.deload, ...(data?.deload ?? {}) }, workout_default: { ...SETTINGS_DEFAULTS.workout_default, ...(data?.workout_default ?? {}) } });

/**
 * Situação da semana de deload (descarga).
 * Conta as semanas com treino desde a última descarga; ao atingir o intervalo, a descarga é sugerida.
 * `rolled` vem preenchido quando a semana de descarga terminou e precisa ser gravada como a última.
 */
export function deloadStatus(deload, finished, today = new Date()) {
  let d = { ...SETTINGS_DEFAULTS.deload, ...(deload ?? {}) };
  const thisWeek = weekKey(today);
  let rolled = null;
  if (d.current && d.current < thisWeek) { d = { ...d, last: d.current, current: null, snooze: null }; rolled = d; }
  const active = d.current === thisWeek;
  const weeks = new Set(finished.map((w) => weekKey(w.started_at)).filter((k) => k < thisWeek && (!d.last || k > d.last))).size;
  const due = d.every > 0 && !active && weeks >= d.every && !(d.snooze && d.snooze >= thisWeek);
  return { active, due, weeks, every: d.every, rolled, thisWeek };
}

/** Séries da semana por grupo muscular, ao lado da meta de cada um. */
export function weeklyVolume(finished, exById, targets, today = new Date()) {
  const monday = new Date(`${weekKey(today)}T00:00:00`);
  const done = new Map(muscleSets(finished, exById, monday).map((m) => [m.muscle_group, m.sets]));
  const groups = new Set([...done.keys(), ...Object.keys(targets ?? {}).filter((g) => targets[g] > 0)]);
  return [...groups].map((g) => ({ muscle_group: g, sets: done.get(g) ?? 0, target: Number(targets?.[g]) || 0 }))
    .sort((a, b) => (b.target - a.target) || (b.sets - a.sets) || a.muscle_group.localeCompare(b.muscle_group));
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
      best: bestMarks(x.exercise_id, finishedDesc, w.id),
    })),
  };
}

/** Resumo de um treino concluído (aquecimento não conta no volume). */
export function summarize(w, exById) {
  const sets = w.exercises.flatMap(doneSets);
  return {
    id: w.id, name: w.name, routine_id: w.routine_id, notes: w.notes, started_at: w.started_at, finished_at: w.finished_at,
    duration_seconds: Math.max(0, Math.round((new Date(w.finished_at) - new Date(w.started_at)) / 1000)),
    volume: w.exercises.reduce((a, x) => a + sides(x) * doneSets(x).reduce((b, s) => b + setVolume(s), 0), 0),
    sets_count: sets.length,
    // O que estava planejado e ficou sem fazer (séries e exercícios inteiros).
    missed_sets: w.exercises.reduce((a, x) => a + (x.missed?.length ?? 0), 0),
    missed_exercises: w.exercises.filter((x) => doneSets(x).length === 0 && x.missed?.length).length,
    exercise_names: w.exercises.filter((x) => doneSets(x).length).map((x) => exById.get(x.exercise_id)?.name ?? 'Exercício removido'),
  };
}

export const REP_MARKS = [1, 3, 5, 8, 10, 12];

/** Histórico por treino e recordes pessoais de um exercício. */
export function exerciseStats(exerciseId, finishedDesc) {
  const history = [];
  for (const w of [...finishedDesc].reverse()) {
    const mine = w.exercises.filter((x) => x.exercise_id === exerciseId);
    const sets = mine.flatMap(doneSets);
    if (!sets.length) continue;
    const mult = mine.some((x) => x.mode === 'side') ? 2 : 1;
    const h = { workout_id: w.id, workout_name: w.name, date: w.started_at, sets: [], best_weight: 0, best_1rm: 0, volume: 0, max_reps: 0, km: 0, minutes: 0, seconds: 0 };
    for (const s of sets) {
      const { done, ...shown } = s;
      h.sets.push(shown);
      h.km += s.km ?? 0;
      h.minutes += s.minutes ?? 0;
      if (s.type === 'warmup') continue;
      const weight = s.weight ?? 0;
      const reps = s.reps ?? 0;
      h.volume += weight * reps * mult;
      h.seconds = Math.max(h.seconds, s.seconds ?? 0);
      h.best_weight = Math.max(h.best_weight, weight);
      h.max_reps = Math.max(h.max_reps, reps);
      if (weight > 0 && reps > 0) h.best_1rm = Math.max(h.best_1rm, epley(weight, reps));
    }
    history.push(h);
  }
  const best = (key) => history.reduce((acc, h) => (h[key] > (acc?.value ?? 0) ? { value: h[key], date: h.date } : acc), null);
  // Recordes por faixa: a maior carga já feita com pelo menos N repetições.
  const rep_records = REP_MARKS.map((n) => {
    let top = null;
    for (const h of history) for (const x of h.sets) if (x.type !== 'warmup' && (x.reps ?? 0) >= n && (x.weight ?? 0) > (top?.weight ?? 0)) top = { reps: n, weight: x.weight, done_reps: x.reps, date: h.date };
    return top;
  }).filter(Boolean);
  return { history, rep_records, records: { weight: best('best_weight'), one_rm: best('best_1rm'), volume: best('volume'), reps: best('max_reps'), km: best('km'), minutes: best('minutes'), seconds: best('seconds') } };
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

/** Horas entre deitar e acordar (atravessando a meia-noite), em quartos de hora. */
export function sleepBetween(bed, wake) {
  if (!isTime(bed) || !isTime(wake)) return null;
  const min = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  return Math.round((((min(wake) - min(bed) + 1440) % 1440) / 60) * 4) / 4;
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
  out.bed_time = isTime(body.bed_time) ? body.bed_time : null;
  out.wake_time = isTime(body.wake_time) ? body.wake_time : null;
  out.sleep_hours = num(body.sleep_hours, 0, 24) ?? sleepBetween(out.bed_time, out.wake_time);
  const energy = num(body.energy, -2, 2);
  out.energy = energy === null ? null : Math.round(energy);
  out.alcohol = !!body.alcohol;
  out.note = str(body.note, 1000);
  return out;
}

/** Check-in da manhã: sono da noite (opcional) e como acordou (opcional). */
export function cleanCheckin(body) {
  const bed_time = isTime(body.bed_time) ? body.bed_time : null;
  const wake_time = isTime(body.wake_time) ? body.wake_time : null;
  const feeling = num(body.wake_feeling, -2, 2);
  return {
    date: cleanDate(body.date), bed_time, wake_time,
    sleep_hours: num(body.sleep_hours, 0, 24) ?? sleepBetween(bed_time, wake_time),
    wake_feeling: feeling === null ? null : Math.round(feeling),
  };
}

export function cleanTodoText(text) {
  const out = str(text, 200);
  if (!out) throw new AppError(400, 'Escreva a tarefa.');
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

const describeSchedule = (m) => (m.as_needed ? 'se necessário' : m.times.join(', '));

/** Descreve em texto o que mudou em uma medicação, para o histórico. Nulo se nada relevante mudou. */
export function medicationChange(before, after) {
  if (!before) return `Início${after.dose ? ` · ${after.dose}` : ''} · ${describeSchedule(after)}`;
  const parts = [];
  if (before.dose !== after.dose) parts.push(`Dose: ${before.dose || '—'} → ${after.dose || '—'}`);
  if (describeSchedule(before) !== describeSchedule(after)) parts.push(`Horários: ${describeSchedule(before)} → ${describeSchedule(after)}`);
  if (before.active !== after.active) parts.push(after.active ? 'Retomada' : 'Pausada');
  return parts.length ? parts.join(' · ') : null;
}

export function cleanHabit(body) {
  const name = str(body.name, 60);
  if (!name) throw new AppError(400, 'Informe o nome do hábito.');
  return { name, active: body.active !== false };
}

export function cleanEvent(body) {
  const medication_name = str(body.medication_name, 80);
  const description = str(body.description, 300);
  if (!medication_name || !description) throw new AppError(400, 'Informe a medicação e o que mudou.');
  return { date: cleanDate(body.date), medication_name, description };
}

// ---------- Sono importado ----------
/**
 * Junta períodos de sono em noites. Cada período: { start, end (Date), asleep (bool) }.
 * A noite pertence ao dia em que a pessoa acordou; cochilos iniciados entre 12h e 18h são ignorados.
 */
export function nightsFromSegments(segments) {
  const nights = new Map();
  for (const seg of segments) {
    if (!(seg.end > seg.start) || seg.end - seg.start > 20 * 3600000) continue;
    const h = seg.start.getHours();
    if (h >= 12 && h < 18) continue;
    const day = new Date(seg.start);
    if (h >= 18) day.setDate(day.getDate() + 1);
    const key = dayKey(day);
    const n = nights.get(key) ?? { date: key, first: seg.start, last: seg.end, asleepMs: 0, anyAsleep: false, spans: [] };
    if (seg.start < n.first) n.first = seg.start;
    if (seg.end > n.last) n.last = seg.end;
    if (seg.asleep) { n.anyAsleep = true; n.spans.push([seg.start.getTime(), seg.end.getTime()]); }
    nights.set(key, n);
  }
  const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return [...nights.values()].map((n) => {
    // Soma o tempo dormindo sem contar duas vezes períodos sobrepostos (relógio e celular registram a mesma noite).
    let ms = 0;
    let end = 0;
    for (const [a, b] of n.spans.sort((x, y) => x[0] - y[0])) { if (b > end) { ms += b - Math.max(a, end); end = b; } }
    if (!n.anyAsleep) ms = n.last - n.first; // só há "na cama": usa o intervalo inteiro
    return { date: n.date, hours: Math.round((ms / 3600000) * 4) / 4, bed_time: hhmm(n.first), wake_time: hhmm(n.last) };
  }).filter((n) => n.hours > 0 && n.hours <= 24).sort((a, b) => a.date.localeCompare(b.date));
}

/** Lê registros de sono de um trecho do export.xml do Apple Saúde. */
export function parseAppleSleep(xml) {
  const out = [];
  const attr = (tag, name) => tag.match(new RegExp(`${name}="([^"]*)"`))?.[1];
  const date = (v) => new Date(v.replace(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) ([+-]\d\d)(\d\d)$/, '$1T$2$3:$4'));
  for (const m of xml.matchAll(/<Record\b[^>]*type="HKCategoryTypeIdentifierSleepAnalysis"[^>]*>/g)) {
    const value = attr(m[0], 'value') ?? '';
    if (/Awake/i.test(value)) continue;
    const start = date(attr(m[0], 'startDate') ?? '');
    const end = date(attr(m[0], 'endDate') ?? '');
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) continue;
    out.push({ start, end, asleep: /Asleep/i.test(value) });
  }
  return out;
}

/** Lê um CSV simples: data;deitou;acordou;horas (cabeçalho opcional; vírgula ou ponto e vírgula). */
export function parseSleepCsv(text) {
  const nights = [];
  for (const line of text.split(/\r?\n/)) {
    // Com ponto e vírgula ou tabulação, a vírgula é decimal; só é separador se for o único candidato.
    const cells = line.split(/[;\t]/.test(line) ? /[;\t]/ : ',').map((c) => c.trim().replace(/^"|"$/g, ''));
    let [d, bed, wake, hours] = cells;
    const br = d?.match(/^(\d\d)\/(\d\d)\/(\d{4})$/);
    if (br) d = `${br[3]}-${br[2]}-${br[1]}`;
    if (!isDate(d)) continue;
    bed = isTime(bed) ? bed : null;
    wake = isTime(wake) ? wake : null;
    const h = num(hours, 0, 24) ?? sleepBetween(bed, wake);
    if (h == null || h <= 0) continue;
    nights.push({ date: d, hours: h, bed_time: bed, wake_time: wake });
  }
  return nights;
}

export function cleanNights(list) {
  return (Array.isArray(list) ? list : []).filter((n) => isDate(n.date) && num(n.hours, 0, 24) > 0)
    .map((n) => ({ date: n.date, hours: num(n.hours, 0, 24), bed_time: isTime(n.bed_time) ? n.bed_time : null, wake_time: isTime(n.wake_time) ? n.wake_time : null }));
}

/** Ciclos de treino prontos: cada semana tem um nome, uma orientação de esforço e, na última, o deload. */
export const CYCLES = {
  '3+1': { name: '4 semanas: 3 de carga e 1 de deload', weeks: [
    { name: 'Base', note: 'Pare com cerca de 3 repetições de reserva. Técnica e amplitude.' },
    { name: 'Carga', note: 'Pare com cerca de 2 repetições de reserva. Suba carga ou repetições.' },
    { name: 'Pico', note: 'Pare com 1 repetição de reserva. É a semana mais pesada.' },
    { name: 'Deload', note: 'Metade das séries e carga cerca de 10% menor.', deload: true },
  ] },
  '5+1': { name: '6 semanas: 5 de carga e 1 de deload', weeks: [
    { name: 'Base', note: 'Pare com cerca de 3 repetições de reserva.' },
    { name: 'Base 2', note: 'Mesmo esforço, uma repetição a mais por série onde der.' },
    { name: 'Carga', note: 'Pare com cerca de 2 repetições de reserva.' },
    { name: 'Carga 2', note: 'Mesmo esforço, um pouco mais de carga.' },
    { name: 'Pico', note: 'Pare com 1 repetição de reserva. É a semana mais pesada.' },
    { name: 'Deload', note: 'Metade das séries e carga cerca de 10% menor.', deload: true },
  ] },
  '7+1': { name: '8 semanas: 7 de carga e 1 de deload', weeks: [
    { name: 'Base', note: 'Pare com cerca de 3 repetições de reserva.' },
    { name: 'Base 2', note: 'Mesmo esforço, uma repetição a mais por série onde der.' },
    { name: 'Carga', note: 'Pare com cerca de 2 repetições de reserva.' },
    { name: 'Carga 2', note: 'Mesmo esforço, um pouco mais de carga.' },
    { name: 'Carga 3', note: 'Mantenha a progressão; observe o cansaço acumulado.' },
    { name: 'Pico', note: 'Pare com 1 repetição de reserva.' },
    { name: 'Pico 2', note: 'Última semana pesada antes de descansar.' },
    { name: 'Deload', note: 'Metade das séries e carga cerca de 10% menor.', deload: true },
  ] },
};

/** Em que semana do ciclo a data cai. O ciclo recomeça sozinho ao terminar. Nulo se não há ciclo. */
export function cycleStatus(cycle, today = new Date()) {
  const def = cycle && CYCLES[cycle.preset];
  if (!def || !cycle.start) return null;
  const start = new Date(`${cycle.start}T00:00:00`);
  const now = new Date(`${weekKey(today)}T00:00:00`);
  const passed = Math.round((now - start) / (7 * 86400000));
  if (passed < 0) return null;
  const index = passed % def.weeks.length;
  return { preset: cycle.preset, name: def.name, index, total: def.weeks.length, week: def.weeks[index], round: Math.floor(passed / def.weeks.length) + 1 };
}

/**
 * Acumula passos, frequência cardíaca e peso de um export do Apple Saúde, pedaço a pedaço
 * (o arquivo pode ter centenas de megabytes; nada além dos totais por dia fica na memória).
 * O dia é o que está escrito no registro, no fuso em que foi medido.
 */
export function activityAggregator() {
  const steps = new Map(); // dia → fonte → passos
  const hr = new Map(); // dia → { sum, n }
  const rhr = new Map();
  const weights = new Map();
  const attr = (tag, name) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
  return {
    add(xml) {
      for (const m of xml.matchAll(/<Record\b[^>]*type="HKQuantityTypeIdentifier(StepCount|HeartRate|RestingHeartRate|BodyMass)"[^>]*>/g)) {
        const value = Number(attr(m[0], 'value'));
        const day = (attr(m[0], 'startDate') ?? '').slice(0, 10);
        if (!Number.isFinite(value) || !/^\d{4}-\d\d-\d\d$/.test(day)) continue;
        if (m[1] === 'StepCount') {
          const by = steps.get(day) ?? steps.set(day, new Map()).get(day);
          const src = attr(m[0], 'sourceName') ?? '';
          by.set(src, (by.get(src) ?? 0) + value);
        } else if (m[1] === 'BodyMass') {
          weights.set(day, /lb/i.test(attr(m[0], 'unit') ?? '') ? value * 0.45359237 : value);
        } else {
          const map = m[1] === 'HeartRate' ? hr : rhr;
          const cur = map.get(day) ?? { sum: 0, n: 0 };
          map.set(day, { sum: cur.sum + value, n: cur.n + 1 });
        }
      }
    },
    /** Dias a partir de `since`. Com mais de uma fonte de passos no dia (celular e relógio), vale a maior, para não somar em dobro. */
    result(since = '') {
      const mean = (x) => (x ? Math.round((x.sum / x.n) * 10) / 10 : null);
      const dates = [...new Set([...steps.keys(), ...hr.keys(), ...rhr.keys()])].filter((d) => d >= since).sort();
      return {
        days: dates.map((date) => ({ date, steps: steps.has(date) ? Math.round(Math.max(...steps.get(date).values())) : null, resting_hr: mean(rhr.get(date)), avg_hr: mean(hr.get(date)) })),
        weights: [...weights].filter(([d]) => d >= since).sort().map(([date, kg]) => ({ date, weight_kg: Math.round(kg * 10) / 10 })),
      };
    },
  };
}

/**
 * Uma tarefa que se repete deve entrar hoje?
 * - semanal (padrão): nos dias da semana marcados em `days`, só no próprio dia;
 * - quinzenal (freq 'biweekly'): a cada 14 dias a partir de `anchor`;
 * - mensal (freq 'monthly'): no dia `day` de cada mês (em meses mais curtos, no último dia).
 * Quinzenal e mensal recuperam o dia perdido: se o app não foi aberto na data, a tarefa entra na abertura seguinte.
 * `last` é a última data em que a regra gerou (ou em que foi criada).
 */
export function ruleDue(rule, todayKey) {
  if (!rule || rule.last === todayKey) return false;
  const day = (key) => new Date(`${key}T12:00:00Z`);
  const key = (d) => d.toISOString().slice(0, 10);
  const today = day(todayKey);
  if (rule.freq === 'biweekly' || rule.freq === 'monthly') {
    // Data prevista mais recente, olhando até 31 dias para trás.
    for (let back = 0; back <= 31; back++) {
      const d = new Date(today.getTime() - back * 86400000);
      const k = key(d);
      const hit = rule.freq === 'biweekly'
        ? /^\d{4}-\d\d-\d\d$/.test(rule.anchor ?? '') && k >= rule.anchor && Math.round((d - day(rule.anchor)) / 86400000) % 14 === 0
        : d.getUTCDate() === Math.min(Number(rule.day) || 1, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate());
      if (hit) return !rule.last || k > rule.last;
    }
    return false;
  }
  return Array.isArray(rule.days) && rule.days.includes(today.getUTCDay());
}

/** Lembrete padrão de quem entra na agenda: 10 minutos antes (a pessoa pode mudar em cada item). */
export const DEFAULT_REMIND = 10;

/** A regra de repetição cai exatamente nesta data? (para mostrar as próximas vezes na agenda) */
export function occursOn(rule, dateKey) {
  if (!rule || !/^\d{4}-\d\d-\d\d$/.test(dateKey ?? '')) return false;
  const d = new Date(`${dateKey}T12:00:00Z`);
  if (rule.freq === 'biweekly') {
    if (!/^\d{4}-\d\d-\d\d$/.test(rule.anchor ?? '') || dateKey < rule.anchor) return false;
    return Math.round((d - new Date(`${rule.anchor}T12:00:00Z`)) / 86400000) % 14 === 0;
  }
  if (rule.freq === 'monthly') {
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    return d.getUTCDate() === Math.min(Number(rule.day) || 1, last);
  }
  return Array.isArray(rule.days) && rule.days.includes(d.getUTCDay());
}

/** Sinais do dia que a pessoa marca no checkout (um toque em cada um que aconteceu). */
export const DAY_SIGNALS = [
  { key: 'racing', label: 'Pensamento ou fala acelerados', short: 'pensamento acelerado' },
  { key: 'impulse', label: 'Impulsividade', hint: 'Gastos, riscos ou decisões de repente', short: 'impulsividade' },
  { key: 'anhedonia', label: 'Perda de prazer nas coisas', short: 'perda de prazer' },
  { key: 'isolation', label: 'Isolamento', hint: 'Evitou pessoas ou compromissos', short: 'isolamento' },
  { key: 'appetite', label: 'Apetite alterado', hint: 'Bem mais ou bem menos que o habitual', short: 'apetite alterado' },
];
/** Desejo sexual em relação ao habitual da própria pessoa. */
export const LIBIDO = [
  { value: -1, label: 'Abaixo do habitual' }, { value: 0, label: 'Habitual' }, { value: 1, label: 'Acima do habitual' }, { value: 2, label: 'Muito acima do habitual' },
];

/** Normaliza os indicadores extras do dia; devolve nulo se nada foi informado. */
export function cleanExtras(body) {
  const known = new Set(DAY_SIGNALS.map((x) => x.key));
  const signals = [...new Set((Array.isArray(body?.signals) ? body.signals : []).filter((k) => known.has(k)))];
  const lib = num(body?.libido, -1, 2);
  const data = { signals, libido: lib === null ? null : Math.round(lib), libido_risk: !!body?.libido_risk, harm: !!body?.harm };
  return data;
}

/** Circunferências além da cintura, na ordem em que o registro guiado pergunta. Guardadas junto dos extras do dia. */
export const BODY_EXTRA = ['chest_cm', 'arm_cm', 'abdomen_cm', 'hip_cm', 'thigh_cm', 'calf_cm'];
/** Normaliza as circunferências extras; devolve só as que foram informadas. */
export function cleanBody(body) {
  const out = {};
  for (const k of BODY_EXTRA) { const v = num(body?.[k], 0, 300); if (v !== null) out[k] = v; }
  return out;
}

/**
 * Treino antigo (gravado antes de o app guardar o que ficou sem fazer): reconstrói as séries e os exercícios
 * não feitos comparando com a rotina de origem. Devolve a nova lista de exercícios, ou nulo se não falta nada.
 * Um exercício que entrou como substituto conta no lugar do original da rotina.
 */
export function backfillMissed(workout, routine, exById) {
  if (!routine || workout.exercises.some((x) => x.missed?.length)) return null;
  const blank = (n) => Array.from({ length: n }, () => ({ type: 'normal', weight: null, reps: null }));
  const list = workout.exercises.map((x) => ({ ...x }));
  let changed = false;
  for (const r of routine.exercises ?? []) {
    const name = exById.get(r.exercise_id)?.name;
    const mine = list.filter((x) => x.exercise_id === r.exercise_id || (name && x.replaced === name));
    const target = Math.max(1, Number(r.target_sets) || 1);
    const done = mine.reduce((a, x) => a + x.sets.filter((s) => s.done !== false && s.type !== 'warmup').length, 0);
    if (done >= target) continue;
    changed = true;
    if (mine.length) mine[0].missed = blank(target - done);
    else list.push({ exercise_id: r.exercise_id, rest_seconds: r.rest_seconds ?? 90, notes: '', target_reps: r.target_reps ?? '', superset: false, missed: blank(target), sets: [] });
  }
  return changed ? list : null;
}

/**
 * O que sobrou de um dia para o checkout: só tarefas abertas daquele dia (ou atrasadas).
 * Ficam de fora as concluídas e as que já foram remarcadas para depois, pela data ou pelo horário na agenda.
 */
export function leftoverOf(todos, plan, dateKey) {
  return todos.filter((t) => !t.done && t.date <= dateKey && !(plan?.[t.id]?.date > dateKey));
}

/**
 * O que ficou para trás nesta semana (segunda a domingo) e pode ser repescado no treino em curso:
 * séries marcadas como não feitas em treinos concluídos e os exercícios de um treino previsto para um dia que passou em branco.
 * A dívida de um exercício diminui com as séries dele feitas depois, em qualquer treino da semana, e some quando zera.
 * Exercícios que já estão no treino em andamento não entram.
 */
export function leftBehind({ finished = [], schedule = [], routines = [], active = null, today = new Date(), halve = false }) {
  const week = weekKey(today);
  const todayK = dayKey(today);
  const mine = finished.filter((w) => weekKey(w.started_at) === week);
  const events = mine.map((w) => ({ at: new Date(w.started_at).getTime(), w }));
  const routinesDone = new Set([...mine, ...(active ? [active] : [])].map((w) => w.routine_id).filter(Boolean));
  const trainedOn = new Set(mine.map((w) => dayKey(w.started_at)));
  for (const s of schedule) {
    const d = new Date(`${week}T12:00:00`);
    d.setDate(d.getDate() + ((s.weekday + 6) % 7));
    const key = dayKey(d);
    const routine = routines.find((r) => r.id === s.routine_id);
    // Só dia que já passou, sem treino nenhum, de uma rotina que não foi feita em outro dia da semana.
    if (!routine || key >= todayK || trainedOn.has(key) || routinesDone.has(routine.id)) continue;
    d.setHours(23, 59, 0, 0);
    events.push({ at: d.getTime(), routine, key });
  }
  events.sort((a, b) => a.at - b.at);
  const debt = new Map();
  const owe = (id, n, from, date, x) => {
    if (!(n > 0)) return;
    const cur = debt.get(id);
    if (cur) cur.sets += n;
    else debt.set(id, { exercise_id: id, sets: n, from, date, target_reps: x.target_reps ?? '', rest_seconds: x.rest_seconds ?? 90 });
  };
  for (const ev of events) {
    if (ev.w) {
      for (const x of ev.w.exercises ?? []) {
        const cur = debt.get(x.exercise_id);
        const done = (x.sets ?? []).filter((t) => t.done !== false).length;
        if (cur && done) { cur.sets -= done; if (cur.sets <= 0) debt.delete(x.exercise_id); }
      }
      for (const x of ev.w.exercises ?? []) owe(x.exercise_id, x.missed?.length ?? 0, ev.w.name, dayKey(ev.w.started_at), x);
    } else {
      for (const x of ev.routine.exercises ?? []) owe(x.exercise_id, halve ? Math.ceil((x.target_sets ?? 3) / 2) : (x.target_sets ?? 3), ev.routine.name, ev.key, x);
    }
  }
  const inActive = new Set((active?.exercises ?? []).map((x) => x.exercise_id));
  return [...debt.values()].filter((d) => !inActive.has(d.exercise_id)).map((d) => ({ ...d, sets: Math.min(d.sets, 10) }));
}

/**
 * Treino em andamento: os exercícios vão ficando na ordem em que foram de fato feitos.
 * Chamada logo depois de marcar uma série do exercício `xi`. Se foi a primeira série feita dele (ou do superset dele),
 * o exercício sobe para logo depois dos que já foram começados; os que ainda não começaram seguem na ordem do plano.
 * Superset anda junto. Devolve a lista e a nova posição do exercício.
 */
export function orderAsDone(exercises, xi) {
  const groups = [];
  exercises.forEach((x, i) => {
    const prev = groups.at(-1);
    if (prev && exercises[i - 1].superset) prev.push(i); else groups.push([i]);
  });
  const doneIn = (g) => g.reduce((n, i) => n + (exercises[i].sets ?? []).filter((t) => t.done).length, 0);
  const mine = groups.find((g) => g.includes(xi));
  if (!mine || doneIn(mine) !== 1) return { list: exercises, index: xi };
  const others = groups.filter((g) => g !== mine);
  const order = [...others.filter((g) => doneIn(g) > 0), mine, ...others.filter((g) => doneIn(g) === 0)].flat();
  if (order.every((i, k) => i === k)) return { list: exercises, index: xi };
  return { list: order.map((i) => exercises[i]), index: order.indexOf(xi) };
}

// ---------- Drop sets ----------
const setKind = (s) => (s?.type === 'warmup' ? 'warmup' : s?.type === 'drop' ? 'drop' : 'work');
/**
 * Série do treino passado que corresponde à fileira `si`: a de mesma natureza (aquecimento, trabalho ou drop) e mesma ordem.
 * Sem isso, um drop ou aquecimento a mais desloca todas as referências das fileiras seguintes.
 */
export function matchPrevious(sets, previous, si) {
  const kind = setKind(sets[si]);
  const order = sets.slice(0, si).filter((s) => setKind(s) === kind).length;
  return (previous ?? []).filter((s) => setKind(s) === kind)[order] ?? null;
}
/** Carga sugerida para um drop: cerca de 20% abaixo da série de origem, arredondada ao passo usual do peso. */
export function dropWeight(weight, unit = 'kg') {
  const w = Number(weight);
  if (!(w > 0)) return null;
  const step = unit === 'lb' ? 5 : w < 20 ? 1 : 2.5;
  return Math.max(step, Math.round((w * 0.8) / step) * step);
}
/** Onde entra um drop novo: logo depois da última série feita (e dos drops que ela já tem); sem série feita, no fim. */
export function dropPosition(sets) {
  let at = sets.findLastIndex((s) => s.done);
  if (at < 0) at = sets.length - 1;
  while (sets[at + 1]?.type === 'drop') at++;
  return at + 1;
}

// ---------- Superset ----------
/** Exercícios emendados com `xi` (superset): posições do grupo, na ordem. Sozinho, devolve só ele. */
export function supersetGroup(exercises, xi) {
  let a = xi, b = xi;
  while (a > 0 && exercises[a - 1].superset) a--;
  while (b < exercises.length - 1 && exercises[b].superset) b++;
  return Array.from({ length: b - a + 1 }, (_, k) => a + k);
}
const rounds = (x) => (x.sets ?? []).filter((s) => s.done && s.type !== 'warmup' && s.type !== 'drop').length;
/**
 * Superset, depois de marcar uma série do exercício `xi`: para onde ir e se é hora de descansar.
 * Enquanto algum exercício seguinte do grupo estiver uma rodada atrás, vai para ele, sem descanso.
 * Fechada a rodada, descansa e volta ao primeiro do grupo que ainda tem série. Fora de superset, `group` tem um só.
 */
export function supersetStep(exercises, xi) {
  const group = supersetGroup(exercises, xi);
  const pending = (i) => exercises[i].sets.some((s) => !s.done);
  const behind = group.find((i) => i > xi && pending(i) && rounds(exercises[i]) < rounds(exercises[xi]));
  if (behind != null) return { group, next: behind, rest: false, round: rounds(exercises[xi]) };
  return { group, next: group.find(pending) ?? null, rest: true, round: rounds(exercises[xi]) };
}
