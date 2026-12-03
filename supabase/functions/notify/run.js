// Uma execução do agendador: para cada usuário com notificações ativas, calcula o que é devido e envia.
import { addDays, agendaDue, collect, doseCounts, localNow, plan, ritualDue } from './logic.js';

/**
 * @param db   { select(table, query) -> linhas, insertOnce(table, row) -> true se inseriu, remove(table, query) }
 * @param send (subscription, payload) -> status HTTP
 */
export async function run({ db, send, now = new Date() }) {
  const summary = { users: 0, sent: 0, expired: 0, failed: 0 };
  const subs = await db.select('push_subscriptions', 'select=*');
  const byUser = new Map();
  for (const s of subs) byUser.set(s.user_id, [...(byUser.get(s.user_id) ?? []), s]);
  if (byUser.size === 0) return summary;
  const settingsRows = await db.select('notification_settings', 'select=*');
  // Preferências da conta: agenda do dia e horário do treino (definidos no app). Se a tabela não existir, segue sem elas.
  const prefRows = await db.select('user_settings', 'select=user_id,data').catch(() => []);

  for (const [userId, userSubs] of byUser) {
    const settings = settingsRows.find((r) => r.user_id === userId);
    if (!settings) continue;
    summary.users += 1;
    const local = localNow(now, settings.timezone);
    const u = `user_id=eq.${userId}`;
    const data = {};
    if (settings.dose || settings.late) {
      data.meds = await db.select('medications', `select=*&${u}&active=eq.true`);
      data.logs = data.meds.length ? await db.select('medication_logs', `select=medication_id,slot&${u}&date=eq.${local.date}`) : [];
    }
    const due = plan(settings, local);
    const prefs = prefRows.find((r) => r.user_id === userId)?.data;
    data.checkinDue = ritualDue(prefs, local).checkin;
    // Check-in e checkout do dia: uma linha só; se a tabela não existir, segue como dia sem registro.
    if (due.daily || data.checkinDue) data.dayLog = (await db.select('day_logs', `select=checkin_at,checkout_at&${u}&date=eq.${local.date}`).catch(() => []))[0] ?? null;
    if (due.daily) {
      data.mood = (await db.select('mood_entries', `select=id&${u}&date=eq.${local.date}`))[0] ?? null;
      data.habits = await db.select('habits', `select=id,active&${u}`);
      data.habitLogs = await db.select('habit_logs', `select=habit_id&${u}&date=eq.${local.date}`);
    }
    // Treinos são gravados em UTC: busca uma margem e confere o dia no fuso do usuário.
    const workoutsSince = (days) => db.select('workouts', `select=started_at,finished_at&${u}&started_at=gte.${addDays(local.date, -days - 1)}T00:00:00Z`);
    const dayOf = (iso) => localNow(new Date(iso), settings.timezone).date;
    const own = agendaDue(prefs, local);
    data.ownsWorkout = own.ownsWorkout;
    if (own.blocks.length) {
      const rows = await db.select('todos', `select=id,text,done&${u}&id=in.(${own.blocks.map((b) => b.id).join(',')})`).catch(() => []);
      data.agenda = own.blocks.map((b) => ({ ...b, text: rows.find((t) => String(t.id) === String(b.id) && !t.done)?.text })).filter((b) => b.text);
    }
    if (own.workout) data.workoutAt = own.workout;
    if (due.workout || own.workout) {
      const [plan_] = await db.select('schedule', `select=routine_id&${u}&weekday=eq.${local.weekday}`);
      const [routine] = plan_ ? await db.select('routines', `select=name&id=eq.${plan_.routine_id}`) : [];
      data.routineToday = routine?.name ?? null;
      data.trainedToday = (await workoutsSince(0)).some((w) => dayOf(w.started_at) === local.date);
    }
    if (due.weekly) {
      const from = addDays(local.date, -6);
      const meds = data.meds ?? await db.select('medications', `select=*&${u}&active=eq.true`);
      const logs = await db.select('medication_logs', `select=medication_id,slot,date&${u}&date=gte.${from}`);
      const doses = doseCounts(meds, logs, from, local.date);
      data.week = {
        workouts: (await workoutsSince(6)).filter((w) => w.finished_at && dayOf(w.started_at) >= from).length,
        moodDays: (await db.select('mood_entries', `select=id&${u}&date=gte.${from}`)).length,
        dosesDone: doses.done,
        dosesExpected: doses.expected,
      };
    }

    for (const n of collect(settings, local, data)) {
      // Registra antes de enviar: se outra execução já registrou esta chave, não repete.
      if (!(await db.insertOnce('notification_log', { user_id: userId, key: n.key }))) continue;
      for (const sub of userSubs) {
        let status = 0;
        try { status = await send(sub, { title: n.title, body: n.body, url: n.url, tag: n.tag }); } catch { status = 0; }
        if (status === 404 || status === 410) { await db.remove('push_subscriptions', `endpoint=eq.${encodeURIComponent(sub.endpoint)}`); summary.expired += 1; }
        else if (status >= 200 && status < 300) summary.sent += 1;
        else summary.failed += 1;
      }
    }
  }
  // Faxina diária do registro de envios (só serve para evitar repetição no mesmo dia).
  if (now.getUTCHours() === 6 && now.getUTCMinutes() === 0) {
    await db.remove('notification_log', `sent_at=lt.${new Date(now.getTime() - 7 * 86400000).toISOString()}`);
  }
  return summary;
}
