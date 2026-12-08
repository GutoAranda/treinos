// Camada de dados: as rotas que as telas usam, executadas sobre um banco com a interface do Supabase.
// No app, esse banco é a réplica local do aparelho (local-db.js), que sincroniza com o servidor por conta própria;
// por isso nada aqui depende de rede.
import {
  AppError, EQUIPMENT, MUSCLE_GROUPS, cleanDate, cleanEvent, cleanExercise, cleanHabit, cleanMedication, cleanMood,
  cleanNights, cleanRoutine, cleanWorkoutExercises, cleanWorkoutTimes, deloadStatus, exerciseStats, hydrateWorkout,
  medicationChange, mergeSettings, muscleSets, num, str, suggestProgression, summarize, timesDone, warmupSets, weekKey,
  weeklyVolume, cleanCheckin, cleanTodoText, cycleStatus, CYCLES, ruleDue, cleanExtras, cleanBody, BODY_EXTRA, backfillMissed, leftBehind, dayKey, DEFAULT_REMIND,
} from './logic.js';
import { planSnapshot, recordPlan, trainingReport, weeklyAdherence, workoutFeedback } from './report.js';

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
  // Preferências da conta (uma linha só). Chaves desconhecidas são preservadas.
  const settings = async () => mergeSettings((await run(db.from('user_settings').select('*')))[0]?.data);
  const saveSettings = async (patch) => {
    const next = { ...(await settings()), ...patch };
    await run(db.from('user_settings').upsert({ data: next }, { onConflict: 'user_id' }));
    return next;
  };
  /** Respostas do dia fora do registro de humor (como acordou, produtividade): uma linha por data. */
  const saveDay = async (date, patch) => {
    const [cur] = await run(db.from('day_logs').select('*').eq('date', date));
    const base = { date, wake_feeling: cur?.wake_feeling ?? null, productivity: cur?.productivity ?? null, checkin_at: cur?.checkin_at ?? null, checkout_at: cur?.checkout_at ?? null };
    return run(db.from('day_logs').upsert({ ...base, ...patch }, { onConflict: 'user_id,date' }).select().single());
  };
  /** Extras do dia: grava só as chaves informadas, preservando as demais (sinais do checkout e medidas não se apagam). */
  const saveExtras = async (date, patch) => {
    const [cur] = await run(db.from('day_extras').select('*').eq('date', date));
    return run(db.from('day_extras').upsert({ date, data: { ...(cur?.data ?? {}), ...patch } }, { onConflict: 'user_id,date' }));
  };
  /** Situação do deload; quando a semana de descarga termina, registra-a como a última. */
  const deload = async () => {
    const prefs = await settings();
    const st = deloadStatus(prefs.deload, await finished());
    if (st.rolled) await saveSettings({ deload: st.rolled });
    // Com um ciclo de treino em uso, quem decide a semana de deload é o ciclo.
    const cycle = cycleStatus(prefs.cycle);
    if (cycle) return { ...st, active: st.active || !!cycle.week.deload, due: false, cycle };
    return st;
  };

  const hydrate = async (w) => {
    const done = await finished();
    const prefs = await settings();
    const h = hydrateWorkout(w, await exMap(), done);
    h.deload = !w.finished_at && (await deload()).active && weekKey(w.started_at) === weekKey(new Date());
    const warmed = new Set();
    h.exercises.forEach((x) => {
      x.mode = x.mode ?? prefs.exercise_modes?.[x.exercise_id] ?? null;
      x.suggestion = x.mode === 'time' ? null : suggestProgression(x.previous, x.target_reps, { deload: h.deload });
      x.pinned = prefs.exercise_notes[x.exercise_id] ?? null;
      // Aquecimento sugerido só no primeiro exercício de cada grupo muscular (não em cardio).
      const first = !warmed.has(x.muscle_group);
      warmed.add(x.muscle_group);
      const work = x.suggestion?.weight ?? Math.max(0, ...x.previous.filter((s) => s.type !== 'warmup').map((s) => s.weight ?? 0));
      x.warmup = first && x.muscle_group !== 'Cardio' && !h.deload ? warmupSets(work) : [];
    });
    return h;
  };
  const routineRows = () => run(db.from('routines').select('*').order('name'));
  const scheduleRows = () => run(db.from('schedule').select('*').order('weekday'));
  /** Guarda a versão do plano se ele mudou. Chamada antes e depois de mexer em rotina ou agenda, para o "antes" não se perder. */
  const notePlan = async () => {
    const prefs = await settings();
    const next = recordPlan(prefs.plan_history, planSnapshot(await scheduleRows(), await routineRows()), today());
    if (next !== prefs.plan_history) await saveSettings({ plan_history: next });
    return next;
  };
  const hydrateRoutine = (r, exById, done) => ({
    ...r,
    exercises: r.exercises.map((x) => ({ ...x, name: exById.get(x.exercise_id)?.name ?? 'Exercício removido', muscle_group: exById.get(x.exercise_id)?.muscle_group ?? 'Outro' })),
    last_done: done.find((w) => w.routine_id === r.id)?.started_at ?? null,
  });
  const reserveIds = async () => new Set((await settings()).routine_reserve ?? []);
  /** Põe a rotina na reserva (sai da agenda) ou a traz de volta. */
  const setReserve = async (id, on) => {
    const ids = await reserveIds();
    if (on) {
      ids.add(id);
      const days = (await scheduleRows()).filter((s) => s.routine_id === id).map((s) => s.weekday);
      if (days.length) await run(db.from('schedule').delete().in('weekday', days));
    } else ids.delete(id);
    await saveSettings({ routine_reserve: [...ids] });
  };
  const getRoutine = async (id) => {
    const r = (await routineRows()).find((x) => x.id === id);
    if (!r) throw new AppError(404, 'Rotina não encontrada.');
    return { ...hydrateRoutine(r, await exMap(), await finished()), reserve: (await reserveIds()).has(id) };
  };
  const getWorkout = async (id) => {
    const w = await run(db.from('workouts').select('*').eq('id', id).maybeSingle());
    if (!w) throw new AppError(404, 'Treino não encontrado.');
    const h = await hydrate(w);
    // Treino concluído leva o rendimento: plano cumprido e comparação com a sessão anterior de cada exercício.
    if (w.finished_at) h.feedback = workoutFeedback(h, await finished());
    return h;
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
      const reserve = await reserveIds();
      return rows.map((r) => ({ ...hydrateRoutine(r, exById, done), reserve: reserve.has(r.id) }));
    }],
    ['GET', 'routines/:id', ({ id }) => getRoutine(id)],
    ['POST', 'routines', async ({ body }) => {
      await notePlan();
      const row = await run(db.from('routines').insert(cleanRoutine(body, await exMap())).select().single());
      await notePlan();
      return getRoutine(row.id);
    }],
    ['PUT', 'routines/:id', async ({ id, body }) => {
      await getRoutine(id);
      await notePlan();
      await run(db.from('routines').update(cleanRoutine(body, await exMap())).eq('id', id).select().single());
      await notePlan();
      return getRoutine(id);
    }],
    ['DELETE', 'routines/:id', async ({ id }) => {
      await notePlan();
      await run(db.from('routines').delete().eq('id', id));
      cache.finished = null; // routine_id dos treinos passa a nulo
      await setReserve(id, false);
      await notePlan();
      return null;
    }],
    // Reserva: a rotina sai da agenda e da lista principal, mas fica guardada para voltar depois.
    ['POST', 'routines/:id/reserve', async ({ id, body }) => {
      await getRoutine(id);
      await notePlan();
      await setReserve(id, body?.on !== false);
      await notePlan();
      return getRoutine(id);
    }],
    // Troca de rotina (ao importar uma nova): a nova assume os dias da antiga na agenda, ou esses dias ficam vazios;
    // a antiga vai para a reserva ou é apagada. Os treinos já feitos ficam no histórico nos dois casos.
    ['POST', 'routines/:id/replace', async ({ id, body }) => {
      const old = Number(body?.old_id);
      await getRoutine(id);
      if (old === id) throw new AppError(400, 'Escolha outra rotina para trocar.');
      await getRoutine(old);
      await notePlan();
      const days = (await scheduleRows()).filter((s) => s.routine_id === old).map((s) => s.weekday);
      if (body?.days !== 'clear' && days.length) {
        await run(db.from('schedule').upsert(days.map((d) => ({ weekday: d, routine_id: id })), { onConflict: 'user_id,weekday' }));
        await setReserve(id, false);
      }
      if (body?.old === 'delete') {
        await run(db.from('routines').delete().eq('id', old));
        cache.finished = null;
        await setReserve(old, false);
      } else await setReserve(old, true);
      await notePlan();
      return getRoutine(id);
    }],

    // ---------- Treino em andamento ----------
    ['GET', 'workouts/active', async () => {
      const w = await activeRow();
      return w ? hydrate(w) : null;
    }],
    // Relatório de treino em texto (plano, adesão, evolução), para compartilhar com quem orienta. Só dados de treino.
    ['GET', 'workouts/report', async ({ query }) => {
      const weeks = Math.max(1, Math.min(26, Number(query.get('weeks')) || 4));
      const today = new Date();
      const start = new Date(today); start.setDate(start.getDate() - weeks * 7 + 1);
      const [done, schedule, routines, exById] = await Promise.all([finished(), run(db.from('schedule').select('*').order('weekday')), routineRows(), exMap()]);
      return { weeks, text: trainingReport({ history: await notePlan(), finished: done, routines, schedule, exById, from: dayKey(start), to: dayKey(today), today }) };
    }],
    // O que ficou sem fazer em outros treinos desta semana e pode entrar no treino em curso.
    ['GET', 'workouts/leftovers', async () => {
      const [done, schedule, routines, active, exById] = await Promise.all([finished(), run(db.from('schedule').select('*').order('weekday')), routineRows(), activeRow(), exMap()]);
      return leftBehind({ finished: done, schedule, routines, active, halve: (await deload()).active }).filter((l) => exById.has(l.exercise_id));
    }],
    // Inicia um treino (vazio ou a partir de uma rotina). Só pode haver um em andamento.
    ['POST', 'workouts', async ({ body }) => {
      if (await activeRow()) throw new AppError(409, 'Já existe um treino em andamento.');
      const routine = body.routine_id ? await getRoutine(Number(body.routine_id)) : null;
      const halve = (await deload()).active;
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
          ...(x.target_weight > 0 ? { target_weight: x.target_weight } : {}),
          ...(halve ? { deload: true } : {}),
          // Na semana de deload, metade das séries (arredondando para cima).
          sets: Array.from({ length: halve ? Math.ceil(x.target_sets / 2) : x.target_sets }, () => ({ type: 'normal', weight: null, reps: null, done: false })),
        })),
      }).select().single());
      return hydrate(row);
    }],
    // Salva o treino em andamento. Com finish=true, conclui; as séries não marcadas ficam registradas como não feitas.
    ['PUT', 'workouts/active', async ({ body }) => {
      const w = await activeRow();
      if (!w) throw new AppError(404, 'Nenhum treino em andamento.');
      const finishing = !!body.finish;
      const list = cleanWorkoutExercises(body.exercises, await exMap(), { onlyDone: finishing });
      if (finishing && !list.some((x) => x.sets.length)) throw new AppError(400, 'Marque ao menos uma série como concluída antes de finalizar.');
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
    // Uma vez por conta: marca nos treinos antigos o que a rotina previa e não foi feito.
    ['POST', 'workouts/backfill-missed', async () => {
      if ((await settings()).missed_backfilled) return { updated: 0, skipped: true };
      const [routines, exById, done] = await Promise.all([routineRows(), exMap(), finished()]);
      const byId = new Map(routines.map((r) => [r.id, r]));
      let updated = 0;
      for (const w of done) {
        const list = backfillMissed(w, byId.get(w.routine_id), exById);
        if (!list) continue;
        await run(db.from('workouts').update({ exercises: list }).eq('id', w.id).select().single());
        updated += 1;
      }
      cache.finished = null;
      await saveSettings({ missed_backfilled: true });
      return { updated };
    }],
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
      if (!list.some((x) => x.sets.length)) throw new AppError(400, 'O treino precisa de ao menos uma série. Para removê-lo, use Excluir treino.');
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
      await notePlan();
      const keep = [];
      const clear = [];
      for (let d = 0; d <= 6; d++) (days[d] ? keep : clear).push(d);
      if (keep.length) await run(db.from('schedule').upsert(keep.map((d) => ({ weekday: d, routine_id: Number(days[d]) })), { onConflict: 'user_id,weekday' }));
      if (clear.length) await run(db.from('schedule').delete().in('weekday', clear));
      await notePlan();
      return null;
    }],

    // ---------- Medidas corporais ----------
    // Peso, gordura e cintura têm coluna própria; as demais circunferências ficam nos extras do dia e voltam juntas aqui.
    ['GET', 'measurements', async () => {
      const [rows, extras] = await Promise.all([run(db.from('measurements').select('*').order('date')), run(db.from('day_extras').select('*').order('date'))]);
      const body = new Map(extras.map((x) => [x.date, x.data?.body ?? {}]));
      return rows.map((m) => ({ ...Object.fromEntries(BODY_EXTRA.map((k) => [k, null])), ...m, ...(body.get(m.date) ?? {}) }));
    }],
    ['POST', 'measurements', async ({ body }) => {
      const m = { date: cleanDate(body.date), weight_kg: num(body.weight_kg, 0, 500), body_fat: num(body.body_fat, 0, 100), waist_cm: num(body.waist_cm, 0, 300) };
      const extra = cleanBody(body);
      if (m.weight_kg === null && m.body_fat === null && m.waist_cm === null && Object.keys(extra).length === 0) throw new AppError(400, 'Informe ao menos uma medida.');
      const row = await run(db.from('measurements').upsert(m, { onConflict: 'user_id,date' }).select().single());
      if (BODY_EXTRA.some((k) => k in body)) await saveExtras(m.date, { body: extra });
      return { ...row, ...extra };
    }],
    ['DELETE', 'measurements/:id', async ({ id }) => {
      const [row] = await run(db.from('measurements').select('*').eq('id', id));
      if (row) await saveExtras(row.date, { body: {} });
      return simpleDelete('measurements')({ id });
    }],

    // ---------- Humor ----------
    ['GET', 'mood', () => run(db.from('mood_entries').select('*').order('date'))],
    // Checkout da noite: o registro de humor do dia, mais a produtividade.
    ['POST', 'mood', async ({ body }) => {
      const entry = await run(db.from('mood_entries').upsert(cleanMood(body), { onConflict: 'user_id,date' }).select().single());
      const p = num(body.productivity, -2, 2);
      await saveDay(entry.date, { productivity: p === null ? null : Math.round(p), checkout_at: new Date().toISOString() });
      // Sinais do dia e libido: guardados à parte, só quando a tela do checkout os enviou.
      if ('signals' in body || 'libido' in body || 'harm' in body) await saveExtras(entry.date, cleanExtras(body));
      return entry;
    }],
    // Check-in da manhã: sono da noite e como acordou.
    ['GET', 'days', () => run(db.from('day_logs').select('*').order('date'))],
    ['GET', 'extras', () => run(db.from('day_extras').select('*').order('date'))],
    ['POST', 'checkin', async ({ body }) => {
      const c = cleanCheckin(body);
      if (c.sleep_hours != null) {
        await run(db.from('sleep_logs').upsert({ date: c.date, hours: c.sleep_hours, bed_time: c.bed_time, wake_time: c.wake_time, source: 'manual' }, { onConflict: 'user_id,date' }));
        // Se o dia já tem registro de humor, o sono dele acompanha o que foi informado agora.
        const [mood] = await run(db.from('mood_entries').select('*').eq('date', c.date));
        if (mood) await run(db.from('mood_entries').update({ sleep_hours: c.sleep_hours, bed_time: c.bed_time, wake_time: c.wake_time }).eq('id', mood.id).select().single());
      }
      return saveDay(c.date, { wake_feeling: c.wake_feeling, checkin_at: new Date().toISOString() });
    }],

    // ---------- Tarefas ----------
    // Ficam visíveis até serem resolvidas ou descartadas. As resolvidas saem da lista no dia seguinte,
    // mas continuam gravadas: a agenda dos dias que passaram mostra o que foi feito (ver 'todos-history').
    ['GET', 'todos', async () => {
      const rows = await run(db.from('todos').select('*').order('created_at'));
      const live = rows.filter((t) => !(t.done && t.date < today()));
      // Tarefas que se repetem: cada uma entra uma vez nos dias da semana marcados.
      const prefs = await settings();
      const due = (prefs.todo_recurring ?? []).filter((r) => ruleDue(r, today()));
      if (due.length) {
        const planned = {};
        for (const r of due) {
          // A ocorrência anterior ainda está aberta: a nova é absorvida por ela, sem acumular cópias.
          // A que já existe só assume o horário de hoje na agenda, se a repetição tiver horário.
          const open = live.find((t) => !t.done && t.text === r.text);
          if (open) {
            if (Number.isFinite(r.start)) planned[open.id] = { date: today(), start: r.start, dur: r.dur ?? 30, remind: 'remind' in r ? r.remind : DEFAULT_REMIND };
            continue;
          }
          const made = await run(db.from('todos').insert({ text: cleanTodoText(r.text), date: today(), done: false }).select().single());
          live.push(made);
          // Repetição com horário fixo: a tarefa já nasce no lugar certo da agenda.
          if (Number.isFinite(r.start)) planned[made.id] = { date: today(), start: r.start, dur: r.dur ?? 30, remind: 'remind' in r ? r.remind : DEFAULT_REMIND };
        }
        const ids = new Set(due.map((r) => r.id));
        await saveSettings({ todo_recurring: prefs.todo_recurring.map((r) => (ids.has(r.id) ? { ...r, last: today() } : r)), todo_plan: { ...(prefs.todo_plan ?? {}), ...planned } });
      }
      return live;
    }],
    // Concluídas em dias anteriores, a partir de 'since' (a data de cada uma é o dia em que foi concluída).
    ['GET', 'todos-history', async ({ query }) => (await run(db.from('todos').select('*').eq('done', true).gte('date', cleanDate(query.get('since'))).order('created_at'))).filter((t) => t.date < today())],
    ['POST', 'todos', ({ body }) => run(db.from('todos').insert({ text: cleanTodoText(body.text), date: cleanDate(body.date ?? today()), done: false }).select().single())],
    ['PUT', 'todos/:id', async ({ id, body }) => {
      const patch = {};
      if ('done' in body) { patch.done = !!body.done; if (patch.done) patch.date = today(); }
      if ('text' in body) patch.text = cleanTodoText(body.text);
      if ('date' in body) patch.date = cleanDate(body.date);
      return run(db.from('todos').update(patch).eq('id', id).select().single());
    }],
    ['DELETE', 'todos/:id', simpleDelete('todos')],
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

    // ---------- Preferências e treino que se ajusta ----------
    ['GET', 'settings', () => settings()],
    ['PUT', 'settings', ({ body }) => saveSettings(body)],
    // Deload e volume da semana por grupo muscular contra a meta.
    // Adesão ao plano nas últimas semanas: treinos previstos, séries planejadas e cargas.
    ['GET', 'training/adherence', async () => weeklyAdherence({ history: await notePlan(), finished: await finished(), schedule: await scheduleRows() })],
    ['GET', 'training', async () => {
      const prefs = await settings();
      const { rolled, ...status } = await deload();
      return { deload: status, cycle: status.cycle ?? null, volume: weeklyVolume(await finished(), await exMap(), prefs.volume_targets), targets: prefs.volume_targets };
    }],
    // Ciclo de treino: começa na semana atual; preset vazio encerra o ciclo.
    ['POST', 'training/cycle', async ({ body }) => {
      const preset = CYCLES[body.preset] ? body.preset : null;
      await saveSettings({ cycle: preset ? { preset, start: weekKey(new Date()) } : null });
      return null;
    }],
    // start: faz a descarga nesta semana; snooze: adia para a próxima; stop: cancela a descarga em curso.
    ['POST', 'training/deload', async ({ body }) => {
      const prefs = await settings();
      const st = deloadStatus(prefs.deload, await finished());
      const d = st.rolled ?? prefs.deload;
      const next = body.action === 'start' ? { ...d, current: st.thisWeek, snooze: null }
        : body.action === 'snooze' ? { ...d, snooze: st.thisWeek }
          : body.action === 'stop' ? { ...d, current: null }
            : { ...d, every: Math.max(0, Math.min(16, Math.round(Number(body.every) || 0))) };
      await saveSettings({ deload: next });
      return null;
    }],

    // ---------- Sono importado ----------
    ['GET', 'sleep', () => run(db.from('sleep_logs').select('*').order('date'))],
    ['POST', 'sleep/import', async ({ body }) => {
      const nights = cleanNights(body.nights);
      if (!nights.length) throw new AppError(400, 'Nenhuma noite de sono encontrada no arquivo.');
      const source = str(body.source, 40);
      // Uma noite por data: se o arquivo repetir a data, vale a última.
      const byDate = new Map(nights.map((n) => [n.date, { ...n, source }]));
      await run(db.from('sleep_logs').upsert([...byDate.values()], { onConflict: 'user_id,date' }));
      const dates = [...byDate.keys()].sort();
      return { nights: byDate.size, from: dates[0], to: dates.at(-1) };
    }],
    // ---------- Passos e frequência cardíaca importados ----------
    ['GET', 'activity', () => run(db.from('activity_logs').select('*').order('date'))],
    ['POST', 'activity/import', async ({ body }) => {
      const source = str(body.source, 40);
      const days = (Array.isArray(body.days) ? body.days : []).map((d) => {
        const steps = num(d.steps, 0, 200000);
        return { date: cleanDate(d.date), steps: steps === null ? null : Math.round(steps), resting_hr: num(d.resting_hr, 20, 250), avg_hr: num(d.avg_hr, 20, 250), source };
      }).filter((d) => d.steps !== null || d.resting_hr !== null || d.avg_hr !== null);
      const byDate = new Map(days.map((d) => [d.date, d]));
      if (byDate.size) await run(db.from('activity_logs').upsert([...byDate.values()], { onConflict: 'user_id,date' }));
      // Peso: só entra nos dias em que a pessoa ainda não registrou um peso à mão.
      const have = new Map((await run(db.from('measurements').select('*').order('date'))).map((m) => [m.date, m]));
      let weights = 0;
      for (const w of Array.isArray(body.weights) ? body.weights : []) {
        const kg = num(w.weight_kg, 0, 500);
        const date = cleanDate(w.date);
        const cur = have.get(date);
        if (kg === null || cur?.weight_kg != null) continue;
        await run(db.from('measurements').upsert({ date, weight_kg: kg, body_fat: cur?.body_fat ?? null, waist_cm: cur?.waist_cm ?? null }, { onConflict: 'user_id,date' }));
        weights += 1;
      }
      return { days: byDate.size, weights };
    }],
    ['DELETE', 'sleep', async () => { for (const r of await run(db.from('sleep_logs').select('*'))) await run(db.from('sleep_logs').delete().eq('id', r.id)); return null; }],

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
          sleep_logs: await all('sleep_logs', 'date'),
          day_logs: await all('day_logs', 'date'),
          day_extras: await all('day_extras', 'date'),
          activity_logs: await all('activity_logs', 'date'),
          todos: (await all('todos', 'created_at')).filter((t) => !t.done),
          user_settings: await run(db.from('user_settings').select('*')),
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
      const mapByName = async (table, rows, toRow, update = false) => {
        const existing = new Map((await run(db.from(table).select('*').order('name'))).map((r) => [lower(r.name), r.id]));
        const map = new Map();
        count[table] = 0;
        for (const r of rows ?? []) {
          let id = existing.get(lower(r.name));
          if (!id) { id = (await run(db.from(table).insert(toRow(r)).select().single())).id; existing.set(lower(r.name), id); count[table] += 1; }
          else if (update) { await run(db.from(table).update(toRow(r)).eq('id', id).select().single()); count[table] += 1; }
          map.set(r.id, id);
        }
        return map;
      };

      const exId = await mapByName('exercises', t.exercises, (e) => ({ name: e.name, muscle_group: e.muscle_group, equipment: e.equipment }));
      const remap = (list) => (list ?? []).filter((x) => exId.has(x.exercise_id)).map((x) => ({ ...x, exercise_id: exId.get(x.exercise_id) }));
      // Um plano de treino (kind: 'plano') atualiza as rotinas de mesmo nome; um backup só acrescenta o que falta.
      const plan = body.kind === 'plano';
      const routineId = await mapByName('routines', t.routines, (r) => ({ name: r.name, notes: r.notes ?? '', exercises: remap(r.exercises) }), plan);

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

      await upsert('sleep_logs', (t.sleep_logs ?? []).map(strip), 'user_id,date');
      await upsert('day_logs', (t.day_logs ?? []).map(strip), 'user_id,date');
      await upsert('day_extras', (t.day_extras ?? []).map(strip), 'user_id,date');
      await upsert('activity_logs', (t.activity_logs ?? []).map(strip), 'user_id,date');
      const haveTodos = new Set((await run(db.from('todos').select('*').order('created_at'))).map((x) => `${x.date}|${x.text}`));
      await insertAll('todos', (t.todos ?? []).map(strip).filter((x) => !x.done && !haveTodos.has(`${x.date}|${x.text}`)).map((x) => ({ date: x.date, text: x.text, done: false })));
      // Preferências guardam ids de exercício e de rotina, que mudam de conta para conta: são religadas aqui.
      const prefs = t.user_settings?.[0]?.data;
      if (prefs) {
        const rekey = (obj, map) => Object.fromEntries(Object.entries(obj ?? {}).filter(([id]) => map.has(Number(id))).map(([id, v]) => [map.get(Number(id)), v]));
        const notes = rekey(prefs.exercise_notes, exId);
        const folders = rekey(prefs.routine_folders, routineId);
        const subs = rekey(prefs.substitutes, exId);
        const stored = (await run(db.from('user_settings').select('*'))).length > 0;
        if (plan) {
          // Plano: completa as preferências da conta. O que a pessoa já escreveu ou escolheu tem prioridade.
          const cur = await settings();
          const merged = { ...subs };
          for (const [id, list] of Object.entries(cur.substitutes ?? {})) merged[id] = [...new Set([...list, ...(subs[id] ?? [])])].slice(0, 5);
          await saveSettings({
            exercise_notes: { ...notes, ...cur.exercise_notes },
            routine_folders: { ...cur.routine_folders, ...folders },
            substitutes: merged,
            volume_targets: { ...(prefs.volume_targets ?? {}), ...cur.volume_targets },
          });
          count.user_settings = 1;
        } else if (!stored) {
          await saveSettings({ ...prefs, exercise_notes: notes, routine_folders: folders, substitutes: subs });
        }
      }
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
