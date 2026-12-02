/**
 * Hexágono do dia: quanto de cada área (rotina, mente, corpo) foi feito do que estava previsto.
 * Cada face vale de 0 a 1, ou 'livre' quando não havia nada previsto (conta como cumprida).
 */
export const LIVRE = 'livre';

const share = (done, total) => (total > 0 ? Math.min(1, done / total) : LIVRE);

/**
 * @param {object} d
 * @param {{done:number,total:number}} d.rotina hábitos do dia e pendências com prazo para hoje
 * @param {{done:number,total:number}} d.mente check-in, checkout e doses do dia
 * @param {{planned:boolean,trained:boolean}} d.corpo treino previsto e feito
 */
export function dayFaces({ rotina, mente, corpo }) {
  return {
    rotina: share(rotina.done, rotina.total),
    mente: share(mente.done, mente.total),
    corpo: corpo.trained ? 1 : corpo.planned ? 0 : LIVRE,
  };
}

const NAMES = { rotina: 'a rotina', mente: 'a mente', corpo: 'o corpo' };
const list = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} e ${xs[xs.length - 1]}`);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Frase curta que descreve o dia, sem cobrar nem comemorar demais. */
export function dayPhrase(faces) {
  const keys = ['rotina', 'mente', 'corpo'];
  const free = keys.filter((k) => faces[k] === LIVRE);
  const done = keys.filter((k) => faces[k] !== LIVRE && faces[k] >= 1);
  const partial = keys.filter((k) => faces[k] !== LIVRE && faces[k] > 0 && faces[k] < 1);
  const missing = keys.filter((k) => faces[k] === 0);
  if (!partial.length && !missing.length) return free.includes('corpo') && done.length < 3 ? 'Dia em ordem, com descanso.' : 'Dia completo.';
  const parts = [];
  const notes = [];
  if (free.includes('corpo')) notes.push('dia de descanso');
  if (free.includes('rotina')) notes.push('agenda livre');
  if (notes.length) parts.push(`${cap(list(notes))}.`);
  if (done.length) parts.push(`${cap(list(done.map((k) => NAMES[k])))} em dia.`);
  if (partial.length) parts.push(`${cap(list(partial.map((k) => NAMES[k])))} pela metade.`);
  if (missing.length) parts.push(`${missing.length > 1 ? 'Faltam' : 'Falta'} ${list(missing.map((k) => NAMES[k]))}.`);
  return parts.join(' ');
}

/** Saudação pela hora do dia. */
export const greeting = (hour) => (hour < 5 ? 'Boa noite' : hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite');
