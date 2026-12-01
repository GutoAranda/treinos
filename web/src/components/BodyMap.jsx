import { MUSCLE_NAMES } from '../library.js';
import { BACK, FRONT, OUTLINE } from './body-paths.js';

// Cada região do desenho anatômico e os músculos da biblioteca que a pintam (vale o mais trabalhado).
const REGION = {
  chest: ['chest'], abs: ['abdominals'], obliques: ['abdominals'], biceps: ['biceps'], triceps: ['triceps'], neck: ['neck'],
  trapezius: ['traps'], deltoids: ['shoulders'], adductors: ['adductors'], quadriceps: ['quadriceps'], calves: ['calves'],
  forearm: ['forearms'], 'upper-back': ['lats', 'middle back'], 'lower-back': ['lower back'], gluteal: ['glutes', 'abductors'], hamstring: ['hamstrings'],
};

/** @param load { músculo: valor } em qualquer escala; o maior valor fica na cor cheia. */
export default function BodyMap({ load, unit = 'séries' }) {
  const max = Math.max(0, ...Object.values(load));
  const worked = Object.entries(load).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const tone = (v) => (!max || v <= 0 ? 'var(--body-muscle)' : `color-mix(in srgb, var(--accent) ${Math.round(30 + 70 * (v / max))}%, var(--body-muscle))`);
  const fill = (muscle) => tone(load[muscle] ?? 0);
  const fmt = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
  const part = ([slug, paths], key) => {
    const muscles = REGION[slug];
    if (!muscles) return <g key={key} className="skin">{paths.map((d, i) => <path key={i} d={d} />)}</g>;
    const value = Math.max(...muscles.map((m) => load[m] ?? 0));
    const names = muscles.filter((m) => (load[m] ?? 0) > 0 || muscles.length === 1).map((m) => `${MUSCLE_NAMES[m]}${load[m] ? `: ${fmt(load[m])} ${unit}` : ''}`).join(' · ') || muscles.map((m) => MUSCLE_NAMES[m]).join(' / ');
    return <g key={key} fill={tone(value)} className={value > 0 ? 'on' : ''}><title>{names}</title>{paths.map((d, i) => <path key={i} d={d} />)}</g>;
  };
  return (
    <div className="stack tight">
      <svg viewBox="0 120 1448 1310" className="bodymap" role="img"
        aria-label={worked.length ? `Músculos trabalhados: ${worked.map(([m, v]) => `${MUSCLE_NAMES[m]} ${fmt(v)}`).join(', ')}` : 'Nenhum músculo trabalhado'}>
        {OUTLINE.map((d, i) => <path key={i} d={d} className="outline" />)}
        {FRONT.map((p, i) => part(p, `f${i}`))}
        {BACK.map((p, i) => part(p, `b${i}`))}
        <text x="362" y="1415" textAnchor="middle">frente</text>
        <text x="1086" y="1415" textAnchor="middle">costas</text>
      </svg>
      {worked.length > 0
        ? <div className="row wrap" style={{ gap: 6 }}>{worked.map(([m, v]) => <span key={m} className="tag" style={{ background: fill(m), color: v / max > 0.55 ? 'var(--accent-ink)' : 'var(--text)' }}>{MUSCLE_NAMES[m]} {fmt(v)}</span>)}</div>
        : <p className="muted small center">Sem exercícios reconhecidos pela biblioteca.</p>}
    </div>
  );
}
