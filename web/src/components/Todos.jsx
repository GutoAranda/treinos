import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, useLoad } from '../api.js';
import { addDays, dateKey } from '../util.js';
import SortList, { moved } from './Reorder.jsx';
import { fitBlock, fromHhmm, hhmm, nextFreeSlot } from '../data/plan.js';
import Icon from './Icon.jsx';
import { DEFAULT_REMIND } from '../data/logic.js';
import { campoDeCusto, fraseDoCusto, lerReais, reais } from '../data/real.js';
import { LINK_REAL, definirCusto, esquecerCusto, useCustos } from '../real.js';

// Tarefas: o que a pessoa tira da cabeça à noite e reencontra no dia seguinte.
// Ficam visíveis até serem resolvidas ou descartadas; as resolvidas somem na virada do dia.

/** Lista viva das tarefas, separada em "para hoje" e "para amanhã", com as ações de alterar. */
export function useTodos() {
  const { data, error } = useLoad('/todos');
  const today = dateKey(new Date());
  const tomorrow = dateKey(addDays(new Date(), 1));
  const { data: prefs } = useLoad('/settings');
  // Ordem escolhida pela pessoa; o que ainda não foi ordenado vai para o fim, na ordem de criação.
  const order = prefs?.todo_order ?? [];
  const rank = (t) => { const i = order.indexOf(t.id); return i < 0 ? order.length : i; };
  const all = [...(data ?? [])].sort((a, b) => rank(a) - rank(b));
  const stars = new Set(prefs?.todo_star ?? []);
  const savePrefs = (patch) => api('/settings', { method: 'PUT', body: patch });
  // Toda tela que mostra tarefas escuta este aviso e se atualiza.
  const changed = () => window.dispatchEvent(new Event('treinos:data'));
  const run = async (fn) => { await fn(); changed(); };
  return {
    loaded: !!data,
    error,
    /** Abertas que já valem hoje (inclui as que sobraram de dias anteriores). */
    open: all.filter((t) => !t.done && t.date <= today),
    doneToday: all.filter((t) => t.done),
    /** Abertas guardadas para depois de hoje. */
    later: all.filter((t) => !t.done && t.date > today),
    /** Cria a tarefa; com `custo` (em reais), o custo planejado vai junto para o Real (ver real.js). */
    add: (text, forTomorrow = false, custo = null) => run(async () => {
      const made = await api('/todos', { method: 'POST', body: { text, date: forTomorrow ? tomorrow : today } });
      if (custo != null && made?.id != null) await definirCusto(made, custo);
    }),
    /** Cria a tarefa numa data qualquer (hoje ou depois). */
    addOn: (text, date) => run(() => api('/todos', { method: 'POST', body: { text, date: date < today ? today : date } })),
    /** Cria (ou leva) uma tarefa para um dia, já com horário na agenda (ou sem, se start for nulo). */
    schedule: (t, date, start) => run(async () => {
      const item = t.id ? t : await api('/todos', { method: 'POST', body: { text: t.text, date } });
      if (t.id && t.date !== date) await api(`/todos/${t.id}`, { method: 'PUT', body: { date } });
      const plan = { ...((await api('/settings')).todo_plan ?? {}) };
      if (start == null) delete plan[item.id]; else plan[item.id] = { date, start, dur: plan[item.id]?.dur ?? 30, remind: plan[item.id]?.remind ?? DEFAULT_REMIND };
      await savePrefs({ todo_plan: plan });
    }),
    /** Leva a tarefa para outra data; o horário na agenda vai junto. */
    moveTo: (t, date) => run(async () => {
      await api(`/todos/${t.id}`, { method: 'PUT', body: { date } });
      const block = prefs?.todo_plan?.[t.id];
      if (block) await savePrefs({ todo_plan: { ...prefs.todo_plan, [t.id]: { ...block, date } } });
    }),
    toggle: (t) => run(() => api(`/todos/${t.id}`, { method: 'PUT', body: { done: !t.done } })),
    remove: (t) => run(async () => { await api(`/todos/${t.id}`, { method: 'DELETE' }); await esquecerCusto(t); }),
    isStar: (t) => stars.has(t.id),
    recurring: prefs?.todo_recurring ?? [],
    plan: prefs?.todo_plan ?? {},
    /** Regra de repetição desta tarefa (a ligação é pelo texto), ou nulo. */
    ruleOf: (t) => (prefs?.todo_recurring ?? []).find((r) => r.text === t.text) ?? null,
    /** Liga, altera ou desliga (rule = null) a repetição de uma tarefa. */
    setRule: (t, rule) => run(() => {
      const list = (prefs?.todo_recurring ?? []).filter((r) => r.text !== t.text);
      // `last` = hoje: a tarefa de hoje já existe, a próxima nasce no próximo dia marcado.
      return savePrefs({ todo_recurring: rule ? [...list, { id: Date.now(), last: today, ...rule, text: t.text }] : list });
    }),
    /** Horário na agenda (ou nulo para tirar). */
    setPlan: (t, block) => run(() => {
      const next = { ...(prefs?.todo_plan ?? {}) };
      if (block) next[t.id] = { date: t.date > today ? t.date : today, remind: DEFAULT_REMIND, ...block }; else delete next[t.id];
      return savePrefs({ todo_plan: next });
    }),
    /** Muda o texto; se a tarefa se repete, a regra acompanha. */
    rename: (t, text) => run(async () => {
      const clean = text.trim().slice(0, 200);
      if (!clean || clean === t.text) return;
      await api(`/todos/${t.id}`, { method: 'PUT', body: { text: clean } });
      if ((prefs?.todo_recurring ?? []).some((r) => r.text === t.text)) await savePrefs({ todo_recurring: prefs.todo_recurring.map((r) => (r.text === t.text ? { ...r, text: clean } : r)) });
    }),
    /** Leva o item da posição `from` para `to` dentro de `list` (a lista que está na tela). */
    move: (list, from, to) => run(() => savePrefs({ todo_order: moved(list, from, to).map((t) => t.id) })),
    /** Prioridade: marca com estrela e leva para o topo; desmarcar só tira a estrela. */
    star: (t, list) => run(() => (stars.has(t.id)
      ? savePrefs({ todo_star: [...stars].filter((id) => id !== t.id) })
      : savePrefs({ todo_star: [...stars, t.id], todo_order: [t.id, ...list.filter((x) => x.id !== t.id).map((x) => x.id)] }))),
    saveRecurring: (next) => run(() => savePrefs({ todo_recurring: next })),
    restore: (t) => run(() => api('/todos', { method: 'POST', body: { text: t.text, date: t.date } })),
  };
}

/**
 * Campo de uma linha para acrescentar uma tarefa; Enter confirma.
 * Com `withCost`, um botão discreto abre o campo opcional "Custo planejado (R$)"; o valor segue em onAdd(text, custo).
 */
export function TodoAdd({ onAdd, placeholder = 'Acrescentar…', autoFocus = false, withCost = false }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [costOpen, setCostOpen] = useState(false);
  const [cost, setCost] = useState('');
  const [costError, setCostError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    const lido = costOpen ? lerReais(cost) : { v: null, erro: '' };
    if (lido.erro) { setCostError(lido.erro); return; }
    try { await onAdd(text, lido.v); setText(''); setError(''); setCost(''); setCostError(''); setCostOpen(false); } catch (x) { setError(x.message); }
  };
  return (
    <form className="todo-add" onSubmit={submit}>
      <input type="text" value={text} onChange={(e) => setText(e.target.value)} maxLength={200} placeholder={placeholder} aria-label="Nova tarefa" autoFocus={autoFocus} enterKeyHint="done" />
      <button className="btn" type="submit" disabled={!text.trim()}>Adicionar</button>
      {withCost && !costOpen && <button type="button" className="cost-open" onClick={() => setCostOpen(true)}>+ Custo planejado</button>}
      {withCost && costOpen && (
        <label className="field cost-field">Custo planejado (R$)
          <input className="cost-input" type="text" inputMode="decimal" autoComplete="off" maxLength={14} placeholder="Opcional" value={cost} autoFocus
            onChange={(e) => { setCost(e.target.value); setCostError(''); }} aria-invalid={costError ? 'true' : undefined} />
          {costError ? <span className="cost-hint error small" role="alert">{costError}</span> : <span className="cost-hint muted small">O Real reserva esse valor na semana da tarefa.</span>}
        </label>
      )}
      {error && <p className="error small" role="alert">{error}</p>}
    </form>
  );
}

/** Itens com caixa de marcar (quando há onToggle) e botão de remover. */
export function TodoList({ items, onToggle, onRemove, removeLabel = 'Remover', costOf = null }) {
  if (!items.length) return null;
  return (
    <ul className="todo-list">
      {items.map((t) => (
        <li key={t.id} className={t.done ? 'done' : ''}>
          {onToggle
            ? (
              <button type="button" className="todo-main" aria-pressed={t.done} onClick={() => onToggle(t)}>
                <span className={`check${t.done ? ' on' : ''}`}>{t.done ? '✓' : ''}</span>
                <span className="grow">{t.text}</span>
                {costOf && <CostTag cost={costOf(t)} />}
              </button>
            )
            : <span className="todo-main"><span className="grow">{t.text}</span></span>}
          {onRemove && !t.done && <button type="button" className="btn sm ghost" onClick={() => onRemove(t)} aria-label={`${removeLabel}: ${t.text}`}>{removeLabel}</button>}
        </li>
      ))}
    </ul>
  );
}

/** Um item que se arrasta: para a direita conclui, para a esquerda elimina. Rolagem vertical segue normal. */
export function SwipeTodo({ todo, at, state = 'next', onDone, onRemove }) {
  const row = useRef(null);
  const fg = useRef(null);
  const g = useRef(null);
  const set = (dx, animate) => {
    if (!fg.current) return;
    fg.current.style.transition = animate ? 'transform 0.2s ease-out' : 'none';
    fg.current.style.transform = dx ? `translateX(${dx}px)` : '';
    row.current.dataset.side = dx > 0 ? 'done' : dx < 0 ? 'remove' : '';
  };
  const reset = () => { g.current = null; set(0, true); row.current?.classList.remove('armed'); };
  const down = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    g.current = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false, dx: 0, width: row.current.offsetWidth };
  };
  const move = (e) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (!s.on) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { g.current = null; return; }
      if (Math.abs(dx) < 14 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      s.on = true;
      try { row.current.setPointerCapture(e.pointerId); } catch { /* ponteiro já encerrado */ }
    }
    if ((dx > 0 && !onDone) || (dx < 0 && !onRemove)) { set(0, false); s.dx = 0; return; }
    s.dx = dx;
    set(dx, false);
    const armed = Math.abs(dx) >= s.width * 0.35;
    if (armed !== row.current.classList.contains('armed')) { row.current.classList.toggle('armed', armed); if (armed) navigator.vibrate?.(8); }
  };
  const up = (e) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    if (!s.on || Math.abs(s.dx) < s.width * 0.35) { reset(); return; }
    g.current = null;
    const right = s.dx > 0;
    set(right ? s.width : -s.width, true); // sai da tela para o lado do gesto
    row.current.classList.add('leaving');
    setTimeout(() => {
      (right ? onDone : onRemove)(todo);
      // A mesma linha muda de cor e de lugar: volta ao normal depois de sair pela lateral.
      row.current?.classList.remove('leaving', 'armed');
      set(0, false);
    }, 220);
  };
  // Sem gesto (teclado ou leitor de tela): as mesmas duas ações pelas teclas.
  const key = (e) => { if (e.key === 'Enter' && onDone) onDone(todo); else if ((e.key === 'Delete' || e.key === 'Backspace') && onRemove) onRemove(todo); };
  return (
    <li ref={row} className="swipe" data-state={state} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={reset}>
      <span className="swipe-bg done" aria-hidden="true">{state === 'next' ? '✓ Feito' : '↩ Volta'}</span>
      <span className="swipe-bg remove" aria-hidden="true">{state === 'next' ? 'Sai ✕' : 'Volta ↩'}</span>
      <div ref={fg} className="swipe-fg" tabIndex={0} onKeyDown={key} aria-label={`${todo.text}. ${{ next: 'Vai para amanhã', done: 'Feito', remove: 'Sai da lista' }[state]}. Arraste para os lados para mudar. No teclado: Enter move para a direita, Delete para a esquerda.`}>
        <span className="grow">{todo.text}</span>
        {at && <TimeTag at={at} />}
      </div>
    </li>
  );
}

/** Sobras do dia: cada item sai por gesto; o que ficar parado vai para amanhã. */
export function TodoSwipeList({ items, timeOf = () => null, onDone, onRemove }) {
  if (!items.length) return null;
  return <ul className="swipe-list">{items.map((t) => <SwipeTodo key={t.id} todo={t} at={timeOf(t)} onDone={onDone} onRemove={onRemove} />)}</ul>;
}

export const TimeIcon = () => <svg className="time-ico" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.3" fill="none" stroke="currentColor" strokeWidth="1.7" /><path d="M8 4.6V8l2.4 1.6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>;

/** Sinal de tarefa com horário (está na agenda): relógio e hora. */
export function TimeTag({ at }) {
  return <span className="time-tag" aria-label={`na agenda às ${at}`}><TimeIcon />{at}</span>;
}

/**
 * Custo planejado no Real para a tarefa (só leitura). Sem custo, não desenha nada: a linha fica como sempre foi.
 * "Não gastei" some da linha (o custo deixou de valer); lançado ou pago ganha a marca de feito.
 */
export function CostTag({ cost }) {
  if (!cost || cost.estado === 'naogastei') return null;
  const ok = cost.estado === 'lancado' || cost.estado === 'pago';
  return <span className={`cost-tag${ok ? ' ok' : ''}`} aria-label={fraseDoCusto(cost)}>{ok && <span aria-hidden="true">✓</span>}{reais(cost.v)}</span>;
}

const DOW = [[1, 'S', 'segunda'], [2, 'T', 'terça'], [3, 'Q', 'quarta'], [4, 'Q', 'quinta'], [5, 'S', 'sexta'], [6, 'S', 'sábado'], [0, 'D', 'domingo']];
const EVERY = [0, 1, 2, 3, 4, 5, 6];
const WORK = [1, 2, 3, 4, 5];
const same = (a, b) => a.length === b.length && [...a].sort().join() === [...b].sort().join();
const repeatKind = (rule) => (!rule ? 'none' : rule.freq === 'biweekly' ? 'biweekly' : rule.freq === 'monthly' ? 'monthly' : same(rule.days ?? [], EVERY) ? 'daily' : same(rule.days ?? [], WORK) ? 'work' : 'custom');
const weekdayOf = (key) => DOW.find(([d]) => d === new Date(`${key}T12:00`).getDay())?.[2] ?? '';
/** Resumo da repetição em palavras, para a linha da tarefa. */
export const repeatLabel = (rule) => (!rule ? '' : rule.freq === 'biweekly' ? `a cada 2 semanas, ${weekdayOf(rule.anchor)}` : rule.freq === 'monthly' ? `todo dia ${rule.day}` : same(rule.days, EVERY) ? 'todo dia' : same(rule.days, WORK) ? 'dias úteis' : DOW.filter(([d]) => rule.days.includes(d)).map(([, , n]) => n.slice(0, 3)).join(', '));
const REMIND = [[null, 'Sem lembrete'], [0, 'Na hora'], [5, '5 min antes'], [10, '10 min antes'], [15, '15 min antes'], [30, '30 min antes']];

/**
 * Campo "Custo planejado (R$)" da folha da tarefa. Opcional; grava ao sair do campo (como o texto da tarefa).
 * Vazio apaga o custo. O valor vale na tela na hora e segue para o Real quando houver conexão (real.js).
 */
function CostField({ todo, cost }) {
  const atual = cost ? campoDeCusto(cost.v) : '';
  const [txt, setTxt] = useState(atual);
  const [erro, setErro] = useState('');
  const visto = useRef(atual);
  // O custo mudou por fora (chegou do Real) e a pessoa não está no meio de uma digitação diferente: o campo acompanha.
  if (visto.current !== atual) { if (txt === visto.current) setTxt(atual); visto.current = atual; }
  const salvar = () => {
    const lido = lerReais(txt);
    if (lido.erro) { setErro(lido.erro); return; }
    setErro('');
    if (lido.v === (cost?.v ?? null)) { setTxt(atual); return; }
    setTxt(campoDeCusto(lido.v));
    definirCusto(todo, lido.v);
  };
  const dica = erro || (!cost ? 'Opcional. O Real reserva esse valor na semana da tarefa.'
    : cost.espera ? `${reais(cost.v)} anotados. Vão para o Real assim que der.`
      : `${reais(cost.v)} reservados no Real para esta tarefa.`);
  return (
    <label className="field cost-field">Custo planejado (R$)
      <input className="cost-input" type="text" inputMode="decimal" autoComplete="off" maxLength={14} placeholder="Opcional" value={txt}
        onChange={(e) => { setTxt(e.target.value); setErro(''); }} onBlur={salvar} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} aria-invalid={erro ? 'true' : undefined} />
      <span className={`cost-hint small ${erro ? 'error' : 'muted'}`} role={erro ? 'alert' : undefined}>{dica}{!erro && cost && !cost.espera && LINK_REAL ? <> <a href={LINK_REAL}>Abrir no Real</a></> : null}</span>
    </label>
  );
}

/**
 * Detalhes de uma tarefa: texto, prioridade, horário e repetição.
 * A repetição é do próprio item: depois de concluída, ela volta sozinha no próximo dia marcado.
 */
export function TodoSheet({ todo, todos, onClose }) {
  const rule = todos.ruleOf(todo);
  const block = todos.plan[todo.id] ?? null;
  const [text, setText] = useState(todo.text);
  const cost = useCustos()(todo);
  const editavel = !todo.done && (!cost || (cost.de === 'plan' && cost.estado === 'planejado'));
  const kind = repeatKind(rule);
  const timed = (patch) => (block ? { start: block.start, dur: block.dur, remind: block.remind ?? null, ...patch } : {});
  const todayKey = dateKey(new Date());
  const setKind = (k) => todos.setRule(todo, k === 'none' ? null
    : k === 'biweekly' ? { freq: 'biweekly', anchor: rule?.anchor ?? todayKey, days: [], ...timed() }
      : k === 'monthly' ? { freq: 'monthly', day: rule?.day ?? new Date().getDate(), days: [], ...timed() }
        : { days: k === 'daily' ? EVERY : k === 'work' ? WORK : (rule?.days?.length ? rule.days : [new Date().getDay()]), ...timed() });
  const keep = () => ({ freq: rule.freq, anchor: rule.anchor, day: rule.day, days: rule.days ?? [] });
  const toggleDay = (d) => { const days = rule.days.includes(d) ? rule.days.filter((x) => x !== d) : [...rule.days, d]; if (days.length) todos.setRule(todo, { ...rule, days }); };
  const setBlock = async (next) => {
    await todos.setPlan(todo, next);
    // Com repetição ligada, o horário passa a valer também para as próximas vezes.
    if (rule) await todos.setRule(todo, { ...keep(), ...(next ? { start: next.start, dur: next.dur, remind: next.remind ?? null } : {}) });
  };
  const askRemind = async (remind) => {
    if (remind != null && 'Notification' in window && Notification.permission === 'default') await Notification.requestPermission().catch(() => {});
    setBlock({ ...block, remind });
  };
  return createPortal(
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" style={{ height: 'auto', maxHeight: '90vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Detalhes de ${todo.text}`}>
        <div className="row between"><h2>Tarefa</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar"><Icon name="fechar" /></button></div>
        <label className="field">O que é
          <input value={text} maxLength={200} onChange={(e) => setText(e.target.value)} onBlur={() => todos.rename(todo, text)} />
        </label>

        {!todo.done && (
          <label className="field">Dia
            <input type="date" min={dateKey(new Date())} value={todo.date < dateKey(new Date()) ? dateKey(new Date()) : todo.date} onChange={(e) => e.target.value && todos.moveTo(todo, e.target.value)} />
          </label>
        )}

        {/* Custo: a pessoa define aqui enquanto está só planejado. Conta do Real, custo já lançado ou "não gastei": só leitura; muda-se por lá. */}
        {editavel
          ? <CostField todo={todo} cost={cost} />
          : cost && (
            <div className="sheet-row">
              <span className="grow"><b className="tabnum">{reais(cost.v)}</b><span className="muted small">{fraseDoCusto(cost)}{LINK_REAL ? '' : ' Para mudar, abra o Real.'}</span></span>
              {LINK_REAL && <a className="btn sm" href={LINK_REAL} aria-label="Abrir o Real na tela Semana">Abrir no Real</a>}
            </div>
          )}

        <div className="sheet-row">
          <span className="grow"><b>Prioridade</b><span className="muted small">Fica no topo da lista.</span></span>
          <button type="button" className={`switch${todos.isStar(todo) ? ' on' : ''}`} role="switch" aria-checked={todos.isStar(todo)} aria-label="Prioridade" onClick={() => todos.star(todo, todos.open)}><i /></button>
        </div>

        {/* Toda agenda é uma tarefa; nem toda tarefa tem agenda. Uma ação leva de uma para a outra. */}
        <div className="sheet-row">
          <span className="grow"><b>{block ? 'Na agenda' : 'Sem horário'}</b><span className="muted small">{block ? `Das ${hhmm(block.start)} às ${hhmm(block.start + block.dur)}, com lembrete${block.remind == null ? ' desligado' : ''}.` : 'Fica só na lista de tarefas.'}</span></span>
          <button type="button" className={`btn sm${block ? ' ghost' : ''}`}
            onClick={() => setBlock(block ? null : { ...fitBlock({ start: nextFreeSlot(Object.values(todos.plan), new Date().getHours() * 60 + new Date().getMinutes()), dur: 30 }), remind: DEFAULT_REMIND })}>
            {block ? 'Tirar horário' : <><TimeIcon />Dar horário</>}
          </button>
        </div>
        {block && (
          <div className="row wrap">
            <label className="field grow">Começa às<input type="time" step={900} value={hhmm(block.start)} onChange={(e) => { const m = fromHhmm(e.target.value); if (m != null) setBlock({ ...block, ...fitBlock({ start: m, dur: block.dur }) }); }} /></label>
            <label className="field grow">Duração
              <select value={block.dur} onChange={(e) => setBlock({ ...block, ...fitBlock({ start: block.start, dur: Number(e.target.value) }) })}>
                {[...new Set([15, 30, 45, 60, 90, 120, 180, block.dur])].sort((a, b) => a - b).map((d) => <option key={d} value={d}>{d < 60 ? `${d} min` : `${Math.floor(d / 60)} h${d % 60 ? ` ${d % 60}` : ''}`}</option>)}
              </select>
            </label>
          </div>
        )}
        {block && (
          <label className="field">Lembrete
            <select value={block.remind ?? ''} onChange={(e) => askRemind(e.target.value === '' ? null : Number(e.target.value))}>
              {REMIND.map(([v, label]) => <option key={label} value={v ?? ''}>{label}</option>)}
            </select>
          </label>
        )}

        <label className="field">Repetir
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="none">Não repetir</option>
            <option value="daily">Todo dia</option>
            <option value="work">Dias úteis (segunda a sexta)</option>
            <option value="custom">Toda semana, nos dias que eu escolher</option>
            <option value="biweekly">A cada 2 semanas</option>
            <option value="monthly">Todo mês</option>
          </select>
        </label>
        {kind === 'custom' && (
          <div className="dow-row" role="group" aria-label="Dias em que se repete">
            {DOW.map(([d, letter, name]) => <button key={d} type="button" className={rule.days.includes(d) ? 'on' : ''} aria-pressed={rule.days.includes(d)} aria-label={name} onClick={() => toggleDay(d)}>{letter}</button>)}
          </div>
        )}
        {kind === 'biweekly' && (
          <label className="field">Começando em
            <input type="date" value={rule.anchor ?? todayKey} onChange={(e) => e.target.value && todos.setRule(todo, { ...keep(), ...timed(), anchor: e.target.value })} />
            <span className="muted small">Repete a cada duas semanas, sempre {weekdayOf(rule.anchor ?? todayKey)}.</span>
          </label>
        )}
        {kind === 'monthly' && (
          <label className="field">Dia do mês
            <select value={rule.day ?? 1} onChange={(e) => todos.setRule(todo, { ...keep(), ...timed(), day: Number(e.target.value) })}>
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>Dia {d}</option>)}
            </select>
            {rule.day > 28 && <span className="muted small">Em meses mais curtos, cai no último dia.</span>}
          </label>
        )}
        {rule && <p className="muted small">Depois de concluída, ela volta sozinha {kind === 'daily' ? 'no dia seguinte' : kind === 'biweekly' ? 'daqui a duas semanas' : kind === 'monthly' ? `no próximo dia ${rule.day}` : 'no próximo dia marcado'}{block ? `, às ${hhmm(block.start)}` : ''}. Se você for deixando de um dia para o outro, ela não se acumula: a nova ocorrência é absorvida pela que já está aberta. Para acompanhar algo ao longo das semanas, com meta e sequência, use Hábitos (aba Saúde).</p>}

        <div className="stack tight">
          <button className="btn primary block" onClick={() => { todos.toggle(todo); onClose(); }}>Concluir</button>
          <button className="btn block ghost danger" onClick={() => { if (rule) todos.setRule(todo, null); todos.remove(todo); onClose(); }}>{rule ? 'Descartar e parar de repetir' : 'Descartar'}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Lista de tarefas de hoje: marcar, ordenar e abrir os detalhes de cada uma. */
export function TodosToday({ page = false }) {
  const todos = useTodos();
  const [openId, setOpenId] = useState(null);
  const costOf = useCustos();
  const total = todos.open.length + todos.doneToday.length;
  const today = dateKey(new Date());
  const editing = [...todos.open, ...todos.later].find((t) => t.id === openId);
  const meta = (t) => {
    const rule = todos.ruleOf(t);
    const block = todos.plan[t.id];
    const day = t.date > today && new Date(`${t.date}T12:00`).toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' });
    return [day, rule && `↻ ${repeatLabel(rule)}`].filter(Boolean).join(' · ');
  };
  // Tarefa com horário mostra o relógio e a hora; sem horário, só o círculo de marcar.
  const at = (t) => { const block = todos.plan[t.id]; return block && block.date === (t.date > today ? t.date : today) ? hhmm(block.start) : null; };
  const row = (t, handle) => (
    <div className={`todo-row${todos.isStar(t) ? ' star' : ''}`}>
      {handle}
      <button type="button" className="todo-check" aria-label={`Concluir: ${t.text}`} onClick={() => todos.toggle(t)}><span className="check" /></button>
      <button type="button" className="todo-open" onClick={() => setOpenId(t.id)} aria-label={`Detalhes de ${t.text}`}>
        <span className="grow">{todos.isStar(t) && <span aria-hidden="true">★ </span>}{t.text}{meta(t) && <span className="muted small tabnum" style={{ display: 'block', fontWeight: 400 }}>{meta(t)}</span>}</span>
        <CostTag cost={costOf(t)} />
        {at(t) && <TimeTag at={at(t)} />}
        <span className="muted" aria-hidden="true">›</span>
      </button>
    </div>
  );
  return (
    <section className={page ? 'stack' : 'card stack tight'} aria-label="Tarefas de hoje">
      <div className={page ? 'card stack tight' : 'stack tight'}>
        <div className="card-title">
          <h2>Para hoje</h2>
          {total > 0 && <span className={`tag tabnum${todos.open.length === 0 ? ' ok' : ''}`}>{todos.doneToday.length}/{total} resolvidas</span>}
        </div>
        {todos.error && <p className="error small" role="alert">{todos.error.message}</p>}
        {todos.loaded && total === 0 && <p className="muted small">Nada pendente. O que você anotar no checkout da noite aparece aqui no dia seguinte.</p>}
        <SortList items={todos.open} keyOf={(t) => t.id} label="tarefa" className="todo-sort" onMove={(from, to) => todos.move(todos.open, from, to)}
          renderItem={(t, i, handle) => row(t, todos.open.length > 1 ? handle : null)} />
        <TodoList items={todos.doneToday} onToggle={todos.toggle} costOf={costOf} />
        <TodoAdd withCost onAdd={(text, custo) => todos.add(text, false, custo)} placeholder="Acrescentar para hoje…" />
        {todos.open.length > 0 && <p className="muted small">Toque em uma tarefa para dar horário, lembrete, prioridade ou fazê-la repetir.</p>}
      </div>
      {todos.later.length > 0 && (
        <div className={page ? 'card stack tight' : 'stack tight'}>
          <div className="card-title"><h2>Para os próximos dias</h2><span className="tag tabnum">{todos.later.length}</span></div>
          <div className="sortlist">{[...todos.later].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).map((t) => <div key={t.id} className="sortitem">{row(t, null)}</div>)}</div>
        </div>
      )}
      {editing && <TodoSheet todo={editing} todos={todos} onClose={() => setOpenId(null)} />}
    </section>
  );
}
