import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/figtree';
import '@fontsource-variable/fraunces/full.css';
import './styles.css';
import { getTheme, setTheme } from './util.js';

setTheme(getTheme()); // acerta também a cor da barra do navegador
createRoot(document.getElementById('root')).render(<App />);

// Teclado do celular: enquanto se digita, tudo que é fixo no rodapé (navegação, timer, avisos) sai da frente,
// porque no iPhone esses elementos pulam para o meio da tela ou cobrem o campo. O campo é levado para a área visível.
const TYPING = /^(text|number|search|tel|url|email|password|)$/;
const typing = (el) => !!el && ((el.tagName === 'INPUT' && TYPING.test(el.getAttribute('type') ?? '')) || el.tagName === 'TEXTAREA');
let kbTimer;
document.addEventListener('focusin', (e) => {
  if (!typing(e.target) || !matchMedia('(pointer: coarse)').matches) return;
  clearTimeout(kbTimer);
  document.body.classList.add('kb-open');
  const el = e.target;
  setTimeout(() => {
    if (document.activeElement !== el) return;
    const vv = window.visualViewport;
    const top = vv?.offsetTop ?? 0, height = vv?.height ?? window.innerHeight;
    const r = el.getBoundingClientRect();
    if (r.bottom > top + height - 70 || r.top < top + 70) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, 350);
});
// Pequena espera: ao pular de um campo para outro o teclado não fecha, e nada deve piscar.
document.addEventListener('focusout', () => { clearTimeout(kbTimer); kbTimer = setTimeout(() => { if (!typing(document.activeElement)) document.body.classList.remove('kb-open'); }, 150); });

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
