import { fmtNum } from '../util.js';

const W = 340, H = 170, L = 38, R = 10, T = 12, B = 24;

/** Passo "redondo" (1, 2, 2,5, 5 x potência de 10) para cerca de `count` divisões. */
function niceStep(range, count) {
  const raw = range / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw);
}

function scale(values, zeroBased) {
  let lo = zeroBased ? 0 : Math.min(...values);
  let hi = Math.max(...values);
  if (hi === lo) { hi += 1; if (!zeroBased) lo = Math.max(0, lo - 1); }
  const step = niceStep(hi - lo, 3);
  const min = zeroBased ? 0 : Math.max(0, Math.floor(lo / step) * step);
  const max = Math.ceil(hi / step) * step;
  const y = (v) => T + (H - T - B) * (1 - (v - min) / (max - min));
  const ticks = [];
  for (let t = min; t <= max + step / 1000; t += step) ticks.push(Math.round(t * 1000) / 1000);
  return { y, ticks };
}

const short = (v) => (v >= 10000 ? `${fmtNum(v / 1000)}k` : fmtNum(Math.round(v * 10) / 10));

function Axis({ y, ticks }) {
  return ticks.map((t, i) => (
    <g key={i}>
      <line className="grid" x1={L} x2={W - R} y1={y(t)} y2={y(t)} />
      <text x={L - 5} y={y(t) + 3} textAnchor="end">{short(t)}</text>
    </g>
  ));
}

/** points: [{ label, value }] */
export function LineChart({ points, unit = '' }) {
  if (!points.length) return <p className="muted small center">Sem dados ainda.</p>;
  const { y, ticks } = scale(points.map((p) => p.value), false);
  const x = (i) => (points.length === 1 ? (L + W - R) / 2 : L + ((W - L - R) * i) / (points.length - 1));
  const labelIdx = [...new Set([0, Math.floor((points.length - 1) / 2), points.length - 1])];
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Gráfico de evolução">
      <Axis y={y} ticks={ticks} />
      <polyline className="line" points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')} />
      {points.map((p, i) => (
        <circle key={i} className="pt" cx={x(i)} cy={y(p.value)} r={points.length > 30 ? 2 : 3.5}>
          <title>{`${p.label}: ${fmtNum(p.value)}${unit}`}</title>
        </circle>
      ))}
      {labelIdx.map((i) => (
        <text key={i} x={x(i)} y={H - 6} textAnchor={i === 0 && points.length > 1 ? 'start' : i === points.length - 1 && points.length > 1 ? 'end' : 'middle'}>
          {points[i].label}
        </text>
      ))}
    </svg>
  );
}

/** bars: [{ label, value, dim? }] */
export function BarChart({ bars, unit = '' }) {
  const { y, ticks } = scale(bars.map((b) => b.value), true);
  const slot = (W - L - R) / bars.length;
  const bw = Math.min(26, slot * 0.68);
  const every = Math.ceil(bars.length / 6);
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Gráfico de barras">
      <Axis y={y} ticks={ticks} />
      {bars.map((b, i) => {
        const cx = L + slot * (i + 0.5);
        return (
          <g key={i}>
            {b.value > 0 && (
              <rect className={`bar${b.dim ? ' dim' : ''}`} x={cx - bw / 2} y={y(b.value)} width={bw} height={Math.max(1, H - B - y(b.value))} rx="3">
                <title>{`${b.label}: ${fmtNum(b.value)}${unit}`}</title>
              </rect>
            )}
            {(bars.length - 1 - i) % every === 0 && <text x={cx} y={H - 6} textAnchor="middle">{b.label}</text>}
          </g>
        );
      })}
    </svg>
  );
}
