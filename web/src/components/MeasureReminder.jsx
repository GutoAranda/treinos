import { useEffect, useState } from 'react';
import { api, useLoad } from '../api.js';
import { listPhotos } from '../photos.js';
import { addDays, dateKey } from '../util.js';

const daysSince = (date) => (date ? Math.floor((new Date(`${dateKey(new Date())}T12:00`) - new Date(`${date}T12:00`)) / 86400000) : null);
const ago = (n) => (n == null ? 'nunca' : n === 0 ? 'hoje' : n === 1 ? 'ontem' : `há ${n} dias`);

/** Há quanto tempo foram a última medida e a última foto, e se já passou do intervalo escolhido. */
export function useMeasureStatus() {
  const { data: prefs, reload } = useLoad('/settings');
  const { data: measures } = useLoad('/measurements');
  const [photos, setPhotos] = useState(null);
  useEffect(() => { listPhotos().then(setPhotos).catch(() => setPhotos([])); }, [measures]);
  const every = prefs?.measure_every ?? 14;
  const measure = daysSince(measures?.at(-1)?.date);
  const photo = daysSince(photos?.[0]?.date);
  const ready = !!prefs && !!measures && !!photos;
  const snoozed = prefs?.measure_snooze && prefs.measure_snooze >= dateKey(new Date());
  const lateMeasure = measure == null || measure >= every;
  const latePhoto = photo == null || photo >= every;
  return { ready, every, measure, photo, lateMeasure, latePhoto, due: ready && every > 0 && !snoozed && (lateMeasure || latePhoto), reload };
}

/** Aviso na tela inicial: hora de registrar medidas e tirar as fotos de progresso. */
export default function MeasureReminder() {
  const st = useMeasureStatus();
  if (!st.due) return null;
  const what = st.lateMeasure && st.latePhoto ? 'registrar medidas e tirar as fotos' : st.lateMeasure ? 'registrar suas medidas' : 'tirar as fotos de progresso';
  const snooze = async () => { await api('/settings', { method: 'PUT', body: { measure_snooze: dateKey(addDays(new Date(), 2)) } }); st.reload(); };
  return (
    <section className="card stack tight" aria-label="Lembrete de medidas e fotos">
      <b>Hora de {what}</b>
      <p className="muted small">Última medida: {ago(st.measure)}. Última foto: {ago(st.photo)}. Mesmo horário e mesmas condições deixam a comparação mais justa.</p>
      <div className="row wrap">
        <a className="btn sm primary" href="#/saude/medidas">Registrar agora</a>
        <button className="btn sm" onClick={snooze}>Lembrar em 3 dias</button>
      </div>
    </section>
  );
}

/** Escolha do intervalo, na aba Medidas. */
export function MeasureReminderSetting() {
  const st = useMeasureStatus();
  if (!st.ready) return null;
  const save = async (e) => { await api('/settings', { method: 'PUT', body: { measure_every: Number(e.target.value), measure_snooze: null } }); st.reload(); window.dispatchEvent(new Event('treinos:data')); };
  return (
    <label className="field">Lembrar de medidas e fotos
      <select value={st.every} onChange={save}>
        <option value={0}>Não lembrar</option>
        <option value={7}>Toda semana</option>
        <option value={14}>A cada 2 semanas</option>
        <option value={30}>Todo mês</option>
      </select>
      <span className="muted small">{st.every > 0 ? 'O lembrete aparece na tela inicial quando passar esse tempo desde a última medida ou a última foto.' : 'Sem lembrete.'}</span>
    </label>
  );
}
