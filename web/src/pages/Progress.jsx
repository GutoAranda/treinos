import { useMemo, useState } from 'react';
import { api, useLoad } from '../api.js';
import { BarChart, LineChart } from '../components/Charts.jsx';
import { addDays, dateKey, fmtDuration, fmtKg, fmtNum, fmtShort, startOfWeek } from '../util.js';

const WEEKS = 12;
const WEEK_METRICS = {
  count: ['Treinos', '', (ws) => ws.length],
  volume: ['Volume', ' kg', (ws) => ws.reduce((a, w) => a + w.volume, 0)],
  minutes: ['Minutos', ' min', (ws) => Math.round(ws.reduce((a, w) => a + w.duration_seconds, 0) / 60)],
};
const BODY_METRICS = { weight_kg: ['Peso', ' kg'], body_fat: ['Gordura', ' %'], waist_cm: ['Cintura', ' cm'] };

export function Measurements() {
  const { data: list, reload } = useLoad('/measurements');
  const [metric, setMetric] = useState('weight_kg');
  const [form, setForm] = useState({ date: dateKey(new Date()), weight_kg: '', body_fat: '', waist_cm: '' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    try {
      await api('/measurements', { method: 'POST', body: form });
      setForm({ ...form, weight_kg: '', body_fat: '', waist_cm: '' });
      setError('');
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
      <form className="card stack" onSubmit={submit}>
        <h2>Registrar medidas</h2>
        <label className="field">Data<input type="date" value={form.date} onChange={set('date')} required /></label>
        <div className="row">
          <label className="field grow">Peso (kg)<input type="number" step="any" min="0" inputMode="decimal" value={form.weight_kg} onChange={set('weight_kg')} /></label>
          <label className="field grow">Gordura (%)<input type="number" step="any" min="0" max="100" inputMode="decimal" value={form.body_fat} onChange={set('body_fat')} /></label>
          <label className="field grow">Cintura (cm)<input type="number" step="any" min="0" inputMode="decimal" value={form.waist_cm} onChange={set('waist_cm')} /></label>
        </div>
        {error && <p className="error small">{error}</p>}
        <button className="btn primary">Salvar medidas</button>
      </form>
    </>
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
      <h1>Progresso</h1>
      <div className="stats">
        <div className="stat"><b>{all.length}</b><span>treinos no total</span></div>
        <div className="stat"><b>{streak}</b><span>semana{streak === 1 ? '' : 's'} seguida{streak === 1 ? '' : 's'}</span></div>
        <div className="stat"><b>{fmtDuration(all.reduce((a, w) => a + w.duration_seconds, 0))}</b><span>tempo total</span></div>
      </div>
      <div className="stat"><b>{fmtKg(all.reduce((a, w) => a + w.volume, 0))}</b><span>volume total levantado</span></div>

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
