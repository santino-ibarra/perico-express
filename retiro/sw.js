// Service worker mínimo: permite instalar la página como app en el celular.
// No guarda nada en caché, así los clientes siempre ven la versión más nueva.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => { /* todo va directo a internet */ });
