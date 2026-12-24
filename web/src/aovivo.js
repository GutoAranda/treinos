// O que muda num app aparece nos outros sem a pessoa tocar em nada. Este arquivo é igual no Real, no Aranda e no Manga.
// Com o app na tela, de tempos em tempos ele faz uma pergunta pequena à conta ("mudou algo?") e só busca os dados se mudou.
// Quando outro app da casa, aberto no mesmo navegador, grava, ele avisa e a pergunta é feita na hora. O aviso não leva dado nenhum.
const canalDaCasa = () => { try { return new BroadcastChannel('casa:mudou'); } catch { return null; } };

/**
 * sonda(): devolve um texto que muda quando a conta muda, ou nulo se não deu para perguntar. buscar(): traz a novidade e atualiza a tela.
 * livre(): dá para mexer na tela agora? Se não, a novidade espera a próxima volta. Sem resposta, o intervalo dobra, até `teto`.
 * Devolve { avisar, olhar, parar }: avisar() conta aos outros apps que este gravou; olhar() pergunta já.
 */
export function aoVivo({ sonda, buscar, livre = () => true, cada = 6000, teto = 60000, doc = document, canal = canalDaCasa(), agenda = setTimeout, cancela = clearTimeout }) {
  let visto, espera = cada, relogio = null, olhando = false, deNovo = false, parado = false;
  const marca = (ms) => { cancela(relogio); if (!parado && !doc.hidden) relogio = agenda(olhar, ms); };
  async function olhar() {
    if (parado || doc.hidden) return;
    if (olhando) { deNovo = true; return; }
    olhando = true; cancela(relogio); let agora = null;
    try {
      if (livre()) {
        agora = await sonda();
        if (agora != null && agora !== visto && !parado && livre()) { await buscar(); visto = agora; }
      } else agora = visto ?? ''; // tela ocupada não é falha de rede
    } catch { agora = null; }
    olhando = false; espera = agora == null ? Math.min(teto, espera * 2) : cada;
    const ja = deNovo; deNovo = false; marca(ja ? 300 : espera);
  }
  const volta = () => { if (doc.hidden) cancela(relogio); else { espera = cada; marca(300); } };
  const recado = () => { espera = cada; olhar(); };
  doc.addEventListener('visibilitychange', volta); canal?.addEventListener('message', recado); marca(cada);
  return {
    avisar: () => { try { canal?.postMessage('mudou'); } catch { /* sem canal: os outros veem na próxima volta */ } },
    olhar,
    parar: () => { parado = true; cancela(relogio); doc.removeEventListener('visibilitychange', volta); canal?.removeEventListener('message', recado); canal?.close?.(); },
  };
}

/** A pessoa saiu do app (trocou de app, fechou, bloqueou o celular): o que falta enviar segue já, sem esperar a volta. */
export function aoSair(enviar, { doc = document, win = window } = {}) {
  const some = () => { if (doc.visibilityState === 'hidden') enviar(); };
  doc.addEventListener('visibilitychange', some); win.addEventListener('pagehide', enviar);
  return () => { doc.removeEventListener('visibilitychange', some); win.removeEventListener('pagehide', enviar); };
}
