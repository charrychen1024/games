import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
// @ts-ignore 构建脚本是纯 JS
import { collectChars, cmapOf } from '../tools/font-chars.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.join(__dirname, '..');
const FONTS = path.join(ROOT, 'src', 'assets', 'fonts');
const read = (f: string) => fs.readFileSync(path.join(FONTS, f), 'utf8').trim();
/** 必须由自带字体显示的字：汉字与中文标点（几何符号、表情交给系统字体） */
const mustHave = (s: string) => [...s].filter(c => /[\p{Script=Han}　-〿＀-￯“”‘’…—·]/u.test(c));
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);

describe('C1 字体自托管', () => {
  const chars = collectChars(ROOT) as { text: string; brush: string };

  it('C1-5 src/ 中会显示的全部汉字与中文标点都在正文子集字表内', () => {
    const set = new Set(read('charset.txt'));
    const miss = mustHave(chars.text).filter(c => !set.has(c));
    expect(miss.join(''), '缺字：请运行 node tools/build-fonts.mjs').toBe('');
  });

  it('C1-5 子集 woff2 的 cmap 确实收录字表中的每个字', async () => {
    const fontverter = require('fontverter');
    for (const [woff, cs] of [['noto-serif-sc-500.woff2', 'charset.txt'], ['ma-shan-zheng.woff2', 'charset-brush.txt']]) {
      const got = cmapOf(await fontverter.convert(fs.readFileSync(path.join(FONTS, woff)), 'sfnt')) as Set<number>;
      const miss = [...read(cs)].filter(c => !got.has(c.codePointAt(0)!));
      expect(miss.join(''), woff).toBe('');
    }
  });

  it('C1-3 书法字子集覆盖一两字短串（印章、名号）里的字与游戏名', () => {
    const set = new Set(read('charset-brush.txt'));
    const miss = mustHave((chars as any).brushCore.join('')).filter(c => !set.has(c));
    // 源字体本身没有的极少数生僻字允许缺（回退正文字体），但不能多
    expect(miss.length, miss.join('')).toBeLessThanOrEqual(5);
    for (const c of '南明甲申以后') expect(set.has(c), c).toBe(true);
  });

  it('C1-3 三四字短串（标题、战报大字）的字大部分在书法子集内', () => {
    const set = new Set(read('charset-brush.txt'));
    const han = mustHave(chars.brush);
    expect(han.filter(c => set.has(c)).length / han.length).toBeGreaterThan(0.75);
  });

  it('C-V1 字体 woff2 总量不超过 800KB', () => {
    const total = fs.readdirSync(FONTS).filter(f => f.endsWith('.woff2')).reduce((a, f) => a + fs.statSync(path.join(FONTS, f)).size, 0);
    expect(total).toBeGreaterThan(100 * 1024);
    expect(total).toBeLessThanOrEqual(800 * 1000);
  });

  it('C1-1 源码与入口页不再引用 Google 字体域名', () => {
    const files = walk(path.join(ROOT, 'src')).filter(f => /\.(ts|css|html)$/.test(f)).concat(path.join(ROOT, 'index.html'));
    for (const f of files) expect(fs.readFileSync(f, 'utf8'), f).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
  });

  it('C1-4 @font-face 用 woff2 与 font-display: swap，正文只声明 400–500 以便合成粗体', () => {
    const css = read('fonts.css').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css.match(/@font-face/g)?.length).toBe(2);
    expect(css.match(/font-display:\s*swap/g)?.length).toBe(2);
    expect(css).toMatch(/format\('woff2'\)/);
    expect(css).not.toMatch(/font-weight:\s*100 900/);
    expect(fs.readFileSync(path.join(ROOT, 'src', 'main.ts'), 'utf8')).toMatch(/assets\/fonts\/fonts\.css/);
  });

  it('C1-6 随产物附带 OFL 许可证，CREDITS 写明子集说明', () => {
    for (const f of ['OFL-NotoSerifSC.txt', 'OFL-MaShanZheng.txt']) expect(fs.readFileSync(path.join(ROOT, 'public', 'fonts', f), 'utf8')).toMatch(/SIL Open Font License/);
    const credits = fs.readFileSync(path.join(ROOT, 'assets', 'CREDITS.md'), 'utf8');
    expect(credits).toMatch(/子集/);
    expect(credits).toMatch(/OFL/);
  });
});
