import { useEffect, useRef, useState } from 'react';
import { api, clearSyncErrors, syncNow, syncStatus, useLoad } from '../api.js';
import { supabase } from '../supabase.js';
import { dateKey, getTheme, getUnit, setTheme, setUnit } from '../util.js';
import Notifications from './Notifications.jsx';
import { ask } from '../components/Dialog.jsx';
import { CYCLES } from '../data/logic.js';

/** Dados da pessoa que acompanham a conta: como o app a chama e qual figura usa no mapa muscular. */
function Profile() {
  const { data: prefs, reload } = useLoad('/settings');
  const [form, setForm] = useState(null);
  const profile = form ?? prefs?.profile ?? { name: '', birth: '', figure: 'male' };
  if (!prefs) return null;
  const save = async (patch) => {
    const next = { ...profile, ...patch };
    setForm(next);
    await api('/settings', { method: 'PUT', body: { profile: { name: String(next.name ?? '').trim().slice(0, 40), birth: next.birth || '', figure: next.figure === 'female' ? 'female' : 'male' } } });
    reload();
    window.dispatchEvent(new Event('treinos:data'));
  };
  const age = profile.birth ? Math.floor((Date.now() - new Date(`${profile.birth}T12:00`).getTime()) / (365.25 * 86400000)) : null;
  return (
    <Section title="Perfil" hint={profile.name || 'nome, nascimento, figura'}>
        <div className="row wrap">
          <label className="field grow" style={{ minWidth: 180 }}>Como quer ser chamado
            <input value={profile.name} maxLength={40} onChange={(e) => setForm({ ...profile, name: e.target.value })} onBlur={(e) => save({ name: e.target.value })} placeholder="Seu nome ou apelido" autoComplete="given-name" />
          </label>
          <label className="field" style={{ width: 170 }}>Nascimento
            <input type="date" value={profile.birth} max={new Date().toISOString().slice(0, 10)} onChange={(e) => save({ birth: e.target.value })} />
          </label>
        </div>
        {age != null && age >= 0 && age < 120 && <p className="muted small">{age} anos.</p>}
        <div>
          <span className="small"><b>Figura do mapa muscular</b></span>
          <div className="scale" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }} role="radiogroup" aria-label="Figura do mapa muscular">
            {[['male', 'Masculina'], ['female', 'Feminina']].map(([value, label]) => (
              <button key={value} type="button" role="radio" aria-checked={profile.figure === value} className={profile.figure === value ? 'on' : ''} onClick={() => save({ figure: value })}>{label}</button>
            ))}
          </div>
        </div>
    </Section>
  );
}

/** Um grupo de ajustes: fechado mostra só o nome e um resumo; aberto, as opções. */
function Section({ title, hint, children, open = false }) {
  return (
    <details className="card fold" open={open}>
      <summary><h2>{title}</h2>{hint && <span className="muted small">{hint}</span>}</summary>
      <div className="stack" style={{ marginTop: 14 }}>{children}</div>
    </details>
  );
}

/** Preferências de treino: deload, repetições em reserva e aviso de fim de descanso. */
function Training() {
  const { data: prefs, reload } = useLoad('/settings');
  const [msg, setMsg] = useState('');
  if (!prefs) return null;
  const save = async (patch) => { await api('/settings', { method: 'PUT', body: patch }); reload(); };
  const restAlert = async (e) => {
    setMsg('');
    if (e.target.checked) {
      if (!('Notification' in window)) { setMsg('Este navegador não permite notificações.'); return; }
      if ((await Notification.requestPermission()) !== 'granted') { setMsg('Permissão negada. Libere as notificações do site nas configurações do navegador.'); return; }
    }
    save({ rest_alert: e.target.checked });
  };
  return (
    <Section title="Treino e rotina do dia" hint="ciclo, deload, RIR, horário do checkout">
      <div className="row wrap">
        <label className="field grow">Horário padrão do treino
          <input type="time" step={900} value={prefs.workout_default?.time ?? ''} onChange={(e) => save({ workout_default: { ...prefs.workout_default, time: e.target.value } })} />
        </label>
        <label className="field grow">Lembrete do treino
          <select value={prefs.workout_default?.remind ?? ''} onChange={(e) => save({ workout_default: { ...prefs.workout_default, remind: e.target.value === '' ? null : Number(e.target.value) } })}>
            <option value="">Sem lembrete</option><option value={0}>Na hora</option><option value={10}>10 min antes</option><option value={15}>15 min antes</option><option value={30}>30 min antes</option><option value={60}>1 hora antes</option>
          </select>
        </label>
      </div>
      <p className="muted small">Em dia de treino, ele entra na agenda nesse horário. O check-in da manhã pergunta a hora de hoje e, se você mudar, vale a do check-in. Deixe o horário vazio para não agendar sozinho.</p>
      <label className="field">Ciclo de treino
        <select value={prefs.cycle?.preset ?? ''} onChange={(e) => api('/training/cycle', { method: 'POST', body: { preset: e.target.value } }).then(reload)}>
          <option value="">Sem ciclo (o app só sugere o deload)</option>
          {Object.entries(CYCLES).map(([k, c]) => <option key={k} value={k}>{c.name}</option>)}
        </select>
        <span className="muted small">{prefs.cycle?.preset ? 'O ciclo começou na semana em que você o escolheu e recomeça sozinho ao terminar. Cada semana tem uma orientação de esforço; a última é o deload.' : 'Um ciclo organiza as semanas em base, carga, pico e deload.'}</span>
      </label>
      <label className="field">Semana de deload
        <select value={prefs.deload.every} onChange={(e) => api('/training/deload', { method: 'POST', body: { every: Number(e.target.value) } }).then(reload)}>
          <option value={0}>Não sugerir</option>
          {[4, 5, 6, 7, 8, 10, 12].map((n) => <option key={n} value={n}>Sugerir a cada {n} semanas de treino</option>)}
        </select>
      </label>
      <label className="row"><input type="checkbox" checked={prefs.track_rir} onChange={(e) => save({ track_rir: e.target.checked })} /> <span>Registrar repetições em reserva (RIR) por série<span className="muted small" style={{ display: 'block' }}>Usado para sugerir aumento de carga quando sobra folga.</span></span></label>
      <label className="row"><input type="checkbox" checked={prefs.rest_alert} onChange={restAlert} /> <span>Avisar o fim do descanso com o app em segundo plano<span className="muted small" style={{ display: 'block' }}>Notificação quando a tela está bloqueada ou em outro app. Funciona melhor no Android; no iPhone, só com o app instalado na tela de início.</span></span></label>
      <label className="field">Oferecer o checkout da noite a partir de
        <select value={prefs.checkout_hour ?? 17} onChange={(e) => save({ checkout_hour: Number(e.target.value) })}>
          {[12, 14, 15, 16, 17, 18, 19, 20, 21, 22].map((h) => <option key={h} value={h}>{h}h</option>)}
        </select>
        <span className="muted small">Antes desse horário, a tela inicial destaca o check-in da manhã.</span>
      </label>
      {msg && <p className="error small" role="alert">{msg}</p>}
    </Section>
  );
}

export default function Settings({ onLogout }) {
  const [status, setStatus] = useState(syncStatus);
  const [theme, setThemeState] = useState(getTheme);
  const [msg, setMsg] = useState({});
  const [busy, setBusy] = useState('');
  const [pw, setPw] = useState({ a: '', b: '' });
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
    let data;
    try { data = JSON.parse(await f.text()); } catch { say('backup', 'Arquivo inválido: não é um backup do app.', false); return; }
    const plan = data?.kind === 'plano';
    if (!await ask(plan
      ? 'Aplicar este plano de treino? As rotinas com o mesmo nome são atualizadas e a agenda da semana passa a seguir o plano. Seu histórico não muda.'
      : 'Restaurar este backup? Nada é apagado: o que falta é acrescentado e o que já existe é mantido.')) return;
    setBusy('import');
    try {
      const count = await api('/backup/restore', { method: 'POST', body: data });
      const total = Object.values(count).reduce((a, n) => a + n, 0);
      if (plan) say('backup', `Plano aplicado: ${count.routines} rotinas, ${count.exercises} exercícios novos, dias da semana, metas de volume, anotações e substitutos preferidos.`);
      else say('backup', total ? `Backup restaurado: ${count.workouts} treinos, ${count.mood_entries} registros de humor, ${count.medication_logs} doses e ${total - count.workouts - count.mood_entries - count.medication_logs} outros itens.` : 'Nada a restaurar: tudo já estava na conta.');
    } catch (err) { say('backup', err.message, false); }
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

  return (
    <>
      <div>
        <a className="back" href="#/">← Hoje</a>
        <h1>Ajustes</h1>
      </div>

      <div className="settings-list" style={{ maxWidth: 720 }}>
      <Profile />
      <Training />
      <Section title="Unidade de carga" hint={getUnit()}>
        <div className="scale" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }} role="radiogroup" aria-label="Unidade de carga">
          {['kg', 'lb'].map((u) => (
            <button key={u} role="radio" aria-checked={getUnit() === u} className={getUnit() === u ? 'on' : ''} onClick={() => { setUnit(u); window.location.reload(); }}>{u === 'kg' ? 'Quilos (kg)' : 'Libras (lb)'}</button>
          ))}
        </div>
        <p className="muted small">Vale para cargas de treino. O peso corporal continua em kg.</p>
      </Section>
      <Section title="Aparência" hint="tema claro ou escuro">
        <div className="scale" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }} role="radiogroup" aria-label="Tema">
          {[['system', 'Sistema'], ['light', 'Claro'], ['dark', 'Escuro']].map(([value, label]) => (
            <button key={value} role="radio" aria-checked={theme === value} className={theme === value ? 'on' : ''} onClick={() => { setTheme(value); setThemeState(value); }}>{label}</button>
          ))}
        </div>
        <p className="muted small">"Sistema" acompanha o modo claro ou escuro do aparelho. A escolha vale para este aparelho.</p>
      </Section>
      <Section title="Sincronização" hint={status.pending ? `${status.pending} aguardando envio` : "em dia"}>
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

      <details className="fold-plain"><summary className="card fold-head"><h2>Notificações</h2><span className="muted small">lembretes no celular</span></summary><Notifications /></details>

      <Section title="Instalar como app" hint="tela de início do celular">
        <p className="muted small">No celular, abra o menu do navegador e escolha "Adicionar à tela de início" (iPhone: botão Compartilhar). O app passa a abrir em tela cheia e funciona sem internet.</p>
      </Section>

      <Section title="Backup" hint="baixar ou restaurar">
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

      </div>
      <div><button className="btn danger" onClick={onLogout}>Sair da conta</button></div>
    </>
  );
}
