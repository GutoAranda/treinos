// Camada de dados: as rotas que as telas usam, executadas sobre um banco com a interface do Supabase.
// No app, esse banco é a réplica local do aparelho (local-db.js), que sincroniza com o servidor por conta própria;
// por isso nada aqui depende de rede.
import {
  AppError, EQUIPMENT, MUSCLE_GROUPS, cleanDate, cleanEvent, cleanExercise, cleanHabit, cleanMedication, cleanMood,
  cleanRoutine, cleanWorkoutExercises, cleanWorkoutTimes, exerciseStats, hydrateWorkout, medicationChange, muscleSets,
  num, str, suggestProgression, summarize, timesDone,
} from './logic.js';

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function createStore(db) {
  // Listas muito relidas ficam prontas em memória; qualquer escrita relacionada (ou sincronização) as invalida.
  const cache = { exercises: null, finished: null };

  const run = async (query) => {
    const { data, error } = await query;
    if (error) {
      if (error.code === '23505') throw new AppError(409, 'Registro duplicado.', { code: error.code });
      throw new AppError(500, `Erro no banco de dados: ${error.message}`);
    }
    return data;
  };
  const activeRow = () => run(db.from('workouts').select('*').is('finished_at', null).order('started_at', { ascending: false }))
    .then((rows) => rows[0] ?? null);

  const exercises = async () => {
    cache.exercises ??= (await run(db.from('exercises').select('*').order('name'))).map((e) => ({ ...e, is_custom: e.user_id ? 1 : 0 }));
    return cache.exercises;
  };
  const exMap = async () => new Map((await exercises()).map((e) => [e.id, e]));
  /** Treinos concluídos, do mais recente ao mais antigo. */
  const finished = async () => {
    cache.finished ??= await run(db.from('workouts').select('*').not('finished_at', 'is', null).order('started_at', { ascending: false }));
    return cache.finished;
  };
  const hydrate = async (w) => {
    const done = await finished();
    const h = hydrateWorkout(w, await exMap(), done);
    h.exercises.forEach((x) => { x.suggestion = suggestProgression(x.previous, x.target_reps); });
    return h;
  };
  const routineRows = () => run(db.from('routines').select('*').order('name'));
  const hydrateRoutine = (r, exById, done) => ({
    ...r,
    exercises: r.exercises.map((x) => ({ ...x, name: exById.get(x.exercise_id)?.name ?? 'Exercício removido', muscle_group: exById.get(x.exercise_id)?.muscle_group ?? 'Outro' })),
    last_done: done.find((w) => w.routine_id === r.id)?.started_at ?? null,
  });
  const getRoutine = async (id) => {
    const r = (await routineRows()).find((x) => x.id === id);
    if (!r) throw new AppError(404, 'Rotina não encontrada.');
    return hydrateRoutine(r, await exMap(), await finished());
  };
  const getWorkout = async (id) => {
    const w = await run(db.from('workouts').select('*').eq('id', id).maybeSingle());
    if (!w) throw new AppError(404, 'Treino não encontrado.');
    return hydrate(w);
  };
  const nameTaken = async (name, exceptId) =>
    (await exercises()).some((e) => e.id !== exceptId && e.name.toLowerCase() === name.toLowerCase());
  const logEvent = (medication_name, description) =>
    run(db.from('medication_events').insert({ date: today(), medication_name, description })).catch(() => {});
  const simpleDelete = (table) => async ({ id }) => { await run(db.from(table).delete().eq('id', id)); return null; };
  /** Insere e, se o registro já existir (marcação repetida), devolve nulo em vez de falhar. */
  const insertOnce = async (table, row) => {
    try { return await run(db.from(table).insert(row).select().single()); } catch (err) { if (err.status === 409) return null; throw err; }
  };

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
      const active = await activeRow();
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
      await routineRows();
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

    // ---------- Treino em andamento ----------
    ['GET', 'workouts/active', async () => {
      const w = await activeRow();
      return w ? hydrate(w) : null;
    }],
    // Inicia um treino (vazio ou a partir de uma rotina). Só pode haver um em andamento.
    ['POST', 'workouts', async ({ body }) => {
      if (await activeRow()) throw new AppError(409, 'Já existe um treino em andamento.');
      const routine = body.routine_id ? await getRoutine(Number(body.routine_id)) : null;
      const row = await run(db.from('workouts').insert({
        routine_id: routine?.id ?? null,
        name: routine?.name ?? 'Treino livre',
        notes: '',
        started_at: new Date().toISOString(),
        finished_at: null,
        exercises: (routine?.exercises ?? []).map((x) => ({
          exercise_id: x.exercise_id,
          rest_seconds: x.rest_seconds,
          notes: '',
          target_reps: x.target_reps ?? '',
          superset: !!x.superset,
          sets: Array.from({ length: x.target_sets }, () => ({ type: 'normal', weight: null, reps: null, done: false })),
        })),
      }).select().single());
      return hydrate(row);
    }],
    // Salva o treino em andamento. Com finish=true, conclui e descarta séries não marcadas.
    ['PUT', 'workouts/active', async ({ body }) => {
      const w = await activeRow();
      if (!w) throw new AppError(404, 'Nenhum treino em andamento.');
      const finishing = !!body.finish;
      const list = cleanWorkoutExercises(body.exercises, await exMap(), { onlyDone: finishing });
      if (finishing && list.length === 0) throw new AppError(400, 'Marque ao menos uma série como concluída antes de finalizar.');
      const patch = { name: str(body.name, 80) || w.name, notes: str(body.notes, 1000), exercises: list };
      if (finishing) patch.finished_at = new Date().toISOString();
      await run(db.from('workouts').update(patch).eq('id', w.id).select().single());
      if (finishing) cache.finished = null;
      return { id: w.id };
    }],
    ['DELETE', 'workouts/active', async () => {
      const w = await activeRow();
      if (w) await run(db.from('workouts').delete().eq('id', w.id));
      return null;
    }],

    // ---------- Treinos concluídos ----------
    ['GET', 'workouts', async () => {
      const exById = await exMap();
      return (await finished()).map((w) => summarize(w, exById));
    }],
    ['GET', 'workouts/:id', ({ id }) => getWorkout(id)],
    // Corrige um treino já concluído: nome, data, duração, exercícios e séries.
    ['PUT', 'workouts/:id', async ({ id, body }) => {
      const w = await run(db.from('workouts').select('*').eq('id', id).maybeSingle());
      if (!w) throw new AppError(404, 'Treino não encontrado.');
      if (!w.finished_at) throw new AppError(409, 'Este treino ainda está em andamento.');
      const list = cleanWorkoutExercises(body.exercises, await exMap(), { onlyDone: true });
      if (list.length === 0) throw new AppError(400, 'O treino precisa de ao menos uma série. Para removê-lo, use Excluir treino.');
      const patch = { name: str(body.name, 80) || w.name, notes: str(body.notes, 1000), exercises: list };
      if (body.started_at && body.duration_minutes != null) Object.assign(patch, cleanWorkoutTimes(body));
      await run(db.from('workouts').update(patch).eq('id', id).select().single());
      cache.finished = null;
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
      const m = { date: cleanDate(body.date), weight_kg: num(body.weight_kg, 0, 500), body_fat: num(body.body_fat, 0, 100), waist_cm: num(body.waist_cm, 0, 300) };
      if (m.weight_kg === null && m.body_fat === null && m.waist_cm === null) throw new AppError(400, 'Informe ao menos uma medida.');
      return run(db.from('measurements').upsert(m, { onConflict: 'user_id,date' }).select().single());
    }],
    ['DELETE', 'measurements/:id', simpleDelete('measurements')],

    // ---------- Humor ----------
    ['GET', 'mood', () => run(db.from('mood_entries').select('*').order('date'))],
    ['POST', 'mood', ({ body }) => run(db.from('mood_entries').upsert(cleanMood(body), { onConflict: 'user_id,date' }).select().single())],
    ['DELETE', 'mood/:id', simpleDelete('mood_entries')],

    // ---------- Medicações ----------
    ['GET', 'medications', () => run(db.from('medications').select('*').order('name'))],
    ['POST', 'medications', async ({ body }) => {
      const m = await run(db.from('medications').insert(cleanMedication(body)).select().single());
      await logEvent(m.name, medicationChange(null, m));
      return m;
    }],
    ['PUT', 'medications/:id', async ({ id, body }) => {
      const before = (await run(db.from('medications').select('*').order('name'))).find((m) => m.id === id);
      const after = await run(db.from('medications').update(cleanMedication(body)).eq('id', id).select().single());
      const change = before && medicationChange(before, after);
      if (change) await logEvent(after.name, change);
      return after;
    }],
    ['DELETE', 'medications/:id', async ({ id }) => {
      const before = (await run(db.from('medications').select('*').order('name'))).find((m) => m.id === id);
      await run(db.from('medications').delete().eq('id', id));
      if (before) await logEvent(before.name, 'Excluída');
      return null;
    }],
    ['GET', 'medication-logs', ({ query }) => run(db.from('medication_logs').select('*').gte('date', cleanDate(query.get('since'))).order('taken_at'))],
    // Marca uma dose: com slot (horário previsto) ou avulsa. Marcar duas vezes o mesmo horário não duplica.
    ['POST', 'medication-logs', ({ body }) => insertOnce('medication_logs', {
      medication_id: Number(body.medication_id), date: cleanDate(body.date), slot: body.slot || null, taken_at: new Date().toISOString(),
    })],
    ['DELETE', 'medication-logs/:id', simpleDelete('medication_logs')],
    // Histórico de mudanças (início, dose, horários, pausa), registrado automaticamente ou à mão.
    ['GET', 'medication-events', () => run(db.from('medication_events').select('*').order('date'))],
    ['POST', 'medication-events', ({ body }) => run(db.from('medication_events').insert(cleanEvent(body)).select().single())],
    ['DELETE', 'medication-events/:id', simpleDelete('medication_events')],

    // ---------- Hábitos ----------
    ['GET', 'habits', () => run(db.from('habits').select('*').order('name'))],
    ['POST', 'habits', ({ body }) => run(db.from('habits').insert(cleanHabit(body)).select().single())],
    ['PUT', 'habits/:id', ({ id, body }) => run(db.from('habits').update(cleanHabit(body)).eq('id', id).select().single())],
    ['DELETE', 'habits/:id', simpleDelete('habits')],
    ['GET', 'habit-logs', ({ query }) => run(db.from('habit_logs').select('*').gte('date', cleanDate(query.get('since'))).order('date'))],
    ['POST', 'habit-logs', ({ body }) => insertOnce('habit_logs', { habit_id: Number(body.habit_id), date: cleanDate(body.date) })],
    ['DELETE', 'habit-logs/:id', simpleDelete('habit_logs')],

    // ---------- Backup ----------
    ['GET', 'backup', async () => {
      const all = (table, order) => run(db.from(table).select('*').order(order));
      return {
        app: 'treinos', version: 1, exported_at: new Date().toISOString(),
        tables: {
          exercises: await all('exercises', 'name'),
          routines: await all('routines', 'name'),
          workouts: await run(db.from('workouts').select('*').not('finished_at', 'is', null).order('started_at', { ascending: true })),
          schedule: await all('schedule', 'weekday'),
          measurements: await all('measurements', 'date'),
          mood_entries: await all('mood_entries', 'date'),
          medications: await all('medications', 'name'),
          medication_logs: await all('medication_logs', 'taken_at'),
          medication_events: await all('medication_events', 'date'),
          habits: await all('habits', 'name'),
          habit_logs: await all('habit_logs', 'date'),
        },
      };
    }],
    // Restaura um backup sem apagar nada: acrescenta o que falta e ignora o que já existe.
    ['POST', 'backup/restore', async ({ body }) => {
      const t = body?.tables;
      if (body?.app !== 'treinos' || !t) throw new AppError(400, 'Este arquivo não é um backup do app.');
      const strip = ({ id, user_id, ...rest }) => rest;
      const lower = (s) => String(s).toLowerCase();
      const count = {};
      const insertAll = async (table, rows) => { count[table] = rows.length; if (rows.length) await run(db.from(table).insert(rows)); };
      /** Liga ids do backup aos ids atuais pelo nome; cria o que não existir. */
      const mapByName = async (table, rows, toRow) => {
        const existing = new Map((await run(db.from(table).select('*').order('name'))).map((r) => [lower(r.name), r.id]));
        const map = new Map();
        count[table] = 0;
        for (const r of rows ?? []) {
          let id = existing.get(lower(r.name));
          if (!id) { id = (await run(db.from(table).insert(toRow(r)).select().single())).id; existing.set(lower(r.name), id); count[table] += 1; }
          map.set(r.id, id);
        }
        return map;
      };

      const exId = await mapByName('exercises', t.exercises, (e) => ({ name: e.name, muscle_group: e.muscle_group, equipment: e.equipment }));
      const remap = (list) => (list ?? []).filter((x) => exId.has(x.exercise_id)).map((x) => ({ ...x, exercise_id: exId.get(x.exercise_id) }));
      const routineId = await mapByName('routines', t.routines, (r) => ({ name: r.name, notes: r.notes ?? '', exercises: remap(r.exercises) }));

      const haveWorkouts = new Set((await run(db.from('workouts').select('*').not('finished_at', 'is', null).order('started_at', { ascending: true }))).map((w) => new Date(w.started_at).getTime()));
      await insertAll('workouts', (t.workouts ?? []).filter((w) => w.finished_at && !haveWorkouts.has(new Date(w.started_at).getTime())).map((w) => ({
        routine_id: routineId.get(w.routine_id) ?? null, name: w.name, notes: w.notes ?? '', started_at: w.started_at, finished_at: w.finished_at, exercises: remap(w.exercises),
      })));

      const upsert = async (table, rows, onConflict) => { count[table] = rows.length; if (rows.length) await run(db.from(table).upsert(rows, { onConflict })); };
      await upsert('schedule', (t.schedule ?? []).filter((s) => routineId.has(s.routine_id)).map((s) => ({ weekday: s.weekday, routine_id: routineId.get(s.routine_id) })), 'user_id,weekday');
      await upsert('measurements', (t.measurements ?? []).map(strip), 'user_id,date');
      await upsert('mood_entries', (t.mood_entries ?? []).map(strip), 'user_id,date');

      const medId = await mapByName('medications', t.medications, (m) => ({ name: m.name, dose: m.dose ?? '', times: m.times ?? [], as_needed: !!m.as_needed, active: m.active !== false }));
      const haveLogs = new Set((await run(db.from('medication_logs').select('*').order('taken_at'))).map((l) => `${l.medication_id}|${l.date}|${l.slot ?? new Date(l.taken_at).getTime()}`));
      await insertAll('medication_logs', (t.medication_logs ?? []).filter((l) => medId.has(l.medication_id))
        .map((l) => ({ medication_id: medId.get(l.medication_id), date: l.date, slot: l.slot ?? null, taken_at: l.taken_at }))
        .filter((l) => !haveLogs.has(`${l.medication_id}|${l.date}|${l.slot ?? new Date(l.taken_at).getTime()}`)));
      const haveEvents = new Set((await run(db.from('medication_events').select('*').order('date'))).map((e) => `${e.date}|${e.medication_name}|${e.description}`));
      await insertAll('medication_events', (t.medication_events ?? []).map(strip).filter((e) => !haveEvents.has(`${e.date}|${e.medication_name}|${e.description}`)));

      const habitId = await mapByName('habits', t.habits, (h) => ({ name: h.name, active: h.active !== false }));
      await upsert('habit_logs', (t.habit_logs ?? []).filter((l) => habitId.has(l.habit_id)).map((l) => ({ habit_id: habitId.get(l.habit_id), date: l.date })), 'user_id,habit_id,date');

      cache.exercises = null;
      cache.finished = null;
      return count;
    }],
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
