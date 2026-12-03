/* 竖屏提示：平板竖着拿时盖一层“请横过来”，可以关掉，关掉后按手机布局显示（规格 D 目标设备）；
 * 手机竖拿时全屏提示、没有关闭按钮，横过来自动恢复（规格 E 目标设备、E-V3）。两种文案都在页面里，由 data-rotate 选显 */
import { h } from '../dom';
import { ic } from '../common';

export function mountRotate(root: HTMLElement) {
  if (root.querySelector('#rotate')) return;
  root.append(h('div', { id: 'rotate', role: 'dialog', 'aria-label': '请横过来' },
    h('div', { class: 'rot-card hud' },
      h('span', { class: 'rot-ic' }, ic('map')),
      h('b', { class: 'rot-ask' }, '请横过来'),
      h('small', { class: 'rot-ask' }, '横屏看全图'),
      h('b', { class: 'rot-lock' }, '请横过来玩'),
      h('small', { class: 'rot-lock' }, '手机只支持横屏 · 对局照旧保留'),
      h('button', { class: 'btn', id: 'rotate-ok', type: 'button', onclick: () => window.dispatchEvent(new Event('nm:rotate-ok')) }, ic('close'), '暂不横屏'))));
}
