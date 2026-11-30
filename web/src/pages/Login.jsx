import { useState } from 'react';
import { api } from '../api.js';

export default function Login({ onDone }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/login', { method: 'POST', body: { password } });
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return (
    <main className="app" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', paddingBottom: 20 }}>
      <form className="card stack" onSubmit={submit} style={{ width: '100%', maxWidth: 360 }}>
        <div>
          <h1>Treinos</h1>
          <p className="muted small">Digite a senha para acessar.</p>
        </div>
        <label className="field">Senha
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" autoFocus required />
        </label>
        {error && <p className="error small" role="alert">{error}</p>}
        <button className="btn primary block" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</button>
      </form>
    </main>
  );
}
