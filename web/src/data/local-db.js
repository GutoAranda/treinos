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

/** Identidade de um item da fila. Item de versão antiga, sem `n`, é reconhecido pelo próprio conteúdo. */
const opId = (o) => (typeof o?.n === 'string' ? o.n : `antigo:${JSON.stringify([o?.table, o?.type, o?.key, o?.row])}`);
const newN = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
const asList = (v) => (Array.isArray(v) ? v : []);
/** O que esta aba mudou e ainda não gravou no aparelho: itens novos da fila, itens que saem dela, linhas e marcas. */
const newDelta = () => ({ ops: [], gone: new Set(), rows: new Map(), meta: {} });
const applyOps = (outbox, d) => [...asList(outbox).filter((o) => !d.gone.has(opId(o))), ...d.ops];
function applyRows(table, rows, d) {
  const changes = d.rows.get(table);
  if (!changes) return asList(rows);
  const out = [], left = new Map(changes);
  for (const r of asList(rows)) { const k = JSON.stringify(keyOf(table, r)); if (!changes.has(k)) { out.push(r); continue; } const row = left.get(k); left.delete(k); if (row) out.push(row); }
  for (const row of left.values()) if (row) out.push(row);
  return out;
}
const applyMeta = (meta, d) => { const out = { pulledAt: 0, blocked: null, errors: [], ...(meta ?? {}), ...d.meta }; Object.keys(out).forEach((k) => { if (out[k] === undefined) delete out[k]; }); return out; };
/** Junta duas diferenças, a mais antiga primeiro (a gravação falhou e a pessoa já mexeu de novo). */
function joinDeltas(a, b) {
  const out = { ops: applyOps(a.ops, b), gone: new Set([...a.gone, ...b.gone]), rows: new Map(a.rows), meta: { ...a.meta, ...b.meta } };
  for (const [t, m] of b.rows) out.rows.set(t, new Map([...(out.rows.get(t) ?? []), ...m]));
  return out;
}

/**
 * Duas abas (C9). A réplica e a fila no aparelho são UMA para todas as abas da conta. Antes, cada aba regravava a fila
 * inteira a partir da própria memória, e a última que gravava apagava a alteração da outra. Agora:
 * - cada aba grava só a DIFERENÇA dela (newDelta), numa transação que lê o que está no aparelho e aplica por cima;
 * - `meta.rev` muda a cada gravação: aba que vê uma versão que não é a dela relê tudo (`refresh`);
 * - `onStored` avisa que o aparelho mudou (quem chama avisa as outras abas, que chamam `refresh`);
 * - `lock(fn)` garante um envio por vez entre as abas: sem isso, uma aba atrasada mandaria a versão velha por último.
 */
export function createLocalDb({ kv, remote, userId, onData = () => {}, onQueue = () => {}, onStored = () => {}, lock = (fn) => fn() }) {
  const prefix = `${userId}:`;
  const K = { t: (t) => `${prefix}t:${t}`, outbox: `${prefix}outbox`, meta: `${prefix}meta` };
  const ALL = [...TABLES.map(K.t), K.outbox, K.meta];
  const tables = {};
  let outbox = [];
  let meta = { pulledAt: 0, blocked: null, errors: [] };
  let delta = newDelta();
  let rev; // versão da réplica no aparelho que esta aba conhece
  let sending = new Set(); // itens da fila que estão a caminho agora
  let parked = new Set(); // itens cuja tabela ainda não existe no servidor (só nesta tentativa)
  let closed = false; // a conta saiu desta aba: nada mais é enviado nem tirado da fila
  let running = null;
  let writes = Promise.resolve();

  const queue = (job) => { const p = writes.then(job); writes = p.then(() => {}, () => {}); return p; };
  const setMeta = (patch) => { meta = applyMeta(meta, { meta: patch }); Object.assign(delta.meta, patch); };
  const isParked = (o) => parked.has(opId(o));

  /** Põe na memória o que está no aparelho, com o que esta aba ainda não gravou por cima. Devolve as tabelas que mudaram. */
  function install(values) {
    const before = TABLES.map((t) => normalize(t, tables[t]));
    const stored = asList(values[TABLES.length]); // fila em formato estranho não tem como ser enviada
    meta = applyMeta(values[TABLES.length + 1], delta);
    rev = values[TABLES.length + 1]?.rev;
    outbox = applyOps(stored, delta);
    // Cópia enxuta (ficou esperando a conta, ver dropIdleCopies): as tabelas saíram do aparelho e só a fila ficou.
    // O que está na fila volta para a tela a partir dela mesma; o resto vem da conta no primeiro envio, que é
    // obrigatório (pulledAt 0 = "primeiro acesso neste aparelho").
    if (meta.wait) { TABLES.forEach((t) => { tables[t] = []; }); meta.pulledAt = 0; replay(tables, outbox); } else TABLES.forEach((t, i) => { tables[t] = applyRows(t, values[i], delta); });
    return TABLES.filter((t, i) => normalize(t, tables[t]) !== before[i]);
  }
  const reload = async () => { const changed = install(await kv.getMany(ALL)); if (changed.length) onData(changed); };

  /** Grava no aparelho a diferença desta aba. Se outra aba gravou no meio, traz o que ela fez. */
  const persist = () => queue(async () => {
    const d = delta, names = [...d.rows.keys()];
    if (!d.ops.length && !d.gone.size && !names.length && !Object.keys(d.meta).length) return;
    delta = newDelta();
    const next = newN(); let foreign = false;
    try {
      await kv.update([K.outbox, K.meta, ...names.map(K.t)], ([ob, mt, ...rows]) => {
        foreign = mt?.rev !== rev;
        return structuredClone([...names.map((t, i) => [K.t(t), applyRows(t, rows[i], d)]), [K.outbox, applyOps(ob, d)], [K.meta, { ...applyMeta(mt, d), rev: next }]]);
      });
    } catch (err) { delta = joinDeltas(d, delta); console.warn('Falha ao gravar no aparelho:', err?.message); return; } // sem espaço: segue na memória e tenta na próxima
    rev = next;
    onStored();
    if (foreign) await reload();
  }).catch((err) => console.warn('Falha ao ler o aparelho:', err?.message));

  /** Outra aba pode ter gravado: se a versão no aparelho não é a que esta aba conhece, relê. Nunca lança. */
  const refresh = () => queue(async () => {
    const [m] = await kv.getMany([K.meta]);
    if (m?.rev !== rev) await reload();
  }).catch(() => {});

  const db = createMemoryDb({
    tables,
    uniques: UNIQUES,
    newId: randomId,
    defaults: (table, row) => ({ user_id: userId, ...(STAMPED.includes(table) ? { created_at: new Date().toISOString() } : {}), ...row }),
    onWrite(table, type, rows) {
      if (!delta.rows.has(table)) delta.rows.set(table, new Map());
      for (const row of rows) {
        const key = keyOf(table, row);
        const op = type === 'delete' ? { n: newN(), table, type, key } : { n: newN(), table, type, key, row: structuredClone(row) };
        delta.rows.get(table).set(JSON.stringify(key), type === 'delete' ? null : structuredClone(row));
        // Salvamentos seguidos do mesmo registro (ex.: treino em andamento) viram um único envio.
        const last = outbox.at(-1);
        if (last && !sending.has(opId(last)) && last.table === table && last.type === 'upsert' && type === 'upsert' && sameKey(last.key, key)) dequeue([last]);
        outbox.push(op);
        delta.ops.push(op);
      }
      persist();
      onQueue();
    },
  });
  /** Tira itens da fila (enviados, ou trocados por uma versão mais nova). */
  function dequeue(ops) {
    const ids = new Set(ops.map(opId));
    outbox = outbox.filter((o) => !ids.has(opId(o)));
    delta.ops = delta.ops.filter((o) => !ids.has(opId(o)));
    ids.forEach((id) => delta.gone.add(id));
  }

  const call = async (query) => {
    try { return await query; } catch (err) { return { data: null, error: { message: `network: ${err?.message ?? err}` } }; }
  };
  const payload = (op) => { if (!NATURAL[op.table]) return op.row; const { id, ...rest } = op.row; return rest; };
  const conflictOf = (table) => (NATURAL[table] ? ['user_id', ...NATURAL[table]].join(',') : 'id');

  /** Envia a fila em ordem. Devolve false se parou por falta de rede ou banco desatualizado. */
  async function push() {
    let single = false;
    parked = new Set(); // nova tentativa para o que ficou estacionado
    for (;;) {
      if (closed) return false;
      // Itens estacionados ficam para depois; a ordem entre os demais é mantida.
      const free = outbox.filter((o) => !isParked(o));
      if (!free.length) break;
      const first = free[0];
      let batch = [first];
      if (first.type === 'upsert' && !single) {
        const cols = Object.keys(payload(first)).sort().join();
        for (let i = 1; i < free.length && batch.length < 200; i++) {
          const o = free[i];
          if (o.table !== first.table || o.type !== 'upsert' || Object.keys(payload(o)).sort().join() !== cols) break;
          batch.push(o);
        }
      }
      sending = new Set(batch.map(opId));
      let res;
      if (first.type === 'upsert') {
        // Em um lote, só a última versão de cada registro é enviada.
        const latest = new Map(batch.map((o) => [JSON.stringify(o.key), payload(o)]));
        const rows = [...latest.values()];
        res = await call(remote.from(first.table).upsert(rows.length === 1 ? rows[0] : rows, { onConflict: conflictOf(first.table) }));
      } else {
        res = await call(remote.from(first.table).delete().match(first.key));
      }
      sending = new Set();
      if (res.error) {
        // A sessão acabou no meio (a conta saiu, aqui ou em outra aba): recusa não é resposta, a fila fica como está.
        if (closed || res.status === 401 || isNetworkError(res.error)) return false;
        if (MISSING_TABLE.includes(res.error.code)) {
          // A tabela ainda não foi criada no servidor: guarda estes itens e segue com o resto.
          batch.forEach((o) => parked.add(opId(o)));
          setMeta({ blocked: 'schema' });
          persist();
          continue;
        }
        if (OUTDATED.includes(res.error.code)) { setMeta({ blocked: 'schema' }); persist(); return false; }
        if (batch.length > 1) { single = true; continue; } // descobre qual registro do lote falhou
        // Registro repetido (ex.: dose já marcada em outro aparelho) não é problema; o resto fica anotado.
        if (res.error.code !== '23505') setMeta({ errors: [...meta.errors.slice(-19), { at: new Date().toISOString(), table: first.table, message: res.error.message }] });
      }
      single = false;
      dequeue(batch);
      persist();
    }
    if (!outbox.length && meta.blocked) { setMeta({ blocked: null }); persist(); }
    return true;
  }

  /** Traz o estado do servidor. Só aplica se nada novo entrou na fila (desta ou de outra aba) no meio do caminho. */
  async function pull() {
    const busy = () => closed || outbox.some((o) => !isParked(o));
    await writes;
    if (busy()) return false;
    const fresh = {}, missing = new Set();
    for (const table of TABLES) {
      const rows = [];
      for (let page = 0; ; page++) {
        const res = await call(remote.from(table).select('*').order(sortKey(table), { ascending: true }).range(page * PAGE, page * PAGE + PAGE - 1));
        if (res.error) {
          if (MISSING_TABLE.includes(res.error.code)) { rows.length = 0; missing.add(table); break; }
          if (OUTDATED.includes(res.error.code)) { setMeta({ blocked: 'schema' }); persist(); }
          return false;
        }
        rows.push(...res.data);
        if (res.data.length < PAGE) break;
      }
      fresh[table] = rows;
    }
    return queue(async () => {
      // Outra aba gravou enquanto a resposta vinha (ou saiu da conta e apagou tudo): o que chegou já é velho.
      let stale = false, changed = [];
      const next = newN();
      const apply = ([mt]) => {
        stale = busy() || mt?.rev !== rev;
        if (stale) return null;
        // Tabela que ainda não existe no servidor, ou com item estacionado: fica valendo o que está no aparelho.
        for (const t of new Set([...missing, ...outbox.map((o) => o.table)])) fresh[t] = tables[t] ?? [];
        changed = TABLES.filter((t) => normalize(t, fresh[t]) !== normalize(t, tables[t]));
        const whole = !mt?.pulledAt || mt.wait; // primeira carga, ou cópia enxuta: o aparelho não tem as tabelas
        // A réplica está inteira de novo: a marca de espera (cópia enxuta) sai.
        meta = applyMeta(mt, { meta: { ...delta.meta, wait: undefined, at: undefined, pulledAt: Date.now(), blocked: missing.size ? 'schema' : outbox.length ? meta.blocked : null } });
        if (whole || changed.length || mt.blocked !== meta.blocked) meta.rev = next;
        return structuredClone([...(whole ? TABLES : changed).map((t) => [K.t(t), fresh[t]]), [K.meta, meta]]);
      };
      let stored = true, ran = false;
      try { await kv.update([K.meta], (v) => { ran = true; return apply(v); }); } catch (err) {
        stored = false; console.warn('Falha ao gravar no aparelho:', err?.message);
        if (!ran) apply([{ ...meta, rev }]); // aparelho sem armazenamento: vale ao menos na memória
      }
      if (stale) { const [m] = await kv.getMany([K.meta]); if (m?.rev !== rev) await reload(); return false; }
      for (const t of TABLES) tables[t] = applyRows(t, fresh[t], delta); // o que a pessoa fez durante a gravação fica por cima
      if (stored && meta.rev === next) { rev = next; onStored(); }
      if (changed.length) onData(changed);
      return true;
    });
  }

  return {
    db,
    /** Carrega do aparelho o que já estava guardado. */
    async init() {
      install(await kv.getMany(ALL));
      return { hydrated: meta.pulledAt > 0 };
    },
    refresh,
    /** Envia a fila e, se tudo foi enviado, atualiza a réplica. Chamadas simultâneas compartilham a mesma execução. */
    sync() {
      running ??= (async () => {
        try { return await lock(async () => { await refresh(); return (await push()) && (await pull()); }); } finally { running = null; }
      })();
      return running;
    },
    status: () => ({ pending: outbox.length, blocked: meta.blocked, errors: meta.errors, pulledAt: meta.pulledAt, hydrated: meta.pulledAt > 0 }),
    clearErrors() { setMeta({ errors: [] }); return persist(); },
    /** Aguarda as gravações no aparelho terminarem (testes e saída da conta). */
    flush: () => writes,
    /** A conta saiu desta aba: um envio que ainda esteja a caminho não tira mais nada da fila. */
    close() { closed = true; },
    /** Apaga do aparelho os dados deste usuário. */
    async wipe() {
      await writes;
      TABLES.forEach((t) => { tables[t] = []; });
      outbox = []; delta = newDelta(); rev = undefined;
      meta = { pulledAt: 0, blocked: null, errors: [] };
      await kv.removePrefix(prefix);
      onStored();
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
    const control = [`${user}:outbox`, `${user}:meta`, `${user}:custos`];
    try { [outbox, meta, custos] = await kv.getMany(control); } catch { out.kept.push(user); continue; }
    // Custo de tarefa digitado e ainda não enviado ao Real também é alteração por enviar: segue a mesma regra da fila.
    const isIdle = ([ob, , cs]) => idleOutbox(ob) && idleCosts(cs), isExpired = ([, mt]) => now - waitStart(mt, now) > COPY_WAIT_DAYS * 864e5;
    const idle = isIdle([outbox, meta, custos]), at = waitStart(meta, now), expired = !idle && isExpired([outbox, meta, custos]);
    if (idle || expired) {
      // A decisão é conferida de novo na transação que apaga: outra aba pode ter gravado depois da leitura, e a alteração
      // dela sumia junto (item 17, trava 3). Se gravou, a cópia não é apagada: é enxugada, logo abaixo.
      let gone;
      try { gone = await kv.removePrefix(`${user}:`, control, (v) => isIdle(v) || isExpired(v)); } catch { out.kept.push(user); continue; }
      if (gone) { out.dropped.push(user); if (expired) (out.expired ??= []).push(user); continue; }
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
 * LEO-17: sair pelo botão apaga do aparelho só o que a pessoa viu no aviso e aceitou perder. Sem internet a saída pode
 * levar meio minuto; o que outra aba guardar nesse tempo não estava no aviso. O retrato diz o que esperava envio na hora
 * do aviso: cada item da fila e cada custo de tarefa (com a hora do pedido). Se não der para ler, nada foi visto.
 */
const itensDaFila = (outbox, custos) => [...(Array.isArray(outbox) ? outbox : []).map((o) => `item ${opId(o)}`), ...(custos && typeof custos === 'object' ? Object.entries(custos) : []).map(([k, p]) => `custo ${k} ${p?.at} ${p?.v}`)];
export async function retratoDaFila(kv, userId) {
  try { return new Set(itensDaFila(...await kv.getMany([`${userId}:outbox`, `${userId}:custos`]))); } catch { return new Set(); }
}
/**
 * Fim da saída pelo botão. Se tudo o que espera envio estava no retrato, apaga a conta inteira do aparelho. Se apareceu
 * algo depois, a fila fica inteira, na ordem (um item novo pode depender de um anterior), e quem chama enxuga o resto com
 * dropIdleCopies. A leitura e a decisão são uma transação só: outra aba não grava no meio. Devolve se apagou.
 */
export async function apagarAceitos(kv, userId, aceitos) {
  return kv.removePrefix(`${userId}:`, [`${userId}:outbox`, `${userId}:custos`], ([outbox, custos]) => (idleOutbox(outbox) || Array.isArray(outbox)) && itensDaFila(outbox, custos).every((x) => aceitos?.has(x)));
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
    /** Lê `keys`, entrega os valores a `fn` e grava as entradas que ela devolver (nulo = nada), sem ninguém no meio. */
    update: async (keys, fn) => { const out = fn(keys.map((k) => (map.has(k) ? structuredClone(map.get(k)) : undefined))); (out ?? []).forEach(([k, v]) => map.set(k, structuredClone(v))); },
    /** Com `keys` e `ok`: só apaga se `ok(valores de keys)` disser que sim, sem ninguém no meio. Devolve se apagou. */
    removePrefix: async (p, keys = [], ok = () => true) => {
      if (keys.length && !ok(keys.map((k) => (map.has(k) ? structuredClone(map.get(k)) : undefined)))) return false;
      [...map.keys()].filter((k) => k.startsWith(p)).forEach((k) => map.delete(k)); return true;
    },
    keys: async () => [...map.keys()],
  };
}
