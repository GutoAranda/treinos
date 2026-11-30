import { useEffect, useState } from 'react';
import { api, startWorkout, useLoad } from '../api.js';
import ExercisePicker from '../components/ExercisePicker.jsx';
import { REST_OPTIONS, WEEKDAYS_LONG, WEEK_ORDER, fmtDate, fmtRest } from '../util.js';
import { Loading, ask } from '../components/Dialog.jsx';

function WeekPlan({ routines }) {
  const { data: schedule, reload } = useLoad('/schedule');
  const days = Object.fromEntries((schedule ?? []).map((s) => [s.weekday, s.routine_id]));
  const change = async (dow, value) => {
    await api('/schedule', { method: 'PUT', body: { days: { ...days, [dow]: value ? Number(value) : null } } });
    reload();
  };
  return (
    <div className="weekplan">
      {WEEK_ORDER.map((dow) => (
        <div key={dow} className={days[dow] ? '' : 'rest-day'}>
          <span className="dow">{WEEKDAYS_LONG[dow]}</span>
          <select value={days[dow] ?? ''} onChange={(e) => change(dow, e.target.value)} aria-label={`Rotina de ${WEEKDAYS_LONG[dow]}`}>
            <option value="">Descanso</option>
            {routines.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>
      ))}
    </div>
  );
}

/** Duração aproximada: cada série leva cerca de 40 s de execução mais o descanso. */
const estimate = (r) => {
  const sets = r.exercises.reduce((a, x) => a + x.target_sets, 0);
  const minutes = Math.round(r.exercises.reduce((a, x) => a + x.target_sets * (40 + x.rest_seconds), 0) / 60 / 5) * 5;
  return { sets, minutes };
};

export function Routines() {
  const { data: routines, error } = useLoad('/routines');
  const [err, setErr] = useState('');
  return (
    <>
      <div className="page-head">
        <h1>Rotinas</h1>
        <div className="row">
          <a className="btn" href="#/exercicios">Exercícios</a>
          <a className="btn primary" href="#/rotinas/nova">+ Nova</a>
        </div>
      </div>
      {(error || err) && <p className="error">{error?.message || err}</p>}
      {routines?.length === 0 && <p className="empty">Crie sua primeira rotina (ex.: Treino A — Peito e tríceps) para iniciar treinos com um toque.</p>}
      <div className="grid">
      {(routines ?? []).map((r) => (
        <div key={r.id} className="card stack">
          <div className="row between">
            <div className="grow">
              <h2 className="truncate">{r.name}</h2>
              <p className="muted small">
                {r.exercises.length} exercício{r.exercises.length === 1 ? '' : 's'} · {estimate(r).sets} séries · ~{estimate(r).minutes} min
                {r.last_done ? ` · último: ${fmtDate(r.last_done)}` : ''}
              </p>
            </div>
            <a className="btn sm" href={`#/rotinas/${r.id}`}>Editar</a>
          </div>
          <p className="muted small">{r.exercises.map((x) => x.name).join(' · ') || 'Sem exercícios'}</p>
          <button className="btn primary block" onClick={() => startWorkout(r.id).catch((e) => setErr(e.message))}>Iniciar treino</button>
        </div>
      ))}
      </div>
      {routines?.length > 0 && (
        <>
          <p className="section-title">Plano semanal</p>
          <WeekPlan routines={routines} />
        </>
      )}
    </>
  );
}

export function RoutineEditor({ id }) {
  const [r, setR] = useState(id ? null : { name: '', notes: '', exercises: [] });
  const [picker, setPicker] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { if (id) api(`/routines/${id}`).then(setR).catch((e) => setError(e.message)); }, [id]);
  if (!r) return error ? <p className="error">{error}</p> : <Loading />;

  const setEx = (i, patch) => setR({ ...r, exercises: r.exercises.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const move = (i, d) => {
    const list = [...r.exercises];
    [list[i], list[i + d]] = [list[i + d], list[i]];
    setR({ ...r, exercises: list });
  };
  const save = async (e) => {
    e.preventDefault();
    try {
      await api(id ? `/routines/${id}` : '/routines', { method: id ? 'PUT' : 'POST', body: r });
      window.location.hash = '#/rotinas';
    } catch (err) { setError(err.message); }
  };
  const remove = async () => {
    if (!await ask(`Excluir a rotina "${r.name}"? Os treinos já registrados são mantidos.`)) return;
    await api(`/routines/${id}`, { method: 'DELETE' });
    window.location.hash = '#/rotinas';
  };

  return (
    <>
    <form className="stack" onSubmit={save}>
      <div>
        <a className="back" href="#/rotinas">← Rotinas</a>
        <h1>{id ? 'Editar rotina' : 'Nova rotina'}</h1>
      </div>
      <label className="field">Nome
        <input value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} placeholder="Ex.: Treino A — Peito e tríceps" required maxLength={80} />
      </label>
      <label className="field">Observações
        <textarea value={r.notes} onChange={(e) => setR({ ...r, notes: e.target.value })} maxLength={1000} />
      </label>

      <p className="section-title">Exercícios</p>
      {r.exercises.length === 0 && <p className="empty">Adicione os exercícios desta rotina.</p>}
      {r.exercises.map((x, i) => (
        <div key={`${x.exercise_id}-${i}`} className="card stack">
          <div className="row between">
            <div className="grow"><b className="truncate" style={{ display: 'block' }}>{x.name}</b><span className="muted small">{x.muscle_group}</span></div>
            <button type="button" className="icon-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Mover para cima">↑</button>
            <button type="button" className="icon-btn" disabled={i === r.exercises.length - 1} onClick={() => move(i, 1)} aria-label="Mover para baixo">↓</button>
            <button type="button" className="icon-btn" onClick={() => setR({ ...r, exercises: r.exercises.filter((_, j) => j !== i) })} aria-label="Remover exercício">✕</button>
          </div>
          <div className="row">
            <label className="field grow">Séries
              <input type="number" min="1" max="20" inputMode="numeric" value={x.target_sets} onChange={(e) => setEx(i, { target_sets: e.target.value })} />
            </label>
            <label className="field grow">Repetições
              <input value={x.target_reps} onChange={(e) => setEx(i, { target_reps: e.target.value })} placeholder="8-12" maxLength={20} />
            </label>
            <label className="field grow">Descanso
              <select value={x.rest_seconds} onChange={(e) => setEx(i, { rest_seconds: Number(e.target.value) })}>
                {REST_OPTIONS.map((s) => <option key={s} value={s}>{fmtRest(s)}</option>)}
              </select>
            </label>
          </div>
          {i < r.exercises.length - 1 && (
            <label className="row small"><input type="checkbox" style={{ width: 20, minHeight: 20 }} checked={!!x.superset} onChange={(e) => setEx(i, { superset: e.target.checked })} /> Superset com o próximo (sem descanso entre eles)</label>
          )}
        </div>
      ))}
      <button type="button" className="btn block" onClick={() => setPicker(true)}>+ Adicionar exercícios</button>

      {error && <p className="error">{error}</p>}
      <div className="sticky-foot"><button className="btn primary block">Salvar rotina</button></div>
      {id && <button type="button" className="btn ghost danger block" onClick={remove}>Excluir rotina</button>}
    </form>

      {picker && (
        <ExercisePicker
          onClose={() => setPicker(false)}
          onAdd={(list) => {
            setR({ ...r, exercises: [...r.exercises, ...list.map((e) => ({ exercise_id: e.id, name: e.name, muscle_group: e.muscle_group, target_sets: 3, target_reps: '', rest_seconds: 90 }))] });
            setPicker(false);
          }}
        />
      )}
    </>
  );
}
