import { setPhotoUser } from './photos.js';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase.js';
import { createStore } from './data/store.js';
import { apagarAceitos, createLocalDb, dropIdleCopies, retratoDaFila, waitingCopies, discardWaitingCopies } from './data/local-db.js';
import { idbKv } from './data/idb-kv.js';
import { sessaoGuardada } from './vizinhos.js';
import { avisarAbas, ouvirAbas, umaPorVez } from './abas.js';

// Local-first: o app lê e grava em uma réplica no aparelho (IndexedDB); a sincronização com o
// Supabase acontece em segundo plano. Ver data/local-db.js.
const kv = idbKv();
let local = null;
let conta = null;
let store = null;
let syncTimer = null;
const emit = (name) => window.dispatchEvent(new Event(name));
const EMPTY = { pending: 0, blocked: null, errors: [], pulledAt: 0, hydrated: false };

/** Mesma interface de uma API REST, executada no aparelho. */
export const api = (path, opts) => store(path, opts);
export const syncStatus = () => local?.status() ?? EMPTY;

/** Envia o que está na fila e busca novidades. Nunca lança: sem rede, tenta de novo depois. */
export async function syncNow() {
  if (!local) return EMPTY;
  const faltava = syncStatus().pending;
  try { await local.sync(); } catch (err) { console.warn('Falha ao sincronizar:', err.message); }
  if (syncStatus().pending < faltava) emit('treinos:enviado'); // o Real, se estiver aberto ao lado, olha a conta já (aovivo.js)
  emit('treinos:sync');
  return syncStatus();
}

/** Traz para esta aba o que outra aba gravou no aparelho. Não usa a rede. */
export async function relerAparelho() { await local?.refresh(); emit('treinos:sync'); return syncStatus(); }
ouvirAbas('replica', (id) => { if (local && id === conta) relerAparelho(); });

/** Abre a réplica do usuário. Devolve se já havia dados no aparelho. */
export async function setUser(id) {
  setPhotoUser(id?.id ?? id);
  clearTimeout(syncTimer);
  // Troca de conta ou saída: espera a réplica anterior terminar de gravar, para nada reaparecer depois de uma limpeza.
  local?.close();
  await local?.flush().catch(() => {});
  if (!id || !supabase) { local = null; store = null; conta = null; return EMPTY; }
  const mine = createLocalDb({
    kv,
    remote: supabase,
    userId: id,
    // Chegaram dados de outro aparelho: as telas recarregam.
    onData: () => { store?.reset(); emit('treinos:data'); },
    // Algo foi gravado: envia em seguida, juntando alterações próximas.
    onQueue: () => { emit('treinos:sync'); clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, 1500); },
    // Duas abas: a réplica no aparelho é uma só. Gravou, avisa as outras; e só uma envia por vez.
    onStored: () => avisarAbas('replica', id),
    lock: (fn) => umaPorVez('envio', fn),
  });
  await mine.init();
  local = mine;
  conta = String(id);
  store = createStore(mine.db);
  await adoptLegacy(id);
  return syncStatus();
}

/** Versão anterior guardava treinos não enviados no localStorage: traz para a réplica e limpa. */
async function adoptLegacy(id) {
  try {
    const prefix = `treinos:${id}:`;
    const read = (k) => JSON.parse(localStorage.getItem(prefix + k) ?? 'null');
    const draft = read('draft');
    const rows = [...(read('pending') ?? []), ...(draft?.dirty ? [draft] : [])];
    for (const w of rows) {
      const row = { routine_id: w.routine_id ?? null, name: w.name, notes: w.notes ?? '', started_at: w.started_at, finished_at: w.finished_at ?? null, exercises: w.exercises };
      if (w.id) await local.db.from('workouts').upsert({ ...row, id: w.id }, { onConflict: 'id' });
      else await local.db.from('workouts').insert(row);
    }
    Object.keys(localStorage).filter((k) => k.startsWith(prefix)).forEach((k) => localStorage.removeItem(k));
  } catch { /* nada a migrar */ }
}

export const clearSyncErrors = async () => { await local?.clearErrors(); emit('treinos:sync'); };

/**
 * Saída pelo botão, com a sessão já encerrada: apaga do aparelho a réplica e as filas desta conta. Recebe o id porque,
 * depois do SIGNED_OUT, a réplica já saiu da memória. Fotos de progresso (`fotos:…`) só existem no aparelho: ficam.
 * `aceitos` é o retrato da fila na hora do aviso (retratoSaida): se outra aba guardou algo depois, a fila fica (LEO-17).
 */
export const retratoSaida = (id) => retratoDaFila(kv, id);
export async function wipeAccount(id, aceitos) {
  if (!id) return;
  try { await apagarAceitos(kv, id, aceitos); avisarAbas('replica', id); } catch { /* fica para dropOtherCopies, na próxima abertura sem sessão */ }
}

/**
 * Ao abrir sem sessão, ou com outra conta: apaga do aparelho as réplicas de outras contas que não têm nada por enviar.
 * Réplica com alteração não enviada fica enxuta (só a fila de envio, com dono e data), esperando a mesma conta por
 * prazo limitado; vencido o prazo, é apagada (data/local-db.js, dropIdleCopies). As do Real e do Manga ficam com vizinhos.js.
 * Sem conta entrando (`keepId` nulo), só limpa se a sessão foi de fato encerrada: sessão guardada que apenas não
 * conseguiu se renovar (sem rede) não é saída.
 */
export async function dropOtherCopies(keepId = null) {
  if (!keepId && sessaoGuardada() !== false) return null;
  try { return await dropIdleCopies(kv, keepId); } catch { return null; }
}

/** Aviso da tela de entrada: há alteração deste aparelho esperando a conta voltar? { until } ou null. Só lê. */
export async function waitingCopy() { return waitingCopies(kv); }
/** A pessoa mandou descartar, na tela de entrada, o que esperava a conta. */
export async function discardWaiting() { try { return await discardWaitingCopies(kv); } catch { return null; } }

/** Carrega dados; devolve { data, error, loading, reload }. Recarrega quando chegam dados de outro aparelho. */
export function useLoad(path, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const load = useCallback(() => {
    let alive = true;
    api(path)
      .then((data) => alive && setState({ data, error: null, loading: false }))
      .catch((error) => alive && setState({ data: null, error, loading: false }));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(() => load(), [load]);
  useEffect(() => {
    window.addEventListener('treinos:data', load);
    return () => window.removeEventListener('treinos:data', load);
  }, [load]);
  return { ...state, reload: load };
}

/** Inicia um treino e navega para a tela de registro. */
export async function startWorkout(routineId) {
  try {
    await api('/workouts', { method: 'POST', body: { routine_id: routineId ?? null } });
  } catch (err) {
    if (err.status !== 409) throw err; // 409: já há um treino em andamento; apenas abre
  }
  window.location.hash = '#/treino';
}
