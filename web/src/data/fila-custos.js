// Estado dos custos planejados do Real no Aranda: o que a conta diz, a fila do que a pessoa digitou e a cópia dela no
// aparelho. Sem React, sem rede e sem Supabase: tudo chega de fora, para o teste usar este código (fila-custos.test.js).
// Quem liga ao app é web/src/real.js.
import { comFila, horaDoPedido, limparFila } from './real.js';

/**
 * kv: armazenamento do aparelho (idb-kv.js ou memoryKv). ler(conta): lerCustosComOrigem. enviar(conta, lote): enviarCustos.
 * podeEnviar(): há rede e as tarefas já seguiram. umaPorVez e avisarAbas: abas.js. aoMudar(): a tela redesenha.
 */
export function criarCustos({ kv, ler, enviar, podeEnviar, umaPorVez = (_nome, fn) => fn(), avisarAbas = () => {}, aoMudar = () => {}, agora = () => Date.now() }) {
  let custos = new Map();
  let doPlano = new Map(); // tarefas cujo custo está no plano do Real (as outras vêm de conta fixa) e o que se via do item
  let tirados = new Map(); // quando o custo de cada tarefa foi tirado do plano
  let ultimaHora = 0; // a hora do último pedido desta aba (horaDoPedido)
  let fila = {};
  let visao = new Map(); // custos com a fila por cima: é o que as telas mostram
  let dono = null;
  let enviando = null;
  const avisar = () => { visao = comFila(custos, fila, doPlano); aoMudar(); };

  // A fila no aparelho é uma só para todas as abas: cada aba grava a MUDANÇA dela (uma função fila -> fila) por cima do que
  // está lá, numa transação. A mudança só sai de `porGravar` depois de gravada: sem espaço no aparelho, ela segue valendo na
  // memória, por cima do que se lê de lá, e entra na próxima gravação que der certo (L1). Aplicar duas vezes dá no mesmo.
  let porGravar = []; // [{ id: conta, mudar }]
  const porCima = (f, id) => porGravar.reduce((x, m) => (m.id === id ? m.mudar(x) : x), f);
  async function gravar(id, mudancas) {
    const chave = `${id}:custos`;
    let nova = null, feitas = [];
    try {
      await kv.update([chave], ([f]) => {
        feitas = [...new Set([...porGravar.filter((m) => m.id === id), ...mudancas])];
        nova = feitas.reduce((x, m) => m.mudar(x), limparFila(f)); return [[chave, nova]];
      });
    } catch { return false; }
    porGravar = porGravar.filter((m) => !feitas.includes(m));
    if (dono === id) { fila = porCima(nova, id); avisar(); }
    avisarAbas('custos', id);
    return true;
  }
  async function guardar(id, mudar) {
    const m = { id, mudar }; porGravar.push(m);
    if (dono === id) { fila = mudar(fila); avisar(); }
    await gravar(id, [m]);
  }

  /** Traz para esta aba a fila de custos que está no aparelho (outra aba pode ter mexido). Não usa a rede. */
  async function reler() {
    const id = dono;
    if (!id) return;
    const lida = await kv.getMany([`${id}:custos`]).then(([f]) => limparFila(f), () => null);
    if (lida && dono === id) { fila = porCima(lida, id); avisar(); }
  }

  async function buscar(id) {
    const novos = await ler(id);
    if (novos && dono === id) { custos = novos.custos; doPlano = novos.doPlano; tirados = novos.tirados ?? new Map(); avisar(); }
  }

  /** Busca os custos da conta (ou esvazia, sem conta) e tenta enviar o que está na fila. Nunca lança. */
  async function carregar(userId) {
    const id = userId || null;
    if (id !== dono) { dono = id; custos = new Map(); doPlano = new Map(); tirados = new Map(); fila = {}; porGravar = []; avisar(); }
    if (!id) return;
    if (porGravar.length) await gravar(id, []); // o aparelho estava sem espaço: tenta de novo
    await reler();
    if (dono !== id) return;
    await despachar();
    if (dono !== id) return;
    await buscar(id);
  }

  /** Envia a fila, se der. Uma execução por vez. Devolve se o envio aconteceu e deu certo. Nunca lança. */
  function despachar() {
    if (enviando) return enviando;
    const id = dono;
    // Tarefa ainda por enviar: o custo espera a vez dela. Sem rede: nem tenta.
    if (!id || !Object.keys(fila).length || !podeEnviar()) return Promise.resolve(false);
    enviando = umaPorVez('custos', async () => {
      await reler(); // outra aba pode ter enviado, ou trocado o valor, enquanto esta esperava a vez
      if (dono !== id) return false;
      const lote = { ...fila };
      if (!Object.keys(lote).length) return true;
      const r = await enviar(id, lote);
      if (!r.ok || dono !== id) return false;
      // Só sai da fila o pedido que foi enviado como estava: se a pessoa mexeu de novo no meio, o novo fica.
      await guardar(id, (f) => Object.fromEntries(Object.entries(f).filter(([k, p]) => !(Object.hasOwn(lote, k) && lote[k].at === p.at))));
      return true;
    }).finally(() => { enviando = null; });
    return enviando;
  }

  /** Chamado quando a sincronização das tarefas termina, a rede volta ou a pessoa mexe num custo: envia e relê. */
  async function enviarFila() {
    const id = dono;
    let enviou = false;
    // Segunda volta: pega o que a pessoa digitou enquanto a primeira estava a caminho.
    for (let vez = 0; vez < 2 && dono === id && Object.keys(fila).length; vez++) { if (!(await despachar())) break; enviou = true; }
    if (!enviou || dono !== id) return;
    await buscar(id);
  }

  /**
   * A pessoa definiu (v em reais) ou apagou (v nulo) o custo de uma tarefa. Vale na tela na hora e entra na fila.
   * Apagar o custo de uma tarefa que o Real nem conhece não vira pedido. Se havia um pedido na fila, vira: ele pode ter chegado à conta
   * sem que a resposta voltasse, e o custo apagado aqui ficaria reservado lá.
   */
  async function definir(todo, v) {
    const id = dono, k = String(todo?.id ?? '');
    if (!id || !k) return;
    const noReal = custos.get(k), visto = doPlano.get(k);
    ultimaHora = horaDoPedido(agora(), visto?.u ?? tirados.get(k), Math.max(ultimaHora, fila[k]?.at ?? 0));
    const pedido = v == null && !noReal && !fila[k] ? null : { v: v == null ? null : v, name: String(todo.text ?? '').slice(0, 200), d: todo.date, at: ultimaHora, ...(visto ? { item: visto.item, era: visto.era } : {}) };
    await guardar(id, (f) => { const { [k]: _, ...resto } = f; return pedido ? { ...resto, [k]: pedido } : resto; });
    enviarFila();
  }

  /** A tarefa foi descartada antes de o custo chegar ao Real: o pedido sai da fila. O que já está no Real fica (lá a pessoa decide). */
  async function esquecer(todo) {
    const id = dono, k = String(todo?.id ?? '');
    if (!id || !fila[k]) return;
    await guardar(id, (f) => { const { [k]: _, ...resto } = f; return resto; });
  }

  return { carregar, reler, enviarFila, definir, esquecer, naFila: () => Object.keys(fila).length, visao: () => visao, conta: () => dono };
}
