// Lanaria Studio service worker: lets the app open and show your saved
// designs without a connection.
//
//   Pages        network first; the last good copy if offline
//   App files    /assets/* are versioned by name, so kept once fetched
//   Fonts        served from the copy here, refreshed in the background
//   Your data    designs and library reads: network first, last copy offline
//   Everything else (sign-in, saving, image generation) always goes to the
//   network untouched.
//
// Saved data is per device and is cleared when you sign out.

const VERSION = "v1";
const SHELL = `lanaria-shell-${VERSION}`;
const ASSETS = `lanaria-assets-${VERSION}`;
const DATA = `lanaria-data-${VERSION}`;
const PRECACHE = ["/", "/account", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png"];
const NAV_TIMEOUT_MS = 5000;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL).then((cache) =>
      Promise.all(
        PRECACHE.map((url) =>
          fetch(url, { credentials: "include" })
            .then((res) => (res.ok ? cache.put(url, res) : undefined))
            .catch(() => undefined),
        ),
      ),
    ),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("lanaria-") && ![SHELL, ASSETS, DATA].includes(k))
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "clear-data") event.waitUntil(caches.delete(DATA));
});

function timeout(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms));
}

async function networkFirst(request, cacheName, key, wait) {
  const cache = await caches.open(cacheName);
  try {
    const res = await (wait ? Promise.race([fetch(request), timeout(wait)]) : fetch(request));
    if (res.ok) cache.put(key ?? request, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(key ?? request, { ignoreVary: true });
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request, { ignoreVary: true });
  const fresh = fetch(request)
    .then((res) => {
      if (res.ok || res.type === "opaque") cache.put(request, res.clone());
      return res;
    })
    .catch(() => hit);
  return hit ?? fresh;
}

const OFFLINE_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Lanaria Studio</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
background:#F3EEE0;color:#3B4F35;font-family:Georgia,serif;text-align:center;padding:24px}</style>
</head><body><div><h1>Lanaria Studio</h1><p>You're offline, and this page hasn't been opened on
this device before. Reconnect, then try again.</p></div></body></html>`;

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    if (request.mode === "navigate") {
      const key = url.origin + url.pathname; // one copy per page, whatever the query
      event.respondWith(
        networkFirst(request, SHELL, key, NAV_TIMEOUT_MS).catch(async () => {
          const shell = await caches.open(SHELL);
          return (
            (await shell.match("/")) ??
            new Response(OFFLINE_PAGE, { headers: { "Content-Type": "text/html; charset=utf-8" } })
          );
        }),
      );
      return;
    }
    if (url.pathname.startsWith("/assets/")) {
      event.respondWith(cacheFirst(request, ASSETS));
      return;
    }
    if (/\.(png|webmanifest|svg|ico|woff2?)$/.test(url.pathname)) {
      event.respondWith(staleWhileRevalidate(request, ASSETS));
    }
    return;
  }

  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    event.respondWith(staleWhileRevalidate(request, ASSETS));
    return;
  }

  if (url.hostname.endsWith(".supabase.co")) {
    if (url.pathname.startsWith("/rest/v1/")) {
      event.respondWith(networkFirst(request, DATA));
      return;
    }
    if (url.pathname.startsWith("/storage/v1/object/public/")) {
      event.respondWith(staleWhileRevalidate(request, DATA));
    }
  }
});
