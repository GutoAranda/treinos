import { useEffect, useState } from 'react';
import { api } from '../api.js';
import ExercisePicker from '../components/ExercisePicker.jsx';
import { SET_TYPES, getUnit, isCardio, mapWeights, toDisplay, toKg } from '../util.js';
import { Loading } from '../components/Dialog.jsx';
import Icon from '../components/Icon.jsx';

const TYPE_CYCLE = ['normal', 'warmup', 'drop', 'failure'];

/** Valor para <input type="datetime-local"> no fuso do aparelho. */
const toLocalInput = (iso) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

export default function EditWorkout({ id }) {
  const [w, setW] = useState(null);
  const [error, setError] = useState('');
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api(`/workouts/${id}`).then((data) => {
      if (!data.finished_at) { window.location.hash = '#/treino'; return; }
      setW({
        ...mapWeights(data, toDisplay),
        start: toLocalInput(data.started_at),
        minutes: Math.max(1, Math.round((new Date(data.finished_at) - new Date(data.started_at)) / 60000)),
      });
    }).catch((e) => setError(e.message));
  }, [id]);

  if (!w) return error ? <p className="error">{error}</p> : <Loading />;

  const update = (fn) => { const next = structuredClone(w); fn(next); setW(next); };
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/workouts/${id}`, { method: 'PUT', body: {
        name: w.name,
        notes: w.notes,
        started_at: new Date(w.start).toISOString(),
        duration_minutes: w.minutes,
        // Em um treino concluído, toda série listada conta como feita; linhas vazias são ignoradas.
        exercises: mapWeights(w, toKg).exercises.map((x) => ({
          ...x,
          sets: x.sets.filter((s) => ['weight', 'reps', 'minutes', 'km'].some((k) => (s[k] ?? '') !== '')).map((s) => ({ ...s, done: true })),
        })),
      } });
      window.location.hash = `#/historico/${id}`;
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <>
      <form className="stack" onSubmit={save}>
        <div>
          <a className="back" href={`#/historico/${id}`}>← Cancelar</a>
          <h1>Editar treino</h1>
        </div>
        <label className="field">Nome
          <input value={w.name} onChange={(e) => update((n) => { n.name = e.target.value; })} required maxLength={80} />
        </label>
        <div className="row">
          <label className="field grow">Início
            <input type="datetime-local" value={w.start} onChange={(e) => update((n) => { n.start = e.target.value; })} required />
          </label>
          <label className="field" style={{ width: 110 }}>Duração (min)
            <input type="number" min="1" max="1440" inputMode="numeric" value={w.minutes} onChange={(e) => update((n) => { n.minutes = e.target.value; })} required />
          </label>
        </div>
        <label className="field">Observações
          <textarea value={w.notes} onChange={(e) => update((n) => { n.notes = e.target.value; })} maxLength={1000} />
        </label>

        {w.exercises.map((x, xi) => (
          <section key={`${x.exercise_id}-${xi}`} className="card stack">
            <div className="row between">
              <h2 className="truncate grow">{x.name}</h2>
              <button type="button" className="icon-btn" aria-label={`Remover ${x.name}`} onClick={() => update((n) => { n.exercises.splice(xi, 1); })}><Icon name="fechar" /></button>
            </div>
            <table className="sets">
              <thead><tr><th style={{ width: 40 }}>Série</th><th>{isCardio(x) ? 'min' : getUnit()}</th><th>{isCardio(x) ? 'km' : 'Reps'}</th><th style={{ width: 46 }} /></tr></thead>
              <tbody>
                {x.sets.map((s, si) => (
                  <tr key={si}>
                    <td>
                      <button type="button" className={`set-no ${s.type}`} title={`${SET_TYPES[s.type].label} — toque para mudar o tipo`} aria-label={`Série ${si + 1}, tipo ${SET_TYPES[s.type].label}. Mudar tipo`}
                        onClick={() => update((n) => { n.exercises[xi].sets[si].type = TYPE_CYCLE[(TYPE_CYCLE.indexOf(s.type) + 1) % 4]; })}>
                        {SET_TYPES[s.type].short ?? x.sets.slice(0, si + 1).filter((t) => t.type !== 'warmup' && t.type !== 'drop').length}
                      </button>
                    </td>
                    {(isCardio(x) ? [['minutes', 'Minutos'], ['km', 'Quilômetros']] : [['weight', 'Carga'], ['reps', 'Repetições']]).map(([key, label]) => (
                      <td key={key}><input type="number" inputMode="decimal" step="any" min="0" value={s[key] ?? ''} aria-label={`${label} da série ${si + 1} de ${x.name}`}
                        onChange={(e) => update((n) => { n.exercises[xi].sets[si][key] = e.target.value; })} /></td>
                    ))}
                    <td><button type="button" className="icon-btn" aria-label={`Excluir série ${si + 1} de ${x.name}`} onClick={() => update((n) => { n.exercises[xi].sets.splice(si, 1); })}>−</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button type="button" className="btn sm block" onClick={() => update((n) => { n.exercises[xi].sets.push({ type: 'normal', weight: '', reps: '', done: true }); })}><Icon name="adicionar" size={16} />Adicionar série</button>
          </section>
        ))}
        <button type="button" className="btn block" onClick={() => setPicker(true)}><Icon name="adicionar" size={16} />Adicionar exercícios</button>

        {error && <p className="error" role="alert">{error}</p>}
        <div className="sticky-foot"><button className="btn primary block" disabled={busy}>{busy ? 'Salvando…' : 'Salvar alterações'}</button></div>
      </form>
      {picker && (
        <ExercisePicker
          onClose={() => setPicker(false)}
          onAdd={(list) => {
            setPicker(false);
            update((n) => list.forEach((e) => n.exercises.push({
              exercise_id: e.id, name: e.name, muscle_group: e.muscle_group, rest_seconds: 90, notes: '',
              sets: [{ type: 'normal', weight: '', reps: '', done: true }],
            })));
          }}
        />
      )}
    </>
  );
}
