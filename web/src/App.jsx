import { useEffect, useState } from 'react';
import { api, clearReadCache, setUser, syncNow, syncStatus } from './api.js';
import { supabase } from './supabase.js';
import Login, { Setup } from './pages/Login.jsx';
import Home from './pages/Home.jsx';
import { Routines, RoutineEditor } from './pages/Routines.jsx';
import Workout from './pages/Workout.jsx';
import { History, WorkoutDetail } from './pages/History.jsx';
import { Exercises, ExerciseDetail } from './pages/Exercises.jsx';
import Progress from './pages/Progress.jsx';
import Health from './pages/Health.jsx';
import EditWorkout from './pages/EditWorkout.jsx';
import Report from './pages/Report.jsx';
import Settings from './pages/Settings.jsx';
import { useMedReminders } from './reminders.js';

const ICONS = {
  home: <path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  routines: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  history: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  exercises: <path d="M3 9v6M6 6v12M18 6v12M21 9v6M6 12h12" />,
  progress: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  health: <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />,
};
const TABS = [
  ['', 'Início', 'home'],
  ['rotinas', 'Rotinas', 'routines'],
  ['historico', 'Histórico', 'history'],
  ['saude', 'Saúde', 'health'],
  ['progresso', 'Progresso', 'progress'],
];

const parse = () => window.location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);

export default function App() {
  const [route, setRoute] = useState(parse);
  const [active, setActive] = useState(null);
  const [userId, setUserId] = useState(undefined); // undefined = verificando sessão
  const [sync, setSync] = useState({ pending: 0, unsent: false });
  const [online, setOnline] = useState(navigator.onLine);

  useEffect(() => {
    if (!supabase) return undefined;
    // Dispara já com a sessão guardada no aparelho e a cada entrada/saída.
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const id = session?.user.id ?? null;
      setUser(id);
      setUserId(id);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const on = () => { setRoute(parse()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  // Sincroniza ao entrar, ao voltar a conexão, ao reabrir o app e a cada minuto enquanto houver pendências.
  useEffect(() => {
    if (!userId) return undefined;
    const refresh = () => setSync(syncStatus());
    const net = () => { setOnline(navigator.onLine); if (navigator.onLine) syncNow(); };
    const visible = () => { if (document.visibilityState === 'visible') syncNow(); };
    window.addEventListener('treinos:sync', refresh);
    window.addEventListener('online', net);
    window.addEventListener('offline', net);
    document.addEventListener('visibilitychange', visible);
    syncNow();
    const id = setInterval(() => { const s = syncStatus(); if (s.pending || s.unsent) syncNow(); }, 60000);
    return () => {
      window.removeEventListener('treinos:sync', refresh);
      window.removeEventListener('online', net);
      window.removeEventListener('offline', net);
      document.removeEventListener('visibilitychange', visible);
      clearInterval(id);
    };
  }, [userId]);

  useMedReminders(!!userId);

  const [page, arg, sub] = route;
  useEffect(() => {
    if (page === 'treino' || !userId) return;
    api('/workouts/active').then(setActive).catch(() => {});
  }, [page, arg, userId]);

  if (!supabase) return <Setup />;
  if (userId === undefined) return null;
  if (!userId) return <Login />;
  const logout = () => {
    const { pending, unsent } = syncStatus();
    if ((pending || unsent) && !window.confirm('Há treinos guardados só neste aparelho, ainda não enviados. Eles continuam aqui e sobem quando você entrar de novo com conexão. Sair mesmo assim?')) return;
    setActive(null);
    clearReadCache();
    supabase.auth.signOut({ scope: 'local' });
  };

  let view;
  if (page === 'treino') view = <Workout />;
  else if (page === 'rotinas') view = arg ? <RoutineEditor key={arg} id={arg === 'nova' ? null : arg} /> : <Routines />;
  else if (page === 'historico' && arg && sub === 'editar') view = <EditWorkout key={arg} id={arg} />;
  else if (page === 'historico') view = arg ? <WorkoutDetail key={arg} id={arg} /> : <History />;
  else if (page === 'saude') view = arg === 'relatorio' ? <Report /> : <Health />;
  else if (page === 'exercicios') view = arg ? <ExerciseDetail key={arg} id={arg} /> : <Exercises />;
  else if (page === 'progresso') view = <Progress />;
  else if (page === 'ajustes') view = <Settings onLogout={logout} />;
  else view = <Home />;

  const tab = page === 'exercicios' ? 'rotinas' : page === 'treino' || page === 'ajustes' ? '' : (page ?? '');
  return (
    <>
      <main className="app stack" id="app-main">
        {(!online || sync.pending > 0) && (
          <div className="card row between no-print" role="status" style={{ borderColor: 'var(--warn)' }}>
            <span className="small">
              {!online && <b>Sem internet. </b>}
              {sync.pending > 0 ? `${sync.pending} treino(s) guardado(s) no aparelho, aguardando envio.` : 'Você pode consultar os dados já carregados e registrar treinos.'}
            </span>
            {online && sync.pending > 0 && <button className="btn sm" onClick={() => syncNow()}>Enviar</button>}
          </div>
        )}
        {active && page !== 'treino' && (
          <a href="#/treino" className="card accent row between no-print">
            <span><b>Treino em andamento</b><br /><span className="small muted">{active.name}</span></span>
            <span className="btn primary sm">Continuar</span>
          </a>
        )}
        {view}
      </main>
      <nav className="nav" aria-label="Navegação principal">
        <div className="nav-inner">
          {TABS.map(([path, label, icon]) => (
            <a key={path} href={`#/${path}`} className={tab === path ? 'on' : ''} aria-current={tab === path ? 'page' : undefined}>
              <svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[icon]}</svg>
              {label}
            </a>
          ))}
        </div>
      </nav>
    </>
  );
}
