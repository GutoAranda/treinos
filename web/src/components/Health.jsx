import { useState } from 'react';
import { api, useLoad } from '../api.js';
import { addDays, dateKey, fmtHours } from '../util.js';
import { habitStatus } from '../data/health-insights.js';

export const LEVELS = ['Nenhum', 'Leve', 'Moderado', 'Grave'];
export const SCALES = [
  { key: 'depression', label: 'Depressão', hint: 'Tristeza, falta de energia ou de interesse' },
  { key: 'elevation', label: 'Elevação', hint: 'Euforia, aceleração, energia ou confiança acima do normal' },
  { key: 'irritability', label: 'Irritabilidade', hint: '' },
  { key: 'anxiety', label: 'Ansiedade', hint: '' },
];

export const ENERGY = [
  { value: -2, label: 'Muito baixa' }, { value: -1, label: 'Baixa' }, { value: 0, label: 'Normal' }, { value: 1, label: 'Alta' }, { value: 2, label: 'Muito alta' },
];
const SEVERITY = LEVELS.map((label, value) => ({ value, label }));

/** Grupo de botões de escolha única. Com optional, tocar de novo na opção marcada limpa a resposta. */
export function Scale({ label, hint, value, onChange, levels = SEVERITY, optional = false }) {
  return (
    <div>
      <div className="small"><b>{label}</b>{hint && <span className="muted"> · {hint}</span>}</div>
      <div className="scale" role="radiogroup" aria-label={label} style={{ gridTemplateColumns: `repeat(${levels.length}, 1fr)` }}>
        {levels.map((l) => (
          <button key={l.value} type="button" role="radio" aria-checked={value === l.value}
            className={value === l.value ? `on${levels === SEVERITY ? ` l${l.value}` : ''}` : ''}
            onClick={() => onChange(optional && value === l.value ? null : l.value)}>
            {l.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export const moodSummary = (m) => (m.sleepOnly ? `Sono: ${fmtHours(m.sleep_hours)} h` : moodLine(m));
const moodLine = (m) => [
  `Depressão: ${LEVELS[m.depression].toLowerCase()}`,
  `Elevação: ${LEVELS[m.elevation].toLowerCase()}`,
  m.sleep_hours != null && `Sono: ${fmtHours(m.sleep_hours)} h`,
].filter(Boolean).join(' · ');

/** Medicações de hoje: marca cada horário previsto e registra doses avulsas. */
const dayName = (key) => (key === dateKey(new Date()) ? 'hoje' : key === dateKey(addDays(new Date(), -1)) ? 'ontem' : new Date(`${key}T12:00`).toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' }));

/** Medicações de um dia (hoje, por padrão): marca e desmarca as doses daquele dia. */
export function MedsToday({ hideWhenEmpty = false, version = 0, onChange, date = null }) {
  const today = date ?? dateKey(new Date());
  const { data: meds, error } = useLoad('/medications', [version]);
  const { data: logs, reload } = useLoad(`/medication-logs?since=${today}`, [version, today]);
  const [err, setErr] = useState('');
  const active = (meds ?? []).filter((m) => m.active);
  if (hideWhenEmpty && !error && active.length === 0) return null;

  const act = async (fn) => { try { await fn(); setErr(''); reload(); onChange?.(); } catch (e) { setErr(e.message); } };
  const todayLogs = (logs ?? []).filter((l) => l.date === today);
  const slots = active.filter((m) => !m.as_needed)
    .flatMap((m) => m.times.map((t) => ({ m, t, log: todayLogs.find((l) => l.medication_id === m.id && l.slot === t) })))
    .sort((a, b) => a.t.localeCompare(b.t));
  const taken = slots.filter((s) => s.log).length;

  return (
    <div className="card stack tight">
      <div className="card-title">
        <h2>Medicações{date && today !== dateKey(new Date()) ? <span className="muted"> · {dayName(today)}</span> : null}</h2>
        {slots.length > 0 && <span className={`tag tabnum${taken === slots.length ? ' ok' : ''}`}>{taken}/{slots.length} tomadas</span>}
      </div>
      {(error || err) && <p className="error small">{error?.message || err}</p>}
      {meds && active.length === 0 && <p className="muted small">Nenhuma medicação ativa. Cadastre em Saúde → Medicações.</p>}
      <div className="list">
        {slots.map(({ m, t, log }) => (
          <button key={`${m.id}-${t}`} className="list-item" aria-pressed={!!log} disabled={!logs}
            onClick={() => act(() => (log ? api(`/medication-logs/${log.id}`, { method: 'DELETE' }) : api('/medication-logs', { method: 'POST', body: { medication_id: m.id, date: today, slot: t } })))}>
            <span className={`check${log ? ' on' : ''}`}>{log ? '✓' : ''}</span>
            <span className="tabnum muted">{t}</span>
            <span className="grow truncate">{m.name}{m.dose ? <span className="muted"> · {m.dose}</span> : null}</span>
          </button>
        ))}
        {active.filter((m) => m.as_needed).map((m) => {
          const mine = todayLogs.filter((l) => l.medication_id === m.id);
          return (
            <div key={m.id} className="list-item" style={{ flexWrap: 'wrap' }}>
              <span className="grow" style={{ minWidth: '55%' }}>
                <span className="truncate" style={{ display: 'block' }}>{m.name}{m.dose ? <span className="muted"> · {m.dose}</span> : null}</span>
                <span className="muted small tabnum">
                  {mine.length ? `${dayName(today).replace(/^./, (c) => c.toUpperCase())}: ${mine.map((l) => new Date(l.taken_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })).join(', ')}` : `Se necessário · nenhuma dose ${dayName(today)}`}
                </span>
              </span>
              {mine.length > 0 && <button className="btn sm ghost" onClick={() => act(() => api(`/medication-logs/${mine.at(-1).id}`, { method: 'DELETE' }))}>Desfazer</button>}
              <button className="btn sm" onClick={() => act(() => api('/medication-logs', { method: 'POST', body: { medication_id: m.id, date: today } }))}>Registrar dose</button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Hábitos de hoje: marca e desmarca com um toque. */
export function HabitsToday({ hideWhenEmpty = false, version = 0, onChange, date = null }) {
  const today = date ?? dateKey(new Date());
  const { data: habits, error } = useLoad('/habits', [version]);
  // Um dia antigo (do Diário) também precisa dos registros dele, não só dos últimos 120 dias.
  const since = [today, dateKey(addDays(new Date(), -120))].sort()[0];
  const { data: logs, reload } = useLoad(`/habit-logs?since=${since}`, [version, since]);
  const { data: prefs } = useLoad('/settings', [version]);
  const [err, setErr] = useState('');
  const active = (habits ?? []).filter((h) => h.active);
  if (hideWhenEmpty && !error && active.length === 0) return null;
  const toggle = async (h, log) => {
    try {
      await (log ? api(`/habit-logs/${log.id}`, { method: 'DELETE' }) : api('/habit-logs', { method: 'POST', body: { habit_id: h.id, date: today } }));
      setErr(''); reload(); onChange?.();
    } catch (e) { setErr(e.message); }
  };
  const done = active.filter((h) => (logs ?? []).some((l) => l.habit_id === h.id && l.date === today)).length;
  return (
    <div className="card stack tight">
      <div className="card-title">
        <h2>Hábitos{date && today !== dateKey(new Date()) ? <span className="muted"> · {dayName(today)}</span> : null}</h2>
        {active.length > 0 && <span className={`tag tabnum${done === active.length ? ' ok' : ''}`}>{done}/{active.length} feitos</span>}
      </div>
      {(error || err) && <p className="error small">{error?.message || err}</p>}
      {habits && active.length === 0 && <p className="muted small">Nenhum hábito ativo. Cadastre em Rotina → Hábitos.</p>}
      <div className="list">
        {active.map((h) => {
          const log = (logs ?? []).find((l) => l.habit_id === h.id && l.date === today);
          return (
            <button key={h.id} className="list-item" aria-pressed={!!log} disabled={!logs} onClick={() => toggle(h, log)}>
              <span className={`check${log ? ' on' : ''}`}>{log ? '✓' : ''}</span>
              <span className="grow truncate">{h.name}</span>
              {(() => { const goal = prefs?.habit_goals?.[h.id] ?? 7; const st = habitStatus(h.id, logs ?? [], goal); return goal < 7 ? <span className={`tag tabnum${st.met ? ' ok' : ''}`}>{st.week}/{goal} na semana</span> : st.streak > 1 ? <span className="tag tabnum">{st.streak} dias</span> : null; })()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Junta o sono importado ao diário: preenche o sono dos dias com check-in que não o informaram
 * e acrescenta dias em que só há sono (marcados com sleepOnly, sem escalas de humor).
 */
export function mergeSleep(entries, sleep) {
  const logs = new Map((sleep ?? []).map((n) => [n.date, n]));
  const out = (entries ?? []).map((m) => {
    const n = logs.get(m.date);
    logs.delete(m.date);
    return m.sleep_hours == null && n ? { ...m, sleep_hours: n.hours, bed_time: m.bed_time ?? n.bed_time, wake_time: m.wake_time ?? n.wake_time } : m;
  });
  for (const n of logs.values()) out.push({ id: `sono-${n.date}`, date: n.date, sleepOnly: true, sleep_hours: n.hours, bed_time: n.bed_time, wake_time: n.wake_time });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
