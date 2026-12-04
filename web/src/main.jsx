import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import '@fontsource-variable/figtree';
import '@fontsource-variable/jost';
import './styles.css';
import { getTheme, setTheme, keyboardOpen } from './util.js';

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
  document.body.classList.toggle('kb-open', open);
  // No iPhone, o que é fixo no rodapé pode ficar fora do lugar depois que o teclado desce; rolar no mesmo ponto realinha.
  if (was && !open) requestAnimationFrame(() => window.scrollTo(window.scrollX, window.scrollY));
};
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
      const cache = await caches.open('treinos-v1');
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
