/* 规格 A4：地图按需渲染的脏标记、画质设置、像素倍率与画布面积上限 */
import { describe, it, expect, beforeEach } from 'vitest';
import { wantFrame, mapSig, DECOR_MS, SAFETY_MS, type FrameIn } from '../src/render/frame';
import { quality, setQuality, onQuality, decorOn, pixelRatio, canvasCap, setCanvasCap, capScale, IOS_CANVAS_PX } from '../src/render/quality';

const view = () => ({ state: { turn: 3 } as any, selected: null, selectedArmy: null, hover: null, targeting: null, planned: [] as any[], anim: null, highlight: null, beacon: null, lens: undefined });
const cam = { x: 100, y: 200, z: 2 };
const sig0 = mapSig(cam, view(), { w: 1280, h: 720, dpr: 2, base: 1, expand: null });
const base: FrameIn = { now: 10_000, sig: sig0, lastSig: sig0, lastDraw: 9_990, dirty: false, busy: false, decor: false, hidden: false };

describe('A4-1 地图按需渲染', () => {
  it('A4-1 静止时不请求重画', () => {
    expect(wantFrame(base)).toBe(false);
    // 连续一秒内的每一帧都不重画
    let n = 0;
    for (let t = 0; t < SAFETY_MS - 20; t += 16) if (wantFrame({ ...base, now: base.lastDraw + t })) n++;
    expect(n).toBe(0);
  });
  it('A4-1 静止时最多每秒补画一次（兜底），远低于 2 次/秒', () => {
    expect(wantFrame({ ...base, now: base.lastDraw + SAFETY_MS })).toBe(true);
    let n = 0, last = 0;
    for (let t = 0; t < 10_000; t += 16) if (wantFrame({ ...base, now: t, lastDraw: last })) { n++; last = t; }
    expect(n / 10).toBeLessThanOrEqual(2);
  });
  it('A4-1 平移、缩放改了镜头即请求重画', () => {
    const v = view();
    const sx = mapSig({ ...cam, x: 101 }, v, { w: 1280, h: 720, dpr: 2, base: 1, expand: null });
    const sz = mapSig({ ...cam, z: 2.05 }, v, { w: 1280, h: 720, dpr: 2, base: 1, expand: null });
    expect(sx).not.toBe(sig0); expect(sz).not.toBe(sig0);
    expect(wantFrame({ ...base, sig: sx })).toBe(true);
    expect(wantFrame({ ...base, sig: sz })).toBe(true);
  });
  it('A4-1 选择、悬停、选目标、预定路线、图层变化即请求重画', () => {
    const ex = { w: 1280, h: 720, dpr: 2, base: 1, expand: null };
    const changes: ((v: ReturnType<typeof view>) => void)[] = [
      v => { (v as any).selected = 'nanjing'; },
      v => { (v as any).selectedArmy = 'a1'; },
      v => { (v as any).hover = 'yangzhou'; },
      v => { (v as any).targeting = { army: 'a1', path: null }; },
      v => { v.planned = [{ army: 'a1', path: ['nanjing', 'yangzhou'] }]; },
      v => { (v as any).lens = 'econ'; },
      v => { (v as any).highlight = 'qing'; },
      v => { (v as any).beacon = 'nanjing'; },
    ];
    for (const ch of changes) { const v = view(); ch(v); expect(mapSig(cam, v, ex)).not.toBe(sig0); }
    expect(mapSig(cam, view(), { ...ex, expand: 'a1' as any })).not.toBe(sig0);
    expect(mapSig(cam, view(), { ...ex, w: 1000 })).not.toBe(sig0);
  });
  it('A4-1 局势变化（换局、过月）即请求重画', () => {
    const ex = { w: 1280, h: 720, dpr: 2, base: 1, expand: null };
    const v1 = view(); v1.state = { turn: 3 } as any;
    expect(mapSig(cam, v1, ex)).not.toBe(sig0);  // 换了局势对象
    const v2 = view(); const st = v2.state;
    const a = mapSig(cam, v2, ex); st.turn = 4;
    expect(mapSig(cam, v2, ex)).not.toBe(a);   // 同一对象过了月
  });
  it('A4-1 同一局面再算一次签名不变', () => {
    const v = view();
    expect(mapSig(cam, v, { w: 1280, h: 720, dpr: 2, base: 1, expand: null })).toBe(mapSig(cam, v, { w: 1280, h: 720, dpr: 2, base: 1, expand: null }));
  });
  it('A4-1 动画进行中、外部标脏时每帧重画', () => {
    expect(wantFrame({ ...base, busy: true })).toBe(true);
    expect(wantFrame({ ...base, dirty: true })).toBe(true);
  });
  it('A4-5 页面在后台时一律不画', () => {
    expect(wantFrame({ ...base, hidden: true, dirty: true, busy: true, sig: 'x' })).toBe(false);
  });
});

describe('A4-2 装饰动画', () => {
  it('A4-2 装饰动画不高于 30 帧', () => {
    expect(DECOR_MS).toBeGreaterThanOrEqual(1000 / 30 - 1);
    let n = 0, last = 0;
    for (let t = 0; t < 1000; t += 1000 / 60) if (wantFrame({ ...base, decor: true, now: t, lastDraw: last })) { n++; last = t; }
    expect(n).toBeLessThanOrEqual(30);
    expect(n).toBeGreaterThanOrEqual(20);
  });
});

describe('A4-2 / A4-4 画质设置', () => {
  beforeEach(() => setQuality('standard'));
  it('A4-2 节能画质关闭装饰动画', () => {
    expect(decorOn()).toBe(true);
    setQuality('eco');
    expect(quality()).toBe('eco');
    expect(decorOn()).toBe(false);
  });
  it('A4-4 像素倍率：标准 min(dpr, 2)，节能 min(dpr, 1.5)', () => {
    expect(pixelRatio(1)).toBe(1);
    expect(pixelRatio(3)).toBe(2);
    expect(pixelRatio(2)).toBe(2);
    setQuality('eco');
    expect(pixelRatio(3)).toBe(1.5);
    expect(pixelRatio(2)).toBe(1.5);
    expect(pixelRatio(1)).toBe(1);
  });
  it('A4-4 改画质时通知订阅者，取消订阅后不再通知', () => {
    let n = 0;
    const off = onQuality(() => n++);
    setQuality('eco'); setQuality('eco');
    expect(n).toBe(1);
    off(); setQuality('standard');
    expect(n).toBe(1);
  });
});

describe('A4-3 / C4-4 画布面积上限', () => {
  it('C4-4 默认取 iOS Safari 单个画布上限 16,777,216 像素', () => {
    expect(IOS_CANVAS_PX).toBe(16_777_216);
    expect(canvasCap()).toBe(IOS_CANVAS_PX);
  });
  it('C4-4 缓存分辨率超过上限时自动降低', () => {
    expect(capScale(1000, 1000, 2)).toBe(2);                  // 4M 像素，不降
    const k = capScale(4000, 4000, 2);                        // 64M 像素，超了
    expect(4000 * k * 4000 * k).toBeLessThanOrEqual(IOS_CANVAS_PX);
    expect(k).toBeGreaterThan(0.9);
    setCanvasCap(1_000_000);
    const k2 = capScale(2000, 1000, 2);
    expect(Math.round(2000 * k2) * Math.round(1000 * k2)).toBeLessThanOrEqual(1_000_000);
    setCanvasCap(IOS_CANVAS_PX);
  });
});
