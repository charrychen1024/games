import { describe, it, expect } from 'vitest';
import { fitCanvas, canvasBudget, MAX_CANVAS_AREA, CANVAS_MEMORY_BUDGET } from '../src/render/canvasBudget';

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

  it('C4-4 默认预算按 iOS Safari 的保守值设定', () => {
    expect(MAX_CANVAS_AREA).toBe(16_777_216);
    expect(CANVAS_MEMORY_BUDGET).toBeLessThanOrEqual(256 * 1024 * 1024);
  });
});
