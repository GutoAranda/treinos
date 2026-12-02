// Tela Hoje: qual é a próxima ação do momento. Cálculo puro, sem tela nem banco.
import { fitBlock, fromHhmm, hhmm } from './plan.js';

/** Duração aproximada de uma rotina: cerca de 40 s por série mais o descanso, arredondada a 5 min. */
export const routineMinutes = (r) => Math.max(15, Math.round(r.exercises.reduce((a, x) => a + (x.target_sets ?? 3) * (40 + (x.rest_seconds ?? 90)), 0) / 60 / 5) * 5);

/**
 * O treino de hoje como um compromisso do dia: horário, duração e lembrete.
 * Vale o que foi definido no check-in; sem isso, o horário padrão dos Ajustes.
 * Nulo quando não há treino planejado, já foi feito, a pessoa disse que não treina hoje ou não há horário nenhum.
 */
export function workoutBlock({ prefs, routine, today, trained = false }) {
  if (!routine || trained) return null;
  const plan = prefs?.workout_today?.date === today ? prefs.workout_today : null;
  if (plan?.skip) return null;
  const def = prefs?.workout_default ?? {};
  const start = plan?.start ?? fromHhmm(def.time);
  if (start == null) return null;
  const block = fitBlock({ start, dur: plan?.dur ?? routineMinutes(routine) });
  return { id: 'treino', workout: true, routine_id: routine.id, text: routine.name, ...block, remind: plan ? plan.remind ?? null : def.remind ?? null, fromCheckin: !!plan };
}

/**
 * Escolhe a ação a destacar agora, nesta ordem:
 * treino em andamento → check-in da manhã → atividade da agenda em curso ou prestes a começar →
 * dose atrasada → treino planejado → primeira pendência aberta → checkout da noite → nada.
 * O checkout fecha o dia: só aparece quando não resta mais nada para hoje (compromisso, treino, dose ou pendência).
 * Devolve também `next`: uma linha curta sobre o que vem depois.
 */
export function nextAction({ now, checkoutHour = 17, active = null, inDone = false, outDone = false, blocks = [], doses = [], plan = null, trained = false, todos = [], workout = null, skipped = false }) {
  const evening = now >= checkoutHour * 60;
  // O treino com horário entra na fila como qualquer compromisso; atrasado, continua valendo até ser feito.
  const all = workout ? [...blocks, workout] : blocks;
  const upcoming = [...all].filter((b) => b.start + b.dur > now || b.workout).sort((a, b) => a.start - b.start);
  const current = upcoming.find((b) => b.start <= now + 30);
  const late = [...doses].filter((d) => !d.taken && d.time <= now).sort((a, b) => a.time - b.time);
  const nextDose = [...doses].filter((d) => !d.taken && d.time > now).sort((a, b) => a.time - b.time)[0];
  const scheduled = new Set(blocks.map((b) => b.id));
  const loose = todos.filter((t) => !scheduled.has(t.id));
  const after = (skip) => {
    // Com um treino em andamento, o próprio treino não é anunciado de novo como "depois".
    const b = upcoming.find((x) => x !== skip && !(active && x.workout));
    if (b) return `Depois: ${b.text} às ${hhmm(b.start)}`;
    if (nextDose) return `Depois: ${nextDose.label} às ${hhmm(nextDose.time)}`;
    if (plan && !trained && !active && !workout && !skipped) return `Depois: treino ${plan.name}`;
    if (!outDone) return evening ? 'Por último: checkout da noite' : `Checkout a partir das ${checkoutHour}h`;
    return '';
  };

  if (active) return { kind: 'workout-active', label: 'Agora', title: active.name, sub: 'Treino em andamento.', action: 'Continuar treino', next: after() };
  if (!inDone && !evening) return { kind: 'checkin', label: 'Para começar o dia', title: 'Check-in da manhã', sub: 'Como você dormiu e acordou. Leva uns 20 segundos.', action: 'Fazer check-in', next: after() };
  if (current?.workout) {
    const late = current.start + current.dur <= now;
    return { kind: 'workout', routine_id: current.routine_id, label: late ? `Treino das ${hhmm(current.start)}` : current.start <= now ? 'Agora' : `Às ${hhmm(current.start)}`, title: current.text, sub: late ? 'Ainda não feito hoje.' : `${hhmm(current.start)} a ${hhmm(current.start + current.dur)}${current.start > now ? ` · começa em ${current.start - now} min` : ''}`, action: 'Iniciar treino', next: after(current) };
  }
  if (current) {
    const running = current.start <= now;
    return { kind: 'block', id: current.id, label: running ? 'Agora' : `Às ${hhmm(current.start)}`, title: current.text, sub: `${hhmm(current.start)} a ${hhmm(current.start + current.dur)}${running ? '' : ` · começa em ${current.start - now} min`}`, action: 'Concluir', next: after(current) };
  }
  if (late.length) {
    const first = late[0];
    const same = late.filter((d) => d.time === first.time);
    return { kind: 'dose', doses: same, label: `Dose das ${hhmm(first.time)}`, title: same.map((d) => d.label).join(' e '), sub: same.length > 1 ? `${same.length} doses ainda sem marcar.` : 'Ainda sem marcar.', action: same.length > 1 ? 'Marcar as doses' : 'Marcar como tomada', next: after() };
  }
  // Treino sem horário nenhum (nem no check-in, nem nos Ajustes): continua como sugestão quando não há mais nada.
  if (plan && !trained && !workout && !skipped) return { kind: 'workout', routine_id: plan.routine_id, label: 'Treino de hoje', title: plan.name, sub: plan.detail ?? '', action: 'Iniciar treino', next: after() };
  if (loose.length) return { kind: 'todo', id: loose[0].id, label: loose.length > 1 ? `Pendência · mais ${loose.length - 1}` : 'Pendência', title: loose[0].text, sub: 'Sem horário marcado.', action: 'Concluir', next: after() };
  if (evening && !outDone && !upcoming.length && !nextDose) return { kind: 'checkout', label: 'Para fechar o dia', title: 'Checkout da noite', sub: 'Como foi o dia e o que fica para amanhã. Cerca de um minuto.', action: 'Fazer checkout', next: '' };
  return { kind: 'done', label: 'Hoje', title: upcoming.length || nextDose ? 'Nada para agora' : 'Dia em ordem', sub: after() || 'Nada pendente no momento.', action: null, next: '' };
}
