import { useEffect, useState } from 'react';
import { supabase } from '../supabase.js';
import { api, useLoad } from '../api.js';
import { ask } from '../components/Dialog.jsx';

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const DEFAULTS = { dose: true, late: true, late_minutes: 45, daily: true, daily_time: '21:00', workout: false, workout_time: '18:00', weekly: true, weekly_time: '18:00' };
const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo';
const registration = () => navigator.serviceWorker?.getRegistration() ?? Promise.resolve(null);

/** Par de chaves do app para Web Push (VAPID) e um segredo para o agendador, gerados no próprio navegador. */
async function generateSecrets() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return {
    VAPID_PUBLIC_KEY: b64url(await crypto.subtle.exportKey('raw', pair.publicKey)),
    VAPID_PRIVATE_KEY: jwk.d,
    CRON_SECRET: b64url(crypto.getRandomValues(new Uint8Array(24))),
  };
}

function Secret({ name, value }) {
  const [copied, setCopied] = useState(false);
  return (
    <label className="field">{name}
      <span className="row">
        <input readOnly value={value} onFocus={(e) => e.target.select()} style={{ fontFamily: 'monospace', fontSize: '0.8rem' }} />
        <button type="button" className="btn sm" onClick={async () => { await navigator.clipboard?.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? 'Copiado' : 'Copiar'}</button>
      </span>
    </label>
  );
}

export default function Notifications() {
  const [settings, setSettings] = useState(undefined); // undefined = carregando; null = ainda não configurado
  const [subscribed, setSubscribed] = useState(false);
  const [secrets, setSecrets] = useState(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [diag, setDiag] = useState(null);
  const [lastSent, setLastSent] = useState(undefined); // undefined = não foi possível consultar
  // Chave pública do app (pode ficar no código): com ela, qualquer pessoa ativa os avisos com um toque.
  const appKey = import.meta.env.VITE_VAPID_PUBLIC_KEY || null;
  // O aviso do check-in fica nas preferências da conta (as mesmas que o servidor já lê para a agenda).
  const { data: prefs, reload: reloadPrefs } = useLoad('/settings');
  const checkin = { on: true, time: '07:30', ...(prefs?.checkin_remind ?? {}) };
  const saveCheckin = (patch) => api('/settings', { method: 'PUT', body: { checkin_remind: { ...checkin, ...patch } } }).then(reloadPrefs).catch((e) => setError(e?.message ?? String(e)));
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  const fail = (err) => {
    const text = err?.message ?? String(err);
    setError(['PGRST205', '42P01'].includes(err?.code) ? 'O banco ainda não tem as tabelas de notificações. Rode o arquivo supabase/2026-11-30d-notificacoes.sql no SQL Editor.'
      : /fetch|network|load failed/i.test(text) ? 'Configurar notificações precisa de internet.' : text);
  };

  useEffect(() => {
    (async () => {
      const { data, error: err } = await supabase.from('notification_settings').select('*').maybeSingle();
      if (err) { fail(err); setSettings(null); return; }
      setSettings(data);
      setSubscribed(!!(await (await registration())?.pushManager.getSubscription()));
      // Último aviso que o servidor enviou a esta conta (se o banco permitir a consulta).
      try {
        const log = await supabase.from('notification_log').select('sent_at').order('sent_at', { ascending: false }).limit(1);
        if (!log.error) setLastSent(log.data?.[0]?.sent_at ?? null);
      } catch { /* sem acesso ao registro de envios: o indicador só não aparece */ }
    })();
  }, []);

  const save = async (patch) => {
    setError('');
    const { data: session } = await supabase.auth.getSession();
    const row = { ...DEFAULTS, timezone: deviceZone(), ...(settings ?? {}), ...patch, user_id: session.session.user.id };
    const { data, error: err } = await supabase.from('notification_settings').upsert(row, { onConflict: 'user_id' }).select().single();
    if (err) { fail(err); return null; }
    setSettings(data);
    return data;
  };

  const createKeys = async () => {
    if (settings?.vapid_public_key && !await ask('Gerar novas chaves invalida as atuais: será preciso atualizar os segredos no Supabase e reativar as notificações em cada aparelho. Continuar?')) return;
    setBusy(true);
    const s = await generateSecrets();
    if (await save({ vapid_public_key: s.VAPID_PUBLIC_KEY })) { setSecrets(s); setSubscribed(false); }
    setBusy(false);
  };

  const enable = async () => {
    setBusy(true);
    setError('');
    try {
      if ((await Notification.requestPermission()) !== 'granted') throw new Error('Permissão negada. Libere as notificações deste site nas configurações do navegador.');
      const reg = await registration();
      if (!reg) throw new Error('O modo offline ainda não foi instalado neste navegador. Recarregue a página e tente de novo.');
      await (await reg.pushManager.getSubscription())?.unsubscribe(); // inscrição antiga pode ter sido feita com outra chave
      const sub = (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64url(appKey ?? settings.vapid_public_key) })).toJSON();
      const { error: err } = await supabase.from('push_subscriptions').upsert({ endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth }, { onConflict: 'endpoint' });
      if (err) throw err;
      await save({ timezone: deviceZone() });
      setSubscribed(true);
      setMsg('Notificações ativadas neste aparelho.');
    } catch (err) { fail(err); }
    setBusy(false);
  };

  /** Mostra um aviso de exemplo neste aparelho: confirma permissão e exibição, sem passar pelo servidor. */
  const test = async () => {
    setError(''); setMsg('');
    try {
      if ((await Notification.requestPermission()) !== 'granted') throw new Error('Permissão negada. Libere as notificações deste site nas configurações do navegador.');
      const reg = await registration();
      if (!reg) throw new Error('Recarregue a página e tente de novo.');
      await reg.showNotification('Aviso de teste', { body: 'É assim que os lembretes vão aparecer neste aparelho.', icon: './icon-192.png', tag: 'teste' });
      setMsg('Aviso de teste enviado para este aparelho. Se não apareceu, confira o modo Não Perturbe e as permissões do navegador.');
    } catch (err) { fail(err); }
  };

  /** Confere, elo por elo, o caminho de um aviso até este aparelho e diz onde ele para. */
  const diagnose = async () => {
    setBusy(true);
    const out = [];
    const add = (ok, title, fix = '') => out.push({ ok, title, fix });
    try {
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
      const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
      if (ios) add(standalone, standalone ? 'Aberto pelo ícone da tela de início' : 'Aberto pelo Safari, não pelo ícone', 'No iPhone os avisos só funcionam no app instalado: toque em Compartilhar → Adicionar à Tela de Início, abra pelo ícone e ative as notificações por lá.');
      add(supported, supported ? 'Este navegador aceita notificações' : 'Este navegador não aceita notificações', ios ? 'Precisa de iOS 16.4 ou mais novo, com o app aberto pelo ícone da tela de início.' : 'Use um navegador atual.');
      const perm = 'Notification' in window ? Notification.permission : 'unsupported';
      add(perm === 'granted', perm === 'granted' ? 'Permissão concedida' : perm === 'denied' ? 'Permissão negada' : 'Permissão ainda não pedida', perm === 'denied' ? 'Em Ajustes do iPhone → Notificações → Aranda, permita as notificações.' : 'Toque em "Ativar neste aparelho".');
      const reg = await registration();
      const sub = await reg?.pushManager?.getSubscription();
      add(!!sub, sub ? 'Este aparelho está inscrito para receber avisos' : 'Este aparelho não está inscrito', 'Toque em "Ativar neste aparelho", aqui dentro do app instalado. A inscrição feita no Safari não vale para o ícone.');
      if (sub) {
        const key = appKey ?? settings?.vapid_public_key;
        const used = sub.options?.applicationServerKey ? b64url(sub.options.applicationServerKey) : null;
        if (key && used) add(used === key, used === key ? 'A inscrição usa a chave atual do app' : 'A inscrição foi feita com uma chave antiga', 'Toque em "Desativar aqui" e depois em "Ativar neste aparelho".');
        const row = await supabase.from('push_subscriptions').select('endpoint').eq('endpoint', sub.endpoint).maybeSingle();
        add(!!row.data, row.data ? 'O servidor conhece este aparelho' : 'O servidor não tem este aparelho registrado', 'Toque em "Desativar aqui" e depois em "Ativar neste aparelho", com internet.');
      }
      add(!!settings, settings ? `Preferências salvas (fuso ${settings.timezone})` : 'Preferências de notificação ainda não salvas', 'Ative as notificações neste aparelho.');
      const log = await supabase.from('notification_log').select('sent_at').order('sent_at', { ascending: false }).limit(1);
      if (log.error) add(false, 'Não foi possível consultar os envios do servidor', 'Rode o arquivo supabase/2026-12-03-atividade.sql no SQL Editor.');
      else if (log.data?.[0]) add(true, `O servidor já enviou avisos; o último em ${new Date(log.data[0].sent_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`);
      else add(false, 'O servidor nunca enviou um aviso a esta conta', 'Ou ainda não chegou a hora de nenhum lembrete, ou a função e o agendamento no Supabase não estão completos (segredos, função "notify" e o agendamento a cada minuto).');
    } catch (err) { add(false, 'O diagnóstico parou no meio', err?.message ?? String(err)); }
    setDiag(out);
    setBusy(false);
  };

  /** Teste de ponta a ponta: pede ao servidor um aviso para os aparelhos desta conta e traduz a resposta. */
  const serverTest = async () => {
    setBusy(true); setError(''); setMsg('');
    const out = [];
    const add = (ok, title, fix = '') => out.push({ ok, title, fix });
    try {
      const { data: session } = await supabase.auth.getSession();
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/notify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${session.session.access_token}` },
        body: JSON.stringify({ test: true }),
      });
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { /* resposta antiga, em texto */ }
      if (!data?.version) {
        add(false, 'A função no Supabase ainda é a versão antiga', 'Em Edge Functions → notify, substitua o código pelo conteúdo de supabase/functions/notify.bundle.ts e implante de novo. Sem isso, os lembretes da agenda e do treino não saem do servidor.');
      } else {
        add(true, `Função atualizada (versão ${data.version})`);
        const sec = data.secrets ?? {};
        add(sec.vapid_public && sec.vapid_private, sec.vapid_public && sec.vapid_private ? 'Chaves de envio configuradas no servidor' : 'Faltam as chaves de envio no servidor', 'Em Edge Functions → Secrets, crie VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY com os valores gerados aqui em "Configuração do servidor".');
        add(!!sec.cron, sec.cron ? 'Segredo do agendador configurado' : 'Falta o segredo do agendador (CRON_SECRET)', 'Crie o segredo CRON_SECRET e use o mesmo valor no arquivo supabase/2026-11-30e-agendamento.sql.');
        const mine = appKey ?? settings?.vapid_public_key;
        if (data.public_key && mine) add(data.public_key === mine, data.public_key === mine ? 'A chave do servidor é a mesma do app' : 'A chave do servidor é diferente da que o app usa', 'Gere novas chaves aqui, atualize os dois segredos VAPID no Supabase e reative as notificações neste aparelho.');
        if (!data.devices?.length) add(false, 'O servidor não tem nenhum aparelho desta conta', 'Abra o app pelo ícone da tela de início e toque em "Ativar neste aparelho".');
        for (const d of data.devices ?? []) {
          const where = /apple/.test(d.service) ? 'iPhone ou Mac (Apple)' : /google|fcm/.test(d.service) ? 'Android ou Chrome' : d.service;
          if (d.status >= 200 && d.status < 300) add(true, `${where}: aviso aceito pelo serviço de entrega`, '');
          else if (d.status === 404 || d.status === 410) add(false, `${where}: a inscrição deste aparelho expirou`, 'Toque em "Desativar aqui" e depois em "Ativar neste aparelho".');
          else add(false, `${where}: o serviço de entrega recusou (código ${d.status})`, `${d.detail || 'sem detalhe'}. Quase sempre é chave que não confere: reative as notificações neste aparelho; se persistir, gere novas chaves e atualize os segredos.`);
        }
        if ((data.devices ?? []).some((d) => d.status >= 200 && d.status < 300)) setMsg('O aviso de teste foi aceito. Ele deve aparecer em alguns segundos; se não aparecer, confira o modo Foco e as notificações do app nos Ajustes do iPhone.');
      }
    } catch (err) { add(false, 'Não foi possível falar com a função no Supabase', /fetch|network|load failed/i.test(err?.message ?? '') ? 'Sem internet, ou a função "notify" não existe ou ainda é a versão antiga (que não aceita este teste). Reimplante com supabase/functions/notify.bundle.ts.' : (err?.message ?? String(err))); }
    setDiag(out);
    setBusy(false);
  };

  const disable = async () => {
    setBusy(true);
    const sub = await (await registration())?.pushManager.getSubscription();
    if (sub) {
      await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
      await sub.unsubscribe();
    }
    setSubscribed(false);
    setMsg('Notificações desativadas neste aparelho.');
    setBusy(false);
  };

  const s = { ...DEFAULTS, ...(settings ?? {}) };
  const toggle = (key) => (e) => save({ [key]: e.target.checked });
  const time = (key) => (e) => e.target.value && save({ [key]: e.target.value });
  // Função comum (não um componente): assim os campos não são recriados a cada alteração.
  const row = ({ k, label, hint, timeKey, children }) => (
    <div className="row" key={k} style={{ alignItems: 'flex-start' }}>
      <input type="checkbox" id={`n-${k}`} style={{ width: 20, minHeight: 20, marginTop: 2 }} checked={!!s[k]} onChange={toggle(k)} />
      <label htmlFor={`n-${k}`} className="grow"><span>{label}</span><span className="muted small" style={{ display: 'block' }}>{hint}</span></label>
      {timeKey && <input type="time" value={s[timeKey]} onChange={time(timeKey)} disabled={!s[k]} aria-label={`Horário: ${label}`} style={{ width: 110 }} />}
      {children}
    </div>
  );

  return (
    <section className="card stack">
      <h2>Notificações</h2>
      {settings === undefined && <p className="muted small">Carregando…</p>}
      {error && <p className="error small" role="alert">{error}</p>}

      {settings !== undefined && !appKey && !settings?.vapid_public_key && !secrets && (
        <>
          <p className="muted small">Avisos no celular mesmo com o app fechado (doses, fechamento do dia, resumo da semana). Ainda não estão ligados nesta instalação: quem administra o app precisa fazer uma configuração única no servidor. O passo a passo está no README.</p>
          <button className="btn" onClick={createKeys} disabled={busy}>Sou o administrador: gerar chaves</button>
        </>
      )}

      {secrets && (
        <div className="stack" style={{ border: '1px solid var(--warn)', borderRadius: 10, padding: 12 }}>
          <b>Copie estes três valores agora</b>
          <p className="small">Eles só aparecem desta vez. No Supabase, abra <b>Edge Functions &gt; Secrets</b> e crie um segredo para cada um, com exatamente estes nomes. A chave privada e o segredo do agendador não devem ser compartilhados nem guardados no repositório.</p>
          {Object.entries(secrets).map(([name, value]) => <Secret key={name} name={name} value={value} />)}
          <p className="small muted">O CRON_SECRET também entra no arquivo <code>supabase/2026-11-30e-agendamento.sql</code>, no lugar indicado.</p>
          <button className="btn" onClick={() => setSecrets(null)}>Já copiei os três</button>
        </div>
      )}

      {(appKey || settings?.vapid_public_key) && !secrets && (
        <>
          {!supported && <p className="small" style={{ color: 'var(--warn)' }}>Este navegador não aceita notificações. No iPhone, instale o app na tela de início (botão Compartilhar) e abra por lá.</p>}
          {supported && (subscribed
            ? <div className="row between"><span className="small">Ativas neste aparelho.</span><button className="btn sm" onClick={disable} disabled={busy}>Desativar aqui</button></div>
            : <button className="btn primary" onClick={enable} disabled={busy}>{busy ? 'Ativando…' : 'Ativar neste aparelho'}</button>)}
          {msg && <p className="small" role="status" style={{ color: 'var(--accent)' }}>{msg}</p>}
          <div className="row wrap">
            {supported && <button className="btn sm" onClick={test} disabled={busy}>Testar neste aparelho</button>}
            <button className="btn sm" onClick={diagnose} disabled={busy}>Por que não chega?</button>
            <button className="btn sm primary" onClick={serverTest} disabled={busy}>Teste completo pelo servidor</button>
          </div>
          {diag && (
            <ul className="diag" aria-label="Diagnóstico das notificações">
              {diag.map((d, i) => <li key={i} className={d.ok ? 'ok' : 'bad'}><b>{d.ok ? '✓' : '✕'} {d.title}</b>{!d.ok && d.fix && <span>{d.fix}</span>}</li>)}
            </ul>
          )}
          {lastSent !== undefined && (
            <p className="small muted">{lastSent
              ? `Último aviso enviado pelo servidor: ${new Date(lastSent).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}.`
              : 'O servidor ainda não enviou nenhum aviso a esta conta. Se já passou de um horário marcado abaixo, a configuração do servidor pode estar incompleta.'}</p>
          )}


          {row({ k: 'dose', label: 'Dose no horário', hint: 'Só se ainda não foi marcada. Medicações do mesmo horário vêm em um aviso.' })}
          {row({
            k: 'late', label: 'Dose atrasada', hint: 'Um único segundo aviso se continuar sem marcar.',
            children: (
              <select className="select-inline" value={s.late_minutes} onChange={(e) => save({ late_minutes: Number(e.target.value) })} disabled={!s.late} aria-label="Minutos até o aviso de atraso">
                {[15, 30, 45, 60, 90].map((m) => <option key={m} value={m}>{m} min</option>)}
              </select>
            ),
          })}
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <input type="checkbox" id="n-checkin" style={{ width: 20, minHeight: 20, marginTop: 2 }} checked={checkin.on} onChange={(e) => saveCheckin({ on: e.target.checked })} />
            <label htmlFor="n-checkin" className="grow"><span>Check-in da manhã</span><span className="muted small" style={{ display: 'block' }}>Só se você ainda não fez o check-in do dia.</span></label>
            <input type="time" value={checkin.time} onChange={(e) => e.target.value && saveCheckin({ time: e.target.value })} disabled={!checkin.on} aria-label="Horário: Check-in da manhã" style={{ width: 110 }} />
          </div>
          {row({ k: 'daily', label: 'Checkout da noite', hint: 'Só se o dia ainda não foi fechado ou faltar algum hábito.', timeKey: 'daily_time' })}
          {row({ k: 'workout', label: 'Treino do dia', hint: 'Só se houver treino planejado e ainda não feito.', timeKey: 'workout_time' })}
          {row({ k: 'weekly', label: 'Resumo da semana', hint: 'Aos domingos: treinos, registros e doses.', timeKey: 'weekly_time' })}
          <p className="muted small">Horários no fuso deste aparelho ({s.timezone}). As preferências valem para todos os seus aparelhos.</p>
          <details className="small muted"><summary style={{ cursor: 'pointer' }}>Configuração do servidor (só o administrador)</summary>
            <p style={{ marginTop: 6 }}>As chaves já foram geradas. Gerar novas invalida as atuais e exige atualizar os segredos no Supabase.</p>
            <button className="btn sm ghost" onClick={createKeys} disabled={busy}>Gerar novas chaves</button>
          </details>
        </>
      )}
    </section>
  );
}
