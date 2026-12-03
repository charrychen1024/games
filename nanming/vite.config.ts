import { defineConfig } from 'vite';
// @ts-ignore 构建插件是纯 JS
import { stripDevEntry, serviceWorker } from './tools/vite-plugins.mjs';

export default defineConfig({
  base: './',
  plugins: [stripDevEntry(), serviceWorker()],
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  test: { include: ['tests/**/*.test.ts'] },
} as any);
