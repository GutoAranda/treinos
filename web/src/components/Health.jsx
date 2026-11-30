import { useState } from 'react';
import { api, useLoad } from '../api.js';
import { dateKey } from '../util.js';

export const LEVELS = ['Nenhum', 'Leve', 'Moderado', 'Grave'];
export const SCALES = [
  { key: 'depression', label: 'Depressão', hint: 'Tristeza, falta de energia ou de interesse' },
  { key: 'elevation', label: 'Elevação', hint: 'Euforia, aceleração, energia ou confiança acima do normal' },
  { key: 'irritability', label: 'Irritabilidade', hint: '' },
  { key: 'anxiety', label: 'Ansiedade', hint: '' },
];

export function Scale({ label, hint, value, onChange }) {
  return (
    <div>
      <div className="small"><b>{label}</b>{hint && <span className="muted"> · {hint}</span>}</div>
      <div className="scale" role="radiogroup" aria-label={label}>
        {LEVELS.map((name, level) => (
          <button key={level} type="button" role="radio" aria-checked={value === level} className={value === level ? `on l${level}` : ''} onClick={() => onChange(level)}>
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

export const moodSummary = (m) => [
  `Depressão: ${LEVELS[m.depression].toLowerCase()}`,
  `Elevação: ${LEVELS[m.elevation].toLowerCase()}`,
  m.sleep_hours != null && `Sono: ${String(m.sleep_hours).replace('.', ',')}h`,
].filter(Boolean).join(' · ');

/** Situação do registro de humor de hoje, com atalho para preencher. */
export function MoodToday() {
  const today = dateKey(new Date());
  const { data: entries, error } = useLoad('/mood');
  const entry = entries?.find((m) => m.date === today);
  return (
    <div className="card stack">
      <div className="row between">
        <div className="grow">
          <b>Registro de humor</b>
          <p className="muted small">{error ? '' : !entries ? 'Carregando…' : entry ? moodSummary(entry) : 'Ainda não registrado hoje.'}</p>
        </div>
        <a className={`btn sm${entries && !entry ? ' primary' : ''}`} href="#/saude">{entry ? 'Editar' : 'Registrar'}</a>
      </div>
      {error && <p className="error small">{error.message}</p>}
    </div>
  );
}

/** Medicações de hoje: marca cada horário previsto e registra doses avulsas. */
export function MedsToday({ hideWhenEmpty = false, version = 0, onChange }) {
  const today = dateKey(new Date());
  const { data: meds, error } = useLoad('/medications', [version]);
  const { data: logs, reload } = useLoad(`/medication-logs?since=${today}`, [version]);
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
    <div className="card stack">
      <div className="row between">
        <b>Medicações de hoje</b>
        {slots.length > 0 && <span className="small muted tabnum">{taken}/{slots.length} tomadas</span>}
      </div>
      {(error || err) && <p className="error small">{error?.message || err}</p>}
      {meds && active.length === 0 && <p className="muted small">Nenhuma medicação ativa. Cadastre na aba Saúde.</p>}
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
                  {mine.length ? `Hoje: ${mine.map((l) => new Date(l.taken_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })).join(', ')}` : 'Se necessário · nenhuma dose hoje'}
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
