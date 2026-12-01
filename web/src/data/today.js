// Tela Hoje: qual é a próxima ação do momento. Cálculo puro, sem tela nem banco.
import { hhmm } from './plan.js';

/**
 * Escolhe a ação a destacar agora, nesta ordem:
 * treino em andamento → check-in da manhã → atividade da agenda em curso ou prestes a começar →
 * dose atrasada → checkout da noite → treino planejado → primeira pendência aberta → nada.
 * Devolve também `next`: uma linha curta sobre o que vem depois.
 */
export function nextAction({ now, checkoutHour = 17, active = null, inDone = false, outDone = false, blocks = [], doses = [], plan = null, trained = false, todos = [] }) {
  const evening = now >= checkoutHour * 60;
  const upcoming = [...blocks].filter((b) => b.start + b.dur > now).sort((a, b) => a.start - b.start);
  const current = upcoming.find((b) => b.start <= now + 30);
  const late = [...doses].filter((d) => !d.taken && d.time <= now).sort((a, b) => a.time - b.time);
  const nextDose = [...doses].filter((d) => !d.taken && d.time > now).sort((a, b) => a.time - b.time)[0];
  const scheduled = new Set(blocks.map((b) => b.id));
  const loose = todos.filter((t) => !scheduled.has(t.id));
  const after = (skip) => {
    const b = upcoming.find((x) => x !== skip);
    if (b) return `Depois: ${b.text} às ${hhmm(b.start)}`;
    if (nextDose) return `Depois: ${nextDose.label} às ${hhmm(nextDose.time)}`;
    if (plan && !trained && !active) return `Depois: treino ${plan.name}`;
    if (!evening && !outDone) return `Checkout a partir das ${checkoutHour}h`;
    return '';
  };

  if (active) return { kind: 'workout-active', label: 'Agora', title: active.name, sub: 'Treino em andamento.', action: 'Continuar treino', next: after() };
  if (!inDone && !evening) return { kind: 'checkin', label: 'Para começar o dia', title: 'Check-in da manhã', sub: 'Como você dormiu e acordou. Leva uns 20 segundos.', action: 'Fazer check-in', next: after() };
  if (current) {
    const running = current.start <= now;
    return { kind: 'block', id: current.id, label: running ? 'Agora' : `Às ${hhmm(current.start)}`, title: current.text, sub: `${hhmm(current.start)} a ${hhmm(current.start + current.dur)}${running ? '' : ` · começa em ${current.start - now} min`}`, action: 'Concluir', next: after(current) };
  }
  if (late.length) {
    const first = late[0];
    const same = late.filter((d) => d.time === first.time);
    return { kind: 'dose', doses: same, label: `Dose das ${hhmm(first.time)}`, title: same.map((d) => d.label).join(' e '), sub: same.length > 1 ? `${same.length} doses ainda sem marcar.` : 'Ainda sem marcar.', action: same.length > 1 ? 'Marcar as doses' : 'Marcar como tomada', next: after() };
  }
  if (evening && !outDone) return { kind: 'checkout', label: 'Para fechar o dia', title: 'Checkout da noite', sub: 'Como foi o dia e o que fica para amanhã. Cerca de um minuto.', action: 'Fazer checkout', next: after() };
  if (plan && !trained) return { kind: 'workout', routine_id: plan.routine_id, label: 'Treino de hoje', title: plan.name, sub: plan.detail ?? '', action: 'Iniciar treino', next: after() };
  if (loose.length) return { kind: 'todo', id: loose[0].id, label: loose.length > 1 ? `Pendência · mais ${loose.length - 1}` : 'Pendência', title: loose[0].text, sub: 'Sem horário marcado.', action: 'Concluir', next: after() };
  return { kind: 'done', label: 'Hoje', title: upcoming.length || nextDose ? 'Nada para agora' : 'Dia em ordem', sub: after() || 'Nada pendente no momento.', action: null, next: '' };
}
