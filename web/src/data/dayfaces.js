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

/** Saudação pela hora do dia. */
export const greeting = (hour) => (hour < 5 ? 'Boa noite' : hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite');
