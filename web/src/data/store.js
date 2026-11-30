// Camada de dados: mesmas rotas que as telas já usam, executadas direto no Supabase.
import {
  AppError, EQUIPMENT, MUSCLE_GROUPS, cleanExercise, cleanRoutine, cleanWorkoutExercises,
  exerciseStats, hydrateWorkout, muscleSets, num, str, summarize, timesDone,
} from './logic.js';

export function createStore(db) {
  // Listas pequenas e muito relidas ficam em memória; qualquer escrita relacionada as invalida.
  const cache = { exercises: null, finished: null };

  const run = async (query) => {
    const { data, error } = await query;
    if (error) {
      if (error.code === '23505') throw new AppError(409, 'Registro duplicado.', { code: error.code });
      const offline = /fetch|network/i.test(error.message ?? '');
      throw new AppError(offline ? 503 : 500, offline ? 'Sem conexão com o servidor. Verifique a internet.' : `Erro no banco de dados: ${error.message}`);
    }
    return data;
  };

  const exercises = async () => {
    cache.exercises ??= (await run(db.from('exercises').select('*').order('name'))).map((e) => ({ ...e, is_custom: e.user_id ? 1 : 0 }));
    return cache.exercises;
  };
  const exMap = async () => new Map((await exercises()).map((e) => [e.id, e]));
  const finished = async () => {
    cache.finished ??= await run(db.from('workouts').select('*').not('finished_at', 'is', null).order('started_at', { ascending: false }));
    return cache.finished;
  };
  const routineRows = () => run(db.from('routines').select('*').order('name'));
  const hydrateRoutine = (r, exById, done) => ({
    ...r,
    exercises: r.exercises.map((x) => ({ ...x, name: exById.get(x.exercise_id)?.name ?? 'Exercício removido', muscle_group: exById.get(x.exercise_id)?.muscle_group ?? 'Outro' })),
    last_done: done.find((w) => w.routine_id === r.id)?.started_at ?? null,
  });
  const getRoutine = async (id) => {
    const r = await run(db.from('routines').select('*').eq('id', id).maybeSingle());
    if (!r) throw new AppError(404, 'Rotina não encontrada.');
    return hydrateRoutine(r, await exMap(), await finished());
  };
  const getWorkout = async (id) => {
    const w = await run(db.from('workouts').select('*').eq('id', id).maybeSingle());
    if (!w) throw new AppError(404, 'Treino não encontrado.');
    return hydrateWorkout(w, await exMap(), await finished());
  };
  const nameTaken = async (name, exceptId) =>
    (await exercises()).some((e) => e.id !== exceptId && e.name.toLowerCase() === name.toLowerCase());

  const routes = [
    ['GET', 'meta', () => ({ muscle_groups: MUSCLE_GROUPS, equipment: EQUIPMENT })],

    // ---------- Exercícios ----------
    ['GET', 'exercises', async () => {
      const done = timesDone(await finished());
      return (await exercises()).map((e) => ({ ...e, times_done: done.get(e.id) ?? 0 }));
    }],
    ['POST', 'exercises', async ({ body }) => {
      const e = cleanExercise(body);
      if (await nameTaken(e.name)) throw new AppError(409, 'Já existe um exercício com esse nome.');
      const row = await run(db.from('exercises').insert(e).select().single());
      cache.exercises = null;
      return { ...row, is_custom: 1 };
    }],
    ['PUT', 'exercises/:id', async ({ id, body }) => {
      const e = cleanExercise(body);
      const current = (await exMap()).get(id);
      if (!current) throw new AppError(404, 'Exercício não encontrado.');
      if (!current.is_custom) throw new AppError(403, 'Exercícios da biblioteca padrão não podem ser alterados.');
      if (await nameTaken(e.name, id)) throw new AppError(409, 'Já existe um exercício com esse nome.');
      const row = await run(db.from('exercises').update(e).eq('id', id).select().single());
      cache.exercises = null;
      return { ...row, is_custom: 1 };
    }],
    ['DELETE', 'exercises/:id', async ({ id }) => {
      const current = (await exMap()).get(id);
      if (current && !current.is_custom) throw new AppError(403, 'Exercícios da biblioteca padrão não podem ser excluídos.');
      const uses = (list) => list.some((r) => r.exercises.some((x) => x.exercise_id === id));
      const active = await run(db.from('workouts').select('*').is('finished_at', null).maybeSingle());
      if (uses(await finished()) || uses(await routineRows()) || (active && uses([active]))) {
        throw new AppError(409, 'Exercício em uso em rotinas ou treinos; não pode ser excluído.');
      }
      await run(db.from('exercises').delete().eq('id', id));
      cache.exercises = null;
      return null;
    }],
    ['GET', 'exercises/:id/stats', async ({ id }) => {
      const exercise = (await exMap()).get(id);
      if (!exercise) throw new AppError(404, 'Exercício não encontrado.');
      return { exercise, ...exerciseStats(id, await finished()) };
    }],

    // ---------- Rotinas ----------
    ['GET', 'routines', async () => {
      const [rows, exById, done] = await Promise.all([routineRows(), exMap(), finished()]);
      return rows.map((r) => hydrateRoutine(r, exById, done));
    }],
    ['GET', 'routines/:id', ({ id }) => getRoutine(id)],
    ['POST', 'routines', async ({ body }) => {
      const row = await run(db.from('routines').insert(cleanRoutine(body, await exMap())).select().single());
      return getRoutine(row.id);
    }],
    ['PUT', 'routines/:id', async ({ id, body }) => {
      await getRoutine(id);
      await run(db.from('routines').update(cleanRoutine(body, await exMap())).eq('id', id).select().single());
      return getRoutine(id);
    }],
    ['DELETE', 'routines/:id', async ({ id }) => {
      await run(db.from('routines').delete().eq('id', id));
      cache.finished = null; // routine_id dos treinos passa a nulo
      return null;
    }],

    // ---------- Treinos ----------
    ['GET', 'workouts', async () => {
      const exById = await exMap();
      return (await finished()).map((w) => summarize(w, exById));
    }],
    ['GET', 'workouts/active', async () => {
      const w = await run(db.from('workouts').select('*').is('finished_at', null).maybeSingle());
      return w ? hydrateWorkout(w, await exMap(), await finished()) : null;
    }],
    ['GET', 'workouts/:id', ({ id }) => getWorkout(id)],
    // Inicia um treino (vazio ou a partir de uma rotina). Só pode haver um em andamento.
    ['POST', 'workouts', async ({ body }) => {
      const active = await run(db.from('workouts').select('*').is('finished_at', null).maybeSingle());
      if (active) throw new AppError(409, 'Já existe um treino em andamento.', { id: active.id });
      const routine = body.routine_id ? await getRoutine(body.routine_id) : null;
      const row = await run(db.from('workouts').insert({
        routine_id: routine?.id ?? null,
        name: routine?.name ?? 'Treino livre',
        started_at: new Date().toISOString(),
        exercises: (routine?.exercises ?? []).map((x) => ({
          exercise_id: x.exercise_id,
          rest_seconds: x.rest_seconds,
          notes: x.target_reps ? `Meta: ${x.target_sets} × ${x.target_reps}` : '',
          sets: Array.from({ length: x.target_sets }, () => ({ type: 'normal', weight: null, reps: null, done: false })),
        })),
      }).select().single());
      return getWorkout(row.id);
    }],
    // Salva o treino inteiro. Com finish=true, conclui e descarta séries não marcadas.
    ['PUT', 'workouts/:id', async ({ id, body }) => {
      const w = await run(db.from('workouts').select('*').eq('id', id).maybeSingle());
      if (!w) throw new AppError(404, 'Treino não encontrado.');
      const finishing = !!body.finish && !w.finished_at;
      const list = cleanWorkoutExercises(body.exercises, await exMap(), { onlyDone: finishing || !!w.finished_at });
      if (finishing && list.length === 0) throw new AppError(400, 'Marque ao menos uma série como concluída antes de finalizar.');
      const patch = { name: str(body.name, 80) || w.name, notes: str(body.notes, 1000), exercises: list };
      if (finishing) patch.finished_at = new Date().toISOString();
      await run(db.from('workouts').update(patch).eq('id', id).select().single());
      if (finishing || w.finished_at) cache.finished = null;
      return getWorkout(id);
    }],
    ['DELETE', 'workouts/:id', async ({ id }) => {
      await run(db.from('workouts').delete().eq('id', id));
      cache.finished = null;
      return null;
    }],
    ['GET', 'stats/muscles', async ({ query }) => muscleSets(await finished(), await exMap(), query.get('since'))],

    // ---------- Plano semanal ----------
    ['GET', 'schedule', async () => {
      const [rows, routines] = await Promise.all([run(db.from('schedule').select('*').order('weekday')), routineRows()]);
      const names = new Map(routines.map((r) => [r.id, r.name]));
      return rows.filter((s) => names.has(s.routine_id)).map((s) => ({ weekday: s.weekday, routine_id: s.routine_id, routine_name: names.get(s.routine_id) }));
    }],
    ['PUT', 'schedule', async ({ body }) => {
      const days = body.days ?? {};
      const keep = [];
      const clear = [];
      for (let d = 0; d <= 6; d++) (days[d] ? keep : clear).push(d);
      if (keep.length) await run(db.from('schedule').upsert(keep.map((d) => ({ weekday: d, routine_id: Number(days[d]) })), { onConflict: 'user_id,weekday' }));
      if (clear.length) await run(db.from('schedule').delete().in('weekday', clear));
      return null;
    }],

    // ---------- Medidas corporais ----------
    ['GET', 'measurements', () => run(db.from('measurements').select('*').order('date'))],
    ['POST', 'measurements', async ({ body }) => {
      const date = str(body.date, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new AppError(400, 'Data inválida.');
      const m = { date, weight_kg: num(body.weight_kg, 0, 500), body_fat: num(body.body_fat, 0, 100), waist_cm: num(body.waist_cm, 0, 300) };
      if (m.weight_kg === null && m.body_fat === null && m.waist_cm === null) throw new AppError(400, 'Informe ao menos uma medida.');
      return run(db.from('measurements').upsert(m, { onConflict: 'user_id,date' }).select().single());
    }],
    ['DELETE', 'measurements/:id', async ({ id }) => { await run(db.from('measurements').delete().eq('id', id)); return null; }],
  ].map(([method, pattern, handler]) => ({
    method,
    regex: new RegExp(`^${pattern.replace(':id', '(\\d+)')}$`),
    handler,
  }));

  /** api('/workouts/3', { method: 'PUT', body }) */
  async function api(path, { method = 'GET', body = {} } = {}) {
    const [pathname, search = ''] = path.replace(/^\//, '').split('?');
    for (const r of routes) {
      const m = r.method === method && pathname.match(r.regex);
      if (m) return r.handler({ id: m[1] ? Number(m[1]) : undefined, body, query: new URLSearchParams(search) });
    }
    throw new AppError(404, 'Rota não encontrada.');
  }

  api.reset = () => { cache.exercises = null; cache.finished = null; };
  return api;
}
