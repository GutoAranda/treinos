import { useEffect, useState } from 'react';
import { useLoad } from '../api.js';
import { MUSCLE_NAMES } from '../library.js';
import { BACK, FRONT, OUTLINE } from './body-paths.js';

// Cada região do desenho anatômico e os músculos da biblioteca que a pintam (vale o mais trabalhado).
const REGION = {
  chest: ['chest'], abs: ['abdominals'], obliques: ['abdominals'], biceps: ['biceps'], triceps: ['triceps'], neck: ['neck'],
  trapezius: ['traps'], deltoids: ['shoulders'], adductors: ['adductors'], quadriceps: ['quadriceps'], calves: ['calves'],
  forearm: ['forearms'], 'upper-back': ['lats', 'middle back'], 'lower-back': ['lower back'], gluteal: ['glutes', 'abductors'], hamstring: ['hamstrings'],
};

/** @param load { músculo: valor } em qualquer escala; o maior valor fica na cor cheia. */
// A figura feminina só é baixada por quem a escolhe no perfil.
let femalePromise = null;
const loadFemale = () => (femalePromise ??= import('./body-paths-f.js'));

export default function BodyMap({ load, unit = 'séries' }) {
  const { data: prefs } = useLoad('/settings');
  const wantFemale = prefs?.profile?.figure === 'female';
  const [female, setFemale] = useState(null);
  useEffect(() => { let alive = true; if (wantFemale) loadFemale().then((m) => alive && setFemale(m)).catch(() => {}); return () => { alive = false; }; }, [wantFemale]);
  const fig = wantFemale && female ? female : null;
  const max = Math.max(0, ...Object.values(load));
  const worked = Object.entries(load).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const tone = (v) => (!max || v <= 0 ? 'var(--body-muscle)' : `color-mix(in srgb, var(--heat) ${Math.round(30 + 70 * (v / max))}%, var(--body-muscle))`);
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
      {fig ? (
        <svg viewBox="0 0 1448 1530" className="bodymap" role="img" aria-label={worked.length ? `Músculos trabalhados: ${worked.map(([m, v]) => `${MUSCLE_NAMES[m]} ${fmt(v)}`).join(', ')}` : 'Nenhum músculo trabalhado'}>
          <svg x="0" y="0" width="724" height="1448" viewBox="-50 -40 734 1538">
            <path d={fig.OUTLINE[0]} className="outline" />
            {fig.FRONT.map((p, i) => part(p, `f${i}`))}
          </svg>
          <svg x="724" y="0" width="724" height="1448" viewBox="756 0 774 1448">
            <path d={fig.OUTLINE[1]} className="outline" />
            {fig.BACK.map((p, i) => part(p, `b${i}`))}
          </svg>
          <text x="362" y="1510" textAnchor="middle">frente</text>
          <text x="1086" y="1510" textAnchor="middle">costas</text>
        </svg>
      ) : (
      <svg viewBox="0 120 1448 1310" className="bodymap" role="img" aria-label={worked.length ? `Músculos trabalhados: ${worked.map(([m, v]) => `${MUSCLE_NAMES[m]} ${fmt(v)}`).join(', ')}` : 'Nenhum músculo trabalhado'}>
        {OUTLINE.map((d, i) => <path key={i} d={d} className="outline" />)}
        {FRONT.map((p, i) => part(p, `f${i}`))}
        {BACK.map((p, i) => part(p, `b${i}`))}
        <text x="362" y="1415" textAnchor="middle">frente</text>
        <text x="1086" y="1415" textAnchor="middle">costas</text>
      </svg>
      )}
      {worked.length > 0
        ? <div className="row wrap" style={{ gap: 6 }}>{worked.map(([m, v]) => <span key={m} className="tag" style={{ background: fill(m), color: v / max > 0.55 ? 'var(--heat-ink)' : 'var(--text)' }}>{MUSCLE_NAMES[m]} {fmt(v)}</span>)}</div>
        : <p className="muted small center">Sem exercícios reconhecidos pela biblioteca.</p>}
    </div>
  );
}

// Músculos que só aparecem de costas ou só de frente no desenho; os demais (ombros, braços, panturrilhas) não decidem o lado.
const BACK_SIDE = ['lats', 'middle back', 'lower back', 'traps', 'glutes', 'hamstrings'];
const FRONT_SIDE = ['chest', 'abdominals', 'quadriceps', 'adductors'];
const LOWER = ['glutes', 'hamstrings', 'quadriceps', 'adductors', 'abductors', 'calves'];
const sum = (load, keys) => keys.reduce((a, k) => a + (load[k] ?? 0), 0);
/** Enquadramento do recorte: o lado do corpo e a região (tronco ou pernas) que mais trabalham. */
export function figureFocus(load) {
  const total = sum(load, Object.keys(load));
  if (!total) return { side: 'front', crop: null };
  const lower = sum(load, LOWER);
  return { side: sum(load, BACK_SIDE) > sum(load, FRONT_SIDE) ? 'back' : 'front', crop: lower > total - lower ? 'low' : 'up' };
}

/**
 * Figura única (frente ou costas), sem legenda, para servir de imagem de um cartão.
 * Com `crop`, amplia a região do tronco ('up') ou das pernas ('low').
 */
export function BodyFigure({ load, side = 'front', crop = null, label }) {
  const { data: prefs } = useLoad('/settings');
  const wantFemale = prefs?.profile?.figure === 'female';
  const [female, setFemale] = useState(null);
  useEffect(() => { let alive = true; if (wantFemale) loadFemale().then((m) => alive && setFemale(m)).catch(() => {}); return () => { alive = false; }; }, [wantFemale]);
  const fig = wantFemale && female ? female : { FRONT, BACK, OUTLINE };
  // Caixa de cada vista no desenho: [x, y, largura, altura].
  const box = fig === female ? (side === 'front' ? [-50, -40, 734, 1538] : [756, 0, 774, 1448]) : (side === 'front' ? [0, 120, 724, 1250] : [724, 120, 724, 1250]);
  const [x, y, w, h] = box;
  const vb = crop === 'up' ? [x + w * 0.2, y + h * 0.11, w * 0.6, h * 0.45] : crop === 'low' ? [x + w * 0.24, y + h * 0.39, w * 0.52, h * 0.48] : box;
  const max = Math.max(0, ...Object.values(load));
  const tone = (v) => (!max || v <= 0 ? 'var(--body-muscle)' : `color-mix(in srgb, var(--heat) ${Math.round(28 + 72 * (v / max))}%, var(--body-muscle))`);
  return (
    <svg className="bodyfig" viewBox={vb.map((n) => Math.round(n)).join(' ')} preserveAspectRatio={`xMidYMid ${crop ? 'slice' : 'meet'}`} role="img" aria-label={label}>
      <path className="outline" d={fig.OUTLINE[side === 'front' ? 0 : 1]} />
      {(side === 'front' ? fig.FRONT : fig.BACK).map(([slug, paths], i) => {
        const muscles = REGION[slug];
        if (!muscles) return <g key={i} className="skin">{paths.map((d, j) => <path key={j} d={d} />)}</g>;
        return <g key={i} fill={tone(Math.max(...muscles.map((m) => load[m] ?? 0)))}>{paths.map((d, j) => <path key={j} d={d} />)}</g>;
      })}
    </svg>
  );
}
