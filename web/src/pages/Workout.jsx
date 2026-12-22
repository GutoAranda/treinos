import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api.js';
import ExercisePicker from '../components/ExercisePicker.jsx';
import PlateCalc from '../components/PlateCalc.jsx';
import { SheetModal } from '../components/Library.jsx';
import Substitute from '../components/Substitute.jsx';
import SortList, { moved } from '../components/Reorder.jsx';
import { useLibrary } from '../library.js';
import { dropPosition, dropWeight, epley, matchPrevious, orderAsDone, supersetGroup, supersetStep } from '../data/logic.js';
import { fmtNum, safeUrl } from '../util.js';
import { fmtClock, fmtKg, fmtRest, fmtSet, fmtVolume, getUnit, isCardio, mapWeights, REST_OPTIONS, SET_TYPES, toDisplay, toKg } from '../util.js';
import { Loading, ask } from '../components/Dialog.jsx';
import Icon from '../components/Icon.jsx';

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
function useRestTimer(alertRef) {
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
  const adjust = (delta) => {
    if (!rest) return;
    const end = Math.max(Date.now(), rest.end + delta * 1000);
    // Descanso esticado depois de já ter acabado: volta a contar e avisa de novo no novo fim.
    if (end > Date.now()) beeped.current = false;
    store({ ...rest, end, total: Math.max(1, rest.total + delta) });
  };
  const stop = () => store(null);

  const remaining = rest ? (rest.end - now) / 1000 : 0;
  useEffect(() => {
    if (!rest || remaining > 0 || beeped.current) return;
    beeped.current = true;
    navigator.vibrate?.([200, 100, 200]);
    // Com o app em segundo plano (tela bloqueada ou outro app), avisa por notificação, se permitido.
    if (alertRef.current && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
      navigator.serviceWorker?.getRegistration().then((reg) => reg?.showNotification('Descanso encerrado', { body: rest.label, tag: 'descanso', icon: './icon-192.png' })).catch(() => {});
    }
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

/**
 * Fileira que aceita o gesto de arrastar para a direita (do número da série até o ✓).
 * Rolagem vertical continua com o navegador; o toque simples nos campos e botões não muda.
 */
function SwipeRow({ className, disabled, onSwipe, children, ...rest }) {
  const el = useRef(null);
  const g = useRef(null);
  const fill = (v) => el.current?.style.setProperty('--fill', v);
  const reset = () => { g.current = null; if (el.current) { fill(0); el.current.classList.remove('swiping', 'armed'); } };
  const down = (e) => {
    if (disabled || (e.pointerType === 'mouse' && (e.button !== 0 || e.target.closest('input, select')))) return;
    const box = el.current.getBoundingClientRect();
    g.current = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false, armed: false, left: box.left, width: box.width };
  };
  const move = (e) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (!s.on) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { reset(); return; }
      if (dx < 14 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      s.on = true;
      try { el.current.setPointerCapture(e.pointerId); } catch { /* ponteiro já encerrado */ }
      el.current.classList.add('swiping');
      document.activeElement?.blur?.();
    }
    // O preenchimento termina onde está o dedo; vale ao percorrer quase metade da fileira.
    fill(Math.max(0, Math.min(1, (e.clientX - s.left) / s.width)).toFixed(3));
    const armed = dx >= s.width * 0.45;
    if (armed !== s.armed) { s.armed = armed; el.current.classList.toggle('armed', armed); if (armed) navigator.vibrate?.(8); }
  };
  const up = (e) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    const swiped = s.on;
    const fire = s.on && s.armed;
    if (swiped) { const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); }; window.addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 80); }
    if (!fire) { reset(); return; }
    // Completa o preenchimento até o ✓ antes de devolver a fileira ao estado normal (já concluída).
    g.current = null;
    el.current.classList.remove('swiping');
    fill(1);
    onSwipe();
    setTimeout(() => { if (!g.current && el.current) { el.current.classList.remove('armed'); el.current.classList.add('settle'); fill(0); setTimeout(() => el.current?.classList.remove('settle'), 50); } }, 320);
  };
  return <div ref={el} {...rest} className={className} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={reset}>{children}</div>;
}

const blankSet = () => ({ type: 'normal', weight: null, reps: null, done: false });
const shown = (v) => (v == null ? '' : String(v));
const TYPES = ['normal', 'warmup', 'drop', 'failure'];
const REASONS = {
  top: (s) => `Da última vez você completou ${s.sets} × ${s.reps} com ${fmtKg(s.from)}.`,
  rir: (s) => `Da última vez sobraram 3 ou mais repetições em todas as séries com ${fmtKg(s.from)}.`,
  deload: (s) => `Semana de deload: cerca de 10% abaixo dos ${fmtKg(s.from)} da última vez.`,
};

/** Recorde de carga ou de 1RM estimado em relação aos treinos anteriores (nunca na primeira vez). */
/**
 * Uma peça por exercício: a onda avança dentro dela conforme as séries são feitas
 * (fica dourada se houve recorde). Com muitas séries, o número de peças não explode.
 * Acima de 8 exercícios, as peças viram trechos de uma faixa só, com largura proporcional às séries.
 */
function SeriesWave({ items }) {
  return (
    <div className={`series-wave${items.length > 8 ? ' many' : ''}`} aria-hidden="true">
      {items.map((it, i) => (
        <span key={i} style={items.length > 8 ? { flexGrow: Math.max(1, it.total) } : undefined} className={`sw-tile${it.pr ? ' pr' : it.done >= it.total && it.total ? ' full' : ''}`}>
          <i style={{ width: `${it.total ? Math.round((it.done / it.total) * 100) : 0}%` }} />
        </span>
      ))}
    </div>
  );
}

/**
 * Descanso como onda: começa agitada e correndo; conforme o tempo passa, o traço avança,
 * a onda baixa e desacelera até parar numa linha reta.
 */
function RestWave({ ratio }) {
  const r = Math.max(0, Math.min(1, ratio)), W = 300, per = 40, amp = r * 10;
  const path = useRef(null);
  const live = useRef(r);
  live.current = r;
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    let raf, last = performance.now(), phase = 0;
    const tick = (t) => {
      // Velocidade proporcional ao que falta: rápida no começo, parando no fim.
      phase = (phase + ((t - last) / 1000) * 70 * live.current) % per;
      last = t;
      path.current?.forEach((el) => el && el.setAttribute('transform', `translate(${-phase} 0)`));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  path.current ??= [];
  let d = `M0 14`; for (let x = 0; x < W + per; x += per) d += ` q${per / 4} ${-amp} ${per / 2} 0 t${per / 2} 0`;
  return (
    <svg className="rest-wave" viewBox={`0 0 ${W} 28`} preserveAspectRatio="none" aria-hidden="true">
      <defs><clipPath id="rw-done"><rect x="0" y="0" width={(1 - r) * W} height="28" /></clipPath></defs>
      <path ref={(el) => { path.current[0] = el; }} d={d} className="rw-rest" fill="none" strokeWidth="3" strokeLinecap="round" />
      <g clipPath="url(#rw-done)"><path ref={(el) => { path.current[1] = el; }} d={d} className="rw-past" fill="none" strokeWidth="3" strokeLinecap="round" /></g>
    </svg>
  );
}

function isRecord(set, best) {
  const kg = Number(toKg(set.weight));
  const reps = Number(set.reps);
  if (!set.done || set.type === 'warmup' || !best?.weight || !(kg > 0)) return false;
  return kg > best.weight || (reps > 0 && epley(kg, reps) > best.one_rm);
}

/** Anotação fixa do exercício (vale para todos os treinos) e link de execução. */
function PinnedNote({ exercise, onClose, onSaved }) {
  const [note, setNote] = useState(exercise.pinned?.note ?? '');
  const [url, setUrl] = useState(exercise.pinned?.url ?? '');
  const [error, setError] = useState('');
  const save = async (e) => {
    e.preventDefault();
    if (url && !/^https?:\/\//i.test(url.trim())) { setError('O link precisa começar com http:// ou https://'); return; }
    try {
      const prefs = await api('/settings');
      const value = { note: note.trim(), url: url.trim() };
      const notes = { ...prefs.exercise_notes };
      if (value.note || value.url) notes[exercise.exercise_id] = value; else delete notes[exercise.exercise_id];
      await api('/settings', { method: 'PUT', body: { exercise_notes: notes } });
      onSaved(value.note || value.url ? value : null);
    } catch (x) { setError(x.message); }
  };
  return (
    <div className="modal-bg" onClick={onClose}>
      <form className="modal" style={{ height: 'auto' }} onClick={(e) => e.stopPropagation()} onSubmit={save} role="dialog" aria-label={`Anotação fixa de ${exercise.name}`}>
        <div className="row between"><h2>{exercise.name}</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar"><Icon name="fechar" /></button></div>
        <label className="field">Anotação fixa
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} autoFocus placeholder="Ex.: banco no furo 4, pegada na marca do meio" />
        </label>
        <label className="field">Link de vídeo ou imagem da execução (opcional)
          <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
        </label>
        <p className="muted small">Aparece toda vez que este exercício entrar em um treino.</p>
        {error && <p className="error small" role="alert">{error}</p>}
        <button className="btn primary">Salvar</button>
      </form>
    </div>
  );
}

/** Últimas sessões de um exercício, sem sair do treino. */
function HistorySheet({ exercise, onClose }) {
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api(`/exercises/${exercise.exercise_id}/stats`).then(setStats).catch((e) => setError(e.message)); }, [exercise.exercise_id]);
  const recent = [...(stats?.history ?? [])].reverse().slice(0, 6);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" style={{ height: 'auto', maxHeight: '86vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Histórico de ${exercise.name}`}>
        <div className="row between"><h2>{exercise.name}</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar"><Icon name="fechar" /></button></div>
        {error && <p className="error small" role="alert">{error}</p>}
        {!stats && !error && <p className="muted">Carregando…</p>}
        {stats && recent.length === 0 && <p className="empty">Você ainda não registrou este exercício.</p>}
        {stats?.rep_records?.length > 0 && (
          <div className="rep-records">
            {stats.rep_records.map((r) => <div key={r.reps}><b>{fmtKg(r.weight)}</b><span>{r.reps === 1 ? '1 repetição' : `${r.reps} repetições`}</span></div>)}
          </div>
        )}
        <div className="list">
          {recent.map((h) => (
            <div key={h.workout_id} className="list-item" style={{ alignItems: 'flex-start' }}>
              <span className="muted small tabnum" style={{ width: 62, flex: 'none' }}>{new Date(h.date).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</span>
              <span className="grow small tabnum">{h.sets.map((x) => `${x.type === 'warmup' ? 'aq. ' : ''}${fmtSet(x)}`).join(' · ')}</span>
            </div>
          ))}
        </div>
        <a className="btn sm" href={`#/exercicios/${exercise.exercise_id}`}>Ver gráficos e recordes</a>
      </div>
    </div>
  );
}

const fmtSec = (sec) => (sec >= 60 ? `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}` : `${Math.floor(sec)} s`);

export default function Workout() {
  const [w, setW] = useState(undefined);
  const [prefs, setPrefs] = useState({ track_rir: true, rest_alert: false });
  const [error, setError] = useState('');
  const [picker, setPicker] = useState(null); // null | 'add' | índice do exercício a trocar (busca livre)
  const [behind, setBehind] = useState([]); // o que ficou sem fazer em outros treinos da semana
  useEffect(() => { if (picker === 'add') api('/workouts/leftovers').then(setBehind).catch(() => setBehind([])); }, [picker]);
  const [swapping, setSwapping] = useState(null); // índice do exercício sendo substituído
  const [plates, setPlates] = useState(null);
  const [pinning, setPinning] = useState(null);
  const [sheet, setSheet] = useState(null); // exercício cuja ficha está aberta
  const [focus, setFocus] = useState(null); // índice do exercício aberto; os demais ficam recolhidos em uma linha
  const [history, setHistory] = useState(null); // exercício cujo histórico está aberto
  const [cycle, setCycle] = useState(null);
  // Cronômetro de série (exercícios por tempo): conta para cima, ou para baixo quando há um tempo-alvo.
  const [clock, setClock] = useState(null); // { xi, si, start, target }
  const lib = useLibrary();
  const [toast, setToast] = useState(null); // { text, kind }
  const [renaming, setRenaming] = useState(false);
  const [menu, setMenu] = useState(null); // 'x3' = menu do exercício 3; 's3-1' = menu da série 1 do exercício 3
  const [saved, setSaved] = useState('salvo');
  const latest = useRef(null);
  const timer = useRef(null);
  const chain = useRef(Promise.resolve());
  const alertRef = useRef(false);
  const clockFired = useRef(null); // evita concluir duas vezes a mesma contagem regressiva
  const timerApi = useRestTimer(alertRef);
  const now = useNow(1000);
  const unit = getUnit();

  // As cargas ficam na tela na unidade escolhida e são convertidas para kg ao salvar.
  useEffect(() => {
    api('/workouts/active').then((data) => setW(data && mapWeights(data, toDisplay))).catch((e) => setError(e.message));
    api('/settings').then((p) => { setPrefs(p); alertRef.current = !!p.rest_alert; }).catch(() => {});
    api('/training').then((t) => setCycle(t.cycle)).catch(() => {});
  }, []);

  // O treino mudou por fora (outra aba ou outro aparelho): mostra o que está gravado, para a próxima série não ser
  // salva por cima da versão antiga. Com alteração desta tela ainda por gravar, ela vale.
  useEffect(() => {
    const on = () => { if (!timer.current) api('/workouts/active').then((data) => { if (timer.current) return; latest.current = data && mapWeights(data, toDisplay); setW(latest.current); }).catch(() => {}); };
    window.addEventListener('treinos:data', on);
    return () => window.removeEventListener('treinos:data', on);
  }, []);

  const push = useCallback((extra = {}) => {
    clearTimeout(timer.current);
    timer.current = null;
    const body = { ...mapWeights(latest.current, toKg), ...extra };
    chain.current = chain.current.catch(() => {}).then(() => api('/workouts/active', { method: 'PUT', body }));
    return chain.current;
  }, []);

  // Salva automaticamente pouco depois de cada alteração.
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

  if (w === undefined) return error ? <p className="error">{error}</p> : <Loading />;
  if (w === null) {
    return (
      <div className="empty stack">
        <p>Nenhum treino em andamento.</p>
        <a className="btn primary" href="#/">Voltar ao início</a>
      </div>
    );
  }

  const doneSets = w.exercises.flatMap((x) => x.sets.filter((s) => s.done));
  const totalSets = w.exercises.reduce((a, x) => a + x.sets.length, 0);
  const volume = doneSets.filter((s) => s.type !== 'warmup').reduce((a, s) => a + (Number(toKg(s.weight)) || 0) * (Number(s.reps) || 0), 0);
  const say = (text, kind = '') => { setToast({ text, kind }); setTimeout(() => setToast(null), 3500); };

  /** Série anterior deste treino (se tiver algo preenchido) ou a mesma série do treino passado. */
  const repeatSource = (ex, si) => {
    const filled = (v) => v != null && v !== '';
    const above = ex.sets[si - 1];
    const prev = matchPrevious(ex.sets, ex.previous, si) ?? (si === 0 ? ex.previous[0] : null);
    // Drop: repete as repetições da série de cima, com a carga já reduzida.
    if (ex.sets[si].type === 'drop' && above && filled(above.weight)) return { weight: dropWeight(above.weight, unit), reps: above.reps };
    if (isCardio(ex)) {
      if (above && (filled(above.minutes) || filled(above.km))) return { minutes: above.minutes, km: above.km };
      return prev && (filled(prev.minutes) || filled(prev.km)) ? { minutes: prev.minutes, km: prev.km } : null;
    }
    if (ex.mode === 'time') {
      if (above && filled(above.seconds)) return { weight: above.weight, seconds: above.seconds };
      return prev && filled(prev.seconds) ? { weight: toDisplay(prev.weight), seconds: prev.seconds } : null;
    }
    if (above && (filled(above.weight) || filled(above.reps))) return { weight: above.weight, reps: above.reps };
    return prev && (filled(prev.weight) || filled(prev.reps)) ? { weight: toDisplay(prev.weight), reps: prev.reps } : null;
  };

  /** Gesto de arrastar a fileira: repete os dados e já conclui a série. */
  const repeatSet = (xi, si) => {
    const ex = w.exercises[xi];
    if (ex.sets[si].done) return;
    const src = repeatSource(ex, si);
    if (!src) { say('Nada para repetir: preencha esta série.'); return; }
    toggleDone(xi, si, src);
  };

  const toggleDone = (xi, si, fill = null) => {
    const ex = w.exercises[xi];
    const turningOn = !ex.sets[si].done;
    let record = false;
    let at = xi, list = w.exercises;
    update((n) => {
      const s = n.exercises[xi].sets[si];
      if (fill) Object.assign(s, fill);
      if (turningOn && !isCardio(ex)) {
        // Campos vazios herdam a série anterior do mesmo treino ou do treino passado.
        const prev = matchPrevious(ex.sets, ex.previous, si);
        const above = n.exercises[xi].sets[si - 1];
        const ref = above?.done ? above : prev && { ...prev, weight: toDisplay(prev.weight) };
        // Drop sem carga: herda a série de cima já com a redução, não a mesma carga.
        if ((s.weight ?? '') === '' && s.type === 'drop' && above?.done && dropWeight(above.weight, unit)) s.weight = dropWeight(above.weight, unit);
        if ((s.weight ?? '') === '' && ref?.weight != null) s.weight = ref.weight;
        if (ex.mode === 'time') { if ((s.seconds ?? '') === '' && ref?.seconds != null) s.seconds = ref.seconds; } else if ((s.reps ?? '') === '' && ref?.reps != null) s.reps = ref.reps;
      }
      s.done = turningOn;
      record = isRecord(s, ex.best);
      // Primeira série feita: o exercício sobe para depois dos já começados, e o treino fica na ordem em que foi feito.
      if (turningOn) { const r = orderAsDone(n.exercises, xi); n.exercises = r.list; at = r.index; list = r.list; }
    });
    if (!turningOn) return;
    if (at !== xi) {
      // O exercício mudou de lugar: continua aberto e volta para a área visível.
      setFocus(at);
      setTimeout(() => document.querySelector('.ex-open-card')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 80);
    }
    // Antes de um drop não há descanso nem troca de exercício: ele é feito em seguida.
    const dropNext = ex.sets[si + 1]?.type === 'drop' && !ex.sets[si + 1].done;
    // Superset: a cada série o foco passa para o próximo exercício do grupo; fechada a rodada, volta ao primeiro.
    const ss = supersetStep(list, at);
    const inSuperset = ss.group.length > 1;
    if (inSuperset && !dropNext && ss.next != null && ss.next !== at) setTimeout(() => setFocus(ss.next), 450);
    // Concluiu a última série deste exercício (ou do superset): o foco passa para o próximo que ainda tem série.
    else if (inSuperset ? ss.next == null : ex.sets.every((s, i) => i === si || s.done)) {
      const order = [...list.keys()].filter((i) => i !== at);
      const nextIdx = [...order.filter((i) => i > at), ...order.filter((i) => i < at)].find((i) => list[i].sets.some((s) => !s.done));
      if (nextIdx != null) setTimeout(() => setFocus(nextIdx), 500);
    }
    
    // Em um superset, só há descanso quando a rodada fecha; antes de um drop, nunca.
    if (dropNext || !ss.rest) timerApi.stop();
    else timerApi.start(ex.rest_seconds, ex.name);
  };

  /** Acrescenta um drop à última série feita: carga já reduzida, sem descanso antes, e o cursor vai para as repetições. */
  const addDrop = (xi) => {
    const sets = w.exercises[xi].sets;
    const at = dropPosition(sets);
    const from = sets[at - 1];
    update((n) => { n.exercises[xi].sets.splice(at, 0, { type: 'drop', weight: dropWeight(from?.weight, unit), reps: null, done: false }); });
    timerApi.stop();
    setTimeout(() => document.querySelector(`.ex-open-card .setrow[data-si="${at}"] input[aria-label^="Repetições"]`)?.focus(), 60);
  };

  const move = (xi, dir) => update((n) => { [n.exercises[xi], n.exercises[xi + dir]] = [n.exercises[xi + dir], n.exercises[xi]]; });

  /** Dados do treino anterior de um exercício recém-adicionado ou trocado. */
  const fresh = async (e, setsCount) => {
    const stats = await api(`/exercises/${e.id}/stats`).catch(() => null);
    const history = stats?.history ?? [];
    const previous = history.at(-1)?.sets ?? [];
    const prefsNow = await api('/settings').catch(() => null);
    const notes = prefsNow?.exercise_notes ?? {};
    return {
      exercise_id: e.id, name: e.name, muscle_group: e.muscle_group, rest_seconds: 90, notes: '', target_reps: '', superset: false,
      previous, suggestion: null, warmup: [], pinned: notes[e.id] ?? null, mode: prefsNow?.exercise_modes?.[e.id] ?? null,
      best: { weight: Math.max(0, ...history.map((h) => h.best_weight)), one_rm: Math.max(0, ...history.map((h) => h.best_1rm)) },
      sets: Array.from({ length: setsCount ?? (isCardio(e) ? 1 : Math.max(1, Math.min(previous.length, 6)) || 3) }, blankSet),
    };
  };

  /** Troca o exercício na posição xi, mantendo séries, descanso e meta; guarda o nome do original. */
  const swap = async (xi, e, { alsoRoutine = false } = {}) => {
    const old = w.exercises[xi];
    const original = old.replaced ?? old.name;
    const next = await fresh(e, old.sets.length);
    const back = e.name === original; // voltou ao exercício original
    update((n) => { n.exercises[xi] = { ...next, rest_seconds: old.rest_seconds, target_reps: old.target_reps, superset: old.superset, ...(back || alsoRoutine ? {} : { replaced: original }) }; });
    if (alsoRoutine && w.routine_id) {
      const routine = await api(`/routines/${w.routine_id}`);
      const i = routine.exercises.findIndex((r) => r.exercise_id === old.exercise_id);
      if (i >= 0) {
        routine.exercises[i] = { ...routine.exercises[i], exercise_id: e.id };
        await api(`/routines/${w.routine_id}`, { method: 'PUT', body: routine });
      }
    }
    say(back ? `De volta a ${e.name}.` : `${old.name} substituído por ${e.name}${alsoRoutine ? ', também na rotina' : ''}.`);
  };
  const undoSwap = async (xi) => {
    const original = (await api('/exercises')).find((e) => e.name === w.exercises[xi].replaced);
    if (original) await swap(xi, original); else setError('O exercício original não foi encontrado.');
  };

  const finish = async () => {
    if (!doneSets.length) { setError('Marque ao menos uma série como concluída antes de finalizar.'); return; }
    const pending = totalSets - doneSets.length;
    if (pending && !await ask(`Finalizar o treino? ${pending} série(s) não concluída(s) ficam registradas como não feitas.`, { ok: 'Finalizar' })) return;
    try {
      latest.current ??= w;
      const result = await push({ finish: true });
      timerApi.stop();
      window.location.hash = `#/historico/${result.id}`;
    } catch (e) { setError(e.message); }
  };

  const discard = async () => {
    if (!await ask('Descartar este treino? Nada será salvo no histórico.')) return;
    clearTimeout(timer.current);
    timer.current = null;
    try {
      await chain.current.catch(() => {});
      await api('/workouts/active', { method: 'DELETE' });
      timerApi.stop();
      window.location.hash = '#/';
    } catch (e) { setError(e.message); }
  };

  /** Muda como o exercício é contado e guarda a escolha para os próximos treinos. */
  const setMode = async (xi, mode) => {
    const id = w.exercises[xi].exercise_id;
    update((n) => { n.exercises.forEach((x) => { if (x.exercise_id === id) x.mode = mode; }); });
    try {
      const p = await api('/settings');
      await api('/settings', { method: 'PUT', body: { exercise_modes: { ...(p.exercise_modes ?? {}), [id]: mode } } });
    } catch (e) { setError(e.message); }
  };

  const elapsed = clock ? (now - clock.start) / 1000 : 0;
  const stopClock = (done = true) => {
    if (!clock) return;
    const { xi, si, start, target } = clock;
    const sec = Math.max(1, Math.round(target ? Math.min(target, (Date.now() - start) / 1000) : (Date.now() - start) / 1000));
    setClock(null);
    if (done && w.exercises[xi]?.sets[si] && !w.exercises[xi].sets[si].done) toggleDone(xi, si, { seconds: sec });
  };
  const startClock = (xi, si) => {
    const target = Number(w.exercises[xi].sets[si].seconds) || 0;
    timerApi.stop();
    setClock({ xi, si, start: Date.now(), target });
  };
  // Contagem regressiva chegou ao fim: avisa e conclui a série sozinha.
  if (clock?.target && elapsed >= clock.target && clockFired.current !== clock.start) { clockFired.current = clock.start; navigator.vibrate?.([200, 100, 200]); setTimeout(() => stopClock(true), 0); }

  // Exercício em foco: o escolhido pela pessoa ou, por padrão, o primeiro que ainda tem série por fazer.
  const firstOpen = w.exercises.findIndex((x) => x.sets.some((s) => !s.done));
  // -1: a pessoa recolheu o exercício aberto tocando no nome; fica tudo em linha até abrir outro.
  const focusIdx = focus === -1 ? -1 : focus != null && focus < w.exercises.length ? focus : Math.max(0, firstOpen);
  const { rest, remaining } = timerApi;
  return (
    <>
      <div className="workout-bar">
        <a className="icon-btn" href="#/" aria-label="Sair da tela de treino (o treino continua em andamento)"><Icon name="voltar" /></a>
        <div className="grow">
          <div className="clock">{fmtClock((now - new Date(w.started_at).getTime()) / 1000)}</div>
          <div className="muted small tabnum">{doneSets.length} de {totalSets} séries · {fmtVolume(volume)} · {w.name}{saved !== 'salvo' ? ` · ${saved}` : ''}</div>

        </div>
        {/* Com o teclado aberto o timer do rodapé some; o descanso continua visível aqui em cima. */}
        {timerApi.rest && <span className={`rest-chip${timerApi.remaining <= 0 ? ' over' : ''}`} aria-hidden="true">{timerApi.remaining > 0 ? fmtClock(Math.ceil(timerApi.remaining)) : 'Vamos!'}</span>}
        <div className="menu">
          <button className="icon-btn" aria-label="Opções do treino" aria-expanded={menu === 'treino'} onClick={() => setMenu(menu === 'treino' ? null : 'treino')}>⋯</button>
          {menu === 'treino' && (
            <div className="menu-list" role="menu" style={{ left: 0, right: 'auto' }} onClick={() => setMenu(null)}>
              <button role="menuitem" onClick={() => setRenaming(true)}>Renomear treino</button>
            </div>
          )}
        </div>
        <button className="btn primary" onClick={finish}>Finalizar</button>
        {w.exercises.length > 0 && <SeriesWave items={w.exercises.map((x) => ({ total: x.sets.length, done: x.sets.filter((st) => st.done).length, pr: x.sets.some((st) => st.done && isRecord(st, x.best)) }))} />}
      </div>

      {renaming && <input value={w.name} onChange={(e) => update((n) => { n.name = e.target.value; })} onBlur={() => setRenaming(false)} onKeyDown={(e) => e.key === 'Enter' && setRenaming(false)} aria-label="Nome do treino" maxLength={80} autoFocus style={{ fontWeight: 600, fontSize: '1.15rem' }} />}
      {cycle && <p className="banner"><b>Semana {cycle.index + 1} de {cycle.total} · {cycle.week.name}.</b> {cycle.week.note}</p>}
      {w.deload && !cycle?.week.deload && <p className="banner"><b>Semana de deload.</b> Metade das séries e carga cerca de 10% menor. O objetivo é recuperar, não bater recordes.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {toast && <div className={`toast${toast.kind ? ` ${toast.kind}` : ''}`} role="status">{toast.text}</div>}

      {w.exercises.length === 0 && <p className="empty">Adicione exercícios para começar a registrar.</p>}
      <SortList className="stack" items={w.exercises} keyOf={(x) => `${x.exercise_id}-${w.exercises.indexOf(x)}`} label="exercício" hold onMove={(from, to) => update((n) => { n.exercises = moved(n.exercises, from, to); })} renderItem={(x, xi, handle) => {
        const cardio = isCardio(x);
        const timed = x.mode === 'time';
        const side = x.mode === 'side';
        const last = xi === w.exercises.length - 1;
        const rir = prefs.track_rir && !cardio && !timed;
        const hasWarmup = x.sets.some((s) => s.type === 'warmup');
        const lastTime = x.previous.filter((s) => s.type !== 'warmup');
        const video = safeUrl(x.pinned?.url) || `https://www.youtube.com/results?search_query=${encodeURIComponent(`${x.name} execução correta`)}`;
        if (xi !== focusIdx) {
          const doneN = x.sets.filter((t) => t.done).length;
          return (
            <div className="stack tight">
              <section className={`card ex-line${doneN === x.sets.length && doneN > 0 ? ' all' : ''}`} aria-label={x.name}>
                {w.exercises.length > 1 && handle}
                <button type="button" className="ex-open" onClick={() => setFocus(xi)} aria-label={`Abrir ${x.name}, ${doneN} de ${x.sets.length} séries feitas`}>
                  <span className="grow truncate"><b>{x.name}</b></span>
                  <span className="muted small tabnum">{doneN}/{x.sets.length}</span>
                  <span className={`check${doneN === x.sets.length && doneN > 0 ? ' on' : ''}`}>{doneN === x.sets.length && doneN > 0 ? '✓' : ''}</span>
                </button>
              </section>
              {x.superset && !last && <p className="center small" style={{ color: 'var(--accent-strong)', fontWeight: 600 }}>⇅ superset com o próximo</p>}
            </div>
          );
        }
        return (
          <div className="stack tight ex-open-card">
            <section className="card stack" aria-label={x.name}>
              <div className="row between top">
                {w.exercises.length > 1 && handle}
                <div className="grow">
                  <button type="button" className="ex-title" onClick={() => setFocus(-1)} aria-expanded="true" aria-label={`Recolher ${x.name}`}><h2>{x.name}</h2></button>
                  <p className="muted small">
                    {x.target_reps ? `Meta: ${x.target_reps} ${timed ? '' : 'repetições'}${side ? ' por lado' : ''}${x.target_weight > 0 ? ` com ${fmtKg(x.target_weight)}` : ''} · ` : x.target_weight > 0 ? `Meta: ${fmtKg(x.target_weight)} · ` : side ? 'Unilateral · ' : timed ? 'Por tempo · ' : ''}
                    {lib?.find(x.name) && !x.pinned?.url
                      ? <button type="button" className="linklike" onClick={() => setSheet(x)}>ver execução</button>
                      : <a href={video} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>ver execução</a>}
                  </p>
                </div>
                <div className="menu">
                  <button className="icon-btn" aria-label={`Ações de ${x.name}`} aria-expanded={menu === `x${xi}`} onClick={() => setMenu(menu === `x${xi}` ? null : `x${xi}`)}>⋯</button>
                  {menu === `x${xi}` && (
                    <div className="menu-list" role="menu" onClick={() => setMenu(null)}>
                      <button role="menuitem" onClick={() => setSwapping(xi)}>Substituir (equipamento ocupado)</button>
                      <button role="menuitem" onClick={() => setPinning(xi)}>Anotação fixa e vídeo</button>
                      <button role="menuitem" onClick={() => setHistory(x)}>Ver histórico</button>
                      {!cardio && <button role="menuitem" onClick={() => setMode(xi, timed ? 'reps' : 'time')}>{timed ? 'Contar por repetições' : 'Contar por tempo (prancha, isometria)'}</button>}
                      {!cardio && !timed && <button role="menuitem" onClick={() => setMode(xi, side ? 'reps' : 'side')}>{side ? 'Deixar de ser unilateral' : 'Unilateral (carga por lado)'}</button>}
                      <button role="menuitem" disabled={xi === 0} onClick={() => move(xi, -1)} aria-label={`Mover ${x.name} para cima`}>Mover para cima</button>
                      <button role="menuitem" disabled={last} onClick={() => move(xi, 1)} aria-label={`Mover ${x.name} para baixo`}>Mover para baixo</button>
                      {!last && <button role="menuitem" onClick={() => update((n) => { n.exercises[xi].superset = !x.superset; })}>{x.superset ? 'Desfazer superset' : 'Superset com o próximo'}</button>}
                      {!cardio && <button role="menuitem" onClick={() => setPlates(shown(x.sets.find((s) => !s.done)?.weight ?? x.sets.at(-1)?.weight))}>Calculadora de anilhas</button>}
                      <button role="menuitem" className="danger" onClick={async () => await ask(`Remover ${x.name} do treino?`) && update((n) => { n.exercises.splice(xi, 1); })}>Remover exercício</button>
                    </div>
                  )}
                </div>
              </div>

              {(() => {
                // Superset: com quem este exercício alterna e em que rodada está.
                const g = supersetGroup(w.exercises, xi);
                if (g.length < 2) return null;
                const workSets = (e) => e.sets.filter((t) => t.type !== 'warmup' && t.type !== 'drop');
                const total = Math.max(...g.map((i) => workSets(w.exercises[i]).length));
                const round = Math.min(total, workSets(x).filter((t) => t.done).length + 1);
                return <p className="ss-line">⇅ Superset com {g.filter((i) => i !== xi).map((i) => w.exercises[i].name).join(' e ')} · rodada {round} de {total}</p>;
              })()}
              {x.replaced && (
                <p className="row between small">
                  <span className="muted">No lugar de {x.replaced}, só neste treino.</span>
                  <button className="btn sm ghost" onClick={() => undoSwap(xi)}>Desfazer</button>
                </p>
              )}

              {lastTime.length > 0 && <p className="last-time">Última vez: {lastTime.map(fmtSet).join(' · ')}</p>}
              {x.suggestion && (
                <div className="hint row between">
                  <span className="small">Sugestão: <b>{fmtKg(x.suggestion.weight)}</b>. {REASONS[x.suggestion.reason]?.(x.suggestion)}</span>
                  <button className="btn sm" onClick={() => update((n) => { n.exercises[xi].sets.forEach((s) => { if (!s.done && s.type === 'normal') s.weight = toDisplay(x.suggestion.weight); }); })}>Usar</button>
                </div>
              )}
              {x.pinned?.note && <p className="hint small">📌 {x.pinned.note}</p>}
              {(() => { const pr = x.sets.find((st) => st.done && isRecord(st, x.best)); return pr ? <p className="pr-banner"><svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M0 20V0A20 20 0 0 1 20 20Z" /></svg><b>Novo recorde</b><span>· {cardio ? `${shown(pr.km)} km` : `${shown(pr.weight)} ${unit} × ${shown(pr.reps)}`}</span></p> : null; })()}
              <div className="setgrid">
                <div className={`setrow head${rir || timed ? ' rir' : ''}`}>
                  <span>Série</span><span>{cardio ? 'min' : side ? `${unit}/lado` : unit}</span><span>{cardio ? 'km' : timed ? 'Seg' : side ? 'Reps/lado' : 'Reps'}</span>{rir ? <span title="Repetições em reserva: quantas ainda daria para fazer">RIR</span> : timed ? <span>Relógio</span> : <span />}<span>Feita</span>
                </div>
                {x.sets.map((s, si) => {
                  const prev = matchPrevious(x.sets, x.previous, si);
                  const normalNo = x.sets.slice(0, si + 1).filter((t) => t.type !== 'warmup' && t.type !== 'drop').length;
                  const key = `s${xi}-${si}`;
                  const field = (k, label, extra) => (
                    <input type="number" step="any" min="0" value={shown(s[k])} aria-label={`${label} da série ${si + 1}`} {...extra}
                      onChange={(e) => update((n) => { n.exercises[xi].sets[si][k] = e.target.value; })} />
                  );
                  return (
                    <SwipeRow key={si} data-si={si} className={`setrow${rir || timed ? ' rir' : ''}${s.type === 'drop' ? ' drop' : ''}${s.done ? ' done' : ''}${s.done && isRecord(s, x.best) ? ' pr' : ''}`} disabled={s.done} onSwipe={() => repeatSet(xi, si)}>
                      <div className="menu" style={{ justifySelf: 'center' }}>
                        <button className={`set-no ${s.type}`} aria-label={`Série ${si + 1}, ${SET_TYPES[s.type].label}. Opções`} aria-expanded={menu === key} onClick={() => setMenu(menu === key ? null : key)}>
                          {SET_TYPES[s.type].short ?? normalNo}
                        </button>
                        {menu === key && (
                          <div className="menu-list" role="menu" style={{ left: 0, right: 'auto' }} onClick={() => setMenu(null)}>
                            {TYPES.map((t) => <button key={t} role="menuitemradio" aria-checked={s.type === t} onClick={() => update((n) => { n.exercises[xi].sets[si].type = t; })}>{s.type === t ? '● ' : '○ '}{SET_TYPES[t].label}</button>)}
                            {prev && <button role="menuitem" onClick={() => update((n) => { Object.assign(n.exercises[xi].sets[si], cardio ? { minutes: prev.minutes, km: prev.km } : { weight: toDisplay(prev.weight), reps: prev.reps }); })}>Copiar da última vez</button>}
                            <button role="menuitem" disabled={si === 0} onClick={() => update((n) => { n.exercises[xi].sets = moved(n.exercises[xi].sets, si, si - 1); })}>Mover série para cima</button>
                            <button role="menuitem" disabled={si === x.sets.length - 1} onClick={() => update((n) => { n.exercises[xi].sets = moved(n.exercises[xi].sets, si, si + 1); })}>Mover série para baixo</button>
                            <button role="menuitem" className="danger" aria-label={`Excluir série ${si + 1}`} onClick={() => update((n) => { n.exercises[xi].sets.splice(si, 1); })}>Excluir série</button>
                          </div>
                        )}
                      </div>
                      {cardio ? field('minutes', 'Minutos', { inputMode: 'decimal', placeholder: shown(prev?.minutes) }) : field('weight', 'Carga', { inputMode: 'decimal', placeholder: shown(toDisplay(prev?.weight)) })}
                      {cardio ? field('km', 'Quilômetros', { inputMode: 'decimal', placeholder: shown(prev?.km) }) : timed ? field('seconds', 'Segundos', { inputMode: 'numeric', step: 1, placeholder: shown(prev?.seconds) }) : field('reps', 'Repetições', { inputMode: 'numeric', step: 1, placeholder: shown(prev?.reps) })}
                      {rir ? (
                        <select className={`rir-btn${s.rir != null && s.rir !== '' ? ' set' : ''}`} value={shown(s.rir)} aria-label={`Repetições em reserva da série ${si + 1}`}
                          onChange={(e) => update((n) => { n.exercises[xi].sets[si].rir = e.target.value === '' ? null : Number(e.target.value); })}>
                          <option value="">–</option>{[0, 1, 2, 3, 4].map((r) => <option key={r} value={r}>{r}</option>)}<option value="5">5+</option>
                        </select>
                      ) : timed ? (() => {
                        const running = clock && clock.xi === xi && clock.si === si;
                        const label = running ? fmtSec(clock.target ? Math.max(0, clock.target - elapsed) : elapsed) : '▶';
                        return <button type="button" className={`rir-btn clock-btn${running ? ' set run' : ''}`} disabled={s.done} aria-label={running ? `Parar o relógio da série ${si + 1}` : `Iniciar o relógio da série ${si + 1}`} onClick={() => (running ? stopClock(true) : startClock(xi, si))}>{label}</button>;
                      })() : <span />}
                      <button className={`set-check${s.done ? ' pop' : ''}`} onClick={() => toggleDone(xi, si)} aria-pressed={s.done} aria-label={`Concluir série ${si + 1}`}>✓</button>
                    </SwipeRow>
                  );
                })}
              </div>
              <div className="row">
                <button className="btn sm grow" aria-label={`Adicionar ${cardio ? 'trecho' : 'série'} em ${x.name}`} onClick={() => update((n) => { n.exercises[xi].sets.push(blankSet()); })}><Icon name="adicionar" size={16} />{cardio ? 'Trecho' : 'Série'}</button>
                {!cardio && !timed && <button className="btn sm grow" onClick={() => addDrop(xi)} aria-label={`Adicionar drop em ${x.name}`}><Icon name="adicionar" size={16} />Drop</button>}
                {!cardio && (
                  <select className="select-inline" value={x.rest_seconds} onChange={(e) => update((n) => { n.exercises[xi].rest_seconds = Number(e.target.value); })} aria-label={`Descanso de ${x.name}`}>
                    {REST_OPTIONS.map((r) => <option key={r} value={r}>⏱ {fmtRest(r)}</option>)}
                  </select>
                )}
              </div>
              <details className="ex-more" open={!!x.notes}>
                <summary>Aquecimento e anotação{x.warmup?.length > 0 && !hasWarmup ? ' · aquecimento sugerido' : ''}</summary>
                <div className="stack tight" style={{ marginTop: 8 }}>
                {x.warmup?.length > 0 && !hasWarmup && (
                  <div className="row between small">
                    <span className="muted">Aquecimento: {x.warmup.map((s) => `${fmtNum(toDisplay(s.weight))} × ${s.reps}`).join(' · ')}</span>
                    <button className="btn sm" onClick={() => update((n) => { n.exercises[xi].sets.unshift(...x.warmup.map((s) => ({ ...s, weight: toDisplay(s.weight) }))); })}>Adicionar</button>
                  </div>
                )}

                  <input value={x.notes} onChange={(e) => update((n) => { n.exercises[xi].notes = e.target.value; })} placeholder="Anotação só deste treino" aria-label={`Anotações de ${x.name}`} maxLength={500} className="small" />
                </div>
              </details>
            </section>
            {x.superset && !last && <p className="center small" style={{ color: 'var(--accent-strong)', fontWeight: 600 }}>⇅ superset: sem descanso até o próximo exercício</p>}
          </div>
        );
      }} />

      <button className="btn block" onClick={() => setPicker('add')}><Icon name="adicionar" size={16} />Adicionar exercícios</button>
      <button className="btn ghost danger block" onClick={discard}>Descartar treino</button>

      {plates !== null && <PlateCalc initial={plates} onClose={() => setPlates(null)} />}
      {history && <HistorySheet exercise={history} onClose={() => setHistory(null)} />}
      {sheet && <SheetModal entry={lib.find(sheet.name)} title={sheet.name} onClose={() => setSheet(null)} />}
      {pinning !== null && (
        <PinnedNote exercise={w.exercises[pinning]} onClose={() => setPinning(null)}
          onSaved={(value) => { const id = w.exercises[pinning].exercise_id; setW({ ...w, exercises: w.exercises.map((x) => (x.exercise_id === id ? { ...x, pinned: value } : x)) }); setPinning(null); }} />
      )}
      {picker === 'add' && (
        <ExercisePicker
          leftovers={behind.filter((l) => !w.exercises.some((x) => x.exercise_id === l.exercise_id))}
          onClose={() => setPicker(null)}
          onAdd={async (list) => {
            setPicker(null);
            // Exercício repescado entra com as séries que faltaram, a meta e o descanso de onde veio.
            const added = await Promise.all(list.map(async (e) => {
              const l = behind.find((b) => b.exercise_id === e.id);
              const x = await fresh(e, l?.sets);
              return l ? { ...x, target_reps: l.target_reps || x.target_reps, rest_seconds: l.rest_seconds || x.rest_seconds } : x;
            }));
            update((n) => { n.exercises.push(...added); });
          }}
        />
      )}
      {swapping !== null && w.exercises[swapping] && (
        <Substitute exercise={w.exercises[swapping]} lib={lib} hasRoutine={!!w.routine_id}
          inWorkout={w.exercises.map((x) => x.name)}
          onClose={() => setSwapping(null)}
          onSearch={() => { setPicker(swapping); setSwapping(null); }}
          onPick={async (e, opts) => { const xi = swapping; setSwapping(null); await swap(xi, e, opts); }} />
      )}
      {typeof picker === 'number' && (
        <ExercisePicker single title={`Substituir ${w.exercises[picker].name}`} group={w.exercises[picker].muscle_group}
          onClose={() => setPicker(null)}
          onAdd={async ([e]) => { const xi = picker; setPicker(null); await swap(xi, e); }}
        />
      )}

      {rest && <div className="rest-spacer" style={{ height: 84 }} aria-hidden="true" />}
      {rest && createPortal(
        <div className="rest in-workout" role="timer" aria-label="Timer de descanso">
          <div className={`rest-inner${remaining <= 0 ? ' over' : ''}`}>
            <div className="row">
              <div className="rest-txt"><div className="rest-time">{remaining > 0 ? fmtClock(Math.ceil(remaining)) : 'Vamos'}</div>
              <div className="muted small rest-label">{remaining > 0 ? `Descanso · ${rest.label}` : 'próxima série'}</div></div>
              <span className="grow" />
              <button className="btn sm" onClick={() => timerApi.adjust(-15)} disabled={remaining <= 0} aria-label="Menos 15 segundos">−15</button>
              <button className="btn sm" onClick={() => timerApi.adjust(15)} aria-label="Mais 15 segundos">+15</button>
              <button className="btn sm primary" onClick={timerApi.stop}>{remaining > 0 ? 'Pular' : 'OK'}</button>
            </div>
            <RestWave ratio={remaining > 0 ? remaining / rest.total : 0} />
          </div>
        </div>
      , document.getElementById('rest-slot') ?? document.body)}
    </>
  );
}
