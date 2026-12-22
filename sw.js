/* Service worker de FleetCanarias (versión web). Guarda en caché todos los recursos estáticos para que las
   siguientes cargas sean rápidas y funcione sin conexión. La versión (hash del contenido) renueva la caché. */
const VERSION = 'dae412722d77';
const CACHE = 'fleetcanarias-web-' + VERSION;
const PRECARGA = ["./", "index.html", "manifiesto.json", "static/css/app.css", "static/css/web.css", "static/vendor/leaflet.css", "static/vendor/leaflet.js", "static/vendor/chart.umd.min.js", "static/js/web/arranque_web.js", "static/js/web/worker_pyodide.js", "static/js/web/nube_web.js", "static/js/app.js"];

self.addEventListener('install', (ev) => {
  ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECARGA.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('fleetcanarias-web-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const red = url.pathname.endsWith('/manifiesto.json') || url.pathname.endsWith('/sw.js') || url.pathname.endsWith('/config_web.json');
  ev.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (red) {                       // siempre lo más reciente; sin conexión, la copia guardada
      try { const r = await fetch(req, { cache: 'no-cache' }); if (r.ok) cache.put(req, r.clone()); return r; }
      catch (e) { const c = await cache.match(req, { ignoreSearch: true }); if (c) return c; throw e; }
    }
    const guardada = await cache.match(req, { ignoreSearch: true });
    if (guardada) return guardada;
    try {
      const r = await fetch(req);
      if (r.ok && r.status === 200) cache.put(req, r.clone());
      return r;
    } catch (e) {
      if (req.mode === 'navigate') { const idx = await cache.match('index.html', { ignoreSearch: true }); if (idx) return idx; }
      throw e;
    }
  })());
});
