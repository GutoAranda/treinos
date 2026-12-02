import { useEffect, useState } from 'react';
import { api, setUser, syncNow, syncStatus, wipeLocal } from './api.js';
import { supabase } from './supabase.js';
import Login, { Setup } from './pages/Login.jsx';
import Home from './pages/Home.jsx';
import { Routines, RoutineEditor, RoutineImport } from './pages/Routines.jsx';
import Workout from './pages/Workout.jsx';
import { History, WorkoutDetail } from './pages/History.jsx';
import { Exercises, ExerciseDetail, LibraryEntry } from './pages/Exercises.jsx';
import Progress from './pages/Progress.jsx';
import Health from './pages/Health.jsx';
import EditWorkout from './pages/EditWorkout.jsx';
import Report from './pages/Report.jsx';
import Week from './pages/Week.jsx';
import Agenda from './pages/Agenda.jsx';
import Todos from './pages/Todos.jsx';
import PlanReminders from './components/PlanReminders.jsx';
import Settings from './pages/Settings.jsx';
import { ConfirmHost, ask } from './components/Dialog.jsx';

const ICONS = {
  home: <path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  routines: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  history: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  exercises: <path d="M3 9v6M6 6v12M18 6v12M21 9v6M6 12h12" />,
  progress: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1" /></>,
  health: <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />,
};
const TABS = [
  ['', 'Hoje', 'home'],
  ['rotinas', 'Treino', 'exercises'],
  ['saude', 'Saúde', 'health'],
  ['progresso', 'Evolução', 'progress'],
];
// Abas internas de cada seção: aparecem no topo das telas de lista, não nas de detalhe.
const SECTIONS = {
  progresso: [['progresso', 'Progresso'], ['semana', 'Semana'], ['saude/relatorio', 'Relatório']],
  '': [['pendencias', 'Lista'], ['agenda', 'Agenda']],
};

const parse = () => window.location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);

export default function App() {
  const [route, setRoute] = useState(parse);
  const [active, setActive] = useState(null);
  const [userId, setUserId] = useState(undefined); // undefined = verificando sessão
  const [sync, setSync] = useState(syncStatus);
  const [online, setOnline] = useState(navigator.onLine);
  const [firstLoad, setFirstLoad] = useState(null); // null | 'loading' | 'failed'

  useEffect(() => {
    if (!supabase) return undefined;
    let current;
    // Dispara já com a sessão guardada no aparelho e a cada entrada/saída.
    const { data } = supabase.auth.onAuthStateChange(async (event, session) => {
      // Chegou pelo link de "esqueci a senha": leva direto ao formulário de nova senha.
      if (event === 'PASSWORD_RECOVERY') window.location.hash = '#/ajustes';
      const id = session?.user.id ?? null;
      if (id === current) return;
      current = id;
      if (!id) { await setUser(null); setUserId(null); return; }
      let status = await setUser(id);
      // Primeiro acesso neste aparelho: é preciso baixar os dados uma vez.
      if (!status.hydrated) {
        setFirstLoad('loading');
        status = await syncNow();
        if (!status.hydrated) { setFirstLoad('failed'); return; }
      }
      if (current !== id) return;
      setFirstLoad(null);
      setSync(status);
      setUserId(id);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const on = () => { setRoute(parse()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  // Sincroniza ao entrar, ao voltar a conexão, ao reabrir o app e de tempos em tempos.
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
    let ticks = 0;
    const id = setInterval(() => {
      ticks += 1;
      // A cada minuto se houver fila; a cada 5 minutos para buscar o que veio de outro aparelho.
      if (document.visibilityState === 'visible' && (syncStatus().pending || ticks % 5 === 0)) syncNow();
    }, 60000);
    return () => {
      window.removeEventListener('treinos:sync', refresh);
      window.removeEventListener('online', net);
      window.removeEventListener('offline', net);
      document.removeEventListener('visibilitychange', visible);
      clearInterval(id);
    };
  }, [userId]);

  const [page, arg, sub] = route;
  // Ajuste único dos treinos antigos (o que ficou sem fazer); a rota não faz nada da segunda vez em diante.
  useEffect(() => { if (userId && !firstLoad) api('/workouts/backfill-missed', { method: 'POST' }).then((r) => r?.updated && window.dispatchEvent(new Event('treinos:data'))).catch(() => {}); }, [userId, firstLoad]);
  useEffect(() => {
    if (page === 'treino' || !userId) return undefined;
    const load = () => api('/workouts/active').then(setActive).catch(() => {});
    load();
    window.addEventListener('treinos:data', load);
    return () => window.removeEventListener('treinos:data', load);
  }, [page, arg, userId]);

  if (!supabase) return <Setup />;
  if (firstLoad) {
    return (
      <main className="app" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', paddingBottom: 20 }}>
        <div className="card stack center" style={{ maxWidth: 360 }} role="status">
          <h2>{firstLoad === 'loading' ? 'Baixando seus dados…' : 'Sem conexão'}</h2>
          <p className="muted small">
            {firstLoad === 'loading' ? 'Só é necessário no primeiro acesso neste aparelho.' : 'O primeiro acesso neste aparelho precisa de internet para baixar seus dados. Depois disso, o app funciona offline.'}
          </p>
          {firstLoad === 'failed' && <button className="btn primary" onClick={() => window.location.reload()}>Tentar de novo</button>}
        </div>
      </main>
    );
  }
  if (userId === undefined) return null;
  if (!userId) return <Login />;
  const logout = async () => {
    const { pending } = await syncNow();
    if (pending && !await ask(`Há ${pending} alteração(ões) guardada(s) só neste aparelho, ainda não enviada(s). Se sair agora, elas serão PERDIDAS. Sair mesmo assim?`)) return;
    setActive(null);
    await wipeLocal();
    supabase.auth.signOut({ scope: 'local' });
  };

  let view;
  if (page === 'treino') view = <Workout />;
  else if (page === 'rotinas' && arg === 'importar') view = <RoutineImport code={sub} />;
  else if (page === 'rotinas') view = arg ? <RoutineEditor key={arg} id={arg === 'nova' ? null : arg} /> : <Routines />;
  else if (page === 'historico' && arg && sub === 'editar') view = <EditWorkout key={arg} id={arg} />;
  else if (page === 'historico') view = arg ? <WorkoutDetail key={arg} id={arg} /> : <History />;
  else if (page === 'saude') view = arg === 'relatorio' ? <Report /> : <Health tab={arg ?? ''} sub={sub ?? null} />;
  else if (page === 'exercicios') view = arg ? <ExerciseDetail key={arg} id={arg} /> : <Exercises />;
  else if (page === 'biblioteca' && arg) view = <LibraryEntry key={arg} id={decodeURIComponent(arg)} />;
  else if (page === 'progresso') view = <Progress />;
  else if (page === 'semana') view = <Week />;
  else if (page === 'agenda') view = <Agenda />;
  else if (page === 'pendencias') view = <Todos />;
  else if (page === 'ajustes') view = <Settings onLogout={logout} />;
  else view = <Home />;

  const report = page === 'saude' && arg === 'relatorio';
  const tab = ['rotinas', 'historico', 'exercicios', 'biblioteca'].includes(page) ? 'rotinas'
    : page === 'ajustes' ? null
      : ['progresso', 'semana'].includes(page) || report ? 'progresso'
        : ['agenda', 'pendencias'].includes(page) ? '' : (page ?? '');
  // As abas internas só aparecem nas telas de lista de cada seção.
  const here = report ? 'saude/relatorio' : page;
  const section = !arg || report ? (SECTIONS[tab ?? '_'] ?? []).some(([p]) => p === here) && SECTIONS[tab] : null;
  // Telas de registro e edição ficam em coluna estreita; as demais usam a largura toda.
  const narrow = page === 'treino' || (page === 'rotinas' && arg) || (page === 'historico' && arg);
  const syncLabel = sync.blocked ? 'Banco desatualizado' : sync.errors.length ? 'Falha no envio' : !online ? 'Sem internet' : sync.pending ? `Enviando ${sync.pending}…` : 'Sincronizado';
  return (
    <div className={`shell${page === 'treino' ? ' focus' : ''}`}>
      <ConfirmHost />
      <PlanReminders />
      <main className={`app stack${narrow ? '' : ' wide'}`} id="app-main">
        {sync.blocked === 'schema' && (
          <div className="banner danger no-print" role="alert">
            <b>O banco de dados precisa de uma atualização.</b> Seus registros estão seguros no aparelho, mas só serão enviados depois que o arquivo de atualização mais recente da pasta <code>supabase/</code> for executado no SQL Editor.
          </div>
        )}
        {!sync.blocked && (!online || sync.errors.length > 0) && (
          <a className="banner no-print" role="status" href="#/ajustes">
            {sync.errors.length > 0
              ? `${sync.errors.length} alteração(ões) não puderam ser enviadas. Toque para ver.`
              : <><b>Sem internet.</b> Tudo continua funcionando{sync.pending ? `; ${sync.pending} alteração(ões) serão enviadas quando a conexão voltar` : ''}.</>}
          </a>
        )}
        {active && page !== 'treino' && page && (
          <a href="#/treino" className="card accent row between no-print">
            <span><b>Treino em andamento</b><br /><span className="small muted">{active.name}</span></span>
            <span className="btn primary sm">Continuar</span>
          </a>
        )}
        {section && (
          <nav className="seg section-tabs no-print" aria-label="Seções">
            {section.map(([p, label]) => <a key={p} href={`#/${p}`} className={here === p ? 'on' : ''} aria-current={here === p ? 'page' : undefined}>{label}</a>)}
          </nav>
        )}
        {view}
      </main>
      <nav className="nav" aria-label="Navegação principal">
        <div className="brand" aria-hidden="true">
          <svg viewBox="0 0 64 64"><rect width="64" height="64" rx="18" fill="var(--accent)" /><g fill="var(--accent-ink)"><rect x="10" y="24" width="6" height="16" rx="2" /><rect x="18" y="18" width="6" height="28" rx="2" /><rect x="24" y="29" width="16" height="6" /><rect x="40" y="18" width="6" height="28" rx="2" /><rect x="48" y="24" width="6" height="16" rx="2" /></g></svg>
          Treinos
        </div>
        <div className="nav-inner">
          {TABS.map(([path, label, icon]) => (
            <a key={path} href={`#/${path}`} className={tab === path ? 'on' : ''} aria-current={tab === path ? 'page' : undefined}>
              <span className="pill"><svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[icon]}</svg></span>
              {label}
            </a>
          ))}
        </div>
        <div className="nav-foot">
          <span className="sync" role="status">{syncLabel}</span>
          <a href="#/ajustes" className={page === 'ajustes' ? 'on' : ''}>
            <span className="pill"><svg viewBox="0 0 24 24" aria-hidden="true">{ICONS.settings}</svg></span>
            Ajustes
          </a>
        </div>
      </nav>
    </div>
  );
}
