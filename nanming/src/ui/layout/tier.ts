/* 布局档位（规格 A3-1）：写在 <html data-layout> 上，随窗口尺寸、旋转与主要输入方式实时更新 */

export type Tier = 'wide' | 'desk' | 'tablet' | 'phone';
export const TIERS: Tier[] = ['wide', 'desk', 'tablet', 'phone'];

/** 档位判定（纯函数）：短边 < 600 为 phone；短边 ≥ 600 且（宽 < 1100 或主要输入为触屏）为 tablet；其余宽 ≥ 1380 为 wide，否则 desk。
 * portraitOk：平板竖屏时玩家已关掉“请横过来”的提示，改按手机布局（规格 D 目标设备） */
export function layoutOf(w: number, h: number, coarse: boolean, portraitOk = false): Tier {
  if (Math.min(w, h) < 600) return 'phone';
  if (portraitOk && askRotate(w, h, coarse)) return 'phone';
  if (w < 1100 || coarse) return 'tablet';
  return w >= 1380 ? 'wide' : 'desk';
}

/** 触屏平板竖着拿：提示横过来（鼠标设备的窄窗口不提示） */
export const askRotate = (w: number, h: number, coarse: boolean) => coarse && h > w && Math.min(w, h) >= 600;

/** 竖屏提示（纯函数）：触屏设备竖拿时提示横过来，**可以关掉**，关掉后本次打开不再提示，按竖屏布局玩。
 *  2026-12-05 玩家实测：手机浏览器横不过来（系统竖排锁定、微信外壳等），原来的不可关全屏遮罩等于整局玩不了。
 *  鼠标设备的窄窗口不提示。 */
export function rotateMode(w: number, h: number, coarse: boolean, portraitOk: boolean): '' | 'ask' {
  const portraitPhone = coarse && Math.min(w, h) < 600 && h > w;
  return (portraitPhone || askRotate(w, h, coarse)) && !portraitOk ? 'ask' : '';
}

/** 主要输入是否触屏（2026-12-05 审查 M3）：带触控板的 iPad 报 pointer:fine，只看它会掉进桌面档。
 *  iPadOS 冒充 Macintosh，但触点数 > 1；Windows 触屏笔记本用鼠标时仍按桌面档，不受影响。 */
export function coarsePointer(mqCoarse: boolean, maxTouchPoints = 0, platform = ''): boolean {
  return mqCoarse || (maxTouchPoints > 1 && /Mac|iPad|iPhone|iPod/.test(platform));
}

/** 当前是否手机档位 */
export const isPhone = () => typeof document !== 'undefined' && document.documentElement.dataset.layout === 'phone';

const ROT_KEY = 'nanming:rotate-ok';
let portraitOk = (() => { try { return sessionStorage.getItem(ROT_KEY) === '1'; } catch { return false; } })();

/** 开始跟踪档位；每次变化回调一次（含首次）。返回停止函数 */
export function watchLayout(onChange?: (t: Tier) => void, root: HTMLElement = document.documentElement): () => void {
  let mq: MediaQueryList | null = null;
  try { mq = matchMedia('(pointer: coarse)'); } catch { /* 无 matchMedia 时按非触屏 */ }
  const update = () => {
    const w = window.innerWidth, h = window.innerHeight;
    const c = coarsePointer(!!mq?.matches, navigator.maxTouchPoints ?? 0, navigator.platform ?? '');
    // 竖屏提示：写 data-rotate=ask，由 rotate.ts 的遮罩显示；关掉之后本次打开不再提示，改按竖屏布局玩
    const ask = rotateMode(w, h, c, portraitOk);
    if ((root.dataset.rotate ?? '') !== ask) { if (ask) root.dataset.rotate = ask; else delete root.dataset.rotate; }
    const t = layoutOf(w, h, c, portraitOk);
    if (root.dataset.layout === t) return;
    root.dataset.layout = t;
    onChange?.(t);
  };
  update();
  const dismiss = () => { portraitOk = true; try { sessionStorage.setItem(ROT_KEY, '1'); } catch { /* 只在本页有效 */ } update(); };
  window.addEventListener('resize', update);
  window.addEventListener('orientationchange', update);
  window.addEventListener('nm:rotate-ok', dismiss);
  mq?.addEventListener?.('change', update);
  // 页面自身不跟着双指缩放、双击放大（规格 A3-5）：地图自己处理缩放。iOS Safari 不认 touch-action 的捏合限制，另拦 gesture 事件；系统级的无障碍放大不受影响
  const stop = (e: Event) => e.preventDefault();
  document.addEventListener('gesturestart', stop);
  return () => { window.removeEventListener('resize', update); window.removeEventListener('orientationchange', update); window.removeEventListener('nm:rotate-ok', dismiss); mq?.removeEventListener?.('change', update); document.removeEventListener('gesturestart', stop); };
}
