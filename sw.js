// Service worker mínimo: permite "instalar" o site como app. Sempre busca a versão
// mais nova na internet; o cache só é usado se estiver sem conexão.
var CACHE = "pjf-editor-v1";
var ARQUIVOS = ["./", "index.html", "estilo.css", "app.js", "config.js", "icone.svg"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ARQUIVOS); }));
  self.skipWaiting();
});
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(function (r) {
    var copia = r.clone();
    caches.open(CACHE).then(function (c) { c.put(e.request, copia); });
    return r;
  }).catch(function () { return caches.match(e.request); }));
});
