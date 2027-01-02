const CACHE = 'lifting-tracker-v35';
const FILES = ['./','./index.html','./style.css','./data.js','./foods.json','./plan.js','./workspace.js','./app.js','./recipes.js','./photos.js','./sync.js','./ai.js','./firebase-config.js','./manifest.webmanifest','./icon-192.png','./icon-512.png'];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin || new URL(event.request.url).pathname.startsWith('/__/') || new URL(event.request.url).pathname.startsWith('/api/')) return;
  event.respondWith(fetch(event.request).then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(event.request, copy)); } return res; }).catch(() => caches.match(event.request)));
});
