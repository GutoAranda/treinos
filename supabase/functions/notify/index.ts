// Edge Function "notify": chamada a cada minuto pelo agendador do banco (pg_cron).
// Segredos necessários (Edge Functions > Secrets): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY e CRON_SECRET.
// @ts-nocheck
import { run } from './run.js';
import { sendPush } from './webpush.js';

const env = (name: string) => Deno.env.get(name) ?? '';

Deno.serve(async (req: Request) => {
  // Só o agendador, que conhece o segredo, pode disparar envios.
  if (!env('CRON_SECRET') || req.headers.get('x-cron-secret') !== env('CRON_SECRET')) {
    return new Response('forbidden', { status: 403 });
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
