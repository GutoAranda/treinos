import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/figtree';
import './styles.css';
import { getTheme, setTheme } from './util.js';

setTheme(getTheme()); // acerta também a cor da barra do navegador
createRoot(document.getElementById('root')).render(<App />);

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
