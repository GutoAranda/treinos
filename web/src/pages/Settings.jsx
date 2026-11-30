import { useEffect, useRef, useState } from 'react';
import { api, clearSyncErrors, syncNow, syncStatus } from '../api.js';
import { supabase } from '../supabase.js';
import { dateKey, getUnit, setUnit } from '../util.js';
import { notifyEnabled, setNotifyEnabled } from '../reminders.js';

function Section({ title, children }) {
  return <section className="card stack"><h2>{title}</h2>{children}</section>;
}

export default function Settings({ onLogout }) {
  const [status, setStatus] = useState(syncStatus);
  const [msg, setMsg] = useState({});
  const [busy, setBusy] = useState('');
  const [pw, setPw] = useState({ a: '', b: '' });
  const [notify, setNotify] = useState(notifyEnabled);
  const file = useRef(null);
  const say = (key, text, ok = true) => setMsg((m) => ({ ...m, [key]: { text, ok } }));
  const note = (key) => msg[key] && <p className={`small${msg[key].ok ? '' : ' error'}`} role="status" style={msg[key].ok ? { color: 'var(--accent)' } : undefined}>{msg[key].text}</p>;

  useEffect(() => {
    const on = () => setStatus(syncStatus());
    window.addEventListener('treinos:sync', on);
    return () => window.removeEventListener('treinos:sync', on);
  }, []);

  const sync = async () => {
    setBusy('sync');
    const s = await syncNow();
    setStatus(s);
    say('sync', s.blocked ? 'O banco de dados precisa de atualização (veja o aviso no topo).' : s.pending ? 'Ainda sem conexão; as alterações continuam guardadas no aparelho.' : 'Tudo sincronizado.', !s.pending);
    setBusy('');
  };

  const exportBackup = async () => {
    setBusy('export');
    try {
      const data = await api('/backup');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
      a.download = `backup-treinos-${dateKey(new Date())}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      say('backup', 'Backup baixado. Guarde o arquivo em local seguro: ele contém seus dados de saúde.');
    } catch (e) { say('backup', e.message, false); }
    setBusy('');
  };

  const importBackup = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (!window.confirm('Restaurar este backup? Nada é apagado: o que falta é acrescentado e o que já existe é mantido.')) return;
    setBusy('import');
    try {
      const count = await api('/backup/restore', { method: 'POST', body: JSON.parse(await f.text()) });
      const total = Object.values(count).reduce((a, n) => a + n, 0);
      say('backup', total ? `Backup restaurado: ${count.workouts} treinos, ${count.mood_entries} registros de humor, ${count.medication_logs} doses e ${total - count.workouts - count.mood_entries - count.medication_logs} outros itens.` : 'Nada a restaurar: tudo já estava na conta.');
    } catch (err) { say('backup', err instanceof SyntaxError ? 'Arquivo inválido: não é um backup do app.' : err.message, false); }
    setBusy('');
  };

  const changePassword = async (e) => {
    e.preventDefault();
    if (pw.a !== pw.b) { say('pw', 'As senhas não coincidem.', false); return; }
    setBusy('pw');
    const { error } = await supabase.auth.updateUser({ password: pw.a });
    if (error) say('pw', error.code === 'same_password' ? 'A nova senha é igual à atual.' : error.code === 'weak_password' ? 'Senha fraca demais. Use uma senha mais longa.' : 'Não foi possível trocar a senha. Tente de novo.', false);
    else { say('pw', 'Senha alterada.'); setPw({ a: '', b: '' }); }
    setBusy('');
  };

  const toggleNotify = async (e) => {
    const on = e.target.checked;
    if (on) {
      if (!('Notification' in window)) { say('notify', 'Este navegador não permite notificações.', false); return; }
      if ((await Notification.requestPermission()) !== 'granted') { say('notify', 'Permissão negada. Libere as notificações do site nas configurações do navegador.', false); return; }
    }
    setNotifyEnabled(on);
    setNotify(on);
    say('notify', on ? 'Avisos ativados.' : 'Avisos desativados.');
  };

  return (
    <>
      <div>
        <a className="back" href="#/">← Início</a>
        <h1>Ajustes</h1>
      </div>

      <Section title="Sincronização">
        <p className="muted small">
          Tudo é gravado primeiro neste aparelho e enviado ao servidor em segundo plano; o app funciona igual com ou sem internet.
        </p>
        <p className="small">
          {status.pending ? `${status.pending} alteração(ões) aguardando envio.` : 'Nada aguardando envio.'}
          {status.pulledAt ? ` Última atualização: ${new Date(status.pulledAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}.` : ''}
        </p>
        {status.errors.length > 0 && (
          <div className="stack" style={{ gap: 6 }}>
            <p className="small error">Alterações recusadas pelo servidor (não foram salvas lá):</p>
            {status.errors.map((e, i) => <p key={i} className="small muted">{new Date(e.at).toLocaleString('pt-BR')} · {e.table}: {e.message}</p>)}
            <button className="btn sm" onClick={() => clearSyncErrors().then(() => setStatus(syncStatus()))}>Limpar avisos</button>
          </div>
        )}
        <button className="btn" onClick={sync} disabled={busy === 'sync'}>{busy === 'sync' ? 'Sincronizando…' : 'Sincronizar agora'}</button>
        {note('sync')}
      </Section>

      <Section title="Unidade de carga">
        <div className="scale" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }} role="radiogroup" aria-label="Unidade de carga">
          {['kg', 'lb'].map((u) => (
            <button key={u} role="radio" aria-checked={getUnit() === u} className={getUnit() === u ? 'on' : ''} onClick={() => { setUnit(u); window.location.reload(); }}>{u === 'kg' ? 'Quilos (kg)' : 'Libras (lb)'}</button>
          ))}
        </div>
        <p className="muted small">Vale para cargas de treino. O peso corporal continua em kg.</p>
      </Section>

      <Section title="Avisos de medicação">
        <label className="row"><input type="checkbox" style={{ width: 20, minHeight: 20 }} checked={notify} onChange={toggleNotify} /> Avisar no horário de cada dose</label>
        <p className="muted small">Estes avisos só aparecem com o app aberto ou em segundo plano recente. Para ser avisado com o app fechado, use "Baixar lembretes (.ics)" na aba Saúde.</p>
        {note('notify')}
      </Section>

      <Section title="Instalar como app">
        <p className="muted small">No celular, abra o menu do navegador e escolha "Adicionar à tela de início" (iPhone: botão Compartilhar). O app passa a abrir em tela cheia e funciona sem internet.</p>
      </Section>

      <Section title="Backup">
        <p className="muted small">O arquivo reúne treinos, rotinas, humor, medicações, hábitos e medidas. Restaurar não apaga nada.</p>
        <div className="row">
          <button className="btn grow" onClick={exportBackup} disabled={!!busy}>{busy === 'export' ? 'Gerando…' : 'Baixar backup'}</button>
          <button className="btn grow" onClick={() => file.current.click()} disabled={!!busy}>{busy === 'import' ? 'Restaurando…' : 'Restaurar backup'}</button>
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={importBackup} aria-label="Arquivo de backup" />
        </div>
        {note('backup')}
      </Section>

      <Section title="Trocar senha">
        <form className="stack" onSubmit={changePassword}>
          <label className="field">Nova senha<input type="password" value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} autoComplete="new-password" minLength={8} required /></label>
          <label className="field">Repita a nova senha<input type="password" value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} autoComplete="new-password" minLength={8} required /></label>
          {note('pw')}
          <button className="btn" disabled={busy === 'pw'}>Salvar nova senha</button>
        </form>
      </Section>

      <button className="btn ghost danger block" onClick={onLogout}>Sair da conta</button>
    </>
  );
}
