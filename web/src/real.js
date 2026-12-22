// Custos planejados no Real para as tarefas da Rotina (ver data/real.js).
// Leitura: estado em memória. Se a leitura falhar, fica valendo o que já estava na tela; se nunca deu certo, a Rotina
// aparece como sempre foi, sem aviso.
// Gravação: o custo que a pessoa digita na tarefa entra numa fila guardada no aparelho (`<conta>:custos`, no mesmo
// lugar da réplica) e aparece na hora. A fila segue para o Real quando há rede E depois que as tarefas foram enviadas
// (o Real nunca recebe custo de tarefa que ainda não existe na conta). Sem rede, sem a tabela do Real ou com resposta
// estranha, o pedido fica na fila, em silêncio, e é tentado de novo na próxima sincronização.
import { useEffect, useState } from 'react';
import { supabase } from './supabase.js';
import { comFila, custoDaTarefa, enviarCustos, horaDoPedido, lerCustosComOrigem, limparFila } from './data/real.js';
import { idbKv } from './data/idb-kv.js';
import { avisarAbas, ouvirAbas, umaPorVez } from './abas.js';
import { syncStatus } from './api.js';
import { realNaSemana } from './irmaos.js';

const kv = idbKv();
let custos = new Map();
let doPlano = new Map(); // tarefas cujo custo está no plano do Real (as outras vêm de conta fixa) e o que se via do item
let ultimaHora = 0; // a hora do último pedido desta aba (horaDoPedido)
let fila = {};
let visao = new Map(); // custos com a fila por cima: é o que as telas mostram
let dono = null;
let enviando = null;
const avisar = () => { visao = comFila(custos, fila, doPlano); window.dispatchEvent(new Event('treinos:real')); };
// A fila no aparelho é uma só para todas as abas: cada aba grava a MUDANÇA dela (uma função fila -> fila) por cima do que
// está lá, numa transação. Antes gravava a fila inteira da própria memória e apagava o custo digitado na outra aba.
let porGravar = [];
async function guardar(id, mudar) {
  porGravar.push(mudar);
  let nova = null;
  try { await kv.update([`${id}:custos`], ([f]) => { nova = mudar(limparFila(f)); return [[`${id}:custos`, nova]]; }); } catch { nova = null; } // sem espaço no aparelho: segue só na memória
  porGravar = porGravar.filter((m) => m !== mudar);
  if (!nova) return;
  if (dono === id) { fila = porGravar.reduce((f, m) => m(f), nova); avisar(); }
  avisarAbas('custos', id);
}
/** Traz para esta aba a fila de custos que está no aparelho (outra aba pode ter mexido). Não usa a rede. */
export async function relerCustos() {
  const id = dono;
  if (!id) return;
  const lida = await kv.getMany([`${id}:custos`]).then(([f]) => limparFila(f), () => null);
  if (lida && dono === id) { fila = porGravar.reduce((f, m) => m(f), lida); avisar(); }
}
ouvirAbas('custos', async (id) => { if (id !== String(dono)) return; await relerCustos(); if (document.visibilityState === 'visible') carregarCustos(dono); });

/** Busca os custos da conta (ou esvazia, sem conta) e tenta enviar o que está na fila. Nunca lança. */
export async function carregarCustos(userId) {
  const id = userId || null;
  if (id !== dono) {
    dono = id; custos = new Map(); doPlano = new Map(); fila = {}; porGravar = []; avisar();
      }
  if (!id) return;
  await relerCustos();
  if (dono !== id) return;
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
  enviando = umaPorVez('custos', async () => {
    await relerCustos(); // outra aba pode ter enviado, ou trocado o valor, enquanto esta esperava a vez
    if (dono !== id) return false;
    const lote = { ...fila };
    if (!Object.keys(lote).length) return true;
    const r = await enviarCustos(supabase, id, lote);
    if (!r.ok || dono !== id) return false;
    // Só sai da fila o pedido que foi enviado como estava: se a pessoa mexeu de novo no meio, o novo fica.
    await guardar(id, (f) => Object.fromEntries(Object.entries(f).filter(([k, p]) => !(Object.hasOwn(lote, k) && lote[k].at === p.at))));
    return true;
  }).finally(() => { enviando = null; });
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
  const noReal = custos.get(k), visto = doPlano.get(k);
  ultimaHora = horaDoPedido(Date.now(), visto?.u, Math.max(ultimaHora, fila[k]?.at ?? 0));
  const pedido = v == null && !noReal ? null : { v: v == null ? null : v, name: String(todo.text ?? '').slice(0, 200), d: todo.date, at: ultimaHora, ...(visto ? { item: visto.item, era: visto.era } : {}) };
  const mudar = (f) => { const { [k]: _, ...resto } = f; return pedido ? { ...resto, [k]: pedido } : resto; };
  fila = mudar(fila);
  avisar();
  await guardar(id, mudar);
  enviarFilaDeCustos();
}

/** A tarefa foi descartada antes de o custo chegar ao Real: o pedido sai da fila. O que já está no Real fica (lá a pessoa decide). */
export async function esquecerCusto(todo) {
  const id = dono, k = String(todo?.id ?? '');
  if (!id || !fila[k]) return;
  const mudar = (f) => { const { [k]: _, ...resto } = f; return resto; };
  fila = mudar(fila); avisar(); await guardar(id, mudar);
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
