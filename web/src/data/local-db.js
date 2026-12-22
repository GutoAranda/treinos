// Réplica local do banco (local-first).
//
// O app lê e grava sempre aqui, no aparelho; nada espera pela rede. Cada alteração entra em uma
// fila de envio e é aplicada no Supabase em segundo plano. Com a fila vazia, a réplica é
// atualizada com o que está no servidor, trazendo o que foi feito em outros aparelhos.
// Conflito entre aparelhos: vale o último envio, registro a registro.
import { createMemoryDb, UNIQUES } from './memory-db.js';

export const TABLES = ['exercises', 'routines', 'workouts', 'schedule', 'measurements', 'mood_entries', 'medications', 'medication_logs', 'medication_events', 'habits', 'habit_logs', 'sleep_logs', 'user_settings', 'day_logs', 'todos', 'activity_logs', 'day_extras'];
// Tabelas com uma linha por chave natural: o envio usa essa chave, e não o id gerado no aparelho.
const NATURAL = { mood_entries: ['date'], measurements: ['date'], schedule: ['weekday'], habit_logs: ['habit_id', 'date'], sleep_logs: ['date'], user_settings: [], day_logs: ['date'], activity_logs: ['date'], day_extras: ['date'] };
const STAMPED = ['routines', 'medications', 'habits', 'todos'];
const PAGE = 1000;
const OUTDATED = ['428C9', 'PGRST204', 'PGRST205', '42P01', '42703'];
const MISSING_TABLE = ['PGRST205', '42P01'];
const isNetworkError = (error) => /fetch|network|load failed|offline|timeout/i.test(error?.message ?? '');

// Ids gerados no aparelho: inteiros aleatórios bem acima dos ids sequenciais antigos do servidor.
const randomId = () => 2 ** 40 + Math.floor(Math.random() * (2 ** 52 - 2 ** 40));
const keyOf = (table, row) => Object.fromEntries((NATURAL[table] ?? ['id']).map((k) => [k, row[k]]));
const sameKey = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sortKey = (table) => ({ schedule: 'weekday', user_settings: 'user_id' }[table] ?? 'id');
/** Forma comparável de uma tabela (ordem e ids locais de chaves naturais não contam). */
const normalize = (table, rows) => JSON.stringify(
  (rows ?? []).map((r) => { if (!NATURAL[table]) return r; const { id, ...rest } = r; return rest; })
    .map((r) => JSON.stringify(Object.keys(r).sort().map((k) => [k, r[k]]))).sort(),
);

export function createLocalDb({ kv, remote, userId, onData = () => {}, onQueue = () => {} }) {
  const prefix = `${userId}:`;
  const tables = {};
  let outbox = [];
  let meta = { pulledAt: 0, blocked: null, errors: [] };
  let inflight = 0; // quantos itens do início da fila estão sendo enviados agora
  let running = null;
  let writes = Promise.resolve();

  const persist = (names = []) => {
    const entries = [...names.map((t) => [`${prefix}t:${t}`, tables[t] ?? []]), [`${prefix}outbox`, outbox], [`${prefix}meta`, meta]];
    const snapshot = structuredClone(entries);
    writes = writes.then(() => kv.setMany(snapshot)).catch((err) => console.warn('Falha ao gravar no aparelho:', err?.message));
    return writes;
  };

  const db = createMemoryDb({
    tables,
    uniques: UNIQUES,
    newId: randomId,
    defaults: (table, row) => ({ user_id: userId, ...(STAMPED.includes(table) ? { created_at: new Date().toISOString() } : {}), ...row }),
    onWrite(table, type, rows) {
      for (const row of rows) {
        const key = keyOf(table, row);
        const op = type === 'delete' ? { table, type, key } : { table, type, key, row: structuredClone(row) };
        // Salvamentos seguidos do mesmo registro (ex.: treino em andamento) viram um único envio.
        const last = outbox.at(-1);
        if (outbox.length > inflight && last.table === table && last.type === 'upsert' && type === 'upsert' && sameKey(last.key, key)) outbox[outbox.length - 1] = op;
        else outbox.push(op);
      }
      persist([table]);
      onQueue();
    },
  });

  const call = async (query) => {
    try { return await query; } catch (err) { return { data: null, error: { message: `network: ${err?.message ?? err}` } }; }
  };
  const payload = (op) => { if (!NATURAL[op.table]) return op.row; const { id, ...rest } = op.row; return rest; };
  const conflictOf = (table) => (NATURAL[table] ? ['user_id', ...NATURAL[table]].join(',') : 'id');

  /** Envia a fila em ordem. Devolve false se parou por falta de rede ou banco desatualizado. */
  async function push() {
    let single = false;
    outbox.forEach((o) => { delete o.parked; }); // nova tentativa para o que ficou estacionado
    while (outbox.some((o) => !o.parked)) {
      // Itens estacionados vão para o fim da fila; a ordem entre os demais é mantida.
      if (outbox[0].parked) { outbox.push(outbox.shift()); continue; }
      const first = outbox[0];
      let batch = [first];
      if (first.type === 'upsert' && !single) {
        const cols = Object.keys(payload(first)).sort().join();
        for (let i = 1; i < outbox.length && batch.length < 200; i++) {
          const o = outbox[i];
          if (o.parked || o.table !== first.table || o.type !== 'upsert' || Object.keys(payload(o)).sort().join() !== cols) break;
          batch.push(o);
        }
      }
      inflight = batch.length;
      let res;
      if (first.type === 'upsert') {
        // Em um lote, só a última versão de cada registro é enviada.
        const latest = new Map(batch.map((o) => [JSON.stringify(o.key), payload(o)]));
        const rows = [...latest.values()];
        res = await call(remote.from(first.table).upsert(rows.length === 1 ? rows[0] : rows, { onConflict: conflictOf(first.table) }));
      } else {
        res = await call(remote.from(first.table).delete().match(first.key));
      }
      inflight = 0;
      if (res.error) {
        if (isNetworkError(res.error)) return false;
        if (MISSING_TABLE.includes(res.error.code)) {
          // A tabela ainda não foi criada no servidor: guarda estes itens e segue com o resto.
          batch.forEach((o) => { o.parked = true; });
          meta.blocked = 'schema';
          persist();
          continue;
        }
        if (OUTDATED.includes(res.error.code)) { meta.blocked = 'schema'; persist(); return false; }
        if (batch.length > 1) { single = true; continue; } // descobre qual registro do lote falhou
        // Registro repetido (ex.: dose já marcada em outro aparelho) não é problema; o resto fica anotado.
        if (res.error.code !== '23505') meta.errors = [...meta.errors.slice(-19), { at: new Date().toISOString(), table: first.table, message: res.error.message }];
      }
      single = false;
      outbox.splice(0, batch.length);
      persist();
    }
    if (!outbox.length) meta.blocked = null;
    return true;
  }

  /** Traz o estado do servidor. Só aplica se nada novo entrou na fila no meio do caminho. */
  async function pull() {
    const busy = () => outbox.some((o) => !o.parked);
    if (busy()) return false;
    const fresh = {};
    for (const table of TABLES) {
      const rows = [];
      for (let page = 0; ; page++) {
        const res = await call(remote.from(table).select('*').order(sortKey(table), { ascending: true }).range(page * PAGE, page * PAGE + PAGE - 1));
        if (res.error) {
          if (MISSING_TABLE.includes(res.error.code)) { rows.length = 0; rows.missing = true; break; }
          if (OUTDATED.includes(res.error.code)) { meta.blocked = 'schema'; persist(); }
          return false;
        }
        rows.push(...res.data);
        if (res.data.length < PAGE) break;
      }
      // Tabela que ainda não existe no servidor: fica valendo o que está no aparelho.
      if (rows.missing) { fresh[table] = [...(tables[table] ?? [])]; fresh[table].missing = true; meta.blocked = 'schema'; } else fresh[table] = rows;
    }
    if (busy()) return false;
    // O que está estacionado ainda não chegou ao servidor: não pode ser apagado pela cópia de lá.
    for (const t of new Set(outbox.map((o) => o.table))) fresh[t] = tables[t] ?? [];
    const changed = TABLES.filter((t) => normalize(t, fresh[t]) !== normalize(t, tables[t]));
    const missing = TABLES.some((t) => fresh[t].missing);
    for (const t of TABLES) tables[t] = fresh[t];
    if (!missing && !outbox.length) meta.blocked = null;
    meta.pulledAt = Date.now();
    await persist(TABLES);
    if (changed.length) onData(changed);
    return true;
  }

  return {
    db,
    /** Carrega do aparelho o que já estava guardado. */
    async init() {
      const keys = [...TABLES.map((t) => `${prefix}t:${t}`), `${prefix}outbox`, `${prefix}meta`];
      const values = await kv.getMany(keys);
      TABLES.forEach((t, i) => { tables[t] = values[i] ?? []; });
      outbox = values[TABLES.length] ?? [];
      meta = { pulledAt: 0, blocked: null, errors: [], ...(values[TABLES.length + 1] ?? {}) };
      return { hydrated: meta.pulledAt > 0 };
    },
    /** Envia a fila e, se tudo foi enviado, atualiza a réplica. Chamadas simultâneas compartilham a mesma execução. */
    sync() {
      running ??= (async () => {
        try { return (await push()) && (await pull()); } finally { running = null; }
      })();
      return running;
    },
    status: () => ({ pending: outbox.length, blocked: meta.blocked, errors: meta.errors, pulledAt: meta.pulledAt, hydrated: meta.pulledAt > 0 }),
    clearErrors() { meta.errors = []; return persist(); },
    /** Aguarda as gravações no aparelho terminarem (testes e saída da conta). */
    flush: () => writes,
    /** Apaga do aparelho os dados deste usuário. */
    async wipe() {
      await writes;
      TABLES.forEach((t) => { tables[t] = []; });
      outbox = [];
      meta = { pulledAt: 0, blocked: null, errors: [] };
      await kv.removePrefix(prefix);
    },
  };
}

/**
 * Cópias de OUTRAS contas guardadas neste aparelho: apaga as que não têm nada por enviar.
 * Serve para quando a sessão acaba por fora do botão Sair (outra aba, ou o Real ou o Manga no mesmo endereço)
 * ou quando outra conta entra: dado de saúde não fica legível no aparelho à toa.
 * - `keepUserId`: a conta que está entrando (a cópia dela não é tocada); nulo = ninguém entrou.
 * - Cópia com fila de envio (inclusive item estacionado) FICA, esperando a mesma conta voltar.
 * - Se não der para ler a fila, ou ela vier num formato estranho, a cópia FICA: na dúvida, não apaga.
 * Fotos de progresso (chaves "fotos:…") não passam por aqui: só existem no aparelho e apagar seria perder.
 */
export async function dropIdleCopies(kv, keepUserId = null) {
  const out = { dropped: [], kept: [] };
  let keys;
  try { keys = await kv.keys(); } catch { return { ...out, failed: true }; }
  const users = new Set();
  for (const k of keys ?? []) { const m = typeof k === 'string' ? /^([^:]+):(?:t:.+|outbox|meta)$/.exec(k) : null; if (m) users.add(m[1]); }
  for (const user of users) {
    if (keepUserId != null && user === String(keepUserId)) continue;
    let idle = false;
    try { const [outbox] = await kv.getMany([`${user}:outbox`]); idle = outbox == null || (Array.isArray(outbox) && outbox.length === 0); } catch { idle = false; }
    if (!idle) { out.kept.push(user); continue; }
    try { await kv.removePrefix(`${user}:`); out.dropped.push(user); } catch { out.kept.push(user); }
  }
  return out;
}

/** Armazenamento chave-valor em memória (testes, ou navegador sem IndexedDB). */
export function memoryKv() {
  const map = new Map();
  return {
    getMany: async (keys) => keys.map((k) => (map.has(k) ? structuredClone(map.get(k)) : undefined)),
    setMany: async (entries) => { entries.forEach(([k, v]) => map.set(k, structuredClone(v))); },
    removePrefix: async (p) => { [...map.keys()].filter((k) => k.startsWith(p)).forEach((k) => map.delete(k)); },
    keys: async () => [...map.keys()],
  };
}
