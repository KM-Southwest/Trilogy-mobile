const CACHE_NAME = "trilogy-android-mvp-v17";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./crypto.js",
  "./supabase.js",
  "./sync.js",
  "./catatan_pro.js",
  "./rebound_web.js",
  "./planer_pro.js",
  "./walk_web.js",
  "./keuangan_pro.js",
  "./rise_web.js",
  "./polish.js",
  "./v11_pro.js",
  "./app.js",
  "./manifest.json",
  "./icon.svg",
  "./icon-192.png",
  "./icon-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Selalu network-only untuk endpoint Supabase API
  if (url.hostname.endsWith(".supabase.co")) return;

  // Network-first agar update GitHub Pages langsung tampil saat refresh, tetap offline-capable
  event.respondWith(
    fetch(req)
      .then((resp) => {
        if (resp && resp.status === 200 && url.origin === self.location.origin) {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return resp;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match("./index.html")))
  );
});
