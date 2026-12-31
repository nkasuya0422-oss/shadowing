// Network first so updates show up right away; the cache is only for offline use.
const CACHE = "shadowing-v35";
const FILES = ["./", "index.html", "app.js", "kana.js", "coach.js", "material.js", "gen.js", "gen-hard.js", "versant.js", "versant.json", "manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  // "no-cache" revalidates with GitHub Pages every time, so a new version shows up on the next open
  e.respondWith(fetch(e.request, {cache: "no-cache"}).then(res => {
    if (res.ok){ const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request)));
});
