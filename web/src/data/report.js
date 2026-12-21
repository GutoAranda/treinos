// Relatório de treino em texto, para a pessoa compartilhar com quem a orienta (personal, assistente).
// Só treino: plano, o que foi feito, adesão e evolução. Nada de saúde, humor ou medicação.
import { dayKey, epley } from './logic.js';

const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const n1 = (v) => (Math.round(v * 10) / 10).toLocaleString('pt-BR');
const n0 = (v) => Math.round(v).toLocaleString('pt-BR');
const dm = (d) => { const x = new Date(d); return `${String(x.getDate()).padStart(2, '0')}/${String(x.getMonth() + 1).padStart(2, '0')}`; };
const dmy = (d) => `${dm(d)}/${new Date(d).getFullYear()}`;
const pct = (a, b) => (b > 0 ? `${Math.round((a / b) * 100)}%` : 'sem base');
const done = (x) => (x.sets ?? []).filter((s) => s.done !== false);
const work = (x) => done(x).filter((s) => s.type !== 'warmup');
const TIPO = { warmup: ' aq.', drop: ' drop', failure: ' falha' };

/** Uma série em texto curto: "80×10 RIR 2", "40 s", "5 km · 30 min". */
export function setText(s) {
  if (s.minutes != null || s.km != null) return [s.km != null && `${n1(s.km)} km`, s.minutes != null && `${n1(s.minutes)} min`].filter(Boolean).join(' · ');
  const load = s.weight > 0 ? n1(s.weight) : null;
  const main = s.seconds != null ? [load, `${s.seconds} s`].filter(Boolean).join('×') : load && s.reps != null ? `${load}×${s.reps}` : load ?? (s.reps != null ? `${s.reps} reps` : '—');
  return `${main}${TIPO[s.type] ?? ''}${s.rir != null && s.rir !== '' ? ` RIR ${s.rir}` : ''}`;
}

// ---------- Versões do plano ----------
// O plano (dias da agenda e o que cada rotina pede) muda quando o personal troca o treino. Cada versão fica guardada
// com a data em que passou a valer, para cada dia ser medido pelo plano que valia nele.

/** Retrato do plano atual: dias da agenda e, por rotina, [exercício, séries, repetições, carga]. */
export function planSnapshot(schedule = [], routines = []) {
  return {
    days: Object.fromEntries([...schedule].sort((a, b) => a.weekday - b.weekday).map((x) => [x.weekday, x.routine_id])),
    routines: Object.fromEntries([...routines].sort((a, b) => a.id - b.id).map((r) => [r.id, (r.exercises ?? []).map((x) => [x.exercise_id, x.target_sets ?? 3, x.target_reps ?? '', x.target_weight ?? null])])),
  };
}
const samePlan = (a, b) => JSON.stringify([a.days, a.routines]) === JSON.stringify([b.days, b.routines]);
/** Acrescenta o retrato ao histórico se o plano mudou. Mudanças no mesmo dia viram uma versão só. */
export function recordPlan(history, snap, date) {
  const list = Array.isArray(history) ? history : [];
  const last = list.at(-1);
  if (!last) return [{ from: '', ...snap }]; // primeira versão: vale para tudo o que veio antes
  if (samePlan(last, snap)) return list;
  if (last.from === date) {
    const prev = list.at(-2);
    return prev && samePlan(prev, snap) ? list.slice(0, -1) : [...list.slice(0, -1), { from: date, ...snap }];
  }
  return [...list, { from: date, ...snap }].slice(-40);
}
/** Versão do plano que valia no dia. */
export function planAt(history, key) {
  let cur = history[0];
  for (const h of history) if (h.from <= key) cur = h;
  return cur;
}
const prescription = (ver, id) => Object.entries(ver.routines ?? {}).flatMap(([rid, xs]) => xs.filter((x) => x[0] === id).map((x) => `${rid}:${x[2]}:${x[3]}`)).sort().join('|');
const planIds = (ver) => Object.values(ver.routines ?? {}).flatMap((xs) => xs.map((x) => x[0]));

/**
 * Adesão ao plano no período: treinos previstos na agenda, séries planejadas e cargas.
 * Carga cumprida = série com carga igual ou maior que a planejada. A planejada é a carga definida na rotina
 * (guardada no treino como target_weight); sem ela, é a maior carga da sessão anterior do mesmo exercício.
 * `finished` é o histórico inteiro (as sessões anteriores ao período servem de referência).
 * Com `history` (versões do plano), cada dia é medido pelo plano que valia nele, e a referência de carga de um exercício
 * recomeça quando o plano muda o que pede dele (repetições ou carga): a primeira sessão da fase nova não é comparada à antiga.
 * Repetições: série cumprida = repetições iguais ou acima do mínimo da faixa planejada. Semana de deload não entra nas cargas.
 */
export function planAdherence({ finished = [], schedule = [], history = null, from, to, today = new Date() }) {
  const versions = Array.isArray(history) && history.length ? history : null;
  const current = Object.fromEntries(schedule.map((x) => [x.weekday, x.routine_id]));
  const planned_on = (key, dow) => (versions ? planAt(versions, key).days : current)[dow] != null;
  const asc = [...finished].sort((a, b) => new Date(a.started_at) - new Date(b.started_at));
  const inRange = (w) => { const k = dayKey(w.started_at); return k >= from && k <= to; };
  const todayK = dayKey(today);
  const last = Math.min(new Date(`${to}T12:00:00`).getTime(), new Date(`${todayK}T12:00:00`).getTime());
  // O treino previsto para hoje só entra na conta depois de feito: o dia ainda não acabou.
  const trainedToday = asc.some((w) => dayKey(w.started_at) === todayK);
  let planned = 0;
  for (let d = new Date(`${from}T12:00:00`); d.getTime() <= last; d.setDate(d.getDate() + 1)) if (planned_on(dayKey(d), d.getDay()) && (dayKey(d) !== todayK || trainedToday)) planned += 1;
  const out = { workouts: { done: 0, planned }, sets: { done: 0, planned: 0 }, loads: { kept: 0, total: 0, byRoutine: 0 }, reps: { kept: 0, total: 0 }, records: [], planChanges: (versions ?? []).map((v) => v.from).filter((d) => d && d >= from && d <= to) };
  let ver = null;
  const ref = new Map();
  const best = new Map();
  for (const w of asc) {
    const counts = inRange(w);
    if (counts) out.workouts.done += 1;
    if (versions) {
      const now = planAt(versions, dayKey(w.started_at));
      // Fase nova: o exercício cujo pedido mudou volta a ficar sem referência de carga.
      if (ver && now !== ver) for (const id of new Set([...planIds(ver), ...planIds(now)])) if (prescription(ver, id) !== prescription(now, id)) ref.delete(id);
      ver = now;
    }
    const sessionMax = new Map();
    for (const x of w.exercises ?? []) {
      const sets = work(x);
      if (counts) { out.sets.done += sets.length; out.sets.planned += sets.length + (x.missed?.length ?? 0); }
      const b = best.get(x.exercise_id) ?? { weight: 0, one_rm: 0 };
      let record = false;
      const floor = x.mode === 'time' ? 0 : Number((String(x.target_reps ?? '').match(/\d+/) ?? [])[0]) || 0;
      if (counts && floor) for (const t of sets) if (t.reps != null && t.type !== 'drop') { out.reps.total += 1; if (t.reps >= floor) out.reps.kept += 1; }
      for (const s of sets) {
        if (!(s.weight > 0)) continue;
        const goal = x.target_weight > 0 ? x.target_weight : ref.get(x.exercise_id);
        if (counts && goal > 0 && !x.deload && s.type !== 'drop') { out.loads.total += 1; if (x.target_weight > 0) out.loads.byRoutine += 1; if (s.weight >= goal) out.loads.kept += 1; }
        const rm = s.reps > 0 ? epley(s.weight, s.reps) : 0;
        if (b.weight > 0 && (s.weight > b.weight || rm > b.one_rm)) record = true;
        if (!x.deload) sessionMax.set(x.exercise_id, Math.max(sessionMax.get(x.exercise_id) ?? 0, s.weight));
      }
      for (const s of sets) if (s.weight > 0) { b.weight = Math.max(b.weight, s.weight); if (s.reps > 0) b.one_rm = Math.max(b.one_rm, epley(s.weight, s.reps)); }
      best.set(x.exercise_id, b);
      if (counts && record) out.records.push({ exercise_id: x.exercise_id, date: dayKey(w.started_at) });
    }
    for (const [id, kg] of sessionMax) ref.set(id, kg);
  }
  return out;
}

const ratio = (a, b) => (b > 0 ? Math.min(1, a / b) : null);
/** Nota de adesão (0 a 100): média das partes que têm base (treinos, séries, cargas). Sem base nenhuma, null. */
export function adherenceScore(ad) {
  const parts = { workouts: ratio(ad.workouts.done, ad.workouts.planned), sets: ratio(ad.sets.done, ad.sets.planned), reps: ratio(ad.reps?.kept ?? 0, ad.reps?.total ?? 0), loads: ratio(ad.loads.kept, ad.loads.total) };
  const have = Object.values(parts).filter((v) => v !== null);
  return { parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v === null ? null : Math.round(v * 100)])), score: have.length ? Math.round((have.reduce((a, b) => a + b, 0) / have.length) * 100) : null };
}

/** Adesão semana a semana (segunda a domingo), da mais antiga para a atual. A semana atual conta só até hoje. */
export function weeklyAdherence({ finished = [], schedule = [], history = null, today = new Date(), weeks = 6 }) {
  const monday = new Date(today); monday.setHours(12, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const out = [];
  for (let i = weeks - 1; i >= 0; i -= 1) {
    const a = new Date(monday); a.setDate(a.getDate() - i * 7);
    const b = new Date(a); b.setDate(b.getDate() + 6);
    const ad = planAdherence({ finished, schedule, history, from: dayKey(a), to: dayKey(b), today });
    out.push({ from: dayKey(a), to: dayKey(b), ...ad, ...adherenceScore(ad) });
  }
  return out;
}

/** Relatório do período em Markdown. `exById`: Map de id para { name, muscle_group }. */
export function trainingReport({ finished = [], routines = [], schedule = [], history = null, exById = new Map(), from, to, today = new Date() }) {
  const name = (id) => exById.get(id)?.name ?? 'Exercício removido';
  const asc = [...finished].sort((a, b) => new Date(a.started_at) - new Date(b.started_at));
  const mine = asc.filter((w) => { const k = dayKey(w.started_at); return k >= from && k <= to; });
  const ad = planAdherence({ finished, schedule, history, from, to, today });
  const recordOn = new Set(ad.records.map((r) => `${r.exercise_id}|${r.date}`));
  const L = [];
  L.push(`# Relatório de treino: ${dmy(`${from}T12:00:00`)} a ${dmy(`${to}T12:00:00`)}`, '');
  L.push(`Gerado pelo app Aranda em ${dmy(today)}. Cargas em kg. Séries no formato carga×repetições; "aq." é aquecimento e não entra nas contas; RIR é repetições em reserva.`, '');
  if (!mine.length) { L.push('Nenhum treino concluído neste período.'); return L.join('\n'); }

  const volume = mine.reduce((a, w) => a + (w.exercises ?? []).reduce((b, x) => b + (x.mode === 'side' ? 2 : 1) * work(x).reduce((c, s) => c + (s.weight ?? 0) * (s.reps ?? 0), 0), 0), 0);
  const minutes = mine.map((w) => (new Date(w.finished_at) - new Date(w.started_at)) / 60000).filter((m) => m > 0);
  L.push('## Adesão ao plano', '');
  L.push(`- Treinos: ${ad.workouts.done} feitos de ${ad.workouts.planned} previstos na agenda (${pct(Math.min(ad.workouts.done, ad.workouts.planned), ad.workouts.planned)}).`);
  L.push(`- Séries: ${ad.sets.done} feitas de ${ad.sets.planned} planejadas nos treinos realizados (${pct(ad.sets.done, ad.sets.planned)}).`);
  L.push(`- Cargas: ${ad.loads.kept} de ${ad.loads.total} séries com carga igual ou maior que a planejada (${pct(ad.loads.kept, ad.loads.total)}). Em ${ad.loads.byRoutine} delas a planejada veio da rotina; nas demais, da sessão anterior do mesmo exercício.`);
  L.push(`- Repetições: ${ad.reps.kept} de ${ad.reps.total} séries com repetições no mínimo da faixa planejada ou acima (${pct(ad.reps.kept, ad.reps.total)}).`);
  if (ad.planChanges.length) L.push(`- O plano mudou no período (${ad.planChanges.map((d) => dm(`${d}T12:00:00`)).join(', ')}): cada dia foi medido pelo plano que valia nele, e a referência de carga recomeça nos exercícios que mudaram.`);
  L.push(`- Volume total: ${n0(volume)} kg. Duração média: ${minutes.length ? n0(minutes.reduce((a, b) => a + b, 0) / minutes.length) : '—'} min. Recordes no período: ${ad.records.length}.`);
  L.push('', 'Observações sobre as contas: os treinos previstos usam a agenda que valia em cada dia; semana de deload não entra na conta de cargas; a carga planejada é a definida na rotina no dia do treino e, quando a rotina não define carga, a maior carga da sessão anterior do mesmo exercício.', '');

  L.push('## Plano atual', '');
  const byDay = [...schedule].sort((a, b) => ((a.weekday + 6) % 7) - ((b.weekday + 6) % 7)).map((s) => `${DIAS[s.weekday]} ${routines.find((r) => r.id === s.routine_id)?.name ?? '—'}`);
  L.push(byDay.length ? `Agenda semanal: ${byDay.join('; ')}.` : 'Sem agenda semanal definida.', '');
  for (const r of routines) {
    L.push(`### ${r.name}`);
    for (const x of r.exercises ?? []) L.push(`- ${name(x.exercise_id)}: ${x.target_sets ?? '?'} séries${x.target_reps ? ` de ${x.target_reps}` : ''}${x.target_weight > 0 ? ` com ${n1(x.target_weight)} kg` : ''}, descanso ${x.rest_seconds ?? 90} s${x.superset ? ' (superset com o próximo)' : ''}`);
    if (r.notes) L.push(`Nota da rotina: ${r.notes}`);
    L.push('');
  }

  L.push('## Evolução por exercício', '');
  const per = new Map();
  for (const w of mine) for (const x of w.exercises ?? []) { if (!per.has(x.exercise_id)) per.set(x.exercise_id, []); per.get(x.exercise_id).push({ w, x }); }
  for (const [id, rows] of per) {
    L.push(`### ${name(id)}${exById.get(id)?.muscle_group ? ` (${exById.get(id).muscle_group})` : ''}`);
    const tops = [];
    for (const { w, x } of rows) {
      const sets = done(x);
      const miss = x.missed?.length ?? 0;
      const top = Math.max(0, ...work(x).map((s) => s.weight ?? 0));
      if (top > 0) tops.push({ top, rm: Math.max(0, ...work(x).filter((s) => s.weight > 0 && s.reps > 0).map((s) => epley(s.weight, s.reps))) });
      const extra = [x.target_weight > 0 && `planejado ${n1(x.target_weight)} kg`, miss && `${miss} ${miss === 1 ? 'série não feita' : 'séries não feitas'}`, x.replaced && `no lugar de ${x.replaced}`, recordOn.has(`${id}|${dayKey(w.started_at)}`) && 'recorde', x.notes && `nota: ${x.notes}`].filter(Boolean);
      L.push(`- ${dm(w.started_at)}: ${sets.length ? sets.map(setText).join(', ') : 'não feito'}${extra.length ? ` (${extra.join('; ')})` : ''}`);
    }
    if (tops.length > 1) {
      const [a, b] = [tops[0], tops.at(-1)];
      const delta = a.top > 0 ? Math.round(((b.top - a.top) / a.top) * 100) : 0;
      L.push(`- Tendência: maior carga ${n1(a.top)} → ${n1(b.top)} kg (${delta > 0 ? '+' : ''}${delta}%)${a.rm > 0 && b.rm > 0 ? `; 1RM estimado ${n1(a.rm)} → ${n1(b.rm)} kg` : ''}.`);
    }
    L.push('');
  }

  L.push('## Sessões', '');
  for (const w of mine) {
    const d = new Date(w.started_at);
    const min = Math.round((new Date(w.finished_at) - d) / 60000);
    const order = (w.exercises ?? []).filter((x) => done(x).length).map((x) => name(x.exercise_id));
    const skipped = (w.exercises ?? []).filter((x) => !done(x).length && x.missed?.length).map((x) => name(x.exercise_id));
    L.push(`- ${DIAS[d.getDay()]} ${dm(d)} · ${w.name}${min > 0 ? ` · ${min} min` : ''}: ${order.join(' → ') || 'sem séries'}${skipped.length ? `. Não feitos: ${skipped.join(', ')}` : ''}${w.notes ? `. Nota: ${w.notes}` : ''}`);
  }
  return L.join('\n');
}

// ---------- Rendimento de um treino ----------
const lowReps = (t) => { const m = /\d+/.exec(String(t ?? '')); return m ? Number(m[0]) : null; };
/** Melhor série de trabalho do exercício e a medida usada para comparar sessões (1RM estimado, repetições ou tempo). */
function topSet(x) {
  const kindOf = (s) => (s.weight > 0 && s.reps > 0 ? 'rm' : s.weight > 0 ? 'load' : s.reps > 0 ? 'reps' : s.seconds > 0 ? 'time' : 'cardio');
  const scoreOf = (s, kind) => (kind === 'rm' ? epley(s.weight, s.reps) : kind === 'load' ? s.weight * 1000 + (s.seconds ?? 0) : kind === 'reps' ? s.reps : kind === 'time' ? s.seconds : (s.km ?? s.minutes ?? 0));
  const sets = work(x);
  if (!sets.length) return null;
  const kind = kindOf(sets[0]);
  return sets.filter((s) => kindOf(s) === kind).map((s) => ({ kind, score: scoreOf(s, kind), set: s })).reduce((a, b) => (b.score > a.score ? b : a));
}
const volOf = (x) => (x.mode === 'side' ? 2 : 1) * work(x).reduce((a, s) => a + (s.weight ?? 0) * (s.reps ?? 0), 0);

/**
 * Rendimento de um treino concluído: o que foi cumprido do plano e como cada exercício foi em relação à sessão anterior dele.
 * Cada exercício é comparado pela melhor série (1RM estimado); empate na melhor série é decidido pelo volume.
 * Treino de deload não é julgado como queda. Só compara com sessões anteriores à data deste treino.
 */
export function workoutFeedback(workout, finished = []) {
  const before = finished.filter((w) => w.id !== workout.id && w.started_at < workout.started_at).sort((a, b) => (a.started_at < b.started_at ? 1 : -1));
  const deload = workout.exercises.some((x) => x.deload);
  const plan = { sets: { done: 0, planned: 0 }, reps: { kept: 0, total: 0 }, loads: { kept: 0, total: 0 } };
  const exercises = [];
  for (const x of workout.exercises) {
    const mine = work(x);
    const missed = (x.missed ?? []).filter((s) => s.type !== 'warmup').length;
    plan.sets.done += mine.length;
    plan.sets.planned += mine.length + missed;
    const min = x.mode === 'time' ? null : lowReps(x.target_reps);
    if (min) for (const s of mine) if (s.reps != null && s.type !== 'drop') { plan.reps.total++; if (s.reps >= min) plan.reps.kept++; }
    let prevX = null;
    for (const w of before) { prevX = w.exercises.find((y) => y.exercise_id === x.exercise_id && work(y).length && !y.deload); if (prevX) break; }
    const goal = x.target_weight > 0 ? x.target_weight : prevX ? Math.max(0, ...work(prevX).map((s) => s.weight ?? 0)) : 0;
    if (goal > 0 && !x.deload) for (const s of mine) if (s.weight != null && s.type !== 'drop') { plan.loads.total++; if (s.weight >= goal) plan.loads.kept++; }
    const now = topSet(x);
    const prev = prevX ? topSet(prevX) : null;
    let best = { weight: 0, rm: 0 };
    for (const w of before) for (const y of w.exercises) if (y.exercise_id === x.exercise_id) for (const s of work(y)) if (s.weight > 0) { best.weight = Math.max(best.weight, s.weight); if (s.reps > 0) best.rm = Math.max(best.rm, epley(s.weight, s.reps)); }
    let trend = 'new';
    if (!now) trend = 'skipped';
    else if (prev && prev.kind === now.kind) {
      const d = prev.score > 0 ? (now.score - prev.score) / prev.score : 0;
      const dv = volOf(prevX) > 0 ? (volOf(x) - volOf(prevX)) / volOf(prevX) : 0;
      trend = d > 0.005 ? 'up' : d < -0.005 ? 'down' : dv > 0.03 ? 'up' : dv < -0.03 ? 'down' : 'same';
    }
    const record = now?.set.weight > 0 && best.weight > 0 && (now.set.weight > best.weight ? 'carga' : now.kind === 'rm' && now.score > best.rm ? '1rm' : null);
    exercises.push({ exercise_id: x.exercise_id, name: x.name, trend, now: now ? setText(now.set) : null, prev: prev ? setText(prev.set) : null, record: record || null, sets: { done: mine.length, planned: mine.length + missed } });
  }
  const count = (t) => exercises.filter((e) => e.trend === t).length;
  const compared = count('up') + count('down') + count('same');
  const last = workout.routine_id != null ? before.find((w) => w.routine_id === workout.routine_id) : null;
  const total = (w) => w.exercises.reduce((a, x) => a + volOf(x), 0);
  const volume = { now: total(workout), prev: last ? total(last) : null };
  const level = deload ? 'deload' : !compared ? 'first' : count('up') > count('down') ? 'up' : count('down') > count('up') ? 'down' : 'same';
  return { level, deload, plan, exercises, volume, compared, up: count('up'), down: count('down'), same: count('same'), records: exercises.filter((e) => e.record).length };
}
