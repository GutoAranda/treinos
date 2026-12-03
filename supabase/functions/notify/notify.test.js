import { test } from 'node:test';
import assert from 'node:assert/strict';
import { b64url, encrypt, fromB64url, sendPush, vapidAuth } from './webpush.js';
import { collect, doseCounts, localNow, ritualDue } from './logic.js';
import { run } from './run.js';

const te = new TextEncoder();
const hkdf = async (salt, ikm, info, length) => {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
};
const cat = (...p) => Uint8Array.from(p.flatMap((x) => [...x]));

/** Um navegador inscrito de mentira: gera as chaves e sabe decifrar o que recebe (RFC 8291, lado do aparelho). */
async function fakeBrowser() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return {
    subscription: { endpoint: 'https://push.example.test/send/abc', p256dh: b64url(pub), auth: b64url(auth) },
    async decrypt(body) {
      const salt = body.slice(0, 16);
      assert.deepEqual([...body.slice(16, 20)], [0, 0, 16, 0]);
      const idlen = body[20];
      const serverPub = body.slice(21, 21 + idlen);
      const serverKey = await crypto.subtle.importKey('raw', serverPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
      const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: serverKey }, pair.privateKey, 256));
      const ikm = await hkdf(auth, shared, cat(te.encode('WebPush: info\0'), pub, serverPub), 32);
      const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
      const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
      const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
      const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, body.slice(21 + idlen)));
      assert.equal(plain.at(-1), 2);
      return new TextDecoder().decode(plain.slice(0, -1));
    },
  };
}

/** Par de chaves do app, no mesmo formato que a tela de Ajustes gera. */
async function vapidKeys() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const publicKey = b64url(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
  return { vapid: { publicKey, privateKey: jwk.d, subject: 'https://exemplo.test' }, verifyKey: pair.publicKey };
}

test('web push: o aparelho consegue decifrar e a assinatura VAPID confere', async () => {
  const browser = await fakeBrowser();
  const { vapid, verifyKey } = await vapidKeys();
  const message = JSON.stringify({ title: 'Hora da medicação', body: 'Remédio A 300 mg · ção' });
  assert.equal(await browser.decrypt(await encrypt(message, browser.subscription)), message);

  let request;
  const status = await sendPush(browser.subscription, { title: 'Oi' }, vapid, async (url, init) => { request = { url, ...init }; return { status: 201 }; });
  assert.equal(status, 201);
  assert.equal(request.url, browser.subscription.endpoint);
  assert.equal(request.headers['Content-Encoding'], 'aes128gcm');
  assert.equal(await browser.decrypt(request.body), '{"title":"Oi"}');

  const [, t, k] = request.headers.Authorization.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.equal(k, vapid.publicKey);
  const [h, c, sig] = t.split('.');
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, verifyKey, fromB64url(sig), te.encode(`${h}.${c}`)));
  const claims = JSON.parse(new TextDecoder().decode(fromB64url(c)));
  assert.equal(claims.aud, 'https://push.example.test');
  assert.ok(claims.exp > Date.now() / 1000 && claims.exp <= Date.now() / 1000 + 24 * 3600);
  assert.match(await vapidAuth('https://outro.test/x', vapid), /^vapid t=/);
});

const S = { timezone: 'America/Sao_Paulo', dose: true, late: true, late_minutes: 45, daily: true, daily_time: '21:00', workout: true, workout_time: '18:00', weekly: true, weekly_time: '18:00' };
const at = (hhmm, date = '2026-11-30', weekday = 1) => ({ date, minutes: Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)), weekday });
const meds = [
  { id: 1, name: 'Remédio A', dose: '300 mg', times: ['08:00', '22:00'], active: true, as_needed: false, created_at: '2026-11-01T00:00:00Z' },
  { id: 2, name: 'Remédio B', dose: '', times: ['08:00'], active: true, as_needed: false, created_at: '2026-11-01T00:00:00Z' },
  { id: 3, name: 'Se precisar', times: [], active: true, as_needed: true },
  { id: 4, name: 'Pausado', times: ['08:00'], active: false, as_needed: false },
];
const keys = (list) => list.map((n) => n.key);

test('fuso horário: converte o instante para a data e hora do usuário', () => {
  assert.deepEqual(localNow(new Date('2026-12-01T01:30:00Z'), 'America/Sao_Paulo'), { date: '2026-11-30', minutes: 22 * 60 + 30, weekday: 1 });
  assert.deepEqual(localNow(new Date('2026-12-01T01:30:00Z'), 'Europe/Lisbon'), { date: '2026-12-01', minutes: 90, weekday: 2 });
  assert.equal(localNow(new Date('2026-12-01T01:30:00Z'), 'Fuso/Invalido').date, '2026-11-30');
});

test('doses: um aviso por horário, só do que não foi marcado, e um único aviso de atraso', () => {
  const none = { meds, logs: [] };
  assert.deepEqual(keys(collect(S, at('07:59'), none)), []);
  const due = collect(S, at('08:00'), none);
  assert.deepEqual(keys(due), ['dose|2026-11-30|08:00']);
  assert.equal(due[0].body, 'Remédio A 300 mg, Remédio B', 'medicações do mesmo horário vêm juntas; pausadas e "se necessário" não entram');
  assert.deepEqual(keys(collect(S, at('08:04'), none)), ['dose|2026-11-30|08:00'], 'tolera atraso do agendador (a chave evita repetir)');
  assert.deepEqual(keys(collect(S, at('08:05'), none)), []);

  const partly = { meds, logs: [{ medication_id: 1, slot: '08:00' }] };
  assert.equal(collect(S, at('08:00'), partly)[0].body, 'Remédio B');
  const all = { meds, logs: [{ medication_id: 1, slot: '08:00' }, { medication_id: 2, slot: '08:00' }] };
  assert.deepEqual(collect(S, at('08:00'), all), []);

  assert.deepEqual(keys(collect(S, at('08:45'), none)), ['late|2026-11-30|08:00']);
  assert.match(collect(S, at('08:45'), none)[0].body, /prevista para 08:00/);
  assert.deepEqual(collect(S, at('08:45'), all), [], 'dose marcada não gera atraso');
  assert.deepEqual(collect(S, at('09:30'), none), [], 'depois do aviso de atraso, mais nada');
  assert.deepEqual(collect({ ...S, late: false }, at('08:45'), none), []);
  assert.deepEqual(collect({ ...S, dose: false, late: false }, at('08:00'), none), []);
});

test('checkout da noite: lembra só se o dia não foi fechado; com o dia fechado, só os hábitos que faltam', () => {
  const habits = [{ id: 1, active: true }, { id: 2, active: true }, { id: 3, active: false }];
  const n = collect(S, at('21:00'), { dayLog: null, mood: null, habits, habitLogs: [{ habit_id: 1 }] });
  assert.deepEqual(keys(n), ['daily|2026-11-30']);
  assert.equal(n[0].title, 'Checkout da noite');
  assert.equal(n[0].body, 'Como foi o dia e o que fica para amanhã. Falta também: 1 hábito.');
  assert.equal(collect(S, at('21:00'), { dayLog: { checkin_at: 'x', checkout_at: null }, mood: null })[0].body, 'Como foi o dia e o que fica para amanhã.', 'só o check-in não fecha o dia');
  const closed = collect(S, at('21:00'), { dayLog: { checkout_at: '2026-11-30T23:00:00Z' }, habits, habitLogs: [] });
  assert.deepEqual([closed[0].title, closed[0].body], ['Hábitos de hoje', 'Falta: 2 hábitos.']);
  assert.equal(collect(S, at('21:00'), { mood: { id: 1 }, habits, habitLogs: [] })[0].body, 'Falta: 2 hábitos.', 'registro pelo diário também fecha o dia');
  assert.deepEqual(collect(S, at('21:00'), { dayLog: { checkout_at: 'x' }, habits, habitLogs: [{ habit_id: 1 }, { habit_id: 2 }] }), [], 'tudo feito: silêncio');
  assert.deepEqual(collect(S, at('20:00'), { mood: null }), []);
  assert.deepEqual(collect({ ...S, daily: false }, at('21:00'), { mood: null }), []);
});

test('check-in da manhã: no horário escolhido, só se ainda não foi feito', () => {
  assert.equal(ritualDue(undefined, at('07:30')).checkin, true, 'sem preferência: ligado às 07:30');
  assert.equal(ritualDue(undefined, at('07:20')).checkin, false);
  assert.equal(ritualDue({ checkin_remind: { on: true, time: '06:15' } }, at('06:17')).checkin, true);
  assert.equal(ritualDue({ checkin_remind: { on: true, time: '06:15' } }, at('07:30')).checkin, false);
  assert.equal(ritualDue({ checkin_remind: { on: false, time: '07:30' } }, at('07:30')).checkin, false);
  const off = { ...S, dose: false, late: false };
  const n = collect(off, at('07:30'), { checkinDue: true, dayLog: null });
  assert.deepEqual([keys(n), n[0].title], [['checkin|2026-11-30'], 'Check-in da manhã']);
  assert.deepEqual(collect(off, at('07:30'), { checkinDue: true, dayLog: { checkin_at: '2026-11-30T09:00:00Z' } }), [], 'já fez: silêncio');
  assert.deepEqual(collect(off, at('07:30'), { checkinDue: false, dayLog: null }), []);
});

test('treino do dia e resumo semanal', () => {
  assert.deepEqual(keys(collect(S, at('18:00'), { routineToday: 'Treino A', trainedToday: false })), ['workout|2026-11-30']);
  assert.deepEqual(collect(S, at('18:00'), { routineToday: 'Treino A', trainedToday: true }), []);
  assert.deepEqual(collect(S, at('18:00'), { routineToday: null, trainedToday: false }), [], 'dia sem treino planejado');
  const week = { workouts: 3, moodDays: 6, dosesDone: 19, dosesExpected: 21 };
  const sunday = collect({ ...S, workout: false }, at('18:00', '2026-11-29', 0), { week });
  assert.deepEqual(keys(sunday), ['weekly|2026-11-29']);
  assert.equal(sunday[0].body, '3 treinos · 6/7 registros de humor · 90% das doses');
  assert.deepEqual(collect({ ...S, workout: false }, at('18:00'), { week }), [], 'só aos domingos');
  assert.deepEqual(doseCounts(meds, [{ medication_id: 1, date: '2026-11-30', slot: '08:00' }], '2026-11-29', '2026-11-30'), { expected: 6, done: 1 });
});

/** Banco de mentira com a mesma interface que a função usa sobre a API REST. */
function fakeRest(tables) {
  const parse = (query) => Object.fromEntries(new URLSearchParams(query));
  const match = (row, q) => Object.entries(q).every(([col, cond]) => {
    if (col === 'select') return true;
    const [op, ...rest] = cond.split('.');
    const v = rest.join('.');
    const cell = String(row[col]);
    return op === 'eq' ? cell === v : op === 'gte' ? cell >= v : op === 'lt' ? cell < v : true;
  });
  return {
    tables,
    select: async (table, query) => (tables[table] ?? []).filter((r) => match(r, parse(query))),
    insertOnce: async (table, row) => {
      tables[table] ??= [];
      if (tables[table].some((r) => r.user_id === row.user_id && r.key === row.key)) return false;
      tables[table].push({ ...row, sent_at: new Date().toISOString() });
      return true;
    },
    remove: async (table, query) => { tables[table] = (tables[table] ?? []).filter((r) => !match(r, parse(query))); },
  };
}

test('execução completa: envia uma vez por aparelho, não repete e remove inscrição expirada', async () => {
  const db = fakeRest({
    push_subscriptions: [{ endpoint: 'https://a.test/1', user_id: 'u1', p256dh: 'x', auth: 'y' }, { endpoint: 'https://a.test/2', user_id: 'u1', p256dh: 'x', auth: 'y' }, { endpoint: 'https://a.test/3', user_id: 'sem-config', p256dh: 'x', auth: 'y' }],
    notification_settings: [{ user_id: 'u1', ...S }],
    medications: [{ ...meds[0], user_id: 'u1' }, { ...meds[0], id: 9, name: 'De outra pessoa', user_id: 'u2' }],
    medication_logs: [],
  });
  const sent = [];
  const send = async (sub, payload) => { sent.push([sub.endpoint, payload.body]); return sub.endpoint.endsWith('/2') ? 410 : 201; };
  const eight = new Date('2026-11-30T11:00:00Z'); // 08:00 em São Paulo

  assert.deepEqual(await run({ db, send, now: eight }), { users: 1, sent: 1, expired: 1, failed: 0 });
  assert.deepEqual(sent, [['https://a.test/1', 'Remédio A 300 mg'], ['https://a.test/2', 'Remédio A 300 mg']]);
  assert.equal(db.tables.push_subscriptions.length, 2, 'inscrição que respondeu 410 foi removida');

  // o agendador roda de novo no minuto seguinte: nada é reenviado
  assert.equal((await run({ db, send, now: new Date(eight.getTime() + 60000) })).sent, 0);
  assert.equal(sent.length, 2);

  // dose marcada antes do prazo de atraso: sem segundo aviso; sem marcar: um aviso
  db.tables.medication_logs.push({ user_id: 'u1', medication_id: 1, slot: '08:00', date: '2026-11-30' });
  assert.equal((await run({ db, send, now: new Date(eight.getTime() + 45 * 60000) })).sent, 0);
  db.tables.medication_logs.length = 0;
  db.tables.notification_log = db.tables.notification_log.filter((r) => !r.key.startsWith('late'));
  assert.equal((await run({ db, send, now: new Date(eight.getTime() + 46 * 60000) })).sent, 1);
  assert.match(sent.at(-1)[1], /prevista para 08:00/);
});

test('execução: fechamento do dia, treino e resumo consultam só o necessário e respeitam o fuso', async () => {
  const db = fakeRest({
    push_subscriptions: [{ endpoint: 'https://a.test/1', user_id: 'u1', p256dh: 'x', auth: 'y' }],
    notification_settings: [{ user_id: 'u1', ...S, dose: false, late: false, daily_time: '21:00', workout_time: '21:00', weekly_time: '21:00' }],
    medications: [{ ...meds[0], user_id: 'u1' }],
    medication_logs: [{ user_id: 'u1', medication_id: 1, slot: '08:00', date: '2026-11-29' }],
    mood_entries: [{ id: 1, user_id: 'u1', date: '2026-11-28' }],
    habits: [{ id: 1, user_id: 'u1', active: true }],
    habit_logs: [],
    schedule: [{ user_id: 'u1', weekday: 0, routine_id: 7 }],
    routines: [{ id: 7, name: 'Treino A' }],
    // 23h de sábado em São Paulo = domingo em UTC: não conta como treino de domingo
    workouts: [{ user_id: 'u1', started_at: '2026-11-29T02:00:00Z', finished_at: '2026-11-29T03:00:00Z' }],
  });
  const sent = [];
  const sunday21 = new Date('2026-11-30T00:00:00Z'); // domingo 29/11, 21:00 em São Paulo
  const summary = await run({ db, send: async (_s, p) => { sent.push(`${p.title}: ${p.body}`); return 201; }, now: sunday21 });
  assert.equal(summary.sent, 3);
  assert.deepEqual(sent.sort(), [
    'Checkout da noite: Como foi o dia e o que fica para amanhã. Falta também: 1 hábito.',
    'Sua semana: 1 treino · 1/7 registros de humor · 7% das doses',
    'Treino de hoje: Treino A',
  ]);
});

test('lembretes definidos no app: agenda do dia e treino com horário do check-in', async () => {
  const { agendaDue, collect: collect2 } = await import('./logic.js');
  const now = { date: '2026-12-01', minutes: 12 * 60 + 15, weekday: 2 };
  const prefs = {
    todo_plan: { 7: { date: '2026-12-01', start: 12 * 60 + 30, dur: 30, remind: 15 }, 8: { date: '2026-12-01', start: 12 * 60 + 30, dur: 30, remind: null }, 9: { date: '2026-11-30', start: 12 * 60 + 30, remind: 15 } },
    workout_default: { time: '18:00', remind: 15 },
    workout_today: { date: '2026-12-01', start: 12 * 60 + 30, dur: 60, remind: 15 },
  };
  const due = agendaDue(prefs, now);
  assert.deepEqual(due, { blocks: [{ id: '7', start: 750 }], workout: { start: 750 }, ownsWorkout: true });
  assert.deepEqual(agendaDue(prefs, { ...now, minutes: 12 * 60 + 25 }).blocks, [], 'fora da janela: não repete');
  assert.equal(agendaDue({ ...prefs, workout_today: { date: '2026-12-01', skip: true } }, now).workout, null, 'hoje sem treino');
  assert.deepEqual(agendaDue({ workout_default: { time: '12:30', remind: 15 } }, now).workout, { start: 750 }, 'sem check-in, vale o padrão');
  assert.deepEqual(agendaDue({}, now), { blocks: [], workout: null, ownsWorkout: false });

  const settings = { dose: false, late: false, daily: false, workout: true, workout_time: '12:15', weekly: false };
  const out = collect2(settings, now, { agenda: [{ id: '7', start: 750, text: 'Ligar para o contador' }], workoutAt: due.workout, ownsWorkout: true, routineToday: 'B · Pernas', trainedToday: false });
  assert.deepEqual(out.map((n) => [n.title, n.body]), [['Ligar para o contador', 'Começa às 12:30.'], ['Treino de hoje', 'B · Pernas · às 12:30']], 'um aviso por coisa; o aviso fixo de treino não duplica');
  assert.equal(collect2(settings, now, { ownsWorkout: false, routineToday: 'B', trainedToday: false }).length, 1, 'sem horário no app, vale o aviso fixo');
});

test('execução: check-in da manhã consulta o registro do dia e não repete', async () => {
  const db = fakeRest({
    push_subscriptions: [{ endpoint: 'https://a.test/1', user_id: 'u1', p256dh: 'x', auth: 'y' }, { endpoint: 'https://a.test/2', user_id: 'u2', p256dh: 'x', auth: 'y' }],
    notification_settings: [{ user_id: 'u1', ...S, dose: false, late: false }, { user_id: 'u2', ...S, dose: false, late: false }],
    user_settings: [{ user_id: 'u1', data: { checkin_remind: { on: true, time: '06:00' } } }, { user_id: 'u2', data: { checkin_remind: { on: true, time: '06:00' } } }],
    day_logs: [{ user_id: 'u2', date: '2026-11-30', checkin_at: '2026-11-30T08:30:00Z', checkout_at: null }],
  });
  const sent = [];
  const send = async (sub, p) => { sent.push(`${sub.user_id} ${p.title}`); return 201; };
  const six = new Date('2026-11-30T09:01:00Z'); // 06:01 em São Paulo
  await run({ db, send, now: six });
  await run({ db, send, now: new Date('2026-11-30T09:03:00Z') });
  assert.deepEqual(sent, ['u1 Check-in da manhã'], 'só quem não fez, e uma vez só');
});
