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
import DayHex from '../components/DayHex.jsx';
import { dayFaces, greeting } from '../data/dayfaces.js';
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
  const { data: adherence } = useLoad('/training/adherence');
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
  const [flowDate, setFlowDate] = useState(null); // nulo = hoje; ou a data de um checkout pendente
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

  // Tarefas e agenda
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
  for (const s of rows ? attentionSignals(rows).filter((x) => !x.private) : []) items.push({ ...s, actions: [{ label: 'Ver em Saúde', href: '#/saude' }] });
  for (const m of activeMeds) { const st = stockLeft(m, prefs?.med_stock?.[m.id], medLogs ?? []); if (st?.low) items.push({ key: `stock-${m.id}`, level: st.days <= 2 ? 'alert' : 'warn', title: `${m.name}: estoque para ${st.days} ${st.days === 1 ? 'dia' : 'dias'}`, text: 'Vale providenciar a reposição.', actions: [{ label: 'Ver medicações', href: '#/saude/medicacoes' }] }); }
  // Checkout de ontem que ficou sem resposta: lembra até o fim do dia seguinte.
  const yesterday = dateKey(addDays(today, -1));
  if (mood && mood.length > 0 && !mood.some((m) => m.date === yesterday)) items.unshift({ key: 'checkout-ontem', level: 'warn', title: 'Checkout de ontem pendente', text: 'Ainda dá para registrar como foi o dia de ontem e o que fica para hoje.', actions: [{ label: 'Fazer o checkout de ontem', run: () => { setFlowDate(yesterday); setFlow('out'); } }] });
  const urgent = items.find((n) => n.level === 'alert') ?? items.find((n) => n.level === 'warn') ?? items[0];

  // Hexágono do dia: o que foi feito do previsto em cada área.
  const habitDoneOn = (key) => activeHabits.filter((h) => (habitLogs ?? []).some((l) => l.habit_id === h.id && l.date === key)).length;
  const dosesPlanned = activeMeds.filter((m) => !m.as_needed).reduce((n, m) => n + m.times.length, 0);
  const facesOn = (d) => {
    const key = dateKey(d);
    const isToday = key === todayKey;
    const dow = d.getDay();
    const log = (days ?? []).find((x) => x.date === key);
    const moodOn = (mood ?? []).some((m) => m.date === key);
    const dosesOn = isToday ? dosesDone : (medLogs ?? []).filter((l) => l.date === key && activeMeds.some((m) => m.id === l.medication_id && !m.as_needed)).length;
    return dayFaces({
      rotina: isToday ? { done: habitsDone + todos.doneToday.length, total: activeHabits.length + todoTotal } : { done: habitDoneOn(key), total: activeHabits.length },
      mente: { done: (log?.checkin_at ? 1 : 0) + (moodOn ? 1 : 0) + Math.min(dosesOn, dosesPlanned), total: 2 + dosesPlanned },
      corpo: { planned: !!planned[dow] && !(isToday && skipped), trained: doneKeys.has(key) },
    });
  };
  const faces = ready ? facesOn(today) : { rotina: 0, mente: 0, corpo: 0 };
  const weekDays = WEEK_ORDER.map((dow, i) => addDays(monday, i));
  const weekPlanned = Object.keys(planned).length;
  const weekDone = weekDays.filter((d) => doneKeys.has(dateKey(d))).length;
  const tone = { 'workout-active': 'treino', workout: 'treino', checkin: 'mente', checkout: 'mente', dose: 'mente', block: 'rotina', todo: 'rotina' }[action?.kind] ?? 'none';
  const nextBlock = blocks.filter((b) => b.start >= now && !(action?.kind === 'block' && action.id === b.id)).sort((x, y) => x.start - y.start)[0];
  const hour = Math.floor(now / 60);

  return (
    <>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="hoje">
        <div className="hoje-main">
          <header className="hoje-head">
            <div>
              <p className="eyebrow" data-cap="">{fmtDate(today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
              <h1>{greeting(hour)}{who ? `, ${who.trim().split(/\s+/)[0]}` : ''}</h1>
            </div>
            <a href="#/ajustes" className="hoje-hex" aria-label="Perfil e ajustes"><DayHex faces={faces} size={84} /></a>
          </header>

          <section className={`agora tone-${tone}`} aria-label="O que fazer agora">
            {action ? (
              <>
                <span className="k">{action.label}</span>
                <h2>{action.title}</h2>
                {action.sub && <p>{action.sub}</p>}
                {action.action && <div className="row wrap"><button className="btn on-tone" onClick={act}>{action.action}</button>{action.kind === 'workout' && <button className="btn ghost-tone" onClick={() => start(null)}>Outro treino</button>}</div>}
                {action.next && <p className="next">{action.next}</p>}
              </>
            ) : <><span className="k">Agora</span><h2>Carregando…</h2></>}
          </section>

          <section className="card ritual" aria-label="Ritual do dia">
            <div className="row between"><h2>Ritual do dia</h2><span className="muted small tabnum">{(inDone ? 1 : 0) + (outDone ? 1 : 0)} de 2</span></div>
            {[['in', inDone, 'Check-in da manhã', dayLog?.checkin_at ? `Feito às ${new Date(dayLog.checkin_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : 'como você dormiu e acordou', 'Fazer'],
              ['out', outDone, 'Checkout da noite', outDone ? 'Feito' : 'como foi o dia e o que fica para amanhã', hour >= (prefs?.checkout_hour ?? 17) ? 'Fazer' : 'À noite']].map(([k, done, title, sub, btn]) => (
              <div key={k} className="ritual-row">
                <span className={`chk${done ? ' on' : ''}`} aria-hidden="true">{done && <Icon name="concluir" size={16} />}</span>
                <div className="grow"><b>{title}</b><span className="muted small">{sub}</span></div>
                {!done && <button className="btn sm" onClick={() => setFlow(k)}>{btn}</button>}
              </div>
            ))}
          </section>

          <a className="card semana" href="#/historico" aria-label="Sua semana">
            <div className="row between"><h2>Semana</h2><span className="muted small tabnum">{weekDone} de {weekPlanned} treinos</span></div>
            <div className="semana-hexes">
              {weekDays.map((d) => {
                const key = dateKey(d);
                const future = key > todayKey;
                return <span key={key} className={`${key === todayKey ? 'today' : ''}${future ? ' future' : ''}`}><DayHex faces={ready ? (future ? dayFaces({ rotina: { done: 0, total: 1 }, mente: { done: 0, total: 1 }, corpo: { planned: !!planned[d.getDay()], trained: false } }) : facesOn(d)) : { rotina: 0, mente: 0, corpo: 0 }} size={44} label={false} /><em>{WEEKDAYS[d.getDay()].slice(0, 3).toLowerCase()}</em></span>;
              })}
            </div>
            <p className="legend small muted"><span><i className="lg-rotina" />rotina</span><span><i className="lg-mente" />saúde</span><span><i className="lg-corpo" />corpo</span><span><i className="lg-livre" />livre ou descanso</span></p>
          </a>
        </div>

        <div className="areas">
          {urgent && (
            <button type="button" className={`area area-aviso${urgent.level === 'info' ? '' : ' warn'}`} onClick={() => setNotices(true)}>
              <span className="area-name"><i />Vale observar{items.length > 1 && <span className="area-count tabnum">{items.length}</span>}</span>
              <div className="area-stats">
                <span><b className="area-text">{urgent.title}</b><span className="muted small">{items.length > 1 ? `e mais ${items.length - 1} ${items.length === 2 ? 'aviso' : 'avisos'}` : 'toque para ver'}</span></span>
              </div>
            </button>
          )}
          <a className="area area-corpo" href="#/rotinas">
            <span className="area-name"><i />Corpo</span>
            <div className="area-stats">
              <span><b className="tabnum">{weekDone} de {weekPlanned}</b><span className="muted small">treinos na semana</span></span>
              {(() => { const a = adherence?.at(-1)?.score != null ? adherence.at(-1) : adherence?.at(-2); return a?.score != null && <span><b className="tabnum">{a.score}%</b><span className="muted small">{a === adherence.at(-1) ? 'adesão ao plano' : 'adesão, semana passada'}</span></span>; })()}
              <span><b className="truncate">{trained ? 'Feito' : routine && !skipped ? routine.name.split(/\s*[·—–]\s*/)[0] : 'Descanso'}</b><span className="muted small">hoje</span></span>
            </div>
          </a>
          <a className="area area-mente" href="#/saude">
            <span className="area-name"><i />Saúde</span>
            <div className="area-stats">
              <span><b className="tabnum">{sleepShown != null ? `${fmtHours(sleepShown)} h` : '—'}</b><span className="muted small">{sleepHours != null ? 'de sono' : 'último sono'}</span></span>
              {doses.length > 0 && <span><b className="tabnum">{dosesDone} de {doses.length}</b><span className="muted small">{nextDose ? `doses · próxima ${nextDose.slot}` : 'doses em dia'}</span></span>}
            </div>
          </a>
          <a className="area area-rotina" href="#/agenda">
            <span className="area-name"><i />Rotina</span>
            <div className="area-stats">
              {activeHabits.length > 0 && <span><b className="tabnum">{habitsDone} de {activeHabits.length}</b><span className="muted small">hábitos</span></span>}
              <span><b className="tabnum">{todoTotal ? `${todos.doneToday.length} de ${todoTotal}` : 'Nenhuma'}</b><span className="muted small">tarefas</span></span>
              {nextBlock && <span><b className="tabnum">{hhmm(nextBlock.start)}</b><span className="muted small truncate">{nextBlock.text}</span></span>}
            </div>
          </a>
        </div>
      </div>

      {flow && <Checkin flow={flow} date={flowDate ?? undefined} onClose={() => { setFlow(null); setFlowDate(null); refresh(); }} />}
      {notices && <Notices items={items} onClose={() => setNotices(false)} />}
    </>
  );
}
