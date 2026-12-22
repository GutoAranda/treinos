// Custo planejado no Real (app de finanças) para as tarefas da Rotina. SÓ LEITURA.
//
// Contrato (INTEGRACAO.md do Real, seção 2, itens R1 e R2): a tabela `real_docs` guarda documentos por conta.
//   R1. Documento `plan`: em data.items[], o item com src "aranda" e ref igual ao id da tarefa.
//       v = custo em reais; entry preenchido = já foi lançado; skip = "não gastei".
//   R2. Documento `fixed`: em data.items[], task = { "AAAA-MM": id da tarefa "Pagar X" }; v = valor;
//       paid["AAAA-MM"] = data em que foi paga.
// O Aranda nunca grava em real_docs e a tabela `todos` não muda. Campos de sincronização do Real (u, del, fu) são ignorados.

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
export async function lerCustos(remote, userId) {
  if (!remote || !userId) return null;
  try {
    const { data, error } = await remote.from('real_docs').select('id,data').eq('user_id', userId).in('id', ['plan', 'fixed']);
    if (error || !Array.isArray(data)) return null;
    const doc = (id) => data.find((r) => r && r.id === id)?.data ?? null;
    return custosDoReal({ plan: doc('plan'), fixed: doc('fixed') });
  } catch { return null; }
}
