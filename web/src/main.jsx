import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import '@fontsource-variable/figtree';
import '@fontsource-variable/jost';
import './styles.css';
import { getTheme, setTheme, keyboardOpen, viewportBox, viewportShift, scrollAfterKeyboard } from './util.js';

setTheme(getTheme()); // acerta também a cor da barra do navegador
createRoot(document.getElementById('root')).render(<App />);

// Teclado do celular: enquanto se digita, tudo que é fixo no rodapé (navegação, timer, avisos) sai da frente,
// porque no iPhone esses elementos pulam para o meio da tela ou cobrem o campo. O campo é levado para a área visível.
const TYPING = /^(text|number|search|tel|url|email|password|)$/;
const typing = (el) => !!el && ((el.tagName === 'INPUT' && TYPING.test(el.getAttribute('type') ?? '')) || el.tagName === 'TEXTAREA');
// "Teclado aberto" segue a altura visível da tela, não só o foco: assim o timer e a navegação voltam quando o teclado
// fecha com o campo ainda em foco (botão voltar no Android; no iPhone, tocar num botão não tira o foco do campo).
const vv = window.visualViewport;
let kbTimer, kbGrace = 0, baseH = window.innerHeight, baseW = window.innerWidth;
const syncKeyboard = () => {
  if (window.innerWidth !== baseW) { baseW = window.innerWidth; baseH = window.innerHeight; } // girou o aparelho
  baseH = Math.max(baseH, window.innerHeight);
  const open = keyboardOpen({
    typing: typing(document.activeElement) && matchMedia('(pointer: coarse)').matches,
    grace: Date.now() < kbGrace, baseHeight: baseH, viewHeight: vv ? vv.height * vv.scale : null,
  });
  const was = document.body.classList.contains('kb-open');
  if (was && !open) {
    // A folga de digitação (45vh no rodapé) vai sair. Se a página estiver rolada para dentro dela, o iPhone deixa a área
    // visível além do fim da página: o timer fixo aparece no meio da tela e a barra do topo some. Rola antes para um ponto válido.
    const y = scrollAfterKeyboard({ scrollY: window.scrollY, scrollHeight: document.documentElement.scrollHeight, innerHeight: window.innerHeight, extra: window.innerHeight * 0.45 });
    if (y < window.scrollY) window.scrollTo(window.scrollX, y);
  }
  document.body.classList.toggle('kb-open', open);
  if (was !== open) watchViewport();
  if (was && !open) { requestAnimationFrame(pinToView); setTimeout(pinToView, 400); }
};
// Rede de segurança: se ainda assim a área visível ficar deslocada, o que é fixo no rodapé acompanha a borda de baixo dela.
const pinToView = () => {
  const shift = vv ? viewportShift({ offsetTop: vv.offsetTop, viewHeight: vv.height, innerHeight: window.innerHeight, scale: vv.scale }) : 0;
  document.documentElement.style.setProperty('--vv-shift', `${shift}px`);
};
vv?.addEventListener('scroll', pinToView);
vv?.addEventListener('resize', pinToView);
// Tela de treino em aparelho de toque: ela ocupa exatamente a área visível (ver styles.css). Com o teclado aberto, a área
// encolhe e pode se deslocar; a tela acompanha. Com o teclado fechado, a página nunca deve estar rolada: volta para o zero.
const syncViewport = () => {
  const root = document.documentElement.style;
  const v = vv ? viewportBox({ offsetTop: vv.offsetTop, viewHeight: vv.height, scale: vv.scale }) : null;
  if (!v) { root.removeProperty('--vv-top'); root.removeProperty('--vv-height'); return; }
  root.setProperty('--vv-top', `${v.top}px`);
  root.setProperty('--vv-height', `${v.height}px`);
  if (document.querySelector('.shell.focus') && matchMedia('(pointer: coarse)').matches && !document.body.classList.contains('kb-open') && (window.scrollY !== 0 || v.top !== 0)) window.scrollTo(0, 0);
};
// O iPhone nem sempre avisa quando a área visível assenta: além dos avisos, confere algumas vezes depois de cada mudança.
let vpTimers = [];
const watchViewport = () => { vpTimers.forEach(clearTimeout); vpTimers = [0, 120, 300, 600, 1000].map((ms) => setTimeout(syncViewport, ms)); };
vv?.addEventListener('scroll', syncViewport);
vv?.addEventListener('resize', watchViewport);
window.addEventListener('resize', watchViewport);
window.addEventListener('orientationchange', watchViewport);
window.addEventListener('hashchange', watchViewport);
document.addEventListener('visibilitychange', watchViewport);
document.addEventListener('focusin', watchViewport);
document.addEventListener('focusout', watchViewport);
watchViewport();
document.addEventListener('focusin', (e) => {
  if (!typing(e.target) || !matchMedia('(pointer: coarse)').matches) return;
  clearTimeout(kbTimer);
  kbGrace = Date.now() + 700;
  syncKeyboard();
  kbTimer = setTimeout(syncKeyboard, 750);
  const el = e.target;
  setTimeout(() => {
    if (document.activeElement !== el) return;
    const top = vv?.offsetTop ?? 0, height = vv?.height ?? window.innerHeight;
    const r = el.getBoundingClientRect();
    if (r.bottom > top + height - 70 || r.top < top + 70) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, 350);
});
// Pequena espera: ao pular de um campo para outro o teclado não fecha, e nada deve piscar.
document.addEventListener('focusout', () => { clearTimeout(kbTimer); kbTimer = setTimeout(syncKeyboard, 150); });
vv?.addEventListener('resize', syncKeyboard);

// Modo offline: registra o service worker e guarda os arquivos desta versão do site.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      await navigator.serviceWorker.register('./sw.js');
      // Mesmo nome que está em web/public/sw.js (ARQUIVOS). Prefixo "aranda-": o endereço é dividido com o Real e o Manga.
      const cache = await caches.open('aranda-arquivos');
      const current = [...document.querySelectorAll('script[src], link[rel="stylesheet"][href]')].map((el) => el.src || el.href);
      await cache.addAll(current);
      // Remove arquivos de versões anteriores do site.
      for (const req of await cache.keys()) {
        if (req.url.includes('/assets/') && !current.includes(req.url)) await cache.delete(req);
      }
    } catch (err) {
      console.warn('Modo offline indisponível:', err.message);
    }
  });
}
