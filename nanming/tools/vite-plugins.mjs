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
  const extra = pub.filter(f => f === 'manifest.webmanifest' || /^icons\/.+\.png$/.test(f));
  const files = [...new Set([...bundleFiles.filter(f => !f.endsWith('.map') && f !== 'index.html' && f !== 'sw.js'), ...extra])].sort();
  return ['./', ...files];
}

export function fillServiceWorker(src, list, indexHtml) {
  const version = crypto.createHash('sha1').update(list.join('\n') + '\n' + indexHtml).digest('hex').slice(0, 10);
  return src.replace("'__NM_VERSION__'", JSON.stringify(version)).replace('self.__NM_PRECACHE || []', JSON.stringify(list));
}

export function serviceWorker() {
  let outDir = 'dist';
  return {
    name: 'nm-service-worker', apply: 'build',
    configResolved(c) { outDir = path.resolve(c.root, c.build.outDir); },
    writeBundle(_opts, bundle) {
      const sw = path.join(outDir, 'sw.js');
      if (!fs.existsSync(sw)) return;
      const list = precacheList(outDir, Object.keys(bundle));
      const html = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
      fs.writeFileSync(sw, fillServiceWorker(fs.readFileSync(sw, 'utf8'), list, html));
    },
  };
}
