// O atalho para outro app da casa envia antes o que falta desta tela (SB-3). Sem isso, quem punha um custo e tocava logo em
// "Abrir o Real" via lá o número sem ele: o envio só começa um instante depois, e a página já tinha mudado.
// Este arquivo é igual no Real, no Aranda e no Manga. Sem nada por enviar, o atalho é um link comum.

/** Envia, com prazo. Devolve se ainda ficou algo por enviar. Nunca lança. */
export async function enviarAntes({ falta, enviar, prazo = 8000 }) {
  let relogio;
  await Promise.race([Promise.resolve().then(enviar).catch(() => {}), new Promise((ok) => { relogio = setTimeout(ok, prazo); })]);
  clearTimeout(relogio);
  return !!falta();
}

/** O toque é num atalho para uma destas pastas, na mesma janela? Com Ctrl, Shift ou o botão do meio, abre outra aba e esta segue enviando sozinha. */
export const vaiPara = (ev, a, pastas) => !!a && !ev.defaultPrevented && !ev.button && !(ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) && !a.target && pastas.some((p) => p && String(a.getAttribute('href') || '').startsWith(p));

/**
 * pastas(): os endereços dos outros apps. falta(): há algo por enviar? enviar(): envia. espera(ligado): a tela mostra que está enviando.
 * perguntar(): ficou algo que muda o outro app; devolve se a pessoa quer ir assim mesmo. Devolve a função que desliga.
 */
export function ligarAtalhos({ pastas, falta, enviar, espera = () => {}, perguntar = () => true, prazo, doc = document, ir = (url) => window.location.assign(url) }) {
  let indo = false;
  const toque = async (ev) => {
    const a = ev.target?.closest?.('a[href]');
    if (!vaiPara(ev, a, pastas())) return;
    if (indo) { ev.preventDefault(); return; }
    if (!falta()) return;
    ev.preventDefault(); indo = true; const url = a.href; let resta = true;
    espera(true);
    try { resta = await enviarAntes({ falta, enviar, prazo }); } finally { indo = false; espera(false); }
    if (!resta || await perguntar()) ir(url);
  };
  doc.addEventListener('click', toque);
  return () => doc.removeEventListener('click', toque);
}
