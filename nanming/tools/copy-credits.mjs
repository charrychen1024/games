/* 素材署名随发布包走（2026-12-05 UI 专项审查 P1-6）：只部署 dist/ 时玩家也要看得到 CC BY 署名与数据致谢。
 * public/ 下的文件由 vite 原样拷入 dist/，并进 Service Worker 预取清单，离线可读。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(ROOT, 'assets', 'CREDITS.md');
const out = path.join(ROOT, 'public', 'CREDITS.md');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.copyFileSync(src, out);
console.log('CREDITS.md → public/（随 dist 发布）');
