/* 首屏与详情（规格 E3-1～E3-3）：面板、表单里的区块标 data-tier="detail" 的属于“详情”。
 * 手机上详情折在一枚“详情”按钮之后，点按展开；电脑、平板照旧全部显示（按钮与折叠只在 phone 的样式里生效，见 09-phone.css）。
 * 放不下就分层，不缩字、不把数值改写成段落。展开与否按面板记住，重画后不丢。 */
import { h } from '../dom';

/** 弹窗里默认归“详情”的：正文下方的说明段落（显式标了 primary 的除外） */
export const DIALOG_DETAIL = ':scope > .note:not([data-tier="primary"]), [data-tier="detail"]';

const opened = new Set<string>();

/** 标为详情 */
export function detail<T extends HTMLElement>(el: T): T { el.dataset.tier = 'detail'; return el; }

/** 给区块挂上折叠：有详情时末尾加一枚“详情 / 收起”按钮。key 区分面板（记住展开状态） */
export function tierFold(box: HTMLElement, key: string, sel = '[data-tier="detail"]'): HTMLElement {
  const items = box.querySelectorAll<HTMLElement>(sel);
  if (!items.length) return box;
  items.forEach(el => { if (!el.dataset.tier) el.dataset.tier = 'detail'; });
  box.classList.add('tiered');
  const open = opened.has(key);
  box.classList.toggle('tier-open', open);
  const b = h('button', { class: 'tier-more', type: 'button', 'aria-expanded': String(open), onclick: () => {
    const o = box.classList.toggle('tier-open');
    if (o) opened.add(key); else opened.delete(key);
    b.setAttribute('aria-expanded', String(o));
  } }, h('span', { class: 'tm-more' }, `详情 ${items.length} 项 ▾`), h('span', { class: 'tm-less' }, '收起 ▴'));
  box.append(b);
  return box;
}
