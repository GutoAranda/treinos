// SB-3: o atalho para outro app envia antes o que falta, com prazo, e só pergunta se algo ficou para trás.
import test from 'node:test';
import assert from 'node:assert/strict';
import { enviarAntes, ligarAtalhos } from './atalho.js';

const cena = (o = {}) => {
  const feito = []; let ouve = null, fila = o.fila ?? 1;
  ligarAtalhos({ pastas: () => ['/real/'], falta: () => fila > 0, enviar: async () => { feito.push('envia'); await new Promise((r) => setTimeout(r, 5)); if (!o.semRede) fila = 0; if (o.trava) await new Promise(() => {}); if (o.erro) throw new Error('x'); },
    espera: (l) => feito.push(l ? 'espera' : 'pronto'), perguntar: async () => { feito.push('pergunta'); return !!o.sim; }, prazo: 30, doc: { addEventListener: (_n, f) => { ouve = f; } }, ir: (u) => feito.push(`vai ${u}`) });
  const toca = (href = '/real/#semana', ev = {}) => { const e = { button: 0, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...ev, target: { closest: () => ({ href, target: ev.alvo || '', getAttribute: () => href }) } }; return { e, fim: ouve(e) }; };
  return { feito, toca };
};

test('com algo por enviar: envia, e só então vai', async () => { const c = cena(), { e, fim } = c.toca(); assert.equal(e.defaultPrevented, true); await fim; assert.deepEqual(c.feito, ['espera', 'envia', 'pronto', 'vai /real/#semana']); });
test('sem nada por enviar: é um link comum', async () => { const c = cena({ fila: 0 }), { e, fim } = c.toca(); await fim; assert.equal(e.defaultPrevented, false); assert.deepEqual(c.feito, []); });
test('sem rede: pergunta; "Ficar" não sai, e confirmar sai', async () => {
  const a = cena({ semRede: 1 }); await a.toca().fim; assert.deepEqual(a.feito, ['espera', 'envia', 'pronto', 'pergunta']);
  const b = cena({ semRede: 1, sim: 1 }); await b.toca().fim; assert.equal(b.feito.at(-1), 'vai /real/#semana');
});
test('servidor que não responde: o prazo solta a pessoa, e erro no envio não trava', async () => { const a = cena({ trava: 1, semRede: 1, sim: 1 }); await a.toca().fim; assert.equal(a.feito.at(-1), 'vai /real/#semana'); const b = cena({ erro: 1 }); await b.toca().fim; assert.equal(b.feito.at(-1), 'vai /real/#semana'); });
test('segundo toque enquanto envia não dobra nada', async () => { const c = cena(), a = c.toca(), b = c.toca(); assert.equal(b.e.defaultPrevented, true); await a.fim; await b.fim; assert.equal(c.feito.filter((x) => x.startsWith('vai')).length, 1); });
test('nova aba, tecla e outros links ficam com o navegador', async () => { for (const [h, ev] of [['/real/', { ctrlKey: true }], ['/real/', { metaKey: true }], ['/real/', { button: 1 }], ['/real/', { alvo: '_blank' }], ['#/ajustes', {}], ['/manga/', {}]]) { const c = cena(), { e, fim } = c.toca(h, ev); await fim; assert.equal(e.defaultPrevented, false, h); assert.deepEqual(c.feito, []); } });
test('enviarAntes diz se ficou algo', async () => { assert.equal(await enviarAntes({ falta: () => 0, enviar: () => {} }), false); assert.equal(await enviarAntes({ falta: () => 2, enviar: () => {} }), true); });
