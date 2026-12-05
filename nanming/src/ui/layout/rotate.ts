/* 竖屏提示：触屏设备竖着拿时盖一层“横过来更好打”，可以关掉；关掉后按竖屏布局玩（2026-12-05 改，见规格 E-V3）。
 * 遮罩打开时背景设为 inert、焦点移进遮罩；收起时还原，焦点回到原处（2026-12-04 独立审查问题 3） */
import { h } from '../dom';
import { ic } from '../common';
import { isolate } from './isolate';

export function mountRotate(root: HTMLElement) {
  if (root.querySelector('#rotate')) return;
  const box = h('div', { id: 'rotate', role: 'dialog', 'aria-modal': 'true', 'aria-label': '横过来更好打' },
    h('div', { class: 'rot-card hud', tabindex: '-1' },
      h('span', { class: 'rot-ic' }, ic('map')),
      h('b', { class: 'rot-ask' }, '横过来更好打'),
      h('small', { class: 'rot-ask' }, '横屏看全图；横不过来就竖着玩，抽屉改上下排布'),
      h('button', { class: 'btn', id: 'rotate-ok', type: 'button', onclick: () => window.dispatchEvent(new Event('nm:rotate-ok')) }, ic('close'), '竖屏继续')));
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
