// Service worker: офлайн-работа приложения.
// Файлы приложения — «сначала сеть, при ошибке кэш» (чтобы обновления приходили сразу),
// библиотеки Firebase с CDN — «сначала кэш».

const VERSION = 'v3.27.0';
const CACHE = `budget-${VERSION}`;
const APP_SHELL = [
  './', './index.html', './manifest.json', './css/app.css',
  './js/main.js', './js/store.js', './js/sync.js', './js/ui.js', './js/views.js', './js/forms.js', './js/charts.js', './js/utils.js', './js/insights.js', './js/ai.js', './js/extras.js', './js/views-more.js', './js/work.js', './js/fx.js', './js/rates.js', './js/wishes.js', './js/gestures.js', './js/recap.js', './js/shop.js', './js/house.js', './js/house-views.js', './js/groceries.js', './js/pantry.js', './js/pantry-views.js',
  './js/form-kit.js', './js/forms-money.js', './js/forms-settings.js', './js/plan.js', './js/plan-views.js', './js/categorize.js', './js/importer.js', './js/import-view.js', './js/voice.js', './js/db.js', './js/backup.js', './js/notify.js',
  './js/view-kit.js', './js/views-home.js', './js/views-money.js', './js/views-analytics.js', './js/views-settings.js', './js/debts.js', './js/path.js', './js/path-views.js', './js/forms-debts.js', './js/flow.js', './js/income.js', './js/income-views.js', './js/tools-views.js',
  './icons/app.svg', './icons/icon-192.png',
];

self.addEventListener('install', (event) => {
  // cache: 'reload' — берём свежие файлы с сервера, а не из кэша браузера (GitHub Pages разрешает ему хранить их 10 минут)
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(APP_SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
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
    // no-cache: браузер обязательно сверяется с сервером, поэтому обновление видно сразу, а не через 10 минут
    Promise.race([fetch(req, { cache: 'no-cache' }), timeout]).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || (req.mode === 'navigate' ? caches.match('./index.html') : Response.error()))),
  );
});
