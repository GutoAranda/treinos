import { useEffect, useMemo, useRef, useState } from 'react';
import { api, useLoad } from '../api.js';
import { TodoAdd, useTodos } from '../components/Todos.jsx';
import { DAY_END, DAY_START, MIN_DUR, SNAP, fitBlock, fromHhmm, hhmm, layoutColumns, nextFreeSlot, planToIcs, snap } from '../data/plan.js';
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

/** Ajustes de um bloco: horário, duração, lembrete, concluir e tirar da agenda. */
function BlockSheet({ block, onChange, onDone, onUnplan, onClose }) {
  const askPermission = async (remind) => {
    if (remind != null && 'Notification' in window && Notification.permission === 'default') await Notification.requestPermission().catch(() => {});
    onChange({ remind });
  };
  const denied = 'Notification' in window && Notification.permission === 'denied';
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" style={{ height: 'auto' }} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Horário de ${block.text}`}>
        <div className="row between"><h2 style={{ overflowWrap: 'anywhere' }}>{block.text}</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">✕</button></div>
        <div className="row">
          <label className="field grow">Começa às
            <input type="time" step={SNAP * 60} value={hhmm(block.start)} onChange={(e) => { const m = fromHhmm(e.target.value); if (m != null) onChange(fitBlock({ start: m, dur: block.dur })); }} />
          </label>
          <label className="field grow">Duração
            <select value={block.dur} onChange={(e) => onChange(fitBlock({ start: block.start, dur: Number(e.target.value) }))}>
              {[...new Set([...DURATIONS, block.dur])].sort((a, b) => a - b).map((d) => <option key={d} value={d}>{fmtDur(d)}</option>)}
            </select>
          </label>
        </div>
        <label className="field">Lembrete
          <select value={block.remind ?? ''} onChange={(e) => askPermission(e.target.value === '' ? null : Number(e.target.value))}>
            {REMIND.map(([v, label]) => <option key={label} value={v ?? ''}>{label}</option>)}
          </select>
        </label>
        {block.remind != null && <p className="muted small">{denied ? 'As notificações deste site estão bloqueadas no navegador: o aviso só aparece dentro do app.' : 'O aviso aparece com o app aberto ou em segundo plano. Para ser avisado com o app fechado, leve a agenda para o calendário do celular.'}</p>}
        <div className="row wrap">
          <button className="btn primary grow" onClick={onDone}>Concluir</button>
          <button className="btn grow" onClick={onUnplan}>Tirar da agenda</button>
        </div>
      </div>
    </div>
  );
}

/** Agenda do dia: as pendências em uma linha do tempo. Arraste pela alça para mudar o horário e pela borda de baixo para esticar. */
export default function Agenda() {
  const todos = useTodos();
  const { data: prefs, reload } = useLoad('/settings');
  const [tomorrow, setTomorrow] = useState(false);
  const [live, setLive] = useState(null); // bloco sendo arrastado: { id, start, dur }
  const [editing, setEditing] = useState(null);
  const [draftAt, setDraftAt] = useState(null);
  const [now, setNow] = useState(nowMin());
  const scroller = useRef(null);
  const drag = useRef(null);
  const date = dateKey(tomorrow ? addDays(new Date(), 1) : new Date());
  useEffect(() => { const t = setInterval(() => setNow(nowMin()), 30000); return () => clearInterval(t); }, []);

  const plan = prefs?.todo_plan ?? {};
  const pool = tomorrow ? todos.later : todos.open;
  const blocks = useMemo(() => pool.filter((t) => plan[t.id]?.date === date).map((t) => ({ id: t.id, text: t.text, todo: t, remind: null, ...plan[t.id], ...(live?.id === t.id ? live : {}) })), [pool, plan, date, live]);
  const loose = pool.filter((t) => plan[t.id]?.date !== date);
  const columns = useMemo(() => layoutColumns(blocks), [blocks]);

  const savePlan = async (next) => { await api('/settings', { method: 'PUT', body: { todo_plan: next } }); reload(); window.dispatchEvent(new Event('treinos:data')); };
  const setBlock = (id, patch) => savePlan({ ...plan, [id]: { date, remind: null, ...plan[id], ...patch } });
  const unplan = (id) => { const next = { ...plan }; delete next[id]; return savePlan(next); };
  const place = (t, at = null) => setBlock(t.id, { date, ...fitBlock({ start: at ?? nextFreeSlot(blocks, tomorrow ? 8 * 60 : now), dur: 30 }) });

  // Abre a agenda já na hora atual (ou às 8h, para amanhã).
  const ready = !!prefs && todos.loaded;
  useEffect(() => {
    if (ready && scroller.current) scroller.current.scrollTop = Math.max(0, ((tomorrow ? 8 * 60 : now) - DAY_START - 60) * PX);
  }, [ready, tomorrow]); // eslint-disable-line react-hooks/exhaustive-deps

  // Limpa da agenda o que já foi concluído ou descartado.
  useEffect(() => {
    if (!ready) return;
    const alive = new Set([...todos.open, ...todos.later].map((t) => String(t.id)));
    const stale = Object.keys(plan).filter((id) => !alive.has(id));
    if (stale.length) { const next = { ...plan }; stale.forEach((id) => delete next[id]); savePlan(next); }
  }, [ready, todos.open.length, todos.later.length]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const tapEmpty = (e) => {
    if (e.target !== e.currentTarget) return;
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    setDraftAt(fitBlock({ start: Math.floor((y / PX + DAY_START) / 30) * 30, dur: 30 }).start);
  };
  const addNew = async (text) => {
    const before = new Set(pool.map((t) => t.id));
    await todos.add(text, tomorrow);
    const list = await api('/todos');
    const created = list.find((t) => !before.has(t.id) && t.text === text.trim());
    if (created) await savePlan({ ...((await api('/settings')).todo_plan ?? {}), [created.id]: { date, remind: null, ...fitBlock({ start: draftAt ?? nextFreeSlot(blocks, tomorrow ? 8 * 60 : now), dur: 30 }) } });
    setDraftAt(null);
  };
  const editingBlock = blocks.find((b) => b.id === editing);
  const hours = Array.from({ length: (DAY_END - DAY_START) / 60 }, (_, i) => DAY_START / 60 + i);

  return (
    <div className="stack agenda-page">
      <a className="back" href="#/">← Hoje</a>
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

      <section className="card stack tight" aria-label="Sem horário">
        <div className="card-title"><h2>Sem horário</h2>{loose.length > 0 && <span className="tag tabnum">{loose.length}</span>}</div>
        {loose.length === 0 && <p className="muted small">{pool.length ? 'Tudo já tem horário.' : `Nenhuma pendência para ${tomorrow ? 'amanhã' : 'hoje'}. Crie uma abaixo.`}</p>}
        {loose.length > 0 && <p className="muted small">Toque para colocar no próximo horário livre.</p>}
        <div className="agenda-tray">
          {loose.map((t) => <button key={t.id} type="button" className="chip" onClick={() => place(t)} aria-label={`Colocar na agenda: ${t.text}`}>＋ {t.text}</button>)}
        </div>
        <TodoAdd onAdd={addNew} placeholder={draftAt != null ? `Nova atividade às ${hhmm(draftAt)}…` : 'Nova atividade…'} autoFocus={draftAt != null} key={draftAt ?? 'novo'} />
        {draftAt != null && <button type="button" className="disclose" onClick={() => setDraftAt(null)}>Cancelar o horário das {hhmm(draftAt)}</button>}
      </section>

      <div className="agenda" ref={scroller} aria-label="Linha do tempo do dia">
        <div className="agenda-grid" style={{ height: (DAY_END - DAY_START) * PX }} onClick={tapEmpty}>
          {hours.map((h) => <div key={h} className="agenda-hour" style={{ top: (h * 60 - DAY_START) * PX }}><span>{String(h).padStart(2, '0')}:00</span></div>)}
          {!tomorrow && now >= DAY_START && <div className="agenda-now" style={{ top: (now - DAY_START) * PX }} aria-hidden="true" />}
          {draftAt != null && <div className="agenda-draft" style={{ top: (draftAt - DAY_START) * PX, height: 30 * PX }} aria-hidden="true">{hhmm(draftAt)}</div>}
          {blocks.map((b) => {
            const c = columns.get(b.id) ?? { col: 0, cols: 1 };
            const past = !tomorrow && b.start + b.dur <= now;
            return (
              <div key={b.id} className={`agenda-block${live?.id === b.id ? ' live' : ''}${past ? ' past' : ''}${b.dur <= 30 ? ' tiny' : ''}`}
                style={{ top: (b.start - DAY_START) * PX, height: Math.max(26, b.dur * PX - 2), left: `calc(52px + (100% - 58px) * ${c.col / c.cols})`, width: `calc((100% - 58px) / ${c.cols} - 3px)` }}>
                <button type="button" className="agenda-grip" onPointerDown={start(b, 'move')} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onKeyDown={keyMove(b)}
                  aria-label={`Mover ${b.text}, ${hhmm(b.start)} a ${hhmm(b.start + b.dur)}. Arraste, ou use as setas; com Shift, muda a duração.`}>
                  <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="5" cy="3" r="1.4" /><circle cx="11" cy="3" r="1.4" /><circle cx="5" cy="8" r="1.4" /><circle cx="11" cy="8" r="1.4" /><circle cx="5" cy="13" r="1.4" /><circle cx="11" cy="13" r="1.4" /></svg>
                </button>
                <button type="button" className="agenda-body" onClick={() => setEditing(b.id)} aria-label={`Ajustar ${b.text}`}>
                  <b>{b.text}</b>
                  <span>{hhmm(b.start)}–{hhmm(b.start + b.dur)}{b.remind != null ? ' · 🔔' : ''}</span>
                </button>
                <button type="button" className="agenda-check" onClick={() => todos.toggle(b.todo)} aria-label={`Concluir: ${b.text}`}><span className="check" /></button>
                <div className="agenda-resize" onPointerDown={start(b, 'resize')} onPointerMove={move} onPointerUp={end} onPointerCancel={end} role="separator" aria-label={`Esticar ${b.text}`} />
              </div>
            );
          })}
        </div>
      </div>

      <p className="muted small">Arraste pela alça para mudar o horário e pela borda de baixo para esticar. Toque em um espaço vazio para criar uma atividade naquele horário.</p>
      <div><button className="btn sm" disabled={blocks.length === 0} onClick={() => download(`agenda-${date}.ics`, planToIcs(date, blocks))}>Levar para o calendário do celular</button></div>

      {editingBlock && (
        <BlockSheet block={editingBlock} onClose={() => setEditing(null)}
          onChange={(patch) => setBlock(editingBlock.id, patch)}
          onDone={() => { todos.toggle(editingBlock.todo); setEditing(null); }}
          onUnplan={() => { unplan(editingBlock.id); setEditing(null); }} />
      )}
    </div>
  );
}
