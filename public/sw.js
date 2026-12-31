/* NEXUS Life OS Service Worker (v1)
 * - 仅缓存同源静态资源，绝不缓存任何外部 AI 模型 API 请求
 * - 离线可用 + 后台静默更新静态资源
 * - 本地通知采用纯白单色 badge-96.png，点击可精准跳转至对应 Hash 路由
 */
const CACHE = 'nexus-life-os-v28';
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest?v=9',
  './icons/favicon-64.png?v=6',
  './icons/icon-192.png?v=6',
  './icons/badge-96.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL).catch(() => undefined))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(new Request(req, { cache: 'no-cache' }))
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put('./index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('./index.html').then((hit) => hit || Response.error())),
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((hit) => {
      const network = fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => hit || Response.error());
      return hit || network;
    }),
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'nexus-notify') {
    const title = data.title || 'Roseonly💐 提醒';
    const body = data.body || '打开工作台，推进今天的重点任务吧。';
    const route = data.route || './#/plan';
    event.waitUntil(
      self.registration.showNotification(title, {
        body,
        icon: './icons/icon-192.png',
        badge: './icons/badge-96.png',
        tag: data.tag || 'nexus-reminder',
        data: { url: route },
        lang: 'zh-CN',
      }),
    );
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const relUrl = (event.notification.data && event.notification.data.url) || './';
  const targetUrl = new URL(relUrl, self.registration.scope).href;

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if ('focus' in client) {
          await client.focus();
          client.postMessage({ type: 'nexus-navigate', hash: new URL(targetUrl).hash });
          return;
        }
      }
      await self.clients.openWindow(targetUrl);
    })(),
  );
});
