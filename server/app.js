import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tx } from './db.js';
import { MUSCLE_GROUPS, EQUIPMENT } from './seed.js';
import { createAuth } from './auth.js';

const SET_TYPES = ['normal', 'warmup', 'drop', 'failure'];

class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const int = (v, def, min, max) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};
const num = (v, min, max) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
};

export function createApp(db, { staticDir, password, trustProxy = false } = {}) {
  const app = express();
  app.disable('x-powered-by');
  if (trustProxy) app.set('trust proxy', 1); // atrás do proxy da hospedagem: IP e HTTPS reais
  app.use((_req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' });
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  // ---------- Acesso ----------
  const auth = createAuth(password);
  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.get('/api/session', auth.session);
  app.post('/api/login', auth.login);
  app.post('/api/logout', auth.logout);
  app.use('/api', auth.guard);

  const exerciseExists = (id) => !!db.prepare('SELECT 1 FROM exercises WHERE id = ?').get(id);

  // ---------- Exercícios ----------
  app.get('/api/meta', (_req, res) => res.json({ muscle_groups: MUSCLE_GROUPS, equipment: EQUIPMENT }));

  app.get('/api/exercises', (_req, res) => {
    res.json(db.prepare(`
      SELECT e.*, (SELECT COUNT(DISTINCT we.workout_id) FROM workout_exercises we
                   JOIN workouts w ON w.id = we.workout_id AND w.finished_at IS NOT NULL
                   WHERE we.exercise_id = e.id) AS times_done
      FROM exercises e ORDER BY e.name COLLATE NOCASE`).all());
  });

  const readExercise = (body) => {
    const name = str(body.name, 80);
    if (!name) throw new HttpError(400, 'Informe o nome do exercício.');
    return {
      name,
      muscle_group: MUSCLE_GROUPS.includes(body.muscle_group) ? body.muscle_group : 'Outro',
      equipment: EQUIPMENT.includes(body.equipment) ? body.equipment : 'Outro',
    };
  };
  const uniqueGuard = (fn) => {
    try { return fn(); } catch (err) {
      if (String(err.message).includes('UNIQUE')) throw new HttpError(409, 'Já existe um exercício com esse nome.');
      throw err;
    }
  };

  app.post('/api/exercises', (req, res) => {
    const e = readExercise(req.body);
    const r = uniqueGuard(() => db.prepare(
      'INSERT INTO exercises (name, muscle_group, equipment, is_custom) VALUES (?, ?, ?, 1)',
    ).run(e.name, e.muscle_group, e.equipment));
    res.status(201).json(db.prepare('SELECT * FROM exercises WHERE id = ?').get(r.lastInsertRowid));
  });

  app.put('/api/exercises/:id', (req, res) => {
    const e = readExercise(req.body);
    const r = uniqueGuard(() => db.prepare(
      'UPDATE exercises SET name = ?, muscle_group = ?, equipment = ? WHERE id = ?',
    ).run(e.name, e.muscle_group, e.equipment, req.params.id));
    if (!r.changes) throw new HttpError(404, 'Exercício não encontrado.');
    res.json(db.prepare('SELECT * FROM exercises WHERE id = ?').get(req.params.id));
  });

  app.delete('/api/exercises/:id', (req, res) => {
    const id = req.params.id;
    const used = db.prepare(`SELECT
      (SELECT COUNT(*) FROM workout_exercises WHERE exercise_id = ?) +
      (SELECT COUNT(*) FROM routine_exercises WHERE exercise_id = ?) AS n`).get(id, id);
    if (used.n > 0) throw new HttpError(409, 'Exercício em uso em rotinas ou treinos; não pode ser excluído.');
    db.prepare('DELETE FROM exercises WHERE id = ?').run(id);
    res.status(204).end();
  });

  // Histórico e recordes de um exercício
  app.get('/api/exercises/:id/stats', (req, res) => {
    const exercise = db.prepare('SELECT * FROM exercises WHERE id = ?').get(req.params.id);
    if (!exercise) throw new HttpError(404, 'Exercício não encontrado.');
    const rows = db.prepare(`
      SELECT w.id AS workout_id, w.name AS workout_name, w.started_at, s.type, s.weight, s.reps
      FROM workout_sets s
      JOIN workout_exercises we ON we.id = s.workout_exercise_id
      JOIN workouts w ON w.id = we.workout_id
      WHERE we.exercise_id = ? AND s.done = 1 AND w.finished_at IS NOT NULL
      ORDER BY w.started_at, we.position, s.position`).all(req.params.id);

    const byWorkout = new Map();
    for (const r of rows) {
      if (!byWorkout.has(r.workout_id)) {
        byWorkout.set(r.workout_id, {
          workout_id: r.workout_id, workout_name: r.workout_name, date: r.started_at,
          sets: [], best_weight: 0, best_1rm: 0, volume: 0, max_reps: 0,
        });
      }
      const h = byWorkout.get(r.workout_id);
      const weight = r.weight ?? 0;
      const reps = r.reps ?? 0;
      h.sets.push({ type: r.type, weight: r.weight, reps: r.reps });
      if (r.type === 'warmup') continue;
      h.volume += weight * reps;
      h.best_weight = Math.max(h.best_weight, weight);
      h.max_reps = Math.max(h.max_reps, reps);
      if (weight > 0 && reps > 0) h.best_1rm = Math.max(h.best_1rm, epley(weight, reps));
    }
    const history = [...byWorkout.values()];
    const best = (key) => history.reduce((acc, h) => (h[key] > (acc?.value ?? 0) ? { value: h[key], date: h.date } : acc), null);
    res.json({
      exercise,
      history,
      records: { weight: best('best_weight'), one_rm: best('best_1rm'), volume: best('volume'), reps: best('max_reps') },
    });
  });

  // ---------- Rotinas ----------
  const routineExercises = db.prepare(`
    SELECT re.exercise_id, re.target_sets, re.target_reps, re.rest_seconds, e.name, e.muscle_group
    FROM routine_exercises re JOIN exercises e ON e.id = re.exercise_id
    WHERE re.routine_id = ? ORDER BY re.position`);
  const getRoutine = (id) => {
    const r = db.prepare('SELECT * FROM routines WHERE id = ?').get(id);
    if (!r) return null;
    r.exercises = routineExercises.all(id);
    r.last_done = db.prepare(
      'SELECT MAX(started_at) AS d FROM workouts WHERE routine_id = ? AND finished_at IS NOT NULL',
    ).get(id).d;
    return r;
  };

  const saveRoutineExercises = (routineId, list) => {
    db.prepare('DELETE FROM routine_exercises WHERE routine_id = ?').run(routineId);
    const ins = db.prepare(`INSERT INTO routine_exercises
      (routine_id, exercise_id, position, target_sets, target_reps, rest_seconds) VALUES (?, ?, ?, ?, ?, ?)`);
    (Array.isArray(list) ? list : []).forEach((x, i) => {
      if (!exerciseExists(x.exercise_id)) throw new HttpError(400, 'Exercício inválido na rotina.');
      ins.run(routineId, x.exercise_id, i, int(x.target_sets, 3, 1, 20), str(x.target_reps, 20), int(x.rest_seconds, 90, 0, 3600));
    });
  };

  app.get('/api/routines', (_req, res) => {
    const ids = db.prepare('SELECT id FROM routines ORDER BY name COLLATE NOCASE').all();
    res.json(ids.map((r) => getRoutine(r.id)));
  });

  app.get('/api/routines/:id', (req, res) => {
    const r = getRoutine(req.params.id);
    if (!r) throw new HttpError(404, 'Rotina não encontrada.');
    res.json(r);
  });

  app.post('/api/routines', (req, res) => {
    const name = str(req.body.name, 80);
    if (!name) throw new HttpError(400, 'Informe o nome da rotina.');
    const id = tx(db, () => {
      const r = db.prepare('INSERT INTO routines (name, notes) VALUES (?, ?)').run(name, str(req.body.notes, 1000));
      saveRoutineExercises(r.lastInsertRowid, req.body.exercises);
      return r.lastInsertRowid;
    });
    res.status(201).json(getRoutine(id));
  });

  app.put('/api/routines/:id', (req, res) => {
    const name = str(req.body.name, 80);
    if (!name) throw new HttpError(400, 'Informe o nome da rotina.');
    tx(db, () => {
      const r = db.prepare('UPDATE routines SET name = ?, notes = ? WHERE id = ?').run(name, str(req.body.notes, 1000), req.params.id);
      if (!r.changes) throw new HttpError(404, 'Rotina não encontrada.');
      saveRoutineExercises(req.params.id, req.body.exercises);
    });
    res.json(getRoutine(req.params.id));
  });

  app.delete('/api/routines/:id', (req, res) => {
    db.prepare('DELETE FROM routines WHERE id = ?').run(req.params.id);
    res.status(204).end();
  });

  // ---------- Treinos ----------
  const previousSets = (exerciseId, excludeWorkoutId) => {
    const last = db.prepare(`
      SELECT we.id FROM workout_exercises we JOIN workouts w ON w.id = we.workout_id
      WHERE we.exercise_id = ? AND w.finished_at IS NOT NULL AND w.id != ?
        AND EXISTS (SELECT 1 FROM workout_sets s WHERE s.workout_exercise_id = we.id AND s.done = 1)
      ORDER BY w.started_at DESC LIMIT 1`).get(exerciseId, excludeWorkoutId);
    if (!last) return [];
    return db.prepare(
      'SELECT type, weight, reps FROM workout_sets WHERE workout_exercise_id = ? AND done = 1 ORDER BY position',
    ).all(last.id);
  };

  const getWorkout = (id) => {
    const w = db.prepare('SELECT * FROM workouts WHERE id = ?').get(id);
    if (!w) return null;
    const exs = db.prepare(`
      SELECT we.id AS we_id, we.exercise_id, we.rest_seconds, we.notes, e.name, e.muscle_group
      FROM workout_exercises we JOIN exercises e ON e.id = we.exercise_id
      WHERE we.workout_id = ? ORDER BY we.position`).all(id);
    const sets = db.prepare('SELECT type, weight, reps, done FROM workout_sets WHERE workout_exercise_id = ? ORDER BY position');
    w.exercises = exs.map(({ we_id, ...x }) => ({
      ...x,
      sets: sets.all(we_id).map((s) => ({ ...s, done: !!s.done })),
      previous: previousSets(x.exercise_id, id),
    }));
    return w;
  };

  const saveWorkoutExercises = (workoutId, list, { onlyDone = false } = {}) => {
    db.prepare('DELETE FROM workout_exercises WHERE workout_id = ?').run(workoutId);
    const insEx = db.prepare('INSERT INTO workout_exercises (workout_id, exercise_id, position, rest_seconds, notes) VALUES (?, ?, ?, ?, ?)');
    const insSet = db.prepare('INSERT INTO workout_sets (workout_exercise_id, position, type, weight, reps, done) VALUES (?, ?, ?, ?, ?, ?)');
    let pos = 0;
    for (const x of Array.isArray(list) ? list : []) {
      if (!exerciseExists(x.exercise_id)) throw new HttpError(400, 'Exercício inválido no treino.');
      let sets = Array.isArray(x.sets) ? x.sets : [];
      if (onlyDone) sets = sets.filter((s) => s.done);
      if (onlyDone && sets.length === 0) continue;
      const r = insEx.run(workoutId, x.exercise_id, pos++, int(x.rest_seconds, 90, 0, 3600), str(x.notes, 500));
      sets.forEach((s, i) => insSet.run(
        r.lastInsertRowid, i, SET_TYPES.includes(s.type) ? s.type : 'normal',
        num(s.weight, 0, 2000), num(s.reps, 0, 1000) === null ? null : Math.round(num(s.reps, 0, 1000)), s.done ? 1 : 0,
      ));
    }
    return pos;
  };

  // Lista de treinos concluídos com totais (séries de aquecimento não contam no volume)
  app.get('/api/workouts', (_req, res) => {
    res.json(db.prepare(`
      SELECT w.id, w.name, w.routine_id, w.started_at, w.finished_at, w.notes,
        CAST(ROUND((julianday(w.finished_at) - julianday(w.started_at)) * 86400) AS INTEGER) AS duration_seconds,
        COALESCE((SELECT SUM(COALESCE(s.weight, 0) * COALESCE(s.reps, 0)) FROM workout_sets s
                  JOIN workout_exercises we ON we.id = s.workout_exercise_id
                  WHERE we.workout_id = w.id AND s.done = 1 AND s.type != 'warmup'), 0) AS volume,
        (SELECT COUNT(*) FROM workout_sets s JOIN workout_exercises we ON we.id = s.workout_exercise_id
         WHERE we.workout_id = w.id AND s.done = 1) AS sets_count,
        (SELECT GROUP_CONCAT(name, '||') FROM (SELECT e.name FROM workout_exercises we
           JOIN exercises e ON e.id = we.exercise_id WHERE we.workout_id = w.id ORDER BY we.position)) AS exercise_names
      FROM workouts w WHERE w.finished_at IS NOT NULL ORDER BY w.started_at DESC`).all()
      .map((w) => ({ ...w, exercise_names: w.exercise_names ? w.exercise_names.split('||') : [] })));
  });

  app.get('/api/workouts/active', (_req, res) => {
    const row = db.prepare('SELECT id FROM workouts WHERE finished_at IS NULL ORDER BY started_at DESC LIMIT 1').get();
    res.json(row ? getWorkout(row.id) : null);
  });

  app.get('/api/workouts/:id', (req, res) => {
    const w = getWorkout(Number(req.params.id));
    if (!w) throw new HttpError(404, 'Treino não encontrado.');
    res.json(w);
  });

  // Inicia um treino (vazio ou a partir de uma rotina). Só pode haver um treino em andamento.
  app.post('/api/workouts', (req, res) => {
    const active = db.prepare('SELECT id FROM workouts WHERE finished_at IS NULL').get();
    if (active) throw new HttpError(409, 'Já existe um treino em andamento.', { id: active.id });
    let routine = null;
    if (req.body.routine_id) {
      routine = getRoutine(req.body.routine_id);
      if (!routine) throw new HttpError(404, 'Rotina não encontrada.');
    }
    const id = tx(db, () => {
      const r = db.prepare('INSERT INTO workouts (routine_id, name, started_at) VALUES (?, ?, ?)')
        .run(routine?.id ?? null, routine?.name ?? 'Treino livre', new Date().toISOString());
      if (routine) {
        saveWorkoutExercises(r.lastInsertRowid, routine.exercises.map((x) => ({
          exercise_id: x.exercise_id,
          rest_seconds: x.rest_seconds,
          notes: x.target_reps ? `Meta: ${x.target_sets} × ${x.target_reps}` : '',
          sets: Array.from({ length: x.target_sets }, () => ({ type: 'normal', weight: null, reps: null, done: false })),
        })));
      }
      return Number(r.lastInsertRowid);
    });
    res.status(201).json(getWorkout(id));
  });

  // Salva o treino inteiro. Com finish=true, conclui e descarta séries não marcadas.
  app.put('/api/workouts/:id', (req, res) => {
    const id = Number(req.params.id);
    const w = db.prepare('SELECT * FROM workouts WHERE id = ?').get(id);
    if (!w) throw new HttpError(404, 'Treino não encontrado.');
    const finishing = !!req.body.finish && !w.finished_at;
    tx(db, () => {
      db.prepare('UPDATE workouts SET name = ?, notes = ? WHERE id = ?')
        .run(str(req.body.name, 80) || w.name, str(req.body.notes, 1000), id);
      const kept = saveWorkoutExercises(id, req.body.exercises, { onlyDone: finishing || !!w.finished_at });
      if (finishing) {
        if (kept === 0) throw new HttpError(400, 'Marque ao menos uma série como concluída antes de finalizar.');
        db.prepare('UPDATE workouts SET finished_at = ? WHERE id = ?').run(new Date().toISOString(), id);
      }
    });
    res.json(getWorkout(id));
  });

  app.delete('/api/workouts/:id', (req, res) => {
    db.prepare('DELETE FROM workouts WHERE id = ?').run(req.params.id);
    res.status(204).end();
  });

  // Séries concluídas por grupo muscular desde uma data
  app.get('/api/stats/muscles', (req, res) => {
    const since = str(req.query.since, 40) || '1970-01-01';
    res.json(db.prepare(`
      SELECT e.muscle_group, COUNT(*) AS sets
      FROM workout_sets s
      JOIN workout_exercises we ON we.id = s.workout_exercise_id
      JOIN workouts w ON w.id = we.workout_id
      JOIN exercises e ON e.id = we.exercise_id
      WHERE s.done = 1 AND s.type != 'warmup' AND w.finished_at IS NOT NULL AND w.started_at >= ?
      GROUP BY e.muscle_group ORDER BY sets DESC`).all(since));
  });

  // ---------- Plano semanal ----------
  app.get('/api/schedule', (_req, res) => {
    res.json(db.prepare(`SELECT s.weekday, s.routine_id, r.name AS routine_name
      FROM schedule s JOIN routines r ON r.id = s.routine_id ORDER BY s.weekday`).all());
  });

  app.put('/api/schedule', (req, res) => {
    const days = req.body.days ?? {};
    tx(db, () => {
      db.prepare('DELETE FROM schedule').run();
      const ins = db.prepare('INSERT INTO schedule (weekday, routine_id) VALUES (?, ?)');
      for (let d = 0; d <= 6; d++) {
        const rid = days[d];
        if (!rid) continue;
        if (!db.prepare('SELECT 1 FROM routines WHERE id = ?').get(rid)) throw new HttpError(400, 'Rotina inválida no plano.');
        ins.run(d, rid);
      }
    });
    res.status(204).end();
  });

  // ---------- Medidas corporais ----------
  app.get('/api/measurements', (_req, res) => {
    res.json(db.prepare('SELECT * FROM measurements ORDER BY date').all());
  });

  app.post('/api/measurements', (req, res) => {
    const date = str(req.body.date, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, 'Data inválida.');
    const weight = num(req.body.weight_kg, 0, 500);
    const fat = num(req.body.body_fat, 0, 100);
    const waist = num(req.body.waist_cm, 0, 300);
    if (weight === null && fat === null && waist === null) throw new HttpError(400, 'Informe ao menos uma medida.');
    db.prepare(`INSERT INTO measurements (date, weight_kg, body_fat, waist_cm) VALUES (?, ?, ?, ?)
      ON CONFLICT(date) DO UPDATE SET weight_kg = excluded.weight_kg, body_fat = excluded.body_fat, waist_cm = excluded.waist_cm`)
      .run(date, weight, fat, waist);
    res.status(201).json(db.prepare('SELECT * FROM measurements WHERE date = ?').get(date));
  });

  app.delete('/api/measurements/:id', (req, res) => {
    db.prepare('DELETE FROM measurements WHERE id = ?').run(req.params.id);
    res.status(204).end();
  });

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Rota não encontrada.')));

  // ---------- Frontend (build de produção) ----------
  if (staticDir && existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.get('*', (_req, res) => res.sendFile(join(staticDir, 'index.html')));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    const status = err.status ?? (err.type === 'entity.parse.failed' ? 400 : 500);
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Erro interno do servidor.' : err.message, ...(err.extra ?? {}) });
  });

  return app;
}

/** Estimativa de 1RM pela fórmula de Epley. */
export function epley(weight, reps) {
  return reps === 1 ? weight : Math.round(weight * (1 + reps / 30) * 10) / 10;
}
