/* 画布尺寸上限（规格 C4-4）：iOS / iPadOS Safari 对单个画布面积与全部画布内存都有上限，
 * 超出时画布直接变空白而不报错。离屏缓存（底图等）先经 fitCanvas / canvasBudget 定尺寸，超限时自动降低缓存分辨率。
 * 上限对其他浏览器也无害，统一套用。接入：A4 的底图缓存创建画布前调用 budget.fit(w, h, dpr)，建好后 budget.track(名, 画布)。 */

/** 单个画布最大像素数：iOS Safari 为 4096×4096 */
export const MAX_CANVAS_AREA = 16_777_216;
/** 全部离屏画布的内存预算（字节，每像素 4 字节）。iOS 总上限随机型约 224～384MB，这里取保守值，并给页面上的画布留出余量 */
export const CANVAS_MEMORY_BUDGET = 160 * 1024 * 1024;

export interface Fit { width: number; height: number; scale: number }

/** 在面积与字节预算内给出画布尺寸：w、h 为 CSS 像素，scale 为实际采用的像素倍率（≤ dpr） */
export function fitCanvas(w: number, h: number, dpr: number, maxArea = MAX_CANVAS_AREA, maxBytes = Infinity): Fit {
  const area = Math.min(maxArea, maxBytes / 4);
  let scale = Math.min(dpr, Math.sqrt(Math.max(1, area) / Math.max(1, w * h)));
  scale = Math.floor(scale * 1000) / 1000;
  return { width: Math.max(1, Math.floor(w * scale)), height: Math.max(1, Math.floor(h * scale)), scale };
}

/** 记账式预算：fit 按剩余内存定尺寸；track 记下（同名替换），release 归还 */
export function canvasBudget(total = CANVAS_MEMORY_BUDGET) {
  const held = new Map<string, number>();
  const used = () => [...held.values()].reduce((a, b) => a + b, 0);
  return {
    used,
    fit: (w: number, h: number, dpr: number, name?: string) => fitCanvas(w, h, dpr, MAX_CANVAS_AREA, Math.max(4, total - used() + (name ? held.get(name) ?? 0 : 0))),
    track: (name: string, c: { width: number; height: number }) => void held.set(name, c.width * c.height * 4),
    release: (name: string) => void held.delete(name),
  };
}

/** 全局共用的预算 */
export const sharedCanvasBudget = canvasBudget();
