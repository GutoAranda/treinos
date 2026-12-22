// Custos planejados no Real para as tarefas da Rotina (ver data/real.js; a fila e o estado estão em data/fila-custos.js).
// Leitura: estado em memória. Se a leitura falhar, fica valendo o que já estava na tela; se nunca deu certo, a Rotina
// aparece como sempre foi, sem aviso.
// Gravação: o custo que a pessoa digita na tarefa entra numa fila guardada no aparelho (`<conta>:custos`, no mesmo
// lugar da réplica) e aparece na hora. A fila segue para o Real quando há rede E depois que as tarefas foram enviadas
// (o Real nunca recebe custo de tarefa que ainda não existe na conta). Sem rede, sem a tabela do Real ou com resposta
// estranha, o pedido fica na fila, em silêncio, e é tentado de novo na próxima sincronização.
import { useEffect, useState } from 'react';
import { supabase } from './supabase.js';
import { custoDaTarefa, enviarCustos, lerCustosComOrigem } from './data/real.js';
import { criarCustos } from './data/fila-custos.js';
import { idbKv } from './data/idb-kv.js';
import { avisarAbas, ouvirAbas, umaPorVez } from './abas.js';
import { syncStatus } from './api.js';
import { realNaSemana } from './irmaos.js';

const custos = criarCustos({
  kv: idbKv(),
  ler: (conta) => lerCustosComOrigem(supabase, conta),
  enviar: (conta, lote) => enviarCustos(supabase, conta, lote),
  podeEnviar: () => navigator.onLine && !(syncStatus().pending > 0),
  umaPorVez, avisarAbas,
  aoMudar: () => window.dispatchEvent(new Event('treinos:real')),
});
ouvirAbas('custos', async (id) => { if (id !== String(custos.conta())) return; await custos.reler(); if (document.visibilityState === 'visible') custos.carregar(custos.conta()); });

/** Busca os custos da conta (ou esvazia, sem conta) e tenta enviar o que está na fila. Nunca lança. */
export const carregarCustos = custos.carregar;
/** Traz para esta aba a fila de custos que está no aparelho. Não usa a rede. */
export const relerCustos = custos.reler;
/** Sincronização das tarefas terminou, a rede voltou ou a pessoa mexeu num custo: envia a fila e relê. */
export const enviarFilaDeCustos = () => custos.enviarFila();
/** A pessoa definiu (v em reais) ou apagou (v nulo) o custo de uma tarefa. */
export const definirCusto = custos.definir;
/** A tarefa foi descartada: o custo que ainda não seguiu sai da fila. */
export const esquecerCusto = custos.esquecer;
/** Quantos custos ainda esperam para seguir ao Real (para o aviso de saída). */
export const custosNaFila = custos.naFila;

/** Para as telas: devolve a função que diz o custo de uma tarefa (ou nulo). */
export function useCustos() {
  const [, tick] = useState(0);
  useEffect(() => {
    const on = () => tick((n) => n + 1);
    window.addEventListener('treinos:real', on);
    return () => window.removeEventListener('treinos:real', on);
  }, []);
  return (todo) => custoDaTarefa(custos.visao(), todo);
}

/** Endereço do Real na tela Semana; vazio enquanto a pasta do Real não estiver na configuração de build. */
export const LINK_REAL = realNaSemana(import.meta.env);
