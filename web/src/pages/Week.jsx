import { useMemo, useState } from 'react';
import { api, useLoad } from '../api.js';
import { mergeSleep } from '../components/Health.jsx';
import MoodChart, { ChartLegend } from '../components/MoodChart.jsx';
import { useTodos } from '../components/Todos.jsx';
import { dayRows, habitStatus } from '../data/health-insights.js';
import { addDays, dateKey, fmtDuration, fmtHours, fmtVolume, startOfWeek } from '../util.js';
import { Loading } from '../components/Dialog.jsx';
import Icon from '../components/Icon.jsx';

const noon = (date) => `${date}T12:00`;
const short = (date) => new Date(noon(date)).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' });

/** Revisão da semana: o que aconteceu de segunda a domingo e a intenção para a semana seguinte. */
export default function Week() {
  // Até quarta-feira a semana que interessa rever costuma ser a que passou.
  const [offset, setOffset] = useState(() => ([1, 2, 3].includes(new Date().getDay()) ? -1 : 0));
  const monday = useMemo(() => addDays(startOfWeek(new Date()), offset * 7), [offset]);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => dateKey(addDays(monday, i))), [monday]);
  const from = days[0], to = days[6];
  const nextKey = dateKey(addDays(monday, 7));

  const { data: workouts } = useLoad('/workouts');
  const { data: schedule } = useLoad('/schedule');
  const { data: mood } = useLoad('/mood');
  const { data: sleep } = useLoad('/sleep');
  const { data: dayLogs } = useLoad('/days');
  const { data: meds } = useLoad('/medications');
  const { data: logs } = useLoad(`/medication-logs?since=${from}`, [from]);
  const { data: events } = useLoad('/medication-events');
  const { data: habits } = useLoad('/habits');
  const { data: habitLogs } = useLoad(`/habit-logs?since=${dateKey(addDays(monday, -60))}`, [from]);
  const { data: prefs, reload } = useLoad('/settings');
  const todos = useTodos();
  const [draft, setDraft] = useState(null);
  const [saved, setSaved] = useState(false);
  if (!(workouts && schedule && mood && sleep && dayLogs && meds && logs && events && habits && habitLogs && prefs)) return <Loading />;

  const inWeek = (date) => date >= from && date <= to;
  const done = workouts.filter((w) => inWeek(dateKey(w.started_at)));
  const merged = mergeSleep(mood, sleep);
  const rows = dayRows({ days, mood: merged, dayLogs, meds, logs: logs.filter((l) => inWeek(l.date)), workouts: done });
  const rated = rows.filter((r) => r.rated);
  const nights = rows.filter((r) => r.sleep != null);
  const doses = rows.filter((r) => r.doses).reduce((a, r) => ({ done: a.done + r.doses.done, expected: a.expected + r.doses.expected }), { done: 0, expected: 0 });
  const best = nights.length ? nights.reduce((a, r) => (r.sleep > a.sleep ? r : a)) : null;
  const worst = nights.length ? nights.reduce((a, r) => (r.sleep < a.sleep ? r : a)) : null;
  const activeHabits = habits.filter((h) => h.active);
  const weekEnd = addDays(monday, 6);
  const intention = draft ?? prefs.week_notes?.[nextKey] ?? '';
  const previous = prefs.week_notes?.[from];
  const save = async () => {
    await api('/settings', { method: 'PUT', body: { week_notes: { ...(prefs.week_notes ?? {}), [nextKey]: intention.trim().slice(0, 600) } } });
    setSaved(true); reload();
  };
  const current = offset === 0;

  return (
    <div className="stack" style={{ maxWidth: 760 }}>
      <a className="back" href="#/">← Hoje</a>
      <header className="row between">
        <div>
          <p className="eyebrow">{short(from)} a {short(to)}</p>
          <h1>Revisão da semana</h1>
        </div>
        <div className="row" style={{ gap: 2 }}>
          <button className="icon-btn" onClick={() => { setOffset(offset - 1); setDraft(null); setSaved(false); }} aria-label="Semana anterior"><Icon name="voltar" /></button>
          <button className="icon-btn" disabled={current} onClick={() => { setOffset(offset + 1); setDraft(null); setSaved(false); }} aria-label="Semana seguinte"><Icon name="avancar" /></button>
        </div>
      </header>

      {previous && (
        <section className="card stack tight">
          <h2>O que você queria para esta semana</h2>
          <p style={{ whiteSpace: 'pre-wrap' }}>{previous}</p>
        </section>
      )}

      <section className="card stack" aria-label="Treino na semana">
        <h2>Treino</h2>
        <div className="tiles">
          <div><b>{done.length}{schedule.length ? <small>/{schedule.length}</small> : null}</b><span>treinos{schedule.length ? ' do planejado' : ''}</span></div>
          <div><b>{fmtDuration(done.reduce((a, w) => a + w.duration_seconds, 0))}</b><span>tempo treinando</span></div>
          <div><b>{fmtVolume(done.reduce((a, w) => a + w.volume, 0))}</b><span>volume</span></div>
          <div><b>{done.reduce((a, w) => a + w.sets_count, 0)}</b><span>séries</span></div>
        </div>
        {done.length === 0 && <p className="muted small">Nenhum treino registrado nesta semana.</p>}
        {done.length > 0 && <p className="small muted">{[...done].reverse().map((w) => `${new Date(w.started_at).toLocaleDateString('pt-BR', { weekday: 'short' })}: ${w.name}`).join(' · ')}</p>}
      </section>

      <section className="card stack" aria-label="Saúde na semana">
        <h2>Saúde</h2>
        <div className="tiles">
          <div><b>{rated.length}<small>/7</small></b><span>dias com registro</span></div>
          <div><b>{rated.length ? rated.filter((r) => r.stable).length : '–'}</b><span>dias de humor estável</span></div>
          <div><b>{nights.length ? `${fmtHours(Math.round((nights.reduce((a, r) => a + r.sleep, 0) / nights.length) * 10) / 10)} h` : '–'}</b><span>sono médio</span></div>
          <div><b>{doses.expected ? `${Math.round((doses.done / doses.expected) * 100)}%` : '–'}</b><span>das doses tomadas</span></div>
        </div>
        {rated.length + nights.length > 0 && (
          <>
            <MoodChart days={days} entries={merged} meds={meds} logs={logs} workouts={done} events={events} dayLogs={dayLogs} />
            <ChartLegend meds={meds.some((m) => !m.as_needed)} levels={dayLogs.some((d) => inWeek(d.date))} />
          </>
        )}
        {best && worst && best.date !== worst.date && (
          <p className="small">Melhor noite: <b>{fmtHours(best.sleep)} h</b> ({new Date(noon(best.date)).toLocaleDateString('pt-BR', { weekday: 'long' })}). Noite mais curta: <b>{fmtHours(worst.sleep)} h</b> ({new Date(noon(worst.date)).toLocaleDateString('pt-BR', { weekday: 'long' })}).</p>
        )}
      </section>

      {activeHabits.length > 0 && (
        <section className="card stack tight" aria-label="Hábitos na semana">
          <h2>Hábitos</h2>
          <div className="list">
            {activeHabits.map((h) => {
              const goal = prefs.habit_goals?.[h.id] ?? 7;
              const st = habitStatus(h.id, habitLogs, goal, weekEnd);
              return (
                <div key={h.id} className="list-item">
                  <span className={`check${st.met ? ' on' : ''}`}>{st.met ? '✓' : ''}</span>
                  <span className="grow truncate">{h.name}</span>
                  <span className="muted small tabnum">{st.week} de {goal >= 7 ? 7 : goal}</span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {current && (
        <section className="card stack tight" aria-label="Pendências abertas">
          <h2>Pendências</h2>
          <p className="small">{todos.open.length + todos.later.length === 0 ? 'Nenhuma pendência aberta.' : `${todos.open.length + todos.later.length} em aberto: ${[...todos.open, ...todos.later].slice(0, 5).map((t) => t.text).join(' · ')}${todos.open.length + todos.later.length > 5 ? '…' : ''}`}</p>
        </section>
      )}

      <section className="card stack" aria-label="Intenção para a próxima semana">
        <h2>O que você quer para a semana de {short(nextKey)}?</h2>
        <textarea rows={4} maxLength={600} value={intention} onChange={(e) => { setDraft(e.target.value); setSaved(false); }} placeholder="Uma ou duas coisas que importam. Ex.: dormir antes da meia-noite, treinar os três dias." aria-label="Intenção para a próxima semana" />
        <div className="row">
          <button className="btn primary" onClick={save} disabled={draft === null}>Guardar</button>
          {saved && <span className="small" role="status" style={{ color: 'var(--accent-strong)', fontWeight: 600 }}>Guardado. Aparece na próxima revisão.</span>}
        </div>
      </section>
    </div>
  );
}
