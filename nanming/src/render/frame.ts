/* 地图按需渲染（规格 A4-1、A4-2、A4-5）：每帧先问“要不要画”，静止时不画。
 * 纯函数，不碰 DOM，便于单元测试。 */
import type { Camera } from './projection';

/** 装饰动画的最短帧间隔：不高于 30 帧 */
export const DECOR_MS = 1000 / 30 - 0.5;
/** 兜底：静止时也每秒补画一次，接住无从察觉的就地改动 */
export const SAFETY_MS = 1000;

export interface FrameIn {
  now: number;
  /** 本帧的画面签名与上次画时的签名 */
  sig: string; lastSig: string;
  lastDraw: number;
  /** 外部标脏（输入、字体到位、底图重建等） */
  dirty: boolean;
  /** 镜头飞行、行军回放、特效进行中：每帧都画 */
  busy: boolean;
  /** 有装饰动画在动（标准画质）：限到 30 帧 */
  decor: boolean;
  hidden: boolean;
}

export function wantFrame(f: FrameIn): boolean {
  if (f.hidden) return false;
  if (f.dirty || f.busy || f.sig !== f.lastSig) return true;
  const dt = f.now - f.lastDraw;
  if (f.decor && dt >= DECOR_MS) return true;
  return dt >= SAFETY_MS;
}

interface SigView {
  state: { turn: number } | null;
  selected: string | null; selectedArmy: string | null; hover: string | null;
  targeting: { army: string; path: string[] | null } | null;
  planned: { army: string; path: string[] }[];
  anim?: unknown; highlight?: string | null; beacon?: string | null; lens?: string; overview?: boolean;
}
interface SigExtra { w: number; h: number; dpr: number; base: number; expand: string | null }

/** 局势对象换了（换局、读档、过月替换）也要算作变化：给每个对象一个序号 */
const ids = new WeakMap<object, number>();
let nextId = 1;
const idOf = (o: object | null | undefined) => { if (!o) return 0; let n = ids.get(o); if (!n) ids.set(o, n = nextId++); return n; };

/** 画面签名：凡会改变地图画面的状态都写进来 */
export function mapSig(cam: Camera, v: SigView, x: SigExtra): string {
  const t = v.targeting;
  return [
    cam.x.toFixed(2), cam.y.toFixed(2), cam.z.toFixed(4), x.w, x.h, x.dpr, x.base, x.expand,
    idOf(v.state), v.state?.turn, v.selected, v.selectedArmy, v.hover, v.highlight, v.beacon, v.lens, v.overview,
    t ? t.army + ':' + (t.path?.join('>') ?? '') : '',
    idOf(v.planned), v.planned.map(p => p.army + ':' + p.path.join('>')).join(','),
    idOf(v.anim as object),
  ].join('|');
}
