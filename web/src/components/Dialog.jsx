import { useEffect, useState } from 'react';

// Confirmação própria do app, no lugar da caixa do navegador.
// Uso: if (!await ask('Excluir este treino?')) return;
let open = null;
const DANGER = /^(Excluir|Descartar|Remover|Sair)/;

/** Pergunta e devolve true/false. O botão fica vermelho e com o verbo da ação quando ela é destrutiva. */
export function ask(message, { ok, cancel = 'Cancelar', danger } = {}) {
  const verb = message.match(DANGER)?.[1];
  return new Promise((resolve) => {
    if (!open) { resolve(window.confirm(message)); return; } // sem a tela montada (não deve acontecer)
    open({ message, ok: ok ?? verb ?? 'Confirmar', cancel, danger: danger ?? !!verb, resolve });
  });
}

export function ConfirmHost() {
  const [q, setQ] = useState(null);
  useEffect(() => { open = setQ; return () => { open = null; }; }, []);
  useEffect(() => {
    if (!q) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); answer(false); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });
  if (!q) return null;
  const answer = (value) => { q.resolve(value); setQ(null); };
  const [title, ...rest] = q.message.split(/(?<=[?.!])\s+/);
  return (
    <div className="confirm-bg" onClick={() => answer(false)}>
      <div className="confirm" role="alertdialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <h2>{title}</h2>
        {rest.length > 0 && <p className="muted">{rest.join(' ')}</p>}
        <div className="row" style={{ marginTop: 8 }}>
          <button className="btn grow" onClick={() => answer(false)} autoFocus>{q.cancel}</button>
          <button className={`btn grow ${q.danger ? 'solid-danger' : 'primary'}`} onClick={() => answer(true)}>{q.ok}</button>
        </div>
      </div>
    </div>
  );
}

/** Esqueleto de carregamento. */
export function Loading({ lines = 3 }) {
  return (
    <div className="stack" role="status" aria-label="Carregando">
      {Array.from({ length: lines }, (_, i) => <div key={i} className="skeleton" style={{ height: i === 0 ? 34 : 96, width: i === 0 ? '45%' : '100%' }} />)}
    </div>
  );
}
