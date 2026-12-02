import { useEffect, useState } from 'react';
import { CATEGORIES, LEVELS, MUSCLE_NAMES, imageUrl, useInstructions } from '../library.js';
import Icon from './Icon.jsx';

/** As duas fotos do exercício (início e fim do movimento) alternando; tocar pausa. */
export function ExerciseMedia({ entry, size }) {
  const [frame, setFrame] = useState(0);
  const [paused, setPaused] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  const [failed, setFailed] = useState(false);
  const frames = entry?.frames ?? 0;
  useEffect(() => {
    if (paused || frames < 2) return undefined;
    const t = setInterval(() => setFrame((f) => 1 - f), 900);
    return () => clearInterval(t);
  }, [paused, frames]);
  useEffect(() => { setFailed(false); setFrame(0); }, [entry?.id]);
  if (!entry || frames === 0 || failed) return null;
  return (
    <button type="button" className="media" style={size ? { maxWidth: size } : undefined} onClick={() => setPaused(!paused)}
      aria-label={paused ? 'Retomar a demonstração do movimento' : 'Pausar a demonstração do movimento'}>
      {/* As duas imagens ficam carregadas e só a opacidade troca: sem piscar entre os quadros. */}
      {[0, 1].slice(0, frames).map((n) => (
        <img key={n} src={imageUrl(entry.id, n)} alt={n === 0 ? `Posição inicial de ${entry.name}` : ''} style={{ opacity: frame === n ? 1 : 0 }} loading="lazy" onError={() => setFailed(true)} />
      ))}
      <span className="media-tag">{paused ? '▶ movimento' : frame === 0 ? 'início' : 'fim'}</span>
    </button>
  );
}

export function MuscleTags({ entry }) {
  if (!entry) return null;
  return (
    <div className="row wrap" style={{ gap: 6 }}>
      {entry.primary.map((m) => <span key={m} className="tag ok">{MUSCLE_NAMES[m] ?? m}</span>)}
      {entry.secondary.map((m) => <span key={m} className="tag">{MUSCLE_NAMES[m] ?? m}</span>)}
    </div>
  );
}

/** Ficha do exercício: demonstração, músculos e passo a passo. */
export function ExerciseSheet({ entry }) {
  const steps = useInstructions(entry?.id);
  if (!entry) return null;
  return (
    <div className="stack">
      <ExerciseMedia entry={entry} />
      <div className="stack tight">
        <MuscleTags entry={entry} />
        <p className="muted small">{[CATEGORIES[entry.category], LEVELS[entry.level], entry.secondary.length ? 'músculos principais em verde, secundários em cinza' : null].filter(Boolean).join(' · ')}</p>
      </div>
      {steps === null && <p className="muted small">Carregando o passo a passo…</p>}
      {steps?.length > 0 && (
        <ol className="steps">
          {steps.map((s, i) => <li key={i}>{s}</li>)}
        </ol>
      )}
      <p className="muted small">Fotos e instruções da base aberta free-exercise-db, traduzidas automaticamente. Em caso de dúvida na execução, peça orientação a um profissional.</p>
    </div>
  );
}

/** Ficha em janela, para consultar no meio do treino. */
export function SheetModal({ entry, title, onClose }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Como fazer: ${title}`}>
        <div className="row between"><h2>{title}</h2><button className="icon-btn" onClick={onClose} aria-label="Fechar"><Icon name="fechar" /></button></div>
        <div className="modal-body"><ExerciseSheet entry={entry} /></div>
      </div>
    </div>
  );
}
