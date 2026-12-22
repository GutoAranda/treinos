import { useState } from 'react';
import { api, useLoad } from '../api.js';
import { ExerciseFilters, ExerciseForm, materialize, useCatalog, useExerciseFilter } from '../components/ExercisePicker.jsx';
import { ExerciseSheet } from '../components/Library.jsx';
import { imageUrl, useLibrary } from '../library.js';
import { LineChart } from '../components/Charts.jsx';
import { fmtDate, fmtKg, fmtNum, fmtSet, fmtShort, getUnit, isCardio, safeUrl, toDisplay } from '../util.js';
import { Loading, ask } from '../components/Dialog.jsx';
import Icon from '../components/Icon.jsx';

export function Exercises() {
  const { data: exercises, error, reload } = useLoad('/exercises');
  const catalog = useCatalog(exercises);
  const [mineOnly, setMineOnly] = useState(false);
  const f = useExerciseFilter(mineOnly ? catalog.filter((e) => !e.libOnly) : catalog);
  const [creating, setCreating] = useState(false);
  return (
    <>
      <a className="back" href="#/rotinas">← Treino</a>
      <div className="page-head">
        <h1>Exercícios</h1>
        <button className="btn primary" onClick={() => setCreating(true)}><Icon name="adicionar" size={16} />Novo</button>
      </div>
      {creating && <ExerciseForm onCancel={() => setCreating(false)} onSaved={() => { setCreating(false); reload(); }} />}
      {error && <p className="error">{error.message}</p>}
      <ExerciseFilters f={f} />
      <div className="row between">
        <span className="muted small">{f.total} exercício{f.total === 1 ? '' : 's'}</span>
        <label className="row small"><input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} /> Só os que já usei ou criei</label>
      </div>
      <div className="grid">
        {f.filtered.map((e) => (
          <a key={e.id} className="card row" style={{ padding: '12px 14px' }} href={e.libOnly ? `#/biblioteca/${e.lib.id}` : `#/exercicios/${e.id}`}>
            {e.lib?.frames > 0 && <img className="thumb" src={imageUrl(e.lib.id, 0)} alt="" loading="lazy" />}
            <span className="grow">
              <span style={{ display: 'block' }}>{e.name} {e.is_custom && !e.lib ? <span className="tag">personalizado</span> : null}</span>
              <span className="muted small">{e.muscle_group} · {e.equipment}</span>
            </span>
            {e.times_done > 0 && <span className="muted small tabnum">{e.times_done}×</span>}
            <span className="muted">›</span>
          </a>
        ))}
      </div>
      {f.total > f.filtered.length && <p className="muted small center">Mostrando {f.filtered.length} de {f.total}. Use a busca ou os filtros para ver os demais.</p>}
      {exercises && f.total === 0 && <p className="empty">Nenhum exercício encontrado.</p>}
    </>
  );
}

/** Ficha de um exercício da biblioteca que ainda não faz parte da conta. */
export function LibraryEntry({ id }) {
  const lib = useLibrary();
  const [error, setError] = useState('');
  const entry = lib?.byId.get(id);
  if (!lib) return <Loading />;
  if (!entry) return <p className="empty">Exercício não encontrado na biblioteca.</p>;
  const add = async () => {
    try {
      const created = await materialize({ libOnly: true, name: entry.name, muscle_group: entry.group, equipment: entry.equipment, lib: entry });
      window.location.hash = `#/exercicios/${created.id}`;
    } catch (e) { setError(e.message); }
  };
  return (
    <>
      <div>
        <a className="back" href="#/exercicios">← Exercícios</a>
        <h1>{entry.name}</h1>
        <p className="muted small">{entry.group} · {entry.equipment}</p>
      </div>
      <div className="cols">
        <section className="card"><ExerciseSheet entry={entry} /></section>
        <section className="card stack">
          <h2>Ainda não está nos seus exercícios</h2>
          <p className="muted small">Adicione para usar em rotinas e treinos e acompanhar recordes e evolução.</p>
          {error && <p className="error small" role="alert">{error}</p>}
          <button className="btn primary" onClick={add}>Adicionar aos meus exercícios</button>
        </section>
      </div>
    </>
  );
}

// [rótulo, unidade, converter]
const STRENGTH = {
  best_1rm: ['1RM estimado', () => ` ${getUnit()}`, toDisplay],
  best_weight: ['Carga máxima', () => ` ${getUnit()}`, toDisplay],
  volume: ['Volume', () => ` ${getUnit()}`, toDisplay],
  max_reps: ['Repetições', () => ' reps', (v) => v],
  seconds: ['Tempo', () => ' s', (v) => v],
};

/** Compara as últimas 4 semanas com as 4 anteriores: melhor 1RM estimado e volume médio por treino. */
function trend(history, now = Date.now()) {
  const week = 7 * 86400000;
  const span = (from, to) => history.filter((h) => { const t = new Date(h.date).getTime(); return t > now - from * week && t <= now - to * week; });
  const recent = span(4, 0), before = span(8, 4);
  if (!recent.length || !before.length) return null;
  const top = (list, k) => Math.max(...list.map((h) => h[k]));
  const mean = (list, k) => list.reduce((a, h) => a + h[k], 0) / list.length;
  const change = (a, b) => (b > 0 ? Math.round(((a - b) / b) * 100) : null);
  return { one_rm: change(top(recent, 'best_1rm'), top(before, 'best_1rm')), volume: change(mean(recent, 'volume'), mean(before, 'volume')), sessions: [recent.length, before.length] };
}
const signedPct = (v) => (v == null ? '–' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}%`);
const CARDIO = {
  km: ['Distância', () => ' km', (v) => v],
  minutes: ['Tempo', () => ' min', (v) => v],
};

const VIEWS = [['como', 'Como fazer'], ['recordes', 'Recordes'], ['evolucao', 'Evolução'], ['historico', 'Histórico']];

export function ExerciseDetail({ id }) {
  const { data, error, reload } = useLoad(`/exercises/${id}/stats`);
  const { data: prefs } = useLoad('/settings');
  const lib = useLibrary();
  const [picked, setMetric] = useState(null);
  const [view, setView] = useState(null); // aba da ficha
  const [editing, setEditing] = useState(false);
  const [err, setErr] = useState('');
  if (error) return <p className="error">{error.message}</p>;
  if (!data) return <Loading />;

  const { exercise: e, history, records, rep_records: repRecords = [] } = data;
  const tr = trend(history);
  const note = prefs?.exercise_notes?.[e.id];
  const entry = lib?.find(e.name);
  const tabNow = view ?? (history.length ? 'recordes' : entry ? 'como' : 'recordes');
  const cardio = isCardio(e);
  // Só oferece as métricas que têm algum dado neste exercício.
  const METRICS = cardio ? CARDIO : Object.fromEntries(Object.entries(STRENGTH).filter(([k]) => ['best_1rm', 'best_weight'].includes(k) || history.some((h) => h[k] > 0)));
  const metric = picked in METRICS ? picked : Object.keys(METRICS)[0];
  const rec = (r, fmt) => (r ? <><b>{fmt(r.value)}</b><span>{fmtDate(r.date, { day: 'numeric', month: 'short', year: '2-digit' })}</span></> : <><b>—</b><span>sem registro</span></>);
  const remove = async () => {
    if (!await ask(`Excluir o exercício "${e.name}"?`)) return;
    try { await api(`/exercises/${id}`, { method: 'DELETE' }); window.location.hash = '#/exercicios'; } catch (x) { setErr(x.message); }
  };

  return (
    <>
      <div>
        <a className="back" href="#/exercicios">← Exercícios</a>
        <div className="page-head">
          <h1>{e.name}</h1>
          {e.is_custom ? <button className="btn sm" onClick={() => setEditing(!editing)}>Editar</button> : null}
        </div>
        <p className="muted small">{e.muscle_group} · {e.equipment}</p>
      </div>
      {editing && (
        <>
          <ExerciseForm initial={e} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />
          <button className="btn ghost danger block" onClick={remove}>Excluir exercício</button>
        </>
      )}
      {err && <p className="error">{err}</p>}

      {note && (note.note || safeUrl(note.url)) && (
        <p className="hint">📌 {note.note} {safeUrl(note.url) && <a href={safeUrl(note.url)} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>ver execução</a>}</p>
      )}
      <div className="seg" role="tablist" aria-label="Partes da ficha">
        {VIEWS.filter(([k]) => k !== 'como' || entry).map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={tabNow === k} className={tabNow === k ? 'on' : ''} onClick={() => setView(k)}>{label}</button>)}
      </div>
      <div className="stack" style={{ maxWidth: 720 }}>
      {tabNow === 'como' && entry && <section className="card"><ExerciseSheet entry={entry} /></section>}
      {tabNow === 'recordes' && (<>
      <p className="section-title" style={{ marginTop: 0 }}>Recordes pessoais</p>
      {cardio ? (
        <div className="stats two">
          <div className="stat"><span>Maior distância no treino</span>{rec(records.km, (v) => `${fmtNum(v)} km`)}</div>
          <div className="stat"><span>Maior tempo no treino</span>{rec(records.minutes, (v) => `${fmtNum(v)} min`)}</div>
        </div>
      ) : (
        <div className="stats two">
          <div className="stat"><span>Maior carga</span>{rec(records.weight, fmtKg)}</div>
          <div className="stat"><span>1RM estimado</span>{rec(records.one_rm, fmtKg)}</div>
          <div className="stat"><span>Maior volume no treino</span>{rec(records.volume, fmtKg)}</div>
          <div className="stat"><span>Mais repetições</span>{rec(records.reps, (v) => `${v} reps`)}</div>
        </div>
      )}

      {!cardio && repRecords.length > 0 && (
        <>
          <p className="section-title">Recordes por faixa de repetições</p>
          <div className="card stack tight">
            <div className="rep-records">
              {repRecords.map((r) => <div key={r.reps}><b>{fmtKg(r.weight)}</b><span>{r.reps === 1 ? '1 repetição' : `${r.reps} repetições`}</span></div>)}
            </div>
            <p className="muted small">Maior carga já feita com pelo menos esse número de repetições.</p>
          </div>
        </>
      )}
      {!cardio && records.seconds && <div className="stat"><span>Maior tempo em uma série</span>{rec(records.seconds, (v) => `${v} s`)}</div>}

      </>)}
      {tabNow === 'evolucao' && (<>
      {tr && (
        <div className="stats two">
          <div className="stat"><b>{signedPct(tr.one_rm)}</b><span>1RM estimado: últimas 4 semanas contra as 4 anteriores</span></div>
          <div className="stat"><b>{signedPct(tr.volume)}</b><span>volume médio por treino ({tr.sessions[0]} contra {tr.sessions[1]} treinos)</span></div>
        </div>
      )}
      <p className="section-title" style={{ marginTop: 0 }}>Evolução</p>
      <div className="card stack">
        <div className="chips">
          {Object.entries(METRICS).map(([k, [label]]) => (
            <button key={k} className={`chip${metric === k ? ' on' : ''}`} onClick={() => setMetric(k)}>{label}</button>
          ))}
        </div>
        <LineChart points={history.filter((h) => h[metric] > 0).map((h) => ({ label: fmtShort(h.date), value: METRICS[metric][2](h[metric]) }))} unit={METRICS[metric][1]()} />
      </div>

      </>)}
      {tabNow === 'historico' && (<>
      {history.length === 0 && <p className="empty">Você ainda não registrou este exercício.</p>}
      {[...history].reverse().map((h) => (
        <a key={h.workout_id} className="card" href={`#/historico/${h.workout_id}`}>
          <div className="row between"><b className="truncate">{h.workout_name}</b><span className="muted small">{fmtDate(h.date)}</span></div>
          <p className="small tabnum muted">{h.sets.map(fmtSet).join('  ·  ')}</p>
        </a>
      ))}
      </>)}
      </div>
    </>
  );
}
