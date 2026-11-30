import { useEffect, useMemo, useState } from 'react';
import { api, useLoad } from '../api.js';
import { ENERGY, HabitsToday, LEVELS, MedsToday, SCALES, Scale, moodSummary } from '../components/Health.jsx';
import MoodChart, { ChartLegend } from '../components/MoodChart.jsx';
import { adherence, sleepBetween } from '../data/logic.js';
import { Measurements } from './Progress.jsx';
import { addDays, dateKey, fmtHours } from '../util.js';

const noon = (date) => `${date}T12:00`;
const fmtDay = (date, opts = { weekday: 'short', day: '2-digit', month: '2-digit' }) => new Date(noon(date)).toLocaleDateString('pt-BR', opts);
const EMPTY = { depression: null, elevation: null, irritability: null, anxiety: null, energy: null, bed_time: '', wake_time: '', sleep_hours: '', alcohol: false, note: '' };
const DAYS = 30;
export const lastDays = (n, end = new Date()) => Array.from({ length: n }, (_, i) => dateKey(addDays(end, i - n + 1)));

function download(name, type, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

function exportCsv(entries) {
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const dec = (v) => (v == null ? '' : String(v).replace('.', ','));
  const rows = [['data', 'depressao_0a3', 'elevacao_0a3', 'irritabilidade_0a3', 'ansiedade_0a3', 'energia_-2a2', 'deitou', 'acordou', 'sono_horas', 'alcool', 'anotacao'],
    ...entries.map((m) => [m.date, m.depression, m.elevation, m.irritability, m.anxiety, m.energy ?? '', m.bed_time ?? '', m.wake_time ?? '', dec(m.sleep_hours), m.alcohol ? 'sim' : 'nao', m.note])];
  download(`humor-${dateKey(new Date())}.csv`, 'text/csv;charset=utf-8', '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n'));
}

/** Arquivo de calendário com um lembrete diário para cada horário de medicação. */
function exportIcs(meds) {
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  const day = dateKey(new Date()).replace(/-/g, '');
  const esc = (t) => String(t).replace(/[\;,]/g, (c) => `\\${c}`);
  const events = meds.filter((m) => m.active && !m.as_needed).flatMap((m) => m.times.map((t) => [
    'BEGIN:VEVENT',
    `UID:treinos-med-${m.id}-${t.replace(':', '')}@treinos`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${day}T${t.replace(':', '')}00`, // horário local do aparelho
    'DURATION:PT5M',
    'RRULE:FREQ=DAILY',
    `SUMMARY:${esc(`Medicação: ${m.name}${m.dose ? ` ${m.dose}` : ''}`)}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(`Hora de tomar ${m.name}`)}`, 'TRIGGER:PT0M', 'END:VALARM',
    'END:VEVENT',
  ].join('\r\n')));
  download('lembretes-medicacoes.ics', 'text/calendar;charset=utf-8', ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//treinos//pt-BR', ...events, 'END:VCALENDAR'].join('\r\n'));
}

function Overview({ version }) {
  const days = useMemo(() => lastDays(DAYS), []);
  const { data: entries } = useLoad('/mood', [version]);
  const { data: meds } = useLoad('/medications', [version]);
  const { data: logs } = useLoad(`/medication-logs?since=${days[0]}`, [version]);
  const { data: events } = useLoad('/medication-events', [version]);
  const { data: workouts } = useLoad('/workouts');
  return (
    <div className="card stack">
      <div className="row between">
        <b>Últimos {DAYS} dias</b>
        <a className="btn sm" href="#/saude/relatorio">Relatório para consulta</a>
      </div>
      <MoodChart days={days} entries={entries ?? []} meds={meds ?? []} logs={logs ?? []} workouts={workouts ?? []} events={events ?? []} />
      <ChartLegend />
    </div>
  );
}

function Mood({ onChange }) {
  const today = dateKey(new Date());
  const { data: entries, error, reload } = useLoad('/mood');
  const [date, setDate] = useState(today);
  const [form, setForm] = useState(EMPTY);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Ao trocar a data (ou recarregar), mostra o que já está registrado naquele dia.
  useEffect(() => {
    const e = entries?.find((m) => m.date === date);
    setForm(e ? { ...EMPTY, ...e, sleep_hours: e.sleep_hours ?? '', bed_time: e.bed_time ?? '', wake_time: e.wake_time ?? '' } : EMPTY);
  }, [entries, date]);

  const complete = SCALES.every((s) => form[s.key] !== null);
  const computed = sleepBetween(form.bed_time, form.wake_time);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  // Ao mudar os horários, as horas passam a ser calculadas por eles.
  const setTime = (key) => (e) => setForm({ ...form, [key]: e.target.value, sleep_hours: '' });
  const save = async (e) => {
    e.preventDefault();
    try {
      await api('/mood', { method: 'POST', body: { ...form, date } });
      setErr('');
      setMsg('Registro salvo.');
      setTimeout(() => setMsg(''), 2500);
      reload();
      onChange?.();
    } catch (x) { setErr(x.message); }
  };
  const recent = [...(entries ?? [])].reverse().slice(0, 10);

  return (
    <>
      <form className="card stack" onSubmit={save}>
        <label className="field">Dia<input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} required /></label>
        {SCALES.map((s) => <Scale key={s.key} label={s.label} hint={s.hint} value={form[s.key]} onChange={(v) => setForm({ ...form, [s.key]: v })} />)}
        <p className="muted small">Leve: perceptível, sem atrapalhar a rotina. Moderado: atrapalha a rotina. Grave: impede a rotina.</p>
        <Scale label="Energia" hint="opcional" levels={ENERGY} optional value={form.energy} onChange={(v) => setForm({ ...form, energy: v })} />
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <label className="field grow">Deitou<input type="time" value={form.bed_time} onChange={setTime('bed_time')} /></label>
          <label className="field grow">Acordou<input type="time" value={form.wake_time} onChange={setTime('wake_time')} /></label>
          <label className="field grow">Horas de sono
            <input type="number" step="0.25" min="0" max="24" inputMode="decimal" value={form.sleep_hours} onChange={set('sleep_hours')} placeholder={computed != null ? fmtHours(computed) : 'ex.: 7,5'} />
          </label>
        </div>
        {computed != null && form.sleep_hours === '' && <p className="muted small">Pelos horários: {fmtHours(computed)} h de sono. Preencha o campo para corrigir.</p>}
        <label className="row"><input type="checkbox" style={{ width: 20, minHeight: 20 }} checked={form.alcohol} onChange={(e) => setForm({ ...form, alcohol: e.target.checked })} /> Álcool ou outras substâncias</label>
        <label className="field">Anotação (opcional)
          <textarea value={form.note} onChange={set('note')} maxLength={1000} placeholder="Eventos do dia, estresse, mudanças de rotina…" />
        </label>
        {(error || err) && <p className="error small" role="alert">{error?.message || err}</p>}
        {msg && <p className="small" role="status" style={{ color: 'var(--accent)' }}>{msg}</p>}
        <button className="btn primary" disabled={!complete}>{complete ? 'Salvar registro' : 'Preencha as quatro escalas'}</button>
      </form>

      {entries?.length > 0 && (
        <div className="card stack">
          <div className="row between">
            <b>Registros recentes</b>
            <button className="btn sm" onClick={() => exportCsv(entries)}>Exportar CSV</button>
          </div>
          <div className="list">
            {recent.map((m) => (
              <div key={m.id} className="list-item" style={{ padding: '8px 0' }}>
                <button className="grow" style={{ background: 'none', border: 0, textAlign: 'left', padding: 0 }} onClick={() => { setDate(m.date); document.getElementById('humor')?.scrollIntoView({ behavior: 'smooth' }); }} title="Editar este dia">
                  <span className="tabnum">{fmtDay(m.date)}</span>
                  <span className="muted small" style={{ display: 'block' }}>
                    {moodSummary(m)}{m.bed_time && m.wake_time ? ` (${m.bed_time}–${m.wake_time})` : ''}{m.irritability ? ` · Irritabilidade: ${LEVELS[m.irritability].toLowerCase()}` : ''}{m.anxiety ? ` · Ansiedade: ${LEVELS[m.anxiety].toLowerCase()}` : ''}{m.energy != null ? ` · Energia: ${ENERGY[m.energy + 2].label.toLowerCase()}` : ''}{m.alcohol ? ' · Álcool/substâncias' : ''}
                  </span>
                  {m.note && <span className="small" style={{ display: 'block' }}>{m.note}</span>}
                </button>
                <button className="icon-btn" aria-label={`Excluir registro de ${m.date}`} onClick={async () => { if (window.confirm('Excluir este registro de humor?')) { await api(`/mood/${m.id}`, { method: 'DELETE' }); reload(); onChange?.(); } }}>✕</button>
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

function MedicationHistory({ version, onChange }) {
  const { data: events, error } = useLoad('/medication-events', [version]);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ date: dateKey(new Date()), medication_name: '', description: '' });
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try { await api('/medication-events', { method: 'POST', body: form }); setAdding(false); setErr(''); setForm({ ...form, medication_name: '', description: '' }); onChange(); } catch (x) { setErr(x.message); }
  };
  const list = [...(events ?? [])].reverse();
  return (
    <div className="card stack">
      <div className="row between">
        <b>Histórico de mudanças</b>
        <button className="btn sm" onClick={() => setAdding(!adding)}>+ Anotar</button>
      </div>
      <p className="muted small">Início, mudanças de dose e pausas entram aqui sozinhos e aparecem como linhas tracejadas no gráfico.</p>
      {adding && (
        <form className="stack" onSubmit={submit}>
          <div className="row">
            <label className="field" style={{ width: 150 }}>Data<input type="date" value={form.date} max={dateKey(new Date())} onChange={(e) => setForm({ ...form, date: e.target.value })} required /></label>
            <label className="field grow">Medicação<input value={form.medication_name} onChange={(e) => setForm({ ...form, medication_name: e.target.value })} required maxLength={80} /></label>
          </div>
          <label className="field">O que mudou<input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="ex.: dose reduzida por orientação médica" required maxLength={300} /></label>
          {err && <p className="error small" role="alert">{err}</p>}
          <button className="btn primary">Salvar anotação</button>
        </form>
      )}
      {error && <p className="error small">{error.message}</p>}
      {events && list.length === 0 && <p className="muted small">Nenhuma mudança registrada.</p>}
      <div className="list">
        {list.slice(0, 15).map((e) => (
          <div key={e.id} className="list-item" style={{ padding: '8px 0' }}>
            <span className="grow">
              <span className="tabnum small muted">{fmtDay(e.date, { day: '2-digit', month: '2-digit', year: '2-digit' })}</span> <b>{e.medication_name}</b>
              <span className="small" style={{ display: 'block' }}>{e.description}</span>
            </span>
            <button className="icon-btn" aria-label="Excluir anotação" onClick={async () => { if (window.confirm('Excluir esta entrada do histórico?')) { await api(`/medication-events/${e.id}`, { method: 'DELETE' }); onChange(); } }}>✕</button>
          </div>
        ))}
      </div>
    </div>
  );
}

function Medications({ version, bump }) {
  const today = dateKey(new Date());
  const weekAgo = dateKey(addDays(new Date(), -6));
  const { data: meds, error } = useLoad('/medications', [version]);
  const { data: logs } = useLoad(`/medication-logs?since=${weekAgo}`, [version]);
  const [editing, setEditing] = useState(null); // null | 'new' | id
  const saved = () => { setEditing(null); bump(); };
  const week = useMemo(() => (meds && logs ? adherence(meds, logs, weekAgo, today) : null), [meds, logs, weekAgo, today]);
  const scheduled = (meds ?? []).some((m) => m.active && !m.as_needed);

  const toggle = async (m) => { await api(`/medications/${m.id}`, { method: 'PUT', body: { ...m, active: !m.active } }); bump(); };
  const remove = async (m) => {
    if (!window.confirm(`Excluir "${m.name}" e todo o histórico de doses? Para só interromper o uso, prefira Pausar.`)) return;
    await api(`/medications/${m.id}`, { method: 'DELETE' });
    bump();
  };

  return (
    <>
      <MedsToday version={version} onChange={bump} />
      {week?.percent != null && (
        <div className="stat"><b>{week.percent}%</b><span>das doses com horário fixo tomadas nos últimos 7 dias ({week.done} de {week.expected})</span></div>
      )}
      <div className="row between">
        <b>Minhas medicações</b>
        <button className="btn sm" onClick={() => setEditing('new')}>+ Nova</button>
      </div>
      {error && <p className="error small">{error.message}</p>}
      {editing === 'new' && <MedicationForm onSaved={saved} onCancel={() => setEditing(null)} />}
      {meds?.length === 0 && editing !== 'new' && <p className="empty">Cadastre as medicações que você usa para marcar as doses de cada dia.</p>}
      {(meds ?? []).map((m) => (editing === m.id ? (
        <MedicationForm key={m.id} initial={m} onSaved={saved} onCancel={() => setEditing(null)} />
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
      {scheduled && (
        <div className="card stack">
          <b>Lembretes no celular</b>
          <p className="muted small">Baixe um arquivo de calendário com um alarme diário para cada horário e abra-o no celular: o próprio calendário do aparelho passa a avisar, mesmo com o app fechado. Se os horários mudarem, apague os eventos antigos e baixe de novo.</p>
          <button className="btn" onClick={() => exportIcs(meds)}>Baixar lembretes (.ics)</button>
        </div>
      )}
      <MedicationHistory version={version} onChange={bump} />
    </>
  );
}

function Habits({ version, bump }) {
  const weekAgo = dateKey(addDays(new Date(), -6));
  const { data: habits, error } = useLoad('/habits', [version]);
  const { data: logs } = useLoad(`/habit-logs?since=${weekAgo}`, [version]);
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  const add = async (e) => {
    e.preventDefault();
    try { await api('/habits', { method: 'POST', body: { name } }); setName(''); setErr(''); bump(); } catch (x) { setErr(x.message); }
  };
  return (
    <>
      <HabitsToday version={version} onChange={bump} />
      <form className="row" onSubmit={add}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Novo hábito (ex.: beber 2 L de água)" aria-label="Nome do novo hábito" maxLength={60} required />
        <button className="btn">Adicionar</button>
      </form>
      {(error || err) && <p className="error small" role="alert">{error?.message || err}</p>}
      {(habits ?? []).map((h) => (
        <div key={h.id} className="card row between" style={{ opacity: h.active ? 1 : 0.6 }}>
          <span className="grow">
            <b className="truncate" style={{ display: 'block' }}>{h.name}</b>
            <span className="muted small">{(logs ?? []).filter((l) => l.habit_id === h.id).length} de 7 dias{h.active ? '' : ' · pausado'}</span>
          </span>
          <button className="btn sm" onClick={async () => { await api(`/habits/${h.id}`, { method: 'PUT', body: { ...h, active: !h.active } }); bump(); }}>{h.active ? 'Pausar' : 'Retomar'}</button>
          <button className="icon-btn" aria-label={`Excluir hábito ${h.name}`} onClick={async () => { if (window.confirm(`Excluir o hábito "${h.name}" e seu histórico?`)) { await api(`/habits/${h.id}`, { method: 'DELETE' }); bump(); } }}>✕</button>
        </div>
      ))}
    </>
  );
}

export default function Health() {
  // Qualquer alteração em uma seção atualiza as demais (gráfico, adesão, listas).
  const [version, setVersion] = useState(0);
  const bump = () => setVersion((v) => v + 1);
  return (
    <>
      <h1>Saúde</h1>
      <Overview version={version} />
      <p className="section-title" id="humor">Humor e sono</p>
      <Mood onChange={bump} />
      <p className="section-title">Medicações</p>
      <Medications version={version} bump={bump} />
      <p className="section-title">Hábitos</p>
      <Habits version={version} bump={bump} />
      <p className="section-title">Medidas corporais</p>
      <Measurements />
      <p className="muted small center" style={{ marginTop: 8 }}>
        Este registro apoia o acompanhamento com seu médico e não substitui avaliação profissional.<br />
        Em crise, ligue 188 (CVV, 24h) ou 192 (SAMU).
      </p>
    </>
  );
}
