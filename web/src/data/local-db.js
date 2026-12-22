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
/** Por quantos dias a cópia com alteração por enviar espera, no aparelho, a mesma conta voltar. */
export const COPY_WAIT_DAYS = 30; // suposição: aguardando decisão do dono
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
    if (!outbox.length) { meta.blocked = null; delete meta.wait; delete meta.at; } // tudo enviado: não há mais o que esperar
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
    delete meta.wait; delete meta.at; // a réplica está inteira de novo: a marca de espera (cópia enxuta) sai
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
      if (!Array.isArray(outbox)) outbox = []; // fila em formato estranho não tem como ser enviada
      meta = { pulledAt: 0, blocked: null, errors: [], ...(values[TABLES.length + 1] ?? {}) };
      // Cópia enxuta (ficou esperando a conta, ver dropIdleCopies): as tabelas saíram do aparelho e só a fila ficou.
      // O que está na fila volta para a tela a partir dela mesma; o resto vem da conta no primeiro envio, que é
      // obrigatório (pulledAt 0 = "primeiro acesso neste aparelho").
      if (meta.wait) { TABLES.forEach((t) => { tables[t] = []; }); meta.pulledAt = 0; replay(tables, outbox); }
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

/** Refaz, a partir da fila de envio, as linhas que ela carrega (cópia enxuta: as tabelas não estão mais no aparelho). */
function replay(tables, outbox) {
  for (const op of outbox) {
    if (!op || !TABLES.includes(op.table) || !op.key || typeof op.key !== 'object') continue;
    const rows = tables[op.table], i = rows.findIndex((r) => sameKey(keyOf(op.table, r), op.key));
    if (op.type === 'delete') { if (i >= 0) rows.splice(i, 1); } else if (op.row && typeof op.row === 'object') { if (i >= 0) rows[i] = structuredClone(op.row); else rows.push(structuredClone(op.row)); }
  }
}

const copyUsers = (keys) => { const users = new Set(); for (const k of keys ?? []) { const m = typeof k === 'string' ? /^([^:]+):(?:t:.+|outbox|meta|custos)$/.exec(k) : null; if (m) users.add(m[1]); } return users; };
const idleOutbox = (outbox) => outbox == null || (Array.isArray(outbox) && outbox.length === 0);
/** Fila de custos por enviar ao Real (`<conta>:custos`, ver real.js): vazia ou ausente = não deve nada. Formato estranho conta como pendência. */
const idleCosts = (c) => c == null || (typeof c === 'object' && !Array.isArray(c) && Object.keys(c).length === 0);
/** Quando a espera de uma cópia começou: a data gravada nela (se for possível), senão agora. Reler não renova. */
const waitStart = (meta, now) => (meta && meta.wait && Number.isFinite(meta.at) && meta.at > 0 && meta.at <= now ? meta.at : now);

/**
 * Cópias de OUTRAS contas guardadas neste aparelho, quando a sessão acaba por fora do botão Sair (outra aba, o Real ou
 * o Manga no mesmo endereço, sessão vencida) ou quando outra conta entra: dado de saúde não fica no aparelho à toa.
 * É a regra do Real (waitingCopy, em logic.js de lá), aplicada à réplica:
 * - `keepUserId`: a conta que está entrando (a cópia dela não é tocada); nulo = ninguém entrou.
 * - Cópia sem nada por enviar: apagada inteira (`dropped`).
 * - Cópia com fila de envio (inclusive item estacionado): fica ENXUTA (`kept`). As tabelas (treinos, humor, sono,
 *   medicações, medidas...) saem do aparelho; ficam só a fila de envio, sob o id da conta (o prefixo da chave), e a
 *   data em que a espera começou (`meta.wait`, `meta.at`). A fila carrega as linhas que faltam enviar, e só elas.
 * - Passados COPY_WAIT_DAYS dias de espera, a cópia enxuta é apagada com a fila (`expired`): a alteração se perde.
 * - Custo de tarefa por enviar ao Real (`<conta>:custos`) conta como fila de envio: a cópia fica enxuta, com a fila de
 *   custos, pelo mesmo prazo.
 * - Fila em formato estranho conta como pendência (fica, enxuta e com prazo). Se não der para LER a fila, a cópia fica
 *   como está: sem ler, não dá para saber se deve algo.
 * Fotos de progresso (chaves "fotos:…") não passam por aqui: só existem no aparelho e apagar seria perder.
 */
export async function dropIdleCopies(kv, keepUserId = null, now = Date.now()) {
  const out = { dropped: [], kept: [] };
  let keys;
  try { keys = await kv.keys(); } catch { return { ...out, failed: true }; }
  for (const user of copyUsers(keys)) {
    if (keepUserId != null && user === String(keepUserId)) continue;
    let outbox, meta, custos;
    try { [outbox, meta, custos] = await kv.getMany([`${user}:outbox`, `${user}:meta`, `${user}:custos`]); } catch { out.kept.push(user); continue; }
    // Custo de tarefa digitado e ainda não enviado ao Real também é alteração por enviar: segue a mesma regra da fila.
    const idle = idleOutbox(outbox) && idleCosts(custos);
    const at = waitStart(meta, now), expired = !idle && now - at > COPY_WAIT_DAYS * 864e5;
    if (idle || expired) {
      try { await kv.removePrefix(`${user}:`); out.dropped.push(user); if (expired) (out.expired ??= []).push(user); } catch { out.kept.push(user); }
      continue;
    }
    out.kept.push(user);
    const enxuta = meta?.wait === 1 && meta.at === at && !keys.some((k) => typeof k === 'string' && k.startsWith(`${user}:t:`));
    if (enxuta) continue;
    // Primeiro a marca com a data, depois as tabelas: se parar no meio, a próxima abertura termina o serviço.
    try { await kv.setMany([[`${user}:meta`, { pulledAt: 0, blocked: meta?.blocked ?? null, errors: [], wait: 1, at }]]); await kv.removePrefix(`${user}:t:`); } catch { (out.failedTrim ??= []).push(user); }
  }
  return out;
}

/**
 * Há cópia enxuta esperando alguma conta voltar? Devolve { until } (ms: até quando a mais antiga fica guardada) ou null.
 * Só lê. Não diz de quem é nem o que guarda: serve ao aviso da tela de entrada.
 */
export async function waitingCopies(kv, now = Date.now()) {
  let first = null;
  try {
    for (const user of copyUsers(await kv.keys())) {
      const [outbox, meta, custos] = await kv.getMany([`${user}:outbox`, `${user}:meta`, `${user}:custos`]);
      if (!meta?.wait || (idleOutbox(outbox) && idleCosts(custos))) continue;
      const at = waitStart(meta, now); if (now - at > COPY_WAIT_DAYS * 864e5) continue;
      first = first == null ? at : Math.min(first, at);
    }
  } catch { return null; }
  return first == null ? null : { until: first + COPY_WAIT_DAYS * 864e5 };
}

/** Descarta (a pedido da pessoa, na tela de entrada) as cópias enxutas que esperam conta. Não toca em cópia inteira nem em fotos. */
export async function discardWaitingCopies(kv) {
  const gone = [];
  for (const user of copyUsers(await kv.keys())) {
    const [meta] = await kv.getMany([`${user}:meta`]);
    if (meta?.wait) { await kv.removePrefix(`${user}:`); gone.push(user); }
  }
  return gone;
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
