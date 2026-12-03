/* 布局档位（规格 A3-1）：写在 <html data-layout> 上，随窗口尺寸、旋转与主要输入方式实时更新 */

export type Tier = 'wide' | 'desk' | 'tablet' | 'phone';
export const TIERS: Tier[] = ['wide', 'desk', 'tablet', 'phone'];

/** 档位判定（纯函数）：短边 < 600 为 phone；短边 ≥ 600 且（宽 < 1100 或主要输入为触屏）为 tablet；其余宽 ≥ 1380 为 wide，否则 desk */
export function layoutOf(w: number, h: number, coarse: boolean): Tier {
  if (Math.min(w, h) < 600) return 'phone';
  if (w < 1100 || coarse) return 'tablet';
  return w >= 1380 ? 'wide' : 'desk';
}

/** 开始跟踪档位；每次变化回调一次（含首次）。返回停止函数 */
export function watchLayout(onChange?: (t: Tier) => void, root: HTMLElement = document.documentElement): () => void {
  let mq: MediaQueryList | null = null;
  try { mq = matchMedia('(pointer: coarse)'); } catch { /* 无 matchMedia 时按非触屏 */ }
  const update = () => {
    const t = layoutOf(window.innerWidth, window.innerHeight, !!mq?.matches);
    if (root.dataset.layout === t) return;
    root.dataset.layout = t;
    onChange?.(t);
  };
  update();
  window.addEventListener('resize', update);
  window.addEventListener('orientationchange', update);
  mq?.addEventListener?.('change', update);
  // 页面自身不跟着双指缩放、双击放大（规格 A3-5）：地图自己处理缩放。iOS Safari 不认 touch-action 的捏合限制，另拦 gesture 事件；系统级的无障碍放大不受影响
  const stop = (e: Event) => e.preventDefault();
  document.addEventListener('gesturestart', stop);
  return () => { window.removeEventListener('resize', update); window.removeEventListener('orientationchange', update); mq?.removeEventListener?.('change', update); document.removeEventListener('gesturestart', stop); };
}
