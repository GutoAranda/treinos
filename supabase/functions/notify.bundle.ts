// ARQUIVO GERADO por "npm run build:function" a partir de supabase/functions/notify/. Não edite à mão.
// Cole este conteúdo inteiro no editor de Edge Functions do Supabase, na função "notify".
// @ts-nocheck

// supabase/functions/notify/logic.js
var WINDOW = 4;
var toMin = (hhmm2) => Number(hhmm2.slice(0, 2)) * 60 + Number(hhmm2.slice(3, 5));
var isDue = (nowMin, hhmm2, offset = 0) => {
  const diff = nowMin - (toMin(hhmm2) + offset);
  return diff >= 0 && diff <= WINDOW;
};
var plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
function localNow(date, timeZone) {
  let parts;
  try {
    parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short" }).formatToParts(date);
  } catch {
    return localNow(date, "America/Sao_Paulo");
  }
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute), weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday) };
}
function addDays(dateKey, n) {
  const d = /* @__PURE__ */ new Date(`${dateKey}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function plan(settings, now) {
  return {
    daily: !!settings.daily && isDue(now.minutes, settings.daily_time),
    workout: !!settings.workout && isDue(now.minutes, settings.workout_time),
    weekly: !!settings.weekly && now.weekday === 0 && isDue(now.minutes, settings.weekly_time)
  };
}
var hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
var dueAt = (nowMin, min) => nowMin - min >= 0 && nowMin - min <= WINDOW;
function agendaDue(prefs, now) {
  const blocks = [];
  for (const [id, p] of Object.entries(prefs?.todo_plan ?? {})) {
    if (p?.date === now.date && p.remind != null && Number.isFinite(p.start) && dueAt(now.minutes, p.start - p.remind)) blocks.push({ id, start: p.start });
  }
  const today = prefs?.workout_today?.date === now.date ? prefs.workout_today : null;
  const def = prefs?.workout_default ?? {};
  const w = today ? today.skip ? null : { start: today.start, remind: today.remind ?? null } : /^\d\d:\d\d$/.test(def.time ?? "") ? { start: toMin(def.time), remind: def.remind ?? null } : null;
  const workout = w && w.remind != null && Number.isFinite(w.start) && dueAt(now.minutes, w.start - w.remind) ? { start: w.start } : null;
  return { blocks, workout, ownsWorkout: !!w };
}
function ritualDue(prefs, now) {
  const c = prefs?.checkin_remind ?? {};
  const time = /^\d\d:\d\d$/.test(c.time ?? "") ? c.time : "07:30";
  return { checkin: c.on !== false && isDue(now.minutes, time) };
}
var medLabel = (m) => `${m.name}${m.dose ? ` ${m.dose}` : ""}`;
function collect(settings, now, data) {
  const out = [];
  const taken = new Set((data.logs ?? []).filter((l) => l.slot).map((l) => `${l.medication_id}|${l.slot}`));
  const slots = /* @__PURE__ */ new Map();
  for (const m of (data.meds ?? []).filter((x) => x.active && !x.as_needed)) {
    for (const t of m.times ?? []) if (!taken.has(`${m.id}|${t}`)) slots.set(t, [...slots.get(t) ?? [], m]);
  }
  for (const [time, meds] of slots) {
    const names = meds.map(medLabel).join(", ");
    if (settings.dose && isDue(now.minutes, time)) {
      out.push({ key: `dose|${now.date}|${time}`, title: "Hora da medica\xE7\xE3o", body: names, url: "#/", tag: `dose-${time}` });
    }
    if (settings.late && isDue(now.minutes, time, settings.late_minutes ?? 45)) {
      out.push({ key: `late|${now.date}|${time}`, title: "Dose ainda n\xE3o marcada", body: `${names} \xB7 prevista para ${time}`, url: "#/", tag: `dose-${time}` });
    }
  }
  const due = plan(settings, now);
  if (data.checkinDue && !data.dayLog?.checkin_at) {
    out.push({ key: `checkin|${now.date}`, title: "Check-in da manh\xE3", body: "Como voc\xEA dormiu e acordou. Leva uns 20 segundos.", url: "#/", tag: "checkin" });
  }
  if (due.daily) {
    const doneHabits = new Set((data.habitLogs ?? []).map((l) => l.habit_id));
    const pending = (data.habits ?? []).filter((h) => h.active && !doneHabits.has(h.id)).length;
    const closed = !!data.dayLog?.checkout_at || !!data.mood;
    const habits = pending > 0 ? plural(pending, "h\xE1bito", "h\xE1bitos") : "";
    if (!closed) out.push({ key: `daily|${now.date}`, title: "Checkout da noite", body: `Como foi o dia e o que fica para amanh\xE3.${habits ? ` Falta tamb\xE9m: ${habits}.` : ""}`, url: "#/", tag: "daily" });
    else if (habits) out.push({ key: `daily|${now.date}`, title: "H\xE1bitos de hoje", body: `Falta: ${habits}.`, url: "#/saude/habitos", tag: "daily" });
  }
  for (const b of data.agenda ?? []) {
    out.push({ key: `agenda|${now.date}|${b.id}|${b.start}`, title: b.text, body: b.start > now.minutes ? `Come\xE7a \xE0s ${hhmm(b.start)}.` : "Agora.", url: "#/agenda", tag: `agenda-${b.id}` });
  }
  if (data.workoutAt && data.routineToday && !data.trainedToday) {
    out.push({ key: `workout|${now.date}`, title: "Treino de hoje", body: `${data.routineToday} \xB7 ${data.workoutAt.start > now.minutes ? `\xE0s ${hhmm(data.workoutAt.start)}` : "agora"}`, url: "#/rotinas", tag: "workout" });
  }
  if (due.workout && !data.ownsWorkout && data.routineToday && !data.trainedToday) {
    out.push({ key: `workout|${now.date}`, title: "Treino de hoje", body: data.routineToday, url: "#/", tag: "workout" });
  }
  if (due.weekly && data.week) {
    const w = data.week;
    const parts = [plural(w.workouts, "treino", "treinos"), `${w.moodDays}/7 registros de humor`];
    if (w.dosesExpected > 0) parts.push(`${Math.round(w.dosesDone / w.dosesExpected * 100)}% das doses`);
    out.push({ key: `weekly|${now.date}`, title: "Sua semana", body: parts.join(" \xB7 "), url: "#/saude/relatorio", tag: "weekly" });
  }
  return out;
}
function doseCounts(meds, logs, from, to) {
  const taken = new Set(logs.filter((l) => l.slot).map((l) => `${l.medication_id}|${l.date}|${l.slot}`));
  let expected = 0;
  let done = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    for (const m of meds) {
      if (!m.active || m.as_needed || (m.created_at ?? "").slice(0, 10) > d) continue;
      for (const t of m.times ?? []) {
        expected += 1;
        if (taken.has(`${m.id}|${d}|${t}`)) done += 1;
      }
    }
  }
  return { expected, done };
}

// supabase/functions/notify/run.js
async function run({ db, send, now = /* @__PURE__ */ new Date() }) {
  const summary = { users: 0, sent: 0, expired: 0, failed: 0 };
  const subs = await db.select("push_subscriptions", "select=*");
  const byUser = /* @__PURE__ */ new Map();
  for (const s of subs) byUser.set(s.user_id, [...byUser.get(s.user_id) ?? [], s]);
  if (byUser.size === 0) return summary;
  const settingsRows = await db.select("notification_settings", "select=*");
  const prefRows = await db.select("user_settings", "select=user_id,data").catch(() => []);
  for (const [userId, userSubs] of byUser) {
    const settings = settingsRows.find((r) => r.user_id === userId);
    if (!settings) continue;
    summary.users += 1;
    const local = localNow(now, settings.timezone);
    const u = `user_id=eq.${userId}`;
    const data = {};
    if (settings.dose || settings.late) {
      data.meds = await db.select("medications", `select=*&${u}&active=eq.true`);
      data.logs = data.meds.length ? await db.select("medication_logs", `select=medication_id,slot&${u}&date=eq.${local.date}`) : [];
    }
    const due = plan(settings, local);
    const prefs = prefRows.find((r) => r.user_id === userId)?.data;
    data.checkinDue = ritualDue(prefs, local).checkin;
    if (due.daily || data.checkinDue) data.dayLog = (await db.select("day_logs", `select=checkin_at,checkout_at&${u}&date=eq.${local.date}`).catch(() => []))[0] ?? null;
    if (due.daily) {
      data.mood = (await db.select("mood_entries", `select=id&${u}&date=eq.${local.date}`))[0] ?? null;
      data.habits = await db.select("habits", `select=id,active&${u}`);
      data.habitLogs = await db.select("habit_logs", `select=habit_id&${u}&date=eq.${local.date}`);
    }
    const workoutsSince = (days) => db.select("workouts", `select=started_at,finished_at&${u}&started_at=gte.${addDays(local.date, -days - 1)}T00:00:00Z`);
    const dayOf = (iso) => localNow(new Date(iso), settings.timezone).date;
    const own = agendaDue(prefs, local);
    data.ownsWorkout = own.ownsWorkout;
    if (own.blocks.length) {
      const rows = await db.select("todos", `select=id,text,done&${u}&id=in.(${own.blocks.map((b) => b.id).join(",")})`).catch(() => []);
      data.agenda = own.blocks.map((b) => ({ ...b, text: rows.find((t) => String(t.id) === String(b.id) && !t.done)?.text })).filter((b) => b.text);
    }
    if (own.workout) data.workoutAt = own.workout;
    if (due.workout || own.workout) {
      const [plan_] = await db.select("schedule", `select=routine_id&${u}&weekday=eq.${local.weekday}`);
      const [routine] = plan_ ? await db.select("routines", `select=name&id=eq.${plan_.routine_id}`) : [];
      data.routineToday = routine?.name ?? null;
      data.trainedToday = (await workoutsSince(0)).some((w) => dayOf(w.started_at) === local.date);
    }
    if (due.weekly) {
      const from = addDays(local.date, -6);
      const meds = data.meds ?? await db.select("medications", `select=*&${u}&active=eq.true`);
      const logs = await db.select("medication_logs", `select=medication_id,slot,date&${u}&date=gte.${from}`);
      const doses = doseCounts(meds, logs, from, local.date);
      data.week = {
        workouts: (await workoutsSince(6)).filter((w) => w.finished_at && dayOf(w.started_at) >= from).length,
        moodDays: (await db.select("mood_entries", `select=id&${u}&date=gte.${from}`)).length,
        dosesDone: doses.done,
        dosesExpected: doses.expected
      };
    }
    for (const n of collect(settings, local, data)) {
      if (!await db.insertOnce("notification_log", { user_id: userId, key: n.key })) continue;
      for (const sub of userSubs) {
        let status = 0;
        try {
          status = await send(sub, { title: n.title, body: n.body, url: n.url, tag: n.tag });
        } catch {
          status = 0;
        }
        if (status === 404 || status === 410) {
          await db.remove("push_subscriptions", `endpoint=eq.${encodeURIComponent(sub.endpoint)}`);
          summary.expired += 1;
        } else if (status >= 200 && status < 300) summary.sent += 1;
        else summary.failed += 1;
      }
    }
  }
  if (now.getUTCHours() === 6 && now.getUTCMinutes() === 0) {
    await db.remove("notification_log", `sent_at=lt.${new Date(now.getTime() - 7 * 864e5).toISOString()}`);
  }
  return summary;
}

// supabase/functions/notify/webpush.js
var te = new TextEncoder();
var b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
var fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
var concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}
async function encrypt(payload, { p256dh, auth }) {
  const uaPublic = fromB64url(p256dh);
  const authSecret = fromB64url(auth);
  const server = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const serverPublic = new Uint8Array(await crypto.subtle.exportKey("raw", server.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, server.privateKey, 256));
  const ikm = await hkdf(authSecret, shared, concat(te.encode("WebPush: info\0"), uaPublic, serverPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, te.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const plain = concat(te.encode(payload), new Uint8Array([2]));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, plain));
  const header = concat(salt, new Uint8Array([0, 0, 16, 0]), new Uint8Array([serverPublic.length]), serverPublic);
  return concat(header, cipher);
}
async function vapidAuth(endpoint, { publicKey, privateKey, subject }) {
  const pub = fromB64url(publicKey);
  const jwk = { kty: "EC", crv: "P-256", d: privateKey, x: b64url(pub.slice(1, 33)), y: b64url(pub.slice(33, 65)) };
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const part = (obj) => b64url(te.encode(JSON.stringify(obj)));
  const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1e3) + 12 * 3600, sub: subject })}`;
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, te.encode(unsigned));
  return `vapid t=${unsigned}.${b64url(sig)}, k=${publicKey}`;
}
async function sendPushRaw(subscription, payload, vapid, fetchFn = fetch) {
  return fetchFn(subscription.endpoint, {
    method: "POST",
    headers: {
      Authorization: await vapidAuth(subscription.endpoint, vapid),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: "3600",
      // se o aparelho estiver sem rede, o aviso vale por 1 hora
      Urgency: "high"
    },
    body: await encrypt(JSON.stringify(payload), subscription)
  });
}
async function sendPush(subscription, payload, vapid, fetchFn = fetch) {
  return (await sendPushRaw(subscription, payload, vapid, fetchFn)).status;
}

// supabase/functions/notify/index.ts
var VERSION = "2026-12-01b";
var CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
var json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...CORS, "Content-Type": "application/json" } });
var env = (name) => Deno.env.get(name) ?? "";
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const bearer = req.headers.get("authorization") ?? "";
  const asked = await req.clone().json().catch(() => ({}));
  if (asked?.test === true && /^bearer /i.test(bearer)) {
    try {
      const service = env("SUPABASE_SERVICE_ROLE_KEY");
      const who = await fetch(`${env("SUPABASE_URL")}/auth/v1/user`, { headers: { apikey: service, Authorization: bearer } });
      if (!who.ok) return json({ error: "sess\xE3o inv\xE1lida" }, 401);
      const user = await who.json();
      const h = { apikey: service, Authorization: `Bearer ${service}` };
      const subs = await (await fetch(`${env("SUPABASE_URL")}/rest/v1/push_subscriptions?select=*&user_id=eq.${user.id}`, { headers: h })).json();
      const keys = { publicKey: env("VAPID_PUBLIC_KEY"), privateKey: env("VAPID_PRIVATE_KEY"), subject: env("SUPABASE_URL") };
      const devices = [];
      for (const sub of Array.isArray(subs) ? subs : []) {
        try {
          const res = await sendPushRaw(sub, { title: "Aviso de teste", body: "O servidor conseguiu chegar a este aparelho.", url: "#/ajustes", tag: "teste" }, keys);
          devices.push({ service: new URL(sub.endpoint).host, status: res.status, detail: res.ok ? "" : (await res.text()).slice(0, 200) });
        } catch (err) {
          devices.push({ service: new URL(sub.endpoint).host, status: 0, detail: String(err?.message ?? err).slice(0, 200) });
        }
      }
      return json({ version: VERSION, secrets: { vapid_public: !!keys.publicKey, vapid_private: !!keys.privateKey, cron: !!env("CRON_SECRET") }, public_key: keys.publicKey, devices });
    } catch (err) {
      return json({ version: VERSION, error: String(err?.message ?? err) }, 500);
    }
  }
  if (!env("CRON_SECRET") || req.headers.get("x-cron-secret") !== env("CRON_SECRET")) {
    return new Response("forbidden", { status: 403, headers: CORS });
  }
  const base = `${env("SUPABASE_URL")}/rest/v1`;
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const headers = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
  const rest = async (path, init = {}) => {
    const res = await fetch(`${base}/${path}`, { ...init, headers: { ...headers, ...init.headers ?? {} } });
    if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
    return res.status === 204 ? [] : res.json();
  };
  const db = {
    select: (table, query) => rest(`${table}?${query}`),
    insertOnce: async (table, row) => (await rest(table, { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=representation" }, body: JSON.stringify(row) })).length > 0,
    remove: (table, query) => rest(`${table}?${query}`, { method: "DELETE" })
  };
  const vapid = { publicKey: env("VAPID_PUBLIC_KEY"), privateKey: env("VAPID_PRIVATE_KEY"), subject: env("SUPABASE_URL") };
  try {
    const summary = await run({ db, send: (sub, payload) => sendPush(sub, payload, vapid) });
    return Response.json(summary);
  } catch (err) {
    console.error(err);
    return Response.json({ error: String(err?.message ?? err) }, { status: 500 });
  }
});
