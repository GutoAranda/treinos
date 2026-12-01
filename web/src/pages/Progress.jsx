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

import { Thumb } from '../components/Photos.jsx';
import { addPhoto, listPhotos, removePhoto } from '../photos.js';
import { ask } from '../components/Dialog.jsx';
import { MeasureReminderSetting } from '../components/MeasureReminder.jsx';

/**
 * Registro corporal: medidas e fotos do mesmo dia são um registro só.
 * As medidas sincronizam com a conta; as fotos ficam guardadas apenas neste aparelho.
 */
export function Measurements() {
  const { data: list, reload } = useLoad('/measurements');
  const [photos, setPhotos] = useState(null);
  const [metric, setMetric] = useState('weight_kg');
  const blank = () => ({ date: dateKey(new Date()), weight_kg: '', body_fat: '', waist_cm: '', files: [] });
  const [form, setForm] = useState(null); // nulo = formulário fechado
  const [picked, setPicked] = useState([]); // datas escolhidas para comparar (até duas)
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const loadPhotos = () => listPhotos().then(setPhotos).catch(() => setPhotos([]));
  useEffect(() => { loadPhotos(); }, []);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const filled = (f) => ['weight_kg', 'body_fat', 'waist_cm'].some((k) => String(f[k] ?? '').trim() !== '');

  const submit = async (e) => {
    e.preventDefault();
    if (!filled(form) && form.files.length === 0) { setError('Informe ao menos uma medida ou uma foto.'); return; }
    setBusy(true);
    try {
      if (filled(form)) await api('/measurements', { method: 'POST', body: { date: form.date, weight_kg: form.weight_kg, body_fat: form.body_fat, waist_cm: form.waist_cm } });
      for (const f of form.files) await addPhoto(f, form.date);
      setForm(null); setError('');
      reload(); await loadPhotos();
      window.dispatchEvent(new Event('treinos:data'));
    } catch (err) { setError(err.message || 'Não foi possível guardar o registro.'); }
    setBusy(false);
  };

  // Um registro por data, juntando a medida e as fotos daquele dia.
  const byDate = new Map();
  for (const m of list ?? []) byDate.set(m.date, { date: m.date, measure: m, photos: [] });
  for (const p of photos ?? []) { const r = byDate.get(p.date) ?? { date: p.date, measure: null, photos: [] }; r.photos.push(p); byDate.set(p.date, r); }
  const records = [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date));
  const points = (list ?? []).filter((m) => m[metric] != null).map((m) => ({ label: fmtShort(`${m.date}T12:00`), value: m[metric] }));
  const br = (date) => new Date(`${date}T12:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: '2-digit' });
  const line = (m) => (m ? [m.weight_kg != null && `${fmtNum(m.weight_kg)} kg`, m.body_fat != null && `${fmtNum(m.body_fat)} %`, m.waist_cm != null && `${fmtNum(m.waist_cm)} cm`].filter(Boolean).join(' · ') : '');
  const toggle = (date) => setPicked((cur) => (cur.includes(date) ? cur.filter((d) => d !== date) : [...cur, date].slice(-2)));
  const remove = async (r) => {
    if (!await ask(`Excluir o registro de ${br(r.date)}${r.photos.length ? ', com as fotos' : ''}?`)) return;
    if (r.measure) await api(`/measurements/${r.measure.id}`, { method: 'DELETE' });
    for (const p of r.photos) await removePhoto(p.id);
    setPicked((cur) => cur.filter((d) => d !== r.date));
    reload(); loadPhotos();
  };
  const pair = picked.map((d) => byDate.get(d)).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));
  const delta = (k, unit) => {
    const [a, b] = pair.map((r) => r.measure?.[k]);
    if (a == null || b == null) return null;
    const d = Math.round((b - a) * 10) / 10;
    return `${d > 0 ? '+' : d < 0 ? '−' : ''}${fmtNum(Math.abs(d))}${unit}`;
  };

  return (
    <>
      {!form && <button className="btn primary block" onClick={() => { setForm(blank()); setError(''); }}>Novo registro</button>}
      {form && (
        <form className="card stack" onSubmit={submit}>
          <div className="row between"><h2>Novo registro</h2><button type="button" className="icon-btn" onClick={() => setForm(null)} aria-label="Fechar">✕</button></div>
          <label className="field">Data<input type="date" value={form.date} max={dateKey(new Date())} onChange={set('date')} required /></label>
          <div className="row">
            <label className="field grow">Peso (kg)<input type="number" step="any" min="0" inputMode="decimal" value={form.weight_kg} onChange={set('weight_kg')} /></label>
            <label className="field grow">Gordura (%)<input type="number" step="any" min="0" max="100" inputMode="decimal" value={form.body_fat} onChange={set('body_fat')} /></label>
            <label className="field grow">Cintura (cm)<input type="number" step="any" min="0" inputMode="decimal" value={form.waist_cm} onChange={set('waist_cm')} /></label>
          </div>
          <div className="stack tight">
            <label className="btn" style={{ cursor: 'pointer', alignSelf: 'flex-start' }}>
              {form.files.length ? `${form.files.length} foto${form.files.length === 1 ? '' : 's'} escolhida${form.files.length === 1 ? '' : 's'}` : '+ Fotos deste dia'}
              <input type="file" accept="image/*" multiple hidden aria-label="Fotos deste dia" onChange={(e) => setForm({ ...form, files: [...form.files, ...(e.target.files ?? [])] })} />
            </label>
            <p className="muted small">Preencha o que tiver: medidas, fotos ou os dois. As fotos ficam só neste aparelho; as medidas acompanham a conta.</p>
          </div>
          {error && <p className="error small" role="alert">{error}</p>}
          <button className="btn primary" disabled={busy}>{busy ? 'Guardando…' : 'Salvar registro'}</button>
        </form>
      )}

      {pair.length === 2 && (
        <section className="card stack" aria-label="Comparação">
          <div className="card-title"><h2>{br(pair[0].date)} e {br(pair[1].date)}</h2><button className="btn sm" onClick={() => setPicked([])}>Fechar</button></div>
          {[['weight_kg', ' kg', 'Peso'], ['body_fat', ' %', 'Gordura'], ['waist_cm', ' cm', 'Cintura']].some(([k, u]) => delta(k, u)) && (
            <div className="tiles">{[['weight_kg', ' kg', 'Peso'], ['body_fat', ' %', 'Gordura'], ['waist_cm', ' cm', 'Cintura']].filter(([k, u]) => delta(k, u)).map(([k, u, label]) => <div key={k}><b>{delta(k, u)}</b><span>{label}</span></div>)}</div>
          )}
          {pair.some((r) => r.photos.length) && (
            <div className="photo-compare">
              {pair.map((r) => <figure key={r.date}>{r.photos[0] ? <Thumb id={r.photos[0].id} alt={`Foto de ${br(r.date)}`} /> : <span className="photo empty-photo">sem foto</span>}<figcaption>{br(r.date)}</figcaption></figure>)}
            </div>
          )}
        </section>
      )}

      <div className="card stack">
        <div className="chips">
          {Object.entries(BODY_METRICS).map(([k, [label]]) => (
            <button key={k} className={`chip${metric === k ? ' on' : ''}`} onClick={() => setMetric(k)}>{label}</button>
          ))}
        </div>
        <LineChart points={points} unit={BODY_METRICS[metric][1]} />
      </div>

      <section className="card stack tight" aria-label="Registros">
        <div className="card-title"><h2>Registros</h2>{records.length > 0 && <span className="tag tabnum">{records.length}</span>}</div>
        {list && photos && records.length === 0 && <p className="empty">Nenhum registro ainda. Mesma luz, mesma distância e mesma pose deixam as fotos comparáveis.</p>}
        {records.length > 1 && <p className="muted small">Toque em dois registros para comparar.</p>}
        <div className="list">
          {records.slice(0, 30).map((r) => (
            <div key={r.date} className={`list-item body-record${picked.includes(r.date) ? ' on' : ''}`}>
              <button type="button" className="grow record" aria-pressed={picked.includes(r.date)} onClick={() => toggle(r.date)} aria-label={`Registro de ${br(r.date)}${picked.includes(r.date) ? ', selecionado' : ''}`}>
                <span className="grow">
                  <b className="tabnum">{br(r.date)}</b>
                  <span className="muted small tabnum" style={{ display: 'block' }}>{line(r.measure) || 'só fotos'}</span>
                </span>
                {r.photos.length > 0 && <span className="record-photos">{r.photos.slice(0, 3).map((p) => <Thumb key={p.id} id={p.id} alt="" />)}</span>}
              </button>
              <button className="icon-btn" aria-label={`Excluir o registro de ${br(r.date)}`} onClick={() => remove(r)}>✕</button>
            </div>
          ))}
        </div>
      </section>

      <details className="card fold"><summary><h2>Lembrete</h2><span className="muted small">de novo registro</span></summary><div style={{ marginTop: 14 }}><MeasureReminderSetting /></div></details>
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
