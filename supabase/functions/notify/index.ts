// Edge Function "notify": chamada a cada minuto pelo agendador do banco (pg_cron).
// Segredos necessários (Edge Functions > Secrets): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY e CRON_SECRET.
// @ts-nocheck
import { run } from './run.js';
import { sendPush, sendPushRaw } from './webpush.js';

const VERSION = '2026-12-01b'; // muda a cada alteração da função: o app usa para saber se ela foi reimplantada
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const env = (name: string) => Deno.env.get(name) ?? '';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  // Teste pedido por uma pessoa logada, pelo app: manda um aviso só para os aparelhos dela e devolve
  // o que o serviço de push respondeu. Não usa o segredo do agendador; quem autoriza é a sessão da pessoa.
  const bearer = req.headers.get('authorization') ?? '';
  const asked = await req.clone().json().catch(() => ({}));
  if (asked?.test === true && /^bearer /i.test(bearer)) {
    try {
      const service = env('SUPABASE_SERVICE_ROLE_KEY');
      const who = await fetch(`${env('SUPABASE_URL')}/auth/v1/user`, { headers: { apikey: service, Authorization: bearer } });
      if (!who.ok) return json({ error: 'sessão inválida' }, 401);
      const user = await who.json();
      const h = { apikey: service, Authorization: `Bearer ${service}` };
      const subs = await (await fetch(`${env('SUPABASE_URL')}/rest/v1/push_subscriptions?select=*&user_id=eq.${user.id}`, { headers: h })).json();
      const keys = { publicKey: env('VAPID_PUBLIC_KEY'), privateKey: env('VAPID_PRIVATE_KEY'), subject: env('SUPABASE_URL') };
      const devices = [];
      for (const sub of Array.isArray(subs) ? subs : []) {
        try {
          const res = await sendPushRaw(sub, { title: 'Aviso de teste', body: 'O servidor conseguiu chegar a este aparelho.', url: '#/ajustes', tag: 'teste' }, keys);
          devices.push({ service: new URL(sub.endpoint).host, status: res.status, detail: res.ok ? '' : (await res.text()).slice(0, 200) });
        } catch (err) { devices.push({ service: new URL(sub.endpoint).host, status: 0, detail: String(err?.message ?? err).slice(0, 200) }); }
      }
      return json({ version: VERSION, secrets: { vapid_public: !!keys.publicKey, vapid_private: !!keys.privateKey, cron: !!env('CRON_SECRET') }, public_key: keys.publicKey, devices });
    } catch (err) { return json({ version: VERSION, error: String(err?.message ?? err) }, 500); }
  }
  // Só o agendador, que conhece o segredo, pode disparar envios.
  if (!env('CRON_SECRET') || req.headers.get('x-cron-secret') !== env('CRON_SECRET')) {
    return new Response('forbidden', { status: 403, headers: CORS });
  }
  const base = `${env('SUPABASE_URL')}/rest/v1`;
  const key = env('SUPABASE_SERVICE_ROLE_KEY'); // ignora a segurança por linha: fica só aqui, no servidor
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  const rest = async (path: string, init: RequestInit = {}) => {
    const res = await fetch(`${base}/${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });
    if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
    return res.status === 204 ? [] : res.json();
  };
  const db = {
    select: (table: string, query: string) => rest(`${table}?${query}`),
    insertOnce: async (table: string, row: unknown) =>
      (await rest(table, { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=representation' }, body: JSON.stringify(row) })).length > 0,
    remove: (table: string, query: string) => rest(`${table}?${query}`, { method: 'DELETE' }),
  };
  const vapid = { publicKey: env('VAPID_PUBLIC_KEY'), privateKey: env('VAPID_PRIVATE_KEY'), subject: env('SUPABASE_URL') };
  try {
    const summary = await run({ db, send: (sub, payload) => sendPush(sub, payload, vapid) });
    return Response.json(summary);
  } catch (err) {
    console.error(err);
    return Response.json({ error: String(err?.message ?? err) }, { status: 500 });
  }
});
