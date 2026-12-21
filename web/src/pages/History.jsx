import { useEffect, useState } from 'react';
import { api, useLoad } from '../api.js';
import { WorkoutCard } from './Home.jsx';
import { addDays, dateKey, fmtDate, fmtDuration, fmtSet, fmtTime, fmtVolume, SET_TYPES, startOfWeek, WEEK_ORDER, WEEKDAYS } from '../util.js';
import { Loading, ask } from '../components/Dialog.jsx';
import BodyMap from '../components/BodyMap.jsx';
import { muscleLoad, useLibrary } from '../library.js';
import Icon from '../components/Icon.jsx';

function MonthCalendar({ workouts, selected, onSelect }) {
  // Abre no mês do treino mais recente (um mês vazio não ajuda ninguém).
  const [month, setMonth] = useState(() => { const d = workouts[0] ? new Date(workouts[0].started_at) : new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); return d; });
  const done = new Set(workouts.map((w) => dateKey(w.started_at)));
  const first = startOfWeek(month);
  const cells = Array.from({ length: 42 }, (_, i) => addDays(first, i));
  const weeks = cells[35].getMonth() === month.getMonth() ? 6 : 5;
  const shift = (n) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  const today = dateKey(new Date());
  return (
    <div className="card stack">
      <div className="row between">
        <button className="icon-btn" onClick={() => shift(-1)} aria-label="Mês anterior"><Icon name="voltar" /></button>
        <b data-cap="">{month.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</b>
        <button className="icon-btn" onClick={() => shift(1)} aria-label="Próximo mês"><Icon name="avancar" /></button>
      </div>
      <div className="week">
        {WEEK_ORDER.map((d) => <div key={d} className="center muted" style={{ fontSize: '0.7rem' }}>{WEEKDAYS[d]}</div>)}
        {cells.slice(0, weeks * 7).map((d) => {
          const key = dateKey(d);
          const inMonth = d.getMonth() === month.getMonth();
          return (
            <button key={key} type="button" disabled={!done.has(key)} aria-pressed={selected === key} aria-label={`Dia ${d.getDate()}: ${done.has(key) ? 'ver treino' : 'sem treino'}`}
              onClick={() => onSelect(selected === key ? null : key)} className="center tabnum small" style={{ border: 0, minHeight: 40, boxShadow: selected === key ? '0 0 0 3px var(--text)' : 'none', padding: '5px 0', borderRadius: 8, opacity: inMonth ? 1 : 0.3,
              background: done.has(key) ? 'var(--accent)' : 'transparent', color: done.has(key) ? 'var(--accent-ink)' : 'inherit',
              fontWeight: done.has(key) ? 700 : 400, outline: key === today ? '1.5px solid var(--accent)' : 'none', outlineOffset: -1 }}>
              {d.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Relatório de treino em texto, para copiar ou enviar a quem orienta o treino (personal, assistente). */
function ReportSheet({ onClose }) {
  const [weeks, setWeeks] = useState(4);
  const [text, setText] = useState(null);
  const [msg, setMsg] = useState('');
  useEffect(() => { setText(null); api(`/workouts/report?weeks=${weeks}`).then((r) => setText(r.text)).catch((e) => setMsg(e.message)); }, [weeks]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setMsg('Texto copiado.'); } catch { setMsg('Não deu para copiar sozinho: selecione o texto e copie.'); }
  };
  const share = async () => {
    try { await navigator.share({ title: 'Relatório de treino', text }); } catch (e) { if (e?.name !== 'AbortError') copy(); }
  };
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Relatório de treino">
        <div className="row between">
          <h2>Relatório de treino</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar"><Icon name="fechar" /></button>
        </div>
        <p className="muted small">Plano, adesão, evolução por exercício e sessões, em texto. Só treino: nada de saúde, humor ou medicação.</p>
        <div className="chips" role="radiogroup" aria-label="Período">
          {[4, 8, 12].map((n) => <button key={n} role="radio" aria-checked={weeks === n} className={`chip${weeks === n ? ' on' : ''}`} onClick={() => setWeeks(n)}>{n} semanas</button>)}
        </div>
        <pre className="modal-body report-text" tabIndex={0} aria-label="Texto do relatório">{text ?? 'Montando o relatório…'}</pre>
        {msg && <p className="muted small" role="status">{msg}</p>}
        <div className="row">
          <button className="btn primary grow" disabled={!text} onClick={copy}>Copiar texto</button>
          {typeof navigator.share === 'function' && <button className="btn grow" disabled={!text} onClick={share}>Enviar</button>}
        </div>
      </div>
    </div>
  );
}

export function History() {
  const { data: workouts, error } = useLoad('/workouts');
  const [q, setQ] = useState('');
  const [day, setDay] = useState(null);
  const [report, setReport] = useState(false);
  if (error) return <p className="error">{error.message}</p>;
  if (!workouts) return <Loading />;

  const needle = q.trim().toLowerCase();
  const shownList = workouts.filter((w) => (!day || dateKey(w.started_at) === day)
    && (!needle || w.name.toLowerCase().includes(needle) || w.exercise_names.some((n) => n.toLowerCase().includes(needle))));
  const groups = [];
  for (const w of shownList) {
    const label = new Date(w.started_at).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    if (groups.at(-1)?.label !== label) groups.push({ label, items: [] });
    groups.at(-1).items.push(w);
  }
  return (
    <>
      <div><a className="back" href="#/rotinas">← Treino</a>
        <div className="row between"><h1>Histórico</h1>{workouts.length > 0 && <button className="btn sm" onClick={() => setReport(true)}>Relatório de treino</button>}</div>
      </div>
      {report && <ReportSheet onClose={() => setReport(false)} />}
      <div className="cols side">
        <div className="stack" style={{ order: 2 }}>
          <div className="row">
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por treino ou exercício" aria-label="Buscar no histórico" />
            {day && <button className="btn sm" onClick={() => setDay(null)}>Todos os dias</button>}
          </div>
          {workouts.length === 0 && <p className="empty">Seus treinos concluídos aparecem aqui.</p>}
          {workouts.length > 0 && shownList.length === 0 && <p className="empty">Nenhum treino encontrado com esse filtro.</p>}
          {groups.map((g) => (
            <div key={g.label} className="stack tight">
              <p className="section-title" data-cap="">{g.label} · {g.items.length} treino{g.items.length === 1 ? '' : 's'}</p>
              <div className="card link-rows">
                {g.items.map((w) => (
                  <a key={w.id} href={`#/historico/${w.id}`}>
                    <span className="grow" style={{ minWidth: 0 }}>
                      <b className="truncate" style={{ display: 'block' }}>{w.name}</b>
                      <span className="muted small tabnum">{fmtDuration(w.duration_seconds)} · {fmtVolume(w.volume)} · {w.sets_count} séries{w.missed_sets ? ` · ${w.missed_sets} não feita${w.missed_sets === 1 ? '' : 's'}` : ''}</span>
                    </span>
                    <span className="muted small tabnum" style={{ whiteSpace: 'nowrap' }}>{new Date(w.started_at).toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric' })}</span>
                  </a>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="cal-col"><MonthCalendar workouts={workouts} selected={day} onSelect={setDay} /></div>
      </div>
    </>
  );
}

const LEVEL = {
  up: ['Acima do último treino', 'up'], down: ['Abaixo do último treino', 'down'], same: ['No nível do último treino', 'same'],
  first: ['Primeiro registro destes exercícios', 'same'], deload: ['Treino de deload', 'same'],
};
const TREND = { up: ['↑', 'subiu'], down: ['↓', 'caiu'], same: ['=', 'igual'], new: ['•', 'primeira vez'], skipped: ['–', 'não feito'] };
/** Rendimento do treino: veredito, plano cumprido e cada exercício contra a sessão anterior dele. */
function Feedback({ f }) {
  // Subir nas cargas deixando boa parte do treino sem fazer não é um treino acima do anterior.
  const partial = f.level === 'up' && f.plan.sets.planned > 0 && f.plan.sets.done / f.plan.sets.planned < 0.75;
  const [title, tone] = partial ? ['Cargas acima, treino incompleto', 'same'] : LEVEL[f.level];
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  const sub = f.level === 'deload' ? 'Carga reduzida de propósito: não entra na comparação.'
    : f.compared ? [f.up && n(f.up, 'exercício subiu', 'exercícios subiram'), f.same && n(f.same, 'ficou igual', 'ficaram iguais'), f.down && n(f.down, 'caiu', 'caíram')].filter(Boolean).join(' · ')
      : 'Ainda não há sessão anterior para comparar.';
  const dv = f.volume.prev > 0 ? Math.round(((f.volume.now - f.volume.prev) / f.volume.prev) * 100) : null;
  const facts = [
    f.plan.sets.planned > 0 && [`${f.plan.sets.done} de ${f.plan.sets.planned}`, 'séries planejadas'],
    f.plan.reps.total > 0 && [`${f.plan.reps.kept} de ${f.plan.reps.total}`, 'séries no mínimo de repetições'],
    f.plan.loads.total > 0 && [`${f.plan.loads.kept} de ${f.plan.loads.total}`, 'séries na carga planejada'],
    dv != null && !f.deload && [`${dv > 0 ? '+' : ''}${dv}%`, 'volume contra a última vez desta rotina'],
  ].filter(Boolean);
  return (
    <section className={`card stack rend ${tone}`} aria-label="Rendimento do treino">
      <div>
        <p className="rend-kicker">Rendimento</p>
        <h2>{title}</h2>
        <p className="muted small">{sub}{f.records > 0 ? ` · ${n(f.records, 'recorde pessoal', 'recordes pessoais')}` : ''}</p>
      </div>
      {facts.length > 0 && <div className="rend-facts">{facts.map(([v, l]) => <div key={l}><b>{v}</b><span>{l}</span></div>)}</div>}
      <div className="rend-list">
        {f.exercises.map((e, i) => (
          <div key={i} className={`rend-row ${e.trend}`}>
            <span className="rend-mark" aria-hidden="true">{TREND[e.trend][0]}</span>
            <span className="grow"><b>{e.name}</b><span className="muted small tabnum">{e.trend === 'skipped' ? 'não feito' : e.prev ? `${e.prev} → ${e.now}` : `${e.now} · primeira vez`}</span></span>
            {e.record ? <span className="tag gold">{e.record === 'carga' ? 'recorde de carga' : 'recorde de 1RM'}</span> : e.trend !== 'skipped' && <span className="sr-only">{TREND[e.trend][1]}</span>}
          </div>
        ))}
      </div>
      <p className="muted small">Cada exercício é comparado pela melhor série da sessão anterior dele; com a melhor série igual, decide o volume.</p>
    </section>
  );
}

export function WorkoutDetail({ id }) {
  const lib = useLibrary();
  const [w, setW] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api(`/workouts/${id}`).then(setW).catch((e) => setError(e.message)); }, [id]);
  if (!w) return error ? <p className="error">{error}</p> : <Loading />;

  const sets = w.exercises.flatMap((x) => x.sets);
  const missedSets = w.exercises.reduce((a, x) => a + (x.missed?.length ?? 0), 0);
  const missedExercises = w.exercises.filter((x) => x.sets.length === 0).length;
  const volume = sets.filter((s) => s.type !== 'warmup').reduce((a, s) => a + (s.weight ?? 0) * (s.reps ?? 0), 0);
  const duration = w.finished_at ? (new Date(w.finished_at) - new Date(w.started_at)) / 1000 : 0;
  // Cria uma rotina com os mesmos exercícios, séries e descansos deste treino.
  const saveAsRoutine = async () => {
    try {
      const routine = await api('/routines', { method: 'POST', body: {
        name: `${w.name} (do treino de ${fmtDate(w.started_at, { day: 'numeric', month: 'short' })})`,
        exercises: w.exercises.map((x) => ({ exercise_id: x.exercise_id, target_sets: Math.max(1, [...x.sets, ...(x.missed ?? [])].filter((s) => s.type !== 'warmup').length), target_reps: x.target_reps ?? '', rest_seconds: x.rest_seconds ?? 90, superset: !!x.superset })),
      } });
      window.location.hash = `#/rotinas/${routine.id}`;
    } catch (e) { setError(e.message); }
  };
  const remove = async () => {
    if (!await ask('Excluir este treino do histórico? Esta ação não pode ser desfeita.')) return;
    await api(`/workouts/${id}`, { method: 'DELETE' });
    window.location.hash = '#/historico';
  };

  return (
    <>
      <div>
        <a className="back" href="#/historico">← Histórico</a>
        <div className="page-head">
          <h1>{w.name}</h1>
          {w.finished_at && <a className="btn sm" href={`#/historico/${id}/editar`}>Editar</a>}
        </div>
        <p className="muted small" data-cap="">
          {fmtDate(w.started_at, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · {fmtTime(w.started_at)}
        </p>
      </div>
      {missedSets > 0 && <p className="banner">Ficaram sem fazer <b>{missedSets} série{missedSets === 1 ? '' : 's'}</b> de {sets.length + missedSets} planejadas{missedExercises ? `, incluindo ${missedExercises} exercício${missedExercises === 1 ? '' : 's'} inteiro${missedExercises === 1 ? '' : 's'}` : ''}.</p>}
      <div className="stats">
        <div className="stat"><b>{fmtDuration(duration)}</b><span>duração</span></div>
        <div className="stat"><b>{fmtVolume(volume)}</b><span>volume</span></div>
        <div className="stat"><b>{sets.length}</b><span>séries</span></div>
      </div>
      {w.notes && <p className="card">{w.notes}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {w.feedback && <Feedback f={w.feedback} />}
      {lib && Object.keys(muscleLoad(lib, w.exercises)).length > 0 && (
        <section className="card stack tight">
          <h2>Músculos trabalhados</h2>
          <BodyMap load={muscleLoad(lib, w.exercises)} />
        </section>
      )}
      {w.exercises.map((x, i) => (
        <div key={i} className="card">
          <div className="row between"><a href={`#/exercicios/${x.exercise_id}`}><h2>{x.name}</h2></a>{x.sets.length === 0 && <span className="tag warn">não feito</span>}</div>
          {x.replaced && <p className="muted small">No lugar de {x.replaced}</p>}
          {x.notes && <p className="muted small">{x.notes}</p>}
          <div style={{ marginTop: 8 }}>
            {x.sets.map((s, j) => (
              <div key={j} className="row tabnum" style={{ padding: '3px 0' }}>
                <span className={`set-no ${s.type}`} style={{ display: 'grid', placeItems: 'center', width: 26, height: 26, fontSize: '0.8rem' }} title={SET_TYPES[s.type].label}>
                  {SET_TYPES[s.type].short ?? x.sets.slice(0, j + 1).filter((t) => t.type !== 'warmup' && t.type !== 'drop').length}
                </span>
                <span>{fmtSet(s)}</span>
              </div>
            ))}
            {(x.missed ?? []).map((s, j) => (
              <div key={`m${j}`} className="row tabnum set-missed" style={{ padding: '3px 0' }}>
                <span className="set-no" style={{ display: 'grid', placeItems: 'center', width: 26, height: 26, fontSize: '0.8rem' }} aria-hidden="true">–</span>
                <span>{s.type === 'warmup' ? 'Aquecimento' : 'Série'} não feita{s.weight != null || s.reps != null ? ` · previsto ${fmtSet(s)}` : ''}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
      {w.finished_at && <button className="btn block" onClick={saveAsRoutine}>Salvar como rotina</button>}
      <button className="btn ghost danger block" onClick={remove}>Excluir treino</button>
    </>
  );
}
