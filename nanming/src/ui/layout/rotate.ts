/* 平板竖屏提示（规格 D 目标设备）：竖着拿时盖一层“请横过来”，可以关掉；关掉后按手机布局显示（tier.ts） */
import { h } from '../dom';
import { ic } from '../common';

export function mountRotate(root: HTMLElement) {
  if (root.querySelector('#rotate')) return;
  root.append(h('div', { id: 'rotate', role: 'dialog', 'aria-label': '请横过来' },
    h('div', { class: 'rot-card hud' },
      h('span', { class: 'rot-ic' }, ic('map')),
      h('b', null, '请横过来'),
      h('small', null, '横屏看全图'),
      h('button', { class: 'btn', id: 'rotate-ok', type: 'button', onclick: () => window.dispatchEvent(new Event('nm:rotate-ok')) }, ic('close'), '暂不横屏'))));
}
