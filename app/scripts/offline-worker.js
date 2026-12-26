// The site build inserts the exact list and integrity digest of each static app file.
// Do not cache arbitrary fetches, user files, /guide pages, URLs from links or USB reports.
const { revision, version, assets, bytes } = /* BUILD */ null;
const scope = self.registration.scope;
const prefix = 'vkb-unleashed/static/' + encodeURIComponent(scope) + '/';
const name = prefix + revision;
const index = scope + 'index.html';
const urls = new Map(assets.map(([path, integrity]) => [new URL(path, scope).href, integrity]));

async function save() {
  const exists = await caches.has(name);
  const cache = await caches.open(name);
  try {
    // A bulk insert commits only after every response succeeds. A deployment in
    // progress or a stale index must not replace the last complete version.
    await cache.addAll([...urls].map(([url, integrity]) =>
      new Request(url, { cache: 'reload', mode: 'same-origin', redirect: 'error', integrity })));
  } catch (error) {
    if (!exists) await caches.delete(name);
    throw error;
  }
}

self.addEventListener('install', event => event.waitUntil(save()));

// Keep the old worker in charge until its tabs close. In particular, never
// reload a controller workspace during an update or a firmware operation.
self.addEventListener('activate', event => event.waitUntil((async () => {
  const names = await caches.keys();
  await Promise.all(names.filter(n => n.startsWith(prefix) && n !== name).map(n => caches.delete(n)));
  await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
  const r = event.request;
  if (r.method !== 'GET' || r.headers.has('range')) return;
  let key = r.url;
  if (r.mode === 'navigate') {
    const page = new URL(r.url);
    page.search = ''; page.hash = '';
    if (page.href === scope || page.href === index) key = index;
  }
  if (!urls.has(key)) return;
  event.respondWith(caches.match(key, { cacheName: name })
    .catch(() => undefined).then(found => found ?? fetch(r)));
});

self.addEventListener('message', event => {
  const port = event.ports[0];
  if (!port || !['status', 'repair'].includes(event.data)) return;
  event.waitUntil((async () => {
    if (event.data === 'repair') await save();
    const keys = await caches.has(name) ? await (await caches.open(name)).keys() : [];
    const present = new Set(keys.map(request => request.url));
    port.postMessage({ version, revision, bytes, files: urls.size, ready: [...urls.keys()].every(key => present.has(key)) });
  })().catch(() => port.postMessage({ error: true })));
});
