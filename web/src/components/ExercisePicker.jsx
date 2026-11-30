import { useMemo, useState } from 'react';
import { api, useLoad } from '../api.js';

export function useExerciseFilter(exercises, initialGroup = '') {
  const [q, setQ] = useState('');
  const [group, setGroup] = useState(initialGroup);
  const groups = useMemo(() => [...new Set((exercises ?? []).map((e) => e.muscle_group))].sort((a, b) => a.localeCompare(b, 'pt')), [exercises]);
  const filtered = useMemo(() => {
    const norm = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const needle = norm(q.trim());
    return (exercises ?? []).filter((e) => (!group || e.muscle_group === group) && (!needle || norm(e.name).includes(needle)));
  }, [exercises, q, group]);
  return { q, setQ, group, setGroup, groups, filtered };
}

export function ExerciseFilters({ f }) {
  return (
    <>
      <input type="search" placeholder="Buscar exercício" value={f.q} onChange={(e) => f.setQ(e.target.value)} aria-label="Buscar exercício" />
      <div className="chips">
        <button className={`chip${f.group === '' ? ' on' : ''}`} onClick={() => f.setGroup('')}>Todos</button>
        {f.groups.map((g) => (
          <button key={g} className={`chip${f.group === g ? ' on' : ''}`} onClick={() => f.setGroup(g)}>{g}</button>
        ))}
      </div>
    </>
  );
}

export function ExerciseForm({ initial, onSaved, onCancel }) {
  const { data: meta } = useLoad('/meta');
  const [form, setForm] = useState(initial ?? { name: '', muscle_group: 'Peito', equipment: 'Barra' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    try {
      const saved = await api(initial?.id ? `/exercises/${initial.id}` : '/exercises', { method: initial?.id ? 'PUT' : 'POST', body: form });
      onSaved(saved);
    } catch (err) { setError(err.message); }
  };
  return (
    <form className="card stack" onSubmit={submit}>
      <label className="field">Nome<input value={form.name} onChange={set('name')} autoFocus required maxLength={80} /></label>
      <div className="row">
        <label className="field grow">Grupo muscular
          <select value={form.muscle_group} onChange={set('muscle_group')}>{(meta?.muscle_groups ?? [form.muscle_group]).map((g) => <option key={g}>{g}</option>)}</select>
        </label>
        <label className="field grow">Equipamento
          <select value={form.equipment} onChange={set('equipment')}>{(meta?.equipment ?? [form.equipment]).map((g) => <option key={g}>{g}</option>)}</select>
        </label>
      </div>
      {error && <p className="error small">{error}</p>}
      <div className="row">
        <button type="button" className="btn grow" onClick={onCancel}>Cancelar</button>
        <button className="btn primary grow">Salvar</button>
      </div>
    </form>
  );
}

/** Modal de seleção múltipla de exercícios. onAdd recebe a lista escolhida. */
export default function ExercisePicker({ onAdd, onClose, single = false, group = '', title = 'Adicionar exercícios' }) {
  const { data: exercises, reload } = useLoad('/exercises');
  const f = useExerciseFilter(exercises, group);
  const [picked, setPicked] = useState([]);
  const [creating, setCreating] = useState(false);
  // No modo de escolha única (trocar exercício), tocar já conclui.
  const toggle = (e) => (single ? onAdd([e]) : setPicked((p) => (p.some((x) => x.id === e.id) ? p.filter((x) => x.id !== e.id) : [...p, e])));

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="row between">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar">✕</button>
        </div>
        {creating ? (
          <ExerciseForm
            initial={{ name: f.q, muscle_group: f.group || 'Peito', equipment: 'Barra' }}
            onCancel={() => setCreating(false)}
            onSaved={(e) => { setCreating(false); setPicked((p) => [...p, e]); f.setQ(''); reload(); }}
          />
        ) : (
          <>
            <ExerciseFilters f={f} />
            <div className="modal-body list">
              {f.filtered.map((e) => {
                const on = picked.some((x) => x.id === e.id);
                return (
                  <button key={e.id} className="list-item" onClick={() => toggle(e)} aria-pressed={on}>
                    <span className={`check${on ? ' on' : ''}`}>{on ? '✓' : ''}</span>
                    <span className="grow">
                      <span className="truncate" style={{ display: 'block' }}>{e.name}</span>
                      <span className="muted small">{e.muscle_group} · {e.equipment}</span>
                    </span>
                  </button>
                );
              })}
              {exercises && f.filtered.length === 0 && <p className="muted center" style={{ padding: 20 }}>Nenhum exercício encontrado.</p>}
              <button className="btn ghost block" style={{ marginTop: 10 }} onClick={() => setCreating(true)}>+ Criar exercício personalizado</button>
            </div>
            {!single && <button className="btn primary block" disabled={!picked.length} onClick={() => onAdd(picked)}>
              {picked.length ? `Adicionar ${picked.length} exercício${picked.length > 1 ? 's' : ''}` : 'Selecione exercícios'}
            </button>}
          </>
        )}
      </div>
    </div>
  );
}
