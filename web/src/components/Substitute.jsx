import { useMemo, useState } from 'react';
import { api, useLoad } from '../api.js';
import { imageUrl, norm, suggestSubstitutes, MUSCLE_NAMES } from '../library.js';
import { materialize } from './ExercisePicker.jsx';
import { ExerciseSheet } from './Library.jsx';
import Icon from './Icon.jsx';

const MECHANIC = { compound: 'composto', isolation: 'isolado' };

/**
 * Substituir um exercício no meio do treino (equipamento ocupado, dor, falta de aparelho).
 * Mostra os mais parecidos primeiro e deixa filtrar pelo equipamento que está livre.
 */
export default function Substitute({ exercise, lib, inWorkout, hasRoutine, onPick, onSearch, onClose, context = 'workout' }) {
  const { data: mine } = useLoad('/exercises');
  const { data: prefs } = useLoad('/settings');
  const [equipment, setEquipment] = useState('');
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const [preview, setPreview] = useState(null);
  const [alsoRoutine, setAlsoRoutine] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const entry = lib?.find(exercise.name) ?? null;

  const subs = useMemo(() => suggestSubstitutes(lib, entry, {
    done: new Map((mine ?? []).filter((e) => e.times_done > 0).map((e) => [lib?.find(e.name)?.key ?? norm(e.name), e.times_done])),
    exclude: new Set(inWorkout.map((n) => lib?.find(n)?.key ?? norm(n))),
    preferred: prefs?.substitutes?.[exercise.exercise_id] ?? [],
  }), [lib, entry, mine, prefs, inWorkout, exercise.exercise_id]);
  const kinds = [...new Set(subs.map((s) => s.entry.equipment))].sort((a, b) => a.localeCompare(b, 'pt'));
  // Busca direta por nome ou equipamento, na biblioteca toda: os parecidos continuam vindo primeiro.
  const words = norm(q).split(' ').filter(Boolean);
  const found = useMemo(() => {
    if (!words.length || !lib) return null;
    const skip = new Set(inWorkout.map((n) => lib.find(n)?.key ?? norm(n)));
    const rank = new Map(subs.map((x, i) => [x.entry.id, i]));
    return lib.items
      .filter((x) => !skip.has(x.key) && words.every((w) => `${x.key} ${norm(x.equipment)} ${norm(x.group)}`.includes(w)))
      .sort((a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999) || a.name.localeCompare(b.name, 'pt'))
      .map((x) => ({ entry: x, why: subs[rank.get(x.id)]?.why ?? [] }));
  }, [q, lib, subs, inWorkout]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = found ?? subs.filter((s) => !equipment || s.entry.equipment === equipment);

  const choose = async (sub) => {
    setBusy(true);
    try {
      // Usa o exercício da conta que já corresponde a esta ficha, ou cria um a partir dela.
      const existing = (mine ?? []).find((e) => lib.find(e.name)?.id === sub.id);
      const picked = existing ?? await materialize({ libOnly: true, name: sub.name, muscle_group: sub.group, equipment: sub.equipment, lib: sub });
      // Lembra a escolha: da próxima vez este substituto aparece primeiro.
      const current = await api('/settings');
      const list = [sub.id, ...(current.substitutes?.[exercise.exercise_id] ?? []).filter((id) => id !== sub.id)].slice(0, 5);
      await api('/settings', { method: 'PUT', body: { substitutes: { ...current.substitutes, [exercise.exercise_id]: list } } });
      await onPick(picked, { alsoRoutine });
    } catch (e) { setError(e.message); setBusy(false); }
  };

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Substituir ${exercise.name}`}>
        <div className="row between">
          <div>
            <h2>Substituir {exercise.name}</h2>
            {entry && <p className="muted small">Mesmo músculo principal: {MUSCLE_NAMES[entry.primary[0]]}. Os mais parecidos vêm primeiro.</p>}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar"><Icon name="fechar" /></button>
        </div>

        {preview ? (
          <>
            <div className="modal-body stack">
              <h2>{preview.name}</h2>
              <ExerciseSheet entry={preview} />
            </div>
            <div className="row">
              <button className="btn grow" onClick={() => setPreview(null)}>Voltar</button>
              <button className="btn primary grow" disabled={busy} onClick={() => choose(preview)}>Usar este</button>
            </div>
          </>
        ) : (
          <>
            <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setAll(false); }} placeholder="Buscar exercício ou equipamento" aria-label="Buscar exercício ou equipamento" />
            {!found && entry && kinds.length > 1 && (
              <div className="chips" role="radiogroup" aria-label="Equipamento livre">
                <button className={`chip${equipment === '' ? ' on' : ''}`} role="radio" aria-checked={equipment === ''} onClick={() => setEquipment('')}>Qualquer equipamento</button>
                {kinds.map((k) => <button key={k} className={`chip${equipment === k ? ' on' : ''}`} role="radio" aria-checked={equipment === k} onClick={() => setEquipment(k)}>{k}</button>)}
              </div>
            )}
            <div className="modal-body list">
              {!lib && <p className="muted center" style={{ padding: 20 }}>Carregando a biblioteca…</p>}
              {lib && !entry && !found && <p className="muted" style={{ padding: '12px 0' }}>Este exercício não tem ficha na biblioteca, então não consigo sugerir parecidos. Use a busca para escolher o substituto.</p>}
              {shown.slice(0, all ? 40 : 8).map(({ entry: s, why }) => (
                <div key={s.id} className="list-item">
                  {s.frames > 0 && <img className="thumb" src={imageUrl(s.id, 0)} alt="" loading="lazy" />}
                  <button className="grow" style={{ border: 0, background: 'none', textAlign: 'left', padding: 0 }} disabled={busy} onClick={() => choose(s)} aria-label={`Usar ${s.name}`}>
                    <span style={{ display: 'block' }}>{s.name}</span>
                    <span className="muted small">{[s.equipment, MECHANIC[s.mechanic], ...why.filter((w) => w !== 'outro equipamento')].filter(Boolean).join(' · ')}</span>
                  </button>
                  <button className="btn sm" onClick={() => setPreview(s)} aria-label={`Ver como fazer ${s.name}`}>Ver</button>
                </div>
              ))}
              {(entry || found) && shown.length === 0 && <p className="muted center" style={{ padding: 20 }}>{found ? 'Nada com esse nome ou equipamento na biblioteca.' : 'Nenhum substituto com esse equipamento.'}</p>}
              {shown.length > 8 && !all && <button className="btn ghost block" onClick={() => setAll(true)}>Ver mais {Math.min(shown.length, 40) - 8} opções</button>}
              <button className="btn ghost block" style={{ marginTop: 6 }} onClick={onSearch}>Buscar nos meus exercícios</button>
            </div>
            {error && <p className="error small" role="alert">{error}</p>}
            {hasRoutine && (
              <label className="row small"><input type="checkbox" checked={alsoRoutine} onChange={(e) => setAlsoRoutine(e.target.checked)} />
                <span>Trocar também na rotina<span className="muted" style={{ display: 'block' }}>Desmarcado, vale só para o treino de hoje.</span></span>
              </label>
            )}
          </>
        )}
      </div>
    </div>
  );
}
