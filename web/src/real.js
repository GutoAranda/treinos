// Custos planejados no Real para as tarefas da Rotina: estado em memória, só leitura (ver data/real.js).
// Nada disto é gravado no aparelho. Se a leitura falhar, fica valendo o que já estava na tela; se nunca deu certo,
// a Rotina aparece como sempre foi, sem aviso.
import { useEffect, useState } from 'react';
import { supabase } from './supabase.js';
import { custoDaTarefa, lerCustos } from './data/real.js';
import { realNaSemana } from './irmaos.js';

let custos = new Map();
let dono = null;
const avisar = () => window.dispatchEvent(new Event('treinos:real'));

/** Busca os custos da conta (ou esvazia, sem conta). Nunca lança. */
export async function carregarCustos(userId) {
  const id = userId || null;
  if (id !== dono) { dono = id; custos = new Map(); avisar(); }
  if (!id) return;
  const novos = await lerCustos(supabase, id);
  if (novos && dono === id) { custos = novos; avisar(); }
}

/** Para as telas: devolve a função que diz o custo de uma tarefa (ou nulo). */
export function useCustos() {
  const [, tick] = useState(0);
  useEffect(() => {
    const on = () => tick((n) => n + 1);
    window.addEventListener('treinos:real', on);
    return () => window.removeEventListener('treinos:real', on);
  }, []);
  return (todo) => custoDaTarefa(custos, todo);
}

/** Endereço do Real na tela Semana; vazio enquanto a pasta do Real não estiver na configuração de build. */
export const LINK_REAL = realNaSemana(import.meta.env);
