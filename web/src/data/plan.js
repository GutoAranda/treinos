// Agenda do dia: tarefas colocadas em horários, como em um calendário.
// Cada bloco: { date: 'AAAA-MM-DD', start: minutos desde 0h, dur: minutos, remind: minutos antes (nulo = sem lembrete) }.
export const SNAP = 15;
export const MIN_DUR = 15;
export const DAY_START = 0; // a linha do tempo cobre o dia inteiro, da 0h à meia-noite
export const DAY_END = 24 * 60;

export const snap = (min) => Math.round(min / SNAP) * SNAP;
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
export const fromHhmm = (text) => { const m = /^(\d\d):(\d\d)$/.exec(text ?? ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };

/** Mantém o bloco dentro do dia e alinhado à grade de 15 minutos. */
export function fitBlock({ start, dur }) {
  const d = clamp(snap(dur), MIN_DUR, DAY_END - DAY_START);
  return { start: clamp(snap(start), DAY_START, DAY_END - d), dur: d };
}

/** Primeiro horário livre de `dur` minutos a partir de `from`, sem encostar nos blocos já existentes. */
export function nextFreeSlot(blocks, from, dur = 30) {
  let start = clamp(Math.ceil(from / SNAP) * SNAP, DAY_START, DAY_END - dur);
  const busy = [...blocks].sort((a, b) => a.start - b.start);
  for (const b of busy) {
    if (start + dur <= b.start) break;
    if (start < b.start + b.dur) start = b.start + b.dur;
  }
  return Math.min(start, DAY_END - dur);
}

/**
 * Distribui blocos que se sobrepõem em colunas lado a lado.
 * Devolve, para cada bloco, { col, cols }: a coluna que ocupa e quantas colunas o grupo tem.
 */
export function layoutColumns(blocks) {
  const sorted = [...blocks].sort((a, b) => a.start - b.start || b.dur - a.dur);
  const out = new Map();
  let group = [];
  let groupEnd = -1;
  const close = () => { const cols = Math.max(0, ...group.map((g) => out.get(g.id).col)) + 1; group.forEach((g) => { out.get(g.id).cols = cols; }); group = []; };
  for (const b of sorted) {
    if (group.length && b.start >= groupEnd) close();
    const used = new Set(group.filter((g) => g.start + g.dur > b.start).map((g) => out.get(g.id).col));
    let col = 0;
    while (used.has(col)) col += 1;
    out.set(b.id, { col, cols: 1 });
    group.push(b);
    groupEnd = Math.max(groupEnd, b.start + b.dur);
  }
  if (group.length) close();
  return out;
}

/** Lembretes que vencem agora: o horário do aviso já passou, há no máximo `window` minutos, e ainda não foi mostrado. */
export function dueReminders(blocks, nowMin, fired = new Set(), window = 10) {
  return blocks.filter((b) => b.remind != null && !fired.has(b.key) && nowMin >= b.start - b.remind && nowMin < b.start - b.remind + window && nowMin < b.start + b.dur);
}

/** Arquivo de calendário (.ics) com os blocos do dia e seus alarmes, para o calendário do celular avisar com o app fechado. */
export function planToIcs(date, blocks, stamp = new Date()) {
  const day = date.replace(/-/g, '');
  const t = (min) => `${day}T${hhmm(min).replace(':', '')}00`;
  const esc = (text) => String(text).replace(/[\;,]/g, (c) => `\\${c}`).replace(/\n/g, ' ');
  const now = stamp.toISOString().replace(/[-:]|\.\d+/g, '');
  const events = blocks.map((b) => [
    'BEGIN:VEVENT', `UID:treinos-agenda-${date}-${b.id}@treinos`, `DTSTAMP:${now}`, `DTSTART:${t(b.start)}`, `DTEND:${t(Math.min(b.start + b.dur, DAY_END - 1))}`, `SUMMARY:${esc(b.text)}`,
    ...(b.remind != null ? ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(b.text)}`, `TRIGGER:-PT${b.remind}M`, 'END:VALARM'] : []),
    'END:VEVENT',
  ].join('\r\n'));
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//treinos//pt-BR', ...events, 'END:VCALENDAR'].join('\r\n');
}
