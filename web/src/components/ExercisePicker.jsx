import { useMemo, useState } from 'react';
import { api, useLoad } from '../api.js';
import { imageUrl, norm, useLibrary } from '../library.js';
import Icon from './Icon.jsx';

const MAX_SHOWN = 80;

/**
 * Catálogo: os exercícios da conta (com a ficha da biblioteca, quando há) seguidos das fichas
 * da biblioteca que ainda não foram usadas (libOnly). Estas viram exercício da conta ao serem escolhidas.
 */
export function useCatalog(exercises) {
  const lib = useLibrary();
  return useMemo(() => {
    const mine = (exercises ?? []).map((e) => ({ ...e, lib: lib?.find(e.name) ?? null }));
    if (!lib) return mine;
    const used = new Set(mine.map((e) => e.lib?.id).filter(Boolean));
    const names = new Set(mine.map((e) => norm(e.name)));
    const rest = lib.items.filter((x) => !used.has(x.id) && !names.has(x.key))
      .map((x) => ({ id: `lib:${x.id}`, name: x.name, muscle_group: x.group, equipment: x.equipment, lib: x, libOnly: true }));
    return [...mine, ...rest];
  }, [exercises, lib]);
}

/** Transforma uma ficha da biblioteca em exercício da conta (ou devolve o que já existe com esse nome). */
export async function materialize(e) {
  if (!e.libOnly) return e;
  try {
    return { ...(await api('/exercises', { method: 'POST', body: { name: e.name, muscle_group: e.muscle_group, equipment: e.equipment } })), lib: e.lib };
  } catch (err) {
    if (err.status !== 409) throw err;
    return { ...(await api('/exercises')).find((x) => norm(x.name) === norm(e.name)), lib: e.lib };
  }
}

export function useExerciseFilter(exercises, initialGroup = '') {
  const [q, setQ] = useState('');
  const [group, setGroup] = useState(initialGroup);
  const groups = useMemo(() => [...new Set((exercises ?? []).map((e) => e.muscle_group))].sort((a, b) => a.localeCompare(b, 'pt')), [exercises]);
  const all = useMemo(() => {
    const words = norm(q).split(' ').filter(Boolean);
    // Busca pelo nome em português e pelo nome original em inglês; todas as palavras precisam aparecer.
    return (exercises ?? []).filter((e) => (!group || e.muscle_group === group)
      && words.every((w) => norm(e.name).includes(w) || (e.lib?.keyEn ?? '').includes(w)));
  }, [exercises, q, group]);
  return { q, setQ, group, setGroup, groups, filtered: all.slice(0, MAX_SHOWN), total: all.length };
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

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/**
 * Modal de seleção múltipla de exercícios. onAdd recebe a lista escolhida.
 * `leftovers` (opcional): o que ficou sem fazer em outros treinos da semana, oferecido no topo para repescar.
 */
export default function ExercisePicker({ onAdd, onClose, single = false, group = '', title = 'Adicionar exercícios', leftovers = [] }) {
  const { data: exercises, reload } = useLoad('/exercises');
  const catalog = useCatalog(exercises);
  const f = useExerciseFilter(catalog, group);
  const [picked, setPicked] = useState([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  // Fichas da biblioteca só viram exercício da conta ao confirmar. No modo de escolha única, tocar já conclui.
  const finish = async (list) => {
    try { onAdd(await Promise.all(list.map(materialize))); } catch (e) { setError(e.message); }
  };
  const behind = !f.q && f.group === group ? leftovers.map((l) => ({ l, e: (catalog ?? []).find((x) => !x.libOnly && x.id === l.exercise_id) })).filter((x) => x.e) : [];
  const row = (e, sub, key = e.id) => {
    const on = picked.some((x) => x.id === e.id);
    return (
      <button key={key} className="list-item" onClick={() => toggle(e)} aria-pressed={on}>
        <span className={`check${on ? ' on' : ''}`}>{on ? '✓' : ''}</span>
        {e.lib?.frames > 0 && <img className="thumb" src={imageUrl(e.lib.id, 0)} alt="" loading="lazy" />}
        <span className="grow">
          <span className="truncate" style={{ display: 'block' }}>{e.name}</span>
          <span className="muted small">{sub}</span>
        </span>
      </button>
    );
  };
  const toggle = (e) => (single ? finish([e]) : setPicked((p) => (p.some((x) => x.id === e.id) ? p.filter((x) => x.id !== e.id) : [...p, e])));

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="row between">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar"><Icon name="fechar" /></button>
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
              {behind.length > 0 && (
                <section className="behind" aria-label="Ficou para trás">
                  <h3>Ficou para trás nesta semana</h3>
                  {behind.map(({ l, e }) => row(e, `${l.from.split(/\s*[·—–]\s*/)[0]}, ${DIAS[new Date(`${l.date}T12:00:00`).getDay()]} · ${l.sets === 1 ? 'faltou 1 série' : `faltaram ${l.sets} séries`}`, `b${e.id}`))}
                  <h3>Todos os exercícios</h3>
                </section>
              )}
              {f.filtered.map((e) => row(e, `${e.muscle_group} · ${e.equipment}`))}
              {f.total > f.filtered.length && <p className="muted small center" style={{ padding: 10 }}>Mostrando {f.filtered.length} de {f.total}. Use a busca para encontrar o que procura.</p>}
              {error && <p className="error small" role="alert">{error}</p>}
              {exercises && f.filtered.length === 0 && <p className="muted center" style={{ padding: 20 }}>Nenhum exercício encontrado.</p>}
              <button className="btn ghost block" style={{ marginTop: 10 }} onClick={() => setCreating(true)}><Icon name="adicionar" size={16} />Criar exercício personalizado</button>
            </div>
            {!single && <button className="btn primary block" disabled={!picked.length} onClick={() => finish(picked)}>
              {picked.length ? `Adicionar ${picked.length} exercício${picked.length > 1 ? 's' : ''}` : 'Selecione exercícios'}
            </button>}
          </>
        )}
      </div>
    </div>
  );
}
