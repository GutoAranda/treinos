import { useMemo } from 'react';
import { useLoad } from '../api.js';
import { associations, attentionSignals, dayRows, eveningOffset, sleepRegularity, stockLeft } from '../data/health-insights.js';
import { addDays, dateKey, fmtShort } from '../util.js';
import { mergeSleep } from './Health.jsx';

const lastDays = (n, end = new Date()) => Array.from({ length: n }, (_, i) => dateKey(addDays(end, i - n + 1)));
const noon = (date) => `${date}T12:00`;

/** Linhas por dia dos últimos `n` dias (terminando hoje), prontas para os cálculos. */
export function useHealthRows(n, version = 0) {
  const days = useMemo(() => lastDays(n), [n]);
  const { data: mood } = useLoad('/mood', [version]);
  const { data: sleep } = useLoad('/sleep', [version]);
  const { data: dayLogs } = useLoad('/days', [version]);
  const { data: meds } = useLoad('/medications', [version]);
  const { data: logs } = useLoad(`/medication-logs?since=${days[0]}`, [version, days[0]]);
  const { data: workouts } = useLoad('/workouts');
  const { data: extras } = useLoad('/extras', [version]);
  const ready = mood && sleep && dayLogs && meds && logs && workouts && extras;
  const rows = useMemo(() => (ready ? dayRows({ days, mood: mergeSleep(mood, sleep), dayLogs, meds, logs, workouts, extras }) : null), [ready, days, mood, sleep, dayLogs, meds, logs, workouts, extras]);
  return { rows, meds, logs };
}

/** Sinais de atenção dos últimos dias e estoque baixo de medicação. Não aparece se não houver nada. */
export function Signals({ version = 0 }) {
  const { rows, meds } = useHealthRows(14, version);
  const { data: prefs } = useLoad('/settings', [version]);
  const { data: allLogs } = useLoad(`/medication-logs?since=${dateKey(addDays(new Date(), -400))}`, [version]);
  if (!rows) return null;
  const low = (meds ?? []).filter((m) => m.active).map((m) => ({ m, s: stockLeft(m, prefs?.med_stock?.[m.id], allLogs ?? []) })).filter((x) => x.s?.low);
  const signals = [
    ...attentionSignals(rows),
    ...low.map(({ m, s }) => ({ key: `stock-${m.id}`, level: s.days <= 2 ? 'alert' : 'warn', title: `${m.name}: estoque para ${s.days} ${s.days === 1 ? 'dia' : 'dias'}`, text: 'Vale providenciar a reposição.' })),
  ];
  if (!signals.length) return null;
  return (
    <section className="card stack tight" aria-label="Sinais de atenção">
      <div className="card-title"><h2>Vale observar</h2></div>
      <ul className="signals">
        {signals.map((s) => <li key={s.key} className={s.level}><b>{s.title}</b><span>{s.text}</span></li>)}
      </ul>
      <p className="muted small">São padrões nos seus registros, não um diagnóstico.</p>
    </section>
  );
}

/** Associações observadas nos últimos 90 dias. */
export function Patterns({ version = 0, rows: given }) {
  const own = useHealthRows(90, version);
  const rows = given ?? own.rows;
  if (!rows) return null;
  const found = associations(rows);
  const rated = rows.filter((r) => r.rated).length;
  return (
    <section className="card stack tight" aria-label="Padrões observados">
      <div className="card-title"><h2>O que seus registros mostram</h2>{!given && <span className="tag">90 dias</span>}</div>
      {found.length === 0
        ? <p className="muted small">{rated < 14 ? `Ainda há poucos dias registrados (${rated}) para comparar. As comparações aparecem com algumas semanas de check-in e checkout.` : 'Nenhuma diferença relevante apareceu entre sono, humor, treino e medicação neste período.'}</p>
        : (
          <>
            <ul className="patterns">{found.map((f) => <li key={f.key}>{f.text} <span className="muted small">({f.basis})</span></li>)}</ul>
            <p className="muted small">São coincidências nos seus dados, não provam causa. Servem para levar à consulta.</p>
          </>
        )}
    </section>
  );
}

/** Horário de dormir e acordar, noite a noite, com a regularidade em palavras. */
export function SleepSchedule({ version = 0, rows: given, days = 30 }) {
  const own = useHealthRows(days, version);
  const rows = given ?? own.rows;
  if (!rows) return null;
  const reg = sleepRegularity(rows);
  const nights = rows.filter((r) => r.bed_time && r.wake_time);
  if (!nights.length) return null;
  const W = 340, L = 30, R = 6, H = 150, top = 8, h = 116;
  const n = rows.length;
  const slot = (W - L - R) / n;
  const bw = Math.min(14, Math.max(1.6, slot * 0.68));
  const span = 20 * 60; // das 18h às 14h do dia seguinte
  const yOf = (min) => top + (h * Math.min(span, min)) / span;
  const marks = [[0, '18h'], [360, '0h'], [720, '6h'], [1080, '12h']];
  const ticks = [...new Set([0, Math.round((n - 1) / 2), n - 1])];
  return (
    <section className="card stack tight" aria-label="Horários de sono">
      <div className="card-title"><h2>Horários de sono</h2>{!given && <span className="tag">{days} dias</span>}</div>
      {reg
        ? <p className="small">Você deitou por volta de <b>{reg.bed}</b> e acordou por volta de <b>{reg.wake}</b>. Seus horários foram <b>{reg.label}</b> (variação típica de {reg.bedSpread} min para deitar e {reg.wakeSpread} min para acordar, em {reg.nights} noites).</p>
        : <p className="muted small">Com três ou mais noites com horário de dormir e acordar, o app calcula a regularidade.</p>}
      <svg className="chart timeline" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Horário de dormir e acordar em cada noite">
        {marks.map(([min, label]) => (
          <g key={label}>
            <line className="grid" x1={L} x2={W - R} y1={yOf(min)} y2={yOf(min)} strokeDasharray={min === 360 ? undefined : '2 3'} />
            <text x={L - 5} y={yOf(min) + 3.5} textAnchor="end">{label}</text>
          </g>
        ))}
        {rows.map((r, i) => {
          if (!r.bed_time || !r.wake_time) return null;
          const a = eveningOffset(r.bed_time), b = eveningOffset(r.wake_time);
          if (b <= a) return null;
          return <rect key={r.date} x={L + slot * i + (slot - bw) / 2} y={yOf(a)} width={bw} height={Math.max(2, yOf(b) - yOf(a))} rx={Math.min(3, bw / 2)} fill={r.sleep != null && r.sleep < 6 ? 'var(--warn)' : 'var(--down)'}><title>{`${fmtShort(noon(r.date))}: ${r.bed_time}–${r.wake_time}`}</title></rect>;
        })}
        {ticks.map((i) => <text key={i} x={L + slot * i + slot / 2} y={H - 4} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>{fmtShort(noon(rows[i].date))}</text>)}
      </svg>
      <p className="muted small">Cada barra vai da hora em que você deitou até a hora em que acordou. Barras alinhadas indicam rotina regular.</p>
    </section>
  );
}
