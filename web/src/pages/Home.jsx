import { useState } from 'react';
import { startWorkout, useLoad } from '../api.js';
import { HabitsToday, MedsToday, MoodToday } from '../components/Health.jsx';
import { WEEKDAYS, WEEK_ORDER, addDays, dateKey, fmtDate, fmtDuration, fmtKg, startOfWeek } from '../util.js';

export function WorkoutCard({ w }) {
  return (
    <a className="card" href={`#/historico/${w.id}`}>
      <div className="row between">
        <b className="truncate">{w.name} {w.pending && <span className="tag">aguardando envio</span>}</b>
        <span className="muted small">{fmtDate(w.started_at)}</span>
      </div>
      <p className="muted small truncate">{w.exercise_names.join(' · ')}</p>
      <p className="small tabnum" style={{ marginTop: 6 }}>
        {fmtDuration(w.duration_seconds)} · {fmtKg(w.volume)} · {w.sets_count} séries
      </p>
    </a>
  );
}

export default function Home() {
  const { data: workouts } = useLoad('/workouts');
  const { data: schedule } = useLoad('/schedule');
  const [error, setError] = useState('');
  const start = (id) => startWorkout(id).catch((e) => setError(e.message));

  const today = new Date();
  const monday = startOfWeek(today);
  const doneKeys = new Set((workouts ?? []).map((w) => dateKey(w.started_at)));
  const planned = Object.fromEntries((schedule ?? []).map((s) => [s.weekday, s]));
  const week = (workouts ?? []).filter((w) => new Date(w.started_at) >= monday);
  const todayPlan = planned[today.getDay()];
  const doneToday = doneKeys.has(dateKey(today));

  return (
    <>
      <div>
        <p className="muted small" data-cap="">{fmtDate(today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <div className="page-head">
          <h1>Meu dia</h1>
          <a className="btn ghost sm" href="#/ajustes">Ajustes</a>
        </div>
      </div>
      {error && <p className="error">{error}</p>}

      <div className="card stack">
        <div>
          <p className="section-title" style={{ marginTop: 0 }}>Treino de hoje</p>
          <h2>{doneToday ? 'Treino concluído' : todayPlan ? todayPlan.routine_name : 'Sem treino planejado'}</h2>
          {!todayPlan && !doneToday && <p className="muted small">Dia livre. Defina o plano semanal em Rotinas ou inicie um treino livre.</p>}
        </div>
        <div className="row">
          {todayPlan && !doneToday && <button className="btn primary grow" onClick={() => start(todayPlan.routine_id)}>Iniciar treino</button>}
          <button className={`btn grow${todayPlan && !doneToday ? '' : ' primary'}`} onClick={() => start(null)}>Treino livre</button>
        </div>
      </div>

      <div className="week" aria-label="Semana atual">
        {WEEK_ORDER.map((dow, i) => {
          const d = addDays(monday, i);
          const done = doneKeys.has(dateKey(d));
          const plan = planned[dow];
          return (
            <div key={dow} className={`day${dateKey(d) === dateKey(today) ? ' today' : ''}`}>
              <div className="dow">{WEEKDAYS[dow]}</div>
              <div className="num">{d.getDate()}</div>
              <div className="mark">{done ? <span className="dot done">✓</span> : plan ? <span className="dot" /> : null}</div>
              <div className="plan truncate">{plan?.routine_name ?? ' '}</div>
            </div>
          );
        })}
      </div>

      <MoodToday />
      <MedsToday hideWhenEmpty />
      <HabitsToday hideWhenEmpty />

      <div className="stats">
        <div className="stat"><b>{week.length}{schedule?.length ? `/${schedule.length}` : ''}</b><span>treinos na semana</span></div>
        <div className="stat"><b>{fmtKg(week.reduce((a, w) => a + w.volume, 0))}</b><span>volume na semana</span></div>
        <div className="stat"><b>{fmtDuration(week.reduce((a, w) => a + w.duration_seconds, 0))}</b><span>tempo na semana</span></div>
      </div>

      <div className="row between">
        <p className="section-title">Treinos recentes</p>
        {workouts?.length > 3 && <a className="small muted" href="#/historico">Ver todos</a>}
      </div>
      {workouts?.length === 0 && <p className="empty">Nenhum treino registrado ainda. Crie uma rotina ou comece um treino livre.</p>}
      {(workouts ?? []).slice(0, 3).map((w) => <WorkoutCard key={w.id} w={w} />)}
    </>
  );
}
