// Conversa entre as abas do Aranda abertas neste navegador (C9). As abas dividem a mesma réplica e a mesma fila no
// aparelho; aqui só passa o aviso "o aparelho mudou", com o id da conta e nenhum dado. Quem recebe relê o aparelho.
// Navegador sem BroadcastChannel ou sem travas segue funcionando: a aba relê ao voltar para a frente e a cada envio.
const canal = (() => { try { return new BroadcastChannel('treinos:abas'); } catch { return null; } })();

/** Avisa as outras abas. `o` = 'replica' (dados e fila de envio) ou 'custos' (fila de custos para o Real). */
export function avisarAbas(o, conta) { try { canal?.postMessage({ o, conta: String(conta) }); } catch { /* sem canal */ } }

/** Chama `fn(conta)` quando outra aba avisar que `o` mudou. */
export function ouvirAbas(o, fn) { canal?.addEventListener('message', (ev) => { if (ev.data?.o === o && typeof ev.data.conta === 'string') fn(ev.data.conta); }); }

/** Uma aba por vez executa `fn` (as outras esperam a vez). A trava cai sozinha se a aba fechar. */
export const umaPorVez = (nome, fn) => (globalThis.navigator?.locks ? navigator.locks.request(`treinos:${nome}`, fn) : fn());
