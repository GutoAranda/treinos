import { useRef, useState } from 'react';
import { api, useLoad } from '../api.js';
import { addDays, dateKey } from '../util.js';

// Pendências: o que a pessoa tira da cabeça à noite e reencontra no dia seguinte.
// Ficam visíveis até serem resolvidas ou descartadas; as resolvidas somem na virada do dia.

/** Lista viva das pendências, separada em "para hoje" e "para amanhã", com as ações de alterar. */
export function useTodos() {
  const { data, error } = useLoad('/todos');
  const today = dateKey(new Date());
  const tomorrow = dateKey(addDays(new Date(), 1));
  const all = data ?? [];
  // Toda tela que mostra pendências escuta este aviso e se atualiza.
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
    add: (text, forTomorrow = false) => run(() => api('/todos', { method: 'POST', body: { text, date: forTomorrow ? tomorrow : today } })),
    toggle: (t) => run(() => api(`/todos/${t.id}`, { method: 'PUT', body: { done: !t.done } })),
    remove: (t) => run(() => api(`/todos/${t.id}`, { method: 'DELETE' })),
    restore: (t) => run(() => api('/todos', { method: 'POST', body: { text: t.text, date: t.date } })),
  };
}

/** Campo de uma linha para acrescentar uma pendência; Enter confirma. */
export function TodoAdd({ onAdd, placeholder = 'Acrescentar…', autoFocus = false }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    try { await onAdd(text); setText(''); setError(''); } catch (x) { setError(x.message); }
  };
  return (
    <form className="todo-add" onSubmit={submit}>
      <input type="text" value={text} onChange={(e) => setText(e.target.value)} maxLength={200} placeholder={placeholder} aria-label="Nova pendência" autoFocus={autoFocus} enterKeyHint="done" />
      <button className="btn" type="submit" disabled={!text.trim()}>Adicionar</button>
      {error && <p className="error small" role="alert">{error}</p>}
    </form>
  );
}

/** Itens com caixa de marcar (quando há onToggle) e botão de remover. */
export function TodoList({ items, onToggle, onRemove, removeLabel = 'Remover' }) {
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
function SwipeTodo({ todo, onDone, onRemove }) {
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
    setTimeout(() => (right ? onDone(todo) : onRemove(todo)), 220);
  };
  // Sem gesto (teclado ou leitor de tela): as mesmas duas ações pelas teclas.
  const key = (e) => { if (e.key === 'Enter') onDone(todo); else if (e.key === 'Delete' || e.key === 'Backspace') onRemove(todo); };
  return (
    <li ref={row} className="swipe" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={reset}>
      <span className="swipe-bg done" aria-hidden="true">✓ Concluir</span>
      <span className="swipe-bg remove" aria-hidden="true">Eliminar ✕</span>
      <div ref={fg} className="swipe-fg" tabIndex={0} onKeyDown={key} aria-label={`${todo.text}. Arraste para a direita para concluir, para a esquerda para eliminar. No teclado: Enter conclui, Delete elimina.`}>{todo.text}</div>
    </li>
  );
}

/** Sobras do dia: cada item sai por gesto; o que ficar parado vai para amanhã. */
export function TodoSwipeList({ items, onDone, onRemove }) {
  if (!items.length) return null;
  return <ul className="swipe-list">{items.map((t) => <SwipeTodo key={t.id} todo={t} onDone={onDone} onRemove={onRemove} />)}</ul>;
}

/** Cartão da tela inicial: o que ficou para hoje e, depois do checkout, o que já está guardado para amanhã. */
export function TodosToday() {
  const todos = useTodos();
  const total = todos.open.length + todos.doneToday.length;
  return (
    <section className="card stack tight" aria-label="Pendências de hoje">
      <div className="card-title">
        <h2>Para hoje</h2>
        {total > 0 && <span className={`tag tabnum${todos.open.length === 0 ? ' ok' : ''}`}>{todos.doneToday.length}/{total} resolvidas</span>}
      </div>
      {todos.error && <p className="error small" role="alert">{todos.error.message}</p>}
      {todos.loaded && total === 0 && <p className="muted small">Nada pendente. O que você anotar no checkout da noite aparece aqui no dia seguinte.</p>}
      <TodoList items={[...todos.open, ...todos.doneToday]} onToggle={todos.toggle} onRemove={todos.remove} removeLabel="Descartar" />
      <TodoAdd onAdd={(text) => todos.add(text)} placeholder="Acrescentar para hoje…" />
      {todos.later.length > 0 && (
        <>
          <p className="section-title">Guardado para amanhã</p>
          <TodoList items={todos.later} onRemove={todos.remove} />
        </>
      )}
    </section>
  );
}
