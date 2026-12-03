/* 南明 · Service Worker（规格 C3-4）
 * 构建后由 tools/vite-plugins.mjs 填入本版资源清单与版本号；开发服务器下不注册。
 * 带哈希的资源（assets/）：先查缓存，安装时整批预取，断网也能玩。
 * 入口页：先走网络，取不到再用缓存——在线时总能拿到新版入口，新版资源随之按需取。
 * 新版 sw.js 装好后停在“等待”，不抢正在玩的页面；页面发来 SKIP_WAITING（玩家点“刷新”）才接管。 */
const VERSION = "0af33818b5";
const PRECACHE = ["./","assets/audio-CAreII6U.js","assets/battle--Be5hw4y.js","assets/battle-BzOm9kZQ.js","assets/factions-CgCH1zVo.js","assets/geo-land-B0MwpYIN.json","assets/index-BHbuUMyt.css","assets/index-BrHHFQt5.js","assets/lazyDialogs-CWks3lfd.js","assets/ma-shan-zheng-CJ9Tbqyp.woff2","assets/military-CCoDgkqi.js","assets/newsArt-C1D1ki2Y.js","assets/noto-serif-sc-500-06Sc07ac.woff2","assets/people-Byxi5e0a.js","assets/persist-CpKCHNG_.js","assets/portrait-Bzd7gxNF.js","assets/relief-NE0OJHYO.png","assets/resolve-BOLfoHGZ.js","assets/rng-YrABaMeL.js","assets/rolldown-runtime-XKyaHtl9.js","assets/scene-B9_flqI-.js","assets/settings-B5A66eRv.js","assets/turn-BTIPbMuc.js","icons/icon-180.png","icons/icon-192.png","icons/icon-512.png","icons/icon-maskable-512.png","manifest.webmanifest"];
const CACHE = 'nanming-' + VERSION;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(PRECACHE)));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('nanming-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('message', e => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
  if (e.data && e.data.type === 'VERSION' && e.ports[0]) e.ports[0].postMessage(VERSION);
});

const isAsset = url => /\/assets\/[^/]+-[\w-]{6,}\.\w+$/.test(url.pathname);

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    // 入口页：网络优先；断网时用缓存的入口页（忽略查询串）
    e.respondWith(fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put('./', copy)); }
      return res;
    }).catch(() => caches.match('./', { cacheName: CACHE }).then(r => r || caches.match(req, { ignoreSearch: true }))));
    return;
  }
  // 其余资源：缓存优先；带哈希的新资源取到后补进缓存
  e.respondWith(caches.match(req, { ignoreSearch: !isAsset(url) }).then(hit => hit || fetch(req).then(res => {
    if (res.ok && isAsset(url)) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return res;
  })));
});
