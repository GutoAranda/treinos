import { adherence } from '../data/logic.js';
import { dateKey, fmtShort } from '../util.js';
import { moodSummary } from './Health.jsx';

const noon = (date) => `${date}T12:00`;
const W = 340, L = 34, R = 6;

/**
 * Visão combinada, dia a dia: humor (elevação para cima, depressão para baixo), horas de sono,
 * horário de dormir/acordar, doses de medicação tomadas e dias de treino.
 * Linhas tracejadas verticais marcam mudanças de medicação.
 */
export default function MoodChart({ days, entries = [], meds = [], logs = [], workouts = [], events = [] }) {
  const byDate = new Map(entries.map((m) => [m.date, m]));
  const trained = new Set(workouts.map((w) => dateKey(w.started_at)));
  const hasWindow = entries.some((m) => m.bed_time && m.wake_time && days.includes(m.date));
  const hasMeds = meds.some((m) => !m.as_needed);
  const n = days.length;
  const slot = (W - L - R) / n;
  const bw = Math.max(1.5, slot * 0.7);
  const x = (i) => L + slot * i + (slot - bw) / 2;

  // Faixas empilhadas; cada uma só aparece se houver o que mostrar.
  const mid = 50, unit = 13;
  let y = mid + 3 * unit + 14;
  const sleep = { top: y, h: 40, max: 12 }; y += sleep.h + 20;
  const win = hasWindow ? { top: y, h: 44 } : null; if (win) y += win.h + 12;
  const medRow = hasMeds ? y + 5 : null; if (hasMeds) y += 16;
  const gymRow = y + 5; y += 16;
  const H = y + 14;

  // Janela de sono: eixo das 18h às 14h do dia seguinte.
  const fromEvening = (t) => ((Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) - 18 * 60 + 1440) % 1440) / (20 * 60);
  const label = (text, yy) => <text x={L - 4} y={yy + 3} textAnchor="end">{text}</text>;
  const ticks = [...new Set([0, Math.round((n - 1) / 3), Math.round(((n - 1) * 2) / 3), n - 1])];

  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Humor, sono, medicações e treinos em ${n} dias`}>
      {[-3, 0, 3].map((v) => <line key={v} className="grid" x1={L} x2={W - R} y1={mid - v * unit} y2={mid - v * unit} />)}
      {label('+3', mid - 3 * unit)}{label('0', mid)}{label('−3', mid + 3 * unit)}

      <line className="grid" x1={L} x2={W - R} y1={sleep.top + sleep.h} y2={sleep.top + sleep.h} />
      <line className="grid" x1={L} x2={W - R} y1={sleep.top + sleep.h * (1 - 8 / sleep.max)} y2={sleep.top + sleep.h * (1 - 8 / sleep.max)} strokeDasharray="2 3" />
      {label('8h', sleep.top + sleep.h * (1 - 8 / sleep.max))}{label('sono', sleep.top + sleep.h)}

      {win && (
        <>
          {[0, 0.3, 0.6, 1].map((f) => <line key={f} className="grid" x1={L} x2={W - R} y1={win.top + win.h * f} y2={win.top + win.h * f} strokeDasharray={f === 0 || f === 1 ? undefined : '2 3'} />)}
          {label('18h', win.top)}{label('0h', win.top + win.h * 0.3)}{label('6h', win.top + win.h * 0.6)}{label('14h', win.top + win.h)}
        </>
      )}
      {medRow != null && label('med.', medRow)}
      {label('treino', gymRow)}

      {events.map((e) => {
        const i = days.indexOf(e.date);
        if (i < 0) return null;
        return (
          <line key={e.id} x1={x(i) + bw / 2} x2={x(i) + bw / 2} y1={4} y2={H - 14} stroke="var(--danger)" strokeWidth="1" strokeDasharray="3 3">
            <title>{`${fmtShort(noon(e.date))} — ${e.medication_name}: ${e.description}`}</title>
          </line>
        );
      })}

      {days.map((d, i) => {
        const m = byDate.get(d);
        const adh = medRow != null ? adherence(meds, logs, d, d) : null;
        const hours = m?.sleep_hours == null ? null : Math.min(sleep.max, m.sleep_hours);
        let bar = null;
        if (win && m?.bed_time && m?.wake_time) {
          const a = fromEvening(m.bed_time), b = fromEvening(m.wake_time);
          if (b > a && b <= 1) bar = <rect x={x(i)} y={win.top + win.h * a} width={bw} height={Math.max(1, win.h * (b - a))} rx="1.5" fill="var(--down)" opacity="0.75" />;
        }
        return (
          <g key={d}>
            <title>{`${fmtShort(noon(d))}${m ? ` — ${moodSummary(m)}` : ''}${adh?.expected ? ` · Medicação: ${adh.done}/${adh.expected}` : ''}${trained.has(d) ? ' · Treino' : ''}`}</title>
            {m && m.elevation > 0 && <rect x={x(i)} y={mid - m.elevation * unit} width={bw} height={m.elevation * unit} rx="1.5" fill="var(--up)" />}
            {m && m.depression > 0 && <rect x={x(i)} y={mid} width={bw} height={m.depression * unit} rx="1.5" fill="var(--down)" />}
            {m && !m.sleepOnly && m.elevation === 0 && m.depression === 0 && <circle cx={x(i) + bw / 2} cy={mid} r={Math.min(2, bw / 2)} fill="var(--accent)" />}
            {hours != null && <rect x={x(i)} y={sleep.top + sleep.h * (1 - hours / sleep.max)} width={bw} height={Math.max(1, sleep.h * (hours / sleep.max))} rx="1.5" fill="var(--muted)" />}
            {bar}
            {adh?.expected > 0 && (
              <rect x={x(i)} y={medRow - bw / 2} width={bw} height={bw} rx="1.5"
                fill={adh.done === adh.expected ? 'var(--accent)' : adh.done > 0 ? 'var(--warn)' : 'none'} stroke={adh.done === 0 ? 'var(--muted)' : 'none'} strokeWidth="0.8" />
            )}
            {trained.has(d) && <circle cx={x(i) + bw / 2} cy={gymRow} r={Math.min(3, bw / 2)} fill="var(--accent)" />}
          </g>
        );
      })}
      {ticks.map((i) => <text key={i} x={x(i) + bw / 2} y={H - 3} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>{fmtShort(noon(days[i]))}</text>)}
    </svg>
  );
}

export function ChartLegend() {
  const sw = (color) => <span style={{ color }}>■</span>;
  return (
    <p className="small muted">
      {sw('var(--up)')} elevação · {sw('var(--down)')} depressão e janela de sono · {sw('var(--muted)')} horas de sono · {sw('var(--accent)')} doses completas e treino · {sw('var(--warn)')} doses parciais · <span style={{ color: 'var(--danger)' }}>┆</span> mudança de medicação
    </p>
  );
}
