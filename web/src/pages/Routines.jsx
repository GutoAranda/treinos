import { useEffect, useState } from 'react';
import { api, startWorkout, useLoad } from '../api.js';
import ExercisePicker from '../components/ExercisePicker.jsx';
import { REST_OPTIONS, WEEKDAYS, WEEKDAYS_LONG, WEEK_ORDER, addDays, dateKey, fmtDate, fmtDuration, fmtKg, fmtRest, getUnit, startOfWeek, toDisplay, toKg } from '../util.js';
import { Loading, ask } from '../components/Dialog.jsx';
import SortList, { moved } from '../components/Reorder.jsx';
import { TEMPLATES } from '../data/templates.js';
import { BodyFigure } from '../components/BodyMap.jsx';
import { imageUrl, routineFocus, useLibrary } from '../library.js';
import Substitute from '../components/Substitute.jsx';
import { SheetModal } from '../components/Library.jsx';
import { workoutBlock } from '../data/today.js';
import { hhmm } from '../data/plan.js';
import { decodePlan, decodeRoutine, encodePlan, encodeRoutine, routineLink } from '../share.js';
import { MUSCLE_GROUPS, EQUIPMENT } from '../data/logic.js';
import Icon from '../components/Icon.jsx';

/** Duração aproximada: cada série leva cerca de 40 s de execução mais o descanso. */
const estimate = (r) => {
  const sets = r.exercises.reduce((a, x) => a + x.target_sets, 0);
  const minutes = Math.round(r.exercises.reduce((a, x) => a + x.target_sets * (40 + x.rest_seconds), 0) / 60 / 5) * 5;
  return { sets, minutes };
};

/**
 * Rotina como cartão-pôster: a figura ampliada na região mais trabalhada, a sigla, o nome e o botão de iniciar.
 * Tocar no cartão abre a rotina.
 */
function RoutineCard({ r, lib, today, onError }) {
  const focus = routineFocus(lib, r);
  const load = focus.load;
  // Sigla: a letra de "Treino A" ou de "A · Peito"; senão, a inicial do nome.
  const parts = r.name.split(/\s*[·—–]\s*/);
  const head = parts[0].replace(/^treino\s+/i, '').trim();
  const sigla = head.length <= 3 ? head.toUpperCase() : r.name.trim()[0].toUpperCase();
  const title = parts.length > 1 && head.length <= 3 ? parts.slice(1).join(' · ') : r.name;
  return (
    <div className={`poster${today ? ' today' : ''}`}>
      <a className="poster-link" href={`#/rotinas/${r.id}`} aria-label={`Abrir a rotina ${r.name}`}>
        <span className="poster-fig">{lib && <BodyFigure load={load} side={focus.side} crop={focus.crop} label={`Músculos trabalhados em ${r.name}`} />}</span>
        <span className="poster-top"><span className="poster-letter">{sigla}</span>{today && <span className="poster-tag">hoje</span>}</span>
        <span className="poster-bottom"><b>{title}</b><span>{r.exercises.length} exercício{r.exercises.length === 1 ? '' : 's'} · ~{estimate(r).minutes} min</span></span>
      </a>
      <button className="poster-go" onClick={() => startWorkout(r.id).catch((e) => onError(e.message))} aria-label={`Iniciar treino ${r.name}`}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9-5.5z" /></svg>
      </button>
    </div>
  );
}

/** Modelos prontos: cria as rotinas do modelo em uma pasta com o nome dele. */
function Templates({ onDone, onError }) {
  const [busy, setBusy] = useState('');
  const use = async (t) => {
    setBusy(t.id);
    try {
      const all = await api('/exercises');
      const byName = new Map(all.map((e) => [e.name.toLowerCase(), e]));
      const made = [];
      for (const r of t.routines) {
        const exercises = r.exercises.filter((x) => byName.has(x.exercise.toLowerCase()))
          .map((x) => ({ exercise_id: byName.get(x.exercise.toLowerCase()).id, target_sets: x.target_sets, target_reps: x.target_reps, rest_seconds: x.rest_seconds, superset: false }));
        made.push(await api('/routines', { method: 'POST', body: { name: r.name, notes: '', exercises } }));
      }
      const prefs = await api('/settings');
      await api('/settings', { method: 'PUT', body: { routine_folders: { ...prefs.routine_folders, ...Object.fromEntries(made.map((r) => [r.id, t.name])) } } });
      // Sem plano semanal ainda: os dias sugeridos pelo modelo entram como ponto de partida.
      const schedule = await api('/schedule');
      if (schedule.length === 0) await api('/schedule', { method: 'PUT', body: { days: Object.fromEntries(t.days.map((d, i) => [d, made[i % made.length].id])) } });
      window.dispatchEvent(new Event('treinos:data'));
      onDone(`Modelo "${t.name}" criado: ${made.length} rotinas na pasta de mesmo nome.`);
    } catch (e) { onError(e.message); }
    setBusy('');
  };
  return (
    <div className="grid">
      {TEMPLATES.map((t) => (
        <div key={t.id} className="card stack tight">
          <b>{t.name}</b>
          <p className="muted small">{t.about}</p>
          <p className="small">{t.routines.map((r) => `${r.name} (${r.exercises.length})`).join(' · ')}</p>
          <div><button className="btn sm primary" disabled={!!busy} onClick={() => use(t)}>{busy === t.id ? 'Criando…' : 'Usar este modelo'}</button></div>
        </div>
      ))}
    </div>
  );
}

/**
 * Semana de treino em trilha vertical: uma linha por treino da semana e, no dia de hoje, um bloco em destaque
 * com o botão de iniciar. Tocar em um treino de outro dia troca a rotina daquele dia.
 */
function WeekTrail({ routines, schedule, workouts, active, onStart, onChanged, time }) {
  const [editing, setEditing] = useState(null); // dia da semana em edição, ou 'all'
  const days = Object.fromEntries((schedule ?? []).map((s) => [s.weekday, s.routine_id]));
  const monday = startOfWeek(new Date());
  const todayDow = new Date().getDay();
  const todayIdx = WEEK_ORDER.indexOf(todayDow);
  const byId = new Map(routines.map((r) => [r.id, r]));
  const doneOn = (i) => (workouts ?? []).find((w) => dateKey(w.started_at) === dateKey(addDays(monday, i)));
  const change = async (dow, value) => {
    await api('/schedule', { method: 'PUT', body: { days: { ...days, [dow]: value ? Number(value) : null } } });
    onChanged();
  };
  const picker = (dow) => (
    <label className="field trail-edit">{WEEKDAYS_LONG[dow]}
      <select value={days[dow] ?? ''} onChange={(e) => { change(dow, e.target.value); if (editing !== 'all') setEditing(null); }} autoFocus={editing !== 'all'}>
        <option value="">Descanso</option>
        {routines.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
      </select>
    </label>
  );
  const rows = WEEK_ORDER.map((dow, i) => ({ dow, i, routine: byId.get(days[dow]), done: doneOn(i) }));
  const rest = rows.filter((r) => !r.routine && !r.done && r.i !== todayIdx).map((r) => WEEKDAYS_LONG[r.dow].toLowerCase());
  const total = rows.filter((r) => r.routine).length;
  const doneCount = rows.filter((r) => r.done).length;
  const todayRow = rows[todayIdx];
  const hero = () => {
    const r = todayRow.routine;
    const title = active ? active.name : todayRow.done ? 'Treino concluído' : r ? r.name : 'Dia livre';
    const sub = active ? 'Em andamento.' : todayRow.done ? `${todayRow.done.name} · ${fmtDuration(todayRow.done.duration_seconds)}` : r ? `${r.exercises.slice(0, 3).map((x) => x.name).join(', ')}${r.exercises.length > 3 ? ` e mais ${r.exercises.length - 3}` : ''} · ~${estimate(r).minutes} min` : 'Nada planejado. Dá para treinar mesmo assim.';
    return (
      <div className={`trail-today${rows.slice(0, todayIdx).some((x) => x.routine || x.done) ? ' linked' : ''}${rows.slice(todayIdx + 1).some((x) => x.routine || x.done) ? ' has-next' : ''}`} key="hoje">
        <div className={`trail-hero${todayRow.done && !active ? ' done' : ''}`}>
          <span className="k">Hoje · {WEEKDAYS_LONG[todayDow].toLowerCase()}{time && !todayRow.done && !active ? ` · ${time}` : ''}</span>
          <b>{title}</b>
          <span className="s">{sub}</span>
          <div className="row wrap">
            {active ? <a className="btn primary sm" href="#/treino">Continuar treino</a>
              : r && !todayRow.done ? <button className="btn primary sm" onClick={() => onStart(r.id)}>Iniciar treino</button>
                : <button className="btn primary sm" onClick={() => onStart(null)}>Treino livre</button>}
            {!active && <button className="btn ghost sm" onClick={() => setEditing(editing === todayDow ? null : todayDow)}>Trocar</button>}
          </div>
        </div>
        {editing === todayDow && picker(todayDow)}
      </div>
    );
  };
  return (
    <div className="stack tight">
      <div className="row between">
        <p className="section-title" style={{ margin: 0 }}>Sua semana</p>
        {total > 0 && <span className="muted small tabnum">{doneCount} de {Math.max(total, doneCount)} treinos</span>}
      </div>
      <div className="card trail">
        {rows.map((r) => {
          if (r.i === todayIdx) return hero();
          if (!r.routine && !r.done) return null;
          const past = r.i < todayIdx;
          const missed = past && !r.done;
          return (
            <div key={r.dow}>
              <button type="button" className={`trail-row${r.done ? ' done' : ' plan'}${past ? ' past' : ''}${missed ? ' missed' : ''}`} onClick={() => setEditing(editing === r.dow ? null : r.dow)}
                aria-expanded={editing === r.dow} aria-label={`${WEEKDAYS_LONG[r.dow]}: ${r.routine?.name ?? r.done?.name}${r.done ? ', feito' : missed ? ', não feito' : ''}. Tocar para trocar a rotina deste dia.`}>
                <i>{r.done ? '✓' : (r.routine?.name.split(/\s*[·—–-]\s*/)[0].replace(/^treino\s+/i, '').slice(0, 2) || '•')}</i>
                <span className="g"><b>{r.routine?.name ?? r.done.name}</b><span>{WEEKDAYS_LONG[r.dow].toLowerCase()}{r.done ? ` · feito, ${fmtDuration(r.done.duration_seconds)}` : missed ? ' · não feito' : r.i === todayIdx + 1 ? ' · amanhã' : ''}</span></span>
              </button>
              {editing === r.dow && picker(r.dow)}
            </div>
          );
        })}
      </div>
      <p className="muted small" style={{ padding: '0 4px' }}>
        {rest.length ? `Descanso: ${rest.length > 1 ? `${rest.slice(0, -1).join(', ')} e ${rest.at(-1)}` : rest[0]}. ` : ''}
        <button type="button" className="linklike" onClick={() => setEditing(editing === 'all' ? null : 'all')} aria-expanded={editing === 'all'}>{editing === 'all' ? 'Fechar' : 'Mudar os dias'}</button>
      </p>
      {editing === 'all' && <div className="card stack tight">{WEEK_ORDER.map((dow) => <div key={dow}>{picker(dow)}</div>)}</div>}
    </div>
  );
}

/** Adesão ao plano: nota da semana, as três partes (treinos, séries, cargas) e as últimas semanas. */
function AdherenceCard() {
  const { data } = useLoad('/training/adherence');
  if (!data?.length) return null;
  // Começo de semana, ainda sem nada para medir: mostra a semana passada.
  const fresh = data.at(-1).score == null && data.length > 1 && data.at(-2).score != null;
  const now = fresh ? data.at(-2) : data.at(-1);
  const changes = [...new Set(data.flatMap((w) => w.planChanges ?? []))];
  const rows = [
    ['Treinos', now.workouts.done, now.workouts.planned, now.parts.workouts, 'previstos na agenda'],
    ['Séries', now.sets.done, now.sets.planned, now.parts.sets, 'planejadas nos treinos feitos'],
    ['Repetições', now.reps.kept, now.reps.total, now.parts.reps, 'séries no mínimo da faixa ou acima'],
    ['Cargas', now.loads.kept, now.loads.total, now.parts.loads, 'séries na carga planejada ou acima'],
  ];
  return (
    <section className="card adesao" aria-label="Adesão ao plano">
      <div className="adesao-head">
        <div><h2>Adesão ao plano</h2><span className="muted small">{fresh ? 'semana passada' : 'esta semana, até hoje'}</span></div>
        <b className="adesao-nota tabnum">{now.score == null ? '—' : `${now.score}%`}</b>
      </div>
      <div className="adesao-rows">
        {rows.map(([label, done, total, pct, hint]) => (
          <div key={label} className="adesao-row">
            <span className="adesao-label">{label}</span>
            <span className="adesao-bar" aria-hidden="true"><i style={{ width: `${pct ?? 0}%` }} /></span>
            <span className="tabnum adesao-val">{total > 0 ? `${done} de ${total}` : 'sem base'}</span>
            <span className="muted small adesao-hint">{hint}</span>
          </div>
        ))}
      </div>
      <div className="adesao-trend" role="img" aria-label={`Adesão nas últimas ${data.length} semanas: ${data.map((w) => (w.score == null ? 'sem base' : `${w.score}%`)).join(', ')}`}>
        {data.map((w, i) => (
          <span key={w.from} className={w === now ? 'now' : ''}>
            <em className="tabnum">{w.score == null ? '—' : w.score}</em>
            <i style={{ height: `${Math.max(4, (w.score ?? 0) * 0.44)}px` }} />
            <small className="tabnum">{w.from.slice(8)}/{w.from.slice(5, 7)}</small>
          </span>
        ))}
      </div>
      <p className="muted small" style={{ margin: 0 }}>Carga planejada é a definida na rotina; sem ela, vale a da sessão anterior do exercício.</p>
      {changes.length > 0 && <p className="muted small" style={{ margin: 0 }}>Plano alterado em {changes.map((d) => `${d.slice(8)}/${d.slice(5, 7)}`).join(', ')}: cada dia é medido pelo plano que valia nele.</p>}
    </section>
  );
}

/**
 * Aba Treino: o treino de hoje, a semana e as rotinas, nessa ordem.
 * Histórico e biblioteca de exercícios são consultas e ficam como atalhos no fim.
 */
export function Routines() {
  const { data: routines, error, reload: reloadRoutines } = useLoad('/routines');
  const { data: prefs } = useLoad('/settings');
  const { data: schedule, reload: reloadSchedule } = useLoad('/schedule');
  const { data: workouts } = useLoad('/workouts');
  const { data: active } = useLoad('/workouts/active');
  const lib = useLibrary();
  const [err, setErr] = useState('');
  const [closed, setClosed] = useState({});
  const [models, setModels] = useState(false);
  const [msg, setMsg] = useState('');
  // Agrupa por pasta; rotinas sem pasta ficam primeiro, sem cabeçalho.
  const folders = prefs?.routine_folders ?? {};
  const groups = new Map();
  const live = (routines ?? []).filter((r) => !r.reserve);
  const reserve = (routines ?? []).filter((r) => r.reserve);
  const [showReserve, setShowReserve] = useState(false);
  const unreserve = async (r) => {
    try { await api(`/routines/${r.id}/reserve`, { method: 'POST', body: { on: false } }); reloadRoutines(); setMsg(`"${r.name}" voltou para as suas rotinas. Para treinar com ela, escolha os dias na semana acima.`); } catch (e) { setErr(e.message); }
  };
  for (const r of live) {
    const f = folders[r.id] ?? '';
    groups.set(f, [...(groups.get(f) ?? []), r]);
  }
  const ordered = [...groups].sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b, 'pt')));
  const doneKeys = new Set((workouts ?? []).map((w) => dateKey(w.started_at)));
  const todayRoutine = (routines ?? []).find((r) => r.id === (schedule ?? []).find((x) => x.weekday === new Date().getDay())?.routine_id);
  const trained = doneKeys.has(dateKey(new Date()));
  const start = (id) => startWorkout(id).catch((e) => setErr(e.message));
  const last = workouts?.[0];
  return (
    <>
      <h1>Treino</h1>
      {(error || err) && <p className="error">{error?.message || err}</p>}
      {msg && <p className="banner" role="status">{msg}</p>}

      {live.length > 0 && <WeekTrail routines={live} schedule={schedule} workouts={workouts} active={active} onStart={start} time={(() => { const b = workoutBlock({ prefs, routine: todayRoutine, today: dateKey(new Date()), trained }); return b ? hhmm(b.start) : ''; })()} onChanged={() => { reloadSchedule(); window.dispatchEvent(new Event('treinos:data')); }} />}
      {live.length > 0 && <AdherenceCard />}
      {routines?.length === 0 && <div><button className="btn" onClick={() => start(null)}>Treino livre</button></div>}

      <div className="stack tight">
        <div className="row between">
          <p className="section-title" style={{ margin: 0 }}>Rotinas</p>
          <div className="row" style={{ gap: 6 }}>
            <button className="btn sm" aria-expanded={models} onClick={() => setModels(!models)}>Modelos</button>
            <a className="btn sm primary" href="#/rotinas/nova"><Icon name="adicionar" size={16} />Nova</a>
          </div>
        </div>
        {(models || routines?.length === 0) && <Templates onDone={(m) => { setMsg(m); setModels(false); }} onError={setErr} />}
        {routines?.length === 0 && <p className="empty">Use um modelo acima ou crie sua rotina do zero em "Nova".</p>}
        {ordered.map(([folder, list]) => (
          <div key={folder} className="stack tight">
            {folder && (
              <button className="folder" aria-expanded={!closed[folder]} onClick={() => setClosed({ ...closed, [folder]: !closed[folder] })}>
                <span aria-hidden="true">{closed[folder] ? '▸' : '▾'}</span> {folder} · {list.length}
              </button>
            )}
            {!closed[folder] && <div className="poster-row">{[...list].sort((a, b) => (b.id === todayRoutine?.id) - (a.id === todayRoutine?.id)).map((r) => <RoutineCard key={r.id} r={r} lib={lib} today={r.id === todayRoutine?.id} onError={setErr} />)}</div>}
          </div>
        ))}
        {live.length > 1 && <div><button className="btn sm" onClick={() => sharePlan(live, schedule).then((m) => m && setMsg(m)).catch((e) => setErr(e.message))}>Compartilhar todas num link</button></div>}
        {reserve.length > 0 && (
          <div className="stack tight">
            <button className="folder" aria-expanded={showReserve} onClick={() => setShowReserve(!showReserve)}>
              <span aria-hidden="true">{showReserve ? '▾' : '▸'}</span> Reserva · {reserve.length}
            </button>
            {showReserve && (
              <div className="card link-rows reserve">
                {reserve.map((r) => (
                  <div key={r.id} className="reserve-row">
                    <a className="grow" href={`#/rotinas/${r.id}`}><b>{r.name}</b><span className="muted small">{r.exercises.length} exercício{r.exercises.length === 1 ? '' : 's'} · fora da agenda</span></a>
                    <button className="btn sm" onClick={() => unreserve(r)}>Voltar a usar</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="stack tight">
        <p className="section-title" style={{ marginTop: 0 }}>Consultar</p>
        <div className="card link-rows">
          <a href="#/historico"><span className="grow"><b>Histórico</b><span className="muted small">{workouts?.length ? `${workouts.length} treinos · último: ${fmtDate(last.started_at)}` : 'seus treinos concluídos'}</span></span><span aria-hidden="true">›</span></a>
          <a href="#/exercicios"><span className="grow"><b>Exercícios</b><span className="muted small">biblioteca com fotos, recordes e evolução</span></span><span aria-hidden="true">›</span></a>
        </div>
      </div>
    </>
  );
}

export function RoutineEditor({ id }) {
  const [r, setR] = useState(id ? null : { name: '', notes: '', exercises: [] });
  const [picker, setPicker] = useState(false); // false | true (adicionar) | índice (busca livre para substituir)
  const [swapping, setSwapping] = useState(null); // índice do exercício sendo substituído
  const [sheet, setSheet] = useState(null); // exercício cuja ficha está aberta
  const lib = useLibrary();
  const [shared, setShared] = useState('');
  const [error, setError] = useState('');

  useEffect(() => { if (id) api(`/routines/${id}`).then(setR).catch((e) => setError(e.message)); }, [id]);
  // A pasta é uma preferência da conta (não mexe na rotina em si).
  const [folder, setFolder] = useState('');
  const [folders, setFolders] = useState({});
  useEffect(() => { api('/settings').then((p) => { setFolders(p.routine_folders); if (id) setFolder(p.routine_folders[id] ?? ''); }).catch(() => {}); }, [id]);
  if (!r) return error ? <p className="error">{error}</p> : <Loading />;

  // Troca o exercício da posição i, mantendo séries, repetições, descanso e superset já definidos.
  const replaceAt = (i, e) => setR((cur) => ({ ...cur, exercises: cur.exercises.map((x, j) => (j === i ? { ...x, exercise_id: e.id, name: e.name, muscle_group: e.muscle_group } : x)) }));
  const setEx = (i, patch) => setR({ ...r, exercises: r.exercises.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const setRoutineFolder = async (routineId, name) => {
    const next = { ...(await api('/settings')).routine_folders };
    if (name.trim()) next[routineId] = name.trim(); else delete next[routineId];
    await api('/settings', { method: 'PUT', body: { routine_folders: next } });
  };
  const save = async (e) => {
    e.preventDefault();
    try {
      const saved = await api(id ? `/routines/${id}` : '/routines', { method: id ? 'PUT' : 'POST', body: r });
      await setRoutineFolder(saved.id, folder);
      window.location.hash = '#/rotinas';
    } catch (err) { setError(err.message); }
  };
  const duplicate = async () => {
    try {
      const copy = await api('/routines', { method: 'POST', body: { ...r, name: `${r.name} (cópia)`.slice(0, 80) } });
      await setRoutineFolder(copy.id, folder);
      window.location.hash = `#/rotinas/${copy.id}`;
    } catch (err) { setError(err.message); }
  };
  const toReserve = async () => {
    try {
      if (!r.reserve && !await ask(`Guardar "${r.name}" na reserva? Ela sai da agenda e da lista principal, e pode voltar quando você quiser.`)) return;
      await api(`/routines/${id}/reserve`, { method: 'POST', body: { on: !r.reserve } });
      window.location.hash = '#/rotinas';
    } catch (err) { setError(err.message); }
  };
  const remove = async () => {
    if (!await ask(`Excluir a rotina "${r.name}"? Os treinos já registrados são mantidos.`)) return;
    await api(`/routines/${id}`, { method: 'DELETE' });
    window.location.hash = '#/rotinas';
  };

  return (
    <>
    <form className="stack" onSubmit={save}>
      <div>
        <a className="back" href="#/rotinas">← Treino</a>
        <h1>{id ? 'Editar rotina' : 'Nova rotina'}</h1>
      </div>
      <label className="field">Nome
        <input value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} placeholder="Ex.: Treino A — Peito e tríceps" required maxLength={80} />
      </label>
      <label className="field">Pasta (opcional)
        <input value={folder} onChange={(e) => setFolder(e.target.value)} list="pastas" placeholder="Ex.: Hipertrofia 3x" maxLength={40} />
        <datalist id="pastas">{[...new Set(Object.values(folders))].sort().map((f) => <option key={f} value={f} />)}</datalist>
      </label>
      <label className="field">Observações
        <textarea value={r.notes} onChange={(e) => setR({ ...r, notes: e.target.value })} maxLength={1000} />
      </label>

      {id && <div><button type="button" className="btn sm" onClick={() => shareRoutine(id).then((m) => m && setShared(m)).catch((e) => setError(e.message))}>Compartilhar esta rotina</button>{shared && <p className="small" role="status" style={{ marginTop: 6, color: 'var(--accent-strong)', fontWeight: 600 }}>{shared}</p>}</div>}
      <p className="section-title">Exercícios</p>
      {r.exercises.length === 0 && <p className="empty">Adicione os exercícios desta rotina.</p>}
      <SortList className="stack" items={r.exercises} keyOf={(x) => `${x.exercise_id}-${r.exercises.indexOf(x)}`} label="exercício" onMove={(from, to) => setR({ ...r, exercises: moved(r.exercises, from, to) })} renderItem={(x, i, handle) => (
        <div className="card stack">
          <div className="row between">
            {r.exercises.length > 1 && handle}
            {lib?.find(x.name)
              ? <button type="button" className="ex-thumb" onClick={() => setSheet(x)} aria-label={`Ver a execução de ${x.name}`}><img src={imageUrl(lib.find(x.name).id, 0)} alt="" loading="lazy" /></button>
              : <span className="ex-thumb none" aria-hidden="true" />}
            <div className="grow" style={{ minWidth: 0 }}><b className="truncate" style={{ display: 'block' }}>{x.name}</b><span className="muted small">{x.muscle_group}</span></div>
            <button type="button" className="icon-btn" onClick={() => setR({ ...r, exercises: r.exercises.filter((_, j) => j !== i) })} aria-label={`Remover ${x.name}`}><Icon name="fechar" /></button>
          </div>
          <div className="row wrap" style={{ gap: 6 }}>
            {lib?.find(x.name) && <button type="button" className="btn sm" onClick={() => setSheet(x)}>Ver execução</button>}
            <button type="button" className="btn sm" onClick={() => setSwapping(i)}>Substituir</button>
          </div>
          <div className="row ex-targets">
            <label className="field grow">Séries
              <input type="number" min="1" max="20" inputMode="numeric" value={x.target_sets} onChange={(e) => setEx(i, { target_sets: e.target.value })} />
            </label>
            <label className="field grow">Repetições
              <input value={x.target_reps} onChange={(e) => setEx(i, { target_reps: e.target.value })} placeholder="8-12" maxLength={20} />
            </label>
            <label className="field grow">Carga ({getUnit()})
              <input type="number" min="0" step="0.5" inputMode="decimal" value={x.target_weight == null ? '' : toDisplay(x.target_weight)} onChange={(e) => setEx(i, { target_weight: e.target.value === '' ? null : toKg(e.target.value) })} placeholder="última" aria-label={`Carga planejada de ${x.name}, opcional`} />
            </label>
            <label className="field grow">Descanso
              <select value={x.rest_seconds} onChange={(e) => setEx(i, { rest_seconds: Number(e.target.value) })}>
                {REST_OPTIONS.map((s) => <option key={s} value={s}>{fmtRest(s)}</option>)}
              </select>
            </label>
          </div>
          {i < r.exercises.length - 1 && (
            <label className="row small"><input type="checkbox" style={{ width: 20, minHeight: 20 }} checked={!!x.superset} onChange={(e) => setEx(i, { superset: e.target.checked })} /> Superset com o próximo (sem descanso entre eles)</label>
          )}
        </div>
      )} />
      <button type="button" className="btn block" onClick={() => setPicker(true)}><Icon name="adicionar" size={16} />Adicionar exercícios</button>

      {error && <p className="error">{error}</p>}
      <div className="sticky-foot"><button className="btn primary block">Salvar rotina</button></div>
      {id && <button type="button" className="btn block" onClick={duplicate}>Duplicar rotina</button>}
      {id && <button type="button" className="btn block" onClick={toReserve}>{r.reserve ? 'Tirar da reserva' : 'Guardar na reserva'}</button>}
      {id && <button type="button" className="btn ghost danger block" onClick={remove}>Excluir rotina</button>}
    </form>

      {sheet && lib && <SheetModal entry={lib.find(sheet.name)} title={sheet.name} onClose={() => setSheet(null)} />}
      {swapping !== null && r.exercises[swapping] && (
        <Substitute exercise={r.exercises[swapping]} lib={lib} hasRoutine={false} context="routine"
          inWorkout={r.exercises.map((x) => x.name)}
          onClose={() => setSwapping(null)}
          onSearch={() => { setPicker(swapping); setSwapping(null); }}
          onPick={async (e) => { replaceAt(swapping, e); setSwapping(null); }} />
      )}
      {typeof picker === 'number' && r.exercises[picker] && (
        <ExercisePicker single title={`Substituir ${r.exercises[picker].name}`} group={r.exercises[picker].muscle_group}
          onClose={() => setPicker(false)}
          onAdd={([e]) => { replaceAt(picker, e); setPicker(false); }} />
      )}
      {picker === true && (
        <ExercisePicker
          onClose={() => setPicker(false)}
          onAdd={(list) => {
            setR({ ...r, exercises: [...r.exercises, ...list.map((e) => ({ exercise_id: e.id, name: e.name, muscle_group: e.muscle_group, target_sets: 3, target_reps: '', rest_seconds: 90 }))] });
            setPicker(false);
          }}
        />
      )}
    </>
  );
}

/** Gera o link da rotina e o entrega pelo compartilhamento do aparelho (ou copia). Devolve a mensagem a mostrar. */
export async function shareRoutine(id) {
  const [routine, all] = await Promise.all([api(`/routines/${id}`), api('/exercises')]);
  const url = routineLink(encodeRoutine(routine, new Map(all.map((e) => [e.id, e]))));
  if (navigator.share) {
    try { await navigator.share({ title: `Rotina: ${routine.name}`, text: `Rotina de treino "${routine.name}"`, url }); return 'Link compartilhado.'; } catch (e) { if (e?.name === 'AbortError') return ''; }
  }
  await navigator.clipboard.writeText(url);
  return 'Link da rotina copiado. Quem abrir vê a rotina e pode adicioná-la às próprias.';
}

const exercisesByName = async () => new Map((await api('/exercises')).map((e) => [e.name.toLowerCase(), e]));
/** Grava uma rotina recebida por link. Exercício que a pessoa ainda não tem entra como exercício próprio dela. */
async function createShared(routine, byName) {
  const exercises = [];
  for (const x of routine.exercises) {
    let ex = byName.get(x.name.toLowerCase());
    if (!ex) {
      ex = await api('/exercises', { method: 'POST', body: { name: x.name, muscle_group: MUSCLE_GROUPS.includes(x.muscle_group) ? x.muscle_group : 'Outro', equipment: EQUIPMENT.includes(x.equipment) ? x.equipment : 'Outro' } });
      byName.set(x.name.toLowerCase(), ex);
    }
    exercises.push({ exercise_id: ex.id, target_sets: x.target_sets, target_reps: x.target_reps, rest_seconds: x.rest_seconds, superset: x.superset, target_weight: x.target_weight });
  }
  return api('/routines', { method: 'POST', body: { name: routine.name, notes: routine.notes, exercises } });
}
const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
const listDays = (ds, names = WEEKDAYS_LONG) => ds.map((d) => names[d].toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' e $1');

/** Gera um link só com todas as rotinas em uso e a agenda delas. */
export async function sharePlan(routines, schedule) {
  const all = await api('/exercises');
  const url = routineLink(encodePlan(routines, new Map(all.map((e) => [e.id, e])), schedule ?? []));
  if (navigator.share) {
    try { await navigator.share({ title: 'Rotinas de treino', text: `${routines.length} rotinas de treino`, url }); return 'Link compartilhado.'; } catch (e) { if (e?.name === 'AbortError') return ''; }
  }
  await navigator.clipboard.writeText(url);
  return `Link com as ${routines.length} rotinas copiado. Quem abrir vê todas e decide o que fazer com as próprias.`;
}

/** Link de rotina: uma rotina abre a prévia simples; várias abrem a importação do plano. */
export function RoutineImport({ code }) {
  let plan = null;
  try { plan = decodePlan(code ?? ''); } catch { /* o erro aparece na tela de uma rotina */ }
  return plan?.routines.length > 1 ? <PlanImport plan={plan} /> : <OneImport code={code} />;
}

/** Várias rotinas num link: prévia de todas e a escolha do que fazer com as rotinas atuais. Nada é gravado antes do botão. */
function PlanImport({ plan }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { data: mine } = useLoad('/routines');
  const { data: schedule } = useLoad('/schedule');
  const [picked, setPicked] = useState(undefined);
  const [fate, setFate] = useState('reserve');
  const live = (mine ?? []).filter((r) => !r.reserve);
  const twinOf = (r) => live.find((x) => sameName(x.name, r.name));
  const twins = plan.routines.filter(twinOf);
  const mode = picked ?? (twins.length ? 'twins' : 'add');
  const linkDays = (i) => WEEK_ORDER.filter((d) => plan.days[d] === i);
  const hasDays = Object.keys(plan.days).length > 0;
  const gone = mode === 'all' ? live : mode === 'twins' ? twins.map(twinOf) : [];
  const add = async () => {
    setBusy(true);
    try {
      const byName = await exercisesByName();
      const made = [];
      for (const r of plan.routines) made.push(await createShared(r, byName));
      // Rotinas de mesmo nome: a nova assume os dias da antiga.
      if (mode !== 'add') for (const [i, r] of plan.routines.entries()) { const t = twinOf(r); if (t) await api(`/routines/${made[i].id}/replace`, { method: 'POST', body: { old_id: t.id, old: fate, days: 'take' } }); }
      if (mode === 'all') {
        for (const r of live.filter((x) => !twins.some((t) => twinOf(t).id === x.id))) await api(fate === 'delete' ? `/routines/${r.id}` : `/routines/${r.id}/reserve`, { method: fate === 'delete' ? 'DELETE' : 'POST' });
      }
      // A agenda do link vale quando o plano inteiro é trocado, ou quando a pessoa ainda não tem agenda.
      if (hasDays && (mode === 'all' || (schedule ?? []).length === 0)) await api('/schedule', { method: 'PUT', body: { days: Object.fromEntries(Object.entries(plan.days).map(([d, i]) => [d, made[i].id])) } });
      window.location.hash = '#/rotinas';
    } catch (e) { setError(e.message); setBusy(false); }
  };
  const opt = (value, title, text) => (
    <button type="button" className="opt" role="radio" aria-checked={mode === value} onClick={() => setPicked(value)}>
      <span className="opt-dot" aria-hidden="true" />
      <span className="grow"><b>{title}</b><span className="muted small">{text}</span></span>
    </button>
  );
  return (
    <div className="stack">
      <a className="back" href="#/rotinas">← Treino</a>
      <div>
        <h1>Rotinas compartilhadas</h1>
        <p className="muted small">{plan.routines.length} rotinas num link só.</p>
      </div>
      <section className="card plan-list">
        {plan.routines.map((r, i) => (
          <details key={i}>
            <summary><span className="grow"><b>{r.name}</b><span className="muted small">{r.exercises.length} exercício{r.exercises.length === 1 ? '' : 's'}{linkDays(i).length ? ` · ${listDays(linkDays(i))}` : ''}{twinOf(r) ? ' · você já tem uma com este nome' : ''}</span></span><span className="plan-caret" aria-hidden="true">▾</span></summary>
            {r.notes && <p className="small" style={{ whiteSpace: 'pre-wrap' }}>{r.notes}</p>}
            <div className="list">
              {r.exercises.map((x, j) => (
                <div key={j} className="list-item">
                  <span className="grow"><b>{x.name}</b><span className="muted small" style={{ display: 'block' }}>{x.muscle_group}{x.superset ? ' · superset com o próximo' : ''}</span></span>
                  <span className="muted small tabnum">{x.target_sets} × {x.target_reps || '—'}{x.target_weight > 0 ? ` · ${fmtKg(x.target_weight)}` : ''}</span>
                </div>
              ))}
            </div>
          </details>
        ))}
      </section>
      {live.length > 0 && (
        <section className="card stack swap">
          <div>
            <h2>E as rotinas que você já tem?</h2>
            <p className="muted small">Você tem {live.length} rotina{live.length === 1 ? '' : 's'} em uso{twins.length ? `, ${twins.length} com o mesmo nome de uma do link` : ''}.</p>
          </div>
          <div className="opts" role="radiogroup" aria-label="O que fazer com as rotinas atuais">
            {opt('all', 'Trocar o plano inteiro', hasDays ? 'Todas as atuais saem e a agenda passa a ser a do link.' : 'Todas as atuais saem. As novas de mesmo nome ficam com os dias das antigas; os outros dias ficam sem treino.')}
            {twins.length > 0 && opt('twins', `Trocar só as de mesmo nome (${twins.length})`, 'Cada nova fica com os dias da antiga. As outras rotinas e o resto da agenda não mudam.')}
            {opt('add', 'Só adicionar', 'Suas rotinas e a agenda ficam como estão.')}
          </div>
          {gone.length > 0 && (
            <div className="stack swap-how">
              <div className="swap-q">
                <p><b>{gone.length === 1 ? gone[0].name : `As ${gone.length} rotinas que saem`}</b></p>
                <div className="seg sm" role="radiogroup" aria-label="Destino das rotinas antigas">
                  <button type="button" role="radio" aria-checked={fate === 'reserve'} className={fate === 'reserve' ? 'on' : ''} onClick={() => setFate('reserve')}>{gone.length === 1 ? 'Fica' : 'Ficam'} na reserva</button>
                  <button type="button" role="radio" aria-checked={fate === 'delete'} className={fate === 'delete' ? 'on' : ''} onClick={() => setFate('delete')}>{gone.length === 1 ? 'É apagada' : 'São apagadas'}</button>
                </div>
              </div>
              <p className="muted small">{gone.length > 1 && `Saem: ${gone.map((r) => r.name).join('; ')}. `}{fate === 'reserve' ? 'Na reserva elas saem da agenda e da lista principal, e voltam quando você quiser.' : 'Apagar não tem volta.'} Os treinos já feitos continuam no histórico.</p>
            </div>
          )}
        </section>
      )}
      <p className="muted small">Você recebeu estas rotinas por link. Elas só entram na sua conta se você tocar no botão; exercícios que você ainda não tem são criados como seus.{hasDays && live.length === 0 ? ' A agenda do link também é aplicada.' : ''}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn primary block" onClick={add} disabled={busy || !mine || !schedule}>{busy ? 'Adicionando…' : mode === 'all' ? `Trocar meu plano por estas ${plan.routines.length} rotinas` : `Adicionar as ${plan.routines.length} rotinas`}</button>
    </div>
  );
}

/** Tela aberta por um link de rotina: prévia e botão para adicionar. Nada é gravado antes do botão. */
function OneImport({ code }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { data: mine } = useLoad('/routines');
  const { data: schedule } = useLoad('/schedule');
  const [swap, setSwap] = useState(undefined); // undefined: ainda não escolheu; null: manter todas; id: rotina que sai
  const [fate, setFate] = useState('reserve'); // a antiga vai para a reserva ou é apagada
  const [dayMode, setDayMode] = useState('take'); // os dias da antiga ficam com a nova ou vazios
  let routine = null;
  let invalid = '';
  try { routine = decodeRoutine(code ?? ''); } catch (e) { invalid = e.message; }
  const live = (mine ?? []).filter((r) => !r.reserve);
  // Mesmo nome de uma rotina em uso: o mais provável é que seja a versão nova dela.
  const twin = routine && live.find((r) => r.name.trim().toLowerCase() === routine.name.trim().toLowerCase());
  const out = swap === undefined ? (twin?.id ?? null) : swap;
  const daysOf = (id) => WEEK_ORDER.filter((d) => (schedule ?? []).some((s) => s.weekday === d && s.routine_id === id));
  const dayList = (ds, names = WEEKDAYS_LONG) => ds.map((d) => names[d].toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' e $1');
  const outDays = out ? daysOf(out) : [];
  const outName = live.find((r) => r.id === out)?.name;
  const add = async () => {
    setBusy(true);
    try {
      const saved = await createShared(routine, await exercisesByName());
      if (out) await api(`/routines/${saved.id}/replace`, { method: 'POST', body: { old_id: out, old: fate, days: dayMode } });
      window.location.hash = `#/rotinas/${saved.id}`;
    } catch (e) { setError(e.message); setBusy(false); }
  };
  return (
    <div className="stack">
      <a className="back" href="#/rotinas">← Treino</a>
      <h1>Rotina compartilhada</h1>
      {invalid && <p className="error" role="alert">{invalid}</p>}
      {routine && (
        <>
          <section className="card stack">
            <h2>{routine.name}</h2>
            {routine.notes && <p className="small" style={{ whiteSpace: 'pre-wrap' }}>{routine.notes}</p>}
            <div className="list">
              {routine.exercises.map((x, i) => (
                <div key={i} className="list-item">
                  <span className="grow"><b>{x.name}</b><span className="muted small" style={{ display: 'block' }}>{x.muscle_group}{x.superset ? ' · superset com o próximo' : ''}</span></span>
                  <span className="muted small tabnum">{x.target_sets} × {x.target_reps || '—'}{x.target_weight > 0 ? ` · ${fmtKg(x.target_weight)}` : ''}</span>
                </div>
              ))}
            </div>
          </section>
          {live.length > 0 && (
            <section className="card stack swap">
              <div>
                <h2>Ela entra no lugar de alguma rotina?</h2>
                <p className="muted small">{twin ? `Você já tem uma rotina chamada "${twin.name}", por isso ela veio marcada.` : 'Se for só mais uma rotina, deixe como está.'}</p>
              </div>
              <div className="opts" role="radiogroup" aria-label="Rotina que sai">
                <button type="button" className="opt" role="radio" aria-checked={!out} onClick={() => setSwap(null)}>
                  <span className="opt-dot" aria-hidden="true" />
                  <span className="grow"><b>Não, só adicionar</b><span className="muted small">Suas rotinas e a agenda ficam como estão.</span></span>
                </button>
                {live.map((r) => (
                  <button key={r.id} type="button" className="opt" role="radio" aria-checked={out === r.id} onClick={() => setSwap(r.id)}>
                    <span className="opt-dot" aria-hidden="true" />
                    <span className="grow"><b>No lugar de {r.name}</b><span className="muted small">{daysOf(r.id).length ? `Na agenda: ${dayList(daysOf(r.id))}` : 'Fora da agenda'}</span></span>
                  </button>
                ))}
              </div>
              {out && (
                <div className="stack swap-how">
                  <div className="swap-q">
                    <p><b>{outName}</b> <span className="muted">depois da troca</span></p>
                    <div className="seg sm" role="radiogroup" aria-label="Destino da rotina antiga">
                      <button type="button" role="radio" aria-checked={fate === 'reserve'} className={fate === 'reserve' ? 'on' : ''} onClick={() => setFate('reserve')}>Fica na reserva</button>
                      <button type="button" role="radio" aria-checked={fate === 'delete'} className={fate === 'delete' ? 'on' : ''} onClick={() => setFate('delete')}>É apagada</button>
                    </div>
                  </div>
                  {outDays.length > 0 && (
                    <div className="swap-q">
                      <p><b>{dayList(outDays, WEEKDAYS).replace(/^./, (c) => c.toUpperCase())}</b> <span className="muted">na agenda</span></p>
                      <div className="seg sm" role="radiogroup" aria-label="Dias da agenda">
                        <button type="button" role="radio" aria-checked={dayMode === 'take'} className={dayMode === 'take' ? 'on' : ''} onClick={() => setDayMode('take')}>{outDays.length > 1 ? 'Passam' : 'Passa'} para a nova</button>
                        <button type="button" role="radio" aria-checked={dayMode === 'clear'} className={dayMode === 'clear' ? 'on' : ''} onClick={() => setDayMode('clear')}>{outDays.length > 1 ? 'Ficam' : 'Fica'} sem treino</button>
                      </div>
                    </div>
                  )}
                  <p className="muted small">{fate === 'reserve' ? 'Na reserva ela sai da agenda e da lista principal, e volta quando você quiser.' : 'Apagar não tem volta.'} Os treinos já feitos continuam no histórico.</p>
                </div>
              )}
            </section>
          )}
          <p className="muted small">Você recebeu esta rotina por link. Ela só entra na sua conta se você tocar no botão; exercícios que você ainda não tem são criados como seus.</p>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn primary block" onClick={add} disabled={busy || routine.exercises.length === 0 || !mine}>{busy ? 'Adicionando…' : out ? `Adicionar no lugar de ${outName}` : 'Adicionar às minhas rotinas'}</button>
        </>
      )}
    </div>
  );
}
