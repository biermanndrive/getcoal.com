// coal Hub – Service Worker
// Seiten und App-Dateien: erst Netz, bei fehlender Verbindung aus dem Speicher.
// Schriften, Symbole und Bibliotheken: aus dem Speicher (ändern sich selten).
// Anfragen an Supabase werden nie zwischengespeichert.
const CACHE = "coal-hub-v0.6.1";
const SHELL = ["./", "index.html", "css/app.css", "js/app.js", "js/core.js", "js/data.js", "js/todos.js", "js/projects.js", "js/notes.js", "js/calendar.js", "js/habits.js", "js/cal-util.js", "js/config.js", "js/modules.js", "js/icons.js", "js/logo.js",
  "vendor/supabase.js", "vendor/fonts/outfit-latin-wght-normal.woff2", "vendor/fonts/outfit-latin-ext-wght-normal.woff2", "vendor/fonts/geist-mono-latin-wght-normal.woff2", "vendor/fonts/geist-mono-latin-ext-wght-normal.woff2", "brand/coal-mark.svg",
  "manifest.webmanifest", "icons/icon-192.png", "icons/apple-touch-icon.png"];

self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  const stable = url.pathname.includes("/vendor/") || url.pathname.includes("/icons/");
  if (stable) {
    e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request).then((res) => { const cp = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, cp)); return res; })));
  } else {
    e.respondWith(fetch(e.request).then((res) => { const cp = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, cp)); return res; }).catch(() => caches.match(e.request)));
  }
});
