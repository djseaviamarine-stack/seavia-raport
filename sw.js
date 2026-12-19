// Service worker: aplikacja działa bez internetu, a gdy jest sieć – pobiera najnowszą wersję.
// Kolejka: raporty zapisane bez zasięgu (IndexedDB "seavia-photos", klucze "q:…") wysyła w tle (Android) albo przy otwarciu aplikacji.
const CACHE = "np-raport-v116";
const FILES = ["./", "./index.html", "./manager.html", "./manifest.json", "./manager.json", "./photos.html", "./photos.json", "./icon-192.png", "./icon-512.png", "./icon-maskable-512.png", "./apple-touch-icon.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => Promise.all(FILES.map(f => c.add(f).catch(() => null)))).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k.indexOf("seavia-map") !== 0).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req, { cache: "no-store" }).then(res => { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); return res; })
      .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match("./index.html")))
  );
});
function idb() { return new Promise((res, rej) => { const rq = indexedDB.open("seavia-photos", 1); rq.onupgradeneeded = () => rq.result.createObjectStore("p"); rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); }); }
function req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
async function flushOutbox() {
  const db = await idb();
  const keys = (await req(db.transaction("p").objectStore("p").getAllKeys())).filter(k => String(k).indexOf("q:") === 0).sort();
  let sent = 0;
  for (const k of keys) {
    const it = await req(db.transaction("p").objectStore("p").get(k));
    if (!it) continue;
    const r = await fetch(it.u, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(it.body), redirect: "follow" });
    const j = await r.json();
    if (!j || !j.ok) break;              // np. zły PIN – zostaw w kolejce, aplikacja poprosi o logowanie
    await req(db.transaction("p", "readwrite").objectStore("p").delete(k));
    sent++;
  }
  const cl = await self.clients.matchAll({ includeUncontrolled: true });
  cl.forEach(c => c.postMessage({ type: "outbox", sent }));
}
self.addEventListener("sync", e => { if (e.tag === "outbox") e.waitUntil(flushOutbox()); });
