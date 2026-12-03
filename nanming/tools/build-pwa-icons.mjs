/* 南明 · 主屏幕图标：node tools/build-pwa-icons.mjs
 * 延续网页图标的样式（朱红底、米色“明”字），用自带的书法字体在浏览器里画出 PNG，写入 public/icons/。
 * any：圆角方块；maskable：满底、字在安全区（中心 80%）内，供安卓自适应图标裁切；apple：满底方块（iOS 自己加圆角）。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pw from './pw.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public', 'icons');
const font = fs.readFileSync(path.join(ROOT, 'src', 'assets', 'fonts', 'ma-shan-zheng.woff2')).toString('base64');
const ICONS = [
  { file: 'icon-192.png', size: 192, round: true, glyph: 0.66 },
  { file: 'icon-512.png', size: 512, round: true, glyph: 0.66 },
  { file: 'icon-maskable-512.png', size: 512, round: false, glyph: 0.5 },
  { file: 'icon-180.png', size: 180, round: false, glyph: 0.62 },
];

fs.mkdirSync(OUT, { recursive: true });
const browser = await pw.chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const ic of ICONS) {
  const s = ic.size;
  await page.setViewportSize({ width: s, height: s });
  await page.setContent(`<style>
    @font-face { font-family: B; src: url(data:font/woff2;base64,${font}) format('woff2'); }
    html, body { margin: 0; background: transparent; }
    .i { width: ${s}px; height: ${s}px; border-radius: ${ic.round ? s * 0.19 : 0}px; display: grid; place-items: center;
      background: radial-gradient(circle at 35% 30%, #d8443a, #c8352a 55%, #9e2419); box-shadow: inset 0 0 0 ${s * 0.03}px rgba(255, 220, 160, 0.35); }
    .g { font: ${s * ic.glyph}px/1 B; color: #fff3d9; transform: translateY(${s * 0.02}px); text-shadow: 0 ${s * 0.015}px ${s * 0.03}px rgba(60, 10, 0, 0.5); }
  </style><div class="i"><span class="g">明</span></div>`);
  await page.evaluate(() => document.fonts.ready);
  await page.locator('.i').screenshot({ path: path.join(OUT, ic.file), omitBackground: true });
  console.log('写入 public/icons/' + ic.file);
}
await browser.close();
