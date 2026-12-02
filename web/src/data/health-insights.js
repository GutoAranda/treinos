// Leituras do diário de saúde: linhas por dia, sinais de atenção, associações e regularidade do sono.
// Tudo aqui é cálculo puro (sem tela e sem banco), para poder ser testado.
import { adherence } from './logic.js';

const SHORT_NIGHT = 6;
const MIN_GROUP = 5; // menos dias que isso em um dos lados não sustenta uma comparação
const pct = (n, d) => Math.round((n / d) * 100);
const avg = (list) => list.reduce((a, v) => a + v, 0) / list.length;
const round1 = (v) => Math.round(v * 10) / 10;
const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${String(Math.abs(round1(v))).replace('.', ',')}`;
const hours = (v) => `${String(round1(v)).replace('.', ',')} h`;
const localDay = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/**
 * Uma linha por dia do período, juntando tudo o que foi registrado.
 * mood: registros de humor já com o sono mesclado (mergeSleep); dayLogs: como acordou e produtividade.
 */
export function dayRows({ days, mood = [], dayLogs = [], meds = [], logs = [], workouts = [], extras = [] }) {
  const byMood = new Map(mood.map((m) => [m.date, m]));
  const byLog = new Map(dayLogs.map((d) => [d.date, d]));
  const byExtra = new Map(extras.map((d) => [d.date, d.data ?? {}]));
  const trained = new Set(workouts.map((w) => localDay(w.started_at)));
  const scheduled = meds.some((m) => !m.as_needed);
  return days.map((date) => {
    const m = byMood.get(date);
    const log = byLog.get(date);
    const rated = !!m && !m.sleepOnly;
    const adh = scheduled ? adherence(meds, logs, date, date) : null;
    return {
      date,
      rated,
      depression: rated ? m.depression : null,
      elevation: rated ? m.elevation : null,
      stable: rated ? m.depression === 0 && m.elevation === 0 : null,
      irritability: rated ? m.irritability : null,
      anxiety: rated ? m.anxiety : null,
      energy: rated ? m.energy ?? null : null,
      sleep: m?.sleep_hours != null ? Number(m.sleep_hours) : null,
      bed_time: m?.bed_time ?? null,
      wake_time: m?.wake_time ?? null,
      wake_feeling: log?.wake_feeling ?? null,
      productivity: log?.productivity ?? null,
      trained: trained.has(date),
      doses: adh?.expected ? { done: adh.done, expected: adh.expected } : null,
      signals: byExtra.get(date)?.signals ?? [],
      libido: byExtra.get(date)?.libido ?? null,
      libido_risk: !!byExtra.get(date)?.libido_risk,
      harm: !!byExtra.get(date)?.harm,
      // Pouca necessidade de sono: dormiu menos de 6 h e mesmo assim acordou bem. Diferente de insônia.
      lowSleepNeed: m?.sleep_hours != null && Number(m.sleep_hours) < SHORT_NIGHT && (log?.wake_feeling ?? 0) >= 1,
    };
  });
}

/** Tamanho da sequência de dias, terminando no fim da lista, em que a condição vale (nulo interrompe). */
const trailing = (rows, test) => {
  let n = 0;
  for (let i = rows.length - 1; i >= 0; i--) { if (test(rows[i]) === true) n += 1; else break; }
  return n;
};

/**
 * Sinais de atenção nos dias mais recentes. Não são diagnóstico: apontam padrões que vale observar
 * e comentar com quem acompanha a pessoa. `rows` deve terminar em hoje.
 */
export function attentionSignals(rows) {
  const out = [];
  // O dia de hoje pode ainda não ter registro: as sequências consideram até ontem nesse caso.
  const upTo = (has) => (rows.length && !has(rows.at(-1)) ? rows.slice(0, -1) : rows);
  const nights = upTo((r) => r.sleep != null);
  const rated = upTo((r) => r.rated);

  const short = trailing(nights, (r) => (r.sleep == null ? null : r.sleep < SHORT_NIGHT));
  if (short >= 3) out.push({ key: 'short-nights', level: 'warn', title: `${short} noites seguidas com menos de ${SHORT_NIGHT} h de sono`, text: 'Sono curto por vários dias costuma pesar no humor e na energia. Vale proteger a próxima noite.' });

  const up = trailing(rated, (r) => (r.rated ? r.elevation > 0 : null));
  if (up >= 3) out.push({ key: 'elevation', level: short >= 2 ? 'alert' : 'warn', title: `${up} dias seguidos com elevação`, text: short >= 2 ? 'Veio junto com noites curtas. É um padrão que vale comentar com quem acompanha você.' : 'Observe o sono e o ritmo dos próximos dias.' });

  const down = trailing(rated, (r) => (r.rated ? r.depression > 0 : null));
  if (down >= 3) out.push({ key: 'depression', level: down >= 5 ? 'alert' : 'warn', title: `${down} dias seguidos com depressão`, text: down >= 5 ? 'Já são vários dias. Vale conversar com quem acompanha você.' : 'Observe como seguem os próximos dias.' });

  const last = rated.at(-1);
  if (last?.rated && (last.depression >= 3 || last.elevation >= 3)) out.push({ key: 'severe', level: 'alert', title: `Último registro: ${last.depression >= 3 ? 'depressão' : 'elevação'} grave`, text: 'Se estiver difícil, procure quem acompanha você. Em crise, ligue 188 (CVV, 24h) ou 192 (SAMU).' });

  // Sinais marcados no checkout e o cruzamento de sono com disposição.
  const three = rows.slice(-3);
  const count = (test) => three.filter(test).length;
  if (count((r) => r.lowSleepNeed) >= 2) out.push({ key: 'low-sleep-need', level: 'warn', title: `Dormiu pouco e acordou bem em ${count((r) => r.lowSleepNeed)} dos últimos 3 dias`, text: 'Precisar de menos sono sem sentir falta costuma ser um dos primeiros sinais de elevação.' });
  const racing = trailing(rated, (r) => (r.rated ? (r.signals ?? []).includes('racing') : null));
  if (racing >= 2) out.push({ key: 'racing', level: short >= 2 || count((r) => r.lowSleepNeed) >= 2 ? 'alert' : 'warn', title: `Pensamento acelerado há ${racing} dias`, text: 'Vale observar o sono e comentar com quem acompanha você.' });
  const impulse = count((r) => (r.signals ?? []).includes('impulse'));
  if (impulse >= 2) out.push({ key: 'impulse', level: 'warn', title: `Impulsividade em ${impulse} dos últimos 3 dias`, text: 'Se puder, adie decisões grandes e gastos por alguns dias.' });
  const low = count((r) => (r.signals ?? []).includes('anhedonia') || (r.signals ?? []).includes('isolation'));
  if (low >= 3) out.push({ key: 'withdrawal', level: 'warn', title: 'Perda de prazer ou isolamento nos últimos 3 dias', text: 'Observe como seguem os próximos dias e, se persistir, converse com quem acompanha você.' });
  const libidoUp = trailing(rated, (r) => (r.rated ? (r.libido ?? 0) >= 1 : null));
  if (libidoUp >= 3 || three.some((r) => r.libido_risk)) out.push({ key: 'libido', private: true, level: three.some((r) => r.libido_risk) ? 'alert' : 'warn', title: three.some((r) => r.libido_risk) ? 'Você registrou ter se exposto a risco' : `Libido acima do habitual há ${libidoUp} dias`, text: 'Junto de pouco sono ou aceleração, costuma fazer parte de uma elevação. Vale comentar com quem acompanha você.' });
  if (three.some((r) => r.harm)) out.push({ key: 'harm', private: true, level: 'alert', title: 'Você registrou pensamentos de morte ou de se machucar', text: 'Você não precisa passar por isso só. Fale com quem acompanha você; se estiver difícil agora, ligue 188 (CVV, 24h) ou 192 (SAMU).' });

  const recent = rows.slice(-4, -1).filter((r) => r.doses); // três dias fechados, sem contar hoje
  const missed = recent.reduce((a, r) => a + (r.doses.expected - r.doses.done), 0);
  if (recent.length === 3 && missed >= 3) out.push({ key: 'doses', level: 'warn', title: `${missed} doses sem marcar nos últimos 3 dias`, text: 'Se foram tomadas, marque para o histórico ficar certo. Se não, vale retomar a rotina.' });

  const gap = trailing(rows.slice(0, -1), (r) => !r.rated && r.sleep == null);
  if (gap >= 4 && rows.some((r) => r.rated)) out.push({ key: 'gap', level: 'info', title: `${gap} dias sem registro`, text: 'Dá para preencher os dias anteriores pela aba Saúde.' });
  return out;
}

/** Compara dois grupos de dias; só devolve algo quando os dois têm dias suficientes e a diferença é relevante. */
function compare({ a, b, value, min, format }) {
  const va = a.map(value).filter((v) => v != null);
  const vb = b.map(value).filter((v) => v != null);
  if (va.length < MIN_GROUP || vb.length < MIN_GROUP) return null;
  const ma = avg(va), mb = avg(vb);
  if (Math.abs(ma - mb) < min) return null;
  return { a: format(ma), b: format(mb), na: va.length, nb: vb.length, higher: ma > mb };
}

/**
 * Associações entre sono, humor, treino e medicação no período.
 * São coincidências observadas nos registros da própria pessoa, não relações de causa.
 */
export function associations(rows) {
  const out = [];
  const share = (v) => `${Math.round(v * 100)}%`;
  const unstable = (r) => (r.rated ? (r.stable ? 0 : 1) : null);
  const withSleep = rows.filter((r) => r.sleep != null);

  let c = compare({ a: withSleep.filter((r) => r.sleep < SHORT_NIGHT), b: withSleep.filter((r) => r.sleep >= SHORT_NIGHT), value: unstable, min: 0.2, format: share });
  if (c) out.push({ key: 'sleep-mood', text: `Depois de noites com menos de ${SHORT_NIGHT} h, o humor ficou fora do estável em ${c.a} dos dias; com ${SHORT_NIGHT} h ou mais, em ${c.b}.`, basis: `${c.na} e ${c.nb} dias` });

  // Sono da noite anterior a um dia com elevação (a noite fica registrada no dia em que a pessoa acordou).
  const before = rows.filter((r, i) => rows[i + 1]?.rated && rows[i + 1].elevation > 0);
  const others = rows.filter((r, i) => rows[i + 1]?.rated && rows[i + 1].elevation === 0);
  c = compare({ a: before, b: others, value: (r) => r.sleep, min: 0.5, format: hours });
  if (c) out.push({ key: 'sleep-before-elevation', text: `Na véspera de dias com elevação você dormiu em média ${c.a}; na véspera dos demais, ${c.b}.`, basis: `${c.na} e ${c.nb} noites` });

  c = compare({ a: rows.filter((r) => r.trained), b: rows.filter((r) => !r.trained), value: (r) => r.productivity, min: 0.4, format: signed });
  if (c) out.push({ key: 'training-productivity', text: `Em dias de treino sua produtividade foi ${c.higher ? 'mais alta' : 'mais baixa'} do que nos dias sem treino (${c.a} contra ${c.b}, numa escala de −2 a +2).`, basis: `${c.na} e ${c.nb} dias` });

  c = compare({ a: rows.filter((r) => r.trained), b: rows.filter((r) => !r.trained), value: unstable, min: 0.2, format: share });
  if (c) out.push({ key: 'training-mood', text: `Em dias de treino o humor ficou fora do estável em ${c.a} das vezes; nos dias sem treino, em ${c.b}.`, basis: `${c.na} e ${c.nb} dias` });

  const dosed = rows.filter((r) => r.doses);
  c = compare({ a: dosed.filter((r) => r.doses.done < r.doses.expected), b: dosed.filter((r) => r.doses.done === r.doses.expected), value: unstable, min: 0.2, format: share });
  if (c) out.push({ key: 'doses-mood', text: `Em dias com dose sem marcar, o humor ficou fora do estável em ${c.a} das vezes; com todas as doses, em ${c.b}.`, basis: `${c.na} e ${c.nb} dias` });

  c = compare({ a: withSleep.filter((r) => r.sleep >= 7), b: withSleep.filter((r) => r.sleep < 7), value: (r) => r.wake_feeling, min: 0.4, format: signed });
  if (c) out.push({ key: 'sleep-wake', text: `Com 7 h ou mais de sono você acordou ${c.higher ? 'melhor' : 'pior'} do que com menos (${c.a} contra ${c.b}, numa escala de −2 a +2).`, basis: `${c.na} e ${c.nb} manhãs` });
  return out;
}

// Horários em minutos a partir das 18h, para que 23:30 e 00:30 fiquem vizinhos.
const fromEvening = (t) => (Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) - 18 * 60 + 1440) % 1440;
const clock = (min) => { const m = (Math.round(min) + 18 * 60) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const spread = (list) => { const m = avg(list); return Math.sqrt(avg(list.map((v) => (v - m) ** 2))); };

/** Regularidade dos horários de dormir e acordar: média e variação típica (desvio padrão, em minutos). */
export function sleepRegularity(rows) {
  const nights = rows.filter((r) => r.bed_time && r.wake_time);
  if (nights.length < 3) return null;
  const bed = nights.map((r) => fromEvening(r.bed_time));
  const wake = nights.map((r) => fromEvening(r.wake_time));
  const vary = Math.round(Math.max(spread(bed), spread(wake)));
  return {
    nights: nights.length,
    bed: clock(avg(bed)), bedSpread: Math.round(spread(bed)),
    wake: clock(avg(wake)), wakeSpread: Math.round(spread(wake)),
    label: vary <= 30 ? 'bem regulares' : vary <= 60 ? 'razoavelmente regulares' : 'irregulares',
  };
}
export const eveningOffset = fromEvening;

/**
 * Estoque de uma medicação: o que foi contado menos as doses marcadas desde a contagem.
 * stock: { count, per_dose, at } — `at` é o instante da contagem.
 */
export function stockLeft(med, stock, logs) {
  if (!stock || stock.count == null) return null;
  const per = Number(stock.per_dose) > 0 ? Number(stock.per_dose) : 1;
  const used = logs.filter((l) => l.medication_id === med.id && l.taken_at > stock.at).length * per;
  const left = Math.max(0, round1(stock.count - used));
  const perDay = med.as_needed || !med.active ? 0 : med.times.length * per;
  const days = perDay ? Math.floor(left / perDay) : null;
  return { left, days, low: days != null && days <= 7 };
}

/**
 * Situação de um hábito: quantas vezes na semana atual, a meta e a sequência.
 * Meta 7 = todo dia (sequência em dias); meta menor = vezes por semana (sequência em semanas cumpridas).
 */
export function habitStatus(habitId, logs, goal = 7, today = new Date()) {
  const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const done = new Set(logs.filter((l) => l.habit_id === habitId).map((l) => l.date));
  const shift = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const monday = shift(today, -((today.getDay() + 6) % 7));
  const inWeek = (start) => Array.from({ length: 7 }, (_, i) => key(shift(start, i))).filter((d) => done.has(d)).length;
  const week = inWeek(monday);
  let streak = 0;
  if (goal >= 7) {
    // Hoje ainda em aberto não quebra a sequência.
    let d = done.has(key(today)) ? today : shift(today, -1);
    while (done.has(key(d))) { streak += 1; d = shift(d, -1); }
  } else {
    if (week >= goal) streak += 1;
    for (let start = shift(monday, -7); inWeek(start) >= goal; start = shift(start, -7)) streak += 1;
  }
  return { week, goal, met: week >= Math.min(goal, 7), streak, unit: goal >= 7 ? 'dia' : 'semana' };
}
