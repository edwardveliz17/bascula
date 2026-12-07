// Service worker de Báscula Ganadera: permite abrir la app sin internet.
// Los DATOS los maneja Firebase (caché local + sincronización); este archivo guarda la APP.
const CACHE = "bascula-app-v3";
const AVISOS = "avisos-v1";   // avisos programados que guarda la app
const LOCALES = ["./", "./index.html", "./manifest.json", "./icono-192.png", "./icono-512.png"];
const FB = "https://www.gstatic.com/firebasejs/10.12.2/";
const FIREBASE = [FB + "firebase-app.js", FB + "firebase-auth.js", FB + "firebase-firestore.js"];

self.addEventListener("install", e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(LOCALES);
    // Las librerías de Firebase se guardan una por una (si alguna falla, no detiene la instalación)
    await Promise.allSettled(FIREBASE.map(u => fetch(u, { mode: "cors" }).then(r => r.ok && c.put(u, r))));
    self.skipWaiting();
  })());
});

self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE && !k.startsWith("avisos")) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET") return;
  // Nunca interceptar la base de datos ni el login de Firebase
  if (/googleapis\.com|firebaseio\.com|identitytoolkit|securetoken/.test(url.hostname)) return;

  // La app (HTML): primero internet para tener siempre la última versión; sin señal, la guardada
  if (req.mode === "navigate" || (url.origin === location.origin && url.pathname.endsWith(".html"))) {
    e.respondWith((async () => {
      try {
        const r = await fetch(req, { cache: "no-store" });
        if (r.ok) (await caches.open(CACHE)).put("./index.html", r.clone());
        return r;
      } catch (_) {
        return (await caches.match("./index.html")) || (await caches.match("./")) || Response.error();
      }
    })());
    return;
  }

  // Librerías de Firebase, íconos y demás: primero lo guardado; si no está, se descarga y se guarda
  if (url.origin === location.origin || url.hostname === "www.gstatic.com") {
    e.respondWith((async () => {
      const g = await caches.match(req);
      if (g) return g;
      try {
        const r = await fetch(req);
        if (r.ok) (await caches.open(CACHE)).put(req, r.clone());
        return r;
      } catch (_) { return Response.error(); }
    })());
  }
});


// ===== Avisos en el teléfono =====
// La app guarda la lista de avisos (dosis, vacunas, partos). Cuando Chrome despierta
// la app en segundo plano (sincronización periódica), se muestran los que ya tocan.
async function mostrarAvisosPendientes() {
  const c = await caches.open(AVISOS);
  const r = await c.match("./avisos.json"); if (!r) return;
  const { lista = [] } = await r.json();
  const rv = await c.match("./avisos-mostrados.json"), vistos = rv ? await rv.json() : {};
  const ahora = Date.now(); let cambio = false;
  for (const a of lista) {
    if (a.t > ahora || a.t < ahora - 12 * 3600000 || vistos[a.k]) continue;
    await self.registration.showNotification(a.titulo, { body: a.cuerpo, tag: a.k, icon: "icono-192.png", badge: "icono-192.png", data: { url: "./" } });
    vistos[a.k] = ahora; cambio = true;
  }
  if (cambio) await c.put("./avisos-mostrados.json", new Response(JSON.stringify(vistos), { headers: { "Content-Type": "application/json" } }));
}
self.addEventListener("periodicsync", e => { if (e.tag === "avisos") e.waitUntil(mostrarAvisosPendientes().catch(() => {})); });

self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil((async () => {
    const vs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (vs.length) return vs[0].focus();
    return self.clients.openWindow("./");
  })());
});
