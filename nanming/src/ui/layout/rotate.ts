/* 竖屏提示：平板竖着拿时盖一层“请横过来”，可以关掉，关掉后按手机布局显示（规格 D 目标设备）；
 * 手机竖拿时全屏提示、没有关闭按钮，横过来自动恢复（规格 E 目标设备、E-V3）。两种文案都在页面里，由 data-rotate 选显。
 * 遮罩打开时背景设为 inert、焦点移进遮罩；收起时还原，焦点回到原处（2026-12-04 独立审查问题 3） */
import { h } from '../dom';
import { ic } from '../common';
import { isolate } from './isolate';

export function mountRotate(root: HTMLElement) {
  if (root.querySelector('#rotate')) return;
  const box = h('div', { id: 'rotate', role: 'dialog', 'aria-modal': 'true', 'aria-label': '请横过来' },
    h('div', { class: 'rot-card hud', tabindex: '-1' },
      h('span', { class: 'rot-ic' }, ic('map')),
      h('b', { class: 'rot-ask' }, '请横过来'),
      h('small', { class: 'rot-ask' }, '横屏看全图'),
      h('b', { class: 'rot-lock' }, '请横过来玩'),
      h('small', { class: 'rot-lock' }, '手机只支持横屏 · 对局照旧保留'),
      h('button', { class: 'btn', id: 'rotate-ok', type: 'button', onclick: () => window.dispatchEvent(new Event('nm:rotate-ok')) }, ic('close'), '暂不横屏')));
  root.append(box);
  const html = document.documentElement;
  let undo: (() => void) | null = null, back: HTMLElement | null = null;
  const sync = () => {
    const on = !!html.dataset.rotate;
    if (on && !undo) {
      back = document.activeElement as HTMLElement | null;
      undo = isolate([...root.children], [box]);
      const ok = box.querySelector<HTMLElement>('#rotate-ok');
      (html.dataset.rotate === 'ask' && ok ? ok : box.querySelector<HTMLElement>('.rot-card'))?.focus({ preventScroll: true });
    } else if (!on && undo) {
      undo(); undo = null;
      // 遮罩期间面板若重画过，按 id 找回同一枚按钮
      const to = back?.isConnected ? back : back?.id ? document.getElementById(back.id) : null;
      if (to && to !== document.body) to.focus({ preventScroll: true });
      back = null;
    }
  };
  new MutationObserver(sync).observe(html, { attributes: true, attributeFilter: ['data-rotate'] });
  sync();
}
