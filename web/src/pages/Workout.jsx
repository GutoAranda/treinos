import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import ExercisePicker from '../components/ExercisePicker.jsx';
import PlateCalc from '../components/PlateCalc.jsx';
import { epley } from '../data/logic.js';
import { REST_OPTIONS, SET_TYPES, fmtClock, fmtKg, fmtRest, fmtSet, getUnit, isCardio, mapWeights, toDisplay, toKg } from '../util.js';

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

const blankSet = () => ({ type: 'normal', weight: null, reps: null, done: false });
const shown = (v) => (v == null ? '' : String(v));

/** Recorde de carga ou de 1RM estimado em relação aos treinos anteriores (nunca na primeira vez). */
function isRecord(set, best) {
  const kg = Number(toKg(set.weight));
  const reps = Number(set.reps);
  if (!set.done || set.type === 'warmup' || !best?.weight || !(kg > 0)) return false;
  return kg > best.weight || (reps > 0 && epley(kg, reps) > best.one_rm);
}

export default function Workout() {
  const [w, setW] = useState(undefined);
  const [error, setError] = useState('');
  const [picker, setPicker] = useState(false);
  const [plates, setPlates] = useState(null);
  const [toast, setToast] = useState('');
  const [menu, setMenu] = useState(null); // índice do exercício com o menu de ações aberto
  const [saved, setSaved] = useState('salvo');
  const latest = useRef(null);
  const timer = useRef(null);
  const chain = useRef(Promise.resolve());
  const timerApi = useRestTimer();
  const now = useNow(1000);
  const unit = getUnit();

  // As cargas ficam na tela na unidade escolhida e são convertidas para kg ao salvar.
  useEffect(() => { api('/workouts/active').then((data) => setW(data && mapWeights(data, toDisplay))).catch((e) => setError(e.message)); }, []);

  const push = useCallback((extra = {}) => {
    clearTimeout(timer.current);
    timer.current = null;
    const body = { ...mapWeights(latest.current, toKg), ...extra };
    chain.current = chain.current.catch(() => {}).then(() => api('/workouts/active', { method: 'PUT', body }));
    return chain.current;
  }, []);

  // Salva automaticamente pouco depois de cada alteração (no aparelho e, havendo rede, no servidor).
  const update = (fn) => {
    const next = structuredClone(w);
    fn(next);
    latest.current = next;
    setW(next);
    setSaved('salvando…');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => push().then(() => setSaved('salvo')).catch((e) => setError(e.message)), 700);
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
  const volume = doneSets.filter((s) => s.type !== 'warmup').reduce((a, s) => a + (Number(toKg(s.weight)) || 0) * (Number(s.reps) || 0), 0);

  const toggleDone = (xi, si) => {
    const ex = w.exercises[xi];
    const turningOn = !ex.sets[si].done;
    let record = false;
    update((n) => {
      const s = n.exercises[xi].sets[si];
      if (turningOn && !isCardio(ex)) {
        // Campos vazios herdam a série anterior do mesmo treino ou do treino passado.
        const prev = ex.previous[si];
        const ref = n.exercises[xi].sets[si - 1]?.done ? n.exercises[xi].sets[si - 1] : prev && { ...prev, weight: toDisplay(prev.weight) };
        if ((s.weight ?? '') === '' && ref?.weight != null) s.weight = ref.weight;
        if ((s.reps ?? '') === '' && ref?.reps != null) s.reps = ref.reps;
      }
      s.done = turningOn;
      record = isRecord(s, ex.best);
    });
    if (!turningOn) return;
    if (record) { setToast(`🏆 Novo recorde em ${ex.name}!`); setTimeout(() => setToast(''), 3500); }
    // Em um superset, só há descanso depois do último exercício do grupo.
    if (ex.superset && w.exercises[xi + 1]) timerApi.stop();
    else timerApi.start(ex.rest_seconds, ex.name);
  };

  const move = (xi, dir) => update((n) => { [n.exercises[xi], n.exercises[xi + dir]] = [n.exercises[xi + dir], n.exercises[xi]]; });

  const finish = async () => {
    if (!doneSets.length) { setError('Marque ao menos uma série como concluída antes de finalizar.'); return; }
    const pending = w.exercises.reduce((a, x) => a + x.sets.filter((s) => !s.done).length, 0);
    if (pending && !window.confirm(`${pending} série(s) não concluída(s) serão descartadas. Finalizar o treino?`)) return;
    try {
      latest.current ??= w;
      const result = await push({ finish: true });
      timerApi.stop();
      window.location.hash = `#/historico/${result.id}`;
    } catch (e) { setError(e.message); }
  };

  const discard = async () => {
    if (!window.confirm('Descartar este treino? Nada será salvo no histórico.')) return;
    clearTimeout(timer.current);
    timer.current = null;
    try {
      await chain.current.catch(() => {});
      await api('/workouts/active', { method: 'DELETE' });
      timerApi.stop();
      window.location.hash = '#/';
    } catch (e) { setError(e.message); }
  };

  const { rest, remaining } = timerApi;
  return (
    <>
      <div className="workout-bar">
        <div className="grow">
          <div className="clock">{fmtClock((now - new Date(w.started_at).getTime()) / 1000)}</div>
          <div className="muted small tabnum">{fmtKg(volume)} · {doneSets.length} séries · {saved}</div>
        </div>
        <button className="btn primary" onClick={finish}>Finalizar</button>
      </div>

      <input value={w.name} onChange={(e) => update((n) => { n.name = e.target.value; })} aria-label="Nome do treino" maxLength={80} style={{ fontWeight: 700, fontSize: '1.15rem' }} />
      {error && <p className="error" role="alert">{error}</p>}
      {toast && <div className="toast ok" role="status">{toast}</div>}

      {w.exercises.length === 0 && <p className="empty">Adicione exercícios para começar a registrar.</p>}
      {w.exercises.map((x, xi) => {
        const cardio = isCardio(x);
        const last = xi === w.exercises.length - 1;
        return (
          <div key={`${x.exercise_id}-${xi}`} className="stack" style={{ gap: 4 }}>
            <section className="card stack">
              <div className="row between">
                <a className="grow" href={`#/exercicios/${x.exercise_id}`}><h2 className="truncate">{x.name}</h2></a>
                {!cardio && (
                  <select className="select-inline" value={x.rest_seconds} onChange={(e) => update((n) => { n.exercises[xi].rest_seconds = Number(e.target.value); })} aria-label={`Descanso de ${x.name}`}>
                    {REST_OPTIONS.map((s) => <option key={s} value={s}>⏱ {fmtRest(s)}</option>)}
                  </select>
                )}
                <div className="menu">
                  <button className="icon-btn" aria-label={`Ações de ${x.name}`} aria-expanded={menu === xi} onClick={() => setMenu(menu === xi ? null : xi)}>⋯</button>
                  {menu === xi && (
                    <div className="menu-list" role="menu" onClick={() => setMenu(null)}>
                      <button role="menuitem" disabled={xi === 0} onClick={() => move(xi, -1)} aria-label={`Mover ${x.name} para cima`}>Mover para cima</button>
                      <button role="menuitem" disabled={last} onClick={() => move(xi, 1)} aria-label={`Mover ${x.name} para baixo`}>Mover para baixo</button>
                      {!last && <button role="menuitem" onClick={() => update((n) => { n.exercises[xi].superset = !x.superset; })}>{x.superset ? 'Desfazer superset' : 'Superset com o próximo'}</button>}
                      {!cardio && <button role="menuitem" onClick={() => setPlates(shown(x.sets.find((s) => !s.done)?.weight ?? x.sets.at(-1)?.weight))}>Calculadora de anilhas</button>}
                      <button role="menuitem" className="danger" onClick={() => window.confirm(`Remover ${x.name} do treino?`) && update((n) => { n.exercises.splice(xi, 1); })}>Remover exercício</button>
                    </div>
                  )}
                </div>
              </div>
              {x.target_reps && <p className="muted small">Meta: {x.target_reps} repetições</p>}
              {x.suggestion && (
                <div className="hint row between">
                  <span className="small">Sugestão: <b>{fmtKg(x.suggestion.weight)}</b>. Da última vez você completou {x.suggestion.sets} × {x.suggestion.reps} com {fmtKg(x.suggestion.from)}.</span>
                  <button className="btn sm" onClick={() => update((n) => { n.exercises[xi].sets.forEach((s) => { if (!s.done && s.type === 'normal') s.weight = toDisplay(x.suggestion.weight); }); })}>Usar</button>
                </div>
              )}
              <input value={x.notes} onChange={(e) => update((n) => { n.exercises[xi].notes = e.target.value; })} placeholder="Anotações" aria-label={`Anotações de ${x.name}`} maxLength={500} className="small" />

              <table className="sets">
                <thead>
                  <tr>
                    <th style={{ width: 44 }}>Série</th><th>Anterior</th>
                    <th style={{ width: '24%' }}>{cardio ? 'min' : unit}</th><th style={{ width: '19%' }}>{cardio ? 'km' : 'Reps'}</th>
                    <th style={{ width: 50 }}>✓</th><th style={{ width: 34 }} />
                  </tr>
                </thead>
                <tbody>
                  {x.sets.map((s, si) => {
                    const prev = x.previous[si];
                    const normalNo = x.sets.slice(0, si + 1).filter((t) => t.type !== 'warmup').length;
                    const field = (key, label, extra) => (
                      <td><input type="number" step="any" min="0" value={shown(s[key])} aria-label={`${label} da série ${si + 1}`} {...extra}
                        onChange={(e) => update((n) => { n.exercises[xi].sets[si][key] = e.target.value; })} /></td>
                    );
                    return (
                      <tr key={si} className={s.done ? 'done' : ''}>
                        <td>
                          <button className={`set-no ${s.type}`} title={`${SET_TYPES[s.type].label} — toque para mudar o tipo`} aria-label={`Série ${si + 1}, tipo ${SET_TYPES[s.type].label}. Mudar tipo`}
                            onClick={() => update((n) => { n.exercises[xi].sets[si].type = TYPE_CYCLE[(TYPE_CYCLE.indexOf(s.type) + 1) % 4]; })}>
                            {isRecord(s, x.best) ? '🏆' : (SET_TYPES[s.type].short ?? normalNo)}
                          </button>
                        </td>
                        <td>
                          <button className="prev" disabled={!prev} title="Copiar valores do treino anterior"
                            onClick={() => update((n) => { Object.assign(n.exercises[xi].sets[si], cardio ? { minutes: prev.minutes, km: prev.km } : { weight: toDisplay(prev.weight), reps: prev.reps }); })}>
                            {fmtSet(prev)}
                          </button>
                        </td>
                        {cardio ? field('minutes', 'Minutos', { inputMode: 'decimal', placeholder: shown(prev?.minutes) }) : field('weight', 'Carga', { inputMode: 'decimal', placeholder: shown(toDisplay(prev?.weight)) })}
                        {cardio ? field('km', 'Quilômetros', { inputMode: 'decimal', placeholder: shown(prev?.km) }) : field('reps', 'Repetições', { inputMode: 'numeric', step: 1, placeholder: shown(prev?.reps) })}
                        <td><button className="set-check" onClick={() => toggleDone(xi, si)} aria-pressed={s.done} aria-label={`Concluir série ${si + 1}`}>✓</button></td>
                        <td><button className="icon-btn" style={{ width: 28 }} onClick={() => update((n) => { n.exercises[xi].sets.splice(si, 1); })} aria-label={`Excluir série ${si + 1}`}>−</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <button className="btn sm block" onClick={() => update((n) => { n.exercises[xi].sets.push(blankSet()); })}>+ Adicionar {cardio ? 'trecho' : 'série'}</button>
            </section>
            {x.superset && !last && <p className="center small" style={{ color: 'var(--accent-strong)', fontWeight: 600 }}>⇅ superset: sem descanso até o próximo exercício</p>}
          </div>
        );
      })}

      <button className="btn block" onClick={() => setPicker(true)}>+ Adicionar exercícios</button>
      <button className="btn ghost danger block" onClick={discard}>Descartar treino</button>

      {plates !== null && <PlateCalc initial={plates} onClose={() => setPlates(null)} />}
      {picker && (
        <ExercisePicker
          onClose={() => setPicker(false)}
          onAdd={async (list) => {
            setPicker(false);
            // Busca as séries do treino anterior de cada exercício adicionado (funciona offline pelo cache).
            const stats = await Promise.all(list.map((e) => api(`/exercises/${e.id}/stats`).catch(() => null)));
            update((n) => {
              list.forEach((e, i) => {
                const history = stats[i]?.history ?? [];
                const previous = history.at(-1)?.sets ?? [];
                n.exercises.push({
                  exercise_id: e.id, name: e.name, muscle_group: e.muscle_group, rest_seconds: 90, notes: '', target_reps: '', superset: false, previous, suggestion: null,
                  best: { weight: Math.max(0, ...history.map((h) => h.best_weight)), one_rm: Math.max(0, ...history.map((h) => h.best_1rm)) },
                  sets: Array.from({ length: isCardio(e) ? 1 : Math.max(1, Math.min(previous.length, 6)) || 3 }, blankSet),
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
