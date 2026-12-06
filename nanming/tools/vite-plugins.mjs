/* 南明 · 构建插件（只在 vite build 生效）
 *  stripDevEntry：删去 index.html 里 <script data-dev-entry> 整段——部署包不带“跳转到 dist/”（规格 C5-1）
 *  serviceWorker：构建完成后把本版资源清单与版本号填进 dist/sw.js（规格 C3-4） */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DEV_ENTRY_RE = /[ \t]*<script data-dev-entry>[\s\S]*?<\/script>\s*\n?/;

export function stripDevEntry() {
  return {
    name: 'nm-strip-dev-entry', apply: 'build',
    transformIndexHtml: { order: 'post', handler: html => html.replace(DEV_ENTRY_RE, '') },
  };
}

/** 预取清单：入口页、构建产物（去掉 sourcemap）、public 下的清单与图标 */
export function precacheList(outDir, bundleFiles) {
  const pub = [];
  const walk = (d, rel = '') => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const r = rel + e.name; if (e.isDirectory()) walk(path.join(d, e.name), r + '/'); else pub.push(r); } };
  if (fs.existsSync(outDir)) walk(outDir);
  // 作者二维码也预取：离线打开「关于」时仍看得到（13KB，2026-12-06）
  const extra = pub.filter(f => f === 'manifest.webmanifest' || f === 'CREDITS.md' || f === 'author-qr.png' || /^icons\/.+\.png$/.test(f));
  const files = [...new Set([...bundleFiles.filter(f => !f.endsWith('.map') && f !== 'index.html' && f !== 'sw.js'), ...extra])].sort();
  return ['./', ...files];
}

export function fillServiceWorker(src, list, indexHtml) {
  const version = crypto.createHash('sha1').update(list.join('\n') + '\n' + indexHtml).digest('hex').slice(0, 10);
  return src.replace("'__NM_VERSION__'", JSON.stringify(version)).replace('self.__NM_PRECACHE || []', JSON.stringify(list));
}

/** 注册 Service Worker 的内联脚本（不进首屏 JS 包）。只在构建产物里注入，开发服务器不注册。
 * 已有控制者时新装好的 SW 才算“新版本”：记在 window.NM_SW.waiting 并派发 nm:sw-update 事件；
 * NM_SW.apply() 让新版接管并刷新。界面经 src/ui/pwa.ts 使用。 */
export const SW_REGISTER = `<script id="nm-sw">
(function () {
  var sw = navigator.serviceWorker, st = window.NM_SW = { waiting: null, apply: function () {
    var w = st.waiting; if (!w) return location.reload();
    var done = false, go = function () { if (!done) { done = true; location.reload(); } };
    sw.addEventListener('controllerchange', go); w.postMessage({ type: 'SKIP_WAITING' }); setTimeout(go, 3000);
  } };
  if (!sw || location.protocol === 'file:') return;
  var mark = function (w) { if (w && sw.controller && st.waiting !== w) { st.waiting = w; window.dispatchEvent(new Event('nm:sw-update')); } };
  var track = function (w) { if (!w) return; var c = function () { if (w.state === 'installed') mark(w); }; c(); w.addEventListener('statechange', c); };
  window.addEventListener('load', function () {
    sw.register('./sw.js', { scope: './' }).then(function (reg) {
      mark(reg.waiting); track(reg.installing);
      reg.addEventListener('updatefound', function () { track(reg.installing); });
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') reg.update().catch(function () {}); });
    }).catch(function () {});
  });
})();
</script>`;

export function serviceWorker() {
  let outDir = 'dist';
  return {
    name: 'nm-service-worker', apply: 'build',
    configResolved(c) { outDir = path.resolve(c.root, c.build.outDir); },
    transformIndexHtml: { order: 'post', handler: html => html.replace('</body>', SW_REGISTER + '\n</body>') },
    writeBundle(_opts, bundle) {
      const sw = path.join(outDir, 'sw.js');
      if (!fs.existsSync(sw)) return;
      const list = precacheList(outDir, Object.keys(bundle));
      const html = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
      fs.writeFileSync(sw, fillServiceWorker(fs.readFileSync(sw, 'utf8'), list, html));
    },
  };
}
