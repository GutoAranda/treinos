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

/**
 * Adesão ao plano no período: treinos previstos na agenda, séries planejadas e cargas.
 * Carga cumprida = série com carga igual ou maior que a planejada. A planejada é a carga definida na rotina
 * (guardada no treino como target_weight); sem ela, é a maior carga da sessão anterior do mesmo exercício.
 * `finished` é o histórico inteiro (as sessões anteriores ao período servem de referência).
 */
export function planAdherence({ finished = [], schedule = [], from, to, today = new Date() }) {
  const asc = [...finished].sort((a, b) => new Date(a.started_at) - new Date(b.started_at));
  const inRange = (w) => { const k = dayKey(w.started_at); return k >= from && k <= to; };
  const last = Math.min(new Date(`${to}T12:00:00`).getTime(), new Date(`${dayKey(today)}T12:00:00`).getTime());
  const days = new Set(schedule.map((s) => s.weekday));
  let planned = 0;
  for (let d = new Date(`${from}T12:00:00`); d.getTime() <= last; d.setDate(d.getDate() + 1)) if (days.has(d.getDay())) planned += 1;
  const out = { workouts: { done: 0, planned }, sets: { done: 0, planned: 0 }, loads: { kept: 0, total: 0, byRoutine: 0 }, records: [] };
  const ref = new Map();
  const best = new Map();
  for (const w of asc) {
    const counts = inRange(w);
    if (counts) out.workouts.done += 1;
    const sessionMax = new Map();
    for (const x of w.exercises ?? []) {
      const sets = work(x);
      if (counts) { out.sets.done += sets.length; out.sets.planned += sets.length + (x.missed?.length ?? 0); }
      const b = best.get(x.exercise_id) ?? { weight: 0, one_rm: 0 };
      let record = false;
      for (const s of sets) {
        if (!(s.weight > 0)) continue;
        const goal = x.target_weight > 0 ? x.target_weight : ref.get(x.exercise_id);
        if (counts && goal > 0) { out.loads.total += 1; if (x.target_weight > 0) out.loads.byRoutine += 1; if (s.weight >= goal) out.loads.kept += 1; }
        const rm = s.reps > 0 ? epley(s.weight, s.reps) : 0;
        if (b.weight > 0 && (s.weight > b.weight || rm > b.one_rm)) record = true;
        sessionMax.set(x.exercise_id, Math.max(sessionMax.get(x.exercise_id) ?? 0, s.weight));
      }
      for (const s of sets) if (s.weight > 0) { b.weight = Math.max(b.weight, s.weight); if (s.reps > 0) b.one_rm = Math.max(b.one_rm, epley(s.weight, s.reps)); }
      best.set(x.exercise_id, b);
      if (counts && record) out.records.push({ exercise_id: x.exercise_id, date: dayKey(w.started_at) });
    }
    for (const [id, kg] of sessionMax) ref.set(id, kg);
  }
  return out;
}

/** Relatório do período em Markdown. `exById`: Map de id para { name, muscle_group }. */
export function trainingReport({ finished = [], routines = [], schedule = [], exById = new Map(), from, to, today = new Date() }) {
  const name = (id) => exById.get(id)?.name ?? 'Exercício removido';
  const asc = [...finished].sort((a, b) => new Date(a.started_at) - new Date(b.started_at));
  const mine = asc.filter((w) => { const k = dayKey(w.started_at); return k >= from && k <= to; });
  const ad = planAdherence({ finished, schedule, from, to, today });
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
  L.push(`- Volume total: ${n0(volume)} kg. Duração média: ${minutes.length ? n0(minutes.reduce((a, b) => a + b, 0) / minutes.length) : '—'} min. Recordes no período: ${ad.records.length}.`);
  L.push('', 'Observações sobre as contas: os treinos previstos usam a agenda semanal atual; a carga planejada é a definida na rotina no dia do treino e, quando a rotina não define carga, a maior carga da sessão anterior do mesmo exercício.', '');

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
