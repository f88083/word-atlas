const CACHE_PREFIX = "atlas-v2";
const SHELL = `${CACHE_PREFIX}-shell`;
const MEDIA = `${CACHE_PREFIX}-media`;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => /^atlas-v\d+-(shell|media)$/.test(key) && !key.startsWith(CACHE_PREFIX + "-"))
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

async function trim(cache, max) {
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(key);
}

async function networkFirst(request, isPage) {
  const cache = await caches.open(SHELL);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone()).catch(() => undefined);
    return response;
  } catch {
    return await cache.match(request) ||
      (isPage && await cache.match(self.registration.scope)) ||
      new Response(null, { status: 503 });
  }
}

async function cachedFirst(request, isMedia) {
  const cache = await caches.open(isMedia ? MEDIA : SHELL);
  const range = request.headers.get("range");
  const key = new Request(request.url);
  let response = await cache.match(key);
  if (!response) {
    try {
      response = await fetch(range ? key : request);
      if (response.ok && response.type === "basic") {
        await cache.put(key, response.clone()).catch(() => undefined);
        if (isMedia) await trim(cache, 1500).catch(() => undefined);
      }
    } catch {
      return new Response(null, { status: 503 });
    }
  }
  if (!range || response.status !== 200) return response;
  const match = /^bytes=(\d+)-(\d*)$/.exec(range);
  if (!match) return fetch(request);
  const file = await response.arrayBuffer();
  const start = Number(match[1]);
  const end = Math.min(match[2] ? Number(match[2]) : file.byteLength - 1, file.byteLength - 1);
  if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${file.byteLength}` } });
  return new Response(file.slice(start, end + 1), {
    status: 206,
    headers: {
      "Content-Type": response.headers.get("Content-Type") || "audio/mpeg",
      "Content-Range": `bytes ${start}-${end}/${file.byteLength}`,
      "Content-Length": String(end - start + 1),
      "Accept-Ranges": "bytes",
    },
  });
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/local/")) return;
  const isPage = request.mode === "navigate";
  const isCatalogOrIndex = /\/atlas\/(?:[a-z0-9-]+\/)?(?:catalog|index)\.json$/.test(url.pathname);
  const isMedia = /\/atlas\/(?:img|thumb|audio)\//.test(url.pathname);
  if (request.headers.has("range") && !isMedia) return;
  event.respondWith(isPage || isCatalogOrIndex ? networkFirst(request, isPage) : cachedFirst(request, isMedia));
});
