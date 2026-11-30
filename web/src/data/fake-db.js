// Servidor simulado para os testes: mesmo motor em memória, com ids sequenciais e queda de rede sob demanda.
import { createMemoryDb, UNIQUES } from './memory-db.js';

export function createFakeDb(seed = {}) {
  let nextId = 1000;
  const state = { offline: false, calls: 0 };
  const db = createMemoryDb({
    tables: structuredClone(seed),
    uniques: UNIQUES,
    newId: () => nextId++,
    defaults: (_table, row) => ({ user_id: 'u1', notes: '', finished_at: null, created_at: '2026-01-01T00:00:00Z', ...row }),
    before: () => { state.calls += 1; return state.offline ? { message: 'TypeError: Failed to fetch' } : null; },
  });
  return { ...db, state };
}
