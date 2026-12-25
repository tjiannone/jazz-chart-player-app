// The app's service worker: it keeps the app on the device so that it opens with no connection
// (from a phone's Home Screen, say). The build fills in the two placeholders (see vite.config.ts).
const VERSION = "__VERSION__";
/** The page and everything built for it. */
const SHELL = __SHELL__;
const SHELL_CACHE = `shell-${VERSION}`;
/** Recorded instruments, kept as each is first fetched (the piano and bass at once, the others when chosen). */
const SAMPLES_CACHE = "samples-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith("shell-") && n !== SHELL_CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  // Only this app's own files are its business.
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    // The page itself: the newest when there is a connection, the kept copy when there is none.
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(SHELL_CACHE).then((cache) => cache.put("./", copy));
          }
          return response;
        })
        .catch(() =>
          caches
            .open(SHELL_CACHE)
            .then((cache) => cache.match("./").then((hit) => hit ?? cache.match("./index.html")))
            .then((hit) => hit ?? Response.error()),
        ),
    );
    return;
  }

  // Everything else is named for its contents or never changes: the kept copy first, the network otherwise.
  const samples = url.pathname.includes("/samples/");
  event.respondWith(
    // (Whatever the host says a file varies by: these files are the same for everyone.)
    caches.match(request, { ignoreSearch: true, ignoreVary: true }).then(
      (hit) =>
        hit ??
        fetch(request).then((response) => {
          if (response.status === 200) {
            const copy = response.clone();
            void caches.open(samples ? SAMPLES_CACHE : SHELL_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        }),
    ),
  );
});
