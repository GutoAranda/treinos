import { useCallback, useEffect, useState } from 'react';

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data.auth_required) window.dispatchEvent(new Event('treinos:login'));
  if (!res.ok) {
    const err = new Error(data.error || 'Falha na comunicação com o servidor.');
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

/** Carrega dados da API; devolve { data, error, loading, reload }. */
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
