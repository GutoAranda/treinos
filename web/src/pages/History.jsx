import { useEffect, useState } from 'react';
import { api, useLoad } from '../api.js';
import { WorkoutCard } from './Home.jsx';
import { addDays, dateKey, fmtDate, fmtDuration, fmtSet, fmtTime, fmtVolume, SET_TYPES, startOfWeek, WEEK_ORDER, WEEKDAYS } from '../util.js';
import { Loading, ask } from '../components/Dialog.jsx';

function MonthCalendar({ workouts, selected, onSelect }) {
  const [month, setMonth] = useState(() => { const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); return d; });
  const done = new Set(workouts.map((w) => dateKey(w.started_at)));
  const first = startOfWeek(month);
  const cells = Array.from({ length: 42 }, (_, i) => addDays(first, i));
  const weeks = cells[35].getMonth() === month.getMonth() ? 6 : 5;
  const shift = (n) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  const today = dateKey(new Date());
  return (
    <div className="card stack">
      <div className="row between">
        <button className="icon-btn" onClick={() => shift(-1)} aria-label="Mês anterior">‹</button>
        <b data-cap="">{month.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</b>
        <button className="icon-btn" onClick={() => shift(1)} aria-label="Próximo mês">›</button>
      </div>
      <div className="week">
        {WEEK_ORDER.map((d) => <div key={d} className="center muted" style={{ fontSize: '0.7rem' }}>{WEEKDAYS[d]}</div>)}
        {cells.slice(0, weeks * 7).map((d) => {
          const key = dateKey(d);
          const inMonth = d.getMonth() === month.getMonth();
          return (
            <button key={key} type="button" disabled={!done.has(key)} aria-pressed={selected === key} aria-label={`Dia ${d.getDate()}: ${done.has(key) ? 'ver treino' : 'sem treino'}`}
              onClick={() => onSelect(selected === key ? null : key)} className="center tabnum small" style={{ border: 0, minHeight: 40, boxShadow: selected === key ? '0 0 0 3px var(--text)' : 'none', padding: '5px 0', borderRadius: 8, opacity: inMonth ? 1 : 0.3,
              background: done.has(key) ? 'var(--accent)' : 'transparent', color: done.has(key) ? 'var(--accent-ink)' : 'inherit',
              fontWeight: done.has(key) ? 700 : 400, outline: key === today ? '1.5px solid var(--accent)' : 'none', outlineOffset: -1 }}>
              {d.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function History() {
  const { data: workouts, error } = useLoad('/workouts');
  const [q, setQ] = useState('');
  const [day, setDay] = useState(null);
  if (error) return <p className="error">{error.message}</p>;
  if (!workouts) return <Loading />;

  const needle = q.trim().toLowerCase();
  const shownList = workouts.filter((w) => (!day || dateKey(w.started_at) === day)
    && (!needle || w.name.toLowerCase().includes(needle) || w.exercise_names.some((n) => n.toLowerCase().includes(needle))));
  const groups = [];
  for (const w of shownList) {
    const label = new Date(w.started_at).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    if (groups.at(-1)?.label !== label) groups.push({ label, items: [] });
    groups.at(-1).items.push(w);
  }
  return (
    <>
      <h1>Histórico</h1>
      <div className="cols side">
        <div className="stack" style={{ order: 2 }}>
          <div className="row">
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por treino ou exercício" aria-label="Buscar no histórico" />
            {day && <button className="btn sm" onClick={() => setDay(null)}>Todos os dias</button>}
          </div>
          {workouts.length === 0 && <p className="empty">Seus treinos concluídos aparecem aqui.</p>}
          {workouts.length > 0 && shownList.length === 0 && <p className="empty">Nenhum treino encontrado com esse filtro.</p>}
          {groups.map((g) => (
            <div key={g.label} className="stack">
              <p className="section-title" data-cap="">{g.label} · {g.items.length} treino{g.items.length === 1 ? '' : 's'}</p>
              <div className="grid">{g.items.map((w) => <WorkoutCard key={w.id} w={w} />)}</div>
            </div>
          ))}
        </div>
        <div className="cal-col"><MonthCalendar workouts={workouts} selected={day} onSelect={setDay} /></div>
      </div>
    </>
  );
}

export function WorkoutDetail({ id }) {
  const [w, setW] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api(`/workouts/${id}`).then(setW).catch((e) => setError(e.message)); }, [id]);
  if (!w) return error ? <p className="error">{error}</p> : <Loading />;

  const sets = w.exercises.flatMap((x) => x.sets);
  const volume = sets.filter((s) => s.type !== 'warmup').reduce((a, s) => a + (s.weight ?? 0) * (s.reps ?? 0), 0);
  const duration = w.finished_at ? (new Date(w.finished_at) - new Date(w.started_at)) / 1000 : 0;
  const remove = async () => {
    if (!await ask('Excluir este treino do histórico? Esta ação não pode ser desfeita.')) return;
    await api(`/workouts/${id}`, { method: 'DELETE' });
    window.location.hash = '#/historico';
  };

  return (
    <>
      <div>
        <a className="back" href="#/historico">← Histórico</a>
        <div className="page-head">
          <h1>{w.name}</h1>
          {w.finished_at && <a className="btn sm" href={`#/historico/${id}/editar`}>Editar</a>}
        </div>
        <p className="muted small" data-cap="">
          {fmtDate(w.started_at, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · {fmtTime(w.started_at)}
        </p>
      </div>
      <div className="stats">
        <div className="stat"><b>{fmtDuration(duration)}</b><span>duração</span></div>
        <div className="stat"><b>{fmtVolume(volume)}</b><span>volume</span></div>
        <div className="stat"><b>{sets.length}</b><span>séries</span></div>
      </div>
      {w.notes && <p className="card">{w.notes}</p>}
      {w.exercises.map((x, i) => (
        <div key={i} className="card">
          <a href={`#/exercicios/${x.exercise_id}`}><h2>{x.name}</h2></a>
          {x.notes && <p className="muted small">{x.notes}</p>}
          <div style={{ marginTop: 8 }}>
            {x.sets.map((s, j) => (
              <div key={j} className="row tabnum" style={{ padding: '3px 0' }}>
                <span className={`set-no ${s.type}`} style={{ display: 'grid', placeItems: 'center', width: 26, height: 26, fontSize: '0.8rem' }} title={SET_TYPES[s.type].label}>
                  {SET_TYPES[s.type].short ?? x.sets.slice(0, j + 1).filter((t) => t.type !== 'warmup').length}
                </span>
                <span>{fmtSet(s)}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
      <button className="btn ghost danger block" onClick={remove}>Excluir treino</button>
    </>
  );
}
