import { describe, it, expect } from 'vitest';
import { fitCanvas, canvasBudget, capScale, MAX_CANVAS_AREA, IOS_CANVAS_PX, CANVAS_MEMORY_BUDGET } from '../src/render/quality';

describe('C4-4 iOS 画布上限', () => {
  it('C4-4 未超限时按请求的像素倍率原样给出', () => {
    expect(fitCanvas(1440, 900, 2)).toEqual({ width: 2880, height: 1800, scale: 2 });
  });

  it('C4-4 单个画布面积超过上限时降低倍率，长宽比不变', () => {
    const r = fitCanvas(4000, 3000, 2);
    expect(r.width * r.height).toBeLessThanOrEqual(MAX_CANVAS_AREA);
    expect(r.scale).toBeLessThan(2);
    expect(Math.abs(r.width / r.height - 4 / 3)).toBeLessThan(0.01);
  });

  it('C4-4 总内存预算：已用越多，新缓存分辨率越低；预算耗尽也至少给 1 像素', () => {
    const b = canvasBudget(64 * 1024 * 1024);
    const a = b.fit(2000, 2000, 2); b.track('a', a);
    expect(a.scale).toBe(2);
    const c = b.fit(2000, 2000, 2);
    expect(c.width * c.height * 4).toBeLessThanOrEqual(64 * 1024 * 1024 - a.width * a.height * 4);
    expect(c.scale).toBeLessThan(2);
    b.track('c', c);
    const d = b.fit(2000, 2000, 2);
    expect(d.width).toBeGreaterThanOrEqual(1);
  });

  it('C4-4 释放或替换同名缓存后归还预算', () => {
    const b = canvasBudget(32 * 1024 * 1024);
    b.track('base', b.fit(2000, 2000, 2));
    const used = b.used();
    b.track('base', { width: 100, height: 100 });
    expect(b.used()).toBe(100 * 100 * 4);
    b.release('base');
    expect(b.used()).toBe(0);
    expect(used).toBeGreaterThan(0);
  });

  it('C4-4 面积上限与内存预算是同一套：capScale 即 fitCanvas 的倍率，单画布上限同一个常数', () => {
    expect(IOS_CANVAS_PX).toBe(MAX_CANVAS_AREA);
    for (const [w, h, s] of [[1000, 1000, 2], [4000, 4000, 2], [3000, 1700, 1.37]]) expect(capScale(w, h, s)).toBe(fitCanvas(w, h, s).scale);
  });

  it('C4-4 预算内不改倍率（画面不变）；scale 按名字计入同名旧画布', () => {
    const b = canvasBudget(100 * 1024 * 1024);
    expect(b.scale('flat0', 1500, 700, 1.734)).toBe(1.734);
    b.track('flat0', { width: 4000, height: 4000 });   // 64M 字节
    // 同名重算：旧的 64MB 先算作归还，不因自己占着而降
    expect(b.scale('flat0', 2000, 2000, 2)).toBe(2);
    // 别的名字只剩其余的
    const k = b.scale('flat1', 2000, 2000, 2);
    expect(2000 * k * 2000 * k * 4).toBeLessThanOrEqual(100 * 1024 * 1024 - 4000 * 4000 * 4);
    expect(k).toBeLessThan(2);
  });

  it('C4-4 地图底图与两张 2.5D 平面画布同记一本账，在像素倍率 2 下总量不超过预算', () => {
    const b = canvasBudget();
    const base = b.fit(3000, 2000, 2, 'map:base'); b.track('map:base', base);
    for (const i of [0, 1]) { const f = b.fit(2600, 900, 2, 'map:flat' + i); b.track('map:flat' + i, f); expect(f.width * f.height).toBeLessThanOrEqual(MAX_CANVAS_AREA); }
    expect(base.width * base.height).toBeLessThanOrEqual(MAX_CANVAS_AREA);
    expect(b.used()).toBeLessThanOrEqual(CANVAS_MEMORY_BUDGET);
  });

  it('C4-4 默认预算按 iOS Safari 的保守值设定', () => {
    expect(MAX_CANVAS_AREA).toBe(16_777_216);
    expect(CANVAS_MEMORY_BUDGET).toBeLessThanOrEqual(256 * 1024 * 1024);
  });
});
