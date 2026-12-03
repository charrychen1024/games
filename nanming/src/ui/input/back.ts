/* 系统“返回”（规格 D2-7）：安卓的返回手势、返回键依次关闭弹窗、菜单、选目标状态、抽屉，不直接离开页面。
 * 做法：进入地图后在历史里压一条占位记录；popstate 时关掉最上面的一层并重新压回。什么都没开时提示“再返回一次离开”。
 * 只在有触屏的设备上启用，电脑网页的后退键照旧。 */
import { $ } from '../dom';
import type { App } from '../app';

export type Layer = 'modal' | 'menu' | 'target' | 'panel' | 'report';

/** 当前该关哪一层（纯函数）：自上而下。强制决断的弹窗关不掉，挡住其下各层 */
export function topLayer(o: { modal: boolean; forced: boolean; menu: boolean; target: boolean; panel: boolean; report: boolean }): Layer | 'blocked' | null {
  if (o.modal) return o.forced ? 'blocked' : 'modal';
  if (o.menu) return 'menu';
  if (o.target) return 'target';
  if (o.panel) return 'panel';
  if (o.report) return 'report';
  return null;
}

let installed = false;

export function installBack(app: App) {
  if (installed) return;
  let touch = false;
  try { touch = navigator.maxTouchPoints > 0 || matchMedia('(any-pointer: coarse)').matches; } catch { /* 按无触屏 */ }
  if (!touch || !window.history?.pushState) return;
  installed = true;
  const guard = () => history.pushState({ nm: 'guard' }, '');
  guard();
  let leaveAt = 0;
  window.addEventListener('popstate', () => {
    const open = (sel: string) => { const el = $(sel); return !!el && !el.classList.contains('hidden'); };
    // 战斗画面、标题页不归这里管：照常留在页内
    if (!app.s || open('#battle')) { guard(); return; }
    const top = topLayer({ modal: open('#modal'), forced: app.forcedModal, menu: open('#menu'), target: !!app.targetCb, panel: open('#panel'), report: open('#report') });
    if (top === null) {
      if (Date.now() - leaveAt < 2500) { history.back(); return; }
      leaveAt = Date.now();
      app.toast('再返回一次即离开（进度已按月自动存档）', 'exit');
      guard();
      return;
    }
    if (top === 'modal') app.closeModal();
    else if (top === 'menu') app.toggleMenu(false);
    else if (top === 'target') { app.endTarget(); app.toast('已取消', 'close'); }
    else if (top === 'panel') app.closePanel();
    else if (top === 'report') $('#report').classList.add('hidden');
    guard();
  });
}
