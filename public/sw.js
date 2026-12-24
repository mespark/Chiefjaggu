// ChiefJaggu service worker — offline app shell (like an installed app).
// First visit must be online; after that the site opens offline.
// The AI model itself is cached separately by lib/model.js (Cache Storage).
const VERSION = "chiefjaggu-v5";
const SHELL = VERSION + "-shell";
const RUNTIME = VERSION + "-runtime";
const PRECACHE = ["/", "/location", "/icon.svg", "/manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith("chiefjaggu-") && k !== SHELL && k !== RUNTIME)
          .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Page navigation: network first, fall back to cached shell offline.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(SHELL).then((c) => c.put(url.pathname, copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match(url.pathname, { ignoreSearch: true })
          .then((hit) => hit || caches.match("/", { ignoreSearch: true })))
    );
    return;
  }

  // Same-origin assets (JS/CSS chunks, icon, manifest): cache first.
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(req, { ignoreSearch: false }).then((hit) => {
        const network = fetch(req)
          .then((res) => {
            if (res && res.status === 200) {
              const copy = res.clone();
              caches.open(RUNTIME).then((c) => c.put(req, copy)).catch(() => {});
            }
            return res;
          })
          .catch(() => hit);
        return hit || network;
      })
    );
    return;
  }

  // ONNX runtime WASM from jsDelivr: cache first so checks work offline
  // after the first online check. (Model bytes are cached by the app.)
  if (url.hostname === "cdn.jsdelivr.net") {
    event.respondWith(
      caches.match(req).then((hit) => {
        if (hit) return hit;
        return fetch(req).then((res) => {
          if (res && (res.status === 200 || res.type === "opaque")) {
            const copy = res.clone();
            caches.open(RUNTIME).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        });
      })
    );
  }
  // Everything else (e.g. Hugging Face model download): network only,
  // the app manages that cache itself.
});
