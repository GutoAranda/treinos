import { useState } from 'react';
import { supabase } from '../supabase.js';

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
    <main className="app" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', paddingBottom: 20 }}>
      <form className="card stack" onSubmit={submit} style={{ width: '100%', maxWidth: 360 }}>
        <div className="stack tight" style={{ alignItems: 'flex-start' }}>
          <svg viewBox="0 0 64 64" width="52" height="52" aria-hidden="true"><rect width="64" height="64" rx="18" fill="var(--accent)" /><g fill="var(--accent-ink)"><rect x="10" y="24" width="6" height="16" rx="2" /><rect x="18" y="18" width="6" height="28" rx="2" /><rect x="24" y="29" width="16" height="6" /><rect x="40" y="18" width="6" height="28" rx="2" /><rect x="48" y="24" width="6" height="16" rx="2" /></g></svg>
          <h1>Treinos</h1>
          <p className="muted">Seu diário de treino e saúde. Entre para continuar.</p>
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
      </form>
    </main>
  );
}
