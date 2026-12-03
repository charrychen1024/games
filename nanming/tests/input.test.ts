/* 输入层（规格 A2、验收 A-V5）：用合成的 pointer 事件序列验证手势识别 */
import { describe, it, expect } from 'vitest';
import { createGesture, inputKindOf, type PtrEv, type Intent, type PtrKind } from '../src/ui/input/gesture';

const D = (id: number, x: number, y: number, t: number, kind: PtrKind = 'touch', button = 0): PtrEv => ({ type: 'down', id, x, y, t, kind, button });
const M = (id: number, x: number, y: number, t: number, kind: PtrKind = 'touch'): PtrEv => ({ type: 'move', id, x, y, t, kind });
const U = (id: number, x: number, y: number, t: number, kind: PtrKind = 'touch', button = 0): PtrEv => ({ type: 'up', id, x, y, t, kind, button });
const run = (evs: PtrEv[], opts?: Parameters<typeof createGesture>[0]) => { const g = createGesture(opts); return evs.flatMap(e => g.feed(e)); };
const types = (xs: Intent[]) => xs.map(x => x.type);
const sum = (xs: Intent[], k: 'dx' | 'dy') => xs.reduce((n, x) => n + (x.type === 'pan' ? x[k] : 0), 0);

describe('A-V5 手势识别', () => {
  it('A2-2 单指点按为 tap，不出平移', () => {
    const out = run([D(1, 100, 100, 0), M(1, 103, 102, 40), U(1, 103, 102, 90)]);
    expect(types(out)).toEqual(['press', 'tap']);
    expect(out[1]).toMatchObject({ x: 103, y: 102, kind: 'touch' });
  });

  it('A2-2 单指拖动为平移，位移累计等于手指位移，松开出 panEnd 不出 tap', () => {
    const out = run([D(1, 100, 100, 0), M(1, 105, 100, 16), M(1, 130, 120, 32), M(1, 160, 150, 48), U(1, 160, 150, 60)]);
    expect(types(out)).not.toContain('tap');
    expect(sum(out, 'dx')).toBe(60);
    expect(sum(out, 'dy')).toBe(50);
    expect(out.at(-1)).toMatchObject({ type: 'panEnd', x0: 100, y0: 100, x: 160, y: 150 });
  });

  it('A2-2 点按与拖动的区分：触屏 8px 以内仍是点按，超过即平移；鼠标沿用 4px', () => {
    expect(types(run([D(1, 0, 0, 0), M(1, 7, 0, 20), U(1, 7, 0, 40)]))).toContain('tap');
    expect(types(run([D(1, 0, 0, 0), M(1, 9, 0, 20), U(1, 9, 0, 40)]))).not.toContain('tap');
    const mouse = run([D(1, 0, 0, 0, 'mouse'), M(1, 5, 0, 20, 'mouse'), U(1, 5, 0, 40, 'mouse')]);
    expect(types(mouse)).toContain('pan');
    expect(types(mouse)).not.toContain('tap');
  });

  it('A2-2 双指捏合为缩放，中心为两指中点', () => {
    const out = run([D(1, 100, 200, 0), D(2, 300, 200, 10), M(1, 50, 200, 30), M(2, 350, 200, 40)]);
    const z = out.filter(x => x.type === 'zoom');
    expect(z.length).toBe(2);
    const k = z.reduce((n, x) => n * (x.type === 'zoom' ? x.k : 1), 1);
    expect(k).toBeCloseTo(300 / 200, 6);   // 两指距离 200 → 300
    const last = z.at(-1)!;
    expect(last).toMatchObject({ cx: 200, cy: 200 });
    expect(types(out)).not.toContain('tap');
  });

  it('A2-2 双指同向拖动为平移，捏合后松开不出 tap', () => {
    const g = createGesture();
    const out = [D(1, 100, 100, 0), D(2, 200, 100, 5), M(1, 100, 150, 20), M(2, 200, 150, 25), U(1, 100, 150, 40), U(2, 200, 150, 45)].flatMap(e => g.feed(e));
    expect(sum(out, 'dy')).toBe(50);
    expect(sum(out, 'dx')).toBe(0);
    expect(types(out)).not.toContain('tap');
    expect(out.filter(x => x.type === 'zoom').every(x => x.type === 'zoom' && Math.abs(x.k - 1) < 0.2)).toBe(true);
  });

  it('A2-2 双指松开一指后，剩下一指接着平移且不跳动', () => {
    const g = createGesture();
    const out = [D(1, 100, 100, 0), D(2, 200, 100, 5), U(2, 200, 100, 30), M(1, 120, 100, 50), U(1, 120, 100, 60)].flatMap(e => g.feed(e));
    expect(sum(out, 'dx')).toBe(20);
    expect(types(out)).not.toContain('tap');
  });

  it('A2-2 长按：按住 ≥ 450ms 且移动 < 8px 出 longPress，之后松开不再出 tap', () => {
    const g = createGesture();
    expect(g.feed(D(1, 50, 50, 1000)).map(x => x.type)).toEqual(['press']);
    expect(g.due).toBe(1450);
    expect(g.tick(1449)).toEqual([]);
    g.feed(M(1, 55, 53, 1200));
    expect(g.tick(1450)).toMatchObject([{ type: 'longPress', x: 55, y: 53 }]);
    expect(types(g.feed(U(1, 55, 53, 1600)))).toEqual([]);
  });

  it('A2-2 长按阈值：449ms 松开仍是点按；移动 ≥ 8px 后不出长按', () => {
    expect(types(run([D(1, 0, 0, 0), U(1, 0, 0, 449)]))).toEqual(['press', 'tap']);
    const g = createGesture();
    g.feed(D(1, 0, 0, 0)); g.feed(M(1, 9, 0, 100));
    expect(g.tick(600)).toEqual([]);
    expect(types(g.feed(U(1, 9, 0, 700)))).toEqual(['panEnd']);
  });

  it('A2-2 定时器迟到时，以下一个事件的时刻补判长按', () => {
    expect(types(run([D(1, 0, 0, 0), U(1, 0, 0, 800)]))).toEqual(['press', 'longPress']);
  });

  it('A2-1 鼠标默认不出长按（电脑网页行为不变），按住不动仍出悬停', () => {
    const out = run([D(1, 0, 0, 0, 'mouse'), M(1, 1, 1, 300, 'mouse'), U(1, 1, 1, 2000, 'mouse')]);
    expect(types(out)).toEqual(['press', 'hover', 'tap']);
  });

  it('A2-1 鼠标悬停、移出、右键分别为 hover、hoverEnd、secondary；触屏没有这三样', () => {
    const g = createGesture();
    expect(g.feed(M(1, 10, 20, 0, 'mouse'))).toEqual([{ type: 'hover', x: 10, y: 20 }]);
    expect(g.feed({ type: 'leave', kind: 'mouse' })).toEqual([{ type: 'hoverEnd' }]);
    expect(g.feed({ type: 'context', x: 5, y: 6, kind: 'mouse' })).toEqual([{ type: 'secondary', x: 5, y: 6 }]);
    expect(g.feed({ type: 'context', x: 5, y: 6, kind: 'touch' })).toEqual([]);
    expect(g.feed({ type: 'leave', kind: 'touch' })).toEqual([]);
    // 右键按下、松开不算点按
    expect(types([D(1, 0, 0, 0, 'mouse', 2), U(1, 0, 0, 50, 'mouse', 2)].flatMap(e => g.feed(e)))).toEqual([]);
  });

  it('A2-7 战场选项：拖框时照常报悬停；cancel 收尾', () => {
    const out = run([D(1, 0, 0, 0, 'mouse'), M(1, 20, 0, 20, 'mouse')], { mouseSlop: 8, hoverWhilePan: true });
    expect(types(out)).toEqual(['press', 'pan', 'hover']);
    const g = createGesture();
    g.feed(D(1, 0, 0, 0));
    expect(types(g.feed({ type: 'cancel', id: 1, x: 0, y: 0, t: 10, kind: 'touch' }))).toEqual(['cancel']);
    expect(g.active).toBe(0);
  });

  it('A2-8 输入方式：鼠标为 mouse，触屏与笔为 touch', () => {
    expect(inputKindOf('mouse')).toBe('mouse');
    expect(inputKindOf('touch')).toBe('touch');
    expect(inputKindOf('pen')).toBe('touch');
  });
});
