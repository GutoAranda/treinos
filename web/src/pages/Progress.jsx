import { useEffect, useMemo, useState } from 'react';
import { api, useLoad } from '../api.js';
import { BarChart, LineChart } from '../components/Charts.jsx';
import { addDays, dateKey, fmtDuration, fmtHours, fmtNum, fmtShort, fmtVolume, startOfWeek } from '../util.js';
import { mergeSleep } from '../components/Health.jsx';
import { adherence } from '../data/logic.js';
import BodyMap from '../components/BodyMap.jsx';
import { muscleLoad, useLibrary } from '../library.js';

const WEEKS = 12;
const WEEK_METRICS = {
  count: ['Treinos', '', (ws) => ws.length],
  volume: ['Volume', ' kg', (ws) => ws.reduce((a, w) => a + w.volume, 0)],
  minutes: ['Minutos', ' min', (ws) => Math.round(ws.reduce((a, w) => a + w.duration_seconds, 0) / 60)],
};
const BODY_METRICS = { weight_kg: ['Peso', ' kg'], body_fat: ['Gordura', ' %'], waist_cm: ['Cintura', ' cm'] };

import Photos from '../components/Photos.jsx';
import { MeasureReminderSetting } from '../components/MeasureReminder.jsx';

export function Measurements() {
  const { data: list, reload } = useLoad('/measurements');
  const [metric, setMetric] = useState('weight_kg');
  const [form, setForm] = useState({ date: dateKey(new Date()), weight_kg: '', body_fat: '', waist_cm: '' });
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    try {
      await api('/measurements', { method: 'POST', body: form });
      setForm({ ...form, weight_kg: '', body_fat: '', waist_cm: '' });
      setError('');
      setAdding(false);
      reload();
    } catch (err) { setError(err.message); }
  };
  const points = (list ?? []).filter((m) => m[metric] != null).map((m) => ({ label: fmtShort(`${m.date}T12:00`), value: m[metric] }));

  return (
    <>
      <div className="stack">
      <div className="card stack">
        <div className="chips">
          {Object.entries(BODY_METRICS).map(([k, [label]]) => (
            <button key={k} className={`chip${metric === k ? ' on' : ''}`} onClick={() => setMetric(k)}>{label}</button>
          ))}
        </div>
        <LineChart points={points} unit={BODY_METRICS[metric][1]} />
      </div>
      {(list ?? []).length > 0 && (
        <div className="card list">
          {[...list].reverse().slice(0, 10).map((m) => (
            <div key={m.id} className="list-item" style={{ padding: '8px 0' }}>
              <span className="grow tabnum">{new Date(`${m.date}T12:00`).toLocaleDateString('pt-BR')}</span>
              <span className="muted small tabnum">
                {[m.weight_kg != null && `${fmtNum(m.weight_kg)} kg`, m.body_fat != null && `${fmtNum(m.body_fat)} %`, m.waist_cm != null && `${fmtNum(m.waist_cm)} cm`].filter(Boolean).join(' · ')}
              </span>
              <button className="icon-btn" aria-label="Excluir medida" onClick={async () => { await api(`/measurements/${m.id}`, { method: 'DELETE' }); reload(); }}>✕</button>
            </div>
          ))}
        </div>
      )}
      </div>
      <div className="stack">
      {!adding && <button className="btn primary block" onClick={() => setAdding(true)}>Registrar medidas</button>}
      {adding && (
      <form className="card stack" onSubmit={submit}>
        <div className="row between"><h2>Registrar medidas</h2><button type="button" className="icon-btn" onClick={() => setAdding(false)} aria-label="Fechar">✕</button></div>
        <label className="field">Data<input type="date" value={form.date} onChange={set('date')} required /></label>
        <div className="row">
          <label className="field grow">Peso (kg)<input type="number" step="any" min="0" inputMode="decimal" value={form.weight_kg} onChange={set('weight_kg')} /></label>
          <label className="field grow">Gordura (%)<input type="number" step="any" min="0" max="100" inputMode="decimal" value={form.body_fat} onChange={set('body_fat')} /></label>
          <label className="field grow">Cintura (cm)<input type="number" step="any" min="0" inputMode="decimal" value={form.waist_cm} onChange={set('waist_cm')} /></label>
        </div>
        {error && <p className="error small">{error}</p>}
        <button className="btn primary">Salvar medidas</button>
      </form>
      )}
      <details className="card fold"><summary><h2>Lembrete</h2><span className="muted small">medidas e fotos</span></summary><div style={{ marginTop: 14 }}><MeasureReminderSetting /></div></details>
      <Photos />
      </div>
    </>
  );
}

/** Séries da semana por grupo muscular contra a meta de cada um; as metas são editáveis aqui. */
function WeeklyVolume() {
  const { data: training, reload } = useLoad('/training');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({});
  const { data: meta } = useLoad('/meta');
  if (!training) return null;
  const start = () => { setDraft({ ...training.targets }); setEditing(true); };
  const save = async () => {
    const targets = Object.fromEntries(Object.entries(draft).map(([g, v]) => [g, Math.max(0, Math.min(60, Math.round(Number(v) || 0)))]).filter(([, v]) => v > 0));
    await api('/settings', { method: 'PUT', body: { volume_targets: targets } });
    setEditing(false);
    reload();
  };
  const hasTargets = Object.keys(training.targets).length > 0;
  return (
    <section className="card stack tight">
      <div className="card-title">
        <h2>Volume desta semana</h2>
        {editing ? <button className="btn sm primary" onClick={save}>Salvar metas</button> : <button className="btn sm" onClick={start}>{hasTargets ? 'Editar metas' : 'Definir metas'}</button>}
      </div>
      {editing ? (
        <>
          <p className="muted small">Séries por semana para cada grupo muscular (deixe em branco para não acompanhar).</p>
          {(meta?.muscle_groups ?? []).filter((g) => g !== 'Outro' && g !== 'Cardio').map((g) => (
            <label key={g} className="vol"><span>{g}</span><span className="muted small">séries por semana</span>
              <input type="number" min="0" max="60" inputMode="numeric" value={draft[g] ?? ''} onChange={(e) => setDraft({ ...draft, [g]: e.target.value })} aria-label={`Meta de séries de ${g}`} />
            </label>
          ))}
        </>
      ) : (
        <>
          {training.volume.length === 0 && <p className="muted small">Nenhuma série registrada nesta semana ainda.</p>}
          {training.volume.map((v) => {
            const pct = v.target ? Math.min(100, (v.sets / v.target) * 100) : 100;
            return (
              <div key={v.muscle_group} className="vol" title={v.target ? `${v.sets} de ${v.target} séries` : `${v.sets} séries (sem meta)`}>
                <span className="truncate">{v.muscle_group}</span>
                <span className="track"><i className={v.target && v.sets > v.target * 1.25 ? 'over' : ''} style={{ width: `${pct}%`, opacity: v.target ? 1 : 0.35 }} /></span>
                <span className="tabnum" style={{ textAlign: 'right' }}>{v.sets}{v.target ? <span className="muted">/{v.target}</span> : null}</span>
              </div>
            );
          })}
          {!hasTargets && training.volume.length > 0 && <p className="muted small">Defina metas para ver quanto falta em cada grupo.</p>}
          <p className="muted small">Séries concluídas de segunda a domingo, sem contar aquecimento.{training.deload.active ? ' Semana de deload: é esperado ficar abaixo da meta.' : ''}</p>
        </>
      )}
    </section>
  );
}

/** Mapa do corpo com tudo o que foi treinado nos últimos 7 dias. */
function WeekMap() {
  const lib = useLibrary();
  const { data: workouts } = useLoad('/workouts');
  const [full, setFull] = useState(null);
  const ids = useMemo(() => {
    const since = addDays(new Date(), -7);
    return (workouts ?? []).filter((w) => new Date(w.started_at) >= since).map((w) => w.id);
  }, [workouts]);
  useEffect(() => {
    let alive = true;
    Promise.all(ids.map((id) => api(`/workouts/${id}`))).then((list) => alive && setFull(list)).catch(() => {});
    return () => { alive = false; };
  }, [ids.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!lib || !full) return null;
  return (
    <section className="card stack tight">
      <h2>Músculos trabalhados · 7 dias</h2>
      <BodyMap load={muscleLoad(lib, full.flatMap((w) => w.exercises))} />
      <p className="muted small">Cada série conta 1 para os músculos principais do exercício e 0,5 para os secundários.</p>
    </section>
  );
}

/** Resumo de saúde dos últimos 30 dias, só com contagens. */
function HealthSummary() {
  const since = useMemo(() => dateKey(addDays(new Date(), -29)), []);
  const { data: mood } = useLoad('/mood');
  const { data: sleep } = useLoad('/sleep');
  const { data: meds } = useLoad('/medications');
  const { data: logs } = useLoad(`/medication-logs?since=${since}`);
  if (!mood || !sleep || !meds || !logs) return null;
  const days = mergeSleep(mood, sleep).filter((m) => m.date >= since);
  const slept = days.filter((m) => m.sleep_hours != null);
  const adh = adherence(meds, logs, since, dateKey(new Date()));
  return (
    <section className="card stack tight">
      <div className="card-title"><h2>Saúde · 30 dias</h2><a className="btn sm" href="#/saude/relatorio">Relatório</a></div>
      <div className="stats">
        <div className="stat"><b>{days.filter((m) => !m.sleepOnly).length}</b><span>dias registrados</span></div>
        <div className="stat"><b>{slept.length ? `${fmtHours(Math.round((slept.reduce((a, m) => a + Number(m.sleep_hours), 0) / slept.length) * 10) / 10)} h` : '—'}</b><span>sono médio</span></div>
        <div className="stat"><b>{adh.percent == null ? '—' : `${adh.percent}%`}</b><span>doses tomadas</span></div>
      </div>
    </section>
  );
}

export default function Progress() {
  const { data: workouts } = useLoad('/workouts');
  const since = useMemo(() => addDays(new Date(), -30).toISOString(), []);
  const { data: muscles } = useLoad(`/stats/muscles?since=${encodeURIComponent(since)}`);
  const [metric, setMetric] = useState('count');

  const bars = useMemo(() => {
    const thisWeek = startOfWeek(new Date());
    return Array.from({ length: WEEKS }, (_, i) => {
      const from = addDays(thisWeek, -7 * (WEEKS - 1 - i));
      const to = addDays(from, 7);
      const ws = (workouts ?? []).filter((w) => { const d = new Date(w.started_at); return d >= from && d < to; });
      return { label: fmtShort(from), value: WEEK_METRICS[metric][2](ws), dim: i < WEEKS - 1 };
    });
  }, [workouts, metric]);

  // Semanas consecutivas com ao menos um treino (a atual não quebra a sequência se ainda estiver vazia).
  const streak = useMemo(() => {
    const keys = new Set((workouts ?? []).map((w) => dateKey(startOfWeek(w.started_at))));
    let wk = startOfWeek(new Date());
    if (!keys.has(dateKey(wk))) wk = addDays(wk, -7);
    let n = 0;
    while (keys.has(dateKey(wk))) { n++; wk = addDays(wk, -7); }
    return n;
  }, [workouts]);

  const all = workouts ?? [];
  const maxSets = Math.max(1, ...(muscles ?? []).map((m) => m.sets));
  return (
    <>
      <header className="row between"><h1>Progresso</h1><a className="btn sm" href="#/semana">Revisão da semana</a></header>
      <div className="stats">
        <div className="stat"><b>{all.length}</b><span>treinos no total</span></div>
        <div className="stat"><b>{streak}</b><span>semana{streak === 1 ? '' : 's'} seguida{streak === 1 ? '' : 's'}</span></div>
        <div className="stat"><b>{fmtDuration(all.reduce((a, w) => a + w.duration_seconds, 0))}</b><span>tempo total</span></div>
      </div>
      <div className="stat"><b>{fmtVolume(all.reduce((a, w) => a + w.volume, 0))}</b><span>volume total levantado</span></div>

      <div className="cols even">
        <WeeklyVolume />
        <WeekMap />
        <HealthSummary />
      </div>

      <div className="cols even">
        <section className="card stack">
        <h2>Últimas {WEEKS} semanas</h2>
        <div className="chips">
          {Object.entries(WEEK_METRICS).map(([k, [label]]) => (
            <button key={k} className={`chip${metric === k ? ' on' : ''}`} onClick={() => setMetric(k)}>{label}</button>
          ))}
        </div>
        <BarChart bars={bars} unit={WEEK_METRICS[metric][1]} />
      </section>
        <section className="card stack tight">
        <h2>Séries por grupo muscular · 30 dias</h2>
        {(muscles ?? []).length === 0 && <p className="muted small center">Sem treinos nos últimos 30 dias.</p>}
        {(muscles ?? []).map((m) => (
          <div key={m.muscle_group} className="hbar">
            <span className="truncate">{m.muscle_group}</span>
            <span className="track"><i style={{ width: `${(m.sets / maxSets) * 100}%` }} /></span>
            <span className="tabnum muted" style={{ textAlign: 'right' }}>{m.sets}</span>
          </div>
        ))}
      </section>
      </div>
    </>
  );
}
