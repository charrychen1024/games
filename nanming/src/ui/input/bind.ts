/* 输入层接到 DOM（规格 A2-1、A2-2、A2-8）：pointer 事件 → 识别器 → 意图回调。触屏不再单独监听 touch 事件 */
import { createGesture, type GestureOpts, type Intent, type PtrKind } from './gesture';

/** 滚轮位移换算成像素：0=像素，1=行（约 16px），2=页（一屏高）。Firefox 的行模式与像素模式因此缩放一致 */
export const wheelPx = (e: { deltaY: number; deltaMode: number }, pageH = typeof window !== 'undefined' ? window.innerHeight : 800) =>
  e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? pageH : 1);


const kindOf = (e: PointerEvent): PtrKind => (e.pointerType === 'touch' || e.pointerType === 'pen' ? e.pointerType : 'mouse');

export interface BindOpts extends GestureOpts {
  /** 滚轮缩放（地图用；战场不缩放） */
  wheel?: boolean;
}

/** 把元素上的指针操作翻译成意图。坐标为元素内局部坐标。返回解绑函数 */
export function bindGestures(el: HTMLElement, on: (it: Intent, e: Event) => void, opts: BindOpts = {}): () => void {
  const g = createGesture(opts);
  let timer = 0;
  const local = (e: { clientX: number; clientY: number }) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const emit = (xs: Intent[], e: Event) => { for (const it of xs) on(it, e); };
  const arm = (e: Event) => {
    clearTimeout(timer);
    const due = g.due;
    if (due !== null) timer = window.setTimeout(() => emit(g.tick(performance.now()), e), Math.max(0, due - performance.now()) + 5);
  };
  const ptr = (type: 'down' | 'move' | 'up' | 'cancel') => (e: PointerEvent) => {
    const { x, y } = local(e);
    if (type === 'down' && (e.pointerType !== 'mouse' || e.button === 0)) { try { el.setPointerCapture(e.pointerId); } catch { /* 合成事件无捕获 */ } }
    emit(g.feed({ type, id: e.pointerId, x, y, t: performance.now(), kind: kindOf(e), button: e.button, shift: e.shiftKey }), e);
    arm(e);
  };
  const L: [string, (e: any) => void, AddEventListenerOptions?][] = [
    ['pointerdown', ptr('down')], ['pointermove', ptr('move')], ['pointerup', ptr('up')], ['pointercancel', ptr('cancel')],
    ['pointerleave', (e: PointerEvent) => emit(g.feed({ type: 'leave', kind: kindOf(e) }), e)],
    ['contextmenu', (e: MouseEvent) => {
      e.preventDefault();
      // 触屏长按也会触发 contextmenu：只认鼠标（Chrome 的 contextmenu 带 pointerType）
      const k = (e as PointerEvent).pointerType ? kindOf(e as PointerEvent) : lastKind === 'touch' ? 'touch' : 'mouse';
      emit(g.feed({ type: 'context', ...local(e), kind: k }), e);
    }],
  ];
  // 滚轮单位（2026-12-05 审查 M2）：Firefox 默认按「行」报数（deltaMode=1），一格只有 3，不换算几乎不缩放
  if (opts.wheel) L.push(['wheel', (e: WheelEvent) => { e.preventDefault(); const { x, y } = local(e); on({ type: 'zoom', cx: x, cy: y, k: Math.exp(-wheelPx(e) * 0.0015) }, e); }, { passive: false }]);
  for (const [n, f, o] of L) el.addEventListener(n, f, o);
  return () => { clearTimeout(timer); for (const [n, f, o] of L) el.removeEventListener(n, f, o); };
}

/** 最近一次输入方式 */
let lastKind: 'mouse' | 'touch' = 'mouse';
export const inputKind = () => lastKind;

/** 把当前输入方式写在 <html data-input> 上，随最近一次输入实时切换（规格 A2-8）。初值看主要指针是否为粗指针 */
export function trackInput(root: HTMLElement = document.documentElement) {
  let coarse = false;
  try { coarse = matchMedia('(pointer: coarse)').matches; } catch { /* 无 matchMedia 时按鼠标 */ }
  const set = (k: 'mouse' | 'touch') => { lastKind = k; if (root.dataset.input !== k) root.dataset.input = k; };
  set(coarse ? 'touch' : 'mouse');
  // 鼠标只靠移动也算（外接鼠标的平板）；触屏的移动必先按下
  const ghosts = tapGhosts();
  const f = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') { if (e.type !== 'pointermove' || !ghosts.is(e.clientX, e.clientY)) set('mouse'); }
    else if (e.type === 'pointerdown') { ghosts.add(e.clientX, e.clientY); set('touch'); }
  };
  document.addEventListener('pointerdown', f, true);
  document.addEventListener('pointermove', f, true);
}

/** 页面滚动或重排之后，浏览器会在上一次点按的位置补发一次「鼠标移动」（WebKit、Chrome 都有）。
 *  那并不是鼠标真的动了：照它切换输入方式，触屏操作条会在点按之后自己消失（规格 A2-8；2026-12-06 触屏测试复核）。
 *  这里记下最近几次点按的位置，落在同一点的鼠标移动不算数；鼠标真动一下，坐标就变了。 */
export function tapGhosts() {
  const pts: [number, number][] = [];
  return {
    add(x: number, y: number) { pts.push([x, y]); if (pts.length > 4) pts.shift(); },
    is(x: number, y: number) { return pts.some(([a, b]) => Math.abs(a - x) <= 1 && Math.abs(b - y) <= 1); },
  };
}
