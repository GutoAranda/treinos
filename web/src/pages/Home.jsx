import { useEffect, useState } from 'react';
import { api, startWorkout, useLoad } from '../api.js';
import Checkin from '../components/Checkin.jsx';
import { HabitsToday, MedsToday } from '../components/Health.jsx';
import { TodosToday } from '../components/Todos.jsx';
import { useMeasureStatus } from '../components/MeasureReminder.jsx';
import { useTodos } from '../components/Todos.jsx';
import { useHealthRows } from '../components/HealthInsights.jsx';
import { attentionSignals, habitStatus, stockLeft } from '../data/health-insights.js';
import { nextAction, workoutBlock } from '../data/today.js';
import { hhmm } from '../data/plan.js';
import { fromHhmm } from '../data/plan.js';
import { fmtHours } from '../util.js';
import Icon from '../components/Icon.jsx';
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

/** Lista de avisos do dia (ciclo, deload, medidas, revisão, sinais de saúde), aberta pelo indicador "Vale observar". */
function Notices({ items, onClose }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" style={{ height: 'auto', maxHeight: '86vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Avisos de hoje">
        <div className="row between"><h2>Vale observar</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar"><Icon name="fechar" /></button></div>
        <ul className="signals">
          {items.map((n) => (
            <li key={n.key} className={n.level ?? ''}>
              <b>{n.title}</b><span>{n.text}</span>
              {n.actions?.length > 0 && <div className="row wrap" style={{ marginTop: 6 }}>{n.actions.map((a) => (a.href ? <a key={a.label} className="btn sm" href={a.href} onClick={onClose}>{a.label}</a> : <button key={a.label} className="btn sm" onClick={() => { a.run(); onClose(); }}>{a.label}</button>))}</div>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/**
 * Tela Hoje: um cartão com a próxima ação do momento e uma grade de indicadores.
 * Cada indicador leva à tela do seu assunto; nada é editado aqui além da ação em destaque.
 */
export default function Home() {
  const today = new Date();
  const todayKey = dateKey(today);
  const { data: workouts } = useLoad('/workouts');
  const { data: schedule } = useLoad('/schedule');
  const { data: routines } = useLoad('/routines');
  const { data: training, reload: reloadTraining } = useLoad('/training');
  const { data: prefs } = useLoad('/settings');
  const { data: active } = useLoad('/workouts/active');
  const { data: meds } = useLoad('/medications');
  const { data: medLogs, reload: reloadLogs } = useLoad(`/medication-logs?since=${dateKey(addDays(today, -400))}`);
  const { data: habits } = useLoad('/habits');
  const { data: habitLogs } = useLoad(`/habit-logs?since=${dateKey(addDays(today, -120))}`);
  const { data: mood } = useLoad('/mood');
  const { data: days } = useLoad('/days');
  const { data: sleep } = useLoad('/sleep');
  const todos = useTodos();
  const measure = useMeasureStatus();
  const { rows } = useHealthRows(14);
  const [flow, setFlow] = useState(null); // 'in' | 'out'
  const [notices, setNotices] = useState(false);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => today.getHours() * 60 + today.getMinutes());
  useEffect(() => { const t = setInterval(() => { const d = new Date(); setNow(d.getHours() * 60 + d.getMinutes()); }, 30000); return () => clearInterval(t); }, []);
  const refresh = () => window.dispatchEvent(new Event('treinos:data'));
  const start = (id) => startWorkout(id).catch((e) => setError(e.message));
  const deload = async (action) => { await api('/training/deload', { method: 'POST', body: { action } }); reloadTraining(); };

  const ready = workouts && schedule && routines && prefs && meds && medLogs && habits && habitLogs && mood && days && sleep && todos.loaded && active !== undefined;
  const who = prefs?.profile?.name;
  const monday = startOfWeek(today);
  const doneKeys = new Set((workouts ?? []).map((w) => dateKey(w.started_at)));
  const planned = Object.fromEntries((schedule ?? []).map((s) => [s.weekday, s]));
  const todayPlan = planned[today.getDay()];
  const routine = todayPlan && (routines ?? []).find((r) => r.id === todayPlan.routine_id);
  const trained = doneKeys.has(todayKey);

  // Medicações e hábitos de hoje
  const activeMeds = (meds ?? []).filter((m) => m.active);
  const logsToday = (medLogs ?? []).filter((l) => l.date === todayKey);
  const doses = activeMeds.filter((m) => !m.as_needed).flatMap((m) => m.times.map((t) => ({ med: m, slot: t, time: fromHhmm(t) ?? 0, label: m.name, taken: logsToday.some((l) => l.medication_id === m.id && l.slot === t) })));
  const dosesDone = doses.filter((d) => d.taken).length;
  const nextDose = doses.filter((d) => !d.taken).sort((a, b) => a.time - b.time)[0];
  const activeHabits = (habits ?? []).filter((h) => h.active);
  const habitsDone = activeHabits.filter((h) => (habitLogs ?? []).some((l) => l.habit_id === h.id && l.date === todayKey)).length;

  // Dia: check-in, checkout e sono
  const dayLog = (days ?? []).find((d) => d.date === todayKey);
  const entry = (mood ?? []).find((m) => m.date === todayKey);
  const night = (sleep ?? []).find((n) => n.date === todayKey);
  const sleepHours = night?.hours ?? entry?.sleep_hours ?? null;
  const weekSleep = (rows ?? []).slice(-7).filter((r) => r.sleep != null);
  const lastSleep = [...(rows ?? [])].reverse().find((r) => r.sleep != null);
  const sleepShown = sleepHours ?? lastSleep?.sleep ?? null;
  const sleepAvg = weekSleep.length >= 3 ? Math.round((weekSleep.reduce((a, r) => a + r.sleep, 0) / weekSleep.length) * 2) / 2 : null;
  const inDone = !!dayLog?.checkin_at;
  const outDone = !!entry;

  // Pendências e agenda
  const plan = prefs?.todo_plan ?? {};
  const blocks = todos.open.filter((t) => plan[t.id]?.date === todayKey).map((t) => ({ id: t.id, text: t.text, start: plan[t.id].start, dur: plan[t.id].dur }));
  const todoTotal = todos.open.length + todos.doneToday.length;

  // O treino de hoje como compromisso com horário (check-in ou padrão dos Ajustes).
  const wBlock = ready ? workoutBlock({ prefs, routine, today: todayKey, trained }) : null;
  const skipped = prefs?.workout_today?.date === todayKey && !!prefs.workout_today.skip;
  const action = ready ? nextAction({
    now, checkoutHour: prefs.checkout_hour ?? 17, active, inDone, outDone, blocks, doses, trained, todos: todos.open, workout: wBlock, skipped,
    plan: routine ? { routine_id: routine.id, name: routine.name, detail: `${routine.exercises.length} exercícios` } : null,
  }) : null;
  const act = async () => {
    try {
      if (action.kind === 'workout-active') window.location.hash = '#/treino';
      else if (action.kind === 'checkin') setFlow('in');
      else if (action.kind === 'checkout') setFlow('out');
      else if (action.kind === 'workout') await start(action.routine_id);
      else if (action.kind === 'block' || action.kind === 'todo') { const t = todos.open.find((x) => x.id === action.id); if (t) await todos.toggle(t); }
      else if (action.kind === 'dose') { for (const d of action.doses) await api('/medication-logs', { method: 'POST', body: { medication_id: d.med.id, date: todayKey, slot: d.slot } }); reloadLogs(); refresh(); }
    } catch (e) { setError(e.message); }
  };

  // Avisos: tudo o que antes ocupava um cartão inteiro na tela inicial.
  const items = [];
  if (training?.cycle) items.push({ key: 'cycle', level: 'info', title: `Semana ${training.cycle.index + 1} de ${training.cycle.total} · ${training.cycle.week.name}`, text: training.cycle.week.note });
  if (training?.deload.due) items.push({ key: 'deload', level: 'warn', title: 'Hora de uma semana de deload', text: `Foram ${training.deload.weeks} semanas de treino desde a última descarga.`, actions: [{ label: 'Fazer deload esta semana', run: () => deload('start') }, { label: 'Adiar uma semana', run: () => deload('snooze') }] });
  if (training?.deload.active && !training.cycle) items.push({ key: 'deload-on', level: 'info', title: 'Semana de deload', text: 'Metade das séries, carga cerca de 10% menor.', actions: [{ label: 'Cancelar o deload', run: () => deload('stop') }] });
  if (measure.due) items.push({ key: 'measure', level: 'info', title: 'Hora de um novo registro de medidas e fotos', text: measure.last == null ? 'Você ainda não fez nenhum registro.' : `O último foi há ${measure.last} dias.`, actions: [{ label: 'Registrar agora', href: '#/saude/medidas/novo' }] });
  if ([0, 1].includes(today.getDay())) items.push({ key: 'week', level: 'info', title: 'Revisão da semana', text: 'Como foi a semana e o que você quer para a próxima.', actions: [{ label: 'Abrir a revisão', href: '#/semana' }] });
  // Itens reservados (libido, segurança) ficam só na aba Saúde: a tela inicial pode ser vista por outras pessoas.
  for (const s of rows ? attentionSignals(rows).filter((x) => !x.private) : []) items.push({ ...s, actions: [{ label: 'Ver em Mente', href: '#/saude' }] });
  for (const m of activeMeds) { const st = stockLeft(m, prefs?.med_stock?.[m.id], medLogs ?? []); if (st?.low) items.push({ key: `stock-${m.id}`, level: st.days <= 2 ? 'alert' : 'warn', title: `${m.name}: estoque para ${st.days} ${st.days === 1 ? 'dia' : 'dias'}`, text: 'Vale providenciar a reposição.', actions: [{ label: 'Ver medicações', href: '#/saude/medicacoes' }] }); }
  const urgent = items.find((n) => n.level === 'alert') ?? items.find((n) => n.level === 'warn') ?? items[0];

  const bar = (done, total) => <span className="tile-bar"><i style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }} /></span>;
  const habitHint = () => {
    const weekly = activeHabits.map((h) => ({ h, st: habitStatus(h.id, habitLogs ?? [], prefs?.habit_goals?.[h.id] ?? 7) })).find((x) => x.st.streak > 1);
    return habitsDone === activeHabits.length ? 'tudo feito hoje' : weekly ? `${weekly.h.name}: ${weekly.st.streak} ${weekly.st.unit === 'dia' ? 'dias' : 'semanas'} seguidos` : `faltam ${activeHabits.length - habitsDone}`;
  };

  return (
    <>
      <header className="page-head">
        <div>
          <p className="eyebrow" data-cap="">{fmtDate(today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1>{who ? `Olá, ${who}` : 'Hoje'}</h1>
        </div>
        <a className="avatar only-mobile" href="#/ajustes" aria-label="Perfil e ajustes">{who ? who.trim()[0].toUpperCase() : <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>}</a>
      </header>
      {error && <p className="error" role="alert">{error}</p>}

      <div className="today">
        <section className="now-card" aria-label="Próxima ação">
          {action ? (
            <>
              <span className="k">{action.label}</span>
              <h2>{action.title}</h2>
              {action.sub && <p>{action.sub}</p>}
              {action.action && <div className="row wrap"><button className="btn primary" onClick={act}>{action.action}</button>{action.kind === 'workout' && <button className="btn ghost" onClick={() => start(null)}>Treino livre</button>}</div>}
              {action.next && <p className="next">{action.next}</p>}
            </>
          ) : <><span className="k">Hoje</span><h2>Carregando…</h2></>}
        </section>

        <div>
          <p className="section-title" style={{ marginTop: 0 }}>Seu dia</p>
          <div className="tiles-grid">
            <a className="tile" href="#/rotinas">
              <span className="t"><span className="tl"><Icon name="treino" size={15} tone="treino" />Treino</span><span aria-hidden="true">›</span></span>
              <b className="truncate">{trained ? 'Feito' : routine ? routine.name.split(/\s*[·—–]\s*/)[0] : 'Dia livre'}</b>
              <span className="s">{trained ? 'treino de hoje concluído' : skipped ? 'hoje sem treino' : routine ? `${wBlock ? `às ${hhmm(wBlock.start)} · ` : ''}${routine.exercises.length} exercícios` : 'nada planejado'}</span>
            </a>
            <a className="tile" href="#/pendencias">
              <span className="t"><span className="tl"><Icon name="pendencias" size={15} tone="rotina" />Pendências</span><span aria-hidden="true">›</span></span>
              <b className="tabnum">{todoTotal ? `${todos.doneToday.length} de ${todoTotal}` : 'Nenhuma'}</b>
              <span className="s">{todos.open[0] ? `próxima: ${todos.open[0].text}` : todos.later.length ? `${todos.later.length} para amanhã` : 'nada em aberto'}</span>
              {todoTotal > 0 && bar(todos.doneToday.length, todoTotal)}
            </a>
            {doses.length > 0 && (
              <a className="tile" href="#/saude/medicacoes">
                <span className="t"><span className="tl"><Icon name="meds" size={15} tone="mente" />Medicações</span><span aria-hidden="true">›</span></span>
                <b className="tabnum">{dosesDone} de {doses.length}</b>
                <span className="s">{nextDose ? `próxima dose às ${nextDose.slot}` : 'todas tomadas hoje'}</span>
                {bar(dosesDone, doses.length)}
              </a>
            )}
            {activeHabits.length > 0 && (
              <a className="tile" href="#/saude/habitos">
                <span className="t"><span className="tl"><Icon name="habitos" size={15} tone="rotina" />Hábitos</span><span aria-hidden="true">›</span></span>
                <b className="tabnum">{habitsDone} de {activeHabits.length}</b>
                <span className="s">{habitHint()}</span>
                {bar(habitsDone, activeHabits.length)}
              </a>
            )}
            <a className="tile" href="#/saude/sono">
              <span className="t"><span className="tl"><Icon name="sono" size={15} tone="mente" />Sono</span><span aria-hidden="true">›</span></span>
              <b className="tabnum">{sleepShown != null ? `${fmtHours(sleepShown)} h` : '—'}</b>
              <span className="s">{sleepHours == null && lastSleep ? `última registrada · ${fmtDate(`${lastSleep.date}T12:00`, { day: '2-digit', month: '2-digit' })}` : sleepHours != null ? (sleepAvg != null ? `média da semana ${fmtHours(sleepAvg)} h` : 'última noite') : 'registre no check-in'}</span>
            </a>
            <a className="tile" href="#/saude">
              <span className="t"><span className="tl"><Icon name="diario" size={15} tone="mente" />Diário</span><span aria-hidden="true">›</span></span>
              <b className="tabnum">{inDone && outDone ? 'Em dia' : inDone ? 'Check-in feito' : 'A fazer'}</b>
              <span className="s">{[inDone ? 'check-in feito' : 'check-in pendente', outDone ? 'checkout feito' : 'checkout à noite'].join(' · ')}</span>
            </a>
            {urgent && (
              <button type="button" className={`tile ${urgent.level === 'info' ? '' : 'warn'}`} onClick={() => setNotices(true)}>
                <span className="t"><span className="tl"><Icon name="aviso" size={15} />Vale observar</span><span aria-hidden="true">›</span></span>
                <b className="tabnum">{items.length} {items.length === 1 ? 'aviso' : 'avisos'}</b>
                <span className="s">{urgent.title}</span>
              </button>
            )}
          </div>
        </div>

        <div>
          <p className="section-title" style={{ marginTop: 0 }}>Semana</p>
          <a className="week-dots" href="#/historico" aria-label="Treinos da semana">
            {WEEK_ORDER.map((dow, i) => {
              const d = addDays(monday, i);
              const done = doneKeys.has(dateKey(d));
              return <span key={dow} className={`${done ? 'done' : planned[dow] ? 'plan' : ''}${dateKey(d) === todayKey ? ' today' : ''}`}>{WEEKDAYS[dow][0]}<i /></span>;
            })}
          </a>
        </div>
      </div>

      {flow && <Checkin flow={flow} onClose={() => { setFlow(null); refresh(); }} />}
      {notices && <Notices items={items} onClose={() => setNotices(false)} />}
    </>
  );
}
