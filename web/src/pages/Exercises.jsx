import { useState } from 'react';
import { api, useLoad } from '../api.js';
import { ExerciseFilters, ExerciseForm, useExerciseFilter } from '../components/ExercisePicker.jsx';
import { LineChart } from '../components/Charts.jsx';
import { fmtDate, fmtKg, fmtNum, fmtSet, fmtShort, getUnit, isCardio, toDisplay } from '../util.js';
import { Loading, ask } from '../components/Dialog.jsx';

export function Exercises() {
  const { data: exercises, error, reload } = useLoad('/exercises');
  const f = useExerciseFilter(exercises);
  const [creating, setCreating] = useState(false);
  return (
    <>
      <a className="back" href="#/rotinas" style={{ marginBottom: -8 }}>← Rotinas</a>
      <div className="page-head">
        <h1>Exercícios</h1>
        <button className="btn primary" onClick={() => setCreating(true)}>+ Novo</button>
      </div>
      {creating && <ExerciseForm onCancel={() => setCreating(false)} onSaved={() => { setCreating(false); reload(); }} />}
      {error && <p className="error">{error.message}</p>}
      <ExerciseFilters f={f} />
      <div className="grid">
        {f.filtered.map((e) => (
          <a key={e.id} className="card row" style={{ display: 'flex', padding: '14px 16px' }} href={`#/exercicios/${e.id}`}>
            <span className="grow">
              <span className="truncate" style={{ display: 'block' }}>{e.name} {e.is_custom ? <span className="tag">personalizado</span> : null}</span>
              <span className="muted small">{e.muscle_group} · {e.equipment}</span>
            </span>
            {e.times_done > 0 && <span className="muted small tabnum">{e.times_done}×</span>}
            <span className="muted">›</span>
          </a>
        ))}
      </div>
      {exercises && f.filtered.length === 0 && <p className="empty">Nenhum exercício encontrado.</p>}
    </>
  );
}

// [rótulo, unidade, converter]
const STRENGTH = {
  best_1rm: ['1RM estimado', () => ` ${getUnit()}`, toDisplay],
  best_weight: ['Carga máxima', () => ` ${getUnit()}`, toDisplay],
  volume: ['Volume', () => ` ${getUnit()}`, toDisplay],
};
const CARDIO = {
  km: ['Distância', () => ' km', (v) => v],
  minutes: ['Tempo', () => ' min', (v) => v],
};

export function ExerciseDetail({ id }) {
  const { data, error, reload } = useLoad(`/exercises/${id}/stats`);
  const { data: prefs } = useLoad('/settings');
  const [picked, setMetric] = useState(null);
  const [editing, setEditing] = useState(false);
  const [err, setErr] = useState('');
  if (error) return <p className="error">{error.message}</p>;
  if (!data) return <Loading />;

  const { exercise: e, history, records } = data;
  const note = prefs?.exercise_notes?.[e.id];
  const cardio = isCardio(e);
  const METRICS = cardio ? CARDIO : STRENGTH;
  const metric = picked in METRICS ? picked : Object.keys(METRICS)[0];
  const rec = (r, fmt) => (r ? <><b>{fmt(r.value)}</b><span>{fmtDate(r.date, { day: 'numeric', month: 'short', year: '2-digit' })}</span></> : <><b>—</b><span>sem registro</span></>);
  const remove = async () => {
    if (!await ask(`Excluir o exercício "${e.name}"?`)) return;
    try { await api(`/exercises/${id}`, { method: 'DELETE' }); window.location.hash = '#/exercicios'; } catch (x) { setErr(x.message); }
  };

  return (
    <>
      <div>
        <a className="back" href="#/exercicios">← Exercícios</a>
        <div className="page-head">
          <h1>{e.name}</h1>
          {e.is_custom ? <button className="btn sm" onClick={() => setEditing(!editing)}>Editar</button> : null}
        </div>
        <p className="muted small">{e.muscle_group} · {e.equipment}</p>
      </div>
      {editing && (
        <>
          <ExerciseForm initial={e} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />
          <button className="btn ghost danger block" onClick={remove}>Excluir exercício</button>
        </>
      )}
      {err && <p className="error">{err}</p>}

      {note && (note.note || note.url) && (
        <p className="hint">📌 {note.note} {note.url && <a href={note.url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>ver execução</a>}</p>
      )}
      <div className="cols">
        <div className="stack">
      <p className="section-title">Recordes pessoais</p>
      {cardio ? (
        <div className="stats two">
          <div className="stat"><span>Maior distância no treino</span>{rec(records.km, (v) => `${fmtNum(v)} km`)}</div>
          <div className="stat"><span>Maior tempo no treino</span>{rec(records.minutes, (v) => `${fmtNum(v)} min`)}</div>
        </div>
      ) : (
        <div className="stats two">
          <div className="stat"><span>Maior carga</span>{rec(records.weight, fmtKg)}</div>
          <div className="stat"><span>1RM estimado</span>{rec(records.one_rm, fmtKg)}</div>
          <div className="stat"><span>Maior volume no treino</span>{rec(records.volume, fmtKg)}</div>
          <div className="stat"><span>Mais repetições</span>{rec(records.reps, (v) => `${v} reps`)}</div>
        </div>
      )}

      <p className="section-title">Evolução</p>
      <div className="card stack">
        <div className="chips">
          {Object.entries(METRICS).map(([k, [label]]) => (
            <button key={k} className={`chip${metric === k ? ' on' : ''}`} onClick={() => setMetric(k)}>{label}</button>
          ))}
        </div>
        <LineChart points={history.filter((h) => h[metric] > 0).map((h) => ({ label: fmtShort(h.date), value: METRICS[metric][2](h[metric]) }))} unit={METRICS[metric][1]()} />
      </div>

        </div>
        <div className="stack">
      <p className="section-title">Histórico</p>
      {history.length === 0 && <p className="empty">Você ainda não registrou este exercício.</p>}
      {[...history].reverse().map((h) => (
        <a key={h.workout_id} className="card" href={`#/historico/${h.workout_id}`}>
          <div className="row between"><b className="truncate">{h.workout_name}</b><span className="muted small">{fmtDate(h.date)}</span></div>
          <p className="small tabnum muted">{h.sets.map(fmtSet).join('  ·  ')}</p>
        </a>
      ))}
        </div>
      </div>
    </>
  );
}
