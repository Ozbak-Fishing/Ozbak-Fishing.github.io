'use strict';
/* Ozbak service worker v6: network-first for the app shell + bundled data
   so updates propagate on the next visit, with cache fallback for offline
   use. (Live data itself comes from Supabase at runtime, not from this
   cache.) Photos hosted on Supabase Storage are cached on first view
   (separate photo cache, kept across shell versions) so galleries remain
   fully visible offline. Bump CACHE whenever the shell changes materially. */
const CACHE = 'ozbak-v246';
const PHOTOS = 'ozbak-photos';
const SHELL = ['./', './index.html', './style.css', './app.js', './data.json', './ozbak-logo.png', './mystery-fish.png', './manifest.json', './qr-site.svg', './regions-map.svg', './inat-logo.png', './trophies/bass-gold.png', './trophies/carp-gold.png', './trophies/catfish-gold.png', './trophies/cod-gold.png', './trophies/crown-gold.png', './trophies/contour-vermont.png', './trophies/contour-quebec.png', './trophies/contour-maine.png', './trophies/droplet-bronze.png', './trophies/droplet-gold.png', './trophies/droplet-silver.png', './trophies/eel-gold.png', './trophies/fishplus-bronze.png', './trophies/fishplus-gold.png', './trophies/fishplus-silver.png', './trophies/fleurlis-gold.png', './trophies/goby-gold.png', './trophies/herring-gold.png', './trophies/lumpfish-gold.png', './trophies/mappin-gold.png', './trophies/mepps-bass.png', './trophies/mepps-catfish.png', './trophies/mepps-perch.png', './trophies/medal-bronze.png', './trophies/medal-gold.png', './trophies/medal-silver.png', './trophies/minnow-gold.png', './trophies/perch-gold.png', './trophies/pike-gold.png', './trophies/ray-gold.png', './trophies/seasons-gold.png', './trophies/shark-gold.png', './trophies/singlefish-gold.png', './trophies/star-gold.png', './trophies/sturgeon-gold.png', './trophies/sunfish-gold.png', './trophies/threefish-bronze.png', './trophies/threefish-gold.png', './trophies/threefish-silver.png', './trophies/trophy-gold.png', './trophies/trout-gold.png', './trophies/twofish-bronze.png', './trophies/twofish-gold.png', './trophies/twofish-silver.png', './trophies/wave-bronze.png', './trophies/wave-gold.png', './trophies/wave-silver.png'];
const PHOTO_HOST = 'dapfearinbupdsuglrcs.supabase.co';
const PHOTO_PATH = '/storage/v1/object/public/';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== PHOTOS).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  const sameOrigin = url.origin === self.location.origin;
  if (!sameOrigin) {
    // Photos (Supabase Storage, public): cache-first — once a photo has been
    // seen online, it stays available offline. New uploads get new file
    // names, so a cached photo never goes stale.
    if (url.hostname === PHOTO_HOST && url.pathname.startsWith(PHOTO_PATH)) {
      e.respondWith(
        caches.open(PHOTOS).then((cache) => cache.match(e.request).then((hit) => {
          if (hit) return hit;
          return fetch(e.request).then((res) => {
            if (res && res.ok) { const copy = res.clone(); cache.put(e.request, copy).catch(() => {}); }
            return res;
          }).catch(() => new Response('', { status: 504 }));
        }))
      );
    }
    return; // other remote requests: browser handles them
  }
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res && res.ok) { const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {}); }
      if (false) caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || caches.match('./index.html')))
  );
});
