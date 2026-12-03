import { useEffect, useState } from 'react';
import { addPhoto, getPhoto, listPhotos, removePhoto } from '../photos.js';
import { dateKey } from '../util.js';
import { ask } from './Dialog.jsx';
import Icon from './Icon.jsx';

const br = (date) => new Date(`${date}T12:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: '2-digit' });

export function Thumb({ id, alt, onClick, selected }) {
  const [src, setSrc] = useState(null);
  useEffect(() => { let alive = true; getPhoto(id).then((d) => alive && setSrc(d)); return () => { alive = false; }; }, [id]);
  const inner = src ? <img src={src} alt={onClick ? '' : alt} loading="lazy" /> : <span className="skeleton" />;
  // Sem ação, é só a imagem (pode ficar dentro de outro botão).
  if (!onClick) return <span className="photo">{inner}</span>;
  return <button type="button" className={`photo${selected ? ' on' : ''}`} onClick={onClick} aria-pressed={selected} aria-label={alt}>{inner}</button>;
}

/** Fotos de progresso: guardar por data e comparar duas lado a lado. Ficam só neste aparelho. */
export default function Photos() {
  const [list, setList] = useState(null);
  const [picked, setPicked] = useState([]);
  const [date, setDate] = useState(dateKey(new Date()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = () => listPhotos().then(setList).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  const add = async (e) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = '';
    if (!files.length) return;
    setBusy(true); setError('');
    try { for (const f of files) await addPhoto(f, date); await load(); } catch (x) { setError('Não foi possível guardar a foto neste aparelho.'); }
    setBusy(false);
  };
  const toggle = (id) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id].slice(-2)));
  const remove = async () => {
    if (!await ask(picked.length > 1 ? 'Excluir as fotos selecionadas?' : 'Excluir a foto selecionada?')) return;
    for (const id of picked) await removePhoto(id);
    setPicked([]); load();
  };
  const pair = picked.map((id) => list?.find((p) => p.id === id)).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));
  return (
    <section className="card stack" aria-label="Fotos de progresso">
      <div className="card-title"><h2>Fotos de progresso</h2>{list?.length > 0 && <span className="tag tabnum">{list.length}</span>}</div>
      <p className="muted small">Ficam guardadas só neste aparelho: não vão para o servidor nem entram no backup. Toque em duas fotos para comparar.</p>
      <div className="row wrap" style={{ alignItems: 'flex-end' }}>
        <label className="field" style={{ width: 170 }}>Data da foto<input type="date" value={date} max={dateKey(new Date())} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
        <label className={`btn primary${busy ? ' busy' : ''}`} style={{ cursor: 'pointer' }}>
          {busy ? 'Guardando…' : <><Icon name="adicionar" size={16} />Adicionar foto</>}
          <input type="file" accept="image/*" multiple hidden onChange={add} disabled={busy} aria-label="Escolher foto" />
        </label>
      </div>
      {error && <p className="error small" role="alert">{error}</p>}
      {pair.length === 2 && (
        <div className="photo-compare">
          {pair.map((p) => <figure key={p.id}><Thumb id={p.id} alt={`Foto de ${br(p.date)}`} /><figcaption>{br(p.date)}</figcaption></figure>)}
        </div>
      )}
      {list?.length === 0 && <p className="empty">Nenhuma foto ainda. Mesma luz, mesma distância e mesma pose facilitam a comparação.</p>}
      <div className="photo-grid">
        {(list ?? []).map((p) => (
          <figure key={p.id}>
            <Thumb id={p.id} alt={`Foto de ${br(p.date)}${picked.includes(p.id) ? ', selecionada' : ''}`} selected={picked.includes(p.id)} onClick={() => toggle(p.id)} />
            <figcaption>{br(p.date)}</figcaption>
          </figure>
        ))}
      </div>
      {picked.length > 0 && <div className="row"><button className="btn sm" onClick={() => setPicked([])}>Limpar seleção</button><button className="btn sm ghost danger" onClick={remove}>Excluir {picked.length > 1 ? 'selecionadas' : 'selecionada'}</button></div>}
    </section>
  );
}
