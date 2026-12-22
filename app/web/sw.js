/* ===== SERVICE WORKER ВЕБ-ВЕРСИИ «ПРОГНОЗА НА ДЕНЬ» =====

   Чтобы приложение с экрана «Домой» открывалось и без сети, как APK:
   при установке кладёт в кэш все файлы версии, дальше отдаёт их из кэша.
   Расчёт и так идёт в телефоне — сеть нужна только статистике
   и объявлениям (/api/…), их воркер не трогает.

   Имя кэша и список файлов подставляет app/build.sh (CHANNEL=web).
   Новая версия на сервере — новый sw.js — новый кэш целиком: экран дня,
   движок и WebAssembly всегда из одной сборки, а не вперемешку. Старые
   кэши удаляются при активации. Страница (index.html) просит новый
   воркер встать сразу и перезагружается, пока человек ничего не вводит. */

const CACHE = '__SW_CACHE__';
const FILES = __SW_FILES__;

self.addEventListener('install', e => {
  // cache: 'reload' — мимо HTTP-кэша браузера, иначе в новую версию
  // может попасть файл старой
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('astrolab-day-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('message', e => { if (e.data === 'skip-waiting') self.skipWaiting(); });

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // свои файлы — из кэша; API, сайт и всё чужое — как обычно, мимо воркера
  if (url.origin !== location.origin || !url.pathname.startsWith(new URL('./', self.registration.scope).pathname)) return;
  if (url.pathname.includes('/api/')) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // ?embed=1 у колеса, ?az=… у неба — файл тот же
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try { return await fetch(req); }
    catch (err) {
      // без сети навигация на незнакомый адрес — экран дня
      if (req.mode === 'navigate') { const home = await cache.match('./'); if (home) return home; }
      throw err;
    }
  })());
});
