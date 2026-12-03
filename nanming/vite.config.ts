import { defineConfig } from 'vite';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
// @ts-ignore 构建插件是纯 JS
import { stripDevEntry, serviceWorker } from './tools/vite-plugins.mjs';

// 版本号与构建提交号（规格 C6-4）；旧站迁移公告的新网址（规格 C2-6，构建参数 NM_MOVED_TO）
const pkg = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
let commit = 'dev';
try { commit = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || 'dev'; } catch { /* 不在仓库里 */ }

export default defineConfig({
  base: './',
  plugins: [stripDevEntry(), serviceWorker()],
  define: {
    __NM_VERSION__: JSON.stringify(pkg.version),
    __NM_COMMIT__: JSON.stringify(commit),
    __NM_BUILT__: JSON.stringify(new Date().toISOString().slice(0, 10)),
    __NM_MOVED_TO__: JSON.stringify(process.env.NM_MOVED_TO ?? ''),
  },
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  test: { include: ['tests/**/*.test.ts'] },
} as any);
