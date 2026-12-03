/// <reference types="vite/client" />
/* 离线与更新（规格 C3-4）：注册 Service Worker，并把“有新版本”告诉界面。
 * 只在构建产物里注册；开发服务器（npm run dev）下不注册，免得缓存挡住热更新。
 * 界面用法（C-界面接入）：onUpdateReady(() => 在标题页显示“有新版本，刷新即可”)，按钮调用 applyUpdate()。
 * 新版不会在对局中途自动接管，玩家点刷新才换。 */

type Listener = () => void;
const listeners: Listener[] = [];
let waiting: ServiceWorker | null = null;

/** 是否已有新版本在等待 */
export const updateReady = () => !!waiting;

/** 有新版本时回调（已经有了就立即回调）；返回取消函数 */
export function onUpdateReady(fn: Listener): () => void {
  listeners.push(fn);
  if (waiting) fn();
  return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
}

function markWaiting(sw: ServiceWorker | null) {
  if (!sw || waiting === sw) return;
  waiting = sw;
  for (const fn of [...listeners]) fn();
}

/** 换上新版并刷新页面 */
export function applyUpdate(win: Window = window) {
  const sw = waiting;
  if (!sw) { win.location.reload(); return; }
  let done = false;
  const go = () => { if (!done) { done = true; win.location.reload(); } };
  navigator.serviceWorker.addEventListener('controllerchange', go);
  sw.postMessage({ type: 'SKIP_WAITING' });
  setTimeout(go, 3000); // 兜底：个别浏览器不发 controllerchange
}

/** 注册 Service Worker；返回注册对象，不支持或开发模式下返回 null */
export async function registerSW(opts: { url?: string; enabled?: boolean } = {}): Promise<ServiceWorkerRegistration | null> {
  const enabled = opts.enabled ?? import.meta.env.PROD;
  if (!enabled || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register(opts.url ?? './sw.js', { scope: './' });
    // 已有控制者时，新装好的 SW 才算“新版本”；首次安装不提示
    const track = (sw: ServiceWorker | null) => {
      if (!sw) return;
      const check = () => { if (sw.state === 'installed' && navigator.serviceWorker.controller) markWaiting(sw); };
      check(); sw.addEventListener('statechange', check);
    };
    if (reg.waiting && navigator.serviceWorker.controller) markWaiting(reg.waiting);
    track(reg.installing);
    reg.addEventListener('updatefound', () => track(reg.installing));
    // 长时间开着的页面：回到前台时检查一次更新
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    return reg;
  } catch { return null; /* 隐私模式、file:// 等：不影响游戏 */ }
}
