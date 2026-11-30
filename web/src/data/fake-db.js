// Imitação em memória do subconjunto do cliente Supabase usado em store.js. Só para testes.
export function createFakeDb(seed = {}) {
  const tables = structuredClone(seed);
  let nextId = 1000;
  const state = { offline: false }; // simula queda de rede
  const uniques = {
    workouts: (r, rows) => !r.finished_at && rows.some((o) => o !== r && !o.finished_at),
    habit_logs: (r, rows) => rows.some((o) => o !== r && o.habit_id === r.habit_id && o.date === r.date),
    medication_logs: (r, rows) => !!r.slot && rows.some((o) => o !== r && o.medication_id === r.medication_id && o.date === r.date && o.slot === r.slot),
  };

  const from = (table) => {
    tables[table] ??= [];
    const q = { op: 'select', filters: [], order: null, payload: null, conflict: null, single: null };
    const match = (row) => q.filters.every((f) => f(row));
    const exec = () => {
      if (state.offline) return { data: null, error: { message: 'TypeError: Failed to fetch' } };
      const rows = tables[table];
      let out;
      if (q.op === 'select') out = rows.filter(match);
      else if (q.op === 'insert' || q.op === 'upsert') {
        out = [];
        for (const item of [].concat(q.payload)) {
          const keys = q.conflict?.filter((k) => k !== 'user_id');
          const existing = q.op === 'upsert' ? rows.find((r) => keys.every((k) => r[k] === item[k])) : null;
          if (existing) { Object.assign(existing, item); out.push(existing); continue; }
          const row = { id: nextId++, user_id: 'u1', notes: '', finished_at: null, created_at: '2026-01-01T00:00:00Z', ...item };
          rows.push(row);
          if (uniques[table]?.(row, rows)) { rows.pop(); return { data: null, error: { code: '23505', message: 'duplicate' } }; }
          out.push(row);
        }
      } else if (q.op === 'update') { out = rows.filter(match); out.forEach((r) => Object.assign(r, q.payload)); }
      else if (q.op === 'delete') { out = rows.filter(match); tables[table] = rows.filter((r) => !match(r)); }
      if (q.order) out = [...out].sort((a, b) => (a[q.order.col] < b[q.order.col] ? -1 : a[q.order.col] > b[q.order.col] ? 1 : 0) * (q.order.asc ? 1 : -1));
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
      is: (c, v) => { q.filters.push((r) => (r[c] ?? null) === v); return b; },
      not: (c, _op, v) => { q.filters.push((r) => (r[c] ?? null) !== v); return b; },
      gte: (c, v) => { q.filters.push((r) => r[c] >= v); return b; },
      in: (c, vs) => { q.filters.push((r) => vs.includes(r[c])); return b; },
      order: (col, { ascending = true } = {}) => { q.order = { col, asc: ascending }; return b; },
      single: () => { q.single = 'single'; return b; },
      maybeSingle: () => { q.single = 'maybe'; return b; },
      then: (ok, fail) => Promise.resolve().then(exec).then(ok, fail),
    };
    return b;
  };
  return { from, tables, state };
}
