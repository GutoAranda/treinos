// Avisos de medicação enquanto o app está aberto. Para avisos com o app fechado,
// a aba Saúde gera um arquivo de calendário (.ics).
import { useEffect } from 'react';
import { api } from './api.js';
import { dateKey } from './util.js';

const KEY = 'treinos.notify';
export const notifyEnabled = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
export const setNotifyEnabled = (on) => { try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* indisponível */ } };

async function show(title, body) {
  const options = { body, tag: `med-${body}`, icon: './icon-192.png' };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) { await reg.showNotification(title, options); return; }
  } catch { /* cai para a notificação simples */ }
  new Notification(title, options); // eslint-disable-line no-new
}

/** Confere a cada meio minuto se chegou o horário de alguma dose ainda não marcada. */
export function useMedReminders(active) {
  useEffect(() => {
    if (!active) return undefined;
    const notified = new Set();
    let meds = null;
    let loadedAt = 0; // a lista de medicações é relida no máximo a cada 10 minutos
    const tick = async () => {
      if (!notifyEnabled() || !('Notification' in window) || Notification.permission !== 'granted') return;
      const now = new Date();
      const hhmm = now.toTimeString().slice(0, 5);
      const today = dateKey(now);
      try {
        if (!meds || Date.now() - loadedAt > 600000) { meds = await api('/medications'); loadedAt = Date.now(); }
        const due = meds.filter((m) => m.active && !m.as_needed && m.times.includes(hhmm) && !notified.has(`${today}|${m.id}|${hhmm}`));
        if (!due.length) return;
        const logs = await api(`/medication-logs?since=${today}`);
        for (const m of due) {
          notified.add(`${today}|${m.id}|${hhmm}`);
          if (!logs.some((l) => l.medication_id === m.id && l.date === today && l.slot === hhmm)) await show('Hora da medicação', `${m.name}${m.dose ? ` · ${m.dose}` : ''}`);
        }
      } catch { /* sem rede ou sem permissão: tenta de novo no próximo ciclo */ }
    };
    const id = setInterval(tick, 30000);
    return () => clearInterval(id);
  }, [active]);
}
