import { useEffect, useRef, useState } from 'react';
import { api, dropOtherCopies, relerAparelho, retratoSaida, setUser, syncNow, syncStatus, wipeAccount } from './api.js';
import { carregarCustos, custosNaFila, enviarFilaDeCustos, relerCustos } from './real.js';
import { irmaos } from './irmaos.js';
import { ligarAtalhos } from './atalho.js';
import { aoSair, aoVivo } from './aovivo.js';
import { enviarTudo, sondaDoReal } from './real.js';
import { ficaGuardado, enxugarVizinhos, filaNosVizinhos, sessaoGuardada } from './vizinhos.js';
import { supabase } from './supabase.js';
import { Mark } from './components/Brand.jsx';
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
import { ConfirmHost, Leaving, ask, askFicar } from './components/Dialog.jsx';

// Ícones do estilo de linha arredondada (traço fino, pontas arredondadas).
const ICONS = {
  hoje: <><path d="M3 18h18" /><path d="M7 18a5 5 0 0 1 10 0" /><path d="M12 7v2.5M5.8 10.8l1.6 1.6M18.2 10.8l-1.6 1.6" /></>,
  treino: <><rect x="4.5" y="7" width="3.5" height="10" rx="1.2" /><rect x="16" y="7" width="3.5" height="10" rx="1.2" /><path d="M2.5 10v4M21.5 10v4M8 12h8" /></>,
  mente: <><path d="M14.5 20v-3h2a1.6 1.6 0 0 0 1.6-1.6v-2.3l1.5-.6-1.6-3C17.4 6.3 15.1 4 12 4 8.1 4 5 7 5 10.8c0 2.3 1.1 4 2.6 5.1V20" /><path d="M8.6 11.2q1.4-1.6 2.8 0t2.8 0" /></>,
  rotina: <><rect x="4" y="5" width="16" height="15" rx="2.5" /><path d="M4 9.5h16M8.5 3v4M15.5 3v4M9 14.5l2 2 4-4" /></>,
  // Apps irmãos (atalhos): moeda para o Real, fruta para o Manga.
  real: <><circle cx="12" cy="12" r="8.5" /><path d="M9.5 16.5v-9h3a2.6 2.6 0 0 1 0 5.2h-3M12.4 12.7l2.6 3.8" /></>,
  manga: <><path d="M12 6.5c4.4 0 7.5 3 7.5 6.9 0 3.6-3 6.1-6.6 6.1-4.4 0-8.4-3-8.4-7.4 0-3.3 3-5.6 7.5-5.6Z" /><path d="M12 6.5c.2-1.6 1.3-2.8 3.2-3.2" /></>,
  settings: <><path d="M4 7h8.5M16.5 7H20M4 17h3.5M11.5 17H20" /><circle cx="14.5" cy="7" r="2" /><circle cx="9.5" cy="17" r="2" /></>,
};
// As quatro abas são os pilares do app: o dia, o corpo, a mente e a rotina.
const TABS = [
  ['', 'Hoje', 'hoje'],
  ['rotinas', 'Treino', 'treino'],
  ['saude', 'Saúde', 'mente'],
  ['agenda', 'Rotina', 'rotina'],
];
// Abas internas de cada seção: aparecem no topo das telas de lista, não nas de detalhe.
const SECTIONS = {
  rotinas: [['rotinas', 'Rotinas'], ['progresso', 'Progresso'], ['saude/medidas', 'Corpo']],
  saude: [['saude', 'Diário'], ['saude/sono', 'Sono'], ['saude/medicacoes', 'Medicações'], ['saude/relatorio', 'Relatório']],
  agenda: [['agenda', 'Agenda'], ['pendencias', 'Tarefas'], ['saude/habitos', 'Hábitos'], ['semana', 'Semana']],
};

// Atalhos para os outros dois apps do mesmo endereço. A pasta de cada um vem da configuração de build
// (web/.env); enquanto estiver vazia, a lista é vazia e a navegação fica exatamente como sempre foi.
const APPS = irmaos(import.meta.env);

const parse = () => window.location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
// Trecho do endereço que não é um %XX válido (#/biblioteca/%) fica como veio: decodeURIComponent lança erro, e sem
// isto a tela inteira saía do ar (em branco).
const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

export default function App() {
  const [route, setRoute] = useState(parse);
  const [active, setActive] = useState(null);
  const [userId, setUserId] = useState(undefined); // undefined = verificando sessão
  const [sync, setSync] = useState(syncStatus);
  const [online, setOnline] = useState(navigator.onLine);
  const [firstLoad, setFirstLoad] = useState(null); // null | 'loading' | 'failed'
  const [leaving, setLeaving] = useState(false); // o botão Sair está encerrando a sessão
  const [indo, setIndo] = useState(false); // o atalho para o Real está enviando o que falta
  const leavingBusy = useRef(false); // um toque em Sair por vez
  const aceitos = useRef(null); // o retrato da fila no aviso que a pessoa leu: a saída só apaga isso (LEO-17)
  const leavingId = useRef(null); // a conta que saiu pelo botão (a pessoa já foi avisada do que se perde)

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
      // Sem sessão (abriu deslogado, ou saíram pelo Real ou pelo Manga): réplica sem nada por enviar não fica no aparelho.
      // A própria cópia primeiro, depois a do Real e a do Manga (vizinhos.js), que não seguram a tela de entrada.
      if (!id) {
        const byButton = leavingId.current;
        await setUser(null); await wipeAccount(byButton, aceitos.current); await dropOtherCopies(null); enxugarVizinhos('aranda');
        if (current === null) { setActive(null); setFirstLoad(null); setUserId(null); }
        return;
      }
      let status = await setUser(id);
      dropOtherCopies(id); // outra conta entrou: a réplica da anterior sai, se não deve nada
      // Primeiro acesso neste aparelho: é preciso baixar os dados uma vez.
      if (!status.hydrated) {
        setFirstLoad('loading');
        status = await syncNow();
        if (current !== id) return; // saiu da conta enquanto baixava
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
    const on = () => { setRoute(parse()); window.scrollTo(0, 0); document.getElementById('app-main')?.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  // Atalho para o Real: o custo e a tarefa seguem antes de a página mudar (SB-3, atalho.js). Sem isso o Real abria com o número velho.
  useEffect(() => {
    if (!userId) return undefined;
    return ligarAtalhos({
      pastas: () => APPS.filter((a) => a.id === 'real').map((a) => a.href),
      falta: () => syncStatus().pending + custosNaFila() > 0,
      enviar: enviarTudo,
      espera: setIndo,
      perguntar: () => !custosNaFila() || askFicar({ titulo: 'Abrir o Real agora?', textos: ['O custo que você pôs ainda não foi para a conta. O Real pode abrir sem ele.', 'Ele fica guardado aqui e segue quando a internet voltar.'], ir: 'Abrir o Real' }),
    });
  }, [userId]);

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
    // Custos planejados no Real: junto com a sincronização, e em silêncio se não der. Sem rede também roda: é quando
    // a fila de custos guardada no aparelho volta para a tela. Depois de cada sincronização, a fila tenta seguir.
    const costs = () => { if (document.visibilityState === 'visible') carregarCustos(userId); };
    window.addEventListener('treinos:sync', enviarFilaDeCustos);
    window.addEventListener('online', costs);
    document.addEventListener('visibilitychange', costs);
    costs();
    // Sem tocar em nada (aovivo.js): o que muda no Real ou em outro aparelho aparece aqui em segundos; o que mudou aqui segue já ao sair.
    let tarefas; // só busca tudo quando foram as tarefas que mudaram; custo mudado no Real pede só os custos
    const vivo = aoVivo({
      sonda: async () => { const s = await sondaDoReal(userId); return s && JSON.stringify(s); },
      buscar: async () => { const s = await sondaDoReal(userId); if (!s) throw new Error('sem resposta'); if (s.tarefas !== tarefas) { await syncNow(); tarefas = s.tarefas; } await carregarCustos(userId); },
    });
    const naoSai = aoSair(() => { if (syncStatus().pending + custosNaFila() > 0) enviarTudo(); });
    window.addEventListener('treinos:enviado', vivo.avisar);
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
      clearInterval(id); vivo.parar(); naoSai();
      window.removeEventListener('treinos:enviado', vivo.avisar);
      window.removeEventListener('treinos:sync', enviarFilaDeCustos);
      window.removeEventListener('online', costs);
      document.removeEventListener('visibilitychange', costs);
    };
  }, [userId]);

  useEffect(() => { if (!userId) carregarCustos(null); }, [userId]); // saiu: os custos saem da memória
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

  // A tela de abertura sai quando o app sabe o que mostrar (login, primeiro download ou o app em si).
  const decided = !supabase || firstLoad || userId !== undefined;
  useEffect(() => { if (decided) requestAnimationFrame(() => window.__hideSplash?.()); }, [decided]);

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
    if (leavingBusy.current) return;
    leavingBusy.current = true; setLeaving(true);
    let failed = false;
    try { failed = await leave(); } finally { leavingBusy.current = false; setLeaving(false); }
    if (failed && await ask('Não foi possível sair agora. Nada foi apagado deste aparelho.', { ok: 'Tentar de novo', cancel: 'Fechar', danger: false })) logout();
  };
  /** Envia o que der, avisa do que falta e encerra a sessão. Devolve true só se a sessão não saiu. */
  const leave = async () => {
    const askOver = async (q) => { setLeaving(false); const yes = await askFicar(q); setLeaving(yes); return yes; };
    // Custo de tarefa ainda na fila para o Real também é alteração só deste aparelho: tenta enviar e conta no aviso.
    // A fila é a mesma para todas as abas do Aranda: a conta inclui o que outra aba ainda não enviou.
    await syncNow(); await enviarFilaDeCustos();
    // Se, com o aviso aberto, outra aba fez mais alguma coisa, o aviso volta com a conta nova em vez de sair.
    // Fila do Real ou do Manga não se perde ao sair por aqui, mas a pessoa fica sabendo antes (item 17).
    const vizinhos = ficaGuardado(await filaNosVizinhos('aranda', userId));
    let visto = 0;
    for (;;) {
      const retrato = await retratoSaida(userId); // antes de contar: o que chegar depois daqui não foi visto e não se apaga
      const { pending: naFila } = await relerAparelho(); await relerCustos();
      const pending = naFila + custosNaFila();
      if (pending <= visto) { if (!visto) aceitos.current = retrato; break; }
      const perde = pending === 1 ? 'O Aranda tem 1 alteração que ainda não foi para a conta. Se sair agora, ela se perde.' : `O Aranda tem ${pending} alterações que ainda não foram para a conta. Se sair agora, elas se perdem.`;
      if (!await askOver({ titulo: 'Sair sem enviar?', textos: [`${visto ? 'Apareceu mais uma alteração. ' : ''}${perde}`, vizinhos].filter(Boolean), ir: 'Sair mesmo assim' })) return false;
      visto = pending; aceitos.current = retrato;
    }
    if (!visto && vizinhos && !await askOver({ titulo: 'Sair agora?', textos: [vizinhos], ir: 'Sair' })) return false;
    // Encerra a sessão ANTES de apagar, e confere: se ela não saiu, nada é apagado em nenhum dos três apps. Quem apaga é o
    // SIGNED_OUT (acima), que a biblioteca espera terminar antes de devolver.
    leavingId.current = userId;
    let failed = false;
    try { failed = !!(await supabase.auth.signOut({ scope: 'local' })).error; } catch { failed = true; }
    failed = sessaoGuardada() ?? failed; // o que vale é a sessão no aparelho: sem rede, ela sai mesmo com erro
    leavingId.current = null;
    return failed;
  };

  let view;
  if (page === 'treino') view = <Workout />;
  else if (page === 'rotinas' && arg === 'importar') view = <RoutineImport code={sub} />;
  else if (page === 'rotinas') view = arg ? <RoutineEditor key={arg} id={arg === 'nova' ? null : arg} /> : <Routines />;
  else if (page === 'historico' && arg && sub === 'editar') view = <EditWorkout key={arg} id={arg} />;
  else if (page === 'historico') view = arg ? <WorkoutDetail key={arg} id={arg} /> : <History />;
  else if (page === 'saude') view = arg === 'relatorio' ? <Report /> : <Health tab={arg ?? ''} sub={sub ?? null} />;
  else if (page === 'exercicios') view = arg ? <ExerciseDetail key={arg} id={arg} /> : <Exercises />;
  else if (page === 'biblioteca' && arg) view = <LibraryEntry key={arg} id={decode(arg)} />;
  else if (page === 'progresso') view = <Progress />;
  else if (page === 'semana') view = <Week />;
  else if (page === 'agenda') view = <Agenda />;
  else if (page === 'pendencias') view = <Todos />;
  else if (page === 'ajustes') view = <Settings onLogout={logout} />;
  else view = <Home />;

  // Onde cada tela mora: o caminho que identifica a seção e a aba (pilar) a que pertence.
  const here = page === 'saude' ? (arg ? `saude/${arg}` : 'saude') : page;
  const tab = page === 'ajustes' ? null
    : ['rotinas', 'historico', 'exercicios', 'biblioteca', 'progresso', 'treino'].includes(page) || here === 'saude/medidas' ? 'rotinas'
      : ['agenda', 'pendencias', 'semana'].includes(page) || here === 'saude/habitos' ? 'agenda'
        : page === 'saude' ? 'saude' : '';
  // As abas internas só aparecem nas telas de lista de cada seção.
  const section = (SECTIONS[tab ?? '_'] ?? []).some(([p]) => p === here) ? SECTIONS[tab] : null;
  // Telas de registro e edição ficam em coluna estreita; as demais usam a largura toda.
  const narrow = page === 'treino' || (page === 'rotinas' && arg) || (page === 'historico' && arg);
  const syncLabel = sync.blocked ? 'Banco desatualizado' : sync.errors.length ? 'Falha no envio' : !online ? 'Sem internet' : sync.pending ? `Enviando ${sync.pending}…` : 'Sincronizado';
  return (
    <div className={`shell${page === 'treino' ? ' focus' : ''}`}>
      <ConfirmHost />
      {leaving && <Leaving />}
      {indo && <Leaving texto="Enviando para o Real…" />}
      <PlanReminders />
      <main className={`app stack${narrow ? '' : ' wide'} area-${tab || 'hoje'}`} id="app-main">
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
        {/* Atalhos para o Real e o Manga no celular e no tablet: uma linha discreta no fim das telas da Rotina e dos Ajustes.
            A barra de baixo, de uso diário, fica só com as quatro abas. No PC os atalhos ficam na barra lateral. */}
        {APPS.length > 0 && (tab === 'agenda' || page === 'ajustes') && (
          <nav className="apps-foot only-mobile no-print" aria-label="Outros apps">
            <span className="muted small">Outros apps</span>
            {APPS.map((a) => (
              <a key={a.id} href={a.href} className="btn sm sib">
                <svg viewBox="0 0 24 24" className="ico" aria-hidden="true">{ICONS[a.id]}</svg>
                Abrir o {a.nome}
              </a>
            ))}
          </nav>
        )}
      </main>
      {/* Timer de descanso do treino: fica dentro da tela (não fixo na janela), para não se deslocar com o teclado do celular. */}
      <div id="rest-slot" />
      <nav className="nav" aria-label="Navegação principal">
        <div className="brand">
          <Mark size={32} />
          <span className="wordmark">Aranda</span>
        </div>
        <div className="nav-inner">
          {TABS.map(([path, label, icon]) => (
            <a key={path} href={`#/${path}`} className={tab === path ? 'on' : ''} aria-current={tab === path ? 'page' : undefined}>
              <span className="pill"><svg viewBox="0 0 24 24" className="ico" aria-hidden="true">{ICONS[icon]}</svg></span>
              {label}
            </a>
          ))}
          {/* Os outros dois apps do mesmo endereço, só na barra lateral do PC (no celular a barra de baixo não muda: ver
              .apps-foot acima). Só existem com a pasta configurada no build. */}
          {APPS.map((a, i) => (
            <a key={a.id} href={a.href} className={`sib${i === 0 ? ' sib-first' : ''}`} aria-label={`Abrir o app ${a.nome}`}>
              <span className="pill"><svg viewBox="0 0 24 24" className="ico" aria-hidden="true">{ICONS[a.id]}</svg></span>
              {a.nome}
            </a>
          ))}
        </div>
        <div className="nav-foot">
          <span className="sync" role="status">{syncLabel}</span>
          <a href="#/ajustes" className={page === 'ajustes' ? 'on' : ''}>
            <span className="pill"><svg viewBox="0 0 24 24" className="ico" aria-hidden="true">{ICONS.settings}</svg></span>
            Ajustes
          </a>
        </div>
      </nav>
    </div>
  );
}
