// PFMT offline shell. The page, its icons and its pinned libraries are cached,
// so the app opens with no connection: it shows this device's copy of the
// book, and anything added offline waits in the outbox until the connection
// returns. Supabase requests are never cached: data comes from the server or
// the outbox.
//
// The page: the network gets a short head start, so a new version is used as
// soon as the site is reachable; if it hasn't answered by then (a weak or
// stalled signal) or can't be reached, the stored copy opens instead, and the
// network's answer still refreshes it for next time. The page is stored under
// one fixed key and looked up by exactly that key, so offline always opens the
// newest copy. Requests with a query string (the app's new-version check,
// index.html?fresh=…) go to the network only and are never stored: storing
// each one piled up a 0.9 MB copy per check, and offline opened the oldest.
//
// v2: renaming the cache makes `activate` delete v1 and its pile of copies.
// That clears this worker's Cache Storage only; a service worker can't reach
// localStorage, where the book and its outbox live.
const CACHE = 'pfmt-shell-v2';
const PAGE = './index.html';
const SHELL = [PAGE, './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];
const PINNED = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.118.0/dist/umd/supabase.min.js';
// How long the network has to answer a page request before the stored copy opens.
const PAGE_WAIT_MS = 1500;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

// Only this app's own old caches go. Cache Storage belongs to the whole web
// address (yapseng98.github.io), which other apps share: deleting every other
// name wiped their offline copies, such as the Planner's (Planner-M4).
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('pfmt-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const keep = (req, res) => {
  if (res && (res.ok || res.type === 'opaque')) {
    const copy = res.clone();
    caches.open(CACHE).then(c => c.put(req, copy));
  }
  return res;
};

// The app's own page: the scope root, index.html or its byte-identical twin
// (with any query, so shortcuts' ?add=… count). The site serves other pages
// too (the guides, test/, backup/); stored under the app's key, one of them
// would open offline in place of the app, so they go to the network only.
function isAppPage(url) {
  const scope = new URL(self.registration.scope);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return false;
  const rest = url.pathname.slice(scope.pathname.length);
  return rest === '' || rest === 'index.html' || rest === 'daily-money-tracker-app.html';
}

// Opening the app.
function openPage(e) {
  const pageKey = new URL(PAGE, self.registration.scope).href;
  const net = fetch(e.request).then(res => {
    if (res && res.ok) {
      const copy = res.clone();
      return caches.open(CACHE).then(c => c.put(pageKey, copy)).then(() => res, () => res);
    }
    return res;
  });
  // The worker stays up until the network has answered and the copy is stored,
  // even when the stored page was shown first.
  e.waitUntil(net.catch(() => {}));
  const late = new Promise(r => setTimeout(() => r('late'), PAGE_WAIT_MS));
  return Promise.race([net.catch(() => null), late]).then(r => {
    if (r && r !== 'late') return r;
    return caches.match(pageKey).then(hit => hit || net);
  });
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname.endsWith('supabase.co')) return;
  // A pinned library version and the fonts never change: cache first.
  if (req.url === PINNED || url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => keep(req, res))));
    return;
  }
  if (url.origin !== location.origin) return;
  if (req.mode === 'navigate') {
    if (isAppPage(url)) e.respondWith(openPage(e));
    return;
  }
  // Network only, never stored: the new-version check and anything else asked
  // for with a query string.
  if (url.search) return;
  e.respondWith(fetch(req).then(res => keep(req, res)).catch(() =>
    caches.match(req).then(hit => hit || Response.error())));
});
