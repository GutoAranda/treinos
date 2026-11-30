import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase.js';
import { createStore } from './data/store.js';

const store = supabase ? createStore(supabase) : null;

/** Mesma interface de uma API REST, executada no navegador sobre o Supabase. */
export const api = (path, opts) => store(path, opts);
export const resetCache = () => store?.reset();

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
