/* 重叠选择条（规格 D2-3）：触屏点按处附近有几座城、几支军挤在一起时，列出来让玩家点，不替玩家猜 */
import { h, $ } from '../dom';
import { ic } from '../common';

export interface Cand { kind: 'army' | 'node'; id: string; d: number }

/** 两个目标离点按处的远近差在此之内，即算“分不清点的是哪一个” */
export const AMBIG_PX = 10;
/** 选择条最多列几项 */
export const PICK_MAX = 6;

/** 点按的归属（纯函数）：没有目标为 null；只有一个、或最近的一个明显更近时直接取它；否则列出远近相当的几个让玩家选 */
export function resolveTap(cands: Cand[]): { pick: Cand } | { choose: Cand[] } | null {
  if (!cands.length) return null;
  const xs = [...cands].sort((a, b) => a.d - b.d);
  const close = xs.filter(c => c.d - xs[0].d < AMBIG_PX);
  return close.length === 1 ? { pick: xs[0] } : { choose: close.slice(0, PICK_MAX) };
}

export interface PickItem { cand: Cand; name: string; sub: string; color: string; icon: string }

export function hidePickbar() { $('#pickbar')?.remove(); }

/** 在点按处旁边弹出选择条；点一项即回调，点别处收起 */
export function showPickbar(items: PickItem[], x: number, y: number, onPick: (c: Cand) => void) {
  hidePickbar();
  const bar = h('div', { id: 'pickbar', class: 'hud', role: 'listbox', 'aria-label': '选择目标' },
    ...items.map(it => h('button', { class: 'pk-b', type: 'button', role: 'option', 'data-kind': it.cand.kind, 'data-id': it.cand.id,
      onclick: (e: Event) => { e.stopPropagation(); hidePickbar(); onPick(it.cand); } },
      h('i', { class: 'pk-dot', style: { background: it.color } }), ic(it.icon), h('b', null, it.name), h('small', null, it.sub))));
  $('#app').append(bar);
  // 放在点按处上方（放不下就放下方），左右不出屏
  const W = window.innerWidth, H = window.innerHeight, w = bar.offsetWidth, hh = bar.offsetHeight;
  let top = y - hh - 18;
  if (top < 76) top = Math.min(H - hh - 8, y + 24);
  bar.style.left = Math.max(8, Math.min(W - w - 8, x - w / 2)) + 'px';
  bar.style.top = top + 'px';
  const off = (e: Event) => { if (!bar.contains(e.target as Node)) { hidePickbar(); document.removeEventListener('pointerdown', off, true); } };
  setTimeout(() => document.addEventListener('pointerdown', off, true), 0);
}
