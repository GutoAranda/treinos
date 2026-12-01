// O aviso de treino enviado pelo servidor usa um horário fixo guardado nas preferências de notificação.
// Quando o horário do treino de hoje muda (check-in, agenda ou Ajustes), o app atualiza esse horário, para os
// dois lembretes coincidirem. Só tem efeito se as notificações já estiverem configuradas; falhas são ignoradas.
import { supabase } from './supabase.js';
import { hhmm } from './data/plan.js';

export async function syncWorkoutPush(block) {
  try {
    if (!block || block.remind == null) return;
    const { data } = await supabase.from('notification_settings').select('user_id,workout,workout_time').maybeSingle();
    const time = hhmm(Math.max(0, block.start - block.remind));
    if (data?.workout && data.workout_time !== time) await supabase.from('notification_settings').update({ workout_time: time }).eq('user_id', data.user_id);
  } catch { /* sem internet ou sem notificações: o lembrete dentro do app continua valendo */ }
}
