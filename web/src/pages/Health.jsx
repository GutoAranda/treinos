import { useEffect, useMemo, useState } from 'react';
import { api, useLoad } from '../api.js';
import { LEVELS, MedsToday, SCALES, Scale, moodSummary } from '../components/Health.jsx';
import { adherence } from '../data/logic.js';
import { Measurements } from './Progress.jsx';
import { addDays, dateKey, fmtShort } from '../util.js';

const noon = (date) => `${date}T12:00`;

const EMPTY = { depression: null, elevation: null, irritability: null, anxiety: null, sleep_hours: '', alcohol: false, note: '' };
const DAYS = 30;

/** Gráfico de humor: elevação para cima, depressão para baixo e horas de sono, dia a dia. */
function MoodChart({ entries }) {
  const byDate = new Map(entries.map((m) => [m.date, m]));
  const days = Array.from({ length: DAYS }, (_, i) => dateKey(addDays(new Date(), i - DAYS + 1)));
  const W = 340, L = 30, R = 6, slot = (W - L - R) / DAYS, bw = slot * 0.7;
  const mid = 52, unit = 14; // linha de base do humor e altura de cada nível
  const sleepTop = 112, sleepH = 44, maxSleep = 12;
  const x = (i) => L + slot * i + (slot - bw) / 2;
  return (
    <svg className="chart" viewBox={`0 0 ${W} 178`} role="img" aria-label={`Humor e sono nos últimos ${DAYS} dias`}>
      {[-3, 0, 3].map((v) => <line key={v} className="grid" x1={L} x2={W - R} y1={mid - v * unit} y2={mid - v * unit} />)}
      <text x={L - 4} y={mid - 3 * unit + 3} textAnchor="end">+3</text>
      <text x={L - 4} y={mid + 3} textAnchor="end">0</text>
      <text x={L - 4} y={mid + 3 * unit + 3} textAnchor="end">−3</text>
      <line className="grid" x1={L} x2={W - R} y1={sleepTop + sleepH} y2={sleepTop + sleepH} />
      <line className="grid" x1={L} x2={W - R} y1={sleepTop + sleepH * (1 - 8 / maxSleep)} y2={sleepTop + sleepH * (1 - 8 / maxSleep)} strokeDasharray="2 3" />
      <text x={L - 4} y={sleepTop + sleepH * (1 - 8 / maxSleep) + 3} textAnchor="end">8h</text>
      <text x={L - 4} y={sleepTop + sleepH + 3} textAnchor="end">0</text>
      {days.map((d, i) => {
        const m = byDate.get(d);
        if (!m) return null;
        const sleep = m.sleep_hours == null ? null : Math.min(maxSleep, m.sleep_hours);
        return (
          <g key={d}>
            <title>{`${fmtShort(noon(d))} — ${moodSummary(m)}`}</title>
            {m.elevation > 0 && <rect x={x(i)} y={mid - m.elevation * unit} width={bw} height={m.elevation * unit} rx="1.5" fill="var(--up)" />}
            {m.depression > 0 && <rect x={x(i)} y={mid} width={bw} height={m.depression * unit} rx="1.5" fill="var(--down)" />}
            {m.elevation === 0 && m.depression === 0 && <circle cx={x(i) + bw / 2} cy={mid} r="2" fill="var(--accent)" />}
            {sleep != null && <rect x={x(i)} y={sleepTop + sleepH * (1 - sleep / maxSleep)} width={bw} height={Math.max(1, sleepH * (sleep / maxSleep))} rx="1.5" fill="var(--muted)" />}
          </g>
        );
      })}
      {[0, 10, 20, DAYS - 1].map((i) => <text key={i} x={x(i) + bw / 2} y={172} textAnchor={i === 0 ? 'start' : i === DAYS - 1 ? 'end' : 'middle'}>{fmtShort(noon(days[i]))}</text>)}
    </svg>
  );
}

function exportCsv(entries) {
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['data', 'depressao_0a3', 'elevacao_0a3', 'irritabilidade_0a3', 'ansiedade_0a3', 'sono_horas', 'alcool', 'anotacao'],
    ...entries.map((m) => [m.date, m.depression, m.elevation, m.irritability, m.anxiety, m.sleep_hours == null ? '' : String(m.sleep_hours).replace('.', ','), m.alcohol ? 'sim' : 'nao', m.note])];
  const blob = new Blob(['﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `humor-${dateKey(new Date())}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function Mood() {
  const today = dateKey(new Date());
  const { data: entries, error, reload } = useLoad('/mood');
  const [date, setDate] = useState(today);
  const [form, setForm] = useState(EMPTY);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Ao trocar a data (ou recarregar), mostra o que já está registrado naquele dia.
  useEffect(() => {
    const e = entries?.find((m) => m.date === date);
    setForm(e ? { ...e, sleep_hours: e.sleep_hours ?? '' } : EMPTY);
  }, [entries, date]);

  const complete = SCALES.every((s) => form[s.key] !== null);
  const save = async (e) => {
    e.preventDefault();
    try {
      await api('/mood', { method: 'POST', body: { ...form, date } });
      setErr('');
      setMsg('Registro salvo.');
      setTimeout(() => setMsg(''), 2500);
      reload();
    } catch (x) { setErr(x.message); }
  };
  const recent = [...(entries ?? [])].reverse().slice(0, 10);

  return (
    <>
      <form className="card stack" onSubmit={save}>
        <label className="field">Dia<input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} required /></label>
        {SCALES.map((s) => <Scale key={s.key} label={s.label} hint={s.hint} value={form[s.key]} onChange={(v) => setForm({ ...form, [s.key]: v })} />)}
        <p className="muted small">Leve: perceptível, sem atrapalhar a rotina. Moderado: atrapalha a rotina. Grave: impede a rotina.</p>
        <div className="row">
          <label className="field" style={{ width: 150 }}>Horas de sono
            <input type="number" step="0.5" min="0" max="24" inputMode="decimal" value={form.sleep_hours} onChange={(e) => setForm({ ...form, sleep_hours: e.target.value })} placeholder="ex.: 7,5" />
          </label>
          <label className="row grow" style={{ alignSelf: 'flex-end', minHeight: 40 }}>
            <input type="checkbox" style={{ width: 20, minHeight: 20 }} checked={form.alcohol} onChange={(e) => setForm({ ...form, alcohol: e.target.checked })} /> Álcool ou outras substâncias
          </label>
        </div>
        <label className="field">Anotação (opcional)
          <textarea value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={1000} placeholder="Eventos do dia, estresse, mudanças de rotina…" />
        </label>
        {(error || err) && <p className="error small" role="alert">{error?.message || err}</p>}
        {msg && <p className="small" role="status" style={{ color: 'var(--accent)' }}>{msg}</p>}
        <button className="btn primary" disabled={!complete}>{complete ? 'Salvar registro' : 'Preencha as quatro escalas'}</button>
      </form>

      {entries?.length > 0 && (
        <div className="card stack">
          <div className="row between">
            <b>Últimos {DAYS} dias</b>
            <button className="btn sm" onClick={() => exportCsv(entries)}>Exportar CSV</button>
          </div>
          <MoodChart entries={entries} />
          <p className="small muted">
            <span style={{ color: 'var(--up)' }}>■</span> elevação (para cima) · <span style={{ color: 'var(--down)' }}>■</span> depressão (para baixo) · <span>■</span> horas de sono
          </p>
          <div className="list">
            {recent.map((m) => (
              <div key={m.id} className="list-item" style={{ padding: '8px 0' }}>
                <button className="grow" style={{ background: 'none', border: 0, textAlign: 'left', padding: 0 }} onClick={() => { setDate(m.date); window.scrollTo({ top: 0, behavior: 'smooth' }); }} title="Editar este dia">
                  <span className="tabnum">{new Date(noon(m.date)).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })}</span>
                  <span className="muted small" style={{ display: 'block' }}>
                    {moodSummary(m)}{m.irritability ? ` · Irritabilidade: ${LEVELS[m.irritability].toLowerCase()}` : ''}{m.anxiety ? ` · Ansiedade: ${LEVELS[m.anxiety].toLowerCase()}` : ''}{m.alcohol ? ' · Álcool/substâncias' : ''}
                  </span>
                  {m.note && <span className="small" style={{ display: 'block' }}>{m.note}</span>}
                </button>
                <button className="icon-btn" aria-label={`Excluir registro de ${m.date}`} onClick={async () => { if (window.confirm('Excluir este registro de humor?')) { await api(`/mood/${m.id}`, { method: 'DELETE' }); reload(); } }}>✕</button>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

function MedicationForm({ initial, onSaved, onCancel }) {
  const [form, setForm] = useState(initial ?? { name: '', dose: '', times: ['08:00'], as_needed: false, active: true });
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try {
      await api(initial?.id ? `/medications/${initial.id}` : '/medications', { method: initial?.id ? 'PUT' : 'POST', body: form });
      onSaved();
    } catch (x) { setError(x.message); }
  };
  const setTime = (i, v) => setForm({ ...form, times: form.times.map((t, j) => (j === i ? v : t)) });
  return (
    <form className="card stack" onSubmit={submit}>
      <div className="row">
        <label className="field grow">Nome<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={80} autoFocus /></label>
        <label className="field" style={{ width: 120 }}>Dose<input value={form.dose} onChange={(e) => setForm({ ...form, dose: e.target.value })} placeholder="50 mg" maxLength={60} /></label>
      </div>
      <label className="row"><input type="checkbox" style={{ width: 20, minHeight: 20 }} checked={form.as_needed} onChange={(e) => setForm({ ...form, as_needed: e.target.checked, times: form.times.length ? form.times : ['08:00'] })} /> Uso apenas se necessário (sem horário fixo)</label>
      {!form.as_needed && (
        <div className="stack" style={{ gap: 8 }}>
          <span className="small muted">Horários</span>
          {form.times.map((t, i) => (
            <div key={i} className="row">
              <input type="time" value={t} onChange={(e) => setTime(i, e.target.value)} aria-label={`Horário ${i + 1}`} required />
              <button type="button" className="icon-btn" disabled={form.times.length === 1} aria-label={`Remover horário ${i + 1}`} onClick={() => setForm({ ...form, times: form.times.filter((_, j) => j !== i) })}>✕</button>
            </div>
          ))}
          <button type="button" className="btn sm" onClick={() => setForm({ ...form, times: [...form.times, '20:00'] })}>+ Adicionar horário</button>
        </div>
      )}
      {error && <p className="error small" role="alert">{error}</p>}
      <div className="row">
        <button type="button" className="btn grow" onClick={onCancel}>Cancelar</button>
        <button className="btn primary grow">Salvar medicação</button>
      </div>
    </form>
  );
}

function Medications() {
  const today = dateKey(new Date());
  const weekAgo = dateKey(addDays(new Date(), -6));
  const [version, setVersion] = useState(0);
  const { data: meds, error } = useLoad('/medications', [version]);
  const [tick, setTick] = useState(0); // doses marcadas em "Medicações de hoje" atualizam a adesão
  const { data: logs } = useLoad(`/medication-logs?since=${weekAgo}`, [version, tick]);
  const [editing, setEditing] = useState(null); // null | 'new' | id
  const bump = () => { setEditing(null); setVersion((v) => v + 1); };
  const week = useMemo(() => (meds && logs ? adherence(meds, logs, weekAgo, today) : null), [meds, logs, weekAgo, today]);

  const toggle = async (m) => { await api(`/medications/${m.id}`, { method: 'PUT', body: { ...m, active: !m.active } }); bump(); };
  const remove = async (m) => {
    if (!window.confirm(`Excluir "${m.name}" e todo o histórico de doses? Para só interromper o uso, prefira Pausar.`)) return;
    await api(`/medications/${m.id}`, { method: 'DELETE' });
    bump();
  };

  return (
    <>
      <MedsToday version={version} onChange={() => setTick((t) => t + 1)} />
      {week?.percent != null && (
        <div className="stat"><b>{week.percent}%</b><span>das doses com horário fixo tomadas nos últimos 7 dias ({week.done} de {week.expected})</span></div>
      )}
      <div className="row between">
        <b>Minhas medicações</b>
        <button className="btn sm" onClick={() => setEditing('new')}>+ Nova</button>
      </div>
      {error && <p className="error small">{error.message}</p>}
      {editing === 'new' && <MedicationForm onSaved={bump} onCancel={() => setEditing(null)} />}
      {meds?.length === 0 && editing !== 'new' && <p className="empty">Cadastre as medicações que você usa para marcar as doses de cada dia.</p>}
      {(meds ?? []).map((m) => (editing === m.id ? (
        <MedicationForm key={m.id} initial={m} onSaved={bump} onCancel={() => setEditing(null)} />
      ) : (
        <div key={m.id} className="card stack" style={{ opacity: m.active ? 1 : 0.6 }}>
          <div>
            <b>{m.name}</b>{m.dose ? <span className="muted"> · {m.dose}</span> : null} {!m.active && <span className="tag">pausada</span>}
            <p className="muted small tabnum">{m.as_needed ? 'Se necessário' : m.times.join(' · ')}</p>
          </div>
          <div className="row">
            <button className="btn sm" onClick={() => setEditing(m.id)}>Editar</button>
            <button className="btn sm" onClick={() => toggle(m)}>{m.active ? 'Pausar' : 'Retomar'}</button>
            <button className="btn sm ghost danger" onClick={() => remove(m)}>Excluir</button>
          </div>
        </div>
      )))}
    </>
  );
}

export default function Health() {
  return (
    <>
      <h1>Saúde</h1>
      <p className="section-title">Humor</p>
      <Mood />
      <p className="section-title">Medicações</p>
      <Medications />
      <p className="section-title">Medidas corporais</p>
      <Measurements />
      <p className="muted small center" style={{ marginTop: 8 }}>
        Este registro apoia o acompanhamento com seu médico e não substitui avaliação profissional.<br />
        Em crise, ligue 188 (CVV, 24h) ou 192 (SAMU).
      </p>
    </>
  );
}
