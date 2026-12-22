import { useEffect, useRef, useState } from 'react';
import { supabase } from '../supabase.js';
import { discardWaiting, waitingCopy } from '../api.js';
import { Mark } from '../components/Brand.jsx';
import pattern from '../assets/aranda-padrao.svg';

const MESSAGES = {
  invalid_credentials: 'E-mail ou senha incorretos.',
  email_not_confirmed: 'Confirme seu e-mail antes de entrar (veja a caixa de entrada).',
  over_request_rate_limit: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.',
};

export function Setup() {
  return (
    <main className="app" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', paddingBottom: 20 }}>
      <div className="card stack" style={{ maxWidth: 420 }}>
        <h1>Configuração pendente</h1>
        <p className="muted">Falta informar a URL do projeto Supabase em <code>web/.env</code> (<code>VITE_SUPABASE_URL</code>). Veja o README.</p>
      </div>
    </main>
  );
}

const dataBR = (ms) => { const d = new Date(ms); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`; };

/**
 * Aviso da tela de entrada: há, neste aparelho, alterações esperando a conta voltar (a cópia enxuta de
 * data/local-db.js, dropIdleCopies). É neutro: não diz de quem são nem o que são, só que existem, até quando ficam e
 * como apagar. Descartar pede confirmação e só apaga a cópia que espera (nada do Real nem do Manga, nem fotos).
 */
function WaitNote() {
  const [wait, setWait] = useState(null);
  const [asking, setAsking] = useState(false);
  const [gone, setGone] = useState(false);
  const cancel = useRef(null), again = useRef(null), moved = useRef(false);
  useEffect(() => { let on = true; waitingCopy().then((w) => { if (on) setWait(w); }); return () => { on = false; }; }, []);
  // O foco acompanha a troca de botões (vai para Cancelar ao pedir a confirmação e volta para Descartar ao cancelar).
  useEffect(() => { if (moved.current) (asking ? cancel : again).current?.focus(); }, [asking]);
  const toggle = (v) => { moved.current = true; setAsking(v); };
  const drop = async () => { await discardWaiting(); setWait(null); setGone(true); };
  if (gone) return <p className="small muted" role="status">Alterações descartadas deste aparelho.</p>;
  if (!wait) return null;
  return asking ? (
    <div className="banner danger wait-note" role="alert">
      <span>Descartar apaga deste aparelho o que ainda não foi enviado para a conta. Não dá para desfazer.</span>
      <div className="row wrap">
        <button type="button" className="btn" ref={cancel} onClick={() => toggle(false)}>Cancelar</button>
        <button type="button" className="btn solid-danger" onClick={drop}>Descartar</button>
      </div>
    </div>
  ) : (
    <div className="banner wait-note">
      <span>Há alterações deste aparelho esperando a conta voltar. Elas são enviadas quando a mesma conta entrar. Ficam guardadas até {dataBR(wait.until)}.</span>
      <div className="row wrap">
        <button type="button" className="btn" ref={again} onClick={() => toggle(true)}>Descartar</button>
      </div>
    </div>
  );
}

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState('');
  const forgot = async () => {
    setError('');
    setInfo('');
    if (!email.trim()) { setError('Digite seu e-mail acima e toque de novo em "Esqueci a senha".'); return; }
    const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.href.split('#')[0] });
    if (err) setError(err.status ? 'Não foi possível enviar o e-mail agora. Tente de novo em alguns minutos.' : 'Sem conexão com o servidor. Verifique a internet.');
    else setInfo('Se esse e-mail tiver conta, enviamos um link para criar uma nova senha.');
  };
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (err) {
      setError(MESSAGES[err.code] ?? (err.status ? 'Não foi possível entrar. Tente de novo.' : 'Sem conexão com o servidor. Verifique a internet.'));
      setBusy(false);
    }
    // Em caso de sucesso, o App troca de tela ao receber a nova sessão.
  };
  return (
    <main className="app login-bg" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', paddingBottom: 20, '--pattern': `url(${pattern})` }}>
      <form className="card stack login-card" onSubmit={submit} style={{ width: '100%', maxWidth: 360 }}>
        <div className="stack tight" style={{ alignItems: 'flex-start' }}>
          <Mark size={64} />
          <h1 className="wordmark">Aranda</h1>
          <p className="muted">Corpo, mente e rotina, um dia de cada vez. Entre para continuar.</p>
        </div>
        <label className="field">E-mail
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" autoFocus required />
        </label>
        <label className="field">Senha
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        {error && <p className="error small" role="alert">{error}</p>}
        {info && <p className="small" role="status" style={{ color: 'var(--accent-strong)' }}>{info}</p>}
        <button className="btn primary block" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</button>
        <button type="button" className="btn ghost sm" onClick={forgot}>Esqueci a senha</button>
        <WaitNote />
      </form>
    </main>
  );
}
