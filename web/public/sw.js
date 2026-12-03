// Deixa o app abrir sem internet: guarda a página e os arquivos do site.
// Os dados (Supabase) não passam por aqui; o próprio app cuida deles.
const CACHE = 'aranda-v4';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './icon.svg', './icon-192.png', './splash-mark.svg', './manifest.webmanifest'])));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

const timeout = (ms) => new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms));

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (req.mode === 'navigate') {
      // Página: tenta a versão mais nova por até 3 s; sem rede (ou rede lenta), usa a guardada.
      try {
        const fresh = await Promise.race([fetch(req), timeout(3000)]);
        if (fresh.ok) cache.put('./', fresh.clone());
        return fresh;
      } catch {
        return (await cache.match('./')) ?? Response.error();
      }
    }
    // Demais arquivos têm nome único por versão: o que já está guardado nunca muda.
    const hit = await cache.match(req);
    if (hit) return hit;
    const fresh = await fetch(req);
    if (fresh.ok) cache.put(req, fresh.clone());
    return fresh;
  })());
});

// ---------- Notificações ----------
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data?.json() ?? {}; } catch { /* conteúdo inesperado: mostra um aviso genérico */ }
  event.waitUntil(self.registration.showNotification(data.title || 'Aranda', {
    body: data.body || '',
    tag: data.tag, // um aviso novo do mesmo assunto substitui o anterior, em vez de empilhar
    icon: './icon-192.png',
    badge: './icon-192.png',
    data: { url: data.url || '#/' },
  }));
});

// Tocar no aviso abre o app (ou traz a janela já aberta) na tela correspondente.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(`./${event.notification.data?.url ?? ''}`, self.registration.scope).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = windows.find((c) => c.url.startsWith(self.registration.scope));
    if (!open) return self.clients.openWindow(target);
    await open.focus();
    return open.navigate(target).catch(() => {});
  })());
});
