import { useState } from 'react';
import { api, startWorkout, useLoad } from '../api.js';
import Checkin from '../components/Checkin.jsx';
import { HabitsToday, MedsToday } from '../components/Health.jsx';
import { TodosToday } from '../components/Todos.jsx';
import MeasureReminder from '../components/MeasureReminder.jsx';
import { addDays, dateKey, fmtDate, fmtDuration, fmtVolume, startOfWeek, WEEK_ORDER, WEEKDAYS } from '../util.js';

export function WorkoutCard({ w }) {
  return (
    <a className="card" href={`#/historico/${w.id}`}>
      <div className="row between">
        <b>{w.name}</b>
        <span className="muted small" style={{ whiteSpace: 'nowrap', alignSelf: 'flex-start' }}>{fmtDate(w.started_at)}</span>
      </div>
      <p className="muted small truncate">{w.exercise_names.join(' · ')}</p>
      <p className="small tabnum" style={{ marginTop: 8, fontWeight: 600 }}>
        {fmtDuration(w.duration_seconds)} · {fmtVolume(w.volume)} · {w.sets_count} séries
      </p>
    </a>
  );
}

export default function Home() {
  const { data: workouts } = useLoad('/workouts');
  const { data: schedule } = useLoad('/schedule');
  const { data: training, reload: reloadTraining } = useLoad('/training');
  const { data: prefs } = useLoad('/settings');
  const who = prefs?.profile?.name;
  const deload = async (action) => { await api('/training/deload', { method: 'POST', body: { action } }); reloadTraining(); };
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
      <header className="page-head">
        <div>
          <p className="eyebrow" data-cap="">{fmtDate(today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1>{who ? `Olá, ${who}` : 'Hoje'}</h1>
        </div>
        <a className="btn ghost sm only-mobile" href="#/ajustes">Ajustes</a>
      </header>
      {error && <p className="error" role="alert">{error}</p>}

      <div className="home">
        <div className="stack">
          <section className="card hero stack">
            <div>
              <p className="section-title" style={{ marginTop: 0 }}>Treino de hoje</p>
              <h2>{doneToday ? 'Treino concluído' : todayPlan ? todayPlan.routine_name : 'Dia livre'}</h2>
              {!todayPlan && !doneToday && <p className="muted small">Nada planejado. Dá para treinar mesmo assim.</p>}
            </div>
            <div className="row wrap">
              {todayPlan && !doneToday && <button className="btn primary" onClick={() => start(todayPlan.routine_id)}>Iniciar treino</button>}
              <button className={`btn${todayPlan && !doneToday ? ' ghost' : ' primary'}`} onClick={() => start(null)}>Treino livre</button>
            </div>
          </section>
          {training?.cycle && (
            <div className="banner">
              <b>Semana {training.cycle.index + 1} de {training.cycle.total} · {training.cycle.week.name}.</b> {training.cycle.week.note}
            </div>
          )}
          {training?.deload.due && (
            <section className="card stack tight">
              <h2>Hora de uma semana de deload</h2>
              <p className="muted small">Foram {training.deload.weeks} semanas de treino desde a última descarga. Na semana de deload o app monta os treinos com metade das séries e sugere cargas cerca de 10% menores.</p>
              <div className="row wrap">
                <button className="btn primary sm" onClick={() => deload('start')}>Fazer deload esta semana</button>
                <button className="btn sm" onClick={() => deload('snooze')}>Adiar uma semana</button>
              </div>
            </section>
          )}
          {training?.deload.active && !training.cycle && (
            <div className="banner row between">
              <span><b>Semana de deload.</b> Metade das séries, carga cerca de 10% menor.</span>
              <button className="btn sm" onClick={() => deload('stop')}>Cancelar</button>
            </div>
          )}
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
                  <div className="plan truncate" title={plan?.routine_name}>{plan ? plan.routine_name.split(/\s*[·—–-]\s*/)[0] : ' '}</div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="stack h-side">
          <Checkin />
          {[0, 1].includes(today.getDay()) && (
            <a className="card row between" href="#/semana">
              <span><b>Revisão da semana</b><span className="muted small" style={{ display: 'block' }}>Como foi a semana e o que você quer para a próxima.</span></span>
              <span aria-hidden="true">›</span>
            </a>
          )}
          <TodosToday />
          <MeasureReminder />
          <MedsToday hideWhenEmpty />
          <HabitsToday hideWhenEmpty />
        </div>

        <div className="stack">
          <div className="stats">
            <div className="stat"><b>{week.length}{schedule?.length ? `/${schedule.length}` : ''}</b><span>treinos na semana</span></div>
            <div className="stat"><b>{fmtVolume(week.reduce((a, w) => a + w.volume, 0))}</b><span>volume na semana</span></div>
            <div className="stat"><b>{fmtDuration(week.reduce((a, w) => a + w.duration_seconds, 0))}</b><span>tempo na semana</span></div>
          </div>
          <div className="row between">
            <p className="section-title" style={{ marginTop: 0 }}>Treinos recentes</p>
            {workouts?.length > 3 && <a className="small muted" href="#/historico">Ver todos</a>}
          </div>
          {workouts?.length === 0 && <p className="empty">Nenhum treino registrado ainda. Crie uma rotina ou comece um treino livre.</p>}
          {(workouts ?? []).slice(0, 3).map((w) => <WorkoutCard key={w.id} w={w} />)}
        </div>
      </div>
    </>
  );
}
