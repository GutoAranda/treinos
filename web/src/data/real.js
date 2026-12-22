// Custo planejado no Real (app de finanças) para as tarefas da Rotina.
//
// Contrato (INTEGRACAO.md do Real, seção 2, itens R1, R2 e R5): a tabela `real_docs` guarda documentos por conta.
//   R1. Documento `plan`: em data.items[], o item com src "aranda" e ref igual ao id da tarefa.
//       v = custo em reais; entry preenchido = já foi lançado; skip = "não gastei".
//   R2. Documento `fixed`: em data.items[], task = { "AAAA-MM": id da tarefa "Pagar X" }; v = valor;
//       paid["AAAA-MM"] = data em que foi paga.
//   R5. O Aranda GRAVA uma coisa só: o custo que a pessoa digitou na tarefa, como item de R1 no documento `plan`
//       (aplicarCustos e enviarCustos, abaixo). Lê o documento, acerta só os itens das tarefas em questão, carimba como
//       o Real carimba (u no item e no documento; marca em `del` para o que saiu) e grava só se ninguém gravou no meio
//       (confere updated_at). Nunca toca em item já lançado ou "não gastei", em item de outra origem, no documento
//       `fixed` nem em nenhum outro. A tabela `todos` não muda.

const dinheiro = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 9999999.99 ? Math.round(v * 100) / 100 : null);
const idTarefa = (ref) => (typeof ref === 'number' && Number.isFinite(ref) ? String(ref) : typeof ref === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(ref) ? ref : null);
const itens = (doc) => (doc && typeof doc === 'object' && Array.isArray(doc.items) ? doc.items.filter((x) => x && typeof x === 'object') : []);
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Casa tarefa e custo: devolve um Map de id da tarefa (texto) para { v, estado }.
 * estado: 'planejado' | 'lancado' | 'naogastei' | 'pago'. Custo zero, negativo ou torto não entra.
 * Qualquer formato inesperado é ignorado em silêncio: a Rotina segue como é hoje.
 */
export function custosDoReal({ plan = null, fixed = null } = {}) {
  const out = new Map();
  for (const p of itens(plan)) {
    const id = p.src === 'aranda' ? idTarefa(p.ref) : null;
    const v = dinheiro(p.v);
    if (id == null || v == null || out.has(id)) continue;
    out.set(id, { v, estado: p.skip === true ? 'naogastei' : p.entry != null && p.entry !== '' ? 'lancado' : 'planejado' });
  }
  for (const f of itens(fixed)) {
    const v = dinheiro(f.v);
    if (v == null || !f.task || typeof f.task !== 'object' || Array.isArray(f.task)) continue;
    for (const [mes, ref] of Object.entries(f.task)) {
      const id = MES.test(mes) ? idTarefa(ref) : null;
      if (id == null || out.has(id)) continue;
      const paga = f.paid && typeof f.paid === 'object' && typeof f.paid[mes] === 'string' && f.paid[mes] !== '';
      out.set(id, { v, estado: paga ? 'pago' : 'planejado' });
    }
  }
  return out;
}

/** Custo de uma tarefa, ou nulo. O id da tarefa pode ser número (do banco) ou texto. */
export const custoDaTarefa = (custos, todo) => (todo?.id == null ? null : custos?.get(String(todo.id)) ?? null);

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
/** "R$ 70,00" (com espaço comum, para casar em testes e leitores de tela). */
export const reais = (v) => BRL.format(v).replace(/\u00a0/g, ' ');

/** Como o custo é dito por extenso (folha da tarefa e leitor de tela). */
export const fraseDoCusto = (c) => (!c ? '' : {
  planejado: `Custo planejado no Real: ${reais(c.v)}.`,
  lancado: `Custo de ${reais(c.v)} já lançado no Real.`,
  naogastei: `Estavam planejados ${reais(c.v)} no Real; ficou marcado que não houve gasto.`,
  pago: `Conta de ${reais(c.v)} marcada como paga no Real.`,
}[c.estado] ?? '');

/**
 * Lê `plan` e `fixed` da conta. Nunca lança: tabela inexistente, sem rede, sem permissão ou resposta torta
 * devolvem nulo ("não sei"), e quem chama mantém o que já tinha.
 */
export async function lerCustos(remote, userId) { return (await lerCustosComOrigem(remote, userId))?.custos ?? null; }

/**
 * O mesmo que lerCustos, dizendo também de onde cada custo veio: { custos, doPlano }, em que `doPlano` é um Map com os
 * ids de tarefa cujo custo está no documento `plan` (os outros vêm de uma conta fixa do Real), cada um com o que a pessoa
 * está vendo do item: { item: id no plano, era: valor, u: carimbo }. `tirados`: quando o custo de cada tarefa foi tirado
 * (tiradosDoPlano). Nulo = "não sei".
 */
export async function lerCustosComOrigem(remote, userId) {
  if (!remote || !userId) return null;
  try {
    const { data, error } = await remote.from('real_docs').select('id,data').eq('user_id', userId).in('id', ['plan', 'fixed']);
    if (error || !Array.isArray(data)) return null;
    const doc = (id) => data.find((r) => r && r.id === id)?.data ?? null;
    return { custos: custosDoReal({ plan: doc('plan'), fixed: doc('fixed') }), doPlano: vistosNoPlano(doc('plan')), tirados: tiradosDoPlano(doc('plan')) };
  } catch { return null; }
}

/** Map de id da tarefa para { item, era, u }: o item do plano que dá o custo da tarefa (o mesmo que custosDoReal usa). */
export function vistosNoPlano(plan) {
  const out = new Map();
  for (const p of itens(plan)) { const id = p.src === 'aranda' ? idTarefa(p.ref) : null, v = dinheiro(p.v); if (id != null && v != null && !out.has(id)) out.set(id, { item: p.id, era: v, u: carimbo(p.u) }); }
  return out;
}

/**
 * O id do item de plano de uma tarefa: sempre o mesmo, nos dois apps (INTEGRACAO.md do Real, R5; `idDaTarefa`, no Real). Assim o custo
 * posto dos dois lados sem um ter visto o outro é um item só (F6-L1), e o que foi tirado no Real deixa marca neste id e não renasce quando
 * o pedido é reenviado (F6-L2). '' se o id da tarefa não couber no formato: aí o id é sorteado.
 */
export const idDoCusto = (id) => (/^[A-Za-z0-9_-]{1,37}$/.test(String(id)) ? `ar-${id}` : '');
/** Map de id da tarefa para a hora em que o custo dela foi tirado (marca em `del` do plano). O pedido novo fica depois dela (horaDoPedido). */
export function tiradosDoPlano(plan) {
  const out = new Map(), del = plan && typeof plan === 'object' && plan.del;
  if (del && typeof del === 'object') for (const [k, t] of Object.entries(del)) if (k.startsWith('ar-') && carimbo(t)) out.set(k.slice(3), t);
  return out;
}

/* ---------- gravar o custo digitado na tarefa (R5) ---------- */

const ehObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
const carimbo = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
const ID_ITEM = /^[A-Za-z0-9_-]{1,40}$/;
const DATA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const dataExiste = (k) => { if (typeof k !== 'string' || !DATA.test(k)) return false; const [y, m, d] = k.split('-').map(Number); return new Date(y, m, 0).getDate() >= d; };
const SEM_TABELA = ['PGRST205', '42P01'];
export const MAX_CUSTO = 9999999.99;

/**
 * Lê o que a pessoa digitou em "Quanto custa?". Aceita "25", "25,5", "25.50", "1.234,56" e "R$ 25".
 * Vazio ou zero = sem custo (v nulo, sem erro). Devolve { v, erro }: com erro, nada deve ser gravado.
 */
export function lerReais(texto) {
  const t = String(texto ?? '').replace(/\s|R\$/gi, '');
  if (t === '') return { v: null, erro: '' };
  const erro = 'Use só números, como 25 ou 25,50.';
  let n;
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t)) n = t.replace(/\./g, '').replace(',', '.'); // 1.234,56
  else if (/^\d+([.,]\d{1,2})?$/.test(t)) n = t.replace(',', '.');
  else return { v: null, erro };
  const v = Math.round(Number(n) * 100) / 100;
  if (!Number.isFinite(v)) return { v: null, erro };
  if (v > MAX_CUSTO) return { v: null, erro: 'Esse valor é alto demais para caber aqui.' };
  return { v: v === 0 ? null : v, erro: '' };
}

/** Como o custo aparece dentro do campo: "25" ou "25,50" (sem "R$"). */
export const campoDeCusto = (v) => (dinheiro(v) == null ? '' : Number.isInteger(v) ? String(v) : v.toFixed(2).replace('.', ','));

/**
 * Um pedido da fila serve? { v: número ou null (apagar), name, d, at, item?, era? }.
 * `at` = quando a pessoa digitou (ver horaDoPedido); `item` e `era` = o item do plano e o valor que ela via ao digitar.
 */
const pedidoOk = (p) => ehObj(p) && (p.v === null || dinheiro(p.v) != null) && Number.isFinite(p.at);
/** Fila lida do aparelho: só o que tem id de tarefa e pedido no formato; o resto é ignorado. Nunca lança. */
export function limparFila(f) {
  const out = {};
  if (!ehObj(f)) return out;
  // Nome interno do JavaScript (__proto__, constructor...) nunca vira chave da fila.
  for (const [id, p] of Object.entries(f)) if (idTarefa(id) != null && !(id in Object.prototype) && pedidoOk(p)) out[id] = { v: p.v === null ? null : dinheiro(p.v), name: typeof p.name === 'string' ? p.name.slice(0, 200) : '', d: dataExiste(p.d) ? p.d : null, at: p.at, ...(typeof p.item === 'string' && ID_ITEM.test(p.item) ? { item: p.item } : {}), ...(dinheiro(p.era) != null ? { era: dinheiro(p.era) } : {}) };
  return out;
}

/**
 * A hora que vai no pedido (`at`): a do aparelho, mas sempre depois do que a pessoa estava vendo (carimbo `u` do item) e do
 * pedido anterior dela. Assim o relógio atrasado deste aparelho não faz perder o que foi digitado por último.
 */
export const horaDoPedido = (agora, vistoU = 0, anterior = 0) => Math.max(agora, carimbo(vistoU) + 1, carimbo(anterior) + 1);

/**
 * Custos como a tela deve mostrar: o que a conta diz, com os pedidos da fila por cima (o que a pessoa acabou de
 * digitar). Cada custo ganha `de`: 'plan' (dá para mudar aqui enquanto estiver só planejado) ou 'fixed' (conta do Real).
 */
export function comFila(custos, fila, doPlano = null) {
  const out = new Map();
  for (const [id, c] of custos ?? []) out.set(id, { ...c, de: doPlano?.has(id) ? 'plan' : 'fixed' });
  for (const [id, p] of Object.entries(limparFila(fila))) {
    const tem = out.get(id);
    if (tem && (tem.de === 'fixed' || tem.estado !== 'planejado')) continue; // conta do Real, lançado ou "não gastei": a fila não manda
    if (p.v === null) out.delete(id); else out.set(id, { v: p.v, de: 'plan', estado: 'planejado', espera: true });
  }
  return out;
}

/**
 * Aplica a fila de custos ao documento `plan` do Real e devolve { doc, mudou } (ou { torto: true } se o documento não
 * tem o formato esperado: aí nada é gravado). Não altera `doc`. Regras:
 * - Tarefa sem item: nasce { id, src: 'aranda', ref, name, d, v } (id fixo, idDoCusto; ref numérico quando o id da tarefa é número).
 * - Tarefa com item em aberto: só o `v` muda (grupo, nome e o resto ficam). Mesmo valor: nada muda. Nunca cria outro.
 * - Tarefa só com item já lançado (`entry`) ou "não gastei" (`skip`): nada muda, nem ao apagar.
 * - Apagar: o item em aberto sai da lista e ganha marca em `del`, para não voltar pelo outro aparelho do Real.
 * - Vale o que foi mexido por último (L2): pedido digitado ANTES de o custo mudar no Real (item com `u` maior que `at`) é
 *   descartado, também quando é para apagar. Se o item é mais novo mas o valor é o que a pessoa via (`era`), quem mudou foi
 *   outra coisa (nome, dia, grupo): o pedido vale.
 * - Custo tirado no Real depois de digitado aqui (o id fixo da tarefa, ou o `item` do pedido, está em `del` com hora maior que `at`): não volta.
 * - Carimbos como os do Real (logic.js, stampDoc): o `u` do item é a hora em que a pessoa digitou, não a do envio, para uma
 *   mudança do Real que ainda não chegou à conta ser comparada com ela; o `u` do documento sobe; o resto fica intacto.
 * - Pedido sem data válida para um item novo é pulado (o Real recusaria o item).
 */
export function aplicarCustos(doc, fila, agora, novoId) {
  if (doc != null && !ehObj(doc)) return { torto: true };
  const base = doc ?? {};
  if (base.items !== undefined && !Array.isArray(base.items)) return { torto: true };
  if (base.del !== undefined && !ehObj(base.del)) return { torto: true };
  const items = [...(base.items ?? [])], del = { ...(base.del ?? {}) };
  let mudou = false;
  const doRealDepois = (it, p) => carimbo(it.u) > p.at && (p.era == null || dinheiro(it.v) !== p.era);
  for (const [id, p] of Object.entries(limparFila(fila))) {
    const dele = items.filter((it) => ehObj(it) && it.src === 'aranda' && idTarefa(it.ref) === id);
    const abertos = dele.filter((it) => (it.entry == null || it.entry === '') && it.skip !== true && typeof it.id === 'string' && ID_ITEM.test(it.id));
    if (p.v === null) {
      for (const it of abertos) { if (doRealDepois(it, p)) continue; items.splice(items.indexOf(it), 1); del[it.id] = Math.max(p.at, carimbo(it.u) + 1, carimbo(del[it.id])); mudou = true; }
    } else if (abertos.length) {
      const it = abertos[0];
      if (it.v !== p.v && !doRealDepois(it, p)) { const u = Math.max(p.at, carimbo(it.u) + 1); items[items.indexOf(it)] = { ...it, v: p.v, u }; mudou = true; }
    } else if (!dele.length && p.d && !(p.item && Object.hasOwn(del, p.item) && carimbo(del[p.item]) > p.at)) {
      const fixo = idDoCusto(id), usa = fixo && !items.some((it) => ehObj(it) && it.id === fixo) ? fixo : novoId();
      if (Object.hasOwn(del, usa)) { if (carimbo(del[usa]) >= p.at) continue; delete del[usa]; }
      items.push({ id: usa, src: 'aranda', ref: /^[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id)) ? Number(id) : id, name: p.name, d: p.d, v: p.v, u: p.at });
      mudou = true;
    }
  }
  if (!mudou) return { doc: base, mudou: false };
  const out = { ...base, items, u: Math.max(agora, carimbo(base.u) + 1) };
  if (Object.keys(del).length) out.del = del; else delete out.del;
  return { doc: out, mudou: true };
}

const idNovo = () => `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/**
 * Envia a fila ao Real: lê `plan`, aplica (aplicarCustos) e grava só se a conta ainda está como foi lida. Se alguém
 * gravou no meio, lê de novo e repete (até 3 vezes); nunca grava por cima. Conta sem o documento (Real nunca aberto):
 * cria. Nunca lança. Devolve { ok, motivo }: ok = a fila enviada pode sair do aparelho.
 * motivo quando não deu: 'rede' | 'semreal' (a tabela não existe neste projeto) | 'torto' | 'disputa'.
 */
export async function enviarCustos(remote, userId, fila, { agora = () => Date.now(), novoId = idNovo } = {}) {
  if (!remote || !userId) return { ok: false, motivo: 'rede' };
  if (!Object.keys(limparFila(fila)).length) return { ok: true };
  try {
    for (let vez = 0; vez < 3; vez++) {
      const lido = await remote.from('real_docs').select('data,updated_at').eq('user_id', userId).eq('id', 'plan').maybeSingle();
      if (lido.error) return { ok: false, motivo: SEM_TABELA.includes(lido.error.code) ? 'semreal' : 'rede' };
      const linha = lido.data ?? null;
      if (linha && (!ehObj(linha) || typeof linha.updated_at !== 'string')) return { ok: false, motivo: 'torto' };
      const r = aplicarCustos(linha ? linha.data : null, fila, agora(), novoId);
      if (r.torto) return { ok: false, motivo: 'torto' };
      if (!r.mudou) return { ok: true };
      const updated_at = new Date(agora()).toISOString();
      if (!linha) {
        const { error } = await remote.from('real_docs').insert({ user_id: userId, id: 'plan', data: r.doc, updated_at });
        if (!error) return { ok: true };
        if (error.code !== '23505') return { ok: false, motivo: SEM_TABELA.includes(error.code) ? 'semreal' : 'rede' };
      } else {
        const { data, error } = await remote.from('real_docs').update({ data: r.doc, updated_at }).eq('user_id', userId).eq('id', 'plan').eq('updated_at', linha.updated_at).select('id');
        if (error) return { ok: false, motivo: 'rede' };
        if (Array.isArray(data) && data.length) return { ok: true };
      }
    }
    return { ok: false, motivo: 'disputa' };
  } catch { return { ok: false, motivo: 'rede' }; }
}
