import { useEffect, useMemo, useState } from 'react';
import { api, useLoad } from '../api.js';
import Checkin, { moodColor, moodOf, moodTitle, PRODUCTIVITY, WAKE } from '../components/Checkin.jsx';
import { ENERGY, HabitsToday, MedsToday, mergeSleep } from '../components/Health.jsx';
import { readAppleHealth } from '../data/apple-health.js';
import { nightsFromSegments, parseAppleSleep, parseSleepCsv } from '../data/logic.js';
import MoodChart, { ChartLegend } from '../components/MoodChart.jsx';
import { Patterns, Signals, SleepSchedule, useHealthRows } from '../components/HealthInsights.jsx';
import { sleepRegularity } from '../data/health-insights.js';
import Icon from '../components/Icon.jsx';
import { habitStatus, stockLeft } from '../data/health-insights.js';
import { adherence, DAY_SIGNALS, LIBIDO } from '../data/logic.js';
import { Measurements } from './Progress.jsx';
import { addDays, dateKey, fmtHours, startOfWeek } from '../util.js';
import { ask } from '../components/Dialog.jsx';

const noon = (date) => `${date}T12:00`;
const fmtDay = (date, opts = { weekday: 'short', day: '2-digit', month: '2-digit' }) => new Date(noon(date)).toLocaleDateString('pt-BR', opts);
const PERIODS = [7, 30, 90];
const DEGREE = ['nenhuma', 'leve', 'moderada', 'grave']; // irritabilidade e ansiedade são femininas
const lower = (options, v) => options.find((o) => o.value === v)?.label.toLowerCase();
const moodBar = (m) => (moodOf(m) === null ? 'linear-gradient(180deg, var(--up) 50%, var(--down) 50%)' : moodColor(moodOf(m)));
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

/** Resumo do período, linha do tempo e o detalhe do dia tocado no gráfico. */
function Overview({ version, onOpen }) {
  const [period, setPeriod] = useState(7);
  const days = useMemo(() => lastDays(period), [period]);
  const [picked, setPicked] = useState(null);
  const { data: entries } = useLoad('/mood', [version]);
  const { data: extras } = useLoad('/extras', [version]);
  const { data: meds } = useLoad('/medications', [version]);
  const { data: logs } = useLoad(`/medication-logs?since=${lastDays(90)[0]}`, [version]);
  const { data: events } = useLoad('/medication-events', [version]);
  const { data: workouts } = useLoad('/workouts');
  const { data: sleep } = useLoad('/sleep', [version]);
  const { data: dayLogs } = useLoad('/days', [version]);
  const { data: activity } = useLoad('/activity', [version]);
  const merged = useMemo(() => mergeSleep(entries, sleep), [entries, sleep]);
  const inPeriod = merged.filter((m) => m.date >= days[0]);
  const moods = inPeriod.filter((m) => !m.sleepOnly);
  const nights = inPeriod.filter((m) => m.sleep_hours != null);
  const stable = moods.filter((m) => m.depression === 0 && m.elevation === 0).length;
  const adh = meds && logs ? adherence(meds, logs, days[0], days.at(-1)) : null;
  const hasMeds = (meds ?? []).some((m) => !m.as_needed);
  // Dia em destaque: o tocado, ou o mais recente com algum registro.
  const selected = picked && days.includes(picked) ? picked : (inPeriod.at(-1)?.date ?? days.at(-1));
  const m = merged.find((e) => e.date === selected);
  const log = (dayLogs ?? []).find((d) => d.date === selected);
  const dayAdh = hasMeds && logs ? adherence(meds, logs, selected, selected) : null;
  const trained = (workouts ?? []).filter((w) => dateKey(w.started_at) === selected);
  const act = (activity ?? []).find((a) => a.date === selected);
  const actPeriod = (activity ?? []).filter((a) => a.date >= days[0] && a.steps != null);
  const changes = (events ?? []).filter((e) => e.date === selected);
  const extra = (extras ?? []).find((d) => d.date === selected)?.data ?? {};
  const facts = [
    m?.sleep_hours != null && `${fmtHours(m.sleep_hours)} h de sono${m.bed_time && m.wake_time ? ` (${m.bed_time}–${m.wake_time})` : ''}`,
    log?.wake_feeling != null && `acordou ${lower(WAKE, log.wake_feeling)}`,
    m && !m.sleepOnly && m.irritability > 0 && `irritabilidade ${DEGREE[m.irritability]}`,
    m && !m.sleepOnly && m.anxiety > 0 && `ansiedade ${DEGREE[m.anxiety]}`,
    m?.energy != null && `energia ${ENERGY[m.energy + 2].label.toLowerCase()}`,
    log?.productivity != null && `produtividade ${lower(PRODUCTIVITY, log.productivity)}`,
    m?.alcohol && 'álcool/substâncias',
    ...DAY_SIGNALS.filter((x) => (extra.signals ?? []).includes(x.key)).map((x) => x.short),
    extra.libido != null && extra.libido !== 0 && `libido ${LIBIDO.find((o) => o.value === extra.libido).label.toLowerCase()}`,
    dayAdh?.expected > 0 && `medicação ${dayAdh.done}/${dayAdh.expected}`,
    act?.steps != null && `${act.steps.toLocaleString('pt-BR')} passos`,
    (act?.resting_hr ?? act?.avg_hr) != null && (act.resting_hr != null ? `FC de repouso ${Math.round(act.resting_hr)} bpm` : `FC média ${Math.round(act.avg_hr)} bpm`),
    ...trained.map((w) => `treino: ${w.name}`),
  ].filter(Boolean);

  return (
    <section className="card stack" aria-label="Visão do período">
      <div className="card-title">
        <h2>Visão geral</h2>
        <div className="seg sm" role="group" aria-label="Período">
          {PERIODS.map((p) => <button key={p} type="button" className={period === p ? 'on' : ''} aria-pressed={period === p} onClick={() => setPeriod(p)}>{p} dias</button>)}
        </div>
      </div>

      <div className="tiles">
        <div><b>{moods.length}<small>/{period}</small></b><span>dias com registro</span></div>
        <div><b>{moods.length ? stable : '–'}</b><span>dias de humor estável</span></div>
        <div><b>{nights.length ? `${fmtHours(Math.round((nights.reduce((a, n) => a + Number(n.sleep_hours), 0) / nights.length) * 10) / 10)} h` : '–'}</b><span>sono médio</span></div>
        {hasMeds && <div><b>{adh?.percent != null ? `${adh.percent}%` : '–'}</b><span>das doses tomadas</span></div>}
        {actPeriod.length > 0 && <div><b>{Math.round(actPeriod.reduce((x, a) => x + a.steps, 0) / actPeriod.length).toLocaleString('pt-BR')}</b><span>passos por dia, em média</span></div>}
      </div>

      {entries && inPeriod.length === 0
        ? <p className="empty">Sem registros neste período. Os dias aparecem aqui conforme você faz o check-in e o checkout.</p>
        : (
          <>
            <MoodChart days={days} entries={merged} meds={meds ?? []} logs={logs ?? []} workouts={workouts ?? []} events={events ?? []} dayLogs={dayLogs ?? []} activity={activity ?? []} selected={selected} onSelect={setPicked} />
            <div className="day-detail" aria-live="polite">
              <div className="row" style={{ gap: 12, alignItems: 'stretch' }}>
                {m && !m.sleepOnly && <i className="mood-chip" style={{ background: moodBar(m), height: 'auto' }} />}
                <div className="grow">
                  <p className="eyebrow" data-cap="">{fmtDay(selected, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
                  <b>{m && !m.sleepOnly ? moodTitle(m) : 'Sem registro de humor'}</b>
                  {facts.length > 0 && <p className="muted small" data-cap="">{facts.join(' · ')}</p>}
                  {changes.map((e) => <p key={e.id} className="small" style={{ color: 'var(--danger)' }}>Mudança de medicação: {e.medication_name}, {e.description}</p>)}
                  {m?.note && <p className="small">{m.note}</p>}
                </div>
              </div>
              <button className="btn sm" onClick={() => onOpen(selected)}>Abrir este dia</button>
            </div>
            <p className="muted small">Toque em um dia do gráfico para ver o detalhe.</p>
            <ChartLegend meds={hasMeds} steps={actPeriod.length > 0} levels={(dayLogs ?? []).some((d) => d.date >= days[0] && (d.wake_feeling != null || d.productivity != null))} />
          </>
        )}
      <a className="btn block" href="#/saude/relatorio">Relatório para a consulta</a>
    </section>
  );
}

/** Dias registrados, do mais recente ao mais antigo; tocar em um dia o abre para edição. */
function Records({ version, onPick, onChange }) {
  const { data: entries } = useLoad('/mood', [version]);
  const { data: sleep } = useLoad('/sleep', [version]);
  const [all, setAll] = useState(false);
  if (!entries?.length) return null;
  const list = mergeSleep(entries, sleep).filter((m) => !m.sleepOnly).reverse();
  const shown = all ? list.slice(0, 60) : list.slice(0, 7);
  return (
    <section className="card stack tight" aria-label="Dias registrados">
      <div className="card-title"><h2>Dias registrados</h2><span className="tag tabnum">{list.length}</span></div>
      <div className="list">
        {shown.map((m) => {
          const flags = [
            m.sleep_hours != null && `${fmtHours(m.sleep_hours)} h de sono`,
            m.irritability > 0 && 'irritabilidade',
            m.anxiety > 0 && 'ansiedade',
            m.alcohol && 'álcool/substâncias',
          ].filter(Boolean);
          return (
            <div key={m.id} className="list-item">
              <button className="record grow" onClick={() => onPick(m.date)} aria-label={`Abrir ${fmtDay(m.date)}`}>
                <i className="mood-chip" style={{ background: moodBar(m) }} />
                <span className="grow">
                  <span className="row between" style={{ gap: 8 }}><b>{moodTitle(m)}</b><span className="muted small tabnum" data-cap="">{fmtDay(m.date)}</span></span>
                  {flags.length > 0 && <span className="muted small" data-cap="" style={{ display: 'block' }}>{flags.join(' · ')}</span>}
                  {m.note && <span className="small truncate" style={{ display: 'block' }}>{m.note}</span>}
                </span>
              </button>
              <button className="icon-btn" aria-label={`Excluir registro de ${m.date}`} onClick={async () => { if (await ask('Excluir o registro de humor deste dia?')) { await api(`/mood/${m.id}`, { method: 'DELETE' }); onChange(); } }}><Icon name="fechar" /></button>
            </div>
          );
        })}
      </div>
      {list.length > 7 && <button className="btn sm" onClick={() => setAll(!all)}>{all ? 'Mostrar menos' : `Mostrar mais (${Math.min(60, list.length) - 7})`}</button>}
    </section>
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
              <button type="button" className="icon-btn" disabled={form.times.length === 1} aria-label={`Remover horário ${i + 1}`} onClick={() => setForm({ ...form, times: form.times.filter((_, j) => j !== i) })}><Icon name="fechar" /></button>
            </div>
          ))}
          <button type="button" className="btn sm" onClick={() => setForm({ ...form, times: [...form.times, '20:00'] })}><Icon name="adicionar" size={16} />Adicionar horário</button>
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
      <div className="card-title">
        <h2>Histórico de mudanças</h2>
        <button className="btn sm" onClick={() => setAdding(!adding)}><Icon name="adicionar" size={16} />Anotar</button>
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
            <button className="icon-btn" aria-label="Excluir anotação" onClick={async () => { if (await ask('Excluir esta entrada do histórico?')) { await api(`/medication-events/${e.id}`, { method: 'DELETE' }); onChange(); } }}><Icon name="fechar" /></button>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Estoque de uma medicação: quanto resta e para quantos dias; a contagem é informada pela pessoa. */
function Stock({ med, stock, logs, onSave }) {
  const [form, setForm] = useState(null);
  const left = stockLeft(med, stock, logs);
  const submit = (e) => {
    e.preventDefault();
    const count = Number(String(form.count).replace(',', '.'));
    const per = Number(String(form.per_dose).replace(',', '.')) || 1;
    if (!(count >= 0)) return;
    onSave(med.id, { count, per_dose: per, at: new Date().toISOString() });
    setForm(null);
  };
  if (form) {
    return (
      <form className="stack tight" onSubmit={submit}>
        <div className="row">
          <label className="field grow">Quantas unidades você tem agora<input type="number" inputMode="decimal" step="any" min="0" value={form.count} onChange={(e) => setForm({ ...form, count: e.target.value })} required autoFocus /></label>
          <label className="field" style={{ width: 120 }}>Por dose<input type="number" inputMode="decimal" step="any" min="0.25" value={form.per_dose} onChange={(e) => setForm({ ...form, per_dose: e.target.value })} /></label>
        </div>
        <div className="row">
          <button type="button" className="btn sm" onClick={() => setForm(null)}>Cancelar</button>
          {stock && <button type="button" className="btn sm ghost" onClick={() => { onSave(med.id, null); setForm(null); }}>Parar de controlar</button>}
          <button className="btn sm primary">Salvar estoque</button>
        </div>
      </form>
    );
  }
  return (
    <div className="row between" style={{ gap: 8 }}>
      <span className="small" style={left?.low ? { color: 'var(--warn)', fontWeight: 600 } : undefined}>
        {left ? `Estoque: ${String(left.left).replace('.', ',')} ${left.left === 1 ? 'unidade' : 'unidades'}${left.days != null ? ` · dá para ${left.days} ${left.days === 1 ? 'dia' : 'dias'}` : ''}` : <span className="muted">Estoque não controlado</span>}
      </span>
      <button className="btn sm ghost" onClick={() => setForm({ count: left ? left.left : '', per_dose: stock?.per_dose ?? 1 })}>{left ? 'Atualizar' : 'Controlar estoque'}</button>
    </div>
  );
}

function Medications({ version, bump }) {
  const today = dateKey(new Date());
  const weekAgo = dateKey(addDays(new Date(), -6));
  const { data: meds, error } = useLoad('/medications', [version]);
  const { data: logs } = useLoad(`/medication-logs?since=${weekAgo}`, [version]);
  const [editing, setEditing] = useState(null); // null | 'new' | id
  const [day, setDay] = useState(today); // dia das doses que aparecem para marcar
  const saved = () => { setEditing(null); bump(); };
  const { data: prefs, reload: reloadPrefs } = useLoad('/settings', [version]);
  const { data: allLogs } = useLoad(`/medication-logs?since=${dateKey(addDays(new Date(), -400))}`, [version]);
  const saveStock = async (id, stock) => {
    const next = { ...(prefs?.med_stock ?? {}) };
    if (stock) next[id] = stock; else delete next[id];
    await api('/settings', { method: 'PUT', body: { med_stock: next } });
    reloadPrefs(); bump();
  };
  const week = useMemo(() => (meds && logs ? adherence(meds, logs, weekAgo, today) : null), [meds, logs, weekAgo, today]);
  const scheduled = (meds ?? []).some((m) => m.active && !m.as_needed);

  const toggle = async (m) => { await api(`/medications/${m.id}`, { method: 'PUT', body: { ...m, active: !m.active } }); bump(); };
  const remove = async (m) => {
    if (!await ask(`Excluir "${m.name}" e todo o histórico de doses? Para só interromper o uso, prefira Pausar.`)) return;
    await api(`/medications/${m.id}`, { method: 'DELETE' });
    bump();
  };

  return (
    <>
      <div className="stack">
      <div className="row between med-day">
        <button type="button" className="icon-btn" onClick={() => setDay(dateKey(addDays(new Date(`${day}T12:00`), -1)))} aria-label="Dia anterior">‹</button>
        <b>{day === today ? 'Hoje' : day === dateKey(addDays(new Date(), -1)) ? 'Ontem' : new Date(`${day}T12:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</b>
        <button type="button" className="icon-btn" onClick={() => setDay(dateKey(addDays(new Date(`${day}T12:00`), 1)))} disabled={day >= today} aria-label="Próximo dia">›</button>
      </div>
      <MedsToday version={version} onChange={bump} date={day} />
      {week?.percent != null && (
        <p className="muted small" style={{ padding: '0 4px' }}><b style={{ color: 'var(--text)' }}>{week.percent}%</b> das doses com horário fixo tomadas nos últimos 7 dias ({week.done} de {week.expected}).</p>
      )}
      <div className="card-title">
        <h2>Minhas medicações</h2>
        <button className="btn sm primary" onClick={() => setEditing('new')}><Icon name="adicionar" size={16} />Nova</button>
      </div>
      {error && <p className="error small">{error.message}</p>}
      {editing === 'new' && <MedicationForm onSaved={saved} onCancel={() => setEditing(null)} />}
      {meds?.length === 0 && editing !== 'new' && <p className="empty">Cadastre as medicações que você usa para marcar as doses de cada dia.</p>}
      {(meds ?? []).map((m) => (editing === m.id ? (
        <div key={m.id} className="stack tight">
          <MedicationForm initial={m} onSaved={saved} onCancel={() => setEditing(null)} />
          <button className="btn ghost danger sm" onClick={() => remove(m)}>Excluir esta medicação</button>
        </div>
      ) : (
        <details key={m.id} className="card fold" style={{ opacity: m.active ? 1 : 0.6 }}>
          <summary>
            <span className="grow" style={{ minWidth: 0 }}>
              <b>{m.name}</b>{m.dose ? <span className="muted"> · {m.dose}</span> : null} {!m.active && <span className="tag">pausada</span>}
              <span className="muted small tabnum" style={{ display: 'block' }}>{m.as_needed ? 'Se necessário' : m.times.join(' · ')}{(() => { const st = stockLeft(m, prefs?.med_stock?.[m.id], allLogs ?? []); return st?.days != null ? ` · estoque para ${st.days} ${st.days === 1 ? 'dia' : 'dias'}` : ''; })()}</span>
            </span>
          </summary>
          <div className="stack" style={{ marginTop: 12 }}>
          <Stock med={m} stock={prefs?.med_stock?.[m.id]} logs={allLogs ?? []} onSave={saveStock} />
          <div className="row">
            <button className="btn sm" onClick={() => setEditing(m.id)}>Editar</button>
            <button className="btn sm" onClick={() => toggle(m)}>{m.active ? 'Pausar' : 'Retomar'}</button>
          </div>
          </div>
        </details>
      )))}
      </div>
      <div className="stack">
      <details className="fold-plain"><summary className="card fold-head"><h2>Histórico de mudanças</h2><span className="muted small">doses, pausas, inícios</span></summary><MedicationHistory version={version} onChange={bump} /></details>
      {scheduled && (
        <details className="card fold">
          <summary><h2>Alarmes pelo calendário</h2><span className="muted small">avisar com o app fechado</span></summary>
          <div className="stack" style={{ marginTop: 12 }}>
          <p className="muted small">Baixe um arquivo de calendário com um alarme diário para cada horário e abra-o no celular: o próprio calendário do aparelho passa a avisar, mesmo com o app fechado. Se os horários mudarem, apague os eventos antigos e baixe de novo.</p>
          <button className="btn" onClick={() => exportIcs(meds)}>Baixar lembretes (.ics)</button>
          </div>
        </details>
      )}
      </div>
    </>
  );
}

function Habits({ version, bump }) {
  const { data: habits, error } = useLoad('/habits', [version]);
  const { data: logs } = useLoad(`/habit-logs?since=${dateKey(addDays(new Date(), -120))}`, [version]);
  const { data: prefs, reload: reloadPrefs } = useLoad('/settings', [version]);
  const weekDays = Array.from({ length: 7 }, (_, i) => dateKey(addDays(startOfWeek(new Date()), i)));
  const setGoal = async (id, goal) => { await api('/settings', { method: 'PUT', body: { habit_goals: { ...(prefs?.habit_goals ?? {}), [id]: goal } } }); reloadPrefs(); bump(); };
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
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Novo hábito" aria-label="Nome do novo hábito" maxLength={60} required />
        <button className="btn">Adicionar</button>
      </form>
      {(error || err) && <p className="error small" role="alert">{error?.message || err}</p>}
      {(habits ?? []).map((h) => {
        const goal = prefs?.habit_goals?.[h.id] ?? 7;
        const st = habitStatus(h.id, logs ?? [], goal);
        return (
          <div key={h.id} className="card stack tight" style={{ opacity: h.active ? 1 : 0.6 }}>
            <div className="row between">
              <span className="grow" style={{ minWidth: 0 }}>
                <b className="truncate" style={{ display: 'block' }}>{h.name}</b>
                <span className="habit-week" aria-hidden="true">{weekDays.map((d) => <i key={d} className={(logs ?? []).some((l) => l.habit_id === h.id && l.date === d) ? 'on' : d === dateKey(new Date()) ? 'today' : ''} />)}</span>
                <span className="muted small">
                  {goal >= 7 ? `${st.week} de 7 dias nesta semana` : `${st.week} de ${goal} nesta semana${st.met ? ' · meta cumprida' : ''}`}
                  {st.streak > 1 ? ` · ${st.streak} ${st.unit === 'dia' ? 'dias seguidos' : 'semanas seguidas'}` : ''}{h.active ? '' : ' · pausado'}
                </span>
              </span>
              <button className="icon-btn" aria-label={`Excluir hábito ${h.name}`} onClick={async () => { if (await ask(`Excluir o hábito "${h.name}" e seu histórico?`)) { await api(`/habits/${h.id}`, { method: 'DELETE' }); bump(); } }}><Icon name="fechar" /></button>
            </div>
            <div className="row wrap">
              <select className="select-inline" value={goal} onChange={(e) => setGoal(h.id, Number(e.target.value))} aria-label={`Meta de ${h.name}`}>
                <option value={7}>Todo dia</option>
                {[6, 5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}× por semana</option>)}
              </select>
              <button className="btn sm" onClick={async () => { await api(`/habits/${h.id}`, { method: 'PUT', body: { ...h, active: !h.active } }); bump(); }}>{h.active ? 'Pausar' : 'Retomar'}</button>
            </div>
          </div>
        );
      })}
    </>
  );
}

/** Importa o sono registrado por relógio ou celular, a partir de um arquivo exportado. */
function SleepImport({ onChange }) {
  const { data: sleep, reload } = useLoad('/sleep');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const [range, setRange] = useState(90);
  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMsg(null);
    setBusy('Lendo o arquivo…');
    try {
      const since = range ? dateKey(addDays(new Date(), -range)) : '';
      let nights;
      let source = 'Apple Saúde';
      let extra = { days: [], weights: [] };
      if (/\.(zip|xml)$/i.test(file.name)) {
        const all = await readAppleHealth(file, { since, onProgress: (n) => setBusy(`Lendo o arquivo… ${Math.round(n / 1e6)} MB`) });
        nights = all.nights;
        extra = { days: all.days, weights: all.weights };
      } else {
        const text = await file.text();
        source = 'Arquivo';
        nights = /<Record/.test(text) ? nightsFromSegments(parseAppleSleep(text)) : parseSleepCsv(text);
        if (since) nights = nights.filter((n) => n.date >= since);
      }
      if (!nights.length && !extra.days.length && !extra.weights.length) throw new Error('Não encontrei sono, passos, frequência cardíaca nem peso neste arquivo para o período escolhido.');
      const br = (d) => new Date(noon(d)).toLocaleDateString('pt-BR');
      const parts = [];
      if (nights.length) { const r = await api('/sleep/import', { method: 'POST', body: { nights, source } }); parts.push(`${r.nights} noite(s) de sono, de ${br(r.from)} a ${br(r.to)}`); }
      if (extra.days.length || extra.weights.length) {
        const r = await api('/activity/import', { method: 'POST', body: { ...extra, source } });
        if (r.days) parts.push(`${r.days} dia(s) de passos e frequência cardíaca`);
        if (r.weights) parts.push(`${r.weights} peso(s)`);
      }
      setMsg({ ok: true, text: `Importado: ${parts.join('; ')}.` });
      reload();
      onChange();
    } catch (x) { setMsg({ ok: false, text: x.message }); }
    setBusy('');
  };
  return (
    <div className="stack tight">
      <div className="row between"><b>Importar do relógio ou celular</b>{sleep?.length > 0 && <span className="tag">{sleep.length} noites</span>}</div>
      <p className="muted small">Traga sono, passos, frequência cardíaca e peso já medidos, em vez de digitar. O sono entra no gráfico e já vem preenchido no check-in da manhã. O arquivo é lido neste aparelho; só os totais por dia são guardados.</p>
      <div className="row wrap">
        <select className="select-inline" value={range} onChange={(e) => setRange(Number(e.target.value))} aria-label="Período a importar">
          <option value={30}>Últimos 30 dias</option><option value={90}>Últimos 90 dias</option><option value={365}>Último ano</option><option value={0}>Tudo</option>
        </select>
        <label className={`btn sm primary${busy ? ' busy' : ''}`} style={{ cursor: 'pointer' }}>
          {busy || 'Escolher arquivo'}
          <input type="file" accept=".zip,.xml,.csv,.txt" hidden onChange={pick} disabled={!!busy} aria-label="Arquivo de sono" />
        </label>
      </div>
      {msg && <p className={`small${msg.ok ? '' : ' error'}`} role="status" style={msg.ok ? { color: 'var(--accent-strong)', fontWeight: 600 } : undefined}>{msg.text}</p>}
      <details className="small muted">
        <summary style={{ cursor: 'pointer' }}>Como gerar o arquivo</summary>
        <p style={{ marginTop: 6 }}><b>iPhone / Apple Watch:</b> app Saúde → sua foto no canto → "Exportar Todos os Dados de Saúde". Escolha aqui o arquivo .zip gerado (pode ser grande; a leitura leva de segundos a alguns minutos).</p>
        <p style={{ marginTop: 6 }}><b>VeryFit e outras pulseiras:</b> no app da pulseira, ligue a sincronização com o Apple Saúde. Depois exporte pelo app Saúde, como acima. Confira antes, no app Saúde, se os dados da pulseira estão chegando: essa sincronização às vezes falha ou atrasa.</p>
        <p style={{ marginTop: 6 }}><b>Outros aparelhos:</b> um arquivo .csv com as colunas <code>data;deitou;acordou;horas</code>, uma noite por linha (ex.: <code>30/11/2026;23:30;07:00;7,5</code>).</p>
      </details>
    </div>
  );
}

/** Tarefas raras (importar e exportar), recolhidas para não disputar espaço com o dia a dia. */
/** Resumo do sono: última noite, média da semana, noites curtas e regularidade dos horários. */
function SleepSummary({ version }) {
  const { rows } = useHealthRows(14, version);
  if (!rows) return null;
  const slept = rows.filter((r) => r.sleep != null);
  const week = rows.slice(-7).filter((r) => r.sleep != null);
  const last = slept.at(-1);
  const avg = week.length ? week.reduce((a, r) => a + Number(r.sleep), 0) / week.length : null;
  const short = week.filter((r) => Number(r.sleep) < 6).length;
  const reg = sleepRegularity(rows);
  if (!slept.length) return <p className="empty">Ainda não há noites registradas. O sono entra pelo check-in da manhã ou pela importação do Apple Saúde, logo abaixo.</p>;
  return (
    <section className="card stack" aria-label="Resumo do sono">
      <div className="card-title"><h2><Icon name="sono" tone="mente" /> Resumo</h2></div>
      <div className="tiles">
        <div><b>{fmtHours(last.sleep)} h</b><span>última noite{last.date === dateKey(new Date()) ? '' : ` (${new Date(`${last.date}T12:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })})`}</span></div>
        <div><b>{avg == null ? '—' : `${fmtHours(Math.round(avg * 2) / 2)} h`}</b><span>média dos últimos 7 dias</span></div>
        <div><b>{short}</b><span>{short === 1 ? 'noite abaixo de 6 h' : 'noites abaixo de 6 h'} na semana</span></div>
        <div><b>{reg ? reg.label.split(' ').at(-1) : '—'}</b><span>{reg ? `horários ${reg.label}` : 'horários: poucos dados'}</span></div>
      </div>
    </section>
  );
}

function DataTools({ version, onChange }) {
  const { data: entries } = useLoad('/mood', [version]);
  return (
    <details className="card fold">
      <summary><h2>Importar e exportar</h2><span className="muted small">relógio, planilha</span></summary>
      <div className="stack" style={{ marginTop: 14 }}>
        <SleepImport onChange={onChange} />
        <hr />
        <div className="stack tight">
          <b>Exportar registros de humor</b>
          <p className="muted small">Planilha (.csv) com todos os dias registrados, para abrir no Excel ou enviar a quem acompanha você.</p>
          <div><button className="btn sm" disabled={!entries?.length} onClick={() => exportCsv(entries)}>Baixar planilha</button></div>
        </div>
      </div>
    </details>
  );
}

const TABS = [['', 'Diário'], ['sono', 'Sono'], ['medicacoes', 'Medicações'], ['habitos', 'Hábitos'], ['medidas', 'Corpo']];

export default function Health({ tab = '', sub = null }) {
  // Qualquer alteração em uma seção atualiza as demais (gráfico, adesão, listas).
  const [version, setVersion] = useState(0);
  const [date, setDate] = useState(dateKey(new Date()));
  const bump = () => setVersion((v) => v + 1);
  const current = TABS.some(([t]) => t === tab) ? tab : '';
  const [part, setPart] = useState('hoje');
  const openDay = (d) => { setDate(d); setPart('hoje'); setTimeout(() => document.getElementById('checkin')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); };
  return (
    <>
      <header className="stack tight">
        <h1>{{ '': 'Saúde', sono: 'Sono', medicacoes: 'Medicações', habitos: 'Hábitos', medidas: 'Corpo' }[current]}</h1>
      </header>

      {current === '' && (
        <div className="stack" style={{ maxWidth: 760 }}>
          <div className="seg sm" role="tablist" aria-label="Partes do diário" style={{ alignSelf: 'flex-start' }}>
            {[['hoje', 'Hoje'], ['tendencias', 'Tendências'], ['padroes', 'Padrões']].map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={part === k} className={part === k ? 'on' : ''} onClick={() => setPart(k)}>{label}</button>)}
          </div>
          {part === 'hoje' && (
            <>
              <div id="checkin"><Checkin date={date} onDate={setDate} onChange={bump} version={version} /></div>
              {date !== dateKey(new Date()) && <><MedsToday hideWhenEmpty date={date} version={version} onChange={bump} /><HabitsToday hideWhenEmpty date={date} version={version} onChange={bump} /></>}
              <Records version={version} onChange={bump} onPick={openDay} />
            </>
          )}
          {part === 'tendencias' && (
            <>
              <Overview version={version} onOpen={openDay} />
            </>
          )}
          {part === 'padroes' && (
            <>
              <Signals version={version} />
              <Patterns version={version} />
            </>
          )}
        </div>
      )}
      {current === 'sono' && (
        <div className="stack" style={{ maxWidth: 760 }}>
          <SleepSummary version={version} />
          <SleepSchedule version={version} />
          <DataTools version={version} onChange={bump} />
        </div>
      )}
      {current === 'medicacoes' && <div className="stack" style={{ maxWidth: 720 }}><Medications version={version} bump={bump} /></div>}
      {current === 'habitos' && <div className="stack" style={{ maxWidth: 640 }}><Habits version={version} bump={bump} /></div>}
      {current === 'medidas' && <div className="stack" style={{ maxWidth: 720 }}><Measurements start={sub === 'novo'} key={sub ?? 'lista'} /></div>}

      {current === '' && <p className="muted small center" style={{ marginTop: 8 }}>
        Este registro apoia o acompanhamento com seu médico e não substitui avaliação profissional. Em crise, ligue 188 (CVV, 24h) ou 192 (SAMU).
      </p>}
    </>
  );
}
