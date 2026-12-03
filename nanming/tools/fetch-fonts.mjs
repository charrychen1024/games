/* 南明 · 取字体源文件：node tools/fetch-fonts.mjs
 * 完整字体（OFL 授权）只用于构建子集，放在 assets/fonts/src/，不入库。
 * 来源是 npm 上的 @expo-google-fonts 系列：它原样收录 Google Fonts 发布的静态 TTF（与 github.com/google/fonts 同源），
 * 并附 OFL 许可证。npm 源在国内有镜像，比 GitHub 更容易连通。网络不通时，可手动把同名文件放进该目录。 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SRC_DIR = path.join(ROOT, 'assets', 'fonts', 'src');
const NOTO = '@expo-google-fonts/noto-serif-sc@0.4.4', BRUSH = '@expo-google-fonts/ma-shan-zheng@0.4.3';
/** 目标文件名 → [npm 包, 包内路径] */
export const SOURCES = {
  'NotoSerifSC-Medium.ttf': [NOTO, 'package/500Medium/NotoSerifSC_500Medium.ttf'],
  'OFL-NotoSerifSC.txt': [NOTO, 'package/LICENSE_FONT'],
  'MaShanZheng-Regular.ttf': [BRUSH, 'package/400Regular/MaShanZheng_400Regular.ttf'],
  'OFL-MaShanZheng.txt': [BRUSH, 'package/LICENSE_FONT'],
};

export const missingSources = () => Object.keys(SOURCES).filter(n => !fs.existsSync(path.join(SRC_DIR, n)));

export function fetchFonts({ quiet = false } = {}) {
  const need = missingSources();
  if (!need.length) return;
  fs.mkdirSync(SRC_DIR, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nm-fonts-'));
  try {
    for (const pkg of new Set(need.map(n => SOURCES[n][0]))) {
      if (!quiet) console.log('下载 ' + pkg + ' …');
      const tgz = execFileSync('npm', ['pack', pkg, '--silent', '--pack-destination', tmp], { encoding: 'utf8' }).trim().split('\n').pop();
      const files = need.filter(n => SOURCES[n][0] === pkg);
      execFileSync('tar', ['-xzf', path.join(tmp, tgz), '-C', tmp, ...files.map(n => SOURCES[n][1])]);
      for (const n of files) fs.copyFileSync(path.join(tmp, SOURCES[n][1]), path.join(SRC_DIR, n));
      fs.rmSync(path.join(tmp, 'package'), { recursive: true, force: true });
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) fetchFonts();
