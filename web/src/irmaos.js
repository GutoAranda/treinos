// Os apps irmãos do Aranda (Real, de finanças, e Manga, de nutrição) e onde cada um mora.
// É a ÚNICA fonte dos atalhos da navegação e do link "Abrir no Real" das tarefas com custo.
//
// A pasta de cada um vem da configuração de build (web/.env: VITE_REAL_BASE e VITE_MANGA_BASE) e é vazia por padrão.
// Enquanto estiver vazia, o atalho NÃO aparece: o Aranda não inventa endereço. Mesmo molde do Real (web/src/irmaos.js lá).

/**
 * O caminho do atalho, ou '' se o valor não define um lugar. Só serve caminho absoluto no MESMO endereço:
 * começa e termina com "/", sem domínio, sem "..", sem "//", sem consulta. Qualquer outra coisa ('./', '',
 * 'https://…', 'javascript:…') dá '' e o atalho não é desenhado.
 */
export function caminhoIrmao(base) {
  return typeof base === 'string' && /^\/(?:[A-Za-z0-9_~-][A-Za-z0-9._~-]*\/)+$/.test(base) ? base : '';
}

/** Os irmãos que têm caminho definido, na ordem em que aparecem. `env` é o import.meta.env do build. */
export function irmaos(env = {}) {
  return [
    { id: 'real', nome: 'Real', href: caminhoIrmao(env?.VITE_REAL_BASE) },
    { id: 'manga', nome: 'Manga', href: caminhoIrmao(env?.VITE_MANGA_BASE) },
  ].filter((a) => a.href);
}

/**
 * Endereço do Real na tela Semana, ou '' sem caminho definido.
 * O Real hoje só entende o nome da tela no endereço (#semana); ele ainda não abre uma semana específica por link.
 */
export const realNaSemana = (env = {}) => { const base = caminhoIrmao(env?.VITE_REAL_BASE); return base ? `${base}#semana` : ''; };
