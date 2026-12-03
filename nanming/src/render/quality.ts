/* 画质（规格 A4-2、A4-4）：标准 / 节能。先以模块变量提供，设置界面在 C6 接入。
 * 另含画布面积上限（规格 C4-4）：离屏缓存不得超过它，超出自动降分辨率。 */
export type Quality = 'standard' | 'eco';
/** iOS Safari 单个画布的面积上限（像素） */
export const IOS_CANVAS_PX = 16_777_216;

let q: Quality = 'standard';
let cap = IOS_CANVAS_PX;
const subs = new Set<(q: Quality) => void>();

export const quality = (): Quality => q;
export function setQuality(v: Quality) {
  if (v === q) return;
  q = v;
  for (const f of subs) f(q);
}
/** 订阅画质变化；返回取消订阅 */
export function onQuality(f: (q: Quality) => void): () => void { subs.add(f); return () => { subs.delete(f); }; }
/** 装饰动画（旗帜飘动、水波、云影、脉动光圈）：节能画质下关闭 */
export const decorOn = () => q === 'standard';
/** 像素倍率：标准 min(dpr, 2)，节能 min(dpr, 1.5)。地图与战场共用 */
export function pixelRatio(dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1): number {
  return Math.min(dpr, q === 'eco' ? 1.5 : 2);
}
export const canvasCap = () => cap;
export function setCanvasCap(px: number) { cap = Math.max(1, px); }
/** 把 w×h（逻辑尺寸）按 scale 放大后的画布面积压到上限之内，返回可用的倍率 */
export function capScale(w: number, h: number, scale: number, px = cap): number {
  const area = w * h * scale * scale;
  if (area <= px) return scale;
  // 取整后仍要在上限内：留一点余量
  return scale * Math.sqrt(px / area) * 0.999;
}

// 调试与测量入口（tools/perf.mjs）；网址带 ?quality=eco 时以节能画质开局
if (typeof window !== 'undefined') {
  (window as any).NM_quality = { get: quality, set: setQuality };
  try { if (new URLSearchParams(location.search).get('quality') === 'eco') q = 'eco'; } catch { /* 无 location */ }
}
