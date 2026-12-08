// =========================================================
// Perico Express — Service worker del sistema
// 1) Sin internet: guarda una copia de la página para que el sistema abra igual sin conexión.
//    Con internet siempre trae la versión nueva (así las actualizaciones llegan al instante).
// 2) Avisos: recibe la notificación aunque el sistema esté cerrado y la muestra.
//    Al tocarla, abre (o trae al frente) el sistema en la sección Retiros.
// =========================================================
const COPIA = 'perico-sistema-v4';
// El sistema está en /sistema/; los estilos y el código compartidos con las otras páginas están en la raíz (../)
const PAGINA = ['./', '../css/styles.css', '../js/config.js', '../js/api.js', '../js/telefono-ar.js', '../js/app.js', 'manifest.webmanifest', '../retiro/icon-192.png'];
const LIBRERIAS = [
  'https://cdnjs.cloudflare.com/ajax/libs/jsbarcode/3.11.6/JsBarcode.all.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.css',
  'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js'
];
const CDNS = ['cdn.jsdelivr.net', 'cdnjs.cloudflare.com', 'unpkg.com'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    // Si el equipo no deja guardar la copia, igual se instala (los avisos tienen que andar)
    try {
      const c = await caches.open(COPIA);
      // De a uno: si alguno falla, los demás se guardan igual
      await Promise.all(PAGINA.concat(LIBRERIAS).map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    } catch (err) { /* sin copia */ }
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('perico-sistema-') && k !== COPIA) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Librerías (tienen la versión en la dirección, no cambian): primero la copia guardada
  if (CDNS.includes(url.hostname)) {
    e.respondWith(caches.match(req).then(g => g || fetch(req).then(res => {
      if (res.ok) { const copia = res.clone(); caches.open(COPIA).then(c => c.put(req, copia)).catch(() => {}); }
      return res;
    })));
    return;
  }
  if (url.origin !== self.location.origin) return; // base de datos, mapas, etc.: siempre por internet
  // La página de clientes, el seguimiento y el APK no son parte del sistema
  if (/\/(retiro|seguimiento|descargas)\//.test(url.pathname) && !/icon-192\.png$/.test(url.pathname)) return;
  // El sistema: primero internet (versión nueva); si no hay conexión, la copia guardada
  const esPagina = req.mode === 'navigate';
  const clave = esPagina ? new URL('./', self.registration.scope).href : req;
  e.respondWith(fetch(req).then(res => {
    if (res.ok) { const copia = res.clone(); caches.open(COPIA).then(c => c.put(clave, copia)).catch(() => {}); }
    return res;
  }).catch(async () => (await caches.match(clave, { ignoreSearch: true })) || Response.error()));
});

self.addEventListener('push', (e) => {
  let datos = {};
  try { datos = e.data ? e.data.json() : {}; } catch (err) { datos = { title: 'Perico Express', body: e.data ? e.data.text() : '' }; }
  const titulo = datos.title || 'Perico Express';
  e.waitUntil(self.registration.showNotification(titulo, {
    body: datos.body || '',
    icon: '../retiro/icon-192.png',
    badge: '../retiro/icon-192.png',
    tag: datos.tag || 'perico',
    renotify: true,
    requireInteraction: true,
    vibrate: [120, 60, 120],
    data: { url: datos.url || './#retiros' }
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const destino = new URL((e.notification.data && e.notification.data.url) || './#retiros', self.registration.scope).href;
  e.waitUntil((async () => {
    const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Si el sistema ya está abierto, se trae al frente y se va a Retiros
    for (const v of ventanas) {
      if (v.url.startsWith(self.registration.scope)) {
        await v.focus();
        v.postMessage({ tipo: 'ir', vista: 'retiros' });
        return;
      }
    }
    await self.clients.openWindow(destino);
  })());
});
