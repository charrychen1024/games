/* 南明 · Service Worker（规格 C3-4）
 * 构建后由 tools/vite-plugins.mjs 填入本版资源清单与版本号；开发服务器下不注册。
 * 带哈希的资源（assets/）：先查缓存，安装时整批预取，断网也能玩。
 * 入口页：先走网络，取不到再用缓存——在线时总能拿到新版入口，新版资源随之按需取。
 * 新版 sw.js 装好后停在“等待”，不抢正在玩的页面；页面发来 SKIP_WAITING（玩家点“刷新”）才接管。 */
const VERSION = "56d28c34be";
const PRECACHE = ["./","CREDITS.md","assets/audio-Djk4Hra4.js","assets/battle--Be5hw4y.js","assets/battle-CXfewe5w.js","assets/calendar-DfbMIWJi.js","assets/economy-D77CR5Ka.js","assets/edition-Cd9Lv5KX.js","assets/geo-land-B0MwpYIN.json","assets/index-ChPOJyPu.js","assets/index-U2qBD1Rp.css","assets/lazyDialogs-WKk9s6iy.js","assets/ma-shan-zheng-C-3rnASu.woff2","assets/ma-shan-zheng-ext-DbF-_Boi.woff2","assets/military-eU3alsPq.js","assets/newsArt-DdlY1Q0o.js","assets/noto-serif-sc-500-DfAE-SkP.woff2","assets/people-qnJ20Hyk.js","assets/persist-DTloDGFO.js","assets/portrait-CUSLlwtk.js","assets/prologue-B5BKaVzA.js","assets/prologue-city-DWebvH3j.webp","assets/prologue-siege-F1hX9986.webp","assets/prologue-throne-B9uyEYXb.webp","assets/relief-BSAbC6sP.webp","assets/resolve-CYxLtmfK.js","assets/rolldown-runtime-XKyaHtl9.js","assets/scene-BGzIs347.js","assets/settings-BBR_fHCE.js","assets/state-60Ehmg5M.js","assets/turn-CYMD3ZyL.js","icons/icon-180.png","icons/icon-192.png","icons/icon-512.png","icons/icon-maskable-512.png","manifest.webmanifest"];
const CACHE = 'nanming-' + VERSION;

self.addEventListener('install', e => {
  // 逐个取、坏了跳过：addAll 是「一个失败整批作废」，清单里少一个文件就整站没有离线能力
  // （2026-12-06 代码审查 M10）。入口页与主脚本必须成功，其余尽力而为。
  e.waitUntil(caches.open(CACHE).then(async c => {
    const must = new Set(['./', ...PRECACHE.filter(f => /^assets\/index-.*\.js$/.test(f))]);
    const results = await Promise.allSettled(PRECACHE.map(async f => {
      const res = await fetch(f, { cache: 'reload' });   // 绕开 HTTP 缓存，免得存进旧入口页
      if (!res.ok) throw new Error(f + ' ' + res.status);
      await c.put(f, res.clone());
    }));
    const bad = results.map((r, i) => r.status === 'rejected' ? PRECACHE[i] : null).filter(Boolean);
    if (bad.some(f => must.has(f))) throw new Error('关键资源预取失败：' + bad.join(', '));
    if (bad.length) console.warn('[sw] 跳过预取', bad);
  }));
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
      // 只有真正的入口页才存成 './'：同域的 CREDITS.md 等文件也是导航，缓存进去会让离线打开变成一份纯文本（2026-12-05 复核）；
      // 它们按各自的网址单独缓存，离线点开署名才拿得到文本而不是游戏首页（2026-12-06 复核 P1-6）
      if (res.ok) {
        const copy = res.clone();
        const entry = /text\/html/i.test(res.headers.get('content-type') || '');
        caches.open(CACHE).then(c => c.put(entry ? './' : req, copy));
      }
      return res;
    }).catch(async () => (await caches.match(req, { ignoreSearch: true, cacheName: CACHE })) || caches.match('./', { cacheName: CACHE })));
    return;
  }
  // 其余资源：缓存优先；带哈希的新资源取到后补进缓存
  e.respondWith(caches.match(req, { ignoreSearch: !isAsset(url) }).then(hit => hit || fetch(req).then(res => {
    if (res.ok && isAsset(url)) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return res;
  })));
});
