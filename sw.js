// Guarda la app en el móvil para que se abra aunque no haya conexión.
// En este mismo dominio puede haber otras apps: aquí solo se tocan las cachés que empiezan por PREFIJO.
const PREFIJO = 'mi-cuenta-';
const CACHE = PREFIJO + 'v13';
const ARCHIVOS = ['./', 'index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
const INDEX = new URL('index.html', self.registration.scope).href;

// Copia de reserva de la app fuera de la caché: otra app del mismo dominio podría vaciar las cachés al actualizarse.
const bd = () => new Promise((ok, mal) => {
  const r = indexedDB.open('mi-cuenta', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('app');
  r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error);
});
const reserva = (modo, f) => bd().then(db => new Promise((ok, mal) => {
  const t = db.transaction('app', modo), p = f(t.objectStore('app'));
  t.oncomplete = () => { db.close(); ok(p.result); }; t.onerror = () => { db.close(); mal(t.error); };
}));
const guardarReserva = html => reserva('readwrite', s => s.put(html, 'index')).catch(() => {});
const leerReserva = () => reserva('readonly', s => s.get('index')).catch(() => null);

const llenar = () => caches.open(CACHE).then(c => c.addAll(ARCHIVOS.map(a => new Request(a, { cache: 'reload' }))).then(() => c.match(INDEX)))
  .then(r => r.text()).then(guardarReserva);

self.addEventListener('install', e => { e.waitUntil(llenar()); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith(PREFIJO) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// La app: primero la red (para tener siempre la última versión) y, si no hay conexión, la copia guardada.
// Las llamadas a la hoja (script.google.com) no pasan por aquí.
async function sinRed(req) {
  const c = await caches.open(CACHE);
  const r = await c.match(req, { ignoreSearch: true });
  if (r) return r;
  if (req.mode !== 'navigate') return Response.error();
  const i = await c.match(INDEX);
  if (i) return i;
  const html = await leerReserva();
  return html ? new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }) : Response.error();
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(u.href, { cache: 'no-store' }).then(r => {
    if (r.ok) {
      const copia = r.clone();
      e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copia)).then(async () => {
        if (e.request.mode !== 'navigate') return;
        if (!await (await caches.open(CACHE)).match(INDEX)) return llenar();   // se había vaciado
        return guardarReserva(await (await (await caches.open(CACHE)).match(e.request)).text());
      }).catch(() => {}));
    }
    return r;
  }).catch(() => sinRed(e.request)));
});
