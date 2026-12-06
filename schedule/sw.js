// 程式：先抓網路（有更新就拿到），沒網路用快取；字型與圖：快取優先
const VERSION = "2026-12-06-d"; // 與 js/app.js 的 APP_VERSION 同步；字型檔有改要換 ASSET 名稱
const CORE = "nw-sched-core-" + VERSION, ASSET = "nw-sched-asset-v1";
const SHELL = ["./", "index.html", "style.css", "js/render.js", "js/app.js", "manifest.webmanifest", "icons/icon-180.png", "icons/icon-192.png",
  "fonts/licenses/README.txt",
  ...["en-gaegu", "zh-jason1", "zh-huninn", "num-comme"].map(f => `fonts/${f}.woff2`)];
const isAsset = url => /\.(woff2|png)$/.test(url);
self.addEventListener("install", e => e.waitUntil((async () => {
  for (const u of SHELL) {
    const cache = await caches.open(isAsset(u) ? ASSET : CORE);
    if (isAsset(u) && await cache.match(u)) continue; // 字型已經有了就不重抓
    await cache.add(new Request(u, { cache: "reload" }));
  }
  await self.skipWaiting();
})()));
self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("nw-sched-") && k !== CORE && k !== ASSET) await caches.delete(k);
  await self.clients.claim();
  for (const c of await self.clients.matchAll()) c.postMessage({ v: VERSION }); // 讓頁面比對版本
})()));
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || !url.href.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(isAsset(url.pathname) ? ASSET : CORE);
    const hit = () => cache.match(req, { ignoreSearch: true });
    if (isAsset(url.pathname)) { const c = await hit(); if (c) return c; }
    try {
      const res = await fetch(req, isAsset(url.pathname) ? {} : { cache: "no-cache" });
      if (res.ok) await cache.put(req, res.clone());
      return res;
    } catch (err) {
      const c = await hit(); if (c) return c;
      throw err;
    }
  })());
});
