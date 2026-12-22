// Deixa o app abrir sem internet: guarda a página e os arquivos do site.
// Os dados (Supabase) não passam por aqui; o próprio app cuida deles.
// O endereço é dividido com o Real e o Manga, e o Cache Storage é um só para os três:
// todo cache do Aranda tem o prefixo "aranda-", e este arquivo só mexe em cache com esse prefixo.
const CACHE = 'aranda-v4';
// JS e CSS da versão atual, guardados pela própria página (web/src/main.jsx). O nome tem de ser o mesmo lá.
const ARQUIVOS = 'aranda-arquivos';
// Nome que esse segundo cache tinha antes de ganhar o prefixo: é do próprio Aranda, pode sair.
const ANTIGO = 'treinos-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './icon.svg', './icon-192.png', './splash-mark.svg', './manifest.webmanifest'])));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Só saem as versões antigas do próprio Aranda. Cache de vizinho ("real-…", "manga-…") não é tocado.
    for (const key of await caches.keys()) if ((key.startsWith('aranda-') && key !== CACHE && key !== ARQUIVOS) || key === ANTIGO) await caches.delete(key);
    await self.clients.claim();
  })());
});

const timeout = (ms) => new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms));
const ehPagina = (resp) => /^text\/html\b/i.test(resp.headers.get('content-type') || '');

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  // Só o que é do Aranda: mesmo endereço E dentro da pasta dele (o escopo). O resto segue direto para a rede.
  if (req.method !== 'GET' || url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (req.mode === 'navigate') {
      // Página: tenta a versão mais nova por até 3 s; sem rede (ou rede lenta), usa a guardada.
      try {
        const fresh = await Promise.race([fetch(req), timeout(3000)]);
        // Só a página do app toma o lugar da guardada: resposta boa E em HTML. Abrir o manifesto, um ícone ou outro arquivo
        // da pasta na barra de endereço também é "navegar"; guardado como página, o app abriria sem rede mostrando aquilo.
        if (fresh.ok && ehPagina(fresh)) cache.put('./', fresh.clone());
        return fresh;
      } catch {
        return (await cache.match('./', { ignoreVary: true })) ?? Response.error();
      }
    }
    // Demais arquivos têm nome único por versão: o que já está guardado nunca muda.
    // ignoreVary: o que foi guardado serve a qualquer pedido do mesmo endereço (o servidor pode mandar "Vary").
    const hit = (await cache.match(req, { ignoreVary: true })) ?? (await caches.match(req, { cacheName: ARQUIVOS, ignoreVary: true }));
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
