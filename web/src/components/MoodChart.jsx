import { adherence } from '../data/logic.js';
import { dateKey, fmtShort } from '../util.js';

const noon = (date) => `${date}T12:00`;
const W = 340, L = 74, R = 6;
// Escala de −2 a +2 (como acordou, produtividade): do alerta ao verde, passando pelo neutro.
export const LEVEL_COLORS = ['var(--warn)', 'color-mix(in srgb, var(--warn) 45%, var(--surface-3))', 'var(--surface-3)', 'color-mix(in srgb, var(--accent) 50%, var(--surface-3))', 'var(--accent)'];
const SHORT_NIGHT = 6;

/**
 * Linha do tempo da saúde, dia a dia, em faixas separadas e rotuladas por extenso:
 * humor (elevação para cima, depressão para baixo), horas de sono, medicação e treino.
 * Com onSelect, tocar em um dia o destaca; o detalhe é mostrado por quem usa o gráfico.
 */
export default function MoodChart({ days, entries = [], meds = [], logs = [], workouts = [], events = [], dayLogs = [], activity = [], selected = null, onSelect }) {
  const byDate = new Map(entries.map((m) => [m.date, m]));
  const trained = new Set(workouts.map((w) => dateKey(w.started_at)));
  const hasMeds = meds.some((m) => !m.as_needed);
  const changes = new Set(events.map((e) => e.date));
  const logByDate = new Map(dayLogs.filter((d) => days.includes(d.date)).map((d) => [d.date, d]));
  const actByDate = new Map(activity.filter((a) => days.includes(a.date) && a.steps != null).map((a) => [a.date, a]));
  const maxSteps = Math.max(10000, ...[...actByDate.values()].map((a) => a.steps));
  const hasWake = [...logByDate.values()].some((d) => d.wake_feeling != null);
  const hasProd = [...logByDate.values()].some((d) => d.productivity != null);
  const n = days.length;
  const slot = (W - L - R) / n;
  const bw = Math.min(14, Math.max(1.6, slot * 0.68));
  const x = (i) => L + slot * i + (slot - bw) / 2;
  const cx = (i) => L + slot * i + slot / 2;

  // Faixas empilhadas, cada uma com seu título à esquerda.
  const unit = 11;
  const mood = { top: 24, mid: 24 + 3 * unit, bottom: 24 + 6 * unit };
  const sleep = { top: mood.bottom + 34, h: 44, max: 12 };
  let y = sleep.top + sleep.h + 22;
  const stepsBand = actByDate.size ? { top: y + 6, h: 30 } : null; if (stepsBand) y += stepsBand.h + 28;
  const wakeRow = hasWake ? y : null; if (hasWake) y += 18;
  const prodRow = hasProd ? y : null; if (hasProd) y += 20;
  const medRow = hasMeds ? y : null; if (hasMeds) y += 20;
  const gymRow = y; y += 16;
  const H = y + 14;
  const sleepY = (hours) => sleep.top + sleep.h * (1 - Math.min(sleep.max, hours) / sleep.max);
  const dot = Math.min(3.6, Math.max(1.4, slot * 0.34));
  const sq = 9;

  const title = (text, yy) => <text className="band" x={0} y={yy + 3.5}>{text}</text>;
  const tick = (text, yy) => <text x={L - 5} y={yy + 3.5} textAnchor="end">{text}</text>;
  const ticks = [...new Set([0, Math.round((n - 1) / 3), Math.round(((n - 1) * 2) / 3), n - 1])];
  const sel = selected ? days.indexOf(selected) : -1;

  return (
    <svg className="chart timeline" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Humor, sono, medicação e treinos em ${n} dias`}>
      {sel >= 0 && <rect className="sel" x={L + slot * sel} y={16} width={slot} height={H - 32} rx={Math.min(4, slot / 2)} />}

      {title('Humor', mood.top - 14)}
      <line className="grid" x1={L} x2={W - R} y1={mood.top} y2={mood.top} strokeDasharray="2 3" />
      <line className="grid strong" x1={L} x2={W - R} y1={mood.mid} y2={mood.mid} />
      <line className="grid" x1={L} x2={W - R} y1={mood.bottom} y2={mood.bottom} strokeDasharray="2 3" />
      {tick('elevação', mood.top + 8)}{tick('estável', mood.mid)}{tick('depressão', mood.bottom - 8)}

      {title('Sono', sleep.top - 12)}
      <line className="grid strong" x1={L} x2={W - R} y1={sleep.top + sleep.h} y2={sleep.top + sleep.h} />
      <line className="grid" x1={L} x2={W - R} y1={sleepY(8)} y2={sleepY(8)} strokeDasharray="2 3" />
      {tick('8 h', sleepY(8))}{tick('0', sleep.top + sleep.h)}

      {stepsBand && (
        <>
          {title('Passos', stepsBand.top - 12)}
          <line className="grid strong" x1={L} x2={W - R} y1={stepsBand.top + stepsBand.h} y2={stepsBand.top + stepsBand.h} />
          <line className="grid" x1={L} x2={W - R} y1={stepsBand.top + stepsBand.h * (1 - 10000 / maxSteps)} y2={stepsBand.top + stepsBand.h * (1 - 10000 / maxSteps)} strokeDasharray="2 3" />
          {tick('10 mil', stepsBand.top + stepsBand.h * (1 - 10000 / maxSteps))}
        </>
      )}
      {wakeRow != null && title('Acordou', wakeRow)}
      {prodRow != null && title('Produtividade', prodRow)}
      {medRow != null && title('Medicação', medRow)}
      {title('Treino', gymRow)}

      {days.map((d, i) => {
        const m = byDate.get(d);
        const adh = medRow != null ? adherence(meds, logs, d, d) : null;
        const hours = m?.sleep_hours;
        return (
          <g key={d}>
            {changes.has(d) && <line x1={cx(i)} x2={cx(i)} y1={16} y2={H - 16} stroke="var(--danger)" strokeWidth="1" strokeDasharray="3 3" />}
            {m && m.elevation > 0 && <rect x={x(i)} y={mood.mid - m.elevation * unit} width={bw} height={m.elevation * unit} rx={Math.min(2, bw / 2)} fill="var(--up)" />}
            {m && m.depression > 0 && <rect x={x(i)} y={mood.mid} width={bw} height={m.depression * unit} rx={Math.min(2, bw / 2)} fill="var(--down)" />}
            {m && !m.sleepOnly && m.elevation === 0 && m.depression === 0 && <circle cx={cx(i)} cy={mood.mid} r={Math.min(2.4, dot)} fill="var(--accent)" />}
            {hours != null && <rect x={x(i)} y={sleepY(hours)} width={bw} height={Math.max(1, sleep.top + sleep.h - sleepY(hours))} rx={Math.min(2, bw / 2)} fill={hours < SHORT_NIGHT ? 'var(--warn)' : 'var(--sleep)'} />}
            {stepsBand && actByDate.has(d) && <rect x={x(i)} y={stepsBand.top + stepsBand.h * (1 - actByDate.get(d).steps / maxSteps)} width={bw} height={Math.max(1, stepsBand.h * (actByDate.get(d).steps / maxSteps))} rx={Math.min(2, bw / 2)} fill="var(--steps)" />}
            {wakeRow != null && logByDate.get(d)?.wake_feeling != null && <rect x={x(i)} y={wakeRow - sq / 2} width={bw} height={sq} rx={Math.min(2, bw / 2)} fill={LEVEL_COLORS[logByDate.get(d).wake_feeling + 2]} />}
            {prodRow != null && logByDate.get(d)?.productivity != null && <rect x={x(i)} y={prodRow - sq / 2} width={bw} height={sq} rx={Math.min(2, bw / 2)} fill={LEVEL_COLORS[logByDate.get(d).productivity + 2]} />}
            {adh?.expected > 0 && (
              <circle cx={cx(i)} cy={medRow} r={dot} fill={adh.done === adh.expected ? 'var(--accent)' : adh.done > 0 ? 'var(--warn)' : 'none'} stroke={adh.done === 0 ? 'var(--muted)' : 'none'} strokeWidth="0.9" />
            )}
            {trained.has(d) && <circle cx={cx(i)} cy={gymRow} r={dot} fill="var(--text)" />}
            {onSelect && (
              <rect className="hit" x={L + slot * i} y={0} width={slot} height={H - 14} fill="transparent" onClick={() => onSelect(d)}>
                <title>{fmtShort(noon(d))}</title>
              </rect>
            )}
          </g>
        );
      })}
      {ticks.map((i) => <text key={i} x={cx(i)} y={H - 3} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>{fmtShort(noon(days[i]))}</text>)}
    </svg>
  );
}

/** Legenda em itens separados, na mesma ordem das faixas do gráfico. */
export function ChartLegend({ meds = true, levels = false, steps = false }) {
  const box = (color) => <i style={{ background: color }} />;
  const ring = (color, hollow) => <i className="round" style={hollow ? { boxShadow: `inset 0 0 0 1.5px ${color}` } : { background: color }} />;
  return (
    <ul className="legend" aria-label="Legenda do gráfico">
      <li>{box('var(--up)')}elevação</li>
      <li>{box('var(--down)')}depressão</li>
      <li>{ring('var(--accent)')}estável</li>
      <li>{box('var(--sleep)')}sono</li>
      <li>{box('var(--warn)')}menos de {SHORT_NIGHT} h</li>
      {meds && <li>{ring('var(--accent)')}doses completas</li>}
      {meds && <li>{ring('var(--warn)')}parciais</li>}
      {meds && <li>{ring('var(--muted)', true)}nenhuma</li>}
      <li>{ring('var(--text)')}treino</li>
      {steps && <li>{box('var(--steps)')}passos</li>}
      {levels && <li><span className="scale-key">{LEVEL_COLORS.map((c, i) => <i key={i} style={{ background: c }} />)}</span>acordou e produtividade: de pior a melhor</li>}
      <li><i className="dash" />mudança de medicação</li>
    </ul>
  );
}
