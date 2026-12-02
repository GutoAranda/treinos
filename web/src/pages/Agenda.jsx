import { useEffect, useMemo, useRef, useState } from 'react';
import { api, startWorkout, useLoad } from '../api.js';
import { workoutBlock } from '../data/today.js';
import { syncWorkoutPush } from '../push-sync.js';
import { TodoAdd, TodoSheet, repeatLabel, useTodos } from '../components/Todos.jsx';
import { DAY_END, DAY_START, MIN_DUR, SNAP, fitBlock, fromHhmm, hhmm, layoutColumns, planToIcs, snap } from '../data/plan.js';
import { addDays, dateKey } from '../util.js';

const PX = 1.2; // pixels por minuto
const REMIND = [[null, 'Sem lembrete'], [0, 'Na hora'], [5, '5 min antes'], [10, '10 min antes'], [15, '15 min antes'], [30, '30 min antes']];
const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];
const fmtDur = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60}` : ''}`);
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };

function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Agenda do dia: as pendências em uma linha do tempo. Arraste pela alça para mudar o horário e pela borda de baixo para esticar. */
export default function Agenda() {
  const todos = useTodos();
  const { data: prefs, reload } = useLoad('/settings');
  const [tomorrow, setTomorrow] = useState(false);
  const [live, setLive] = useState(null); // bloco sendo arrastado: { id, start, dur }
  const [editing, setEditing] = useState(null);
  // Linha guia: fixa no meio da janela; o dia rola por trás dela. É nesse horário que as atividades entram.
  const [guide, setGuide] = useState(null);
  const [now, setNow] = useState(nowMin());
  const scroller = useRef(null);
  const drag = useRef(null);
  const date = dateKey(tomorrow ? addDays(new Date(), 1) : new Date());
  useEffect(() => { const t = setInterval(() => setNow(nowMin()), 30000); return () => clearInterval(t); }, []);

  // O treino de hoje aparece como um compromisso a mais, que também se arrasta e se estica.
  const { data: schedule } = useLoad('/schedule');
  const { data: routines } = useLoad('/routines');
  const { data: workouts } = useLoad('/workouts');
  const todayKey = dateKey(new Date());
  const routine = !tomorrow ? (routines ?? []).find((r) => r.id === (schedule ?? []).find((x) => x.weekday === new Date().getDay())?.routine_id) : null;
  const wBlock = prefs && routine && workouts ? workoutBlock({ prefs, routine, today: todayKey, trained: workouts.some((w) => dateKey(w.started_at) === todayKey) }) : null;
  const plan = prefs?.todo_plan ?? {};
  const pool = tomorrow ? todos.later : todos.open;
  // O que foi concluído hoje continua na agenda, em outra cor: ela mostra como o dia aconteceu.
  const finished = tomorrow ? [] : todos.doneToday.filter((t) => plan[t.id]?.date === date);
  // Treino já feito hoje: aparece no horário em que de fato aconteceu.
  const trainedToday = !tomorrow ? (workouts ?? []).filter((w) => dateKey(w.started_at) === todayKey) : [];
  const blocks = useMemo(() => [
    ...pool.filter((t) => plan[t.id]?.date === date).map((t) => ({ id: t.id, text: t.text, todo: t, remind: null, ...plan[t.id], ...(live?.id === t.id ? live : {}) })),
    ...finished.map((t) => ({ id: t.id, text: t.text, todo: t, done: true, remind: null, ...plan[t.id] })),
    ...(wBlock ? [{ ...wBlock, text: `Treino: ${wBlock.text}`, todo: null, ...(live?.id === 'treino' ? live : {}) }] : []),
    ...trainedToday.map((w) => { const d = new Date(w.started_at); return { id: `feito-${w.id}`, workout: true, done: true, href: `#/historico/${w.id}`, todo: null, text: `Treino: ${w.name}`, remind: null, ...fitBlock({ start: d.getHours() * 60 + d.getMinutes(), dur: Math.max(15, Math.round(w.duration_seconds / 60)) }) }; }),
  ], [pool, finished.length, trainedToday.length, plan, date, live, wBlock?.start, wBlock?.dur, wBlock?.remind]);
  const loose = pool.filter((t) => plan[t.id]?.date !== date);
  const columns = useMemo(() => layoutColumns(blocks), [blocks]);

  const savePlan = async (next) => { await api('/settings', { method: 'PUT', body: { todo_plan: next } }); reload(); window.dispatchEvent(new Event('treinos:data')); };
  const setBlock = async (id, patch) => {
    if (id === 'treino') {
      const next = { date: todayKey, start: wBlock.start, dur: wBlock.dur, remind: wBlock.remind, ...patch };
      await api('/settings', { method: 'PUT', body: { workout_today: next } });
      reload(); window.dispatchEvent(new Event('treinos:data')); syncWorkoutPush(next);
      return;
    }
    await savePlan({ ...plan, [id]: { date, remind: null, ...plan[id], ...patch } });
  };
  const unplan = (id) => { const next = { ...plan }; delete next[id]; return savePlan(next); };
  const guideAt = guide ?? (tomorrow ? 8 * 60 : snap(now));
  const place = (t) => setBlock(t.id, { date, ...fitBlock({ start: guideAt, dur: 30 }) });

  // Abre a agenda já na hora atual (ou às 8h, para amanhã).
  const ready = !!prefs && todos.loaded;
  useEffect(() => {
    if (!ready || !scroller.current) return;
    const at = fitBlock({ start: tomorrow ? 8 * 60 : now, dur: 30 }).start;
    scroller.current.scrollTop = (at - DAY_START) * PX; // a grade tem meia janela de folga em cima: rolagem 0 = início do dia sob a linha
    setGuide(at);
  }, [ready, tomorrow]); // eslint-disable-line react-hooks/exhaustive-deps
  const frame = useRef(0);
  const onScroll = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => { if (scroller.current) setGuide(fitBlock({ start: DAY_START + scroller.current.scrollTop / PX, dur: 30 }).start); });
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  // Limpa da agenda o que já foi concluído ou descartado.
  useEffect(() => {
    if (!ready) return;
    const alive = new Set([...todos.open, ...todos.later, ...todos.doneToday].map((t) => String(t.id)));
    const stale = Object.keys(plan).filter((id) => !alive.has(id));
    if (stale.length) { const next = { ...plan }; stale.forEach((id) => delete next[id]); savePlan(next); }
  }, [ready, todos.open.length, todos.later.length, todos.doneToday.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = (b, mode) => (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    drag.current = { id: b.id, mode, y: e.clientY, scroll: scroller.current.scrollTop, start: b.start, dur: b.dur, moved: false };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ponteiro já encerrado */ }
    navigator.vibrate?.(8);
  };
  const move = (e) => {
    const d = drag.current;
    if (!d) return;
    const delta = (e.clientY - d.y + (scroller.current.scrollTop - d.scroll)) / PX;
    if (Math.abs(delta) > 4) d.moved = true;
    const next = d.mode === 'move' ? fitBlock({ start: d.start + delta, dur: d.dur }) : { start: d.start, dur: Math.max(MIN_DUR, Math.min(snap(d.dur + delta), DAY_END - d.start)) };
    d.last = next; // a posição final vem daqui, não do estado da tela, que pode estar um quadro atrasado
    setLive({ id: d.id, ...next });
    // Arrastando perto das bordas, a linha do tempo rola junto.
    const box = scroller.current.getBoundingClientRect();
    if (e.clientY > box.bottom - 40) scroller.current.scrollTop += 12; else if (e.clientY < box.top + 40) scroller.current.scrollTop -= 12;
  };
  const end = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.last && d.moved) setBlock(d.id, d.last).finally(() => setLive(null)); else setLive(null);
  };
  const keyMove = (b) => (e) => {
    const step = e.key === 'ArrowUp' ? -SNAP : e.key === 'ArrowDown' ? SNAP : 0;
    if (!step) return;
    e.preventDefault();
    setBlock(b.id, e.shiftKey ? { dur: Math.max(MIN_DUR, b.dur + step) } : fitBlock({ start: b.start + step, dur: b.dur }));
  };

  const addNew = async (text) => {
    const before = new Set(pool.map((t) => t.id));
    await todos.add(text, tomorrow);
    const list = await api('/todos');
    const created = list.find((t) => !before.has(t.id) && t.text === text.trim());
    if (created) await savePlan({ ...((await api('/settings')).todo_plan ?? {}), [created.id]: { date, remind: null, ...fitBlock({ start: guideAt, dur: 30 }) } });
  };
  const editingBlock = blocks.find((b) => b.id === editing && b.todo && !b.done);
  const hours = Array.from({ length: (DAY_END - DAY_START) / 60 }, (_, i) => DAY_START / 60 + i);

  return (
    <div className="stack agenda-page">
      <header className="row between">
        <div>
          <p className="eyebrow" data-cap="">{new Date(`${date}T12:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1>Agenda do dia</h1>
        </div>
        <div className="seg sm" role="group" aria-label="Dia">
          <button type="button" className={!tomorrow ? 'on' : ''} aria-pressed={!tomorrow} onClick={() => setTomorrow(false)}>Hoje</button>
          <button type="button" className={tomorrow ? 'on' : ''} aria-pressed={tomorrow} onClick={() => setTomorrow(true)}>Amanhã</button>
        </div>
      </header>

      <details className="card fold" open={loose.length > 0 || pool.length === 0} aria-label="Sem horário">
        <summary><h2>Sem horário</h2><span className="muted small">{loose.length ? `${loose.length} para encaixar` : 'nova atividade'}</span></summary>
        <div className="stack tight" style={{ marginTop: 12 }}>
        {loose.length === 0 && <p className="muted small">{pool.length ? 'Tudo já tem horário.' : `Nenhuma pendência para ${tomorrow ? 'amanhã' : 'hoje'}. Crie uma abaixo.`}</p>}
        {loose.length > 0 && <p className="muted small">Toque para colocar às <b className="tabnum">{hhmm(guideAt)}</b>, o horário da linha pontilhada.</p>}
        <div className="agenda-tray">
          {loose.map((t) => <button key={t.id} type="button" className="chip" onClick={() => place(t)} aria-label={`Colocar na agenda: ${t.text}`}>＋ {t.text}</button>)}
        </div>
        <TodoAdd onAdd={addNew} placeholder={`Nova atividade às ${hhmm(guideAt)}…`} />
        </div>
      </details>

      <div className="agenda-wrap">
      <div className="agenda-guide" aria-hidden="true"><span className="tabnum">{hhmm(guideAt)}</span></div>
      <div className="agenda" ref={scroller} onScroll={onScroll} tabIndex={0} aria-label={`Linha do tempo do dia. Linha guia às ${hhmm(guideAt)}.`}>
        <div className="agenda-grid" style={{ height: (DAY_END - DAY_START) * PX }}>
          {hours.map((h) => <div key={h} className="agenda-hour" style={{ top: (h * 60 - DAY_START) * PX }}><span>{String(h).padStart(2, '0')}:00</span></div>)}
          {!tomorrow && now >= DAY_START && <div className="agenda-now" style={{ top: (now - DAY_START) * PX }} aria-hidden="true" />}
          <div className="agenda-draft" style={{ top: (guideAt - DAY_START) * PX, height: 30 * PX }} aria-hidden="true" />
          {blocks.map((b) => {
            const c = columns.get(b.id) ?? { col: 0, cols: 1 };
            // Estado pela cor: concluída, atrasada (passou e não foi feita), agora ou a fazer.
            const state = b.done ? 'done' : !tomorrow && b.start + b.dur <= now ? 'late' : !tomorrow && b.start <= now ? 'now' : 'todo';
            return (
              <div key={b.id} className={`agenda-block${b.workout ? ' workout' : ''}${live?.id === b.id ? ' live' : ''} is-${state}${b.dur <= 30 ? ' tiny' : ''}`}
                style={{ top: (b.start - DAY_START) * PX, height: Math.max(26, b.dur * PX - 2), left: `calc(52px + (100% - 58px) * ${c.col / c.cols})`, width: `calc((100% - 58px) / ${c.cols} - 3px)` }}>
                {b.done ? <span className="agenda-grip" aria-hidden="true">✓</span> : <button type="button" className="agenda-grip" onPointerDown={start(b, 'move')} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onKeyDown={keyMove(b)}
                  aria-label={`Mover ${b.text}, ${hhmm(b.start)} a ${hhmm(b.start + b.dur)}. Arraste, ou use as setas; com Shift, muda a duração.`}>
                  <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="5" cy="3" r="1.4" /><circle cx="11" cy="3" r="1.4" /><circle cx="5" cy="8" r="1.4" /><circle cx="11" cy="8" r="1.4" /><circle cx="5" cy="13" r="1.4" /><circle cx="11" cy="13" r="1.4" /></svg>
                </button>}
                <button type="button" className="agenda-body" onClick={() => (b.href ? (window.location.hash = b.href) : b.workout ? startWorkout(b.routine_id) : b.done ? todos.toggle(b.todo) : setEditing(b.id))} aria-label={b.href ? `Ver ${b.text}` : b.workout ? `Iniciar ${b.text}` : b.done ? `${b.text}, concluída. Tocar para reabrir.` : `Ajustar ${b.text}`}>
                  <b>{b.text}</b>
                  <span>{hhmm(b.start)}–{hhmm(b.start + b.dur)}{b.remind != null ? ' · 🔔' : ''}{b.todo && todos.ruleOf(b.todo) ? ` · ↻ ${repeatLabel(todos.ruleOf(b.todo))}` : ''}{b.done ? ' · feito' : state === 'late' ? ' · atrasada' : b.workout ? ' · toque para iniciar' : ''}</span>
                </button>
                {b.done ? null : b.workout
                  ? <span className="agenda-check" aria-hidden="true"><svg viewBox="0 0 16 16" width="14" height="14"><path d="M4 2.5v11l9-5.5z" fill="currentColor" /></svg></span>
                  : <button type="button" className="agenda-check" onClick={() => todos.toggle(b.todo)} aria-label={`Concluir: ${b.text}`}><span className="check" /></button>}
                {!b.done && <div className="agenda-resize" onPointerDown={start(b, 'resize')} onPointerMove={move} onPointerUp={end} onPointerCancel={end} role="separator" aria-label={`Esticar ${b.text}`} />}
              </div>
            );
          })}
        </div>
      </div>
      </div>

      <ul className="legend agenda-legend" aria-label="Cores da agenda">
        <li><i className="k-todo" />a fazer</li><li><i className="k-now" />agora</li><li><i className="k-late" />atrasada</li><li><i className="k-done" />concluída</li>
      </ul>
      <p className="muted small">Role o dia até o horário ficar na linha pontilhada e toque numa pendência (ou escreva uma nova) para colocá-la ali. Depois, arraste pela alça para mudar o horário e pela borda de baixo para esticar.</p>
      <div><button className="btn sm" disabled={blocks.length === 0} onClick={() => download(`agenda-${date}.ics`, planToIcs(date, blocks.filter((b) => !b.done)))}>Levar para o calendário do celular</button></div>

      {editingBlock && <TodoSheet todo={editingBlock.todo} todos={todos} onClose={() => setEditing(null)} />}
    </div>
  );
}
