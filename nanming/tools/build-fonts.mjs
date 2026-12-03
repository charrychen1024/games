/* 南明 · 字体子集：node tools/build-fonts.mjs [--force]（npm run build 之前自动执行）
 * 扫描 src/ 中会显示的文字，用 subset-font（harfbuzz 子集化）从完整字体切出 woff2：
 *   正文 Noto Serif SC 500：收全部文字；粗体由浏览器在此基础上合成（两种字重放不进 800KB，见规格 C 开发决定）
 *   书法 Ma Shan Zheng：只收短串（印章、名号、标题、战报大字）里的字，缺字回退到正文字体
 * 产物入库：src/assets/fonts/*.woff2、charset*.txt、fonts.json；完整字体在 assets/fonts/src/（不入库，缺了自动从 npm 取）。
 * 字表没变时直接跳过；源字体取不到而字表变了时报错退出，免得发布缺字的子集。 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { collectChars, cmapOf, BRUSH_MAX_HAN } from './font-chars.mjs';
import { fetchFonts, missingSources, SRC_DIR } from './fetch-fonts.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'src', 'assets', 'fonts');
const PUB = path.join(ROOT, 'public', 'fonts');
export const BUDGET = 800 * 1000; // 按十进制 KB 算，从严

/** 产物：文件名、源字体、字表 */
const FACES = [
  { out: 'noto-serif-sc-500.woff2', src: 'NotoSerifSC-Medium.ttf', set: 'text', charset: 'charset.txt' },
  { out: 'ma-shan-zheng.woff2', src: 'MaShanZheng-Regular.ttf', set: 'brush', charset: 'charset-brush.txt' },
];
const OPTS = { targetFormat: 'woff2', noHinting: true };

export async function buildFonts({ force = false, quiet = false } = {}) {
  const log = (...a) => quiet || console.log(...a);
  const chars = collectChars(ROOT);
  const key = crypto.createHash('sha1').update(JSON.stringify([chars, FACES, OPTS, BRUSH_MAX_HAN, 1])).digest('hex').slice(0, 12);
  const manifest = path.join(OUT, 'fonts.json');
  const prev = fs.existsSync(manifest) ? JSON.parse(fs.readFileSync(manifest, 'utf8')) : null;
  if (!force && prev?.key === key && FACES.every(f => fs.existsSync(path.join(OUT, f.out)))) { log('字体子集已是最新（' + key + '）'); return prev; }

  if (missingSources().length) {
    try { fetchFonts({ quiet }); }
    catch (e) { throw new Error('取不到完整字体，无法重新生成子集（字表已变）。请联网后重试，或手动放入 ' + SRC_DIR + '\n' + (e?.message ?? e)); }
  }
  const subset = require('subset-font');
  const fontverter = require('fontverter');
  fs.mkdirSync(OUT, { recursive: true });
  const sizes = {}, cut = {};
  let used = 0;
  for (const f of FACES) {
    const src = fs.readFileSync(path.join(SRC_DIR, f.src));
    const have = cmapOf(src);
    // 源字体也没有的字（罕见符号）不写进字表，测试会据此报出缺字
    const want = f.set === 'text' ? [...chars.text] : chars.brushRank;
    const lack = want.filter(c => !have.has(c.codePointAt(0)));
    if (lack.length) log(`  ${f.src} 缺 ${lack.length} 字：${lack.join('')}`);
    let pick = want.filter(c => have.has(c.codePointAt(0)));
    const sorted = () => [...pick].sort((a, b) => a.codePointAt(0) - b.codePointAt(0)).join('');
    let woff2 = await subset(src, sorted(), OPTS);
    if (f.set === 'brush') {
      // 书法字按优先次序装进剩余体积；一两字短串里的字（brushCore）不舍
      const core = new Set(chars.brushCore), floor = pick.filter(c => core.has(c)).length;
      while (used + woff2.length > BUDGET && pick.length > floor) {
        const n = Math.max(floor, Math.min(pick.length - 1, Math.floor(pick.length * (BUDGET - used) / woff2.length * 0.99)));
        pick = pick.slice(0, n);
        woff2 = await subset(src, sorted(), OPTS);
      }
      cut[f.out] = want.length - lack.length - pick.length;
      if (cut[f.out]) log(`  书法字超出体积，舍去优先次序最末的 ${cut[f.out]} 字（回退正文字体）`);
    }
    const text = sorted();
    // 回读产物核对：子集里真有这些字
    const got = cmapOf(await fontverter.convert(woff2, 'sfnt'));
    const miss = [...text].filter(c => !got.has(c.codePointAt(0)));
    if (miss.length) throw new Error(`${f.out} 子集缺字：${miss.join('')}`);
    fs.writeFileSync(path.join(OUT, f.out), woff2);
    fs.writeFileSync(path.join(OUT, f.charset), text + '\n');
    sizes[f.out] = woff2.length; used += woff2.length;
    log(`  ${f.out}  ${[...text].length} 字  ${(woff2.length / 1000).toFixed(0)}KB`);
  }
  const total = Object.values(sizes).reduce((a, b) => a + b, 0);
  log(`字体合计 ${(total / 1000).toFixed(0)}KB（上限 ${BUDGET / 1000}KB）`);
  if (total > BUDGET) throw new Error('字体超出体积上限');
  // OFL 要求再分发时附带许可证：随产物发布到 fonts/
  fs.mkdirSync(PUB, { recursive: true });
  for (const n of ['OFL-NotoSerifSC.txt', 'OFL-MaShanZheng.txt']) fs.copyFileSync(path.join(SRC_DIR, n), path.join(PUB, n));
  const m = { key, sizes, total, cut };
  fs.writeFileSync(manifest, JSON.stringify(m, null, 1) + '\n');
  return m;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  buildFonts({ force: process.argv.includes('--force') }).catch(e => { console.error(String(e?.message ?? e)); process.exit(1); });
}
