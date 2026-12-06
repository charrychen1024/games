/* 网页全屏（2026-12-06 玩家提议）：浏览器玩时地址栏、标签栏占地方，给一枚小按钮进／出全屏。
 * 能力按浏览器分：安卓 Chrome／Firefox、电脑浏览器、iPadOS Safari 支持元素全屏；
 * iPhone Safari 不支持（只允许视频全屏），那里改为引导「添加到主屏幕」，从主屏打开即是全屏。
 * 全屏必须由玩家手势触发，所以只在按钮点击里调用；不自动进全屏，也不锁定屏幕方向。 */

import { isStandalone } from './flow/remind';

type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void; webkitFullscreenEnabled?: boolean };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

const doc = () => document as FsDoc;
const root = () => document.documentElement as FsEl;

/** 此浏览器能否把网页全屏（iPhone Safari 为 false） */
export function fsSupported(): boolean {
  try {
    const d = doc(), el = root();
    return !!(d.fullscreenEnabled || d.webkitFullscreenEnabled) && typeof (el.requestFullscreen ?? el.webkitRequestFullscreen) === 'function';
  } catch { return false; }
}

export const isFullscreen = () => { try { const d = doc(); return !!(d.fullscreenElement || d.webkitFullscreenElement); } catch { return false; } };

/** 进／出全屏。返回结果供界面提示：unsupported 时引导主屏打开 */
export async function toggleFullscreen(): Promise<'on' | 'off' | 'unsupported' | 'failed'> {
  if (!fsSupported()) return 'unsupported';
  try {
    if (isFullscreen()) {
      const d = doc();
      await (d.exitFullscreen?.() ?? d.webkitExitFullscreen?.());
      return 'off';
    }
    const el = root();
    await (el.requestFullscreen?.() ?? el.webkitRequestFullscreen?.());
    return 'on';
  } catch { return 'failed'; }
}

/** 全屏状态变化（含系统手势退出）时回调；返回解绑函数 */
export function onFsChange(fn: () => void): () => void {
  document.addEventListener('fullscreenchange', fn);
  document.addEventListener('webkitfullscreenchange', fn);
  return () => { document.removeEventListener('fullscreenchange', fn); document.removeEventListener('webkitfullscreenchange', fn); };
}

/** 界面上是否该露出全屏钮 */
export const showFsButton = () => fsSupported() && !isStandalone();
