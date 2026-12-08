/* 战中弃城：退往哪座城由玩家自己挑（2026-12-06 主创要求）。
 * 原先系统一手包办，只退往最近的本方城；政令台的「撤离／突围」本来就能选，战中这条却不能，两处不一致。
 * 这里只做选城与说明，规矩仍在 core：带走守军八成、府库一半（core/military 的 capture），交战营伍折一成五（core/siege）。 */
import type { GameState } from '../core/types';
import { retreatOptions } from '../core/military';
import { nodeName, troopsText } from '../core/state';
import { h, $, wan } from './dom';
import { iconSvg } from './icons';
import { click } from './audio';

const ic = (name: string) => { const sp = h('span', { style: { display: 'contents' } }); sp.innerHTML = iconSvg(name); return sp; };

/** 选城卡开着时：战局停表、战场快捷键一律不受理（2026-12-07 审查 P1-2） */
let opened = false;
export const retreatOpen = () => opened;

/** 在战场之上开一张选城卡；选定投下弃城之令，取消则回到战场（战斗由调用方先暂停）。
 *  开卡期间背景 inert、焦点圈在卡内，空格与回车只激活所聚焦的城，不会穿透去暂停或全选。 */
export function pickRetreat(s: GameState, node: string, onPick: (to?: string) => void, onCancel: () => void): () => void {
  const root = $('#battle');
  const old = root.querySelector('.flee-pick');
  old?.remove();
  const back = document.activeElement as HTMLElement | null;
  const bg = [$('#battle-stage'), $('#battle-ui'), $('#battle-hud')].filter(Boolean) as HTMLElement[];
  const opts = retreatOptions(s, node).slice(0, 8);
  const c = s.cities[node];
  const close = () => {
    box.remove(); opened = false;
    document.removeEventListener('keydown', onKey, true);
    for (const el of bg) el.removeAttribute('inert');
    back?.focus?.();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); onCancel(); return; }
    if (e.key === 'Tab') {   // 焦点只在卡内打转
      const f = [...box.querySelectorAll<HTMLElement>('button')];
      if (!f.length) return;
      const i = f.indexOf(document.activeElement as HTMLElement);
      e.preventDefault(); e.stopPropagation();
      f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
      return;
    }
    // 空格、回车留给卡内按钮；其余战场快捷键（暂停、倍速、全选…）一概不穿透
    if (!box.contains(document.activeElement) || (e.key !== ' ' && e.key !== 'Enter')) { e.preventDefault(); e.stopPropagation(); }
  };
  const go = (to?: string) => { click(); close(); onPick(to); };
  const take = `带走守军约 ${troopsText(Math.round(c.garrison * 0.8))}、府库 ${wan(Math.round(c.silver * 0.5))} 两；交战中的营伍再折一成五。城归敌手，不遭屠戮，令下不可撤回。`;
  const box = h('div', { class: 'flee-pick', role: 'dialog', 'aria-label': '弃城突围 · 退往何城' },
    h('div', { class: 'fp-card' },
      h('div', { class: 'fp-head' }, ic('withdraw'), h('b', null, `弃${nodeName(node)}突围 · 退往何城`)),
      h('small', { class: 'fp-note' }, opts.length ? take : `无城可退：弃城则守军 ${troopsText(c.garrison)} 就地溃散，府库尽归敌手。`),
      opts.length
        ? h('div', { class: 'fp-list' }, ...opts.map(o => {
          const months = Math.max(1, Math.ceil(o.days / 30));
          return h('button', { class: 'fp-opt', 'data-to': o.to, onclick: () => go(o.to) },
            ic('city'), h('b', null, nodeName(o.to)),
            h('small', null, `${o.days} 日 · ${months > 1 ? `约 ${months} 月到` : '本月到'} · 驻 ${wan(s.cities[o.to].garrison)}`));
        }))
        : null,
      h('div', { class: 'fp-foot' },
        opts.length ? null : h('button', { class: 'btn warn', id: 'flee-none', onclick: () => go(undefined) }, ic('withdraw'), '仍要弃城'),
        h('button', { class: 'btn', id: 'flee-cancel', onclick: () => { click(); close(); onCancel(); } }, ic('close'), '不弃了'))));
  root.append(box);
  opened = true;
  for (const el of bg) el.setAttribute('inert', '');
  document.addEventListener('keydown', onKey, true);
  (box.querySelector('.fp-opt, #flee-none') as HTMLElement | null)?.focus();
  return close;
}

/** 战场收场时把没关掉的选城卡一并清掉 */
export const clearRetreat = () => { $('#battle').querySelector('.flee-pick')?.remove(); };
