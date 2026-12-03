/* 布局档位（规格 A3）：layoutOf 的四档边界、外壳形态、CSS 变量与 viewport */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { layoutOf, TIERS } from '../src/ui/layout/tier';
import { formOf, FORMS, PANEL_EL, type PanelId } from '../src/ui/layout/shell';

const root = path.join(__dirname, '..');
const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');

describe('A3-1 布局档位', () => {
  it('A3-1 wide：宽 ≥ 1380', () => {
    expect(layoutOf(1380, 800, false)).toBe('wide');
    expect(layoutOf(1920, 1080, false)).toBe('wide');
    expect(layoutOf(1440, 900, false)).toBe('wide');
  });
  it('A3-1 desk：1100 ≤ 宽 < 1380', () => {
    expect(layoutOf(1379, 800, false)).toBe('desk');
    expect(layoutOf(1100, 700, false)).toBe('desk');
    expect(layoutOf(1280, 720, false)).toBe('desk');
  });
  it('A3-1 tablet：短边 ≥ 600，且宽 < 1100 或主要输入为触屏', () => {
    expect(layoutOf(1099, 800, false)).toBe('tablet');
    expect(layoutOf(768, 1024, false)).toBe('tablet');      // iPad 竖屏
    expect(layoutOf(1024, 768, true)).toBe('tablet');       // iPad 横屏
    expect(layoutOf(1366, 1024, true)).toBe('tablet');      // iPad Pro 横屏
    expect(layoutOf(1920, 1080, true)).toBe('tablet');      // 触屏一体机
    expect(layoutOf(600, 600, false)).toBe('tablet');
  });
  it('A3-1 phone：短边 < 600（横竖皆然）', () => {
    expect(layoutOf(390, 844, true)).toBe('phone');
    expect(layoutOf(844, 390, true)).toBe('phone');
    expect(layoutOf(1400, 599, false)).toBe('phone');
    expect(layoutOf(599, 1000, false)).toBe('phone');
  });
  it('A3-1 旋转：同一设备横竖切换，档位随短边与宽度变化', () => {
    expect(layoutOf(834, 1194, true)).toBe('tablet');
    expect(layoutOf(1194, 834, true)).toBe('tablet');
    expect(layoutOf(1180, 820, false)).toBe('desk');
    expect(layoutOf(820, 1180, false)).toBe('tablet');
  });
});

describe('A3-3 外壳', () => {
  it('A3-3 本期各档位各面板一律为侧栏；未实现的形态退回侧栏', () => {
    for (const t of TIERS) for (const p of Object.keys(PANEL_EL) as PanelId[]) expect(formOf(p, t)).toBe('side');
    expect(Object.keys(FORMS)).toEqual(['side']);
  });
});

describe('A3-2、A3-4、A3-5 样式与视口', () => {
  const css = fs.readdirSync(path.join(root, 'src/ui/styles')).map(f => read('src/ui/styles/' + f)).join('\n');
  it('A3-2 面板宽度、点按区域、字号、间距是 CSS 变量，wide 的数值保持原样', () => {
    const rootBlock = css.match(/:root\s*\{[^}]*\}/)![0];
    for (const [v, val] of [['--panel-w', '360px'], ['--report-w', '380px'], ['--armybar-w', '214px'], ['--hit', '42px'], ['--fs-body', '14px'], ['--gap', '8px']]) expect(rootBlock).toContain(`${v}: ${val}`);
    expect(css).toMatch(/#panel \{[^}]*width: var\(--panel-w\)/);
    expect(css).toMatch(/#report \{[^}]*width: var\(--report-w\)/);
    expect(css).toMatch(/#armybar \{[^}]*width: var\(--armybar-w\)/);
    expect(css).toMatch(/\.ibtn \{[^}]*width: var\(--hit\); height: var\(--hit\)/);
  });
  it('A3-2 desk（≤ 1380）的数值保持原样：面板 330、按钮 38', () => {
    const desk = css.match(/@media \(max-width: 1380px\) \{\s*:root \{[^}]*\}/)?.[0] ?? '';
    expect(desk).toContain('--panel-w: 330px');
    expect(desk).toContain('--report-w: 330px');
    expect(desk).toContain('--hit: 38px');
  });
  it('A3-4 viewport-fit=cover，安全区变量，视口高度用 dvh', () => {
    expect(read('index.html')).toMatch(/name="viewport" content="[^"]*viewport-fit=cover/);
    expect(css).toContain('env(safe-area-inset-top');
    expect(css).toContain('100dvh');
  });
  it('A3-5 页面禁止自身的双指缩放、双击放大，但 viewport 不写 user-scalable=no（不妨碍无障碍放大）', () => {
    expect(css).toMatch(/html[^{]*\{[^}]*touch-action: pan-x pan-y/);
    expect(read('index.html')).not.toMatch(/user-scalable\s*=\s*no|maximum-scale/);
  });
});
