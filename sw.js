// 缓存应用外壳，让主屏幕版本在断网时也能启动。
const VERSION = "14";
const CACHE_NAME = `xiaozhangben-v${VERSION}`;
const APP_FILES = ["./", "./index.html", `./styles.css?v=${VERSION}`, `./app.js?v=${VERSION}`, "./manifest.webmanifest", "./icon.svg", "./icon-192.png", "./icon-512.png", "./apple-touch-icon.png"];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(APP_FILES.map((url) => new Request(url, { cache: "reload" })));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith("xiaozhangben-v") && name !== CACHE_NAME).map((name) => caches.delete(name)));
    await self.clients.claim();
    for (const client of await self.clients.matchAll({ type: "window" })) {
      client.postMessage({ type: "ledger-version", version: VERSION });
    }
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/remind/")) return;
  const home = request.mode === "navigate" && (url.pathname === "/" || url.pathname === "/index.html");
  // 所有启动链接（含旧的 ?v= 参数）共用同一份最新首页，离线也按同一个键读取。
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const key = home ? "./" : request;
    try {
      const response = home ? await fetch("./", { cache: "no-store" }) : await fetch(request);
      if (response.ok) await cache.put(key, response.clone()).catch(() => {});
      else if (home) return (await cache.match(key)) || response;
      return response;
    } catch {
      return (await cache.match(key)) || Response.error();
    }
  })());
});
