// Banco em memória com a mesma interface de consulta do cliente Supabase (o subconjunto que o app usa).
// É a base da réplica local do aparelho (local-db.js) e do servidor simulado dos testes (fake-db.js).

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * @param tables   objeto { tabela: linhas[] }, alterado no lugar
 * @param uniques  { tabela: (linha, linhas) => true se violar unicidade }
 * @param defaults (tabela, linha) => linha com valores padrão
 * @param newId    () => id para linhas novas
 * @param onWrite  (tabela, 'upsert' | 'delete', linhas) após cada alteração
 * @param before   () => erro para devolver sem executar (simula falha de rede), ou nulo
 */
export function createMemoryDb({ tables = {}, uniques = {}, defaults = (_t, row) => row, newId, onWrite = () => {}, before = () => null } = {}) {
  const from = (table) => {
    tables[table] ??= [];
    const q = { op: 'select', filters: [], order: null, range: null, payload: null, conflict: null, single: null };
    const match = (row) => q.filters.every((f) => f(row));
    const exec = () => {
      const blocked = before();
      if (blocked) return { data: null, error: blocked };
      const rows = tables[table];
      let out;
      if (q.op === 'select') out = rows.filter(match);
      else if (q.op === 'insert' || q.op === 'upsert') {
        out = [];
        for (const item of [].concat(q.payload)) {
          const keys = q.conflict?.filter((k) => k !== 'user_id');
          const existing = q.op === 'upsert' ? rows.find((r) => keys.every((k) => r[k] === item[k])) : null;
          if (existing) { Object.assign(existing, item); out.push(existing); continue; }
          const row = defaults(table, { id: newId(), ...item });
          if (uniques[table]?.(row, rows)) return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
          rows.push(row);
          out.push(row);
        }
        if (out.length) onWrite(table, 'upsert', out);
      } else if (q.op === 'update') {
        out = rows.filter(match);
        out.forEach((r) => Object.assign(r, q.payload));
        if (out.length) onWrite(table, 'upsert', out);
      } else if (q.op === 'delete') {
        out = rows.filter(match);
        tables[table] = rows.filter((r) => !match(r));
        if (out.length) onWrite(table, 'delete', out);
      }
      if (q.order) out = [...out].sort((a, b) => cmp(a[q.order.col], b[q.order.col]) * (q.order.asc ? 1 : -1));
      if (q.range) out = out.slice(q.range[0], q.range[1] + 1);
      out = structuredClone(out);
      if (q.single === 'single') return out.length === 1 ? { data: out[0], error: null } : { data: null, error: { code: 'PGRST116', message: 'no rows' } };
      if (q.single === 'maybe') return { data: out[0] ?? null, error: null };
      return { data: out, error: null };
    };
    const b = {
      select: () => b,
      insert: (p) => { q.op = 'insert'; q.payload = p; return b; },
      upsert: (p, { onConflict }) => { q.op = 'upsert'; q.payload = p; q.conflict = onConflict.split(','); return b; },
      update: (p) => { q.op = 'update'; q.payload = p; return b; },
      delete: () => { q.op = 'delete'; return b; },
      eq: (c, v) => { q.filters.push((r) => r[c] === v); return b; },
      match: (obj) => { q.filters.push((r) => Object.entries(obj).every(([c, v]) => r[c] === v)); return b; },
      is: (c, v) => { q.filters.push((r) => (r[c] ?? null) === v); return b; },
      not: (c, _op, v) => { q.filters.push((r) => (r[c] ?? null) !== v); return b; },
      in: (c, vs) => { q.filters.push((r) => vs.includes(r[c])); return b; },
      gte: (c, v) => { q.filters.push((r) => r[c] >= v); return b; },
      order: (col, { ascending = true } = {}) => { q.order = { col, asc: ascending }; return b; },
      range: (a, z) => { q.range = [a, z]; return b; },
      single: () => { q.single = 'single'; return b; },
      maybeSingle: () => { q.single = 'maybe'; return b; },
      then: (ok, fail) => Promise.resolve().then(exec).then(ok, fail),
    };
    return b;
  };
  return { from, tables };
}

/** Regras de unicidade que valem tanto no aparelho quanto no servidor. */
export const UNIQUES = {
  medication_logs: (r, rows) => !!r.slot && rows.some((o) => o.medication_id === r.medication_id && o.date === r.date && o.slot === r.slot),
  habit_logs: (r, rows) => rows.some((o) => o.habit_id === r.habit_id && o.date === r.date),
};
