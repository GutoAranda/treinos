import { useEffect, useRef, useState } from 'react';

/**
 * Arte de tela inteira no fim do check-in (manhã) e do checkout (noite).
 * Manhã: painel de azulejos que se abre em ondas ou em mosaico. Noite: uma janela acesa ou o mar ao luar.
 * As versões revezam por dia. Com "reduzir movimento" ligado, mostra direto o quadro final.
 */
const W = 300, H = 630;
const DUR = { m: 4500, n: 5000 };
const ease = (t) => (t < 0 ? 0 : t > 1 ? 1 : t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const clamp = (x) => Math.min(1, Math.max(0, x));
const back = (x) => { const c1 = 1.4, c3 = c1 + 1; return x <= 0 ? 0 : x >= 1 ? 1 : 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
const hx = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const mixc = (a, b, k) => { const A = hx(a), B = hx(b); k = clamp(k); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * k)).join(',')})`; };
const hexmix = (a, b, k) => '#' + hx(a).map((v, j) => Math.round(v + (hx(b)[j] - v) * k).toString(16).padStart(2, '0')).join('');
const rnd = (a, b) => { const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return x - Math.floor(x); };
const wave = (y, amp, period, phase) => { let d = `M${-period * 2 + phase} ${y}`; for (let k = 0; k < Math.ceil(W / period) + 4; k++) d += ` q${period / 4} ${(-amp * 2).toFixed(2)} ${period / 2} 0 t${period / 2} 0`; return d; };
const moon = (cx, cy, r, bg) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#E6B54A"/><circle cx="${cx + r * 0.42}" cy="${cy - r * 0.3}" r="${r * 0.86}" fill="${bg}"/>`;
function starField(t, n, yMax, start, seed) {
  let s = '';
  for (let i = 0; i < n; i++) {
    const x = 6 + rnd(i, seed) * (W - 12), y = 8 + rnd(i, seed + 1) * yMax, r = 0.6 + rnd(i, seed + 2) * 1.5, d = rnd(i, seed + 3);
    const tw = 0.7 + 0.3 * Math.sin(t * 6 + d * 6.28);
    s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="#F1F2F3" opacity="${(ease((t - start - d * 0.5) / 0.2) * tw).toFixed(2)}"/>`;
  }
  return s;
}

function morning(kind, t) {
  const C = 50, COLS = 6, ROWS = 13;
  const waveRot = (r, k) => (r % 2 === 0 ? (k % 2 === 0 ? 180 : 270) : (k % 2 === 1 ? 90 : 0));
  const circRot = (r, k) => (r % 2 === 0 ? (k % 2 === 0 ? 180 : 270) : (k % 2 === 0 ? 90 : 0));
  const leafRot = (r, k) => ((r + k) % 2 ? 0 : 180);
  const COOL = ['#1F4FA8', '#3B5BA5', '#2C3E70', '#1F4FA8'], WARM = ['#E6B54A', '#D24E2A', '#2F7D4F', '#F4D688'];
  const MOS = ['#E6B54A', '#D24E2A', '#2F7D4F', '#1F4FA8', '#F4D688', '#D24E2A'];
  let g = `<rect width="${W}" height="${H}" fill="${mixc('#1B2030', '#FBF3E2', ease(t / 0.9))}"/>`;
  for (let r = 0; r < ROWS; r++) for (let k = 0; k < COLS; k++) {
    const from = circRot(r, k); let to = kind === 'mosaico' ? leafRot(r, k) : waveRot(r, k); if (to === from) to += 360;
    const warm = kind === 'mosaico' ? MOS[Math.floor(rnd(r, k) * MOS.length)] : WARM[r % 4];
    let pr, tf;
    if (kind === 'cascata') { const d = k * 0.035 + r * 0.035; pr = back((t - d) / 0.4); tf = `rotate(${(from + (to - from) * pr).toFixed(1)} 25 25)`; }
    else { const d = rnd(r, k) * 0.6; const q = clamp((t - d) / 0.32); tf = `translate(25 0) scale(${Math.max(0.02, Math.abs(Math.cos(Math.PI * q))).toFixed(3)} 1) translate(-25 0) rotate(${q < 0.5 ? from : to} 25 25)`; pr = q < 0.5 ? 0 : 1; }
    g += `<g transform="translate(${k * C} ${r * C})"><g transform="${tf}"><path d="M0 0H50A50 50 0 0 1 0 50Z" fill="${mixc(COOL[r % 4], warm, pr)}"/></g></g>`;
  }
  return g;
}

function janela(t) {
  const C = 34, COLS = 7, ROWS = 9, ox = 31, oy = 150, keep = [3, 4];
  let g = `<rect width="${W}" height="${H}" fill="#141A2B"/>` + starField(t, 30, 110, 0.5, 3);
  g += `<rect x="${ox - 6}" y="${oy - 6}" width="${COLS * C + 12}" height="${ROWS * C + 12}" fill="#1F2A44"/>`;
  for (let r = 0; r < ROWS; r++) for (let k = 0; k < COLS; k++) {
    const x = ox + k * C, y = oy + r * C; const last = r === keep[0] && k === keep[1];
    const off = last ? 0 : ease((t - rnd(r, k) * 0.7) / 0.18);
    const warm = ['#E6B54A', '#F4D688', '#D24E2A', '#E6B54A'][(r + k) % 4];
    const rot = 90 * Math.floor(rnd(k, r) * 4);
    g += `<rect x="${x + 1.5}" y="${y + 1.5}" width="${C - 3}" height="${C - 3}" fill="${mixc('#3A4664', '#26304A', off)}"/>`;
    g += `<g transform="translate(${x + 1.5} ${y + 1.5}) rotate(${rot} ${(C - 3) / 2} ${(C - 3) / 2})"><path d="M0 0H${C - 3}A${C - 3} ${C - 3} 0 0 1 0 ${C - 3}Z" fill="${mixc(warm, '#24314F', off)}"/></g>`;
    if (last) g += `<rect x="${x - 8}" y="${y - 8}" width="${C + 16}" height="${C + 16}" fill="#E6B54A" opacity="${(0.1 + 0.16 * ease(t)).toFixed(2)}"/>`;
  }
  const gy = oy + ROWS * C + 6;
  g += `<rect y="${gy}" width="${W}" height="${H - gy}" fill="#10141F"/>`;
  for (let i = 0; i < 8; i++) g += `<path d="${wave(gy + 14 + i * 12, 2.5, 30, (t * 18 * (i % 2 ? 1 : -1)) % 30)}" fill="none" stroke="#F1F2F3" stroke-opacity="${(0.32 - i * 0.03).toFixed(2)}" stroke-width="2.5"/>`;
  return g;
}

function luar(t, ids) {
  const HZ = 300, bgc = '#141A2B'; const calm = ease(t / 0.9);
  let w = '', wl = '';
  for (let i = 0; i < 19; i++) {
    const depth = i / 18, period = 64, amp = 5 - depth * 1.5;
    const speed = 110 * (1 - calm) + 12;
    const y = HZ + 12 + i * 18; const ph = (t * speed * (i % 2 ? 1 : -1) + i * 11) % period;
    const sw = (8 + 24 * calm).toFixed(1);
    const tone = i % 2 ? hexmix('#1F3A7A', '#0F1834', depth) : hexmix('#2C4A8F', '#1A2A58', depth);
    w += `<path d="${wave(y, amp, period, ph)}" fill="none" stroke="${tone}" stroke-width="${sw}" stroke-linejoin="round"/>`;
    wl += `<path d="${wave(y, amp, period, ph)}" fill="none" stroke="${i % 2 ? '#B8862F' : '#E6B54A'}" stroke-opacity="${(0.7 - depth * 0.35).toFixed(2)}" stroke-width="${sw}"/>`;
  }
  return `<defs><clipPath id="${ids.sky}"><rect width="${W}" height="${HZ}"/></clipPath><clipPath id="${ids.band}"><path d="M208 ${HZ} L232 ${HZ} L262 ${H} L178 ${H} Z"/></clipPath></defs>
    <rect width="${W}" height="${H}" fill="${bgc}"/>${starField(1, 46, HZ - 30, 0, 7)}
    <g clip-path="url(#${ids.sky})">${moon(220, 186, 24, bgc)}</g>
    <rect y="${HZ}" width="${W}" height="${H - HZ}" fill="#101A38"/>${w}<g clip-path="url(#${ids.band})">${wl}</g>`;
}

/** Qual arte usar: as duas de cada período revezam, uma por dia. */
export function dayArtKind(mode, date) {
  const day = Math.floor(new Date(`${date}T12:00`).getTime() / 86400000);
  return mode === 'm' ? (day % 2 ? 'mosaico' : 'cascata') : (day % 2 ? 'luar' : 'janela');
}

let seq = 0;
export default function DayArt({ mode, date }) {
  const kind = dayArtKind(mode, date);
  const ids = useRef({ sky: `da-s${++seq}`, band: `da-b${seq}`, clip: `da-c${seq}` }).current;
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [t, setT] = useState(reduce ? 1 : 0);
  useEffect(() => {
    if (reduce) return undefined;
    let raf; const t0 = performance.now();
    const step = (now) => { const v = Math.min(1, (now - t0) / DUR[mode]); setT(v); if (v < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [mode, reduce]);
  const inner = kind === 'luar' ? luar(t, ids) : kind === 'janela' ? janela(t) : morning(kind, t);
  return (
    <svg className="day-art" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio={kind === 'luar' ? 'xMidYMid slice' : 'xMidYMin slice'} aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: `<defs><clipPath id="${ids.clip}"><rect width="${W}" height="${H}"/></clipPath></defs><g clip-path="url(#${ids.clip})">${inner}</g>` }} />
  );
}

