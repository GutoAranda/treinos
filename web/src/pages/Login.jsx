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
        <div>
          <h1>Treinos</h1>
          <p className="muted small">Entre para acessar seus treinos.</p>
        </div>
        <label className="field">E-mail
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" autoFocus required />
        </label>
        <label className="field">Senha
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        {error && <p className="error small" role="alert">{error}</p>}
        <button className="btn primary block" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</button>
      </form>
    </main>
  );
}
