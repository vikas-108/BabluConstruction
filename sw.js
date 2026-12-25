const CACHE_NAME = "buildskil-shell-v2";

const SHELL_ASSETS = [
  "./",
  "./index.html",
  "./landing.html",
  "./login.html",
  "./manifest.webmanifest",
  "./favicon.png",
  "./images/icon-192.png",
  "./images/icon-512.png",
  "./images/apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(
        SHELL_ASSETS.map((url) =>
          cache.add(new URL(url, self.registration.scope).toString()).catch(() => null)
        )
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);

  // Never intercept cross-origin requests (e.g. api.buildskil.com, CDNs)
  if (url.origin !== self.location.origin) {
    return;
  }

  // Network-first so users always get fresh HTML/JS/CSS when online,
  // with cache fallback for offline support and PWA installability.
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok && response.type === "basic") {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(request, copy).catch(() => null);
          });
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) {
          return cached;
        }
        if (request.mode === "navigate") {
          return caches.match(
            new URL("./index.html", self.registration.scope).toString()
          );
        }
        return Response.error();
      })
  );
});
