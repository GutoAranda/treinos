import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, startWorkout, useLoad } from '../api.js';
import { workoutBlock } from '../data/today.js';
import { syncWorkoutPush } from '../push-sync.js';
import { TimeIcon, TodoSheet, repeatLabel, useTodos } from '../components/Todos.jsx';
import { reais } from '../data/real.js';
import { useCustos } from '../real.js';
import Icon from '../components/Icon.jsx';
import { DAY_END, DAY_START, MIN_DUR, SNAP, fitBlock, fromHhmm, hhmm, layoutColumns, planToIcs, snap } from '../data/plan.js';
import { addDays, dateKey, startOfWeek } from '../util.js';
import { DEFAULT_REMIND, occursOn } from '../data/logic.js';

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

/** Agenda do dia: as tarefas em uma linha do tempo. Arraste pela alça para mudar o horário e pela borda de baixo para esticar. */
/** Folha para marcar algo em qualquer dia: o que é, o dia e o horário (lembrete de 10 min por padrão). */
function AddSheet({ date, at, min, onAdd, onClose, timedDefault = true }) {
  const [text, setText] = useState('');
  const [day, setDay] = useState(date);
  const [time, setTime] = useState(hhmm(at));
  const [timed, setTimed] = useState(timedDefault);
  const [dur, setDur] = useState(30);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try { await onAdd({ text, day, at: fromHhmm(time) ?? at, dur, timed }); } finally { setBusy(false); }
  };
  // Fora da área que rola (no checkout, a folha ficava presa dentro dele e pulava com o teclado).
  return createPortal(
    <div className="modal-bg" onClick={onClose}>
      <form className="modal stack" style={{ height: 'auto' }} onClick={(e) => e.stopPropagation()} onSubmit={submit} role="dialog" aria-label="Adicionar à agenda">
        <div className="row between"><h2>Nova tarefa</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar"><Icon name="fechar" /></button></div>
        <label className="field">O que é<input value={text} maxLength={200} placeholder="Ex.: ligar para o banco" onChange={(e) => setText(e.target.value)} autoFocus required /></label>
        <label className="field">Dia<input type="date" min={min} value={day} onChange={(e) => e.target.value && setDay(e.target.value)} /></label>
        <div className="seg add-kind" role="radiogroup" aria-label="Horário">
          <button type="button" role="radio" aria-checked={!timed} className={timed ? '' : 'on'} onClick={() => setTimed(false)}>Sem horário</button>
          <button type="button" role="radio" aria-checked={timed} className={timed ? 'on' : ''} onClick={() => setTimed(true)}><TimeIcon />Na agenda</button>
        </div>
        {timed ? (
          <div className="add-time">
            <label className="field">Começa às<input type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} /></label>
            <label className="field">Duração<select value={dur} onChange={(e) => setDur(Number(e.target.value))}>{DURATIONS.map((d) => <option key={d} value={d}>{fmtDur(d)}</option>)}</select></label>
          </div>
        ) : null}
        <p className="muted small add-note">{timed ? 'Com lembrete 10 minutos antes.' : 'Fica na lista de tarefas, para encaixar depois.'}</p>
        <button className="btn primary block" disabled={busy || !text.trim()}>{busy ? 'Salvando…' : timed ? 'Pôr na agenda' : 'Adicionar tarefa'}</button>
      </form>
    </div>,
    document.body,
  );
}

const keyOf = (d) => dateKey(d);
const atNoon = (key) => new Date(`${key}T12:00`);
const DOW_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

/**
 * Agenda: qualquer dia, por semana ou por mês. No dia escolhido, as tarefas numa linha do tempo:
 * arraste pela alça para mudar o horário e pela borda de baixo para esticar.
 */
export default function Agenda({ embedded = false, initialDate = null }) {
  const todos = useTodos();
  const { data: prefs, reload } = useLoad('/settings');
  // Custo planejado no Real (só leitura): aparece junto do horário. "Não gastei" não aparece.
  const costOf = useCustos();
  const costText = (t) => { const c = t ? costOf(t) : null; return c && c.estado !== 'naogastei' ? reais(c.v) : ''; };
  const todayKey = dateKey(new Date());
  const [date, setDate] = useState(initialDate ?? todayKey);
  const [view, setView] = useState('dia'); // 'dia' | 'mes'
  const [month, setMonth] = useState(() => todayKey.slice(0, 7));
  const [live, setLive] = useState(null); // bloco sendo arrastado: { id, start, dur }
  const [editing, setEditing] = useState(null);
  // Linha guia: fixa no meio da janela; o dia rola por trás dela. É nesse horário que as atividades entram.
  const [guide, setGuide] = useState(null);
  const focus = useRef(null); // ao criar algo, a linha do tempo abre no horário dele
  const [now, setNow] = useState(nowMin());
  const scroller = useRef(null);
  const drag = useRef(null);
  const isToday = date === todayKey;
  const past = date < todayKey;
  useEffect(() => { const t = setInterval(() => setNow(nowMin()), 30000); return () => clearInterval(t); }, []);

  // O treino do dia aparece como um compromisso a mais; hoje ele se arrasta e se estica.
  const { data: schedule } = useLoad('/schedule');
  const { data: routines } = useLoad('/routines');
  const { data: workouts } = useLoad('/workouts');
  const routineOn = (key) => (routines ?? []).find((r) => r.id === (schedule ?? []).find((x) => x.weekday === atNoon(key).getDay())?.routine_id) ?? null;
  const trainedOn = (key) => (workouts ?? []).filter((w) => dateKey(w.started_at) === key);
  const routine = past ? null : routineOn(date);
  const wBlock = prefs && routine && workouts ? workoutBlock({ prefs, routine, today: date, trained: trainedOn(date).length > 0 }) : null;
  const plan = prefs?.todo_plan ?? {};
  // O que foi concluído nos dias que passaram fica gravado: a agenda desses dias mostra como eles aconteceram.
  const { data: history } = useLoad('/todos-history?since=2000-01-01');
  const doneOn = (key) => (history ?? []).filter((t) => t.date === key);
  const rules = prefs?.todo_recurring ?? [];
  // No checkout (embutida), as sobras de hoje também aparecem para serem levadas ao dia seguinte.
  const pool = isToday ? todos.open : past ? [] : [...todos.later.filter((t) => t.date === date), ...(embedded ? todos.open : [])];
  // O que foi concluído hoje continua na agenda, em outra cor: ela mostra como o dia aconteceu.
  const finished = isToday ? todos.doneToday.filter((t) => plan[t.id]?.date === date) : past ? doneOn(date).filter((t) => plan[t.id]?.date === date) : [];
  const pastLoose = past ? doneOn(date).filter((t) => plan[t.id]?.date !== date) : [];
  // Próximas vezes das tarefas que se repetem: ainda não existem, aparecem tracejadas.
  const ghostsOn = (key) => (key <= todayKey ? [] : rules.filter((r) => occursOn(r, key) && !todos.later.some((t) => t.date === key && t.text === r.text)));
  const ghosts = ghostsOn(date);
  const blocks = useMemo(() => [
    ...pool.filter((t) => plan[t.id]?.date === date).map((t) => ({ id: t.id, text: t.text, todo: t, remind: null, ...plan[t.id], ...(live?.id === t.id ? live : {}) })),
    ...finished.map((t) => ({ id: t.id, text: t.text, todo: t, done: true, remind: null, ...plan[t.id] })),
    ...(wBlock ? [{ ...wBlock, text: `Treino: ${wBlock.text}`, todo: null, fixed: !isToday, ...(live?.id === 'treino' ? live : {}) }] : []),
    ...trainedOn(date).map((w) => { const d = new Date(w.started_at); return { id: `feito-${w.id}`, workout: true, done: true, href: `#/historico/${w.id}`, todo: null, text: `Treino: ${w.name}`, remind: null, ...fitBlock({ start: d.getHours() * 60 + d.getMinutes(), dur: Math.max(15, Math.round(w.duration_seconds / 60)) }) }; }),
    ...ghosts.filter((r) => r.start != null).map((r) => ({ id: `rep-${r.id}`, ghost: true, fixed: true, todo: null, text: r.text, remind: r.remind ?? null, ...fitBlock({ start: r.start, dur: r.dur ?? 30 }) })),
  ], [pool, finished.length, history, workouts, plan, date, live, wBlock?.start, wBlock?.dur, wBlock?.remind, ghosts.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const loose = pool.filter((t) => plan[t.id]?.date !== date);
  const looseGhosts = ghosts.filter((r) => r.start == null);
  const columns = useMemo(() => layoutColumns(blocks), [blocks]);

  // Quanto há em cada dia (para os pontos da semana e do mês).
  const countOn = (key) => {
    const own = key === todayKey ? todos.open.length : key < todayKey ? doneOn(key).length : todos.later.filter((t) => t.date === key).length;
    return { todos: own + ghostsOn(key).length, treino: key < todayKey ? trainedOn(key).length > 0 : !!routineOn(key) };
  };

  const savePlan = async (next) => { await api('/settings', { method: 'PUT', body: { todo_plan: next } }); reload(); window.dispatchEvent(new Event('treinos:data')); };
  const setBlock = async (id, patch) => {
    if (id === 'treino') {
      const next = { date: todayKey, start: wBlock.start, dur: wBlock.dur, remind: wBlock.remind, ...patch };
      await api('/settings', { method: 'PUT', body: { workout_today: next } });
      reload(); window.dispatchEvent(new Event('treinos:data')); syncWorkoutPush(next);
      return;
    }
    await savePlan({ ...plan, [id]: { date, remind: DEFAULT_REMIND, ...plan[id], ...patch } });
  };
  const guideAt = guide ?? (isToday ? snap(now) : 8 * 60);
  // Horário que a tarefa tinha antes (por exemplo, a sobra de hoje levada para amanhã).
  const before = (t) => (plan[t.id] && plan[t.id].date !== date ? plan[t.id] : null);
  const place = async (t, keep = false) => {
    if (t.date !== date && date > todayKey) await api(`/todos/${t.id}`, { method: 'PUT', body: { date } });
    const old = keep ? before(t) : null;
    const block = fitBlock(old ? { start: old.start, dur: old.dur ?? 30 } : { start: guideAt, dur: 30 });
    await setBlock(t.id, { date, ...block });
    // Mantido o horário de antes: a linha do tempo vai até lá, para mostrar onde a tarefa ficou.
    if (old && scroller.current) { scroller.current.scrollTop = (block.start - DAY_START) * PX; setGuide(block.start); }
  };
  // Tocar coloca na linha pontilhada; apertar e segurar mantém o horário de antes.
  const press = useRef(null);
  const chipDown = (t) => () => { if (!before(t)) return; press.current = { id: t.id, fired: false, timer: setTimeout(() => { press.current.fired = true; navigator.vibrate?.(12); place(t, true); }, 500) }; };
  const chipUp = () => { if (press.current) clearTimeout(press.current.timer); };
  const chipClick = (t) => () => { if (press.current?.id === t.id && press.current.fired) { press.current = null; return; } press.current = null; place(t); };

  // Abre a agenda já na hora atual (ou às 8h, nos outros dias). Ao trocar de dia, a linha pontilhada
  // fica no mesmo horário em que estava.
  const ready = !!prefs && todos.loaded;
  const opened = useRef(false);
  useEffect(() => {
    if (!ready || !scroller.current) return;
    const keep = opened.current && guide != null ? guide : null;
    opened.current = true;
    const at = fitBlock({ start: focus.current ?? keep ?? (isToday ? now : 8 * 60), dur: 30 }).start;
    focus.current = null;
    scroller.current.scrollTop = (at - DAY_START) * PX; // a grade tem meia janela de folga em cima: rolagem 0 = início do dia sob a linha
    setGuide(at);
  }, [ready, date, view]); // eslint-disable-line react-hooks/exhaustive-deps
  const frame = useRef(0);
  const onScroll = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => { if (scroller.current) setGuide(fitBlock({ start: DAY_START + scroller.current.scrollTop / PX, dur: 30 }).start); });
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  // Limpa da agenda só o que foi descartado (a tarefa não existe mais). As concluídas guardam o horário:
  // a agenda dos dias que passaram mostra quando cada uma aconteceu.
  useEffect(() => {
    if (!ready || !history) return;
    const alive = new Set([...todos.open, ...todos.later, ...todos.doneToday, ...history].map((t) => String(t.id)));
    const stale = Object.keys(plan).filter((id) => !alive.has(id));
    if (stale.length) { const next = { ...plan }; stale.forEach((id) => delete next[id]); savePlan(next); }
  }, [ready, history, todos.open.length, todos.later.length, todos.doneToday.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = (b, mode) => (e) => {
    if (b.fixed || (e.pointerType === 'mouse' && e.button !== 0)) return;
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

  const addNew = async ({ text, day = date, at = guideAt, dur = 30, timed = true }) => {
    const before = new Set([...todos.open, ...todos.later].map((t) => t.id));
    await todos.addOn(text, day);
    const list = await api('/todos');
    const created = list.find((t) => !before.has(t.id) && t.text === text.trim());
    if (created && timed) await savePlan({ ...((await api('/settings')).todo_plan ?? {}), [created.id]: { date: day < todayKey ? todayKey : day, remind: DEFAULT_REMIND, ...fitBlock({ start: at, dur }) } });
  };
  const [adding, setAdding] = useState(false);
  const editingBlock = blocks.find((b) => b.id === editing && b.todo && !b.done);
  const hours = Array.from({ length: (DAY_END - DAY_START) / 60 }, (_, i) => DAY_START / 60 + i);

  // Semana do dia escolhido (de segunda a domingo) e o mês do calendário.
  const weekStart = startOfWeek(atNoon(date));
  const week = Array.from({ length: 7 }, (_, i) => keyOf(addDays(weekStart, i)));
  const go = (key) => { setDate(key); setView('dia'); setMonth(key.slice(0, 7)); };
  const [my, mm] = month.split('-').map(Number);
  const first = new Date(my, mm - 1, 1);
  const lead = (first.getDay() + 6) % 7; // segunda primeiro
  const daysIn = new Date(my, mm, 0).getDate();
  const cells = Array.from({ length: Math.ceil((lead + daysIn) / 7) * 7 }, (_, i) => { const n = i - lead + 1; return n >= 1 && n <= daysIn ? `${month}-${String(n).padStart(2, '0')}` : null; });
  const shiftMonth = (k) => { const d = new Date(my, mm - 1 + k, 1); setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); };
  // Traço de duas partes sob o número: amarelo quando o dia tem tarefas, urucum quando tem treino.
  const dots = (key) => { const c = countOn(key); return <span className="ag-mark" aria-hidden="true"><i className={c.todos > 0 ? 'r' : ''} /><i className={c.treino ? 't' : ''} /></span>; };
  // Próximos 14 dias: tarefas com data, repetições e treinos previstos.
  const upcoming = Array.from({ length: 14 }, (_, i) => keyOf(addDays(new Date(), i + 1))).flatMap((key) => [
    ...todos.later.filter((t) => t.date === key).map((t) => ({ key: `t${t.id}`, date: key, text: t.text, at: plan[t.id]?.date === key ? plan[t.id].start : null, kind: 'rotina', todo: t })),
    ...ghostsOn(key).map((r) => ({ key: `r${r.id}${key}`, date: key, text: r.text, at: r.start ?? null, kind: 'rotina', rep: true })),
    ...(routineOn(key) ? [{ key: `w${key}`, date: key, text: `Treino: ${routineOn(key).name}`, at: null, kind: 'treino' }] : []),
  ]);

  return (
    <div className={`stack agenda-page${embedded ? ' embedded' : ''}`}>
      {!embedded && <header className="row between">
        <div>
          <p className="eyebrow" data-cap="">{atNoon(date).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1>Agenda</h1>
        </div>
        <div className="seg sm" role="group" aria-label="Ver por">
          <button type="button" className={view === 'dia' ? 'on' : ''} aria-pressed={view === 'dia'} onClick={() => setView('dia')}>Dia</button>
          <button type="button" className={view === 'mes' ? 'on' : ''} aria-pressed={view === 'mes'} onClick={() => { setMonth(date.slice(0, 7)); setView('mes'); }}>Mês</button>
        </div>
      </header>}

      {view === 'mes' ? (
        <>
          <section className="card stack tight" aria-label="Calendário do mês">
            <div className="row between">
              <button type="button" className="icon-btn" onClick={() => shiftMonth(-1)} aria-label="Mês anterior">‹</button>
              <h2 className="cap">{first.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</h2>
              <button type="button" className="icon-btn" onClick={() => shiftMonth(1)} aria-label="Próximo mês">›</button>
            </div>
            <div className="ag-month">
              {['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map((d, i) => <span key={i} className="ag-wd">{d}</span>)}
              {cells.map((key, i) => (key
                ? <button key={key} type="button" className={`ag-day${key === todayKey ? ' today' : ''}${key === date ? ' on' : ''}${key < todayKey ? ' past' : ''}`} onClick={() => go(key)} aria-label={atNoon(key).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}><b>{Number(key.slice(8))}</b>{dots(key)}</button>
                : <span key={`x${i}`} />))}
            </div>
            <p className="legend small muted"><i className="lg-rotina" />compromissos e tarefas <i className="lg-corpo" />treino</p>
          </section>
          <section className="card stack tight" aria-label="Próximos dias">
            <h2>Próximos dias</h2>
            {upcoming.length === 0 && <p className="muted small">Nada marcado para as próximas duas semanas.</p>}
            <div className="ag-upcoming">
              {upcoming.map((u) => (
                <button key={u.key} type="button" className="ag-up" onClick={() => go(u.date)}>
                  <span className={`ag-date k-${u.kind}`}><b>{Number(u.date.slice(8))}</b>{DOW_SHORT[atNoon(u.date).getDay()]}</span>
                  <span className="grow"><b>{u.text}</b><span className="muted small">{[u.at != null && hhmm(u.at), u.rep && '↻ repete'].filter(Boolean).join(' · ') || 'sem horário'}</span></span>
                </button>
              ))}
            </div>
          </section>
        </>
      ) : (
      <>
      {!embedded && (
      <nav className="ag-week" aria-label="Semana">
        <button type="button" className="icon-btn" onClick={() => go(keyOf(addDays(atNoon(date), -7)))} aria-label="Semana anterior">‹</button>
        <div className="ag-week-days">
          {week.map((key) => (
            <button key={key} type="button" className={`ag-wday${key === date ? ' on' : ''}${key === todayKey ? ' today' : ''}`} onClick={() => go(key)} aria-pressed={key === date}
              aria-label={atNoon(key).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}>
              <span>{DOW_SHORT[atNoon(key).getDay()]}</span><b>{Number(key.slice(8))}</b>{dots(key)}
            </button>
          ))}
        </div>
        <button type="button" className="icon-btn" onClick={() => go(keyOf(addDays(atNoon(date), 7)))} aria-label="Próxima semana">›</button>
      </nav>
      )}
      {!isToday && !embedded && <div><button type="button" className="btn sm" onClick={() => go(todayKey)}>Voltar para hoje</button></div>}

      {past ? (
        <div className="agenda-past">
          <p className="muted small">{finished.length + pastLoose.length + trainedOn(date).length === 0 ? 'Nada concluído neste dia.' : 'Dia que já passou: o que foi concluído e os treinos feitos.'}</p>
          {pastLoose.length > 0 && (
            <div className="agenda-tray" aria-label="Concluídas sem horário">
              {pastLoose.map((t) => <span key={t.id} className="chip done">✓ {t.text}</span>)}
            </div>
          )}
        </div>
      ) : (embedded || loose.length > 0 || looseGhosts.length > 0) && (
        <section className="ag-part" aria-label="Sem horário">
        <div className="ag-part-h"><h3>Sem horário <span className="tabnum">{loose.length + looseGhosts.length}</span></h3>
          {embedded && <button type="button" className="btn sm" onClick={() => setAdding('untimed')}><Icon name="adicionar" size={16} />Tarefa</button>}</div>
        {loose.length + looseGhosts.length > 0 ? <p className="ag-part-tip">Toque para pôr na linha pontilhada.{loose.some((t) => before(t)) ? ' Segure para manter o horário de antes.' : ''}</p> : <p className="ag-part-tip">Nada sem horário.</p>}
        <div className="agenda-tray">
          {loose.map((t) => (
            <button key={t.id} type="button" className="chip" onClick={chipClick(t)} onPointerDown={chipDown(t)} onPointerUp={chipUp} onPointerLeave={chipUp} onPointerCancel={chipUp} onContextMenu={(e) => e.preventDefault()}
              aria-label={`Colocar às ${hhmm(guideAt)}: ${t.text}${before(t) ? `. Segure para manter às ${hhmm(before(t).start)}` : ''}`}>
              ＋ {t.text}{costText(t) && <span className="chip-was tabnum">{costText(t)}</span>}{before(t) && <span className="chip-was tabnum">{hhmm(before(t).start)}</span>}
            </button>
          ))}
          {looseGhosts.map((r) => <span key={r.id} className="chip ghost">↻ {r.text}</span>)}
        </div>
        </section>
      )}

      {embedded && (
        <div className="ag-part-h"><h3>Na agenda <span className="tabnum">{blocks.filter((b) => !b.ghost).length}</span></h3>
          <button type="button" className="btn sm" onClick={() => setAdding('timed')}><Icon name="adicionar" size={16} />Com horário</button></div>
      )}

      <div className={`agenda-wrap${embedded ? ' embedded' : ''}`}>
      <div className="agenda-guide" aria-hidden="true"><span className="tabnum">{hhmm(guideAt)}</span></div>
      <div className="agenda" ref={scroller} onScroll={onScroll} tabIndex={0} aria-label={`Linha do tempo do dia. Linha guia às ${hhmm(guideAt)}.`}>
        <div className="agenda-grid" style={{ height: (DAY_END - DAY_START) * PX }}>
          {hours.map((h) => <div key={h} className="agenda-hour" style={{ top: (h * 60 - DAY_START) * PX }}><span>{String(h).padStart(2, '0')}:00</span></div>)}
          {isToday && now >= DAY_START && <div className="agenda-now" style={{ top: (now - DAY_START) * PX }} aria-hidden="true" />}
          <div className="agenda-draft" style={{ top: (guideAt - DAY_START) * PX, height: 30 * PX }} aria-hidden="true" />
          {blocks.map((b) => {
            const c = columns.get(b.id) ?? { col: 0, cols: 1 };
            // Estado pela cor: concluída, atrasada (passou e não foi feita), agora ou a fazer.
            const state = b.done ? 'done' : b.ghost ? 'ghost' : isToday && b.start + b.dur <= now ? 'late' : isToday && b.start <= now ? 'now' : 'todo';
            return (
              <div key={b.id} className={`agenda-block${b.workout ? ' workout' : ''}${live?.id === b.id ? ' live' : ''} is-${state}${b.dur <= 30 ? ' tiny' : ''}`}
                style={{ top: (b.start - DAY_START) * PX, height: Math.max(26, b.dur * PX - 2), left: `calc(52px + (100% - 58px) * ${c.col / c.cols})`, width: `calc((100% - 58px) / ${c.cols} - 3px)` }}>
                {b.done ? <span className="agenda-grip" aria-hidden="true">✓</span> : b.fixed ? <span className="agenda-grip" aria-hidden="true">{b.ghost ? '↻' : ''}</span> : <button type="button" className="agenda-grip" onPointerDown={start(b, 'move')} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onKeyDown={keyMove(b)}
                  aria-label={`Mover ${b.text}, ${hhmm(b.start)} a ${hhmm(b.start + b.dur)}. Arraste, ou use as setas; com Shift, muda a duração.`}>
                  <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="5" cy="3" r="1.4" /><circle cx="11" cy="3" r="1.4" /><circle cx="5" cy="8" r="1.4" /><circle cx="11" cy="8" r="1.4" /><circle cx="5" cy="13" r="1.4" /><circle cx="11" cy="13" r="1.4" /></svg>
                </button>}
                <button type="button" className="agenda-body" onClick={() => (b.fixed ? null : b.href ? (window.location.hash = b.href) : b.workout ? startWorkout(b.routine_id) : b.done ? (past ? null : todos.toggle(b.todo)) : setEditing(b.id))} aria-label={b.href ? `Ver ${b.text}` : b.workout ? `Iniciar ${b.text}` : b.done ? `${b.text}, concluída.${past ? '' : ' Tocar para reabrir.'}` : `Ajustar ${b.text}`}>
                  <b>{b.text}</b>
                  <span>{hhmm(b.start)}–{hhmm(b.start + b.dur)}{b.ghost ? ' · ↻ repete' : ''}{b.remind != null ? ' · 🔔' : ''}{costText(b.todo) ? ` · ${costText(b.todo)}` : ''}{b.todo && todos.ruleOf(b.todo) ? ` · ↻ ${repeatLabel(todos.ruleOf(b.todo))}` : ''}{b.done ? ' · feito' : state === 'late' ? ' · atrasada' : b.workout ? ' · toque para iniciar' : ''}</span>
                </button>
                {b.done || b.fixed ? null : b.workout
                  ? <span className="agenda-check" aria-hidden="true"><svg viewBox="0 0 16 16" width="14" height="14"><path d="M4 2.5v11l9-5.5z" fill="currentColor" /></svg></span>
                  : <button type="button" className="agenda-check" onClick={() => todos.toggle(b.todo)} aria-label={`Concluir: ${b.text}`}><span className="check" /></button>}
                {!b.done && !b.fixed && <div className="agenda-resize" onPointerDown={start(b, 'resize')} onPointerMove={move} onPointerUp={end} onPointerCancel={end} role="separator" aria-label={`Esticar ${b.text}`} />}
              </div>
            );
          })}
        </div>
      </div>
      </div>

      {!embedded && (<>
      <ul className="legend agenda-legend" aria-label="Cores da agenda">
        <li><i className="k-todo" />a fazer</li><li><i className="k-now" />agora</li><li><i className="k-late" />atrasada</li><li><i className="k-done" />concluída</li><li><i className="k-ghost" />vai se repetir</li>
      </ul>
      <p className="muted small">Toque em “Adicionar” para marcar algo em qualquer dia. Uma tarefa sem horário aparece no topo: toque nela para colocá-la na linha pontilhada, ou segure para manter o horário que ela tinha. Arraste pela alça para mudar o horário e pela borda de baixo para esticar.</p>
      <div><button className="btn sm" disabled={blocks.length === 0} onClick={() => download(`agenda-${date}.ics`, planToIcs(date, blocks.filter((b) => !b.done && !b.ghost)))}>Levar para o calendário do celular</button></div>
      </>)}
      </>
      )}

      {!past && !embedded && <button type="button" className="fab no-print" onClick={() => setAdding(true)}><Icon name="adicionar" size={18} />Adicionar</button>}
      {adding && <AddSheet date={date} at={guideAt} min={todayKey} timedDefault={adding !== 'untimed'} onClose={() => setAdding(false)} onAdd={async (x) => { await addNew(x); setAdding(false); if (x.timed) focus.current = x.at; if (x.day !== date) go(x.day); else if (x.timed && scroller.current) { const at = fitBlock({ start: x.at, dur: 30 }).start; focus.current = null; scroller.current.scrollTop = (at - DAY_START) * PX; setGuide(at); if (embedded) scroller.current.scrollIntoView({ block: 'center', behavior: 'smooth' }); } }} />}
      {editingBlock && <TodoSheet todo={editingBlock.todo} todos={todos} onClose={() => setEditing(null)} />}
    </div>
  );
}
