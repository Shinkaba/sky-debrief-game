// オフラインで遊べるようにする service worker。
//   入れたとき：ゲームに要るファイルをまとめて保存する（音声は聞いたときに保存）
//   読むとき：保存したものをすぐ返し、裏で新しいものを取ってきて差し替える（次に開いたとき新しくなる）
// ファイルを足したり名前を変えたりしたら、VERSION を上げる
const VERSION = "v6";
const CACHE = "sky-debrief-" + VERSION;
const CORE = [
  "./", "index.html", "debrief.html", "style.css", "manifest.webmanifest",
  "game.js", "lang/en.js", "lang/en-data.js", "input.js", "hud.js", "mapdraw.js", "result.js", "music.js", "worldmap.js", "world3d.js", "missions.js", "rules.js", "awacs.js", "main.js",
  "vendor/three/three.min.js", "vendor/three/CopyShader.js", "vendor/three/LuminosityHighPassShader.js", "vendor/three/EffectComposer.js",
  "vendor/three/RenderPass.js", "vendor/three/ShaderPass.js", "vendor/three/UnrealBloomPass.js",
  "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-180.png",
];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("sky-debrief-") && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET" || req.headers.has("range")) return; // 音声の途中から読む要求はそのまま通す
  const url = new URL(req.url);
  const same = url.origin === location.origin, font = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (!same && !font) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(req, { ignoreSearch: same }); // ?test= などの確認用の URL も同じファイル
    const net = fetch(req).then(res => { if (res.ok || res.type === "opaque") c.put(req, res.clone()); return res; }).catch(() => hit || Response.error());
    return hit || net;
  }));
});
