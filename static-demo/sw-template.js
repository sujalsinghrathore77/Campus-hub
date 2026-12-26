// The builder replaces the version and asset list with this release's exact contents.
const scope = self.registration.scope;
const prefix = "campusevent-offline:" + scope + "|";
const cacheName = prefix + BUILD_VERSION;
self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      await cache.addAll(
        BUILD_FILES.map(
          (file) => new Request(new URL(file, scope), { cache: "reload" }),
        ),
      );
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith(prefix) && name !== cacheName)
          await caches.delete(name);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || !event.request.url.startsWith(scope))
    return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName);
      if (event.request.mode === "navigate") {
        const shell = await cache.match(new URL("index.html", scope), { ignoreVary: true });
        if (!shell) return fetch(event.request);
        // Pages redirects /index.html to /. A navigation needs a non-redirected response.
        return shell.redirected
          ? new Response(shell.body, { headers: shell.headers })
          : shell;
      }
      return (
        (await cache.match(event.request, {
          ignoreSearch: true,
          ignoreVary: true,
        })) || fetch(event.request)
      );
    })(),
  );
});
