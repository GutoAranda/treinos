// Custos planejados no Real para as tarefas da Rotina (ver data/real.js).
// Leitura: estado em memória. Se a leitura falhar, fica valendo o que já estava na tela; se nunca deu certo, a Rotina
// aparece como sempre foi, sem aviso.
// Gravação: o custo que a pessoa digita na tarefa entra numa fila guardada no aparelho (`<conta>:custos`, no mesmo
// lugar da réplica) e aparece na hora. A fila segue para o Real quando há rede E depois que as tarefas foram enviadas
// (o Real nunca recebe custo de tarefa que ainda não existe na conta). Sem rede, sem a tabela do Real ou com resposta
// estranha, o pedido fica na fila, em silêncio, e é tentado de novo na próxima sincronização.
import { useEffect, useState } from 'react';
import { supabase } from './supabase.js';
import { comFila, custoDaTarefa, enviarCustos, lerCustosComOrigem, limparFila } from './data/real.js';
import { idbKv } from './data/idb-kv.js';
import { syncStatus } from './api.js';
import { realNaSemana } from './irmaos.js';

const kv = idbKv();
let custos = new Map();
let doPlano = new Set(); // ids de tarefa cujo custo está no plano do Real (os outros vêm de conta fixa)
let fila = {};
let visao = new Map(); // custos com a fila por cima: é o que as telas mostram
let dono = null;
let enviando = null;
const avisar = () => { visao = comFila(custos, fila, doPlano); window.dispatchEvent(new Event('treinos:real')); };
const guardar = (id) => kv.setMany([[`${id}:custos`, fila]]).catch(() => {}); // sem espaço no aparelho: segue só na memória

/** Busca os custos da conta (ou esvazia, sem conta) e tenta enviar o que está na fila. Nunca lança. */
export async function carregarCustos(userId) {
  const id = userId || null;
  if (id !== dono) {
    dono = id; custos = new Map(); doPlano = new Set(); fila = {}; avisar();
    if (id) { const lida = await kv.getMany([`${id}:custos`]).then(([f]) => limparFila(f), () => ({})); if (dono === id) { fila = { ...lida, ...fila }; avisar(); } }
  }
  if (!id) return;
  await despachar();
  if (dono !== id) return;
  const novos = await lerCustosComOrigem(supabase, id);
  if (novos && dono === id) { custos = novos.custos; doPlano = novos.doPlano; avisar(); }
}

/** Envia a fila, se der. Uma execução por vez. Devolve se o envio aconteceu e deu certo. Nunca lança. */
function despachar() {
  if (enviando) return enviando;
  const id = dono;
  // Tarefa ainda por enviar: o custo espera a vez dela. Sem rede: nem tenta.
  if (!id || !Object.keys(fila).length || !navigator.onLine || syncStatus().pending > 0) return Promise.resolve(false);
  enviando = (async () => {
    const lote = { ...fila };
    const r = await enviarCustos(supabase, id, lote);
    if (!r.ok || dono !== id) return false;
    // Só sai da fila o pedido que foi enviado como estava: se a pessoa mexeu de novo no meio, o novo fica.
    for (const [k, p] of Object.entries(lote)) if (fila[k] && fila[k].at === p.at) delete fila[k];
    await guardar(id);
    return true;
  })().finally(() => { enviando = null; });
  return enviando;
}

/** Chamado quando a sincronização das tarefas termina, a rede volta ou a pessoa mexe num custo: envia e relê. */
export async function enviarFilaDeCustos() {
  const id = dono;
  let enviou = false;
  // Segunda volta: pega o que a pessoa digitou enquanto a primeira estava a caminho.
  for (let vez = 0; vez < 2 && dono === id && Object.keys(fila).length; vez++) { if (!(await despachar())) break; enviou = true; }
  if (!enviou || dono !== id) return;
  const novos = await lerCustosComOrigem(supabase, id);
  if (novos && dono === id) { custos = novos.custos; doPlano = novos.doPlano; avisar(); }
}

/**
 * A pessoa definiu (v em reais) ou apagou (v nulo) o custo de uma tarefa. Vale na tela na hora e entra na fila.
 * Apagar o custo de uma tarefa que o Real nem conhece só tira o pedido da fila.
 */
export async function definirCusto(todo, v) {
  const id = dono, k = String(todo?.id ?? '');
  if (!id || !k) return;
  const noReal = custos.get(k);
  if (v == null && !noReal) delete fila[k];
  else fila[k] = { v: v == null ? null : v, name: String(todo.text ?? '').slice(0, 200), d: todo.date, at: Date.now() };
  avisar();
  await guardar(id);
  enviarFilaDeCustos();
}

/** A tarefa foi descartada antes de o custo chegar ao Real: o pedido sai da fila. O que já está no Real fica (lá a pessoa decide). */
export async function esquecerCusto(todo) {
  const id = dono, k = String(todo?.id ?? '');
  if (!id || !fila[k]) return;
  delete fila[k]; avisar(); await guardar(id);
}

/** Quantos custos ainda esperam para seguir ao Real (para o aviso de saída). */
export const custosNaFila = () => Object.keys(fila).length;

/** Para as telas: devolve a função que diz o custo de uma tarefa (ou nulo). */
export function useCustos() {
  const [, tick] = useState(0);
  useEffect(() => {
    const on = () => tick((n) => n + 1);
    window.addEventListener('treinos:real', on);
    return () => window.removeEventListener('treinos:real', on);
  }, []);
  return (todo) => custoDaTarefa(visao, todo);
}

/** Endereço do Real na tela Semana; vazio enquanto a pasta do Real não estiver na configuração de build. */
export const LINK_REAL = realNaSemana(import.meta.env);
