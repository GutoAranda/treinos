import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { dueReminders, hhmm } from '../data/plan.js';
import { workoutBlock } from '../data/today.js';
import { dateKey } from '../util.js';
import Icon from './Icon.jsx';

const STORE = 'treinos.lembretes';
const firedToday = (today) => { try { const s = JSON.parse(localStorage.getItem(STORE) ?? '{}'); return s.date === today ? new Set(s.keys) : new Set(); } catch { return new Set(); } };
const remember = (today, set) => { try { localStorage.setItem(STORE, JSON.stringify({ date: today, keys: [...set] })); } catch { /* sem armazenamento: o aviso pode repetir */ } };

/**
 * Lembretes da agenda do dia. Confere a cada meio minuto enquanto o app está aberto ou em segundo plano:
 * mostra uma notificação do sistema (se permitida) e um aviso dentro do app.
 */
export default function PlanReminders() {
  const [toast, setToast] = useState(null);
  useEffect(() => {
    let alive = true;
    const check = async () => {
      try {
        const [prefs, todos] = await Promise.all([api('/settings'), api('/todos')]);
        const today = dateKey(new Date());
        const now = new Date().getHours() * 60 + new Date().getMinutes();
        const byId = new Map(todos.filter((t) => !t.done).map((t) => [String(t.id), t]));
        const blocks = Object.entries(prefs.todo_plan ?? {}).filter(([id, p]) => p.date === today && byId.has(id)).map(([id, p]) => ({ ...p, key: `${id}@${p.start}`, text: byId.get(id).text }));
        // O treino de hoje também é um compromisso com lembrete.
        const [schedule, routines, workouts] = await Promise.all([api('/schedule'), api('/routines'), api('/workouts')]);
        const routine = routines.find((r) => r.id === schedule.find((x) => x.weekday === new Date().getDay())?.routine_id);
        const w = workoutBlock({ prefs, routine, today, trained: workouts.some((x) => dateKey(x.started_at) === today) });
        if (w) blocks.push({ ...w, key: `treino@${w.start}`, text: `Treino: ${w.text}` });
        const fired = firedToday(today);
        const due = dueReminders(blocks, now, fired);
        if (!due.length || !alive) return;
        due.forEach((b) => fired.add(b.key));
        remember(today, fired);
        for (const b of due) {
          const body = b.remind ? `Começa às ${hhmm(b.start)} (em ${Math.max(0, b.start - now)} min).` : `Agora, até ${hhmm(b.start + b.dur)}.`;
          if ('Notification' in window && Notification.permission === 'granted') {
            const reg = await navigator.serviceWorker?.getRegistration();
            if (reg) await reg.showNotification(b.text, { body, icon: './icon-192.png', tag: `agenda-${b.key}` }); else new Notification(b.text, { body });
          }
        }
        navigator.vibrate?.([120, 80, 120]);
        setToast(due.map((b) => `${hhmm(b.start)} · ${b.text}`).join('\n'));
      } catch { /* sem dados ainda: tenta de novo na próxima volta */ }
    };
    check();
    const t = setInterval(check, 30000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  if (!toast) return null;
  return (
    <div className="reminder-toast" role="alert">
      <span className="grow" style={{ whiteSpace: 'pre-line' }}><b>Lembrete</b>{'\n'}{toast}</span>
      <a className="btn sm" href="#/agenda" onClick={() => setToast(null)}>Ver agenda</a>
      <button className="icon-btn" onClick={() => setToast(null)} aria-label="Fechar lembrete"><Icon name="fechar" /></button>
    </div>
  );
}
