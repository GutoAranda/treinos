import { useMemo, useState } from 'react';
import { useLoad } from '../api.js';
import { ENERGY, LEVELS, mergeSleep } from '../components/Health.jsx';
import MoodChart, { ChartLegend } from '../components/MoodChart.jsx';
import { adherence, DAY_SIGNALS, LIBIDO } from '../data/logic.js';
import { addDays, dateKey, fmtDuration, fmtHours, fmtNum } from '../util.js';
import { Loading } from '../components/Dialog.jsx';
import { Patterns, SleepSchedule } from '../components/HealthInsights.jsx';
import { PRODUCTIVITY, WAKE } from '../components/Checkin.jsx';
import { dayRows } from '../data/health-insights.js';

const noon = (date) => `${date}T12:00`;
const br = (date) => new Date(noon(date)).toLocaleDateString('pt-BR');
const MAX_DAYS = 366;

/** Relatório de um período, pensado para imprimir ou salvar em PDF e levar à consulta. */
export default function Report() {
  const today = dateKey(new Date());
  const [from, setFrom] = useState(dateKey(addDays(new Date(), -29)));
  const [to, setTo] = useState(today);
  const days = useMemo(() => {
    const out = [];
    for (let d = new Date(noon(from)); dateKey(d) <= to && out.length < MAX_DAYS; d = addDays(d, 1)) out.push(dateKey(d));
    return out;
  }, [from, to]);

  const { data: mood } = useLoad('/mood');
  const { data: meds } = useLoad('/medications');
  const { data: logs } = useLoad(`/medication-logs?since=${from}`, [from]);
  const { data: events } = useLoad('/medication-events');
  const { data: workouts } = useLoad('/workouts');
  const { data: measurements } = useLoad('/measurements');
  const { data: sleep } = useLoad('/sleep');
  const { data: dayLogs } = useLoad('/days');
  const { data: extras } = useLoad('/extras');
  const ready = mood && meds && logs && events && workouts && measurements && sleep && dayLogs && extras;
  if (!ready) return <Loading />;
  if (days.length === 0) return <p className="error">Período inválido: a data inicial é posterior à final.</p>;

  const inRange = (date) => date >= from && date <= to;
  const entries = mood.filter((m) => inRange(m.date));
  const periodLogs = logs.filter((l) => inRange(l.date));
  const periodEvents = events.filter((e) => inRange(e.date));
  const periodWorkouts = workouts.filter((w) => inRange(dateKey(w.started_at)));
  const periodMeasures = measurements.filter((m) => inRange(m.date));
  const adh = adherence(meds, periodLogs, from, to);
  const withSleep = mergeSleep(mood, sleep).filter((m) => inRange(m.date));
  const slept = withSleep.filter((m) => m.sleep_hours != null);
  const avgSleep = slept.length ? slept.reduce((a, m) => a + Number(m.sleep_hours), 0) / slept.length : null;
  const count = (fn) => entries.filter(fn).length;
  const rows = dayRows({ days, mood: withSleep, dayLogs, meds, logs: periodLogs, workouts: periodWorkouts, extras });
  const extraOf = new Map(extras.map((d) => [d.date, d.data ?? {}]));
  const signalsOf = (date) => { const x = extraOf.get(date) ?? {}; return [...DAY_SIGNALS.filter((o) => (x.signals ?? []).includes(o.key)).map((o) => o.short), x.harm && 'pensamentos de morte ou de se machucar'].filter(Boolean).join(', '); };
  const libidoOf = (date) => { const x = extraOf.get(date) ?? {}; return [x.libido == null ? null : LIBIDO.find((o) => o.value === x.libido).label.replace(' do habitual', ''), x.libido_risk && 'exposição a risco'].filter(Boolean).join(' · '); };
  const logOf = new Map(dayLogs.map((d) => [d.date, d]));
  const level = (options, v) => (v == null ? '—' : options.find((o) => o.value === v).label);
  const asNeeded = meds.filter((m) => m.as_needed).map((m) => ({ m, n: periodLogs.filter((l) => l.medication_id === m.id).length })).filter((x) => x.n > 0);

  return (
    <div className="report stack">
      <div className="no-print stack">
        <a className="back" href="#/saude">← Mente</a>
        <div className="row wrap report-range" style={{ alignItems: 'flex-end' }}>
          <label className="field grow">De<input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
          <label className="field grow">Até<input type="date" value={to} min={from} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
          <button className="btn primary" onClick={() => window.print()}>Imprimir / PDF</button>
        </div>
      </div>

      <div>
        <h1>Relatório de saúde</h1>
        <p className="muted">{br(from)} a {br(to)} · {days.length} dias · gerado em {br(today)}</p>
      </div>

      <div className="stats wrap2">
        <div className="stat"><b>{entries.length}/{days.length}</b><span>dias com registro de humor</span></div>
        <div className="stat"><b>{avgSleep == null ? '—' : `${fmtHours(Math.round(avgSleep * 10) / 10)} h`}</b><span>média de sono ({slept.length} {slept.length === 1 ? 'noite' : 'noites'})</span></div>
        <div className="stat"><b>{adh.percent == null ? '—' : `${adh.percent}%`}</b><span>doses com horário fixo tomadas{adh.expected ? ` (${adh.done}/${adh.expected})` : ''}</span></div>
        <div className="stat"><b>{count((m) => m.elevation === 0 && m.depression === 0)}</b><span>dias de humor estável</span></div>
        <div className="stat"><b>{count((m) => m.elevation >= 2)}</b><span>dias com elevação moderada ou grave</span></div>
        <div className="stat"><b>{count((m) => m.depression >= 2)}</b><span>dias com depressão moderada ou grave</span></div>
        <div className="stat"><b>{periodWorkouts.length}</b><span>treinos ({fmtDuration(periodWorkouts.reduce((a, w) => a + w.duration_seconds, 0))})</span></div>
      </div>

      <div className="card stack">
        <MoodChart days={days} entries={withSleep} meds={meds} logs={periodLogs} workouts={periodWorkouts} events={periodEvents} dayLogs={dayLogs} />
        <ChartLegend meds={meds.some((m) => !m.as_needed)} levels={dayLogs.some((d) => inRange(d.date))} />
      </div>

      <SleepSchedule rows={rows} />
      <Patterns rows={rows} />

      <h2>Medicações</h2>
      <div className="scroll-x"><table className="table">
        <thead><tr><th>Medicação</th><th>Dose</th><th>Uso</th><th>Situação</th></tr></thead>
        <tbody>
          {meds.map((m) => <tr key={m.id}><td>{m.name}</td><td>{m.dose || '—'}</td><td>{m.as_needed ? 'Se necessário' : m.times.join(', ')}</td><td>{m.active ? 'Em uso' : 'Pausada'}</td></tr>)}
          {meds.length === 0 && <tr><td colSpan="4" className="muted">Nenhuma medicação cadastrada.</td></tr>}
        </tbody>
      </table></div>
      {asNeeded.length > 0 && <p className="small">Doses "se necessário" no período: {asNeeded.map(({ m, n }) => `${m.name} (${n})`).join(', ')}.</p>}
      {periodEvents.length > 0 && (
        <>
          <h3>Mudanças no período</h3>
          <div className="scroll-x"><table className="table">
            <tbody>{periodEvents.map((e) => <tr key={e.id}><td className="tabnum">{br(e.date)}</td><td>{e.medication_name}</td><td>{e.description}</td></tr>)}</tbody>
          </table></div>
        </>
      )}

      <h2>Registros diários</h2>
      <div className="scroll-x"><table className="table">
        <thead><tr><th>Dia</th><th>Dep.</th><th>Elev.</th><th>Irrit.</th><th>Ans.</th><th>Energia</th><th>Produtiv.</th><th>Sono</th><th>Acordou</th><th>Sinais</th><th>Libido</th><th>Anotações</th></tr></thead>
        <tbody>
          {entries.map((m) => (
            <tr key={m.id}>
              <td className="tabnum">{new Date(noon(m.date)).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })}</td>
              {['depression', 'elevation', 'irritability', 'anxiety'].map((k) => <td key={k}>{m[k] ? LEVELS[m[k]] : '—'}</td>)}
              <td>{m.energy == null ? '—' : ENERGY[m.energy + 2].label}</td>
              <td>{level(PRODUCTIVITY, logOf.get(m.date)?.productivity)}</td>
              <td className="tabnum">{m.sleep_hours == null ? '—' : `${fmtHours(m.sleep_hours)} h`}{m.bed_time && m.wake_time ? ` (${m.bed_time}–${m.wake_time})` : ''}</td>
              <td>{level(WAKE, logOf.get(m.date)?.wake_feeling)}</td>
              <td>{signalsOf(m.date) || '—'}</td>
              <td>{libidoOf(m.date) || '—'}</td>
              <td>{[m.alcohol && 'Álcool/substâncias', m.note].filter(Boolean).join('. ')}</td>
            </tr>
          ))}
          {entries.length === 0 && <tr><td colSpan="12" className="muted">Nenhum registro no período.</td></tr>}
        </tbody>
      </table></div>

      {periodMeasures.length > 0 && (
        <>
          <h2>Medidas corporais</h2>
          <div className="scroll-x"><table className="table">
            <thead><tr><th>Data</th><th>Peso</th><th>Gordura</th><th>Cintura</th></tr></thead>
            <tbody>{periodMeasures.map((m) => <tr key={m.id}><td className="tabnum">{br(m.date)}</td><td>{m.weight_kg == null ? '—' : `${fmtNum(m.weight_kg)} kg`}</td><td>{m.body_fat == null ? '—' : `${fmtNum(m.body_fat)} %`}</td><td>{m.waist_cm == null ? '—' : `${fmtNum(m.waist_cm)} cm`}</td></tr>)}</tbody>
          </table></div>
        </>
      )}
      <p className="muted small">Registros feitos pelo próprio usuário. Escalas de humor, irritabilidade e ansiedade: nenhum, leve, moderado, grave. Energia, produtividade e como acordou: cinco níveis, de muito baixo a muito alto.</p>
    </div>
  );
}
