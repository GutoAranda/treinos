import { useState } from 'react';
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
