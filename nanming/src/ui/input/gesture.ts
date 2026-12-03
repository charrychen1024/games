/* 手势识别（规格 A2-1、A2-2）：纯函数。输入 pointer 事件序列，输出操作意图；不碰 DOM，便于用合成事件测试。
 * 鼠标、触屏、笔共用一套：单指（或左键）拖动 = 平移；双指捏合 = 缩放（以两指中点为中心），双指拖动 = 平移；
 * 点按 = tap；按住 ≥ 450ms 且移动 < 8px = longPress（鼠标默认不出长按，电脑网页行为不变）。 */

export type PtrKind = 'mouse' | 'touch' | 'pen';

/** 喂给识别器的事件。坐标用元素内的局部坐标，t 为毫秒 */
export type PtrEv =
  | { type: 'down' | 'move' | 'up' | 'cancel'; id: number; x: number; y: number; t: number; kind: PtrKind; button?: number; shift?: boolean }
  | { type: 'context'; x: number; y: number; kind: PtrKind }   // 浏览器的 contextmenu（鼠标右键）
  | { type: 'leave'; kind: PtrKind };                          // 鼠标移出元素

export type Intent =
  | { type: 'press'; x: number; y: number; kind: PtrKind; shift: boolean }   // 按下即出（战场按下就选中）
  | { type: 'tap'; x: number; y: number; kind: PtrKind; shift: boolean }
  | { type: 'longPress'; x: number; y: number; kind: PtrKind }
  | { type: 'pan'; dx: number; dy: number; x: number; y: number; x0: number; y0: number; kind: PtrKind; fingers: number }
  | { type: 'panEnd'; x: number; y: number; x0: number; y0: number; kind: PtrKind }
  | { type: 'zoom'; cx: number; cy: number; k: number }
  | { type: 'secondary'; x: number; y: number }
  | { type: 'hover'; x: number; y: number }
  | { type: 'hoverEnd' }
  | { type: 'cancel' };

export const LONG_MS = 450;
export const TOUCH_SLOP = 8;
/** 地图上鼠标拖动的起动距离（沿用原值 4px）；战场框选用 8px */
export const MOUSE_SLOP = 4;

export interface GestureOpts {
  mouseSlop?: number;
  touchSlop?: number;
  longMs?: number;
  /** 鼠标按住不动也出长按（默认否） */
  longPressMouse?: boolean;
  /** 拖动中仍报悬停（战场：拖框时光标照常变化） */
  hoverWhilePan?: boolean;
}

interface Ptr { x: number; y: number; x0: number; y0: number; lx: number; ly: number; t0: number; kind: PtrKind; shift: boolean }

export interface Gesture {
  feed(ev: PtrEv): Intent[];
  /** 时钟推进（长按靠它判定）；返回到时出的意图 */
  tick(t: number): Intent[];
  /** 下一次长按到期的时刻（无则 null），供外层定时 */
  readonly due: number | null;
  readonly active: number;
  reset(): void;
}

export function createGesture(opts: GestureOpts = {}): Gesture {
  const mouseSlop = opts.mouseSlop ?? MOUSE_SLOP, touchSlop = opts.touchSlop ?? TOUCH_SLOP, longMs = opts.longMs ?? LONG_MS;
  const ptrs = new Map<number, Ptr>();
  /** 单指状态：pending 未定、pan 拖动中、long 已出长按、multi 曾经多指（松开前不再出点按） */
  let mode: 'idle' | 'pending' | 'pan' | 'long' | 'multi' = 'idle';
  let pair: { d: number; mx: number; my: number } | null = null;
  const slopOf = (k: PtrKind) => (k === 'mouse' ? mouseSlop : touchSlop);
  const pairOf = () => { const [a, b] = [...ptrs.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; };

  const g: Gesture = {
    get due() { if (mode !== 'pending' || ptrs.size !== 1) return null; const p = [...ptrs.values()][0]; return p.kind !== 'mouse' || opts.longPressMouse ? p.t0 + longMs : null; },
    get active() { return ptrs.size; },
    reset() { ptrs.clear(); mode = 'idle'; pair = null; },
    tick(t) {
      const due = g.due;
      if (due === null || t < due) return [];
      const p = [...ptrs.values()][0];
      mode = 'long';
      return [{ type: 'longPress', x: p.x, y: p.y, kind: p.kind }];
    },
    feed(ev) {
      const out: Intent[] = [];
      if (ev.type === 'context') { if (ev.kind === 'mouse') out.push({ type: 'secondary', x: ev.x, y: ev.y }); return out; }
      if (ev.type === 'leave') { if (ev.kind === 'mouse') out.push({ type: 'hoverEnd' }); return out; }
      // 先补判到时未报的长按（外层定时器迟到时，以事件时刻为准）
      if (ev.type !== 'down') out.push(...g.tick(ev.t));
      if (ev.type === 'down') {
        if (ev.kind === 'mouse' && (ev.button ?? 0) !== 0) return out;   // 右键、中键不算按下
        ptrs.set(ev.id, { x: ev.x, y: ev.y, x0: ev.x, y0: ev.y, lx: ev.x, ly: ev.y, t0: ev.t, kind: ev.kind, shift: !!ev.shift });
        if (ptrs.size === 1) { mode = 'pending'; out.push({ type: 'press', x: ev.x, y: ev.y, kind: ev.kind, shift: !!ev.shift }); }
        else if (ptrs.size === 2) {
          // 第二指落下：单指拖动就此收尾，转入捏合
          if (mode === 'pan') { const p = [...ptrs.values()][0]; out.push({ type: 'panEnd', x: p.x, y: p.y, x0: p.x0, y0: p.y0, kind: p.kind }); }
          mode = 'multi'; pair = pairOf();
        }
        return out;
      }
      const p = ptrs.get(ev.id);
      if (ev.type === 'move') {
        if (!p) { if (ev.kind === 'mouse' && !ptrs.size) out.push({ type: 'hover', x: ev.x, y: ev.y }); return out; }
        p.x = ev.x; p.y = ev.y;
        if (ptrs.size >= 2) {
          const q = pairOf(), o = pair ?? q;
          if (q.d !== o.d) out.push({ type: 'zoom', cx: q.mx, cy: q.my, k: q.d / o.d });
          if (q.mx !== o.mx || q.my !== o.my) out.push({ type: 'pan', dx: q.mx - o.mx, dy: q.my - o.my, x: q.mx, y: q.my, x0: o.mx, y0: o.my, kind: p.kind, fingers: 2 });
          pair = q;
          return out;
        }
        if (mode === 'pending' && Math.hypot(p.x - p.x0, p.y - p.y0) > slopOf(p.kind)) mode = 'pan';
        if (mode === 'pan' || mode === 'multi') {
          // multi：双指松开一指后，剩下的一指接着平移
          mode = 'pan';
          out.push({ type: 'pan', dx: p.x - p.lx, dy: p.y - p.ly, x: p.x, y: p.y, x0: p.x0, y0: p.y0, kind: p.kind, fingers: 1 });
          p.lx = p.x; p.ly = p.y;
          if (opts.hoverWhilePan && p.kind === 'mouse') out.push({ type: 'hover', x: p.x, y: p.y });
        } else if (p.kind === 'mouse') out.push({ type: 'hover', x: p.x, y: p.y });   // 按住未动：照常悬停
        return out;
      }
      // up / cancel
      if (!p || (ev.type === 'up' && ev.kind === 'mouse' && (ev.button ?? 0) !== 0)) return out;
      p.x = ev.x; p.y = ev.y;
      ptrs.delete(ev.id);
      if (ev.type === 'cancel') { if (!ptrs.size) { mode = 'idle'; pair = null; } out.push({ type: 'cancel' }); return out; }
      if (ptrs.size === 1) {
        // 双指松开一指：剩下的那指从当前位置起算，不出点按
        const r = [...ptrs.values()][0]; r.lx = r.x; r.ly = r.y; r.x0 = r.x; r.y0 = r.y;
        mode = 'multi'; pair = null;
        return out;
      }
      if (ptrs.size >= 2) { pair = pairOf(); return out; }
      if (mode === 'pending') out.push({ type: 'tap', x: p.x, y: p.y, kind: p.kind, shift: p.shift });
      else if (mode === 'pan') out.push({ type: 'panEnd', x: p.x, y: p.y, x0: p.x0, y0: p.y0, kind: p.kind });
      mode = 'idle'; pair = null;
      return out;
    },
  };
  return g;
}

/** 输入方式（规格 A2-8）：鼠标为 mouse，触屏与笔为 touch（笔没有右键与悬停可依赖） */
export const inputKindOf = (pointerType: string): 'mouse' | 'touch' => (pointerType === 'mouse' ? 'mouse' : 'touch');
