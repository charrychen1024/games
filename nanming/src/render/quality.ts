/* 画质（规格 A4-2、A4-4）：标准 / 节能，设置面板（C6-1）经 setQuality 切换。
 * 画布上限（规格 C4-4）：iOS / iPadOS Safari 对单个画布面积与全部画布内存都有上限，超出时画布直接变空白而不报错。
 * 离屏缓存（底图、2.5D 平面画布）先经 fitCanvas / sharedCanvasBudget 定尺寸，超限时自动降低缓存分辨率；对其他浏览器也无害，统一套用。 */
export type Quality = 'standard' | 'eco';
/** iOS Safari 单个画布的面积上限（像素）：4096×4096 */
export const MAX_CANVAS_AREA = 16_777_216;
export const IOS_CANVAS_PX = MAX_CANVAS_AREA;
/** 全部离屏画布的内存预算（字节，每像素 4 字节）。iOS 总上限随机型约 224～384MB，这里取保守值，并给页面上的画布留出余量 */
export const CANVAS_MEMORY_BUDGET = 160 * 1024 * 1024;

let q: Quality = 'standard';
let cap = MAX_CANVAS_AREA;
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
/** 单个画布面积上限（测试可改） */
export const canvasCap = () => cap;
export function setCanvasCap(px: number) { cap = Math.max(1, px); }

export interface Fit { width: number; height: number; scale: number }

/** 在面积与字节预算内给出画布尺寸：w、h 为逻辑尺寸，scale 为实际采用的倍率（≤ dpr）。
 * 不超限时倍率原样返回（不改画面）；超限时按比例降，并留一点余量，取整后仍在上限内 */
export function fitCanvas(w: number, h: number, dpr: number, maxArea = cap, maxBytes = Infinity): Fit {
  const area = Math.max(1, Math.min(maxArea, maxBytes / 4));
  const want = Math.max(1, w * h) * dpr * dpr;
  const scale = want <= area ? dpr : Math.max(1e-3, Math.floor(dpr * Math.sqrt(area / want) * 0.999 * 1000) / 1000);
  return { width: Math.max(1, Math.floor(w * scale + 1e-6)), height: Math.max(1, Math.floor(h * scale + 1e-6)), scale };
}

/** 把 w×h 按 scale 放大后的画布面积压到上限之内，返回可用的倍率 */
export const capScale = (w: number, h: number, scale: number, px = cap): number => fitCanvas(w, h, scale, px).scale;

/** 记账式预算：fit / scale 按剩余内存定尺寸（同名的旧画布先算作归还）；track 记下（同名替换），release 归还 */
export function canvasBudget(total = CANVAS_MEMORY_BUDGET) {
  const held = new Map<string, number>();
  const used = () => [...held.values()].reduce((a, b) => a + b, 0);
  const fit = (w: number, h: number, dpr: number, name?: string) => fitCanvas(w, h, dpr, cap, Math.max(4, total - used() + (name ? held.get(name) ?? 0 : 0)));
  return {
    used, fit,
    scale: (name: string, w: number, h: number, dpr: number) => fit(w, h, dpr, name).scale,
    track: (name: string, c: { width: number; height: number }) => void held.set(name, c.width * c.height * 4),
    release: (name: string) => void held.delete(name),
  };
}

/** 全局共用的预算：地图底图、2.5D 平面画布都记在这里 */
export const sharedCanvasBudget = canvasBudget();

// 调试与测量入口（tools/perf.mjs）；网址带 ?quality=eco 时以节能画质开局
if (typeof window !== 'undefined') {
  (window as any).NM_quality = { get: quality, set: setQuality, budget: () => sharedCanvasBudget.used() };
  try { if (new URLSearchParams(location.search).get('quality') === 'eco') q = 'eco'; } catch { /* 无 location */ }
}
