import { MUSCLE_NAMES } from '../library.js';

// Mapa esquemático do corpo (frente e costas). Cada região é pintada conforme a carga do músculo.
// [músculo, forma, atributos]. Coordenadas em uma área de 200 x 160: frente à esquerda, costas à direita.
const R = (x, y, w, h, r = 4) => ['rect', { x, y, width: w, height: h, rx: r }];
const E = (cx, cy, rx, ry) => ['ellipse', { cx, cy, rx, ry }];
const both = (muscle, make, xs) => xs.map((x) => [muscle, ...make(x)]);
const FRONT = [
  ['neck', ...R(45, 25, 10, 6, 2)],
  ...both('shoulders', (cx) => E(cx, 37, 8, 6), [31, 69]),
  ...both('chest', (x) => R(x, 33, 12, 13), [37, 51]),
  ...both('biceps', (x) => R(x, 44, 8, 17), [23, 69]),
  ...both('forearms', (x) => R(x, 63, 7, 19, 3), [20, 73]),
  ['abdominals', ...R(41, 48, 18, 25)],
  ...both('abductors', (x) => R(x, 75, 5, 15, 2), [33, 62]),
  ...both('quadriceps', (x) => R(x, 76, 9, 33), [38, 53]),
  ...both('adductors', (x) => R(x, 78, 3, 20, 1.5), [47.2, 49.8]),
  ...both('calves', (x) => R(x, 113, 8, 27), [39, 53]),
];
const BACK = [
  ['traps', 'path', { d: 'M141 27 L159 27 L156 42 L150 46 L144 42 Z' }],
  ...both('shoulders', (cx) => E(cx, 37, 8, 6), [131, 169]),
  ['middle back', ...R(144, 44, 12, 10, 3)],
  ...both('lats', (x) => R(x, 44, 7, 22), [136, 157]),
  ['lower back', ...R(143, 56, 14, 14)],
  ...both('triceps', (x) => R(x, 44, 8, 17), [123, 169]),
  ...both('forearms', (x) => R(x, 63, 7, 19, 3), [120, 173]),
  ...both('glutes', (x) => R(x, 72, 11, 14, 5), [138.5, 150.5]),
  ...both('hamstrings', (x) => R(x, 88, 9, 23), [139, 152]),
  ...both('calves', (x) => R(x, 113, 8, 27), [139.5, 152.5]),
];
const SILHOUETTE = [
  E(50, 15, 8, 9), R(34, 30, 32, 46, 9), R(21, 32, 9, 52, 4), R(70, 32, 9, 52, 4), R(36, 72, 13, 70, 6), R(51, 72, 13, 70, 6),
  E(150, 15, 8, 9), R(134, 30, 32, 46, 9), R(121, 32, 9, 52, 4), R(170, 32, 9, 52, 4), R(136, 72, 13, 70, 6), R(151, 72, 13, 70, 6),
];

/** @param load { músculo: valor } em qualquer escala; o maior valor fica na cor cheia. */
export default function BodyMap({ load, unit = 'séries' }) {
  const max = Math.max(0, ...Object.values(load));
  const worked = Object.entries(load).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const fill = (muscle) => {
    const v = load[muscle] ?? 0;
    if (!max || v <= 0) return 'var(--surface-3)';
    return `color-mix(in srgb, var(--accent) ${Math.round(25 + 75 * (v / max))}%, var(--surface-3))`;
  };
  const fmt = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
  return (
    <div className="stack tight">
      <svg viewBox="0 0 200 146" className="bodymap" role="img"
        aria-label={worked.length ? `Músculos trabalhados: ${worked.map(([m, v]) => `${MUSCLE_NAMES[m]} ${fmt(v)}`).join(', ')}` : 'Nenhum músculo trabalhado'}>
        {SILHOUETTE.map(([tag, attrs], i) => { const T = tag; return <T key={i} {...attrs} fill="var(--surface-2)" />; })}
        {[...FRONT, ...BACK].map(([muscle, tag, attrs], i) => {
          const T = tag;
          return <T key={i} {...attrs} fill={fill(muscle)}><title>{`${MUSCLE_NAMES[muscle]}${load[muscle] ? `: ${fmt(load[muscle])} ${unit}` : ''}`}</title></T>;
        })}
        <text x="50" y="144" textAnchor="middle">frente</text>
        <text x="150" y="144" textAnchor="middle">costas</text>
      </svg>
      {worked.length > 0
        ? <div className="row wrap" style={{ gap: 6 }}>{worked.map(([m, v]) => <span key={m} className="tag" style={{ background: fill(m), color: v / max > 0.55 ? 'var(--accent-ink)' : 'var(--text)' }}>{MUSCLE_NAMES[m]} {fmt(v)}</span>)}</div>
        : <p className="muted small center">Sem exercícios reconhecidos pela biblioteca.</p>}
    </div>
  );
}
