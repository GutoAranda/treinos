import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import ExercisePicker from '../components/ExercisePicker.jsx';
import { REST_OPTIONS, SET_TYPES, fmtClock, fmtKg, fmtRest, fmtSet } from '../util.js';

const TYPE_CYCLE = ['normal', 'warmup', 'drop', 'failure'];
const REST_KEY = 'treinos.rest';

function useNow(ms) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

function readRest() {
  try {
    const r = JSON.parse(localStorage.getItem(REST_KEY));
    return r && r.end > Date.now() - 60000 ? r : null;
  } catch { return null; }
}

/** Timer de descanso: guarda o instante final, então sobrevive a recarregar a página. */
function useRestTimer() {
  const [rest, setRest] = useState(readRest);
  const audio = useRef(null);
  const beeped = useRef(false);
  const now = useNow(250);

  const store = (r) => {
    setRest(r);
    try { r ? localStorage.setItem(REST_KEY, JSON.stringify(r)) : localStorage.removeItem(REST_KEY); } catch { /* armazenamento indisponível */ }
  };
  const start = (seconds, label) => {
    if (!seconds) return;
    // O contexto de áudio precisa nascer em um gesto do usuário para o aviso sonoro tocar depois.
    try { audio.current ??= new (window.AudioContext || window.webkitAudioContext)(); audio.current.resume(); } catch { /* sem áudio */ }
    beeped.current = false;
    store({ end: Date.now() + seconds * 1000, total: seconds, label });
  };
  const adjust = (delta) => rest && store({ ...rest, end: Math.max(Date.now(), rest.end + delta * 1000), total: Math.max(1, rest.total + delta) });
  const stop = () => store(null);

  const remaining = rest ? (rest.end - now) / 1000 : 0;
  useEffect(() => {
    if (!rest || remaining > 0 || beeped.current) return;
    beeped.current = true;
    navigator.vibrate?.([200, 100, 200]);
    const ctx = audio.current;
    if (!ctx) return;
    [0, 0.25].forEach((at) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.value = 0.15;
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + at);
      osc.stop(ctx.currentTime + at + 0.15);
    });
  }, [rest, remaining]);

  return { rest, remaining, start, adjust, stop };
}

export default function Workout() {
  const [w, setW] = useState(undefined);
  const [error, setError] = useState('');
  const [picker, setPicker] = useState(false);
  const [saved, setSaved] = useState(true);
  const latest = useRef(null);
  const timer = useRef(null);
  const chain = useRef(Promise.resolve());
  const timerApi = useRestTimer();
  const now = useNow(1000);

  useEffect(() => { api('/workouts/active').then(setW).catch((e) => setError(e.message)); }, []);

  const push = useCallback((extra = {}) => {
    clearTimeout(timer.current);
    timer.current = null;
    const body = { ...latest.current, ...extra };
    chain.current = chain.current.catch(() => {}).then(() => api(`/workouts/${body.id}`, { method: 'PUT', body }));
    return chain.current;
  }, []);

  // Salva automaticamente pouco depois de cada alteração.
  const update = (fn) => {
    const next = structuredClone(w);
    fn(next);
    latest.current = next;
    setW(next);
    setSaved(false);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => push().then(() => setSaved(true)).catch((e) => setError(e.message)), 700);
  };
  // Ao sair da tela com alteração pendente, grava imediatamente.
  useEffect(() => () => { if (timer.current) push().catch(() => {}); }, [push]);

  if (w === undefined) return <p className={error ? 'error' : 'muted'}>{error || 'Carregando…'}</p>;
  if (w === null) {
    return (
      <div className="empty stack">
        <p>Nenhum treino em andamento.</p>
        <a className="btn primary" href="#/">Voltar ao início</a>
      </div>
    );
  }

  const doneSets = w.exercises.flatMap((x) => x.sets.filter((s) => s.done));
  const volume = doneSets.filter((s) => s.type !== 'warmup').reduce((a, s) => a + (Number(s.weight) || 0) * (Number(s.reps) || 0), 0);

  const toggleDone = (xi, si) => {
    const ex = w.exercises[xi];
    const turningOn = !ex.sets[si].done;
    update((n) => {
      const s = n.exercises[xi].sets[si];
      if (turningOn) {
        // Campos vazios herdam a série anterior do mesmo treino ou do treino passado.
        const ref = n.exercises[xi].sets[si - 1]?.done ? n.exercises[xi].sets[si - 1] : ex.previous[si];
        if ((s.weight ?? '') === '' && ref?.weight != null) s.weight = ref.weight;
        if ((s.reps ?? '') === '' && ref?.reps != null) s.reps = ref.reps;
      }
      s.done = turningOn;
    });
    if (turningOn) timerApi.start(ex.rest_seconds, ex.name);
  };

  const finish = async () => {
    if (!doneSets.length) { setError('Marque ao menos uma série como concluída antes de finalizar.'); return; }
    const pending = w.exercises.reduce((a, x) => a + x.sets.filter((s) => !s.done).length, 0);
    if (pending && !window.confirm(`${pending} série(s) não concluída(s) serão descartadas. Finalizar o treino?`)) return;
    try {
      latest.current ??= w;
      await push({ finish: true });
      timerApi.stop();
      window.location.hash = `#/historico/${w.id}`;
    } catch (e) { setError(e.message); }
  };

  const discard = async () => {
    if (!window.confirm('Descartar este treino? Nada será salvo no histórico.')) return;
    clearTimeout(timer.current);
    timer.current = null;
    await chain.current.catch(() => {});
    await api(`/workouts/${w.id}`, { method: 'DELETE' });
    timerApi.stop();
    window.location.hash = '#/';
  };

  const { rest, remaining } = timerApi;
  return (
    <>
      <div className="workout-bar">
        <div className="grow">
          <div className="clock">{fmtClock((now - new Date(w.started_at).getTime()) / 1000)}</div>
          <div className="muted small tabnum">{fmtKg(volume)} · {doneSets.length} séries · {saved ? 'salvo' : 'salvando…'}</div>
        </div>
        <button className="btn primary" onClick={finish}>Finalizar</button>
      </div>

      <input value={w.name} onChange={(e) => update((n) => { n.name = e.target.value; })} aria-label="Nome do treino" maxLength={80} style={{ fontWeight: 700, fontSize: '1.15rem' }} />
      {error && <p className="error" role="alert">{error}</p>}

      {w.exercises.length === 0 && <p className="empty">Adicione exercícios para começar a registrar.</p>}
      {w.exercises.map((x, xi) => (
        <section key={`${x.exercise_id}-${xi}`} className="card stack">
          <div className="row between">
            <a className="grow" href={`#/exercicios/${x.exercise_id}`}><h2 className="truncate">{x.name}</h2></a>
            <select className="select-inline" value={x.rest_seconds} onChange={(e) => update((n) => { n.exercises[xi].rest_seconds = Number(e.target.value); })} aria-label={`Descanso de ${x.name}`}>
              {REST_OPTIONS.map((s) => <option key={s} value={s}>⏱ {fmtRest(s)}</option>)}
            </select>
            <button className="icon-btn" aria-label={`Remover ${x.name}`} onClick={() => window.confirm(`Remover ${x.name} do treino?`) && update((n) => { n.exercises.splice(xi, 1); })}>✕</button>
          </div>
          <input value={x.notes} onChange={(e) => update((n) => { n.exercises[xi].notes = e.target.value; })} placeholder="Anotações" aria-label={`Anotações de ${x.name}`} maxLength={500} className="small" />

          <table className="sets">
            <thead>
              <tr><th style={{ width: 40 }}>Série</th><th>Anterior</th><th style={{ width: '22%' }}>kg</th><th style={{ width: '20%' }}>Reps</th><th style={{ width: 40 }}>✓</th><th style={{ width: 30 }} /></tr>
            </thead>
            <tbody>
              {x.sets.map((s, si) => {
                const prev = x.previous[si];
                const normalNo = x.sets.slice(0, si + 1).filter((t) => t.type !== 'warmup').length;
                return (
                  <tr key={si} className={s.done ? 'done' : ''}>
                    <td>
                      <button className={`set-no ${s.type}`} title={`${SET_TYPES[s.type].label} — toque para mudar o tipo`} aria-label={`Série ${si + 1}, tipo ${SET_TYPES[s.type].label}. Mudar tipo`}
                        onClick={() => update((n) => { n.exercises[xi].sets[si].type = TYPE_CYCLE[(TYPE_CYCLE.indexOf(s.type) + 1) % 4]; })}>
                        {SET_TYPES[s.type].short ?? normalNo}
                      </button>
                    </td>
                    <td>
                      <button className="prev" disabled={!prev} title="Copiar valores do treino anterior"
                        onClick={() => update((n) => { Object.assign(n.exercises[xi].sets[si], { weight: prev.weight, reps: prev.reps }); })}>
                        {fmtSet(prev)}
                      </button>
                    </td>
                    <td><input type="number" inputMode="decimal" step="any" min="0" value={s.weight ?? ''} placeholder={prev?.weight ?? ''} aria-label={`Carga da série ${si + 1}`}
                      onChange={(e) => update((n) => { n.exercises[xi].sets[si].weight = e.target.value; })} /></td>
                    <td><input type="number" inputMode="numeric" step="1" min="0" value={s.reps ?? ''} placeholder={prev?.reps ?? ''} aria-label={`Repetições da série ${si + 1}`}
                      onChange={(e) => update((n) => { n.exercises[xi].sets[si].reps = e.target.value; })} /></td>
                    <td><button className="set-check" onClick={() => toggleDone(xi, si)} aria-pressed={s.done} aria-label={`Concluir série ${si + 1}`}>✓</button></td>
                    <td><button className="icon-btn" style={{ width: 28 }} onClick={() => update((n) => { n.exercises[xi].sets.splice(si, 1); })} aria-label={`Excluir série ${si + 1}`}>−</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <button className="btn sm block" onClick={() => update((n) => { n.exercises[xi].sets.push({ type: 'normal', weight: null, reps: null, done: false }); })}>+ Adicionar série</button>
        </section>
      ))}

      <button className="btn block" onClick={() => setPicker(true)}>+ Adicionar exercícios</button>
      <button className="btn ghost danger block" onClick={discard}>Descartar treino</button>

      {picker && (
        <ExercisePicker
          onClose={() => setPicker(false)}
          onAdd={async (list) => {
            setPicker(false);
            // Busca as séries do treino anterior de cada exercício adicionado.
            const stats = await Promise.all(list.map((e) => api(`/exercises/${e.id}/stats`).catch(() => null)));
            update((n) => {
              list.forEach((e, i) => {
                const previous = stats[i]?.history.at(-1)?.sets ?? [];
                n.exercises.push({
                  exercise_id: e.id, name: e.name, muscle_group: e.muscle_group, rest_seconds: 90, notes: '', previous,
                  sets: Array.from({ length: Math.max(1, Math.min(previous.length, 6)) || 3 }, () => ({ type: 'normal', weight: null, reps: null, done: false })),
                });
              });
            });
          }}
        />
      )}

      {rest && <div style={{ height: 80 }} aria-hidden="true" />}
      {rest && (
        <div className="rest" role="timer" aria-label="Timer de descanso">
          <div className={`rest-inner${remaining <= 0 ? ' over' : ''}`}>
            <div className="row">
              <div className="rest-time">{remaining > 0 ? fmtClock(Math.ceil(remaining)) : 'Vamos!'}</div>
              <div className="grow muted small truncate">{remaining > 0 ? rest.label : 'Descanso encerrado'}</div>
              <button className="btn sm" onClick={() => timerApi.adjust(-15)} disabled={remaining <= 0}>−15s</button>
              <button className="btn sm" onClick={() => timerApi.adjust(15)}>+15s</button>
              <button className="btn sm primary" onClick={timerApi.stop}>{remaining > 0 ? 'Pular' : 'OK'}</button>
            </div>
            <div className="progress"><i style={{ width: `${Math.max(0, Math.min(100, (remaining / rest.total) * 100))}%` }} /></div>
          </div>
        </div>
      )}
    </>
  );
}
