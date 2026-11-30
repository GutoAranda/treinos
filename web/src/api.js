import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase.js';
import { createStore } from './data/store.js';

// Dados guardados no aparelho, separados por usuário: cópia das leituras (para uso sem internet),
// o treino em andamento e os treinos que aguardam envio.
let userId = null;
const prefix = () => `treinos:${userId}:`;
const storage = {
  get(key) {
    try { const v = localStorage.getItem(prefix() + key); return v == null ? undefined : JSON.parse(v); } catch { return undefined; }
  },
  set(key, value) { try { localStorage.setItem(prefix() + key, JSON.stringify(value)); } catch { /* cheio ou indisponível */ } },
  remove(key) { try { localStorage.removeItem(prefix() + key); } catch { /* indisponível */ } },
};

const store = supabase ? createStore(supabase, storage) : null;

/** Mesma interface de uma API REST, executada no navegador sobre o Supabase. */
export const api = (path, opts) => store(path, opts);
export const setUser = (id) => { userId = id; store?.reset(); };
export const syncStatus = () => (store && userId ? store.status() : { pending: 0, unsent: false });

/** Envia treinos pendentes. Nunca lança: sem rede, apenas tenta de novo depois. */
export async function syncNow() {
  if (!store || !userId) return syncStatus();
  try { await store.sync(); } catch (err) { console.warn('Falha ao sincronizar:', err.message); }
  window.dispatchEvent(new Event('treinos:sync'));
  return syncStatus();
}

/** Ao sair: apaga do aparelho a cópia das leituras (dados de saúde), mas mantém o que ainda não foi enviado. */
export function clearReadCache() {
  try {
    const p = `${prefix()}q:`;
    Object.keys(localStorage).filter((k) => k.startsWith(p)).forEach((k) => localStorage.removeItem(k));
  } catch { /* indisponível */ }
}

/** Carrega dados; devolve { data, error, loading, reload }. */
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
