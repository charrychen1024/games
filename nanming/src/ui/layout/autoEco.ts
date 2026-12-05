/* 画质自动降级（规格 E5-2）：手机、平板上设备内存不足 4GB，或持续掉帧时，自动切到“节能”画质，并提示一次；玩家可在设置里改回，改回之后不再自动切。
 * 只看触屏档位（phone、tablet），电脑网页不动；网址带 ?quality=（测量工具）或自动化浏览器（navigator.webdriver）下不启用，免得测量被改画质。 */
import { quality } from '../../render/quality';

export const ECO_KEY = 'nanming:eco-auto';
/** 一个观察窗（毫秒）里，慢帧（> SLOW_MS）占到 SLOW_SHARE 以上算这一窗掉帧；连续 SLOW_WINDOWS 窗掉帧即切换 */
export const WINDOW_MS = 3000, SLOW_MS = 40, SLOW_SHARE = 0.6, SLOW_WINDOWS = 2;

/** 内存是否不足（纯函数）：deviceMemory 不可用时不判 */
export const lowMemory = (mem: number | undefined) => typeof mem === 'number' && mem > 0 && mem < 4;

/** 持续掉帧的判定（纯函数，逐帧喂入帧间隔，返回是否该切节能） */
export function frameWatch() {
  let t = 0, n = 0, slow = 0, bad = 0;
  return (dt: number): boolean => {
    if (dt > 1000) return false;   // 切后台回来、断点调试：不算
    t += dt; n++; if (dt > SLOW_MS) slow++;
    if (t < WINDOW_MS) return false;
    // 低帧率设备本来就帧少，不能设每窗最低帧数：5fps 的持续卡顿也必须算坏窗
    bad = slow / n >= SLOW_SHARE ? bad + 1 : 0;
    t = 0; n = 0; slow = 0;
    return bad >= SLOW_WINDOWS;
  };
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** 开始观察。switchEco 切节能并提示（由 App 提供：存设置、toast）。返回逐帧喂入函数 */
export function watchEco(switchEco: (why: string) => void, store: Store | null = (() => { try { return localStorage; } catch { return null; } })()): (dt: number) => void {
  const off = () => (() => { try { return new URLSearchParams(location.search).has('quality') || (navigator.webdriver && !new URLSearchParams(location.search).has('autoeco')); } catch { return false; } })();
  const touchTier = () => /^(phone|tablet)$/.test(document.documentElement.dataset.layout ?? '');
  // 切过一次（或玩家已改回）就不再自动切
  const done = () => { try { return store?.getItem(ECO_KEY) === '1'; } catch { return true; } };
  const fire = (why: string) => { try { store?.setItem(ECO_KEY, '1'); } catch { /* 只在本次 */ } switchEco(why); };
  if (off()) return () => {};
  if (touchTier() && quality() === 'standard' && !done() && lowMemory((navigator as Navigator & { deviceMemory?: number }).deviceMemory)) { fire('设备内存不足 4GB'); return () => {}; }
  const w = frameWatch();
  return (dt: number) => { if (w(dt) && touchTier() && quality() === 'standard' && !done()) fire('画面持续卡顿'); };
}
