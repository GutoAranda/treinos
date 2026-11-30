import { useEffect, useRef, useState } from 'react';
import { api, useLoad } from '../api.js';
import { sleepBetween } from '../data/logic.js';
import { addDays, dateKey, fmtHours } from '../util.js';
import { ENERGY } from './Health.jsx';

const MOODS = [
  { v: -3, name: 'Depressão grave' }, { v: -2, name: 'Depressão moderada' }, { v: -1, name: 'Depressão leve' },
  { v: 0, name: 'Estável' },
  { v: 1, name: 'Elevação leve' }, { v: 2, name: 'Elevação moderada' }, { v: 3, name: 'Elevação grave' },
];
const LEVELS = ['Nenhuma', 'Leve', 'Moderada', 'Grave'];
const EMPTY = { depression: null, elevation: null, irritability: 0, anxiety: 0, energy: null, bed_time: '', wake_time: '', sleep_hours: null, alcohol: false, note: '' };
const noon = (date) => `${date}T12:00`;

function Dots({ label, value, onChange, levels = LEVELS.map((l, i) => ({ value: i, label: l })), optional = false, five = false }) {
  return (
    <div>
      <div className="field-label">{label}{optional && <span>opcional</span>}</div>
      <div className={`dots${five ? ' five' : ''}`} role="radiogroup" aria-label={label}>
        {levels.map((l) => (
          <button key={l.value} type="button" role="radio" aria-checked={value === l.value} className={value === l.value ? 'on' : ''}
            onClick={() => onChange(optional && value === l.value ? null : l.value)}>{l.label}</button>
        ))}
      </div>
    </div>
  );
}

/**
 * Check-in do dia: um toque no humor já registra; o resto é ajuste fino e salva sozinho.
 * Humor em uma régua só (depressão à esquerda, elevação à direita); "os dois" abre as duas escalas.
 */
export default function Checkin({ date: controlled, onDate, onChange }) {
  const today = dateKey(new Date());
  const date = controlled ?? today;
  const { data: entries, error } = useLoad('/mood');
  const [form, setForm] = useState(EMPTY);
  const [mixed, setMixed] = useState(false);
  const [more, setMore] = useState(false);
  const [status, setStatus] = useState('');
  const [err, setErr] = useState('');
  const dirty = useRef(false);
  const timer = useRef(null);
  const latest = useRef({ form: EMPTY, date });

  // Mostra o que já existe no dia; não atropela o que está sendo editado agora.
  useEffect(() => {
    if (dirty.current && latest.current.date === date) return;
    const e = entries?.find((m) => m.date === date);
    const next = e ? { ...EMPTY, ...e, bed_time: e.bed_time ?? '', wake_time: e.wake_time ?? '' } : EMPTY;
    setForm(next);
    setMixed(!!e && e.depression > 0 && e.elevation > 0);
    setStatus(e ? 'Registrado' : '');
    latest.current = { form: next, date };
  }, [entries, date]);

  const save = async () => {
    const { form: f, date: d } = latest.current;
    if (f.depression === null || f.elevation === null) return;
    try {
      await api('/mood', { method: 'POST', body: { ...f, date: d } });
      dirty.current = false;
      setErr('');
      setStatus('Salvo');
      onChange?.();
    } catch (x) { setErr(x.message); }
  };
  // Ao trocar de dia ou sair da tela, grava o que estiver pendente.
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; save(); } }, [date]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (patch) => {
    const next = { ...form, ...patch };
    setForm(next);
    latest.current = { form: next, date };
    dirty.current = true;
    if (next.depression === null || next.elevation === null) return;
    setStatus('Salvando…');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { timer.current = null; save(); }, 600);
  };

  const value = form.depression === null ? null : form.elevation - form.depression;
  const pickMood = (v) => change({ depression: Math.max(0, -v), elevation: Math.max(0, v) });
  const lastSleep = [...(entries ?? [])].reverse().find((m) => m.sleep_hours != null && m.date !== date)?.sleep_hours ?? 7;
  const computed = sleepBetween(form.bed_time, form.wake_time);
  const sleep = form.sleep_hours ?? computed;
  const step = (delta) => change({ sleep_hours: sleep == null ? Number(lastSleep) : Math.min(24, Math.max(0, Number(sleep) + delta)) });
  const isToday = date === today;
  const moodName = mixed
    ? 'Estado misto'
    : value === null ? 'Toque na régua para registrar o humor' : MOODS.find((m) => m.v === value)?.name ?? 'Estado misto';

  return (
    <section className="card stack" aria-label="Check-in do dia">
      <div className="card-title">
        {onDate ? (
          <div className="row" style={{ gap: 2 }}>
            <button className="icon-btn" onClick={() => onDate(dateKey(addDays(new Date(noon(date)), -1)))} aria-label="Dia anterior">‹</button>
            <b data-cap="">{isToday ? 'Hoje' : new Date(noon(date)).toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' })}</b>
            <button className="icon-btn" disabled={isToday} onClick={() => onDate(dateKey(addDays(new Date(noon(date)), 1)))} aria-label="Dia seguinte">›</button>
          </div>
        ) : <h2>Como foi o dia?</h2>}
        <span className="saved" role="status">{status}</span>
      </div>
      {(error || err) && <p className="error small" role="alert">{error?.message || err}</p>}

      <div>
        <div className="row between" style={{ marginBottom: 10 }}>
          <span className={value === null && !mixed ? 'muted small' : 'mood-label'}>{moodName}</span>
          <button type="button" className="disclose" aria-pressed={mixed} onClick={() => setMixed(!mixed)}>{mixed ? 'Usar régua única' : 'Senti os dois'}</button>
        </div>
        {mixed ? (
          <div className="stack">
            <Dots label="Depressão" value={form.depression} onChange={(v) => change({ depression: v, elevation: form.elevation ?? 0 })} />
            <Dots label="Elevação" value={form.elevation} onChange={(v) => change({ elevation: v, depression: form.depression ?? 0 })} />
          </div>
        ) : (
          <>
            <div className="mood7" role="radiogroup" aria-label="Humor">
              {MOODS.map((m) => {
                const on = value === m.v;
                const color = m.v < 0 ? 'var(--down)' : m.v > 0 ? 'var(--up)' : 'var(--accent)';
                return (
                  <button key={m.v} type="button" role="radio" aria-checked={on} aria-label={m.name} className={on ? 'on' : ''} onClick={() => pickMood(m.v)}>
                    <i style={{ height: 34 + Math.abs(m.v) * 12, background: on ? color : `color-mix(in srgb, ${color} ${value === null ? 28 : 16}%, var(--surface-2))` }} />
                    {m.v > 0 ? `+${m.v}` : m.v}
                  </button>
                );
              })}
            </div>
            <div className="mood-ends"><span>Depressão</span><span>Estável</span><span>Elevação</span></div>
          </>
        )}
      </div>

      <div className="row between wrap">
        <div>
          <div className="field-label" style={{ marginBottom: 2 }}>Sono</div>
          <span className="muted small">{form.bed_time && form.wake_time ? `${form.bed_time} – ${form.wake_time}` : 'horas dormidas'}</span>
        </div>
        <div className="stepper" role="group" aria-label="Horas de sono">
          <button type="button" onClick={() => step(-0.5)} aria-label="Menos meia hora de sono">−</button>
          <output aria-live="polite">{sleep == null ? '— h' : `${fmtHours(sleep)} h`}</output>
          <button type="button" onClick={() => step(0.5)} aria-label="Mais meia hora de sono">+</button>
        </div>
      </div>

      <div className="stack" style={{ gap: 14 }}>
        <Dots label="Irritabilidade" value={form.irritability} onChange={(v) => change({ irritability: v })} />
        <Dots label="Ansiedade" value={form.anxiety} onChange={(v) => change({ anxiety: v })} />
      </div>

      <button type="button" className="disclose" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Menos detalhes' : 'Mais detalhes: energia, horários, anotação'}</button>
      {more && (
        <div className="stack">
          <Dots label="Energia" five optional levels={ENERGY} value={form.energy} onChange={(v) => change({ energy: v })} />
          <div className="row">
            <label className="field grow">Deitou<input type="time" value={form.bed_time} onChange={(e) => change({ bed_time: e.target.value, sleep_hours: null })} /></label>
            <label className="field grow">Acordou<input type="time" value={form.wake_time} onChange={(e) => change({ wake_time: e.target.value, sleep_hours: null })} /></label>
          </div>
          <label className="row"><input type="checkbox" checked={form.alcohol} onChange={(e) => change({ alcohol: e.target.checked })} /> Álcool ou outras substâncias</label>
          <label className="field">Anotação
            <textarea value={form.note} onChange={(e) => change({ note: e.target.value })} maxLength={1000} placeholder="Eventos do dia, estresse, mudanças de rotina…" />
          </label>
        </div>
      )}
    </section>
  );
}
