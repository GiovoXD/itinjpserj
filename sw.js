// Service worker della guida: tiene l'app disponibile offline una volta caricata.
// Attivo solo quando il sito è servito via http(s), non da file://.
// Quando modifichi i file dell'app, cambia CACHE_VERSION per invalidare la cache.
const CACHE_VERSION = 'jp-trip-v5';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './data.js',
  './leaflet.css',
  './leaflet.js',
  './manifest.webmanifest',
  './images/favicon-32.png',
  './images/favico-180.png',
  './images/favico-192.png',
  './images/favico-512.png',
  './images/favico-maskable-512.png',
  './images/marker-icon.png',
  './images/marker-shadow.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then(cache => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k !== CACHE_VERSION).map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // tile e risorse esterne: sempre rete, mai cache
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    // pagina: prima la rete, così gli aggiornamenti arrivano subito
    event.respondWith(
      fetch(req)
        .then(res => {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then(c => c.put('./index.html', copy));
          return res;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // asset locali: risposta dalla cache, aggiornamento in sottofondo
  event.respondWith(
    caches.match(req).then(hit => {
      const network = fetch(req).then(res => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then(c => c.put(req, copy));
        }
        return res;
      }).catch(() => hit);
      return hit || network;
    })
  );
});
