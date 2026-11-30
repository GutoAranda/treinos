import { useEffect, useMemo, useState } from 'react';
import { api, useLoad } from '../api.js';
import { sleepBetween } from '../data/logic.js';
import { addDays, dateKey, fmtHours } from '../util.js';
import { ENERGY } from './Health.jsx';
import { ask } from './Dialog.jsx';

const MOODS = [
  { v: 3, name: 'Elevação grave' },
  { v: 2, name: 'Elevação moderada' },
  { v: 1, name: 'Elevação leve' },
  { v: 0, name: 'Estável' },
  { v: -1, name: 'Depressão leve' },
  { v: -2, name: 'Depressão moderada' },
  { v: -3, name: 'Depressão grave' },
];
const LEVELS = [
  { value: 0, label: 'Nenhuma' },
  { value: 1, label: 'Leve', hint: 'Perceptível, sem atrapalhar' },
  { value: 2, label: 'Moderada', hint: 'Atrapalhou a rotina' },
  { value: 3, label: 'Grave', hint: 'Impediu a rotina' },
];
const EMPTY = { depression: null, elevation: null, irritability: null, anxiety: null, energy: null, bed_time: '', wake_time: '', sleep_hours: null, alcohol: null, note: '' };
const noon = (date) => `${date}T12:00`;
const moodColor = (v) => (v < 0 ? 'var(--down)' : v > 0 ? 'var(--up)' : 'var(--accent)');
const moodOf = (m) => (m.depression > 0 && m.elevation > 0 ? null : m.elevation - m.depression);
export const moodTitle = (m) => (moodOf(m) === null ? 'Estado misto' : MOODS.find((x) => x.v === moodOf(m)).name);

/** Lista de opções grandes; tocar em uma responde a pergunta. */
function Options({ label, options, value, onPick }) {
  return (
    <div className="opts" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={`opt${value === o.value ? ' on' : ''}`} onClick={() => onPick(o.value)}>
          {o.color && <i style={{ background: o.color }} />}
          <span className="grow"><b>{o.label}</b>{o.hint && <span className="muted small">{o.hint}</span>}</span>
          <span className="opt-mark" aria-hidden="true">{value === o.value ? '✓' : ''}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * Check-in guiado: uma pergunta por tela, com voltar e avançar.
 * Tocar em uma opção já leva à próxima pergunta. Nada é gravado até concluir.
 */
function Flow({ date, initial, lastSleep, onClose, onSaved }) {
  const [a, setA] = useState(initial ? { ...EMPTY, ...initial, bed_time: initial.bed_time ?? '', wake_time: initial.wake_time ?? '' } : EMPTY);
  const [mixed, setMixed] = useState(!!initial && initial.depression > 0 && initial.elevation > 0);
  // Calculado uma vez, na abertura: o aviso tem de corresponder ao que foi de fato preenchido.
  const [prefilledSleep] = useState(!!initial && initial.depression == null && initial.sleep_hours != null);
  const [i, setI] = useState(0);
  const [times, setTimes] = useState(!!(initial?.bed_time || initial?.wake_time));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const steps = useMemo(() => [
    ...(mixed
      ? [{ key: 'depression', title: 'Quanto de depressão você sentiu?', hint: 'Tristeza, falta de energia ou de interesse.' },
        { key: 'elevation', title: 'E quanto de elevação?', hint: 'Euforia, aceleração, energia ou confiança acima do normal.' }]
      : [{ key: 'mood', title: 'Como esteve seu humor?' }]),
    { key: 'sleep', title: 'Quanto você dormiu?', optional: true },
    { key: 'irritability', title: 'Sentiu irritabilidade?' },
    { key: 'anxiety', title: 'Sentiu ansiedade?' },
    { key: 'energy', title: 'Como esteve sua energia?', optional: true },
    { key: 'alcohol', title: 'Usou álcool ou outras substâncias?', optional: true },
    { key: 'note', title: 'Quer anotar algo sobre o dia?', optional: true },
  ], [mixed]);
  const step = steps[Math.min(i, steps.length - 1)];
  const last = i >= steps.length - 1;
  const computed = sleepBetween(a.bed_time, a.wake_time);
  const sleep = a.sleep_hours ?? computed;
  const answered = {
    mood: a.depression !== null && a.elevation !== null, depression: a.depression !== null, elevation: a.elevation !== null,
    sleep: sleep != null, irritability: a.irritability !== null, anxiety: a.anxiety !== null, energy: a.energy !== null, alcohol: a.alcohol !== null, note: !!a.note.trim(),
  };
  const started = Object.values(answered).some(Boolean);

  const next = () => setI((n) => Math.min(n + 1, steps.length - 1));
  // Responder leva à próxima pergunta depois de um instante, para dar tempo de ver a escolha.
  const pick = (patch) => { setA((cur) => ({ ...cur, ...patch })); setTimeout(next, 220); };
  const close = async () => { if (!started || await ask('Sair sem salvar este check-in?')) onClose(); };
  const finish = async () => {
    setBusy(true);
    try {
      await api('/mood', { method: 'POST', body: { ...a, alcohol: !!a.alcohol, date } });
      onSaved();
    } catch (x) { setError(x.message); setBusy(false); }
  };

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden'; // a página de trás não rola enquanto o check-in está aberto
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const stepSleep = (delta) => setA({ ...a, sleep_hours: sleep == null ? Number(lastSleep) : Math.min(24, Math.max(0, Number(sleep) + delta)) });
  const canAdvance = step.optional || answered[step.key];
  const dayLabel = date === dateKey(new Date()) ? 'Hoje' : new Date(noon(date)).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <div className="flow-bg" onClick={close}>
      <div className="flow" role="dialog" aria-modal="true" aria-label="Check-in do dia" onClick={(e) => e.stopPropagation()}>
        <div className="flow-top">
          <button type="button" className="icon-btn" onClick={() => setI(i - 1)} disabled={i === 0} aria-label="Pergunta anterior">←</button>
          <div className="flow-bar" role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={i + 1} aria-label={`Pergunta ${i + 1} de ${steps.length}`}>
            {steps.map((s, n) => <i key={s.key} className={n <= i ? 'on' : ''} />)}
          </div>
          <button type="button" className="icon-btn" onClick={close} aria-label="Fechar check-in">✕</button>
        </div>

        <div className="flow-body" key={step.key}>
          <p className="eyebrow"><span data-cap="">{dayLabel}</span> · pergunta {i + 1} de {steps.length}{step.optional ? ' · opcional' : ''}</p>
          <h1>{step.title}</h1>
          {step.hint && <p className="muted">{step.hint}</p>}

          {step.key === 'mood' && (
            <>
              <Options label="Humor" value={answered.mood ? a.elevation - a.depression : null}
                options={MOODS.map((m) => ({ value: m.v, label: m.name, color: moodColor(m.v) }))}
                onPick={(v) => pick({ depression: Math.max(0, -v), elevation: Math.max(0, v) })} />
              <button type="button" className="disclose" onClick={() => { setMixed(true); setA({ ...a, depression: null, elevation: null }); }}>Senti depressão e elevação no mesmo dia</button>
            </>
          )}
          {(step.key === 'depression' || step.key === 'elevation') && (
            <>
              <Options label={step.key === 'depression' ? 'Depressão' : 'Elevação'} value={a[step.key]} options={LEVELS} onPick={(v) => pick({ [step.key]: v })} />
              {step.key === 'depression' && <button type="button" className="disclose" onClick={() => { setMixed(false); setI(0); setA({ ...a, depression: null, elevation: null }); }}>Voltar para a pergunta única de humor</button>}
            </>
          )}
          {step.key === 'irritability' && <Options label="Irritabilidade" value={a.irritability} options={LEVELS} onPick={(v) => pick({ irritability: v })} />}
          {step.key === 'anxiety' && <Options label="Ansiedade" value={a.anxiety} options={LEVELS} onPick={(v) => pick({ anxiety: v })} />}
          {step.key === 'energy' && <Options label="Energia" value={a.energy} options={[...ENERGY].reverse()} onPick={(v) => pick({ energy: v })} />}
          {step.key === 'alcohol' && <Options label="Álcool ou outras substâncias" value={a.alcohol} options={[{ value: false, label: 'Não' }, { value: true, label: 'Sim' }]} onPick={(v) => pick({ alcohol: v })} />}
          {step.key === 'sleep' && (
            <div className="stack center" style={{ alignItems: 'center', gap: 20 }}>
              <div className="stepper big" role="group" aria-label="Horas de sono">
                <button type="button" onClick={() => stepSleep(-0.5)} aria-label="Menos meia hora de sono">−</button>
                <output aria-live="polite">{sleep == null ? '— h' : `${fmtHours(sleep)} h`}</output>
                <button type="button" onClick={() => stepSleep(0.5)} aria-label="Mais meia hora de sono">+</button>
              </div>
              {prefilledSleep && <p className="muted small">Preenchido com o sono importado do seu relógio ou celular. Ajuste se precisar.</p>}
              {times ? (
                <div className="row" style={{ width: '100%' }}>
                  <label className="field grow">Deitou<input type="time" value={a.bed_time} onChange={(e) => setA({ ...a, bed_time: e.target.value, sleep_hours: null })} /></label>
                  <label className="field grow">Acordou<input type="time" value={a.wake_time} onChange={(e) => setA({ ...a, wake_time: e.target.value, sleep_hours: null })} /></label>
                </div>
              ) : <button type="button" className="disclose" onClick={() => setTimes(true)}>Informar horário de dormir e acordar</button>}
            </div>
          )}
          {step.key === 'note' && (
            <textarea value={a.note} onChange={(e) => setA({ ...a, note: e.target.value })} maxLength={1000} rows={5} autoFocus
              aria-label="Anotação do dia" placeholder="Eventos do dia, estresse, mudanças de rotina…" />
          )}
          {error && <p className="error" role="alert">{error}</p>}
        </div>

        <div className="flow-foot">
          {last
            ? <button type="button" className="btn primary block" onClick={finish} disabled={busy}>{busy ? 'Salvando…' : 'Concluir check-in'}</button>
            : <button type="button" className="btn primary block" onClick={next} disabled={!canAdvance}>{step.optional && !answered[step.key] ? 'Pular' : 'Próxima'}</button>}
        </div>
      </div>
    </div>
  );
}

/**
 * Cartão do check-in: mostra o resumo do dia e abre o fluxo guiado.
 * Com onDate, permite navegar entre dias (usado na aba Saúde).
 */
export default function Checkin({ date: controlled, onDate, onChange, version = 0 }) {
  // `version` muda quando outra parte da tela altera os dados (ex.: importação de sono).
  const { data: sleepLogs } = useLoad('/sleep', [version]);
  const today = dateKey(new Date());
  const date = controlled ?? today;
  const { data: entries, error, reload } = useLoad('/mood');
  const [open, setOpen] = useState(false);
  const entry = entries?.find((m) => m.date === date);
  const imported = sleepLogs?.find((n) => n.date === date);
  const lastSleep = [...(entries ?? [])].reverse().find((m) => m.sleep_hours != null && m.date !== date)?.sleep_hours ?? 7;
  const isToday = date === today;
  const v = entry ? moodOf(entry) : null;
  const facts = entry ? [
    entry.sleep_hours != null && `${fmtHours(entry.sleep_hours)} h de sono`,
    entry.irritability > 0 && `irritabilidade ${LEVELS[entry.irritability].label.toLowerCase()}`,
    entry.anxiety > 0 && `ansiedade ${LEVELS[entry.anxiety].label.toLowerCase()}`,
    entry.energy != null && `energia ${ENERGY[entry.energy + 2].label.toLowerCase()}`,
    entry.alcohol && 'álcool/substâncias',
  ].filter(Boolean) : [];

  return (
    <section className="card stack" aria-label="Check-in do dia">
      <div className="card-title">
        {onDate ? (
          <div className="row" style={{ gap: 2 }}>
            <button className="icon-btn" onClick={() => onDate(dateKey(addDays(new Date(noon(date)), -1)))} aria-label="Dia anterior">‹</button>
            <h2 data-cap="">{isToday ? 'Hoje' : new Date(noon(date)).toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' })}</h2>
            <button className="icon-btn" disabled={isToday} onClick={() => onDate(dateKey(addDays(new Date(noon(date)), 1)))} aria-label="Dia seguinte">›</button>
          </div>
        ) : <h2>Check-in do dia</h2>}
        {entry && <span className="tag ok">Feito</span>}
      </div>
      {error && <p className="error small" role="alert">{error.message}</p>}

      {entry ? (
        <>
          <div className="row" style={{ gap: 12 }}>
            <i className="mood-chip" style={{ background: v === null ? 'linear-gradient(90deg, var(--down) 50%, var(--up) 50%)' : moodColor(v) }} />
            <div className="grow">
              <div className="mood-label">{moodTitle(entry)}</div>
              {facts.length > 0 && <p className="muted small" data-cap="">{facts.join(' · ')}</p>}
            </div>
          </div>
          {entry.note && <p className="small">{entry.note}</p>}
          <div><button className="btn sm" onClick={() => setOpen(true)}>Editar respostas</button></div>
        </>
      ) : (
        <>
          <p className="muted">{entries ? (isToday ? 'Humor, sono e como foi o dia. Leva menos de um minuto.' : 'Nenhum registro neste dia.') : 'Carregando…'}{imported ? ` Sono importado: ${fmtHours(imported.hours)} h.` : ''}</p>
          <button className="btn primary block" onClick={() => setOpen(true)} disabled={!entries}>{isToday ? 'Fazer check-in' : 'Registrar este dia'}</button>
        </>
      )}

      {open && <Flow date={date} initial={entry ?? (imported ? { ...EMPTY, sleep_hours: imported.hours, bed_time: imported.bed_time, wake_time: imported.wake_time } : null)} lastSleep={lastSleep} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); reload(); onChange?.(); }} />}
    </section>
  );
}
