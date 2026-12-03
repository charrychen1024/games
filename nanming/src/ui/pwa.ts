/* 离线与更新（规格 C3-4）：Service Worker 由构建时注入 index.html 的小段内联脚本注册（tools/vite-plugins.mjs 的 SW_REGISTER），
 * 不占首屏 JS；开发服务器下不注册。本模块只是界面用的薄封装，C-界面可按需动态 import。
 * 用法：onUpdateReady(() => 在标题页显示“有新版本，刷新即可”)，按钮调用 applyUpdate()。新版不会在对局中途自动接管。 */

interface SWState { waiting: unknown; apply(): void }
const state = (): SWState | undefined => (globalThis as { NM_SW?: SWState }).NM_SW;

/** 是否已有新版本在等待 */
export const updateReady = () => !!state()?.waiting;

/** 有新版本时回调（已经有了就立即回调）；返回取消函数 */
export function onUpdateReady(fn: () => void): () => void {
  if (updateReady()) fn();
  const h = () => fn();
  globalThis.addEventListener?.('nm:sw-update', h);
  return () => globalThis.removeEventListener?.('nm:sw-update', h);
}

/** 换上新版并刷新页面；没有注册 SW（开发模式）时直接刷新 */
export function applyUpdate() {
  const s = state();
  if (s) s.apply(); else globalThis.location?.reload();
}
