// Decide quais notificações são devidas agora para um usuário. Sem rede: recebe os dados e devolve a lista.
// Cada notificação tem uma chave única; quem envia garante que cada chave só sai uma vez.

const WINDOW = 4; // minutos de tolerância, caso uma execução do agendador atrase ou falhe
const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const isDue = (nowMin, hhmm, offset = 0) => {
  const diff = nowMin - (toMin(hhmm) + offset);
  return diff >= 0 && diff <= WINDOW;
};
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Data, hora e dia da semana no fuso do usuário. */
export function localNow(date, timeZone) {
  let parts;
  try {
    parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(date);
  } catch {
    return localNow(date, 'America/Sao_Paulo'); // fuso inválido gravado no perfil
  }
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute), weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
}

export function addDays(dateKey, n) {
  const d = new Date(`${dateKey}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** O que precisa ser consultado neste minuto (evita ler o banco inteiro a cada execução). */
export function plan(settings, now) {
  return {
    daily: !!settings.daily && isDue(now.minutes, settings.daily_time),
    workout: !!settings.workout && isDue(now.minutes, settings.workout_time),
    weekly: !!settings.weekly && now.weekday === 0 && isDue(now.minutes, settings.weekly_time),
  };
}

const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const dueAt = (nowMin, min) => nowMin - min >= 0 && nowMin - min <= WINDOW;

/**
 * Lembretes definidos no próprio app (preferências da conta) que vencem neste minuto:
 * blocos da agenda do dia com lembrete e o treino de hoje (horário do check-in ou o padrão dos Ajustes).
 * Devolve só o que vence agora, para o envio consultar o resto (texto da pendência, rotina do dia).
 */
export function agendaDue(prefs, now) {
  const blocks = [];
  for (const [id, p] of Object.entries(prefs?.todo_plan ?? {})) {
    if (p?.date === now.date && p.remind != null && Number.isFinite(p.start) && dueAt(now.minutes, p.start - p.remind)) blocks.push({ id, start: p.start });
  }
  const today = prefs?.workout_today?.date === now.date ? prefs.workout_today : null;
  const def = prefs?.workout_default ?? {};
  const w = today ? (today.skip ? null : { start: today.start, remind: today.remind ?? null })
    : (/^\d\d:\d\d$/.test(def.time ?? '') ? { start: toMin(def.time), remind: def.remind ?? null } : null);
  const workout = w && w.remind != null && Number.isFinite(w.start) && dueAt(now.minutes, w.start - w.remind) ? { start: w.start } : null;
  // Com horário de treino definido no app, o aviso fixo "Treino do dia" das notificações não é usado (evita dois avisos).
  return { blocks, workout, ownsWorkout: !!w };
}

/** Lembrete do check-in da manhã (preferência da conta). Sem preferência gravada: ligado, às 07:30. */
export function ritualDue(prefs, now) {
  const c = prefs?.checkin_remind ?? {};
  const time = /^\d\d:\d\d$/.test(c.time ?? '') ? c.time : '07:30';
  return { checkin: c.on !== false && isDue(now.minutes, time) };
}

const medLabel = (m) => `${m.name}${m.dose ? ` ${m.dose}` : ''}`;

/**
 * @param data { meds, logs (de hoje), mood (de hoje ou nulo), habits, habitLogs (de hoje),
 *               routineToday (nome ou nulo), trainedToday, week: { workouts, moodDays, dosesDone, dosesExpected } }
 */
export function collect(settings, now, data) {
  const out = [];
  const taken = new Set((data.logs ?? []).filter((l) => l.slot).map((l) => `${l.medication_id}|${l.slot}`));
  const slots = new Map(); // "08:00" -> medicações desse horário ainda não marcadas
  for (const m of (data.meds ?? []).filter((x) => x.active && !x.as_needed)) {
    for (const t of m.times ?? []) if (!taken.has(`${m.id}|${t}`)) slots.set(t, [...(slots.get(t) ?? []), m]);
  }
  for (const [time, meds] of slots) {
    const names = meds.map(medLabel).join(', ');
    if (settings.dose && isDue(now.minutes, time)) {
      out.push({ key: `dose|${now.date}|${time}`, title: 'Hora da medicação', body: names, url: '#/', tag: `dose-${time}` });
    }
    if (settings.late && isDue(now.minutes, time, settings.late_minutes ?? 45)) {
      out.push({ key: `late|${now.date}|${time}`, title: 'Dose ainda não marcada', body: `${names} · prevista para ${time}`, url: '#/', tag: `dose-${time}` });
    }
  }

  const due = plan(settings, now);
  if (data.checkinDue && !data.dayLog?.checkin_at) {
    out.push({ key: `checkin|${now.date}`, title: 'Check-in da manhã', body: 'Como você dormiu e acordou. Leva uns 20 segundos.', url: '#/', tag: 'checkin' });
  }
  if (due.daily) {
    const doneHabits = new Set((data.habitLogs ?? []).map((l) => l.habit_id));
    const pending = (data.habits ?? []).filter((h) => h.active && !doneHabits.has(h.id)).length;
    // O checkout grava o registro do dia; quem registrou pelo diário também conta como dia fechado.
    const closed = !!data.dayLog?.checkout_at || !!data.mood;
    const habits = pending > 0 ? plural(pending, 'hábito', 'hábitos') : '';
    if (!closed) out.push({ key: `daily|${now.date}`, title: 'Checkout da noite', body: `Como foi o dia e o que fica para amanhã.${habits ? ` Falta também: ${habits}.` : ''}`, url: '#/', tag: 'daily' });
    else if (habits) out.push({ key: `daily|${now.date}`, title: 'Hábitos de hoje', body: `Falta: ${habits}.`, url: '#/saude/habitos', tag: 'daily' });
  }
  for (const b of data.agenda ?? []) {
    out.push({ key: `agenda|${now.date}|${b.id}|${b.start}`, title: b.text, body: b.start > now.minutes ? `Começa às ${hhmm(b.start)}.` : 'Agora.', url: '#/agenda', tag: `agenda-${b.id}` });
  }
  if (data.workoutAt && data.routineToday && !data.trainedToday) {
    out.push({ key: `workout|${now.date}`, title: 'Treino de hoje', body: `${data.routineToday} · ${data.workoutAt.start > now.minutes ? `às ${hhmm(data.workoutAt.start)}` : 'agora'}`, url: '#/rotinas', tag: 'workout' });
  }
  if (due.workout && !data.ownsWorkout && data.routineToday && !data.trainedToday) {
    out.push({ key: `workout|${now.date}`, title: 'Treino de hoje', body: data.routineToday, url: '#/', tag: 'workout' });
  }
  if (due.weekly && data.week) {
    const w = data.week;
    const parts = [plural(w.workouts, 'treino', 'treinos'), `${w.moodDays}/7 registros de humor`];
    if (w.dosesExpected > 0) parts.push(`${Math.round((w.dosesDone / w.dosesExpected) * 100)}% das doses`);
    out.push({ key: `weekly|${now.date}`, title: 'Sua semana', body: parts.join(' · '), url: '#/saude/relatorio', tag: 'weekly' });
  }
  return out;
}

/** Doses de horário fixo previstas e tomadas em um intervalo de datas (medicações ativas, desde o cadastro). */
export function doseCounts(meds, logs, from, to) {
  const taken = new Set(logs.filter((l) => l.slot).map((l) => `${l.medication_id}|${l.date}|${l.slot}`));
  let expected = 0;
  let done = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    for (const m of meds) {
      if (!m.active || m.as_needed || (m.created_at ?? '').slice(0, 10) > d) continue;
      for (const t of m.times ?? []) { expected += 1; if (taken.has(`${m.id}|${d}|${t}`)) done += 1; }
    }
  }
  return { expected, done };
}
