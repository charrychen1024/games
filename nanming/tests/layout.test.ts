/* 布局档位（规格 A3）：layoutOf 的四档边界、外壳形态、CSS 变量与 viewport */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { layoutOf, askRotate, rotateMode } from '../src/ui/layout/tier';
import { formOf, FORMS, PANEL_EL, swipeCloses, drawersToClose, overlaysToClose, mapShare, type PanelId } from '../src/ui/layout/shell';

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
  it('A3-3 wide、desk 各面板一律为侧栏；未实现的形态退回侧栏', () => {
    for (const t of ['wide', 'desk'] as const) for (const p of Object.keys(PANEL_EL) as PanelId[]) expect(formOf(p, t)).toBe('side');
    expect(Object.keys(FORMS).sort()).toEqual(['drawer', 'full', 'side']);
    expect(formOf('dock', 'phone')).toBe('side');
  });
  it('D1-2 tablet：城池面板为右侧抽屉，军情为左侧抽屉，政令台与军队栏不变', () => {
    expect(formOf('city', 'tablet')).toBe('drawer');
    expect(formOf('report', 'tablet')).toBe('drawer');
    expect(formOf('dock', 'tablet')).toBe('side');
    expect(formOf('armybar', 'tablet')).toBe('side');
  });
  it('D1-2 向抽屉所靠的一边横滑 ≥ 60px 收起，上下滚动不算', () => {
    expect(swipeCloses('right', 80, 10)).toBe(true);
    expect(swipeCloses('right', -80, 0)).toBe(false);
    expect(swipeCloses('left', -90, 20)).toBe(true);
    expect(swipeCloses('right', 50, 0)).toBe(false);
    expect(swipeCloses('right', 80, 70)).toBe(false);
  });
  it('D1-3 宽 < 1200 时左右抽屉互斥；宽屏或非平板不收', () => {
    expect(drawersToClose('report', ['city', 'report'], 'tablet', 1024)).toEqual(['city']);
    expect(drawersToClose('city', ['city', 'report'], 'tablet', 1180)).toEqual(['report']);
    expect(drawersToClose('city', ['city', 'report', 'dock'], 'tablet', 1366)).toEqual([]);
    expect(drawersToClose('city', ['city', 'report'], 'desk', 1100)).toEqual([]);
  });
});

describe('E1 手机外壳', () => {
  it('E2-2 E2-4 E2-5 phone：城池面板为右侧抽屉，军情为全屏，军队栏为左侧抽屉', () => {
    expect(formOf('city', 'phone')).toBe('drawer');
    expect(formOf('report', 'phone')).toBe('full');
    expect(formOf('armybar', 'phone')).toBe('drawer');
  });
  it('E1-1 phone：打开一个抽屉或弹层，其余一概收起；其他档位不收', () => {
    expect(overlaysToClose('city', ['city', 'armybar', 'menu'], 'phone')).toEqual(['armybar', 'menu']);
    expect(overlaysToClose('report', ['city', 'report'], 'phone')).toEqual(['city']);
    expect(overlaysToClose('menu', ['menu'], 'phone')).toEqual([]);
    expect(overlaysToClose('city', ['city', 'armybar', 'menu'], 'tablet')).toEqual([]);
    expect(overlaysToClose('city', ['city', 'menu'], 'wide')).toEqual([]);
  });
  it('E1-1 地图可见宽度：去掉左右遮挡后的占比', () => {
    expect(mapShare(844, [[422, 844]])).toBeCloseTo(0.5);
    expect(mapShare(667, [[0, 60], [327, 667]])).toBeCloseTo(267 / 667);
    expect(mapShare(800, [])).toBe(1);
    expect(mapShare(800, [[100, 300], [200, 500]])).toBeCloseTo(0.5);   // 重叠的遮挡只算一次
  });
});

describe('E-V3 手机竖屏', () => {
  it('E-V3 手机竖拿：提示横过来，可以关掉竖着玩（2026-12-05 改）；横过来即恢复', () => {
    expect(rotateMode(390, 844, true, false)).toBe('ask');
    expect(rotateMode(390, 844, true, true)).toBe('');         // 关过就不再挡
    expect(rotateMode(844, 390, true, false)).toBe('');
    expect(rotateMode(768, 1024, true, false)).toBe('ask');    // 平板竖屏照旧可关
    expect(rotateMode(768, 1024, true, true)).toBe('');
    expect(rotateMode(1024, 768, true, false)).toBe('');
  });
});

describe('第二轮独立审查问题 3：电脑窄窗口不锁旋转', () => {
  it('520×900、pointer:fine 不出不可关闭遮罩，仍用可操作的 phone 窄窗口布局', () => {
    expect(rotateMode(520, 900, false, false)).toBe('');
    expect(layoutOf(520, 900, false)).toBe('phone');
    expect(rotateMode(520, 900, false, true)).toBe('');
  });
  it('只有真实触屏设备竖拿才提示；同尺寸鼠标窗口与横屏均不提示', () => {
    expect(rotateMode(390, 844, true, false)).toBe('ask');
    expect(rotateMode(390, 844, false, false)).toBe('');
    expect(rotateMode(844, 390, true, false)).toBe('');
  });
});

describe('D 平板竖屏', () => {
  it('D 触屏平板竖拿时提示横过来；关掉提示后按手机布局；鼠标窄窗口不提示', () => {
    expect(askRotate(768, 1024, true)).toBe(true);
    expect(askRotate(1024, 768, true)).toBe(false);
    expect(askRotate(768, 1024, false)).toBe(false);
    expect(askRotate(390, 844, true)).toBe(false);
    expect(layoutOf(768, 1024, true)).toBe('tablet');
    expect(layoutOf(768, 1024, true, true)).toBe('phone');
    expect(layoutOf(1024, 768, true, true)).toBe('tablet');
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
