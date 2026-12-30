/**
 * Giữ sẵn cả ứng dụng để mở nhanh và luyện tập được khi không có mạng.
 * SHELL và VERSION do tools/build.js điền; đổi tệp nào là VERSION đổi theo.
 */
/* global SHELL, VERSION */
const CACHE = `phom-${VERSION}`;
/** Mạng chậm quá mức này thì mở bản đã lưu, lần sau sẽ có bản mới. */
const PATIENCE_MS = 2500;

addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'no-cache' }))))
      .then(() => skipWaiting()),
  );
});

addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      // Giữ lại bản liền trước, vì trang đang mở có thể còn cần tới luồng A05 của nó.
      .then((names) => names.filter((name) => name !== CACHE).slice(0, -1))
      .then((names) => Promise.all(names.map((name) => caches.delete(name))))
      .then(() => clients.claim()),
  );
});

/** Trang chính: lấy bản mới nhất nếu mạng kịp, không thì dùng bản đã lưu. */
async function openPage(request) {
  const saved = await (await caches.open(CACHE)).match('/');
  const fresh = fetch(request);
  if (!saved) return fresh;
  const patience = new Promise((resolve) => setTimeout(resolve, PATIENCE_MS, saved));
  return Promise.race([fresh.then((response) => (response.ok ? response : saved)).catch(() => saved), patience]);
}

addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') event.respondWith(openPage(request));
  else event.respondWith(caches.match(request).then((saved) => saved ?? fetch(request)));
});
