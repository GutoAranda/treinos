// Saída da conta: enxuga, neste aparelho, a cópia dos OUTROS dois apps do mesmo endereço (Real, Aranda e Manga).
//
// ESTE ARQUIVO É IGUAL NOS TRÊS REPOSITÓRIOS (web/src/vizinhos.js). Mudou aqui, copie para os outros dois e troque a
// assinatura em vizinhos.test.js dos três: o teste falha se as cópias divergirem, e scripts/tres-apps.cjs (Real) também.
//
// Os três dividem a sessão e o armazenamento do navegador. Quem sai por um app sai dos três, mas só o app aberto apagava
// a própria cópia: renda, peso e remédio dos outros ficavam no aparelho até alguém abrir cada um. As regras:
// 1. Só o que a conta JÁ TEM é apagado. O que falta enviar fica, com o id da conta e a data, como o dono faria sozinho
//    (waitingCopy no Real e no Manga, dropIdleCopies no Aranda; o teste compara o resultado).
// 2. Na dúvida, fica como está: texto ilegível, cópia sem dono, documento desconhecido, fila vencida. Apagar fila é
//    sempre do dono dela.
// 3. Só com a sessão de fato encerrada (sem `sb-…-auth-token` no aparelho), conferido de novo antes de cada etapa.
// 4. Nunca grava `real:saiu` nem `manga:saiu`, nem fala no canal do vizinho: a aba dele entenderia "saiu pelo botão" e
//    apagaria a fila sem aviso. Não toca em `real:pend:*`, `manga:pend:*`, fotos, temas, preferências nem caches.
// 5. O banco do Aranda (IndexedDB) nunca é CRIADO aqui: criado por outro app, sem a loja dele, o Aranda não abre mais.

/** Por quantos dias a cópia com alteração por enviar espera a conta (COPY_WAIT_DAYS dos três). */
export const DIAS_DE_ESPERA = 30;
const PRAZO = DIAS_DE_ESPERA * 864e5;
const eObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
const tem = (o, k) => (eObj(o) && Object.hasOwn(o, k) && eObj(o[k]) ? o[k] : null);
const le = (t) => { try { return JSON.parse(t); } catch { return undefined; } };
/** Desde quando a cópia espera: a data já gravada nela, se for possível; senão, agora. Reler nunca renova. */
const desde = (o, agora) => (eObj(o) && o.wait && Number.isFinite(o.at) && o.at > 0 && o.at <= agora ? o.at : agora);
const venceu = (o, agora) => agora - desde(o, agora) > PRAZO;

/* ---------- Real e Manga: uma cópia em texto no localStorage ---------- */
const DO_MANGA = { profile: 'profile', weights: 'weights', kitchen: 'kit', shop: 'shop' }; // documento -> campo da cópia
const LOCAIS = {
  real: {
    copia: 'real:v1', filas: 'real:pend:', junto: ['real:of-visto'],
    conhece: (id) => ['cfg', 'fixed', 'goals', 'plan', 'of'].includes(id) || /^m-\d{4}-(0[1-9]|1[0-2])$/.test(id),
    enxuta: (o, at) => {
      const out = { uid: o.uid, pend: [], wait: 1, at, months: {} };
      for (const id of new Set(o.pend)) {
        const mes = id.startsWith('m-') ? id.slice(2) : null, b = mes ? tem(o.months, mes) : tem(o, id);
        if (!b) continue; // pendente sem conteúdo: no Real não há o que enviar
        out.pend.push(id); if (mes) out.months[mes] = b; else out[id] = b;
      }
      return out;
    },
  },
  manga: {
    copia: 'manga:v1', filas: 'manga:pend:', junto: [],
    conhece: (id) => Object.hasOwn(DO_MANGA, id) || id === 'avisos' || /^d-\d{4}-\d{2}-\d{2}$/.test(id),
    enxuta: (o, at) => {
      const out = { uid: o.uid, pend: [], wait: 1, at, days: {} };
      for (const id of new Set(o.pend)) {
        if (id === 'avisos') continue; // recalculado pelo Manga: não conta como pendência
        out.pend.push(id); // sem conteúdo também fica: é "apagar os meus dados" que ainda não chegou à conta
        const dia = id.startsWith('d-') ? id.slice(2) : null, b = dia ? tem(o.days, dia) : tem(o, DO_MANGA[id]);
        if (b) { if (dia) out.days[dia] = b; else out[DO_MANGA[id]] = b; }
      }
      if (eObj(o.base)) { out.base = {}; for (const id of out.pend) if (tem(o.base, id)) out.base[id] = o.base[id]; out.wiped = (Array.isArray(o.wiped) ? o.wiped : []).filter((id) => out.pend.includes(id)); }
      return out;
    },
  },
};
/**
 * O que fazer com a cópia `texto` do `app` ('real' ou 'manga'): { faz: 'fica' }, { faz: 'apaga' } ou
 * { faz: 'enxuga', texto } com o que falta enviar. Só decide; não grava nada.
 */
export function decidirCopia(app, texto, agora) {
  const a = LOCAIS[app], o = le(texto), fica = { faz: 'fica' };
  if (!eObj(o) || typeof o.uid !== 'string' || !o.uid || !Array.isArray(o.pend)) return fica;
  if (!o.pend.every((id) => typeof id === 'string' && a.conhece(id)) || venceu(o, agora)) return fica;
  const c = a.enxuta(o, desde(o, agora));
  if (!c.pend.length) return { faz: 'apaga' };
  const novo = JSON.stringify(c);
  return novo === texto ? fica : { faz: 'enxuga', texto: novo };
}
const chaves = (ls) => Array.from({ length: ls.length }, (_, i) => ls.key(i)).filter((k) => typeof k === 'string');
function enxugarCopia(app, ls, agora) {
  const a = LOCAIS[app], texto = ls.getItem(a.copia), d = texto == null ? { faz: 'apaga' } : decidirCopia(app, texto, agora);
  if (d.faz === 'enxuga') ls.setItem(a.copia, d.texto); // sem espaço para regravar: dá erro e a cópia fica como estava
  if (d.faz !== 'apaga') return;
  if (texto != null) ls.removeItem(a.copia);
  if (!chaves(ls).some((k) => k.startsWith(a.filas))) a.junto.forEach((k) => ls.removeItem(k)); // nada mais espera a conta
}

/* ---------- Aranda: IndexedDB "treinos", loja "kv", chaves com o id da conta na frente ---------- */
const DO_ARANDA = /^([^:]+):(?:t:.+|outbox|meta|custos)$/; // as fotos ("fotos:<conta>:…") não casam, de propósito
const contasDoAranda = (nomes) => [...new Set(nomes.map((k) => (typeof k === 'string' ? DO_ARANDA.exec(k)?.[1] : null)).filter(Boolean))];
/** Nada por enviar: sem fila (ou vazia) e sem custo de tarefa esperando. Formato estranho conta como pendência. */
const semFila = (outbox, custos) => (outbox == null || (Array.isArray(outbox) && !outbox.length)) && (custos == null || (eObj(custos) && !Object.keys(custos).length));
/** `nomes`: todas as chaves; `le1(chave)`: o valor. Devolve { apagar: [chave], gravar: [[chave, valor]] }. Só decide. */
export function decidirAranda(nomes, le1, agora) {
  const apagar = [], gravar = [];
  for (const conta of contasDoAranda(nomes)) {
    const dela = nomes.filter((k) => typeof k === 'string' && DO_ARANDA.exec(k)?.[1] === conta), meta = le1(`${conta}:meta`);
    if (semFila(le1(`${conta}:outbox`), le1(`${conta}:custos`))) { apagar.push(...dela); continue; }
    const tabelas = dela.filter((k) => k.startsWith(`${conta}:t:`)), at = venceu(meta, agora) ? meta.at : desde(meta, agora);
    if (!tabelas.length && meta?.wait === 1 && meta.at === at) continue; // já está enxuta
    apagar.push(...tabelas); gravar.push([`${conta}:meta`, { pulledAt: 0, blocked: meta?.blocked ?? null, errors: [], wait: 1, at }]);
  }
  return { apagar, gravar };
}
/** Abre o banco do Aranda só se ele já existe (regra 5). Devolve o banco, ou null. */
function abrirAranda(idb) {
  return new Promise((ok) => {
    let r; try { r = idb.open('treinos'); } catch { ok(null); return; }
    r.onupgradeneeded = () => r.transaction.abort(); // não existia: desiste, e o navegador não cria nada
    r.onerror = (ev) => { ev.preventDefault?.(); ok(null); };
    r.onsuccess = () => { const db = r.result; db.onversionchange = () => db.close(); if (db.objectStoreNames.contains('kv')) ok(db); else { db.close(); ok(null); } };
  });
}
/** Lê as chaves, os valores de controle e entrega a `fn(nomes, le1, loja)`, tudo na MESMA transação. */
async function noAranda(idb, modo, fn) {
  const db = idb ? await abrirAranda(idb) : null; if (!db) return;
  try {
    await new Promise((ok) => {
      const t = db.transaction('kv', modo), loja = t.objectStore('kv'), q = loja.getAllKeys();
      t.oncomplete = ok; t.onabort = ok; t.onerror = (ev) => ev.preventDefault?.();
      const tenta = (f) => () => { try { f(); } catch { try { t.abort(); } catch { ok(); } } };
      q.onsuccess = tenta(() => {
        const nomes = q.result, pedidos = contasDoAranda(nomes).flatMap((c) => ['outbox', 'custos', 'meta'].map((x) => [`${c}:${x}`, loja.get(`${c}:${x}`)]));
        if (!pedidos.length) return;
        const vals = new Map(pedidos);
        pedidos.at(-1)[1].onsuccess = tenta(() => fn(nomes, (k) => vals.get(k)?.result, loja));
      });
    });
  } finally { db.close(); }
}

/* ---------- o que os apps chamam ---------- */
const armazem = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };
/** A sessão está guardada neste aparelho? true, false, ou null se não deu para olhar. */
export function sessaoGuardada(ls = armazem()) { try { return ls ? chaves(ls).some((k) => /^sb-.+-auth-token$/.test(k)) : null; } catch { return null; } }
/**
 * Enxuga a cópia dos outros dois apps. `eu` é quem chama ('real', 'aranda' ou 'manga'). Não usa rede, nunca lança, e o
 * erro num vizinho não impede o outro. Com sessão guardada, não faz nada. Repetir não muda o que já foi feito.
 */
export async function enxugarVizinhos(eu, { ls = armazem(), idb = globalThis.indexedDB, agora = Date.now() } = {}) {
  const pode = () => sessaoGuardada(ls) === false;
  for (const app of Object.keys(LOCAIS)) if (app !== eu && pode()) { try { enxugarCopia(app, ls, agora); } catch { /* fica como está */ } }
  if (eu === 'aranda' || !pode()) return;
  try {
    await noAranda(idb, 'readwrite', (nomes, le1, loja) => {
      if (!pode()) return; // entraram de novo enquanto a limpeza esperava a vez
      const { apagar, gravar } = decidirAranda(nomes, le1, agora);
      apagar.forEach((k) => loja.delete(k)); gravar.forEach(([k, v]) => loja.put(v, k));
    });
  } catch { /* fica como está; a próxima abertura sem sessão tenta de novo */ }
}
/** Quais vizinhos têm, neste aparelho, alteração da `conta` por enviar? Devolve os nomes. Só lê, nunca lança. */
export async function filaNosVizinhos(eu, conta, { ls = armazem(), idb = globalThis.indexedDB, agora = Date.now() } = {}) {
  const nomes = [];
  for (const [app, a] of Object.entries(LOCAIS)) {
    if (app === eu) continue;
    try {
      const o = le(ls.getItem(a.copia)), daConta = (x) => eObj(x) && x.uid === conta && Array.isArray(x.pend);
      const naCopia = daConta(o) && !venceu(o, agora) && a.enxuta({ ...o, pend: o.pend.filter((id) => typeof id === 'string' && a.conhece(id)) }, agora).pend.length;
      const naAba = () => chaves(ls).filter((k) => k.startsWith(a.filas)).map((k) => le(ls.getItem(k))).some((x) => daConta(x) && x.pend.length && !venceu({ wait: 1, at: x.at }, agora));
      if (naCopia || naAba()) nomes.push(app === 'real' ? 'Real' : 'Manga');
    } catch { /* sem armazenamento: não há o que avisar */ }
  }
  if (eu !== 'aranda') {
    try { await noAranda(idb, 'readonly', (_nomes, le1) => { if (!venceu(le1(`${conta}:meta`), agora) && !semFila(le1(`${conta}:outbox`), le1(`${conta}:custos`))) nomes.push('Aranda'); }); } catch { /* idem */ }
  }
  return nomes;
}
/** A frase do aviso de saída, ou '' se nenhum vizinho tem o que enviar. */
export const avisoDosVizinhos = (nomes) => (!nomes.length ? '' : nomes.length === 1
  ? `O ${nomes[0]} ainda tem alterações para enviar. Elas ficam neste aparelho até você entrar de novo.`
  : `O ${nomes[0]} e o ${nomes[1]} ainda têm alterações para enviar. Elas ficam neste aparelho até você entrar de novo.`);
/** O mesmo aviso, na forma curta do diálogo de saída do Aranda e do Manga (texto do Theus). */
export const ficaGuardado = (nomes) => (nomes.length ? `O que falta enviar do ${nomes.join(' e do ')} fica guardado neste aparelho.` : '');
