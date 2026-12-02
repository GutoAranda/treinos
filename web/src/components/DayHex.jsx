import { LIVRE } from '../data/dayfaces.js';

// Hexágono em pé, centro (50, 50): faces de cima à esquerda (rotina), de cima à direita (mente) e de baixo (corpo).
const V = [0, 1, 2, 3, 4, 5].map((k) => { const a = ((-90 + 60 * k) * Math.PI) / 180; return [50 + 46 * Math.cos(a), 50 + 46 * Math.sin(a)]; });
const face = (i) => `M50 50L${V[i].join(' ')}L${V[(i + 1) % 6].join(' ')}L${V[(i + 2) % 6].join(' ')}Z`;
const FACES = [['rotina', 4, 'var(--rotina)', 'var(--rotina-soft)'], ['mente', 0, 'var(--mente)', 'var(--mente-soft)'], ['corpo', 2, 'var(--treino)', 'var(--treino-soft)']];
const NAME = { rotina: 'rotina', mente: 'mente', corpo: 'corpo' };
const pct = (v) => (v === LIVRE ? 'livre' : `${Math.round(v * 100)}%`);

/** O dia como o símbolo da marca: cada face se preenche conforme a área avança. */
export default function DayHex({ faces, size = 88, label = true }) {
  const desc = FACES.map(([k]) => `${NAME[k]} ${pct(faces[k])}`).join(', ');
  return (
    <svg className="dayhex" viewBox="0 0 100 100" width={size} height={size} role={label ? 'img' : undefined} aria-label={label ? `Seu dia: ${desc}` : undefined} aria-hidden={label ? undefined : 'true'}>
      {FACES.map(([k, i, col, soft]) => {
        const v = faces[k];
        if (v === LIVRE) return <path key={k} d={face(i)} fill={soft} />;
        return (
          <g key={k}>
            <path d={face(i)} className="dayhex-empty" />
            {/* A parte feita cresce a partir do centro, com área proporcional ao progresso. */}
            {v > 0 && <path d={face(i)} fill={col} transform={`translate(50 50) scale(${Math.sqrt(v)}) translate(-50 -50)`} />}
          </g>
        );
      })}
      {[0, 2, 4].map((i) => <path key={i} d={`M50 50L${V[i].join(' ')}`} className="dayhex-joint" />)}
    </svg>
  );
}
