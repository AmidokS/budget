// Service worker: офлайн-работа приложения.
// Файлы приложения — «сначала сеть, при ошибке кэш» (чтобы обновления приходили сразу),
// библиотеки Firebase с CDN — «сначала кэш».

const VERSION = 'v3.3.0';
const CACHE = `budget-${VERSION}`;
const APP_SHELL = [
  './', './index.html', './manifest.json', './css/app.css',
  './js/main.js', './js/store.js', './js/sync.js', './js/ui.js', './js/views.js', './js/forms.js', './js/charts.js', './js/utils.js', './js/insights.js', './js/ai.js', './js/extras.js', './js/views-more.js', './js/work.js', './js/fx.js', './js/rates.js',
  './icons/app.svg', './icons/icon-192.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Firebase SDK с gstatic — неизменяемые версии, кэшируем навсегда
  if (url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) {
    event.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }

  if (url.origin !== self.location.origin) return; // база Firebase и прочее — напрямую

  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000));
  event.respondWith(
    Promise.race([fetch(req), timeout]).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || (req.mode === 'navigate' ? caches.match('./index.html') : Response.error()))),
  );
});
