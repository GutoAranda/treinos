import { useEffect, useMemo, useState } from 'react';
import { api, useLoad } from '../api.js';
import { DAY_SIGNALS, LIBIDO, sleepBetween } from '../data/logic.js';
import { addDays, dateKey, fmtHours } from '../util.js';
import { ENERGY } from './Health.jsx';
import { ask } from './Dialog.jsx';
import { HabitsToday, MedsToday } from './Health.jsx';
import { TimeTag, TodoAdd, TodoList, TodoSwipeList, useTodos } from './Todos.jsx';
import Agenda from '../pages/Agenda.jsx';
import { fitBlock, fromHhmm, hhmm } from '../data/plan.js';
import { routineMinutes } from '../data/today.js';
import { syncWorkoutPush } from '../push-sync.js';
import DayArt from './DayArt.jsx';
import Icon from './Icon.jsx';

const MOODS = [
  { v: 3, name: 'Elevação grave' },
  { v: 2, name: 'Elevação moderada' },
  { v: 1, name: 'Elevação leve' },
  { v: 0, name: 'Estável' },
  { v: -1, name: 'Depressão leve' },
  { v: -2, name: 'Depressão moderada' },
  { v: -3, name: 'Depressão grave' },
];
const LEVELS = [
  { value: 0, label: 'Nenhuma' },
  { value: 1, label: 'Leve', hint: 'Perceptível, sem atrapalhar' },
  { value: 2, label: 'Moderada', hint: 'Atrapalhou a rotina' },
  { value: 3, label: 'Grave', hint: 'Impediu a rotina' },
];
export const WAKE = [
  { value: 2, label: 'Muito bem' }, { value: 1, label: 'Bem' }, { value: 0, label: 'Normal' }, { value: -1, label: 'Mal' }, { value: -2, label: 'Péssimo' },
];
export const PRODUCTIVITY = [
  { value: 2, label: 'Muito alta' }, { value: 1, label: 'Alta' }, { value: 0, label: 'Normal' }, { value: -1, label: 'Baixa' }, { value: -2, label: 'Muito baixa' },
];
const labelOf = (options, v) => options.find((o) => o.value === v)?.label.toLowerCase();
const EMPTY = { depression: null, elevation: null, irritability: null, anxiety: null, energy: null, bed_time: '', wake_time: '', sleep_hours: null, alcohol: null, note: '', wake_feeling: null, productivity: null, signals: [], libido: null, libido_risk: false, harm: false };
const noon = (date) => `${date}T12:00`;
export const moodColor = (v) => (v < 0 ? 'var(--down)' : v > 0 ? 'var(--up)' : 'var(--accent)');
export const moodOf = (m) => (m.depression > 0 && m.elevation > 0 ? null : m.elevation - m.depression);
export const moodTitle = (m) => (moodOf(m) === null ? 'Estado misto' : MOODS.find((x) => x.v === moodOf(m)).name);

/** Lista de opções grandes; tocar em uma responde a pergunta. */
function Options({ label, options, value, onPick }) {
  return (
    <div className="opts" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={`opt${value === o.value ? ' on' : ''}`} onClick={() => onPick(o.value)}>
          {o.color && <i style={{ background: o.color }} />}
          <span className="grow"><b>{o.label}</b>{o.hint && <span className="muted small">{o.hint}</span>}</span>
          <span className="opt-mark" aria-hidden="true">{value === o.value ? '✓' : ''}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * Fluxo guiado, uma pergunta por tela, com voltar e avançar.
 * mode 'in': check-in da manhã (sono, como acordou, tarefas de hoje, medicações).
 * mode 'out': checkout da noite (humor e o dia, tarefas para amanhã, medicações e hábitos, anotação).
 * Tocar em uma opção já leva à próxima pergunta. As respostas só são gravadas ao concluir;
 * tarefas, medicações e hábitos valem na hora, como no resto do app.
 */
function Flow({ mode, date, initial, lastSleep, onClose, onSaved }) {
  const morning = mode === 'in';
  const name = morning ? 'check-in' : 'checkout';
  const isToday = date === dateKey(new Date());
  // Checkout de ontem feito de madrugada (até as 6h): ainda é a mesma noite, então as tarefas valem
  // e "amanhã" passa a ser o dia que começou. Refeito mais tarde, o dia já andou: as tarefas ficam de fora,
  // para não misturar o que já foi reagendado durante o dia.
  const lateNight = !morning && date === dateKey(addDays(new Date(), -1)) && new Date().getHours() < 6;
  const dayTasks = isToday || lateNight;
  const nextDay = lateNight ? dateKey(new Date()) : dateKey(addDays(new Date(), 1));
  const [a, setA] = useState(initial ? { ...EMPTY, ...initial, bed_time: initial.bed_time ?? '', wake_time: initial.wake_time ?? '' } : EMPTY);
  const [mixed, setMixed] = useState(!!initial && initial.depression > 0 && initial.elevation > 0);
  // Calculado uma vez, na abertura: o aviso tem de corresponder ao que foi de fato preenchido.
  const [prefilledSleep] = useState(!!initial?.sleepImported);
  const [i, setI] = useState(0);
  const [times, setTimes] = useState(!!(initial?.bed_time || initial?.wake_time));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [closed, setClosed] = useState(false); // salvo: tela de abertura (manhã) ou fechamento (noite) antes de sair
  const [touched, setTouched] = useState(false);
  const todos = useTodos();
  const { data: meds } = useLoad('/medications');
  const { data: habits } = useLoad('/habits');
  // Treino de hoje como compromisso: o check-in define a hora (ou que hoje não há treino).
  const { data: schedule } = useLoad('/schedule');
  const { data: routines } = useLoad('/routines');
  const { data: workouts } = useLoad('/workouts');
  const { data: prefs } = useLoad('/settings');
  const todayRoutine = isToday ? (routines ?? []).find((r) => r.id === (schedule ?? []).find((x) => x.weekday === new Date().getDay())?.routine_id) : null;
  const trainedToday = (workouts ?? []).some((w) => dateKey(w.started_at) === date);
  const askWorkout = morning && !!todayRoutine && !trainedToday && !!prefs;
  const [wk, setWk] = useState(null); // { time: 'HH:MM', remind, skip }
  const saved = prefs?.workout_today?.date === date ? prefs.workout_today : null;
  const workout = wk ?? { time: saved?.start != null ? hhmm(saved.start) : (prefs?.workout_default?.time || '18:00'), remind: saved ? saved.remind ?? null : prefs?.workout_default?.remind ?? null, skip: !!saved?.skip };
  const hasMeds = (meds ?? []).some((m) => m.active);
  const hasHabits = (habits ?? []).some((h) => h.active);
  // A tela de sobras só existe se havia algo aberto quando o checkout começou (não some no meio do caminho).
  const [hadOpen, setHadOpen] = useState(null);
  useEffect(() => { if (todos.loaded && hadOpen === null) setHadOpen(todos.open.length > 0); }, [todos.loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const steps = useMemo(() => (morning ? [
    { key: 'sleep', title: 'Quanto você dormiu?', optional: true },
    { key: 'wake', title: 'Como você acordou?', optional: true },
    ...(askWorkout ? [{ key: 'workout', title: 'A que horas você treina hoje?', hint: `${todayRoutine.name} · cerca de ${routineMinutes(todayRoutine)} min. O treino entra na sua agenda nesse horário.`, optional: true }] : []),
    ...(isToday ? [{ key: 'todos', title: 'O que ficou para hoje', hint: 'O que você anotou ontem à noite. Dá para acrescentar ou descartar.', optional: true }] : []),
    ...(isToday && hasMeds ? [{ key: 'routine', title: 'Medicações de hoje', hint: 'Marque as doses que já tomou.', optional: true }] : []),
  ] : [
    ...(mixed
      ? [{ key: 'depression', title: 'Quanto de depressão você sentiu?', hint: 'Tristeza, falta de energia ou de interesse.' },
        { key: 'elevation', title: 'E quanto de elevação?', hint: 'Euforia, aceleração, energia ou confiança acima do normal.' }]
      : [{ key: 'mood', title: 'Como esteve seu humor?' }]),
    { key: 'irritability', title: 'Sentiu irritabilidade?' },
    { key: 'anxiety', title: 'Sentiu ansiedade?' },
    { key: 'energy', title: 'Como esteve sua energia?', optional: true },
    { key: 'productivity', title: 'Como foi sua produtividade?', optional: true },
    { key: 'alcohol', title: 'Usou álcool ou outras substâncias?', optional: true },
    { key: 'signals', title: 'Algum destes aconteceu hoje?', hint: 'Toque no que valer. Se nada aconteceu, é só continuar.', optional: true },
    { key: 'libido', title: 'Como esteve sua libido?', hint: 'Em relação ao que é habitual para você.', optional: true },
    ...(dayTasks && hadOpen ? [{ key: 'leftover', title: lateNight ? 'O que ficou de ontem?' : 'O que ficou de hoje?', hint: `O que você não mexer vai para ${lateNight ? 'hoje' : 'amanhã'}.`, optional: true }] : []),
    ...(dayTasks ? [{ key: 'tomorrow', title: lateNight ? 'O que fica para hoje?' : 'O que fica para amanhã?', hint: 'A agenda do dia: toque numa tarefa para colocá-la na linha pontilhada, segure para manter o horário de antes, ou adicione uma nova.', optional: true }] : []),
    ...((hasMeds || hasHabits) ? [{ key: 'routine', title: 'Faltou marcar algo?', hint: `Medicações e hábitos ${isToday ? 'de hoje' : 'deste dia'}.`, optional: true }] : []),
    { key: 'note', title: 'Quer anotar algo sobre o dia?', optional: true },
  ]), [morning, mixed, isToday, hasMeds, hasHabits, hadOpen, askWorkout, todayRoutine?.id]);
  const step = steps[Math.min(i, steps.length - 1)];
  const last = i >= steps.length - 1;
  const computed = sleepBetween(a.bed_time, a.wake_time);
  const sleep = a.sleep_hours ?? computed;
  const answered = {
    mood: a.depression !== null && a.elevation !== null, depression: a.depression !== null, elevation: a.elevation !== null,
    sleep: sleep != null, wake: a.wake_feeling !== null, irritability: a.irritability !== null, anxiety: a.anxiety !== null, energy: a.energy !== null,
    productivity: a.productivity !== null, alcohol: a.alcohol !== null, note: !!a.note.trim(),
    signals: a.signals.length > 0 || a.harm, libido: a.libido !== null,
  };

  // Sobras do dia separadas em três grupos: o que foi feito, o que sai da lista e o que (sem mexer) vai para o dia seguinte.
  const [sorted, setSorted] = useState([]); // [{ type: 'done' | 'remove', todo }]
  const swiped = async (type, todo) => {
    try { await (type === 'done' ? todos.toggle(todo) : todos.remove(todo)); setSorted((x) => [...x, { type, todo }]); } catch (x) { setError(x.message); }
  };
  const unsort = async (item) => {
    setSorted((x) => x.filter((y) => y !== item));
    try { await (item.type === 'done' ? todos.toggle({ ...item.todo, done: true }) : todos.restore(item.todo)); } catch (x) { setError(x.message); }
  };
  const next = () => setI((n) => Math.min(n + 1, steps.length - 1));
  const change = (patch) => { setTouched(true); setA((cur) => ({ ...cur, ...patch })); };
  // Responder leva à próxima pergunta depois de um instante, para dar tempo de ver a escolha.
  const pick = (patch) => { change(patch); if (!last) setTimeout(next, 220); };
  const close = async () => { if (closed) { onSaved(); return; } if (!touched || await ask(`Sair sem salvar este ${name}?`)) onClose(); };
  const finish = async () => {
    setBusy(true);
    try {
      if (morning) {
        await api('/checkin', { method: 'POST', body: { date, sleep_hours: sleep, bed_time: a.bed_time, wake_time: a.wake_time, wake_feeling: a.wake_feeling } });
        // Horário do treino de hoje: só quando há treino previsto e a pergunta apareceu.
        if (askWorkout) {
          const start = fromHhmm(workout.time);
          const block = workout.skip || start == null ? { date, skip: true } : { date, ...fitBlock({ start, dur: routineMinutes(todayRoutine) }), remind: workout.remind };
          await api('/settings', { method: 'PUT', body: { workout_today: block } });
          if (!block.skip) syncWorkoutPush(block);
        }
      } else {
        await api('/mood', { method: 'POST', body: { ...a, alcohol: !!a.alcohol, date } });
      }
      setBusy(false); setClosed(true);
    } catch (x) { setError(x.message); setBusy(false); }
  };

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden'; // a página de trás não rola enquanto o fluxo está aberto
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const stepSleep = (delta) => change({ sleep_hours: sleep == null ? Number(lastSleep) : Math.min(24, Math.max(0, Number(sleep) + delta)) });
  const canAdvance = step.optional || answered[step.key];
  const dayLabel = isToday ? 'Hoje' : new Date(noon(date)).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

  if (closed) {
    return (
      <div className="flow-bg">
        <div className={`flow day-end ${morning ? 'is-m' : 'is-n'}`} role="dialog" aria-modal="true" aria-label={morning ? 'Check-in feito' : 'Dia registrado'}>
          <DayArt mode={morning ? 'm' : 'n'} date={date} />
          <div className="de-top"><button type="button" className="icon-btn" onClick={onSaved} aria-label="Fechar"><Icon name="fechar" /></button></div>
          <div className="de-txt"><h1>{morning ? 'Check-in feito.' : 'Dia registrado.'}</h1><p>{morning ? 'Bom dia.' : 'Boa noite.'}</p></div>
          <button type="button" className="btn block de-btn" onClick={onSaved} autoFocus>Fechar</button>
        </div>
      </div>
    );
  }

  return (
    <div className="flow-bg" onClick={close}>
      <div className="flow" role="dialog" aria-modal="true" aria-label={morning ? 'Check-in da manhã' : 'Checkout da noite'} onClick={(e) => e.stopPropagation()}>
        <div className="flow-top">
          <button type="button" className="icon-btn" onClick={() => setI(i - 1)} disabled={i === 0} aria-label="Pergunta anterior"><Icon name="voltar" /></button>
          <div className="flow-bar" role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={i + 1} aria-label={`Pergunta ${i + 1} de ${steps.length}`}>
            {steps.map((s, n) => <i key={s.key} className={n <= i ? 'on' : ''} />)}
          </div>
          <button type="button" className="icon-btn" onClick={close} aria-label={`Fechar ${name}`}><Icon name="fechar" /></button>
        </div>

        <div className="flow-body" key={step.key}>
          <p className="eyebrow"><span data-cap="">{dayLabel}</span> · {morning ? 'check-in' : 'checkout'} · {i + 1} de {steps.length}{step.optional ? ' · opcional' : ''}</p>
          <h1>{step.title}</h1>
          {step.hint && <p className="muted">{step.hint}</p>}

          {step.key === 'mood' && (
            <>
              <Options label="Humor" value={answered.mood ? a.elevation - a.depression : null}
                options={MOODS.map((m) => ({ value: m.v, label: m.name, color: moodColor(m.v) }))}
                onPick={(v) => pick({ depression: Math.max(0, -v), elevation: Math.max(0, v) })} />
              <button type="button" className="disclose" onClick={() => { setMixed(true); change({ depression: null, elevation: null }); }}>Senti depressão e elevação no mesmo dia</button>
            </>
          )}
          {(step.key === 'depression' || step.key === 'elevation') && (
            <>
              <Options label={step.key === 'depression' ? 'Depressão' : 'Elevação'} value={a[step.key]} options={LEVELS} onPick={(v) => pick({ [step.key]: v })} />
              {step.key === 'depression' && <button type="button" className="disclose" onClick={() => { setMixed(false); setI(0); change({ depression: null, elevation: null }); }}>Voltar para a pergunta única de humor</button>}
            </>
          )}
          {step.key === 'irritability' && <Options label="Irritabilidade" value={a.irritability} options={LEVELS} onPick={(v) => pick({ irritability: v })} />}
          {step.key === 'anxiety' && <Options label="Ansiedade" value={a.anxiety} options={LEVELS} onPick={(v) => pick({ anxiety: v })} />}
          {step.key === 'energy' && <Options label="Energia" value={a.energy} options={[...ENERGY].reverse()} onPick={(v) => pick({ energy: v })} />}
          {step.key === 'productivity' && <Options label="Produtividade" value={a.productivity} options={PRODUCTIVITY} onPick={(v) => pick({ productivity: v })} />}
          {step.key === 'wake' && <Options label="Como acordou" value={a.wake_feeling} options={WAKE} onPick={(v) => pick({ wake_feeling: v })} />}
          {step.key === 'alcohol' && <Options label="Álcool ou outras substâncias" value={a.alcohol} options={[{ value: false, label: 'Não' }, { value: true, label: 'Sim' }]} onPick={(v) => pick({ alcohol: v })} />}
          {step.key === 'signals' && (
            <div className="stack">
              <div className="opts" role="group" aria-label="Sinais do dia">
                {DAY_SIGNALS.map((o) => {
                  const on = a.signals.includes(o.key);
                  return (
                    <button key={o.key} type="button" role="checkbox" aria-checked={on} className={`opt${on ? ' on' : ''}`} onClick={() => change({ signals: on ? a.signals.filter((k) => k !== o.key) : [...a.signals, o.key] })}>
                      <span className="grow"><b>{o.label}</b>{o.hint && <span className="muted small">{o.hint}</span>}</span>
                      <span className="opt-mark" aria-hidden="true">{on ? '✓' : ''}</span>
                    </button>
                  );
                })}
              </div>
              <div className="opts" role="group" aria-label="Segurança">
                <button type="button" role="checkbox" aria-checked={a.harm} className={`opt${a.harm ? ' on' : ''}`} onClick={() => change({ harm: !a.harm })}>
                  <span className="grow"><b>Pensamentos de morte ou de se machucar</b><span className="muted small">Fica só no seu registro e no relatório da consulta.</span></span>
                  <span className="opt-mark" aria-hidden="true">{a.harm ? '✓' : ''}</span>
                </button>
              </div>
              {a.harm && (
                <div className="care-note" role="status">
                  <b>Você não precisa passar por isso só.</b>
                  <p>Fale com quem acompanha você ou com alguém de confiança. Se estiver difícil agora: <a href="tel:188">188 (CVV, 24 h, gratuito)</a> ou <a href="tel:192">192 (SAMU)</a>.</p>
                </div>
              )}
            </div>
          )}
          {step.key === 'libido' && (
            <div className="stack">
              <Options label="Libido" value={a.libido} options={[...LIBIDO].reverse()} onPick={(v) => change({ libido: a.libido === v ? null : v })} />
              <div className="opts" role="group" aria-label="Comportamento">
                <button type="button" role="checkbox" aria-checked={a.libido_risk} className={`opt${a.libido_risk ? ' on' : ''}`} onClick={() => change({ libido_risk: !a.libido_risk })}>
                  <span className="grow"><b>Agi por impulso ou me expus a risco</b><span className="muted small">Algo que você não faria em um dia habitual.</span></span>
                  <span className="opt-mark" aria-hidden="true">{a.libido_risk ? '✓' : ''}</span>
                </button>
              </div>
            </div>
          )}
          {step.key === 'sleep' && (
            <div className="stack center" style={{ alignItems: 'center', gap: 20 }}>
              <div className="stepper big" role="group" aria-label="Horas de sono">
                <button type="button" onClick={() => stepSleep(-0.5)} aria-label="Menos meia hora de sono">−</button>
                <output aria-live="polite">{sleep == null ? '— h' : `${fmtHours(sleep)} h`}</output>
                <button type="button" onClick={() => stepSleep(0.5)} aria-label="Mais meia hora de sono">+</button>
              </div>
              {prefilledSleep && <p className="muted small">Preenchido com o sono importado do seu relógio ou celular. Ajuste se precisar.</p>}
              {times ? (
                <div className="row" style={{ width: '100%' }}>
                  <label className="field grow">Deitou<input type="time" value={a.bed_time} onChange={(e) => change({ bed_time: e.target.value, sleep_hours: null })} /></label>
                  <label className="field grow">Acordou<input type="time" value={a.wake_time} onChange={(e) => change({ wake_time: e.target.value, sleep_hours: null })} /></label>
                </div>
              ) : <button type="button" className="disclose" onClick={() => setTimes(true)}>Informar horário de dormir e acordar</button>}
            </div>
          )}
          {step.key === 'workout' && (
            <div className="stack">
              {!workout.skip && (
                <>
                  <label className="field">Horário<input type="time" step={900} value={workout.time} onChange={(e) => { setTouched(true); setWk({ ...workout, time: e.target.value }); }} style={{ fontSize: '1.4rem', fontWeight: 700, textAlign: 'center' }} /></label>
                  <label className="field">Lembrete
                    <select value={workout.remind ?? ''} onChange={(e) => { setTouched(true); setWk({ ...workout, remind: e.target.value === '' ? null : Number(e.target.value) }); if (e.target.value !== '' && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {}); }}>
                      <option value="">Sem lembrete</option><option value={0}>Na hora</option><option value={10}>10 min antes</option><option value={15}>15 min antes</option><option value={30}>30 min antes</option><option value={60}>1 hora antes</option>
                    </select>
                  </label>
                </>
              )}
              <button type="button" className="disclose" onClick={() => { setTouched(true); setWk({ ...workout, skip: !workout.skip }); }}>{workout.skip ? 'Vou treinar hoje, sim' : 'Hoje não vou treinar'}</button>
              {workout.skip && <p className="muted">Sem treino hoje: ele sai da agenda e o app não lembra.</p>}
            </div>
          )}
          {step.key === 'todos' && (
            <>
              {todos.loaded && todos.open.length + todos.doneToday.length === 0 && <p className="empty">Nada pendente para hoje.</p>}
              <TodoList items={[...todos.open, ...todos.doneToday]} onToggle={todos.toggle} onRemove={todos.remove} removeLabel="Descartar" />
              <TodoAdd onAdd={(text) => todos.add(text)} placeholder="Acrescentar para hoje…" />
            </>
          )}
          {step.key === 'leftover' && (() => {
            const when = (t) => (todos.plan[t.id] ? hhmm(todos.plan[t.id].start) : null);
            const dest = lateNight ? 'hoje' : 'amanhã';
            return (
              <div className="stack leftover">
                <section className="lo-box next" aria-label={`Vai para ${dest}`}>
                  <h3 className="lo-h">Vai para {dest} <span className="lo-n">{todos.open.length}</span></h3>
                  <p className="lo-tip">← arraste para tirar · arraste para concluir →</p>
                  <TodoSwipeList items={todos.open} timeOf={when} onDone={(t) => swiped('done', t)} onRemove={(t) => swiped('remove', t)} />
                  {todos.open.length === 0 && <p className="lo-empty">Nada passa para {dest}.</p>}
                </section>
                {['done', 'remove'].map((type) => {
                  const list = sorted.filter((x) => x.type === type);
                  return (
                    <section key={type} className={`lo-box ${type}`} aria-label={type === 'done' ? 'Feito' : 'Sai da lista'}>
                      <h3 className="lo-h">{type === 'done' ? 'Feito' : 'Sai da lista'} <span className="lo-n">{list.length}</span></h3>
                      {list.length === 0 && <p className="lo-empty">{type === 'done' ? 'Toque ✓ no que você fez hoje.' : 'Toque ✕ no que não faz mais sentido.'}</p>}
                      {list.length > 0 && (
                        <ul className="lo-list">
                          {list.map((x) => (
                            <li key={x.todo.id}><span className="lo-mark" aria-hidden="true">{type === 'done' ? '✓' : '✕'}</span><span className="grow">{x.todo.text}</span>
                              {when(x.todo) && <TimeTag at={when(x.todo)} />}
                              <button type="button" className="lo-undo" onClick={() => unsort(x)}>Desfazer</button></li>
                          ))}
                        </ul>
                      )}
                    </section>
                  );
                })}
              </div>
            );
          })()}
          {step.key === 'tomorrow' && (
            <>
              <Agenda embedded initialDate={nextDay} />
            </>
          )}
          {step.key === 'routine' && (
            <div className="stack">
              <MedsToday hideWhenEmpty date={date} />
              {!morning && <HabitsToday hideWhenEmpty date={date} />}
            </div>
          )}
          {step.key === 'note' && (
            <textarea value={a.note} onChange={(e) => change({ note: e.target.value })} maxLength={1000} rows={5}
              aria-label="Anotação do dia" placeholder="Eventos do dia, estresse, mudanças de rotina…" />
          )}
          {error && <p className="error" role="alert">{error}</p>}
        </div>

        <div className="flow-foot">
          {last
            ? <button type="button" className="btn primary block" onClick={finish} disabled={busy || !canAdvance}>{busy ? 'Salvando…' : `Concluir ${name}`}</button>
            : <button type="button" className="btn primary block" onClick={next} disabled={!canAdvance}>{step.optional && !answered[step.key] && !['todos', 'leftover', 'tomorrow', 'routine', 'workout'].includes(step.key) ? 'Pular' : 'Próxima'}</button>}
        </div>
      </div>
    </div>
  );
}

/**
 * Cartão do dia: check-in da manhã e checkout da noite, cada um com seu resumo e seu fluxo guiado.
 * Hoje, o que está na vez (pela hora) aparece em destaque; o outro continua acessível.
 * Com onDate, permite navegar entre dias (usado na aba Saúde).
 */
export default function Checkin({ date: controlled, onDate, onChange, version = 0, flow = null, onClose }) {
  // `version` muda quando outra parte da tela altera os dados (ex.: importação de sono).
  const { data: sleepLogs } = useLoad('/sleep', [version]);
  const { data: days, reload: reloadDays } = useLoad('/days', [version]);
  const { data: extras, reload: reloadExtras } = useLoad('/extras', [version]);
  const { data: prefs } = useLoad('/settings');
  const today = dateKey(new Date());
  const date = controlled ?? today;
  const { data: entries, error, reload } = useLoad('/mood');
  const [open, setOpen] = useState(null); // 'in' | 'out'
  const [expanded, setExpanded] = useState(null); // metade concluída com os detalhes à mostra
  const ready = !!entries && !!days && !!sleepLogs && !!extras;
  const entry = entries?.find((m) => m.date === date);
  const night = sleepLogs?.find((n) => n.date === date);
  const day = days?.find((d) => d.date === date);
  const extra = extras?.find((d) => d.date === date)?.data ?? {};
  const lastSleep = [...(sleepLogs ?? [])].reverse().find((n) => n.date !== date)?.hours ?? [...(entries ?? [])].reverse().find((m) => m.sleep_hours != null && m.date !== date)?.sleep_hours ?? 7;
  const isToday = date === today;
  const evening = new Date().getHours() >= (prefs?.checkout_hour ?? 17);
  const sleepHours = night?.hours ?? entry?.sleep_hours ?? null;
  const inDone = !!day?.checkin_at;
  const outDone = !!entry;
  const v = entry ? moodOf(entry) : null;
  const inFacts = [
    sleepHours != null && `${fmtHours(sleepHours)} h de sono`,
    day?.wake_feeling != null && `acordou ${labelOf(WAKE, day.wake_feeling)}`,
  ].filter(Boolean);
  const outFacts = entry ? [
    entry.irritability > 0 && `irritabilidade ${LEVELS[entry.irritability].label.toLowerCase()}`,
    entry.anxiety > 0 && `ansiedade ${LEVELS[entry.anxiety].label.toLowerCase()}`,
    entry.energy != null && `energia ${ENERGY[entry.energy + 2].label.toLowerCase()}`,
    day?.productivity != null && `produtividade ${labelOf(PRODUCTIVITY, day.productivity)}`,
    entry.alcohol && 'álcool/substâncias',
    ...DAY_SIGNALS.filter((x) => (extra.signals ?? []).includes(x.key)).map((x) => x.short),
    extra.libido != null && extra.libido !== 0 && `libido ${LIBIDO.find((o) => o.value === extra.libido).label.toLowerCase()}`,
  ].filter(Boolean) : [];
  // Destaque de hoje: de manhã o check-in; a partir do fim da tarde, o checkout.
  const focus = !isToday ? null : (evening ? (outDone ? null : 'out') : (inDone ? null : 'in'));
  const initialFor = (mode) => (mode === 'in'
    ? { ...EMPTY, sleep_hours: sleepHours, bed_time: night?.bed_time ?? entry?.bed_time ?? '', wake_time: night?.wake_time ?? entry?.wake_time ?? '', wake_feeling: day?.wake_feeling ?? null, sleepImported: !inDone && !!night && night.source !== 'manual' }
    : (entry ? { ...entry, productivity: day?.productivity ?? null, signals: extra.signals ?? [], libido: extra.libido ?? null, libido_risk: !!extra.libido_risk, harm: !!extra.harm } : null));
  const saved = () => { setOpen(null); reload(); reloadDays(); reloadExtras(); onChange?.(); window.dispatchEvent(new Event('treinos:data')); };

  // Na tela inicial, o checkout só aparece a partir do horário combinado (ou se já foi feito).
  const home = !onDate;
  const showOut = !home || evening || outDone;
  const half = (mode, title, done, facts, lead, hint) => {
    if (done) {
      // Concluído: uma linha só; os detalhes e o "Editar" aparecem ao tocar.
      const isOpen = expanded === mode;
      return (
        <div className={`half done${isOpen ? ' open' : ''}`}>
          <button type="button" className="half-head" aria-expanded={isOpen} onClick={() => setExpanded(isOpen ? null : mode)}>
            <span className="check on" aria-hidden="true">✓</span>
            <b className="grow">{title}</b>
            <span className="muted small">{isOpen ? 'Ocultar' : 'Ver'}</span>
          </button>
          {isOpen && (
            <>
              {lead}
              {facts.length > 0 && <p className="muted small" data-cap="">{facts.join(' · ')}</p>}
              <div><button className="btn sm" onClick={() => setOpen(mode)}>Editar respostas</button></div>
            </>
          )}
        </div>
      );
    }
    return (
      <div className={`half${focus === mode ? ' focus' : ''}`}>
        <b>{title}</b>
        {(focus === mode || !isToday) && <p className="muted small">{hint}</p>}
        <button className={`btn${focus === mode ? ' primary block' : ' sm'}`} onClick={() => setOpen(mode)} disabled={!ready}>
          {mode === 'in' ? 'Fazer check-in' : 'Fazer checkout'}
        </button>
      </div>
    );
  };

  // Só o fluxo, sem o cartão: usado pela tela Hoje, que abre o check-in ou o checkout pelo cartão "agora".
  if (flow) return ready ? <Flow mode={flow} date={date} initial={initialFor(flow)} lastSleep={lastSleep} onClose={onClose} onSaved={() => { saved(); onClose?.(); }} /> : null;

  return (
    <section className="card stack" aria-label="Check-in e checkout do dia">
      <div className="card-title">
        {onDate ? (
          <div className="row" style={{ gap: 2 }}>
            <button className="icon-btn" onClick={() => onDate(dateKey(addDays(new Date(noon(date)), -1)))} aria-label="Dia anterior"><Icon name="voltar" /></button>
            <h2 data-cap="">{isToday ? 'Hoje' : new Date(noon(date)).toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' })}</h2>
            <button className="icon-btn" disabled={isToday} onClick={() => onDate(dateKey(addDays(new Date(noon(date)), 1)))} aria-label="Dia seguinte"><Icon name="avancar" /></button>
          </div>
        ) : <h2>Seu dia</h2>}
      </div>
      {error && <p className="error small" role="alert">{error.message}</p>}
      {!ready && !error && <p className="muted">Carregando…</p>}

      <div className={`halves${focus === 'out' ? ' out-first' : ''}`}>
        {half('in', 'Check-in da manhã', inDone, inFacts, null, 'Como você dormiu e acordou. Leva uns 20 segundos.')}
        {showOut && half('out', 'Checkout da noite', outDone, outFacts, entry && (
          <>
            <div className="row" style={{ gap: 12 }}>
              <i className="mood-chip" style={{ background: v === null ? 'linear-gradient(90deg, var(--down) 50%, var(--up) 50%)' : moodColor(v) }} />
              <div className="mood-label">{moodTitle(entry)}</div>
            </div>
            {entry.note && <p className="small">{entry.note}</p>}
          </>
        ), 'Como foi o dia e o que fica para amanhã. Leva cerca de um minuto.')}
      </div>

      {open && <Flow mode={open} date={date} initial={initialFor(open)} lastSleep={lastSleep} onClose={() => setOpen(null)} onSaved={saved} />}
    </section>
  );
}
